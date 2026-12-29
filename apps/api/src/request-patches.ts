import { dndMechanicKeys } from "@open-tabletop/api-contracts/dnd-mechanics";
import { terrainSurfaces, type TokenPatchInput } from "@open-tabletop/api-contracts";
import { validSceneMix } from "@open-tabletop/api-contracts/audio-cue";
import {
  type Actor, type AiMemoryFact, type AiMemoryFactSource, type AiMemoryFactStatus, type AiMemoryFactType,
  buildSmoothFogBrushPolygon, type Campaign, type CampaignRulesProfile, type Combat, type CoverLevel, createTimestamped,
  type DifficultTerrainRegion, type FogHistoryEntry, type FogMode, type FogPresetRegion, type FogRegion, type FogShape,
  isGridType, isSceneDaylight, isSceneWeather, isTokenVisionCone, type Item, type LightSource, lightZonesOrdered,
  MAX_SCENE_FOG_REGIONS, nowIso, type RulesEffectScheduleTiming, type Scene, type SceneCoverOverride, type SceneForegroundCommand,
  type SceneMemoryCommand, type Token, type TokenLayer, type User, type UserPreferences, validSoundZones, type VisionPoint,
  type Wall, type WallKind,
} from "@open-tabletop/core";
import {
  DND5E_INVENTORY_METADATA_KEY, DND5E_LOOT_DATA_KEY, DND5E_MERCHANT_DATA_KEY, DND5E_PARTY_STASH_DATA_KEY,
  type Dnd5eSrdManagedDataParseResult, previewDnd5eSrdSpellHelper,
} from "@open-tabletop/system-sdk";
import type { FastifyReply } from "fastify";
import { changedRecordRoots, enumStringFromRecord } from "./app-values.js";
import { zonesError } from "./map-ambience.js";
import { findRegisteredSystem } from "./registries.js";
import { badRequest } from "./route-errors.js";
import {
  booleanFromRecord, clampNumber, isRecord, normalizeBoundedText, normalizeNonEmptyString, numberFromRecord,
} from "./route-input.js";
import { mixError } from "./scene-mix.js";
import { MAX_SCENE_LIGHTS, MAX_SCENE_WALLS } from "./scene-vision-budget.js";
import type { StateStore } from "./store.js";
import { defaultUserPreferences } from "./user-profile.js";

export type CampaignPatchBody = Partial<Pick<Campaign, "name" | "description" | "defaultSystemId" | "visibility" | "rulesProfile" | "aiModel">> & { expectedUpdatedAt?: unknown };

export interface UserProfilePatchBody {
  displayName?: unknown;
  preferences?: unknown;
  expectedUpdatedAt?: unknown;
}

export type ScenePatchBody = { mapPin?: unknown; mapMemory?: SceneMemoryCommand; foregroundTile?: SceneForegroundCommand } & Partial<Pick<Scene, "name" | "width" | "height" | "gridType" | "gridSize" | "gridOrigin" | "visibilityMode" | "weather" | "daylight" | "soundZones" | "sceneMix" | "scenePhases" | "active" | "sortOrder" | "fog" | "walls" | "lights" | "annotations" | "metadata">> & { worldId?: string | null; backgroundAssetId?: string | null; folder?: string | null; expectedUpdatedAt?: string };

export type TokenPatchBody = TokenPatchInput & { expectedUpdatedAt?: unknown };

export type ActorPatchBody = Partial<Pick<Actor, "systemId" | "ownerUserId" | "type" | "name" | "imageAssetId" | "data" | "permissions">> & { worldId?: string | null; expectedUpdatedAt?: unknown; manualOverrideReason?: unknown; endPotionEffect?: unknown; refreshMonsterDefenses?: unknown };

export type ItemPatchBody = Omit<Partial<Item>, "actorId" | "worldId"> & { actorId?: string | null; worldId?: string | null; expectedUpdatedAt?: unknown; manualOverrideReason?: unknown };

export type AiMemoryPatchBody = Partial<Pick<AiMemoryFact, "text" | "type" | "visibility" | "sourceIds" | "source" | "createdBy">> & { worldId?: string | null; subject?: string | null; confidence?: number | null; status?: AiMemoryFactStatus; expectedUpdatedAt: string };

type NormalizedAiMemoryPatch = Partial<Pick<AiMemoryFact, "text" | "type" | "visibility" | "sourceIds" | "source" | "createdBy" | "worldId" | "subject" | "confidence" | "status">>;

export type CombatPatchBody = Partial<Pick<Combat, "active" | "round" | "turnIndex" | "combatants" | "manualTurnOrder">> & { expectedUpdatedAt?: string; saveOutcomes?: unknown };

export type CombatantPatchBody = Partial<Combat["combatants"][number]> & { syncActorSheet?: boolean; expectedUpdatedAt?: string; expectedActorUpdatedAt?: string };

export interface CombatEffectScheduleBody {
  phase?: unknown;
  now?: unknown;
  saveOutcomes?: unknown;
  expectedUpdatedAt?: unknown;
  prepare?: unknown;
  preparedPreviewKey?: unknown;
}

export interface Dnd5eSpellHelperPreviewBody {
  casterActorId?: unknown;
  spellId?: unknown;
  targetActorIds?: unknown;
  slotLevel?: unknown;
  options?: unknown;
}

export interface CombatRewardCreateBody {
  recipientActorIds?: unknown;
  totalXp?: unknown;
  totalGp?: unknown;
  loot?: unknown;
  note?: unknown;
  expectedUpdatedAt?: unknown;
  expectedActorUpdatedAt?: unknown;
}

const MAX_FOG_HISTORY_ENTRIES = 100;

const AI_MEMORY_TYPES = ["canon_fact", "rumor", "secret", "npc_profile", "location_profile", "faction_profile", "quest_hook", "unresolved_thread", "character_goal", "session_summary", "timeline_event", "retconned_fact", "ai_suggestion"] as const satisfies readonly AiMemoryFactType[];

const AI_MEMORY_STATUSES = ["candidate", "approved", "rejected", "retconned"] as const satisfies readonly AiMemoryFactStatus[];

export function fogPresetRegionsFromInput(values: unknown[]): FogPresetRegion[] | undefined {
  const regions: FogPresetRegion[] = [];
  for (const value of values) {
    if (!isRecord(value)) return undefined;
    const x = numberFromRecord(value, "x", 0, 100000);
    const y = numberFromRecord(value, "y", 0, 100000);
    const radius = numberFromRecord(value, "radius", 0, 100000);
    if (x === undefined || y === undefined || radius === undefined) return undefined;
    const points = Array.isArray(value.points) ? value.points.filter(isRecord).map((point) => ({ x: numberFromRecord(point, "x", 0, 100000) ?? 0, y: numberFromRecord(point, "y", 0, 100000) ?? 0 })) : undefined;
    regions.push({ x, y, radius, hidden: booleanFromRecord(value, "hidden") ?? false, shape: enumStringFromRecord(value, "shape", ["circle", "polygon"] as const), mode: enumStringFromRecord(value, "mode", ["reveal", "hide"] as const), points });
  }
  return regions;
}

export function appendFogHistoryEntry(scene: Scene, input: Omit<FogHistoryEntry, "id" | "createdAt" | "updatedAt">): FogHistoryEntry {
  scene.fogHistory ??= [];
  const entry = createTimestamped("fogh", { ...input, region: input.region ? cloneFogRegion(input.region) : undefined }) satisfies FogHistoryEntry;
  scene.fogHistory.push(entry);
  if (scene.fogHistory.length > MAX_FOG_HISTORY_ENTRIES) {
    scene.fogHistory.splice(0, scene.fogHistory.length - MAX_FOG_HISTORY_ENTRIES);
  }
  return entry;
}

export function latestUndoableFogHistoryEntry(scene: Scene): FogHistoryEntry | undefined {
  const history = scene.fogHistory ?? [];
  const undoneHistoryIds = new Set(history.map((entry) => (entry.action === "undo" ? entry.targetHistoryId : undefined)).filter((id): id is string => Boolean(id)));
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const entry = history[index]!;
    if ((entry.action !== "create" && entry.action !== "delete") || undoneHistoryIds.has(entry.id)) continue;
    const fogExists = scene.fog.some((region) => region.id === entry.fogId);
    if (entry.action === "create" && fogExists) return entry;
    if (entry.action === "delete" && entry.region && !fogExists) return entry;
  }
  return undefined;
}

