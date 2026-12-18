import { fogPresetFitsScene, type FogRegion, type Scene, type SceneEditSnapshot } from "@open-tabletop/core";
import { hashStableJson, stableJson } from "./stable-json.js";

type Layout = readonly Omit<FogRegion, "id">[];

/** Visibility depends on the shapes and their modes. Applying a preset
 * regenerates IDs, and undoing a deletion can change the order of regions. */
function fogLayoutHash(regions: Layout) {
  return hashStableJson(regions.map((region) => {
    const shape = region.shape === "polygon" && Array.isArray(region.points) && region.points.length
      ? ["polygon", region.points.map((point) => [point?.x, point?.y])]
      : ["circle", region.x, region.y, region.radius];
    return stableJson([region.hidden ?? false, region.mode ?? "reveal", shape]);
  }).sort());
}

export function changedFogHash(before: Layout, after?: Layout) {
  if (!after) return;
  const hash = fogLayoutHash(after);
  return hash === fogLayoutHash(before) ? undefined : hash;
}

/** Manual fog edits have their own history. An unmarked snapshot (including
 * an older save) cannot prove it owns the current fog, so leave it in place. */
export function reviewFogUndo(scene: Scene, edit: SceneEditSnapshot): { restore: boolean } | { error: string } {
  if (edit.fogAfterHash) {
    const current = fogLayoutHash(scene.fog);
    if (current === edit.fogAfterHash) return { restore: true };
    if (current !== fogLayoutHash(edit.state.fog)) {
      return { error: "Fog changed after this edit. Use Undo fog for later strokes or restore the layout from this edit before retrying." };
    }
  }
  const previous = edit.state;
  if ((previous.width < scene.width || previous.height < scene.height) && scene.fog.length && !fogPresetFitsScene(previous, scene.fog)) {
    return { error: "Fog extends beyond the previous map. Use Undo fog or move those regions inside its bounds before retrying." };
  }
  return { restore: false };
}
