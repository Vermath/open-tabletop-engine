import { createId } from "./ids.js";
import type { Scene, SceneActivationHistoryEntry } from "./types.js";

export const sceneActivationHistoryLimit = 20;

/** The host retains recent activations in write order, including ties in the clock. */
export function appendSceneActivationHistory(
  scene: Pick<Scene, "id" | "activationHistory">,
  activation: Omit<SceneActivationHistoryEntry, "id" | "sceneId">
) {
  const history = scene.activationHistory ?? [];
  history.push({ ...activation, id: createId("sact"), sceneId: scene.id });
  if (history.length > sceneActivationHistoryLimit) history.splice(0, history.length - sceneActivationHistoryLimit);
  scene.activationHistory = history;
}