export function cloneFogRegion(region: FogRegion): FogRegion {
  return { ...region, points: region.points?.map((point) => ({ ...point })) };
}

export function fogPresetRegionFromFog(region: FogRegion): FogPresetRegion {
  const { id: _id, ...presetRegion } = cloneFogRegion(region);
  return presetRegion;
}

export function cloneFogPresetRegion(region: FogPresetRegion): FogPresetRegion {
  return { ...region, points: region.points?.map((point) => ({ ...point })) };
}

export function sourceSceneForFogPreset(store: StateStore, campaignId: string, sceneId: string | undefined): Scene | undefined {
  if (sceneId) return store.state.scenes.find((scene) => scene.id === sceneId && scene.campaignId === campaignId);
  return store.state.scenes.find((scene) => scene.campaignId === campaignId && scene.active) ?? store.state.scenes.find((scene) => scene.campaignId === campaignId);
}

export function normalizeFogPresetName(name: string | undefined, scene: Scene): string {
  const normalized = name?.trim();
  return normalized || `${scene.name} fog preset`;
}

export function normalizeFogRegion(body: { x?: number; y?: number; radius?: number; brushRadius?: number; hidden?: boolean; shape?: FogShape | "brush"; mode?: FogMode; points?: VisionPoint[] }, scene: Scene): Omit<FogRegion, "id"> | undefined {
  const rawPoints = Array.isArray(body.points) ? body.points : undefined;
  const mode: FogMode = body.mode === "hide" ? "hide" : "reveal";
  if (body.shape === "brush") {
    const brush = rawPoints ? buildSmoothFogBrushPolygon(scene, rawPoints, { radius: body.brushRadius ?? body.radius }) : undefined;
    if (!brush) return undefined;
    const center = polygonCenter(brush.points);
    return { x: center.x, y: center.y, radius: brush.radius, hidden: body.hidden ?? false, shape: "polygon", mode, points: brush.points };
  }
  const shape: FogShape = body.shape === "polygon" || rawPoints?.length ? "polygon" : "circle";
  if (shape === "polygon") {
    const points = normalizeFogPoints(rawPoints, scene);
    if (!points) return undefined;
    const center = polygonCenter(points);
    return { x: center.x, y: center.y, radius: 0, hidden: body.hidden ?? false, shape, mode, points };
  }
  const x = clampNumber(body.x ?? scene.width / 2, 0, scene.width);
  const y = clampNumber(body.y ?? scene.height / 2, 0, scene.height);
  const radius = clampNumber(body.radius ?? 120, 1, Math.max(scene.width, scene.height));
  if (x === undefined || y === undefined || radius === undefined) return undefined;
  return { x, y, radius, hidden: body.hidden ?? false, shape, mode };
}

function normalizeFogPoints(points: unknown[] | undefined, scene: Scene): VisionPoint[] | undefined {
  if (!points || points.length < 3 || points.length > 64) return undefined;
  const normalized = points
    .map((point) => {
      if (!isRecord(point)) return undefined;
      const x = typeof point.x === "number" ? clampNumber(point.x, 0, scene.width) : undefined;
      const y = typeof point.y === "number" ? clampNumber(point.y, 0, scene.height) : undefined;
      return x === undefined || y === undefined ? undefined : { x, y };
    })
    .filter((point): point is VisionPoint => Boolean(point));
  return normalized.length >= 3 ? normalized : undefined;
}

function polygonCenter(points: VisionPoint[]): VisionPoint {
  return { x: Math.round(points.reduce((sum, point) => sum + point.x, 0) / points.length), y: Math.round(points.reduce((sum, point) => sum + point.y, 0) / points.length) };
}

export function clampLightIntensity(value: number): number {
  return Math.max(0.05, Math.min(1, value));
}

export function wallDefaultsForKind(kind: WallKind): Pick<Wall, "blocksVision" | "blocksMovement"> {
  if (kind === "terrain") return { blocksVision: true, blocksMovement: false };
  if (kind === "window") return { blocksVision: false, blocksMovement: true };
  return { blocksVision: true, blocksMovement: true };
}

export type WallEditInput = Partial<Omit<Wall, "id">> & { interaction?: unknown; expectedUpdatedAt?: string };

export const wallSightError = "Choose both, left or right. A one-way barrier must block sight and be longer than half a map pixel.";

export function normalizeWallPatch(body: WallEditInput, current?: Wall): { patch: Partial<Wall> } | { error: string } {
  const patch: Partial<Wall> = {};
  for (const key of ["x1", "y1", "x2", "y2"] as const) {
    if (body[key] === undefined) continue;
    if (!Number.isFinite(body[key])) return { error: `Wall ${key} must be a finite number` };
    patch[key] = body[key];
  }
  if (body.blocksVision !== undefined) patch.blocksVision = Boolean(body.blocksVision);
  if (body.blocksMovement !== undefined) patch.blocksMovement = Boolean(body.blocksMovement);
  if (body.kind !== undefined) {
    if (body.kind !== "wall" && body.kind !== "terrain" && body.kind !== "door" && body.kind !== "window") return { error: "Wall kind must be wall, terrain, door, or window" };
    patch.kind = body.kind;
    const defaults = wallDefaultsForKind(body.kind);
    if (body.blocksVision === undefined) patch.blocksVision = defaults.blocksVision;
    if (body.blocksMovement === undefined) patch.blocksMovement = defaults.blocksMovement;
    if (body.kind !== "door" && body.kind !== "window") patch.open = undefined;
    if (body.kind !== "door") {
      patch.locked = undefined;
      patch.concealed = undefined;
    }
    if (current && body.kind !== current.kind) patch.playerAccess = undefined;
  }
  const kind = body.kind ?? current?.kind ?? "wall";
  if (body.blocksVisionFrom !== undefined) {
    if (body.blocksVisionFrom === "both") patch.blocksVisionFrom = undefined;
    else {
      if ((body.blocksVisionFrom !== "left" && body.blocksVisionFrom !== "right") ||
          (body.blocksVision !== undefined && body.blocksVision !== true)) return { error: wallSightError };
      patch.blocksVision = true;
      patch.blocksVisionFrom = body.blocksVisionFrom;
    }
  } else if (patch.blocksVision === false || (current && body.kind !== undefined && body.kind !== current.kind)) {
    patch.blocksVisionFrom = undefined;
  }
  if (body.concealed !== undefined) {
    if (typeof body.concealed !== "boolean" || kind !== "door") return { error: "Only a door can be concealed." };
    patch.concealed = body.concealed || undefined;
    if (body.concealed) {
      if (body.open || body.blocksVision === false || body.blocksMovement === false || patch.blocksVisionFrom) {
        return { error: "A secret door must be closed and block sight and movement from both sides." };
      }
      patch.open = false;
      patch.blocksVision = true;
      patch.blocksMovement = true;
      patch.blocksVisionFrom = undefined;
    }
  }
  if (current?.concealed && body.concealed !== false && kind === "door" &&
      (body.open || patch.blocksMovement === false || patch.blocksVision === false || patch.blocksVisionFrom)) {
    return { error: "Reveal the secret door first." };
  }
  if (body.playerAccess !== undefined) {
    if (kind !== "door" && kind !== "window") return { error: "Only doors and windows accept player access." };
    if (!["operate", "ask", "gm"].includes(body.playerAccess)) return { error: "Choose a player door access setting." };
    patch.playerAccess = body.playerAccess;
  }
  if (body.locked !== undefined) {
    if (typeof body.locked !== "boolean" || kind !== "door") return { error: "Only doors accept a boolean lock state" };
    patch.locked = body.locked;
  }
  if (kind === "door" && (body.locked ?? current?.locked)) {
    if (body.open === true) return { error: "Unlock the door before opening it" };
    if (body.locked === true) patch.open = false;
  }
  if (body.open !== undefined) {
    if (typeof body.open !== "boolean") return { error: "Wall open must be a boolean" };
    if (kind !== "door" && kind !== "window") return { error: "Only doors and windows can be opened" };
    patch.open = body.open;
  }
  if (Object.keys(patch).length === 0) return { error: "Wall update must include at least one field" };
  const next = { x1: body.x1, y1: body.y1, x2: body.x2, y2: body.y2 };
  if (next.x1 !== undefined && next.y1 !== undefined && next.x2 !== undefined && next.y2 !== undefined && Math.hypot(next.x2 - next.x1, next.y2 - next.y1) < 0.001) {
    return { error: "Wall endpoints must not be identical" };
  }
  return { patch };
}

