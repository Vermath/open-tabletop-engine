import type { Scene } from "@open-tabletop/core";
import { geometryDraft, validGeometryDraft } from "../map-geometry/draft.js";
import { identify, problem } from "../map-geometry/edit.js";
import { openGeometryDraft } from "../map-geometry/use-geometry-history.js";
import type { TracePatch } from "./draft.js";

const inUse = "A Walls & lights draft already exists here. Save or discard it in that editor before refining a trace.";

/** Reserve an empty editor only after the user chooses to refine. Carry the
 * approved additions, never scan candidates, scores or source pixels. */
export function refineTrace(scene: Scene, patch: TracePatch, key?: string, selectedId?: string) {
  if (patch.expectedUpdatedAt !== scene.updatedAt) throw new Error("Review the latest scene before refining the trace.");
  const proposed = { walls: patch.walls ?? scene.walls, lights: patch.lights ?? scene.lights };
  const draft = geometryDraft(scene, proposed);
  if (!draft || draft.before.walls.length || draft.before.lights.length || !validGeometryDraft(draft) || problem(scene, proposed)) {
    throw new Error("Review the trace. Only new walls, doors and lights can be transferred.");
  }
  const features = [...draft.after.walls, ...draft.after.lights];
  const incoming = openGeometryDraft(key);
  if (incoming.snapshot().status !== "idle") throw new Error(inUse);
  incoming.setValue(draft);
  if (incoming.snapshot().status === "conflict") throw new Error(inUse);
  return { incoming, selection: identify(features.find(({ id }) => id === selectedId) ?? features[0]!) };
}

export type TraceRefinement = ReturnType<typeof refineTrace>;
