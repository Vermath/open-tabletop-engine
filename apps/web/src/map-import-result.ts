import { applyAuthoritativeScene } from "./active-scene-state.js";
import type { Snapshot, UniversalVttImportResult } from "./api.js";

export type MapImportResult = Pick<UniversalVttImportResult, "scene" | "asset" | "campaignUpdatedAt">
  & Partial<Pick<UniversalVttImportResult, "deduplicated" | "warnings">>;

/**
 * Folds a completed import into the loaded snapshot without overwriting any
 * campaign, scene or asset revision that is already newer than the result.
 */
export function mergeMapImportResult(current: Pick<Snapshot, "campaigns" | "scenes" | "assets">, result: MapImportResult): Pick<Snapshot, "campaigns" | "scenes" | "assets"> {
  return {
    campaigns: current.campaigns.map((campaign) => campaign.id === result.scene.campaignId && campaign.updatedAt < result.campaignUpdatedAt
      ? { ...campaign, updatedAt: result.campaignUpdatedAt } : campaign),
    scenes: current.scenes.some((scene) => scene.id === result.scene.id && scene.updatedAt > result.scene.updatedAt)
      ? current.scenes : applyAuthoritativeScene(current.scenes, result.scene),
    assets: current.assets.some((asset) => asset.id === result.asset.id)
      ? current.assets.map((asset) => asset.id === result.asset.id && asset.updatedAt <= result.asset.updatedAt ? result.asset : asset)
      : [...current.assets, result.asset]
  };
}
