import type { Scene, VisionPoint } from "./types.js";

/** One-shot, live only. Signals are never events, chat messages or commands. */
export const tableReactions = ["cheer", "love", "laugh", "gasp", "idea", "doom"] as const;
export const mapEffects = ["fire", "frost", "lightning", "bloom", "void"] as const;
export type TableReaction = typeof tableReactions[number];
export type MapEffect = typeof mapEffects[number];
export type MapCast = { kind: "effect"; effect: MapEffect; sceneId: string; from: VisionPoint; to: VisionPoint };
/** Every bend of the actual stroke is checked against the audience's sight.
 * No client text, arbitrary SVG, user names or template data are accepted. */
export type MapSketch = { kind: "sketch"; sceneId: string; points: VisionPoint[]; color: string };
export type MapSignal = MapCast | MapSketch;
export type TableSignal = MapSignal | { kind: "reaction"; reaction: TableReaction };
export const maxSketchPoints = 64;
export const sketchDurationSeconds = 12;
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
  if (typeof input.sceneId !== "string" || !input.sceneId.length || input.sceneId.length > 256) return;
  if (input.kind === "sketch") {
    const { color, points } = input;
    if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color) || !Array.isArray(points) || points.length < 2 || points.length > maxSketchPoints) return;
    const path: VisionPoint[] = [];
    for (const value of points) {
      const p = point(value);
      if (!p) return;
      path.push(p);
    }
    if (!path.some((p) => p.x !== path[0]!.x || p.y !== path[0]!.y)) return;
    return { kind: "sketch", sceneId: input.sceneId, color, points: path };
  }
  if (input.kind !== "effect") return;
  const effect = mapEffects.find((name) => name === input.effect);
  const from = point(input.from);
  const to = point(input.to);
  if (from && to && effect) return { kind: "effect", effect, sceneId: input.sceneId, from, to };
}

export function castFitsScene(cast: MapSignal, scene: Pick<Scene, "id" | "width" | "height">): boolean {
  const points = cast.kind === "sketch" ? cast.points : [cast.from, cast.to];
  return scene.id === cast.sceneId && points.every(({ x, y }) => x >= 0 && y >= 0 && x <= scene.width && y <= scene.height);
}
