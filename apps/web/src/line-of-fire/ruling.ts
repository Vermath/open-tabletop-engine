import type { CoverLevel, Scene, SceneCoverOverride } from "@open-tabletop/core";

export function coverLevelLabel(level: CoverLevel): string {
  if (level === "three_quarters") return "Three-quarters cover";
  if (level === "half") return "Half cover";
  if (level === "total") return "Total cover";
  return "No cover";
}

export function sceneCoverOverrideBetween(scene: Scene | undefined, sourceTokenId: string | undefined, targetTokenId: string | undefined): SceneCoverOverride | undefined {
  if (!scene || !sourceTokenId || !targetTokenId) return;
  return scene.coverOverrides?.find((cover) => cover.sourceTokenId === sourceTokenId && cover.targetTokenId === targetTokenId);
}
