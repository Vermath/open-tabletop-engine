import type { Scene, SceneForegroundCommand } from "@open-tabletop/core";
import { apiPatch } from "./api.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";

export function saveForegroundTile(scene: Scene, foregroundTile: SceneForegroundCommand): Promise<Scene> {
  const payload = { foregroundTile, expectedUpdatedAt: scene.updatedAt };
  return apiPatch<Scene>(`/api/v1/scenes/${scene.id}`, payload, {
    idempotencyKey: sharedMutationIdempotencyKey(`scene:foreground:${scene.id}`, scene.updatedAt, payload),
  });
}
