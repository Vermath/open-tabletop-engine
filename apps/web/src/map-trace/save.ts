import type { Scene } from "@open-tabletop/core";
import { apiPatch } from "../api.js";
import { sharedMutationIdempotencyKey } from "../shared-mutation.js";
import type { TracePatch } from "./draft.js";

/** Keep the reviewed revision, even if a newer snapshot has arrived. The
 * server must reject a concurrent edit before replacing either collection. */
export async function saveMapTrace(base: Scene, patch: TracePatch, local: boolean, signal: AbortSignal, operation: "trace" | "geometry" = "trace"): Promise<Scene> {
  signal.throwIfAborted();
  if (patch.expectedUpdatedAt !== base.updatedAt) throw new Error("Review the latest scene before applying these map edits.");
  if (local) return {
    ...base, walls: patch.walls ?? base.walls, lights: patch.lights ?? base.lights, updatedAt: new Date().toISOString(),
  };
  return apiPatch<Scene>(`/api/v1/scenes/${encodeURIComponent(base.id)}`, patch, {
    signal, idempotencyKey: sharedMutationIdempotencyKey(`scene:${operation}:${base.id}`, base.updatedAt, patch),
  });
}
