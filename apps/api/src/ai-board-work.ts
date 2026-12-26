/**
 * Notices when the agent stops before the job is done. In automatic mode nobody reviews its drafts, so the host
 * looks over what a turn put on the table and sends the agent back for whatever is plainly missing.
 */
import type { AiMessage, AiToolContext } from "@open-tabletop/ai-core";
import type { Token } from "@open-tabletop/core";
import { checkBoard, groundWords, lookAtScene } from "./ai-encounter-tools.js";
import { mapReadingForScene } from "./ai-tool-context.js";
import { tokenLayer } from "./request-patches.js";
import { isRecord } from "./route-input.js";

/** Each trip back costs another request. Two fix nearly everything, and a stubborn model must not go round forever. */
export const maxBoardFollowUps = 2;

const ids = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const list = (tokens: Token[]) => tokens.slice(0, 20).map((token) => `${token.name} (${token.id})`).join(", ");

export class AgentBoardWork {
  private readonly tokenIds = new Set<string>();
  private readonly newSceneIds = new Set<string>();
  /** Scenes with something new on them that the agent has not looked at since. */
  private readonly unseenSceneIds = new Set<string>();
  private lastComplaint = "";

  /** Call with every successful tool output, after its changes were applied. */
  note(toolName: string, output: unknown, state: AiToolContext["state"]): void {
    if (!isRecord(output)) return;
    if (toolName === "look_at_scene" && output.status === "captured" && typeof output.sceneId === "string") this.unseenSceneIds.delete(output.sceneId);
    const applied = isRecord(output.autoAppliedProposal) ? output.autoAppliedProposal : undefined;
    if (!applied) return;
    for (const id of ids(applied.createdSceneIds)) this.newSceneIds.add(id);
    const touched = new Set(ids(applied.sceneIds));
    const tokens = new Set([...ids(applied.tokenIds), ...ids(applied.createdTokenIds)]);
    for (const token of state.tokens) {
      if (!tokens.has(token.id)) continue;
      this.tokenIds.add(token.id);
      touched.add(token.sceneId);
    }
    // Nudging a token needs no second look. New people, a new scene or a new map do.
    if (ids(applied.createdTokenIds).length || ids(applied.createdSceneIds).length || toolName === "generate_map_asset") for (const id of touched) this.unseenSceneIds.add(id);
  }

  /** What to send the agent back for, or nothing when the table looks finished. */
  async followUp(context: AiToolContext, pictures: (output: unknown) => string[]): Promise<AiMessage | undefined> {
    const complaints: string[] = [];
    const parts: NonNullable<AiMessage["parts"]> = [];
    const sceneIds = new Set([...this.unseenSceneIds, ...this.newSceneIds, ...context.state.tokens.filter((token) => this.tokenIds.has(token.id)).map((token) => token.sceneId)]);
    for (const scene of context.state.scenes.filter((item) => sceneIds.has(item.id) && item.campaignId === context.campaignId)) {
      const onScene = context.state.tokens.filter((token) => token.sceneId === scene.id && tokenLayer(token) !== "map");
      const { withoutArt, badlyPlaced } = checkBoard(context.state, scene, onScene.filter((token) => this.tokenIds.has(token.id)), await mapReadingForScene(context, scene));
      const about = `Scene "${scene.name}" (${scene.id})`;
      if (withoutArt.length) complaints.push(`${about}: no art yet for ${list(withoutArt)}. Paint it with generate_token_asset and a tokenId. Creatures of one kind can share a picture through the same reuseKey.`);
      if (badlyPlaced.length) complaints.push(`${about}: ${badlyPlaced.slice(0, 20).map(({ token, ground }) => `${token.name} (${token.id}) stands in ${groundWords[ground]}`).join("; ")}. Move them with place_tokens, unless they belong there.`);
      if (this.newSceneIds.has(scene.id)) {
        if (!scene.backgroundAssetId) complaints.push(`${about}: no map has been painted. Use generate_map_asset.`);
        if (!onScene.length) complaints.push(`${about}: nobody is on it. Place whoever the request calls for.`);
      }
      if (this.unseenSceneIds.has(scene.id)) {
        const look = await lookAtScene(context, scene);
        const images = pictures(look);
        if (images.length) {
          const { imageUrl: _link, captureId: _id, ...details } = look;
          complaints.push(`${about}: you have not looked at the result. The attached picture shows it now. Details: ${JSON.stringify(details)}`);
          for (const imageUrl of images) parts.push({ type: "image_url", imageUrl, mimeType: "image/png", detail: "high" });
        }
        this.unseenSceneIds.delete(scene.id);
      }
    }
    const complaint = complaints.join("\n");
    // Asking for the same thing twice will not help.
    if (!complaint || complaint === this.lastComplaint) return undefined;
    this.lastComplaint = complaint;
    return {
      role: "user",
      origin: "board_check",
      content: `OpenTabletop checked the table after your work and the job is not finished:\n${complaint}\nFix what is wrong now with your tools. Leave out anything the request ruled out. Then say in one or two sentences what you fixed, without repeating your earlier answer. If nothing needs fixing, answer only: All set.`,
      ...(parts.length ? { parts } : {}),
    };
  }
}