export function normalizeLightSourcePatch(body: Partial<Pick<LightSource, "x" | "y" | "radius" | "brightRadius" | "dimRadius" | "color" | "intensity" | "kind" | "magical" | "animation">>, current?: LightSource): { patch: Partial<LightSource> } | { error: string } {
  const patch: Partial<LightSource> = {};
  if (body.x !== undefined) {
    if (!Number.isFinite(body.x)) return { error: "Light x must be a finite number" };
    patch.x = body.x;
  }
  if (body.y !== undefined) {
    if (!Number.isFinite(body.y)) return { error: "Light y must be a finite number" };
    patch.y = body.y;
  }
  if (body.radius !== undefined) {
    if (!Number.isFinite(body.radius) || body.radius <= 0) return { error: "Light radius must be greater than zero" };
    patch.radius = body.radius;
  }
  if (body.brightRadius !== undefined) {
    if (!Number.isFinite(body.brightRadius) || body.brightRadius <= 0) return { error: "Light brightRadius must be greater than zero" };
    patch.brightRadius = body.brightRadius;
  }
  if (body.dimRadius !== undefined) {
    if (!Number.isFinite(body.dimRadius) || body.dimRadius <= 0) return { error: "Light dimRadius must be greater than zero" };
    patch.dimRadius = body.dimRadius;
  }
  const radius = patch.radius ?? current?.radius;
  if (radius !== undefined && !lightZonesOrdered({ ...current, ...patch, radius })) return { error: "Light brightRadius must be less than dimRadius or fit inside the total radius for a single zone" };
  if (body.color !== undefined) {
    if (!/^#[0-9a-fA-F]{6}$/.test(body.color)) return { error: "Light color must be a six-digit hex color" };
    patch.color = body.color;
  }
  if (body.intensity !== undefined) {
    if (!Number.isFinite(body.intensity) || body.intensity < 0 || body.intensity > 1) return { error: "Light intensity must be between 0 and 1" };
    patch.intensity = body.intensity;
  }
  if (body.kind !== undefined) {
    if (body.kind !== "light" && body.kind !== "darkness") return { error: "Light kind must be light or darkness" };
    patch.kind = body.kind;
  }
  if (body.magical !== undefined) {
    if (typeof body.magical !== "boolean") return { error: "Light magical must be a boolean" };
    patch.magical = body.magical;
  }
  if (body.animation !== undefined) {
    if (body.animation !== "none" && body.animation !== "flicker" && body.animation !== "pulse") return { error: "Light animation must be none, flicker, or pulse" };
    patch.animation = body.animation;
  }
  if (Object.keys(patch).length === 0) return { error: "Light update must include at least one field" };
  return { patch };
}

const tokenLayerValues = ["map", "player", "gm"] as const satisfies readonly TokenLayer[];

function isTokenLayer(value: unknown): value is TokenLayer {
  return typeof value === "string" && tokenLayerValues.includes(value as TokenLayer);
}

export function tokenLayer(token: Partial<Pick<Token, "layer">>): TokenLayer {
  return isTokenLayer(token.layer) ? token.layer : "player";
}

export function normalizeCampaignPatch(store: StateStore, rawBody: unknown): { ok: true; value: CampaignPatchBody } | { ok: false; error: string } {
  if (!isRecord(rawBody)) return { ok: false, error: "Campaign body must be a JSON object" };
  const patch: CampaignPatchBody = {};
  if ("name" in rawBody) {
    const name = normalizeBoundedText(rawBody.name, 160);
    if (!name) return { ok: false, error: "Campaign name must be 1-160 characters" };
    patch.name = name;
  }
  if ("description" in rawBody) {
    const description = normalizeBoundedText(rawBody.description, 20_000);
    if (description === undefined) return { ok: false, error: "Campaign description must be no longer than 20000 characters" };
    patch.description = description;
  }
  if ("defaultSystemId" in rawBody) {
    const systemId = normalizeNonEmptyString(rawBody.defaultSystemId);
    if (!systemId || !findRegisteredSystem(store.state, systemId)) return { ok: false, error: "Campaign defaultSystemId must reference an installed system" };
    patch.defaultSystemId = systemId;
  }
  if ("visibility" in rawBody) {
    if (rawBody.visibility !== "private" && rawBody.visibility !== "invite_only" && rawBody.visibility !== "public") {
      return { ok: false, error: "Campaign visibility must be private, invite_only, or public" };
    }
    patch.visibility = rawBody.visibility;
  }
  if ("rulesProfile" in rawBody) {
    const rulesProfile = normalizeCampaignRulesProfile(rawBody.rulesProfile);
    if (!rulesProfile.ok) return rulesProfile;
    patch.rulesProfile = rulesProfile.value;
  }
  if ("aiModel" in rawBody) {
    const aiModel = rawBody.aiModel === null ? undefined : normalizeBoundedText(rawBody.aiModel, 100);
    if (rawBody.aiModel !== null && !aiModel) return { ok: false, error: "Campaign aiModel must be 1-100 characters, or null" };
    patch.aiModel = aiModel;
  }
  return { ok: true, value: patch };
}

function normalizeCampaignRulesProfile(value: unknown): { ok: true; value: CampaignRulesProfile } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: "Campaign rulesProfile must be an object" };
  const unexpected = Object.keys(value).find((key) => key !== "profileId" && key !== "rulesVersion" && key !== "toggles");
  if (unexpected) return { ok: false, error: `Campaign rulesProfile field is not supported: ${unexpected}` };
  const profileId = normalizeBoundedText(value.profileId, 100);
  const rulesVersion = normalizeBoundedText(value.rulesVersion, 100);
  if (!profileId) return { ok: false, error: "Campaign rulesProfile profileId must be 1-100 characters" };
  if (!rulesVersion) return { ok: false, error: "Campaign rulesProfile rulesVersion must be 1-100 characters" };
  if (!isRecord(value.toggles)) return { ok: false, error: "Campaign rulesProfile toggles must be an object" };
  const entries = Object.entries(value.toggles);
  if (entries.length > 100) return { ok: false, error: "Campaign rulesProfile supports at most 100 toggles" };
  const toggles: Record<string, boolean> = {};
  for (const [key, enabled] of entries) {
    if (!/^[a-z0-9][a-z0-9_.-]{0,79}$/i.test(key)) return { ok: false, error: "Campaign rulesProfile toggle keys must be 1-80 letters, numbers, dots, underscores, or hyphens" };
    if (typeof enabled !== "boolean") return { ok: false, error: `Campaign rulesProfile toggle ${key} must be boolean` };
    toggles[key] = enabled;
  }
  return { ok: true, value: { profileId, rulesVersion, toggles } };
}

function normalizeUserPreferences(value: unknown, current?: UserPreferences): { ok: true; value: UserPreferences } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: "Profile preferences must be an object" };
  const unexpected = Object.keys(value).find((key) => !["theme", "dice3dEnabled", "reducedMotion", "chatNotifications", "interfaceSounds"].includes(key));
  if (unexpected) return { ok: false, error: `Profile preference is not supported: ${unexpected}` };
  const preferences = { ...defaultUserPreferences(), ...current };
  if ("theme" in value) {
    if (value.theme !== "midnight" && value.theme !== "ember") return { ok: false, error: "Profile theme must be midnight or ember" };
    preferences.theme = value.theme;
  }
  if ("dice3dEnabled" in value) {
    if (typeof value.dice3dEnabled !== "boolean") return { ok: false, error: "Profile dice3dEnabled must be boolean" };
    preferences.dice3dEnabled = value.dice3dEnabled;
  }
  if ("reducedMotion" in value) {
    if (typeof value.reducedMotion !== "boolean") return { ok: false, error: "Profile reducedMotion must be boolean" };
    preferences.reducedMotion = value.reducedMotion;
  }
  if ("interfaceSounds" in value) {
    const settings = value.interfaceSounds;
    if (!isRecord(settings) || Object.keys(settings).some((key) => key !== "enabled" && key !== "volume") ||
      typeof settings.enabled !== "boolean" || typeof settings.volume !== "number" ||
      !Number.isFinite(settings.volume) || settings.volume < 0 || settings.volume > 1) {
      return { ok: false, error: "Profile interface sounds need an enabled flag and volume from 0 to 1" };
    }
    preferences.interfaceSounds = { enabled: settings.enabled, volume: settings.volume };
  }
  if ("chatNotifications" in value) {
    if (value.chatNotifications !== "all" && value.chatNotifications !== "mentions" && value.chatNotifications !== "none") {
      return { ok: false, error: "Profile chatNotifications must be all, mentions, or none" };
    }
    preferences.chatNotifications = value.chatNotifications;
  }
  return { ok: true, value: preferences };
}

