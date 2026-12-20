export { MAX_SCENE_WALLS, MAX_SCENE_LIGHTS, exceedsSceneVisionBudget, tokenVisionPolygonCount } from "@open-tabletop/core";

export class SceneVisionBudgetError extends Error {
  constructor() {
    super("Scene exceeds the vision geometry budget. Reduce walls, lights, or token vision sources.");
  }
}
