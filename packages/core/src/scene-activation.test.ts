import { describe, expect, it } from "vitest";
import { appendSceneActivationHistory, sceneActivationHistoryLimit } from "./scene-activation.js";
import type { Scene } from "./types.js";

describe("scene activations", () => {
  it("keeps exactly the last twenty transitions, even if the clock has not advanced", () => {
    const scene: Pick<Scene, "id" | "activationHistory"> = { id: "cove" };
    const activatedAt = "2026-12-18T21:00:00.000Z";
    appendSceneActivationHistory(scene, { activatedAt, source: "create", deactivatedSceneIds: [] });
    const first = scene.activationHistory?.[0];
    expect(first).toMatchObject({ sceneId: "cove", source: "create", activatedAt });
    for (let n = 1; n <= 21; n++) {
      const previousActiveSceneId = "map_" + n;
      appendSceneActivationHistory(scene, {
        activatedAt, source: "activate", activatedByUserId: "gm",
        previousActiveSceneId, deactivatedSceneIds: [previousActiveSceneId]
      });
    }
    expect(sceneActivationHistoryLimit).toBe(20);
    const history = scene.activationHistory!;
    expect(history.map(event => event.previousActiveSceneId)).toEqual(Array.from({ length: 20 }, (_, i) => "map_" + (i + 2)));
    expect(new Set(history.map(event => event.id)).size).toBe(20);
    expect(history.at(-1)).toMatchObject({ sceneId: "cove", source: "activate", activatedByUserId: "gm", deactivatedSceneIds: ["map_21"] });
  });
});