export function normalizeUserProfilePatch(value: unknown, currentPreferences?: UserPreferences): { ok: true; value: Partial<Pick<User, "displayName" | "preferences">> } | { ok: false; error: string } {
  if (!isRecord(value)) return { ok: false, error: "Profile update must be an object" };
  const unexpected = Object.keys(value).find((key) => key !== "displayName" && key !== "preferences" && key !== "expectedUpdatedAt");
  if (unexpected) return { ok: false, error: `Profile field is not editable: ${unexpected}` };
  const patch: Partial<Pick<User, "displayName" | "preferences">> = {};
  if ("displayName" in value) {
    const displayName = normalizeBoundedText(value.displayName, 100);
    if (!displayName) return { ok: false, error: "Profile displayName must be 1-100 characters" };
    patch.displayName = displayName;
  }
  if ("preferences" in value) {
    const preferences = normalizeUserPreferences(value.preferences, currentPreferences);
    if (!preferences.ok) return preferences;
    patch.preferences = preferences.value;
  }
  if (Object.keys(patch).length === 0) return { ok: false, error: "Profile update must include displayName or preferences" };
  return { ok: true, value: patch };
}

const SCENE_PATCH_FIELDS = new Set<keyof ScenePatchBody>(["worldId", "name", "width", "height", "gridType", "gridSize", "gridOrigin", "visibilityMode", "backgroundAssetId", "weather", "daylight", "soundZones", "sceneMix", "scenePhases", "folder", "active", "sortOrder", "fog", "walls", "lights", "annotations", "metadata", "expectedUpdatedAt"]);

type SceneGridFields = Partial<Pick<Scene, "width" | "height" | "gridSize" | "gridOrigin" | "gridType" | "visibilityMode">>;

export function normalizeSceneGridFields(rawBody: unknown): { ok: true; value: SceneGridFields } | { ok: false; error: string } {
  if (!isRecord(rawBody)) return { ok: false, error: "Scene body must be a JSON object" };
  const patch: SceneGridFields = {};
  for (const [field, maximum] of [["width", 100_000], ["height", 100_000], ["gridSize", 10_000]] as const) {
    if (!(field in rawBody)) continue;
    const value = rawBody[field];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 1 || value > maximum) return { ok: false, error: `Scene ${field} must be a finite number from 1 to ${maximum}` };
    patch[field] = value;
  }
  if ("gridOrigin" in rawBody) {
    const origin = rawBody.gridOrigin;
    if (!isRecord(origin) || Object.keys(origin).some((key) => key !== "x" && key !== "y") || typeof origin.x !== "number" || !Number.isFinite(origin.x) || Math.abs(origin.x) > 100_000 || typeof origin.y !== "number" || !Number.isFinite(origin.y) || Math.abs(origin.y) > 100_000) return { ok: false, error: "Scene gridOrigin must contain finite x and y coordinates from -100000 to 100000" };
    patch.gridOrigin = { x: origin.x, y: origin.y };
  }
  if ("gridType" in rawBody) {
    if (!isGridType(rawBody.gridType)) return { ok: false, error: "Unknown scene gridType" };
    patch.gridType = rawBody.gridType;
  }
  if ("visibilityMode" in rawBody) {
    if (rawBody.visibilityMode !== "fog" && rawBody.visibilityMode !== "dynamic") return { ok: false, error: "Scene visibilityMode must be fog or dynamic" };
    patch.visibilityMode = rawBody.visibilityMode;
  }
  return { ok: true, value: patch };
}

export function normalizeScenePatch(rawBody: unknown): { ok: true; value: ScenePatchBody } | { ok: false; error: string } {
  if (!isRecord(rawBody)) return { ok: false, error: "Scene body must be a JSON object" };
  const unexpected = Object.keys(rawBody).find((key) => !SCENE_PATCH_FIELDS.has(key as keyof ScenePatchBody));
  if (unexpected) return { ok: false, error: `Scene field is not editable: ${unexpected}` };
  const patch: ScenePatchBody = {};
  if ("worldId" in rawBody) {
    if (rawBody.worldId !== null && (typeof rawBody.worldId !== "string" || !rawBody.worldId.trim())) return { ok: false, error: "Scene worldId must be null or a non-empty string" };
    patch.worldId = rawBody.worldId === null ? null : (rawBody.worldId as string).trim();
  }
  if ("name" in rawBody) {
    const name = normalizeBoundedText(rawBody.name, 200);
    if (!name) return { ok: false, error: "Scene name must be 1-200 characters" };
    patch.name = name;
  }
  const gridFields = normalizeSceneGridFields(rawBody);
  if (!gridFields.ok) return gridFields;
  Object.assign(patch, gridFields.value);
  if ("daylight" in rawBody) {
    if (rawBody.daylight !== null && !isSceneDaylight(rawBody.daylight)) return { ok: false, error: "Scene daylight must be day, dusk or night" };
    patch.daylight = rawBody.daylight ?? undefined;
  }
  if ("weather" in rawBody) {
    if (rawBody.weather !== null && !isSceneWeather(rawBody.weather)) return { ok: false, error: "Scene weather needs a supported effect and intensity from 1 to 100" };
    patch.weather = rawBody.weather ?? undefined;
  }
  if ("soundZones" in rawBody) {
    if (!validSoundZones(rawBody.soundZones)) return { ok: false, error: zonesError };
    patch.soundZones = rawBody.soundZones;
  }
  if ("sceneMix" in rawBody) {
    if (!validSceneMix(rawBody.sceneMix)) return { ok: false, error: mixError };
    patch.sceneMix = rawBody.sceneMix;
  }
  if ("backgroundAssetId" in rawBody) {
    if (rawBody.backgroundAssetId !== null && (typeof rawBody.backgroundAssetId !== "string" || !rawBody.backgroundAssetId.trim())) {
      return { ok: false, error: "Scene backgroundAssetId must be null or a non-empty string" };
    }
    patch.backgroundAssetId = rawBody.backgroundAssetId === null ? null : (rawBody.backgroundAssetId as string).trim();
  }
  if ("folder" in rawBody) {
    if (rawBody.folder !== null && typeof rawBody.folder !== "string") return { ok: false, error: "Scene folder must be null or a string" };
    patch.folder = rawBody.folder as string | null;
  }
  if ("active" in rawBody) {
    if (typeof rawBody.active !== "boolean") return { ok: false, error: "Scene active must be a boolean" };
    patch.active = rawBody.active;
  }
  if ("sortOrder" in rawBody) {
    if (typeof rawBody.sortOrder !== "number" || !Number.isFinite(rawBody.sortOrder)) return { ok: false, error: "Scene sortOrder must be a finite number" };
    patch.sortOrder = rawBody.sortOrder;
  }
  for (const [field, maximum] of [
    ["scenePhases", 16],
    ["fog", MAX_SCENE_FOG_REGIONS],
    ["walls", MAX_SCENE_WALLS],
    ["lights", MAX_SCENE_LIGHTS],
    ["annotations", 10_000],
  ] as const) {
    if (!(field in rawBody)) continue;
    const value = rawBody[field];
    if (!Array.isArray(value) || value.length > maximum || value.some((entry) => !isRecord(entry))) return { ok: false, error: `Scene ${field} must be an array of at most ${maximum} objects` };
    (patch[field] as unknown[]) = value;
  }
  if ("metadata" in rawBody) {
    if (!isRecord(rawBody.metadata)) return { ok: false, error: "Scene metadata must be an object" };
    patch.metadata = rawBody.metadata;
  }
  if ("expectedUpdatedAt" in rawBody) {
    const expectedUpdatedAt = normalizeNonEmptyString(rawBody.expectedUpdatedAt);
    if (!expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt))) return { ok: false, error: "Scene expectedUpdatedAt must be a valid date-time" };
    patch.expectedUpdatedAt = expectedUpdatedAt;
  }
  return { ok: true, value: patch };
}

