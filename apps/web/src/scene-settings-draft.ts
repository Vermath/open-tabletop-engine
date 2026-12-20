import { isGridType, sceneGridOverlayVisible, type Scene } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { normalizeSceneGridType, normalizeSceneVisibilityMode } from "./scene-grid-fields.js";

export function sceneSettings(scene?: Scene) {
  return {
    name: scene?.name ?? "",
    folder: scene?.folder ?? "",
    width: scene?.width ?? 1200,
    height: scene?.height ?? 800,
    gridType: normalizeSceneGridType(scene?.gridType),
    gridSize: scene?.gridSize ?? 50,
    visibilityMode: normalizeSceneVisibilityMode(scene?.visibilityMode),
    active: scene?.active ?? false,
    backgroundAssetId: scene?.backgroundAssetId ?? "",
    gridOverlayVisible: scene ? sceneGridOverlayVisible(scene) : true
  };
}

export type Settings = ReturnType<typeof sceneSettings>;
export interface SceneSettingsDraft {
  sceneId: string;
  revision: string;
  before: Settings;
  changes: Partial<Settings>;
}

export function settingsDraftKey(scene?: Scene, seat?: CampaignMemberInfo) {
  if (!scene || !seat?.updatedAt || scene.campaignId !== seat.campaignId ||
      !seat.permissions.includes("scene.read") || !seat.permissions.includes("scene.update")) return;
  return localDraftKeyForSeat("scene-settings", seat, seat.updatedAt, scene.id, scene.createdAt);
}

export function creationDraftKey(campaignId?: string, seat?: CampaignMemberInfo) {
  if (!seat?.updatedAt || !campaignId || campaignId !== seat.campaignId || !seat.permissions.includes("scene.create")) return;
  return localDraftKeyForSeat("scene-create", seat, seat.updatedAt);
}

export function newSceneDraft() {
  const { active: _active, gridOverlayVisible: _overlay, ...settings } = sceneSettings();
  return { ...settings, folder: "prep", customSize: false };
}

export function validNewSceneDraft(value: unknown): value is ReturnType<typeof newSceneDraft> {
  if (!value || typeof value !== "object" || !("customSize" in value) || "active" in value || "gridOverlayVisible" in value) return false;
  const { customSize, ...settings } = value;
  return typeof customSize === "boolean" && validFields({ ...settings, active: false, gridOverlayVisible: true }, false);
}

const titles = {
  name: "name", folder: "folder", width: "width", height: "height", gridType: "grid type", gridSize: "grid size",
  visibilityMode: "player visibility", active: "active scene", backgroundAssetId: "background", gridOverlayVisible: "grid overlay"
} satisfies Record<keyof Settings, string>;
const fields = Object.keys(titles) as Array<keyof Settings>;

function validFields(value: unknown, partial: boolean) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  if (partial ? keys.length === 0 : keys.length !== fields.length) return false;
  return Object.entries(value).every(([key, field]) => {
    switch (key) {
      case "active": case "gridOverlayVisible": return typeof field === "boolean";
      case "width": case "height": case "gridSize": return Number.isFinite(field);
      case "name": case "folder": case "backgroundAssetId": return typeof field === "string" && field.length <= 8192;
      case "gridType": return isGridType(field);
      case "visibilityMode": return field === "fog" || field === "dynamic";
      default: return false;
    }
  });
}

export function validSettingsDraft(value: unknown, sceneId?: string): value is SceneSettingsDraft {
  if (!value || typeof value !== "object" || !sceneId) return false;
  const draft = value as Partial<SceneSettingsDraft>;
  return Object.keys(draft).length === 4 && draft.sceneId === sceneId && typeof draft.revision === "string" &&
    validFields(draft.before, false) && !!draft.changes && validFields(draft.changes, true) && !Object.hasOwn(draft.changes, "active");
}

/** Live status in the baseline still detects a concurrent activation. The
 * user's pending decision to publish a scene belongs only to this form. */
export function storedSceneEdits(draft: SceneSettingsDraft | null) {
  if (!draft) return;
  const { active: _active, ...changes } = draft.changes;
  return Object.keys(changes).length ? { ...draft, changes } : undefined;
}

/** Keep just the changed fields on top of the authoritative scene. A
 * rebase replays those same edits after the GM reviews the newer settings. */
export function editSettings(scene: Scene, patch: Partial<Settings>, prior?: SceneSettingsDraft | null): SceneSettingsDraft | null {
  const draft = prior?.sceneId === scene.id ? prior
    : { sceneId: scene.id, revision: scene.updatedAt, before: sceneSettings(scene), changes: {} };
  const changes = { ...draft.changes, ...patch };
  for (const key of fields) if (changes[key] === draft.before[key]) delete changes[key];
  return Object.keys(changes).length ? { ...draft, changes } : null;
}

export function changedSceneSettings(scene: Scene, draft: SceneSettingsDraft) {
  if (scene.updatedAt === draft.revision) return [];
  const latest = sceneSettings(scene);
  return fields.filter((key) => latest[key] !== draft.before[key]).map((key) => titles[key]);
}
