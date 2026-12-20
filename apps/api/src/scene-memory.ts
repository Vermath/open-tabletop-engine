import {
  createTimestamped, type CampaignMember, type EngineState, type Scene, type SceneForegroundTile,
  type SceneMemoryMode, type SceneMemoryView, type StoredSceneMemory, type Token, type VisionPolygon,
} from "@open-tabletop/core";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import { memoryRaster } from "./scene-memory-mask.js";
import { memoryRouteFrames, type VerifiedPath } from "./scene-memory-route.js";
import { canCampaign } from "./campaign-record-access.js";
import type { StateStore } from "./store.js";

type State = Pick<EngineState, "sceneMemories" | "members">;

export function canManageMemory(store: StateStore, userId: string, campaignId: string) {
  return canCampaign(store, userId, campaignId, "scene.update") && canCampaign(store, userId, campaignId, "campaign.update") &&
    canCampaign(store, userId, campaignId, "token.reveal");
}

function surface(scene: Scene) {
  return JSON.stringify([scene.createdAt, scene.backgroundAssetId, scene.width, scene.height,
    scene.gridType, scene.gridSize, scene.gridOrigin?.x, scene.gridOrigin?.y, scene.visibilityMode ?? "fog"]);
}

export function memoryForScene(state: State, scene: Scene) {
  return state.sceneMemories.find((item) => item.campaignId === scene.campaignId && item.sceneId === scene.id &&
    (item.mode === "individual" || item.mode === "party"));
}

function replaceMemory(state: State, scene: Scene, mode: SceneMemoryMode | "off") {
  state.sceneMemories = state.sceneMemories.filter((item) => item.sceneId !== scene.id);
  if (mode === "off") return;
  state.sceneMemories.push(createTimestamped("explore", {
    campaignId: scene.campaignId, sceneId: scene.id, surface: surface(scene), mode, masks: [],
  }));
}

/** A resized or replaced map starts blank even when the edit is later undone. */
export function resetChangedSurface(state: State, scene: Scene) {
  const previous = memoryForScene(state, scene);
  if (previous && previous.surface !== surface(scene)) replaceMemory(state, scene, previous.mode);
}

export function configureMemory(state: State, scene: Scene, command: unknown) {
  if (!isRecord(command) || Object.keys(command).length !== 1) return { error: "Choose one map memory setting." };
  const previous = memoryForScene(state, scene)?.mode ?? "off";
  if (command.reset === true) {
    if (previous === "off") return { error: "Turn on map memory before clearing it." };
    replaceMemory(state, scene, previous);
    return { mode: previous, previous, reset: true };
  }
  if (command.mode !== "off" && command.mode !== "individual" && command.mode !== "party") {
    return { error: "Choose off, individual or party map memory." };
  }
  if (previous !== command.mode) replaceMemory(state, scene, command.mode);
  return { mode: command.mode, previous, reset: false };
}

function matchesSeat(mask: StoredSceneMemory["masks"][number], mode: SceneMemoryMode, seat: CampaignMember) {
  return mode === "party" ? mask.userId === undefined && mask.memberId === undefined :
    mask.userId === seat.userId && mask.memberId === seat.id;
}

export function projectMemory(
  memory: StoredSceneMemory, scene: Scene, seat: CampaignMember | undefined,
  polygons: readonly VisionPolygon[], covered: readonly SceneForegroundTile[],
): SceneMemoryView {
  const view: SceneMemoryView = { mode: memory.mode, generation: memory.id, sceneUpdatedAt: scene.updatedAt };
  if (!seat || seat.role !== "player" || seat.campaignId !== scene.campaignId || memory.surface !== surface(scene)) return view;
  const recorded = memory.masks.find((mask) => matchesSeat(mask, memory.mode, seat));
  if (!recorded) return view;
  const mask = memoryRaster(scene).recall(recorded, polygons, covered);
  return mask ? { ...view, mask } : view;
}

interface Discovery {
  polygons: VisionPolygon[];
  covered: readonly SceneForegroundTile[];
}

/** Run only around a checked movement mutation. The caller resolves current
 * membership, map access and the moving pieces' own sight. Neither a GET
 * preview nor the party's historical mask can ever contribute live sight. */
export function rememberSight(
  state: State & Pick<EngineState, "tokens">, scene: Scene, moved: Token[], permission: (userId: string) => boolean,
  owns: (userId: string, token: Token) => boolean,
  viewAt: (projection?: Token[]) => ((userId: string, tokens: Token[]) => Discovery) | undefined,
  checked?: VerifiedPath,
) {
  if (!state.sceneMemories.length) return;
  const memory = memoryForScene(state, scene);
  if (!memory || memory.surface !== surface(scene)) return;
  const sources = moved.filter((token) => token.sceneId === scene.id && token.visionEnabled && !token.hidden && (token.layer ?? "player") === "player");
  if (!sources.length) return;
  const observers = state.members.flatMap((seat) => {
    if (seat.campaignId !== scene.campaignId || seat.role !== "player") return [];
    const tokens = sources.filter((token) => owns(seat.userId, token));
    return tokens.length && permission(seat.userId) ? [{ seat, tokens }] : [];
  });
  if (!observers.length) return;
  const record = (raster: ReturnType<typeof memoryRaster>, projection?: Token[]) => {
    const sight = viewAt(projection);
    if (!sight) return false;
    const positions = projection && new Map(projection.map((piece) => [piece.id, piece]));
    for (const { seat, tokens } of observers) {
      const viewing = positions ? tokens.flatMap((piece) => positions.get(piece.id) ?? []) : tokens;
      if (!viewing.length) continue;
      const frame = sight(seat.userId, viewing);
      const existing = memory.masks.find((mask) => matchesSeat(mask, memory.mode, seat));
      const next = raster.capture(frame.polygons, frame.covered, existing);
      if (!next || next.cells === existing?.cells) continue;
      if (existing) existing.cells = next.cells;
      else memory.masks.push(memory.mode === "party" ? next : { ...next, userId: seat.userId, memberId: seat.id });
      memory.updatedAt = nextRevisionTimestamp(memory.updatedAt);
    }
    return true;
  };
  if (!record(memoryRaster(scene)) || !checked) return;
  // One extra raster budget shared by every intermediate step and seat.
  const raster = memoryRaster(scene);
  for (const projection of memoryRouteFrames(scene, state.tokens, moved, checked, observers.length)) {
    if (!record(raster, projection)) break;
  }
}