export function normalizeTacticalPoints(value: unknown, scene: Pick<Scene, "width" | "height">, minimum: 2): { ok: true; value: VisionPoint[] } | { ok: false; error: string };

export function normalizeTacticalPoints(value: unknown, scene: Pick<Scene, "width" | "height">, minimum: 3): { ok: true; value: VisionPoint[] } | { ok: false; error: string };

export function normalizeTacticalPoints(value: unknown, scene: Pick<Scene, "width" | "height">, minimum: 2 | 3): { ok: true; value: VisionPoint[] } | { ok: false; error: string } {
  if (!Array.isArray(value) || value.length < minimum || value.length > 64) {
    return { ok: false, error: `Tactical points must contain ${minimum}-64 scene coordinates` };
  }
  const points: VisionPoint[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.x !== "number" || !Number.isFinite(entry.x) || typeof entry.y !== "number" || !Number.isFinite(entry.y)) {
      return { ok: false, error: "Tactical point coordinates must be finite numbers" };
    }
    if (entry.x < 0 || entry.x > scene.width || entry.y < 0 || entry.y > scene.height) {
      return { ok: false, error: "Tactical points must stay within scene bounds" };
    }
    points.push({ x: entry.x, y: entry.y });
  }
  if (minimum === 3) {
    let doubledArea = 0;
    for (let index = 0; index < points.length; index += 1) {
      const point = points[index]!;
      const next = points[(index + 1) % points.length]!;
      doubledArea += point.x * next.y - next.x * point.y;
    }
    if (Math.abs(doubledArea) < 0.001) return { ok: false, error: "Difficult terrain polygon must enclose an area" };
  }
  return { ok: true, value: points };
}

export type TerrainInput = Partial<Record<"label" | "points" | "color" | "surface" | "expectedUpdatedAt", unknown>>;

export function normalizeDifficultTerrainInput(body: TerrainInput, scene: Scene, current?: DifficultTerrainRegion): { ok: true; value: Pick<DifficultTerrainRegion, "label" | "points" | "color" | "surface"> } | { ok: false; error: string } {
  const rawLabel = body.label === undefined ? (current?.label ?? "Difficult terrain") : body.label;
  const label = normalizeBoundedText(rawLabel, 80);
  if (!label) return { ok: false, error: "Difficult terrain label must be 1-80 characters" };
  const points = body.points === undefined && current ? { ok: true as const, value: current.points.map((point) => ({ ...point })) } : normalizeTacticalPoints(body.points, scene, 3);
  if (!points.ok) return points;
  const rawColor = body.color === undefined ? (current?.color ?? "#f59e0b") : body.color;
  if (typeof rawColor !== "string" || !/^#[0-9a-fA-F]{6}$/.test(rawColor)) {
    return { ok: false, error: "Difficult terrain color must be a six-digit hex color" };
  }
  const surface = body.surface === undefined ? current?.surface : terrainSurfaces.find((name) => name === body.surface);
  if (body.surface !== undefined && !surface) return { ok: false, error: "Unknown difficult terrain surface" };
  return { ok: true, value: { label, points: points.value, color: rawColor.toLowerCase(), ...(surface && { surface }) } };
}

export function normalizeCoverOverrideInput(store: StateStore, scene: Scene, body: { sourceTokenId?: unknown; targetTokenId?: unknown; level?: unknown; note?: unknown }): { ok: true; value: Pick<SceneCoverOverride, "sourceTokenId" | "targetTokenId" | "level" | "note"> } | { ok: false; error: string } {
  const sourceTokenId = normalizeNonEmptyString(body.sourceTokenId);
  const targetTokenId = normalizeNonEmptyString(body.targetTokenId);
  if (!sourceTokenId || !targetTokenId) return { ok: false, error: "Cover override sourceTokenId and targetTokenId are required" };
  if (sourceTokenId === targetTokenId) return { ok: false, error: "Cover override source and target tokens must differ" };
  const sceneTokenIds = new Set(store.state.tokens.filter((token) => token.sceneId === scene.id).map((token) => token.id));
  if (!sceneTokenIds.has(sourceTokenId) || !sceneTokenIds.has(targetTokenId)) {
    return { ok: false, error: "Cover override tokens must belong to this scene" };
  }
  const level = body.level;
  if (level !== "none" && level !== "half" && level !== "three_quarters" && level !== "total") {
    return { ok: false, error: "Cover level must be none, half, three_quarters, or total" };
  }
  if (body.note !== undefined && typeof body.note !== "string") return { ok: false, error: "Cover note must be a string" };
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (note.length > 500) return { ok: false, error: "Cover note must be at most 500 characters" };
  return { ok: true, value: { sourceTokenId, targetTokenId, level: level as CoverLevel, ...(note ? { note } : {}) } };
}

export function editsTokenLinks(body: unknown) {
  return isRecord(body) && (body.actorId !== undefined || body.imageAssetId !== undefined);
}

export function tokenPatchFromBody(body: TokenPatchBody): Partial<Token> {
  const patch: Partial<Token> = {};
  if (body.actorId !== undefined) patch.actorId = body.actorId ?? undefined;
  if (body.name !== undefined) patch.name = body.name;
  if (body.width !== undefined) patch.width = body.width;
  if (body.height !== undefined) patch.height = body.height;
  if (body.hidden !== undefined) patch.hidden = body.hidden;
  if (body.locked !== undefined) patch.locked = body.locked;
  if (body.disposition !== undefined) patch.disposition = body.disposition;
  if (body.imageAssetId !== undefined) patch.imageAssetId = body.imageAssetId ?? undefined;
  if (body.metadata !== undefined) patch.metadata = body.metadata;
  return patch;
}

export function normalizeTokenTransformPatch(body: Pick<TokenPatchBody, "rotation" | "elevation">): { patch: Pick<Partial<Token>, "rotation" | "elevation"> } | { error: string } {
  const patch: Pick<Partial<Token>, "rotation" | "elevation"> = {};
  if (body.rotation !== undefined) {
    if (typeof body.rotation !== "number" || !Number.isFinite(body.rotation)) return { error: "Token rotation must be a finite number" };
    patch.rotation = ((body.rotation % 360) + 360) % 360;
  }
  if (body.elevation !== undefined) {
    if (typeof body.elevation !== "number" || !Number.isFinite(body.elevation) || Math.abs(body.elevation) > 1_000_000) return { error: "Token elevation must be a finite number from -1000000 to 1000000" };
    patch.elevation = body.elevation;
  }
  return { patch };
}

export function actorPatchFromBody(body: ActorPatchBody): ActorPatchBody {
  const patch: ActorPatchBody = {};
  if (body.worldId !== undefined) patch.worldId = body.worldId === null ? undefined : body.worldId;
  if (body.systemId !== undefined) patch.systemId = body.systemId;
  if (body.ownerUserId !== undefined) patch.ownerUserId = body.ownerUserId;
  if (body.type !== undefined) patch.type = body.type;
  if (body.name !== undefined) patch.name = body.name;
  if (body.imageAssetId !== undefined) patch.imageAssetId = body.imageAssetId;
  if (body.data !== undefined) patch.data = body.data;
  if (body.permissions !== undefined) patch.permissions = body.permissions;
  return patch;
}

export const DND_RAW_ACTOR_MANAGED_DATA_ROOTS = new Set(["dnd5eCustomClasses", "dnd5eCustomSubclasses", "dnd5eCustomFeats", "dnd5eHomebrew", "rulesEngine", "combatState", "deathSaves", "lifeState", "defeated", "dnd5eControlledCreature", "hp", "hitPoints", "temporaryHitPoints", "temporaryHp", "tempHp", "conditions", "effects", "activeEffects", "resources", "spellSlots", "hitDice", "hitDicePools", "attunedItemIds", "attunement", "heroicInspiration", "spellcasting", "level", "class", "classes", "attributes", "proficiencyBonus", "features", "combat", "ruleset", "advancement", "advancements", "advancementState", "advancementHistory", "xp", "experience", "armorClass", "armorClassIntent", "armorClassReview"]);

