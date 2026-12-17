import type { Scene, VisionPoint } from "./types.js";

/** One-shot, live only. Signals are never events, chat messages or commands. */
export const tableReactions = ["cheer", "love", "laugh", "gasp", "idea", "doom"] as const;
export const mapEffects = ["fire", "frost", "lightning", "bloom", "void"] as const;
export type TableReaction = typeof tableReactions[number];
export type MapEffect = typeof mapEffects[number];
export type MapCast = { kind: "effect"; effect: MapEffect; sceneId: string; from: VisionPoint; to: VisionPoint };
export type TableSignal = MapCast | { kind: "reaction"; reaction: TableReaction };
export const tableSignalCooldownMs = 800;

export interface LiveTableSignal {
  channel: "table.signal";
  campaignId: string;
  id: string;
  userId: string;
  displayName: string;
  signal: TableSignal;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function point(input: unknown): VisionPoint | undefined {
  if (!record(input)) return;
  const { x, y } = input;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return;
  return { x, y };
}

// Reconstruct the small vocabulary explicitly, stripping client-supplied extras.
export function parseTableSignal(input: unknown): TableSignal | undefined {
  if (!record(input)) return;
  if (input.kind === "reaction") {
    const reaction = tableReactions.find((name) => name === input.reaction);
    return reaction && { kind: "reaction", reaction };
  }
  if (input.kind !== "effect" || typeof input.sceneId !== "string" || !input.sceneId.length || input.sceneId.length > 256) return;
  const effect = mapEffects.find((name) => name === input.effect);
  const from = point(input.from);
  const to = point(input.to);
  if (from && to && effect) return { kind: "effect", effect, sceneId: input.sceneId, from, to };
}

export function castFitsScene(cast: MapCast, scene: Pick<Scene, "id" | "width" | "height">): boolean {
  return scene.id === cast.sceneId && [cast.from, cast.to].every(({ x, y }) => x >= 0 && y >= 0 && x <= scene.width && y <= scene.height);
}