const DND_RAW_ACTOR_COMBAT_VITALS_ROOTS = new Set(["hp", "hitPoints", "temporaryHitPoints", "temporaryHp", "tempHp", "deathSaves", "lifeState", "defeated", "combatState"]);

const DND_LIFECYCLE_CONDITION_IDS = new Set(["unconscious", "stable", "dead"]);

export function dndRawActorCombatVitalsRoots(current: Record<string, unknown>, requested: Record<string, unknown>): string[] {
  const roots = changedRecordRoots(current, requested).filter((root) => DND_RAW_ACTOR_COMBAT_VITALS_ROOTS.has(root));
  if (changedRecordRoots(current, requested).includes("conditions")) {
    const lifecycleConditions = (value: unknown): string[] => (Array.isArray(value) ? value : [])
      .map((condition) => typeof condition === "string" ? condition : isRecord(condition) && typeof condition.id === "string" ? condition.id : "")
      .map((id) => id.trim().toLowerCase())
      .filter((id) => DND_LIFECYCLE_CONDITION_IDS.has(id))
      .sort();
    if (JSON.stringify(lifecycleConditions(current.conditions)) !== JSON.stringify(lifecycleConditions(requested.conditions))) roots.push("conditions");
  }
  return [...new Set(roots)].sort();
}

export const DND_RAW_ITEM_MANAGED_DATA_ROOTS = new Set([
  DND5E_INVENTORY_METADATA_KEY, DND5E_LOOT_DATA_KEY, DND5E_MERCHANT_DATA_KEY, DND5E_PARTY_STASH_DATA_KEY,
  "compendiumProvenance", "compendiumId", "compendiumEntryId", "merchantId", "merchantCatalogEntryId", "purchasedForGp",
  "quantity", "prepared", "attuned", "charges", "uses", "chargeCost", "consumable", "requiresAttunement", "attunementRequirement",
  "cursed", "cursePersistsAfterRemovingShield", "cannotUnattune", "cannotVoluntarilyEndAttunement",
  "ammunition", "amountPerPurchase", "capacityAmmunition", "sellByBundle",
  "customContentKind", "builderSchemaVersion", "homebrewAbility", "homebrewSource", "scalingClass", "creature", "controlledCreature", ...dndMechanicKeys,
]);

/** What the owner of a campaign spell, ability or item may still change without the DM. */
const ownedHomebrewDetails = new Set(["equipped", "notes", "sortOrder", "favorite"]);

/** Rules on book and custom items belong to the DM. Nothing a player owns can
 * gain, lose or change them, and an ordinary item can't be turned into one. */
export function dndManagedItemRoots(current: Record<string, unknown>, next: Record<string, unknown>, changed: string[]): string[] {
  const homebrew = [current, next].some((data) => data.customContentKind !== undefined || data.homebrewAbility !== undefined);
  return changed.filter((root) => DND_RAW_ITEM_MANAGED_DATA_ROOTS.has(root) || (homebrew && !ownedHomebrewDetails.has(root)));
}

export function rawPatchManualOverrideReason(value: unknown): { ok: true; value?: string } | { ok: false; error: string } {
  if (value === undefined) return { ok: true };
  if (typeof value !== "string") return { ok: false, error: "manualOverrideReason must be a string of 500 characters or fewer" };
  const normalized = value.trim();
  if (normalized.length > 500) return { ok: false, error: "manualOverrideReason must be a string of 500 characters or fewer" };
  return { ok: true, value: normalized || undefined };
}

export function normalizeAiMemoryPatch(store: StateStore, campaignId: string, rawBody: unknown, create = false): { ok: true; value: NormalizedAiMemoryPatch } | { ok: false; error: string } {
  if (!isRecord(rawBody)) return { ok: false, error: "AI memory body must be a JSON object" };
  const patch: NormalizedAiMemoryPatch = {};
  if (create || "text" in rawBody) {
    const text = normalizeBoundedText(rawBody.text, 4000);
    if (!text) return { ok: false, error: "AI memory text must be 1-4000 characters" };
    patch.text = text;
  }
  if (create || "type" in rawBody) {
    const type = rawBody.type ?? "canon_fact";
    if (!AI_MEMORY_TYPES.includes(type as AiMemoryFactType)) return { ok: false, error: "AI memory type is invalid" };
    patch.type = type as AiMemoryFactType;
  }
  if (create || "visibility" in rawBody) {
    const visibility = rawBody.visibility ?? "gm_only";
    if (visibility !== "public" && visibility !== "gm_only") return { ok: false, error: "AI memory visibility must be public or gm_only" };
    patch.visibility = visibility;
  }
  if ("worldId" in rawBody) {
    if (rawBody.worldId !== null && rawBody.worldId !== undefined && (typeof rawBody.worldId !== "string" || !store.state.worlds.some((world) => world.id === rawBody.worldId && world.campaignId === campaignId))) {
      return { ok: false, error: "AI memory worldId must reference a world in the same campaign" };
    }
    patch.worldId = typeof rawBody.worldId === "string" ? rawBody.worldId : undefined;
  }
  if ("subject" in rawBody) {
    if (rawBody.subject !== null && (typeof rawBody.subject !== "string" || rawBody.subject.trim().length > 300)) return { ok: false, error: "AI memory subject must be null or no longer than 300 characters" };
    patch.subject = typeof rawBody.subject === "string" ? rawBody.subject.trim() || undefined : undefined;
  }
  if ("confidence" in rawBody) {
    if (rawBody.confidence !== null && (typeof rawBody.confidence !== "number" || !Number.isFinite(rawBody.confidence) || rawBody.confidence < 0 || rawBody.confidence > 1)) {
      return { ok: false, error: "AI memory confidence must be null or a number from 0 to 1" };
    }
    patch.confidence = typeof rawBody.confidence === "number" ? rawBody.confidence : undefined;
  }
  if (create || "sourceIds" in rawBody) {
    const sourceIds = normalizedAiMemorySourceIds(rawBody.sourceIds);
    if (!sourceIds) return { ok: false, error: "AI memory sourceIds must be an array of strings" };
    patch.sourceIds = sourceIds;
  }
  if ("source" in rawBody) {
    if (rawBody.source === null || rawBody.source === undefined) patch.source = undefined;
    else if (!isRecord(rawBody.source) || typeof rawBody.source.type !== "string" || !rawBody.source.type.trim() || (rawBody.source.id !== undefined && typeof rawBody.source.id !== "string") || (rawBody.source.label !== undefined && typeof rawBody.source.label !== "string")) {
      return { ok: false, error: "AI memory source must contain a non-empty type and optional string id/label" };
    } else {
      patch.source = { type: rawBody.source.type.trim().slice(0, 80), ...(typeof rawBody.source.id === "string" ? { id: rawBody.source.id.trim().slice(0, 160) } : {}), ...(typeof rawBody.source.label === "string" ? { label: rawBody.source.label.trim().slice(0, 300) } : {}) } satisfies AiMemoryFactSource;
    }
  }
  if ("createdBy" in rawBody) {
    if (typeof rawBody.createdBy !== "string" || !(["user", "ai", "plugin", "system"] as readonly string[]).includes(rawBody.createdBy)) return { ok: false, error: "AI memory createdBy is invalid" };
    patch.createdBy = rawBody.createdBy as NonNullable<AiMemoryFact["createdBy"]>;
  }
  if ("status" in rawBody) {
    if (!AI_MEMORY_STATUSES.includes(rawBody.status as AiMemoryFactStatus)) return { ok: false, error: "AI memory status is invalid" };
    patch.status = rawBody.status as AiMemoryFactStatus;
  }
  return { ok: true, value: patch };
}

export function combatPatchFromBody(body: CombatPatchBody): CombatPatchBody {
  const patch: CombatPatchBody = {};
  if (body.active !== undefined) patch.active = body.active;
  if (body.round !== undefined) patch.round = body.round;
  if (body.turnIndex !== undefined) patch.turnIndex = body.turnIndex;
  if (body.manualTurnOrder !== undefined) patch.manualTurnOrder = body.manualTurnOrder;
  if (body.combatants !== undefined) patch.combatants = body.combatants;
  return patch;
}

export function normalizeTokenLayerPatch(body: Partial<Pick<Token, "layer">>): { patch: Partial<Pick<Token, "layer">> } | { error: string } {
  if (body.layer === undefined) return { patch: {} };
  if (!isTokenLayer(body.layer)) return { error: "Token layer must be map, player, or gm" };
  return { patch: { layer: body.layer } };
}

export function normalizeTokenVisionPatch(body: TokenPatchBody, current?: Partial<Pick<Token, "visionEnabled" | "visionRadius" | "brightVisionRadius" | "dimVisionRadius" | "senses">>): { patch: Partial<Token> } | { error: string } {
  const patch: Partial<Token> = {};
  if (body.visionEnabled !== undefined) {
    if (typeof body.visionEnabled !== "boolean") return { error: "Token visionEnabled must be a boolean" };
    patch.visionEnabled = body.visionEnabled;
  }
  if (body.visionRadius !== undefined) {
    if (!Number.isFinite(body.visionRadius) || body.visionRadius < 0) return { error: "Token visionRadius must be a nonnegative number" };
    patch.visionRadius = body.visionRadius;
  }
  if (body.brightVisionRadius !== undefined) {
    if (body.brightVisionRadius === null) {
      patch.brightVisionRadius = undefined;
    } else {
      if (!Number.isFinite(body.brightVisionRadius) || body.brightVisionRadius <= 0) return { error: "Token brightVisionRadius must be greater than zero" };
      patch.brightVisionRadius = body.brightVisionRadius;
    }
  }
  if (body.dimVisionRadius !== undefined) {
    if (body.dimVisionRadius === null) {
      patch.dimVisionRadius = undefined;
    } else {
      if (!Number.isFinite(body.dimVisionRadius) || body.dimVisionRadius <= 0) return { error: "Token dimVisionRadius must be greater than zero" };
      patch.dimVisionRadius = body.dimVisionRadius;
    }
  }
  if (body.visionCone !== undefined) {
    if (body.visionCone === null) patch.visionCone = undefined;
    else if (!isTokenVisionCone(body.visionCone)) return { error: "Choose a vision cone from 15 to 180 degrees and a facing from 0 up to 360 degrees." };
    else patch.visionCone = { ...body.visionCone };
  }
  if (body.senses !== undefined) {
    if (!Array.isArray(body.senses) || body.senses.length > 10) return { error: "Token senses must be an array of at most 10 entries" };
    const allowedSenseTypes = new Set(["normal", "darkvision", "blindsight", "tremorsense", "truesight"]);
    const senses = body.senses.map((sense) => ({ type: sense?.type, range: sense?.range }));
    if (senses.some((sense) => !allowedSenseTypes.has(sense.type) || !Number.isFinite(sense.range) || sense.range <= 0 || sense.range > 1_000_000)) {
      return { error: "Token senses require a supported type and a range greater than zero" };
    }
    if (new Set(senses.map((sense) => sense.type)).size !== senses.length) return { error: "Token sense types must be unique" };
    patch.senses = senses as Token["senses"];
  }
  const nextEnabled = body.visionEnabled ?? current?.visionEnabled ?? true;
  const nextRadius = patch.visionRadius ?? current?.visionRadius ?? 0;
  const hasBrightPatch = Object.prototype.hasOwnProperty.call(patch, "brightVisionRadius");
  const hasDimPatch = Object.prototype.hasOwnProperty.call(patch, "dimVisionRadius");
  const nextBrightRadius = hasBrightPatch ? patch.brightVisionRadius : current?.brightVisionRadius;
  const nextDimRadius = hasDimPatch ? (patch.dimVisionRadius ?? nextRadius) : (current?.dimVisionRadius ?? nextRadius);
  if (nextEnabled && nextBrightRadius !== undefined && nextBrightRadius >= nextDimRadius) return { error: "Token brightVisionRadius must be less than dimVisionRadius" };
  return { patch };
}

export function tokenMoveOnlyPatch(body: object): boolean {
  return Object.keys(body).every((key) => key === "x" || key === "y" || key === "undo" || key === "expectedUpdatedAt");
}

export function normalizeTokenMovePatch(body: Partial<Pick<Token, "x" | "y">>): { patch: Partial<Pick<Token, "x" | "y">> } | { error: string } {
  const patch: Partial<Pick<Token, "x" | "y">> = {};
  if (body.x !== undefined) {
    if (!Number.isFinite(body.x)) return { error: "Token x must be a finite number" };
    patch.x = body.x;
  }
  if (body.y !== undefined) {
    if (!Number.isFinite(body.y)) return { error: "Token y must be a finite number" };
    patch.y = body.y;
  }
  return { patch };
}

type TokenTabletopError = { error: string; code?: "invalid_request" };

export function rejectTokenTabletopPatch(reply: FastifyReply, { error, code }: TokenTabletopError) {
  return code ? reply.code(400).send({ error: code, message: error }) : badRequest(reply, error);
}

export function normalizeTokenTabletopPatch(body: Partial<Pick<Token, "ownerUserIds" | "notes" | "conditions" | "auras" | "targetedByUserIds">>, campaignUserIds: Set<string>): { patch: Partial<Token> } | TokenTabletopError {
  const patch: Partial<Token> = {};
  if (body.ownerUserIds !== undefined) {
    if (!Array.isArray(body.ownerUserIds)) return { error: "Token owners must be an array" };
    const ownerUserIds = [...new Set(body.ownerUserIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0).map((id) => id.trim()))].slice(0, 50);
    if (ownerUserIds.some((id) => !campaignUserIds.has(id))) return { error: "Token owners must be campaign members" };
    patch.ownerUserIds = ownerUserIds;
  }
  if (body.notes !== undefined) {
    if (typeof body.notes !== "string") return { error: "Token notes must be a string" };
    const notes = body.notes.trim();
    if (notes.length > 2000) return { code: "invalid_request", error: "Token notes must be at most 2000 characters after trimming whitespace." };
    patch.notes = notes;
  }
  if (body.conditions !== undefined) {
    if (!Array.isArray(body.conditions)) return { error: "Token conditions must be an array" };
    const conditions = body.conditions.map((condition) => {
      const record = condition as unknown as Record<string, unknown>;
      const rawName = typeof record.name === "string" ? record.name : typeof record.id === "string" ? record.id : "";
      const name = rawName.trim().slice(0, 80);
      const id = (typeof record.id === "string" ? record.id : name)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);
      return id && name ? { id, name } : undefined;
    });
    if (conditions.some((condition) => condition === undefined)) return { error: "Token conditions require id or name" };
    const byId = new Map(conditions.map((condition) => [condition!.id, condition!]));
    patch.conditions = [...byId.values()].slice(0, 20);
  }
  if (body.auras !== undefined) {
    if (!Array.isArray(body.auras)) return { error: "Token auras must be an array" };
    const auras = body.auras.map((aura) => {
      const record = aura as unknown as Record<string, unknown>;
      const rawName = typeof record.name === "string" ? record.name : typeof record.id === "string" ? record.id : "";
      const name = rawName.trim().slice(0, 80);
      const id = (typeof record.id === "string" ? record.id : name)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);
      const radius = Number(record.radius);
      const color = typeof record.color === "string" && record.color.trim() ? record.color.trim().slice(0, 32) : undefined;
      return id && name && Number.isFinite(radius) && radius >= 0 ? { id, name, radius: Math.round(radius), ...(color ? { color } : {}) } : undefined;
    });
    if (auras.some((aura) => aura === undefined)) return { error: "Token auras require id, name, and non-negative radius" };
    const byId = new Map(auras.map((aura) => [aura!.id, aura!]));
    patch.auras = [...byId.values()].slice(0, 10);
  }
  if (body.targetedByUserIds !== undefined) {
    if (!Array.isArray(body.targetedByUserIds)) return { error: "Token targets must be an array" };
    patch.targetedByUserIds = [...new Set(body.targetedByUserIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0).map((id) => id.trim()))].slice(0, 50);
  }
  return { patch };
}

export function tokenVisionOuterRadius(token: Pick<Token, "visionRadius" | "dimVisionRadius" | "senses">): number {
  return Math.max(token.dimVisionRadius ?? token.visionRadius, ...(token.senses ?? []).map((sense) => sense.range));
}

function normalizedAiMemorySourceIds(value: unknown): string[] | undefined {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 50 || !value.every((item) => typeof item === "string" && item.trim().length > 0)) return undefined;
  return [...new Set(value.map((item) => (item as string).trim().slice(0, 160)))];
}

export function normalizeCombatRewardCreateBody(body: CombatRewardCreateBody): { ok: true; value: { recipientActorIds: string[]; totalXp: number; totalGp: number; loot: string[]; note?: string; expectedUpdatedAt?: string; expectedActorUpdatedAt?: Record<string, string> } } | { ok: false; error: string } {
  const normalizeTotal = (value: unknown, label: string): number | string => {
    if (value === undefined) return 0;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 1_000_000_000) {
      return `${label} must be a non-negative integer no greater than 1000000000`;
    }
    return value;
  };
  const totalXp = normalizeTotal(body.totalXp, "totalXp");
  if (typeof totalXp === "string") return { ok: false, error: totalXp };
  const totalGp = normalizeTotal(body.totalGp, "totalGp");
  if (typeof totalGp === "string") return { ok: false, error: totalGp };
  if (body.recipientActorIds !== undefined && !Array.isArray(body.recipientActorIds)) {
    return { ok: false, error: "recipientActorIds must be an array of actor ids" };
  }
  const rawRecipientActorIds = body.recipientActorIds ?? [];
  if (rawRecipientActorIds.length > 100 || rawRecipientActorIds.some((actorId) => typeof actorId !== "string" || !actorId.trim())) {
    return { ok: false, error: "recipientActorIds must contain at most 100 non-empty actor ids" };
  }
  const recipientActorIds = [...new Set(rawRecipientActorIds.map((actorId) => (actorId as string).trim()))];
  if (body.loot !== undefined && !Array.isArray(body.loot)) return { ok: false, error: "loot must be an array of strings" };
  const rawLoot = body.loot ?? [];
  if (rawLoot.length > 100 || rawLoot.some((entry) => typeof entry !== "string" || !entry.trim() || entry.trim().length > 500)) {
    return { ok: false, error: "loot must contain at most 100 non-empty entries of 500 characters or fewer" };
  }
  const loot = rawLoot.map((entry) => (entry as string).trim());
  if (body.note !== undefined && (typeof body.note !== "string" || body.note.trim().length > 1_000)) {
    return { ok: false, error: "note must be a string of 1000 characters or fewer" };
  }
  const note = typeof body.note === "string" && body.note.trim() ? body.note.trim() : undefined;
  if (totalXp === 0 && totalGp === 0 && loot.length === 0) return { ok: false, error: "A reward must include XP, GP, or loot" };
  if ((totalXp > 0 || totalGp > 0) && recipientActorIds.length === 0) {
    return { ok: false, error: "XP and GP rewards require at least one recipient actor" };
  }
  if (body.expectedUpdatedAt !== undefined && (typeof body.expectedUpdatedAt !== "string" || !body.expectedUpdatedAt.trim())) {
    return { ok: false, error: "expectedUpdatedAt must be a non-empty string" };
  }
  let expectedActorUpdatedAt: Record<string, string> | undefined;
  if (body.expectedActorUpdatedAt !== undefined) {
    if (!isRecord(body.expectedActorUpdatedAt)) return { ok: false, error: "expectedActorUpdatedAt must be an object keyed by actor id" };
    const entries = Object.entries(body.expectedActorUpdatedAt);
    if (entries.length > 100 || entries.some(([actorId, updatedAt]) => !actorId.trim() || typeof updatedAt !== "string" || !updatedAt.trim())) {
      return { ok: false, error: "expectedActorUpdatedAt must map at most 100 actor ids to non-empty revision strings" };
    }
    expectedActorUpdatedAt = Object.fromEntries(entries.map(([actorId, updatedAt]) => [actorId.trim(), (updatedAt as string).trim()]));
  }
  return { ok: true, value: { recipientActorIds, totalXp, totalGp, loot, ...(note ? { note } : {}), ...(typeof body.expectedUpdatedAt === "string" ? { expectedUpdatedAt: body.expectedUpdatedAt.trim() } : {}), ...(expectedActorUpdatedAt ? { expectedActorUpdatedAt } : {}) } };
}

export function boundedDeathSaveCount(value: unknown): number {
  const parsed = Math.floor(Number(value ?? 0));
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(3, parsed));
}

export function normalizeAssetMimeType(value: string | string[] | undefined): string {
  const contentType = Array.isArray(value) ? value[0] : value;
  const mimeType = contentType?.split(";")[0]?.trim().toLowerCase();
  return mimeType && mimeType.length > 0 ? mimeType : "application/octet-stream";
}

export function normalizeAssetFolder(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 80) : undefined;
}

export function normalizeAssetTags(value: unknown): string[] {
  const values = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  return [
    ...new Set(
      values
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
        .map((item) => item.slice(0, 40)),
    ),
  ].slice(0, 12);
}

export function dndManagedDataBoundaryError<T extends Record<string, unknown>>(
  result: Dnd5eSrdManagedDataParseResult<T>,
  allowReviewedRulesOverride = false
): string | undefined {
  if (result.ok) return undefined;
  const blocking = result.issues.find((entry) => !allowReviewedRulesOverride || !entry.code.startsWith("rules."));
  if (!blocking) return undefined;
  return `D&D ${result.source.entityKind} ${result.source.entityId || "(unknown)"} schema ${result.source.schemaVersion} validation failed at ${blocking.path || "/"} (${blocking.code}): ${blocking.message}`;
}

export function normalizeCombatEffectScheduleInput(body: CombatEffectScheduleBody | undefined): { ok: true; value: { phase: RulesEffectScheduleTiming; now: string; saveOutcomes?: Record<string, "success" | "failure"> } } | { ok: false; message: string } {
  const phase = body?.phase;
  if (phase !== "start_turn" && phase !== "end_turn" && phase !== "start_round" && phase !== "end_round" && phase !== "initiative_count" && phase !== "time" && phase !== "manual") {
    return { ok: false, message: "phase must be a supported scheduled-effect timing" };
  }
  const now = body?.now === undefined ? nowIso() : normalizeNonEmptyString(body.now);
  if (!now || !Number.isFinite(Date.parse(now))) return { ok: false, message: "now must be a valid date-time" };
  const normalizedSaveOutcomes = normalizeCombatSaveOutcomes(body?.saveOutcomes);
  if (!normalizedSaveOutcomes.ok) return normalizedSaveOutcomes;
  return { ok: true, value: { phase, now: new Date(now).toISOString(), ...(normalizedSaveOutcomes.value ? { saveOutcomes: normalizedSaveOutcomes.value } : {}) } };
}

export function normalizeCombatSaveOutcomes(value: unknown): { ok: true; value?: Record<string, "success" | "failure"> } | { ok: false; message: string } {
  if (value === undefined) return { ok: true };
  if (!isRecord(value)) return { ok: false, message: "saveOutcomes must be an object" };
  const saveOutcomes: Record<string, "success" | "failure"> = {};
  for (const [eventId, outcome] of Object.entries(value)) {
    if (!eventId.trim() || eventId.length > 300 || (outcome !== "success" && outcome !== "failure")) {
      return { ok: false, message: "saveOutcomes values must be success or failure" };
    }
    saveOutcomes[eventId] = outcome;
  }
  if (Object.keys(saveOutcomes).length > 100) return { ok: false, message: "saveOutcomes supports at most 100 events" };
  return { ok: true, ...(Object.keys(saveOutcomes).length > 0 ? { value: saveOutcomes } : {}) };
}

export function normalizeConditionId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function normalizeSpellHelperOptions(options: Record<string, unknown>): NonNullable<Parameters<typeof previewDnd5eSrdSpellHelper>[0]["options"]> {
  const normalized: NonNullable<Parameters<typeof previewDnd5eSrdSpellHelper>[0]["options"]> = {};
  if (typeof options.roundsHeld === "number" && Number.isFinite(options.roundsHeld)) normalized.roundsHeld = Math.max(0, Math.min(10, Math.floor(options.roundsHeld)));
  if (isRecord(options.dartAssignments)) {
    const assignments: Record<string, number> = {};
    for (const [actorId, count] of Object.entries(options.dartAssignments).slice(0, 100)) {
      if (actorId.trim() && typeof count === "number" && Number.isInteger(count) && count >= 0 && count <= 100) assignments[actorId] = count;
    }
    normalized.dartAssignments = assignments;
  }
  return normalized;
}
