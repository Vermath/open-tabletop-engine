import { validTableEntries } from "./rollable-tables.js";
import { validArchivedCardDeck } from "./card-deck-validation.js";
import { isTokenFaceList, validSoundZones } from "@open-tabletop/core";
import { validMapPinCollection } from "./scene-map-pins.js";
import { validRunSteps, rollableTableLimits, terrainSurfaces, validSceneMix, type TableDrawReceipt } from "@open-tabletop/api-contracts";
import { validPhases } from "./scene-phases.js";
import { archivedMixSourcesMatch } from "./scene-mix.js";
import { isMapVideoMetadata, isMapVideoMimeType, isSceneDaylight, isSceneWeather, isTokenLamp, isTokenVisionCone, mapVideoLimits, validWallSight } from "@open-tabletop/core";
import { validArchivedTableRules } from "./table-rules-validation.js";
import { validArchivedTableClock } from "./table-tools.js";
import { validArchivedHistory } from "./character-history-archive.js";
import { validForegroundCollection } from "./scene-foreground.js";
import { validDoorAccess } from "./door-offers.js";
import { pairedLink, validArchivedLevels } from "./scene-levels.js";
import type { AudioTrack, MapAsset, Scene, Token } from "@open-tabletop/core";
import { createHash } from "node:crypto";
import { sceneGridTypes, emptyState, matchesInlineRoll, validMacroInvitation, validSpeakerName, type Actor, type CampaignArchive, type EngineState, type Item } from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, validateDnd5eSrdActor, validateDnd5eSrdItem } from "@open-tabletop/system-sdk";
import { assertDeclarativeArchiveSystemRequirements, DeclarativeArchiveDependencyError } from "./declarative-system-archive.js";

type ArchiveValidationResult =
  | { ok: true; value: CampaignArchive }
  | { ok: false; error: string };

type FieldRule = {
  field: string;
  valid: (value: unknown) => boolean;
  expected: string;
};

const nonEmptyString = (value: unknown): boolean => typeof value === "string" && value.trim().length > 0;
const stringValue = (value: unknown): boolean => typeof value === "string";
const booleanValue = (value: unknown): boolean => typeof value === "boolean";
const finiteNumber = (value: unknown): boolean => typeof value === "number" && Number.isFinite(value);
const positiveNumber = (value: unknown): boolean => finiteNumber(value) && (value as number) > 0;
const nonNegativeNumber = (value: unknown): boolean => finiteNumber(value) && (value as number) >= 0;
const nonNegativeInteger = (value: unknown): boolean => Number.isInteger(value) && (value as number) >= 0;
const recordValue = (value: unknown): boolean => isRecord(value);
const arrayValue = (value: unknown): boolean => Array.isArray(value);

function sceneStates(scene: Record<string, unknown>): Record<string, unknown>[] {
  const history = Array.isArray(scene.sceneEditHistory) ? scene.sceneEditHistory : [];
  return [scene, ...history.flatMap((entry) => isRecord(entry) && isRecord(entry.state) ? [entry.state] : [])];
}
const stringArray = (value: unknown): boolean => Array.isArray(value) && value.every(nonEmptyString);
const timestamp = (value: unknown): boolean => typeof value === "string" && Number.isFinite(Date.parse(value));
const oneOf = (...values: string[]) => (value: unknown): boolean => typeof value === "string" && values.includes(value);

// A receipt describes the pool at draw time. The table can be edited or
// deleted later, so neither the live rows nor their current weights apply.
function validDrawReceipt(value: unknown): value is TableDrawReceipt {
  return isRecord(value) && Object.keys(value).length === 5 && nonEmptyString(value.tableId) && timestamp(value.tableUpdatedAt)
    && typeof value.entryIndex === "number" && nonNegativeInteger(value.entryIndex) && value.entryIndex < rollableTableLimits.rows
    && typeof value.ticketCount === "number" && Number.isInteger(value.ticketCount)
    && value.ticketCount <= rollableTableLimits.rows * rollableTableLimits.weight
    && typeof value.ticket === "number" && Number.isInteger(value.ticket) && value.ticket >= 1 && value.ticket <= value.ticketCount;
}

function validTableDraws(message: Record<string, unknown>): boolean {
  const draws: unknown = message.tableDraws;
  if (message.type !== "system" || message.visibility === "whisper" || message.rollId !== undefined || message.cardDeckId !== undefined ||
      !Array.isArray(message.recipientUserIds) || message.recipientUserIds.length ||
      !Array.isArray(draws) || !draws.length || draws.length > rollableTableLimits.unique || !draws.every(validDrawReceipt)) return false;
  const first = draws[0]!;
  if (first.tableId !== message.rollableTableId) return false;
  const tables = new Set(draws.map((draw) => draw.tableId));
  if (tables.size > 1) return tables.size === draws.length && tables.size <= 1 + rollableTableLimits.linked;
  return new Set(draws.map((draw) => draw.entryIndex)).size === draws.length &&
    draws.every((draw, i) => draw.tableUpdatedAt === first.tableUpdatedAt && (!i || draw.ticketCount < draws[i - 1]!.ticketCount));
}

const id = (field: string): FieldRule => ({ field, valid: nonEmptyString, expected: "a non-empty identifier" });
const text = (field: string): FieldRule => ({ field, valid: stringValue, expected: "a string" });
const name = (field: string): FieldRule => ({ field, valid: nonEmptyString, expected: "a non-empty string" });
const number = (field: string): FieldRule => ({ field, valid: finiteNumber, expected: "a finite number" });
const positive = (field: string): FieldRule => ({ field, valid: positiveNumber, expected: "a positive finite number" });
const nonNegative = (field: string): FieldRule => ({ field, valid: nonNegativeNumber, expected: "a non-negative finite number" });
const integer = (field: string): FieldRule => ({ field, valid: nonNegativeInteger, expected: "a non-negative integer" });
const bool = (field: string): FieldRule => ({ field, valid: booleanValue, expected: "a boolean" });
const object = (field: string): FieldRule => ({ field, valid: recordValue, expected: "an object" });
const array = (field: string): FieldRule => ({ field, valid: arrayValue, expected: "an array" });
const ids = (field: string): FieldRule => ({ field, valid: stringArray, expected: "an array of non-empty identifiers" });
const enumeration = (field: string, ...values: string[]): FieldRule => ({
  field,
  valid: oneOf(...values),
  expected: `one of ${values.join(", ")}`
});

const timestampRules: FieldRule[] = [
  { field: "createdAt", valid: timestamp, expected: "a valid timestamp" },
  { field: "updatedAt", valid: timestamp, expected: "a valid timestamp" }
];

const archiveRecordRules: Partial<Record<keyof EngineState, FieldRule[]>> = {
  users: [name("displayName")],
  campaigns: [
    id("ownerUserId"),
    name("name"),
    text("description"),
    id("defaultSystemId"),
    enumeration("visibility", "private", "invite_only", "public")
  ],
  members: [id("campaignId"), id("userId"), enumeration("role", "owner", "gm", "assistant_gm", "player", "observer", "plugin", "ai_assistant")],
  worlds: [id("campaignId"), name("name"), text("description")],
  scenes: [
    id("campaignId"),
    name("name"),
    positive("width"),
    positive("height"),
    enumeration("gridType", ...sceneGridTypes),
    positive("gridSize"),
    bool("active"),
    number("sortOrder"),
    array("fog"),
    array("walls"),
    array("lights"),
    object("metadata")
  ],
  assets: [id("campaignId"), name("name"), text("url"), name("mimeType"), integer("sizeBytes")],
  tokens: [
    id("sceneId"),
    name("name"),
    number("x"),
    number("y"),
    positive("width"),
    positive("height"),
    number("rotation"),
    bool("hidden"),
    bool("locked"),
    bool("visionEnabled"),
    nonNegative("visionRadius"),
    enumeration("disposition", "friendly", "neutral", "hostile"),
    object("metadata")
  ],
  actors: [id("campaignId"), id("systemId"), name("type"), name("name"), object("data"), object("permissions")],
  characterHistories: [id("campaignId"), id("actorId"), id("systemId")],
  characterTransfers: [
    id("campaignId"),
    id("actorId"),
    id("toUserId"),
    id("initiatedByUserId"),
    { field: "actorUpdatedAt", valid: timestamp, expected: "a valid timestamp" },
    enumeration("status", "pending", "accepted", "declined", "cancelled")
  ],
  items: [id("campaignId"), id("systemId"), name("type"), name("name"), object("data")],
  journals: [
    id("campaignId"),
    name("title"),
    text("body"),
    enumeration("visibility", "gm_only", "public", "specific_players", "specific_characters"),
    ids("visibleToUserIds"),
    ids("visibleToActorIds"),
    { field: "tags", valid: stringArray, expected: "an array of strings" },
    id("createdBy"),
    id("updatedBy")
  ],
  handouts: [
    id("campaignId"),
    name("title"),
    text("body"),
    enumeration("visibility", "gm_only", "public", "specific_players", "specific_characters"),
    ids("assetIds")
  ],
  chat: [
    id("campaignId"),
    id("userId"),
    enumeration("type", "plain", "emote", "whisper", "roll", "system", "gm", "ooc", "ai", "plugin"),
    text("body"),
    enumeration("visibility", "public", "gm_only", "whisper"),
    ids("recipientUserIds")
  ],
  rolls: [id("campaignId"), id("userId"), name("formula"), enumeration("visibility", "public", "gm_only", "whisper"), array("terms"), number("total")],
  cardDecks: [id("campaignId"), object("input")],
  tokenFaceSets: [id("campaignId"), id("tokenId"), { field: "faces", valid: isTokenFaceList, expected: "2–12 distinct token faces with short private labels" }],
  rollableTables: [id("campaignId"), { field: "name", valid: (value) => typeof value === "string" && value.trim().length > 0 && value.length <= 100, expected: "a table name of 1 to 100 characters" },
    enumeration("category", "loot", "encounter", "rumor"), enumeration("visibility", "public", "gm_only"),
    { field: "entries", valid: validTableEntries, expected: "1 to 100 weighted text entries" }],
  diceMacros: [id("campaignId"), id("createdBy"), name("name"), name("formula"), enumeration("visibility", "public", "gm_only")],
  audioTracks: [
    id("campaignId"),
    id("createdBy"),
    name("name"),
    text("url"),
    enumeration("kind", "music", "ambient", "sfx"),
    bool("loop"),
    bool("playing"),
    nonNegative("volume")
  ],
  encounters: [id("campaignId"), name("name"), text("summary"), ids("tokenIds")],
  tableRules: [id("campaignId")],
  tableClocks: [id("campaignId")],
  campaignSessions: [
    id("campaignId"),
    enumeration("status", "planned", "live", "completed"),
    name("title"),
    integer("number"),
    text("agenda"),
    text("notes"),
    ids("sceneIds"),
    ids("encounterIds"),
    id("createdBy"),
    id("updatedBy")
  ],
  combats: [id("campaignId"), bool("active"), integer("round"), integer("turnIndex"), array("combatants")],
  compendia: [id("systemId"), name("name"), array("entries")],
  proposals: [
    id("campaignId"),
    enumeration("createdByType", "user", "ai", "plugin"),
    name("title"),
    text("summary"),
    enumeration("status", "draft", "pending", "approved", "rejected", "applied", "reverted"),
    array("changesJson"),
    object("diffJson"),
    bool("approvalRequired")
  ],
  aiThreads: [id("campaignId"), id("userId"), name("provider"), name("title")],
  aiEvaluations: [
    id("campaignId"),
    id("userId"),
    id("threadId"),
    name("provider"),
    name("name"),
    enumeration("status", "passed", "failed"),
    number("score"),
    text("summary"),
    array("checks")
  ],
  aiMemory: [id("campaignId"), text("text"), enumeration("visibility", "gm_only", "public", "specific_players", "specific_characters"), ids("sourceIds")],
  aiToolCalls: [id("threadId"), name("toolName"), enumeration("status", "started", "completed", "failed")],
  auditLogs: [enumeration("actorType", "user", "ai", "plugin", "system"), name("action"), name("targetType")],
  permissionGrants: [
    enumeration("subjectType", "user", "role", "plugin", "ai_assistant"),
    id("subjectId"),
    id("campaignId"),
    { field: "permissions", valid: stringArray, expected: "an array of permission names" }
  ],
  pluginStorage: [id("campaignId"), id("pluginId"), name("key"), enumeration("updatedByType", "user", "plugin"), id("updatedById")],
  contentImports: [id("campaignId"), enumeration("status", "previewed", "applied", "rolled_back", "deleted"), object("source"), array("entities"), ids("selectedEntityIds"), array("appliedRecords")],
  fogPresets: [id("campaignId"), name("name"), array("regions"), object("metadata")]
};

type ActiveRecord = Pick<Scene, "id" | "campaignId" | "active">;

/** Check only the rows being written, but include retained active records
 * when projecting an import with skipped conflicts or partial collections. */
function activationOverlap(incoming: readonly ActiveRecord[], current: readonly ActiveRecord[]) {
  const activating = new Set<string>();
  for (const record of incoming) {
    if (!record.active) continue;
    if (activating.has(record.campaignId)) return "source";
    activating.add(record.campaignId);
  }
  if (!activating.size || !current.length) return;
  const replacing = new Set(incoming.map((record) => record.id));
  if (current.some((record) => record.active && activating.has(record.campaignId) && !replacing.has(record.id))) return "merge";
}

export function archiveCombatIssue(incoming: readonly ActiveRecord[], current: readonly ActiveRecord[] = []) {
  const issue = activationOverlap(incoming, current);
  if (issue === "source") return "The source has multiple active combats. End all but one before exporting or copying the campaign.";
  if (issue === "merge") return "This import would leave multiple active combats. End the current combat first or import a separate copy.";
}

/** Each campaign has one shared player map. Occupied linked floors use arrivals instead. */
export function archiveActivationIssue(incoming: readonly Scene[], current: readonly Scene[] = []) {
  const issue = activationOverlap(incoming, current);
  if (issue === "source") {
    return "The source has multiple active scenes. In Manage → Scenes, select the active map to keep and choose Save. Export or duplicate the campaign again.";
  }
  if (issue === "merge") {
    return "This import would leave multiple active scenes. In Manage → Scenes, activate the map from the archive first, or choose Save if it is already active. For a full archive you can also choose New independent campaign.";
  }
}

/** Check the archive on its own, then the effective upsert after scoping and
 * conflict filtering. A retained floor can point at a replaced floor or token. */
export function archiveLevelIssue(
  incoming: Pick<EngineState, "scenes" | "tokens">,
  host?: { state: EngineState; canManage(campaignId: string): boolean },
) {
  if (!incoming.scenes.length && !incoming.tokens.length) return;
  const hasLevels = (scene: Scene): scene is Scene & Required<Pick<Scene, "levels">> => !!scene.levels;
  const linked = incoming.scenes.filter(hasLevels);
  const existing = host?.state.scenes.filter(hasLevels) ?? [];
  if (!linked.length && !existing.length) return;
  const scenes = new Map(incoming.scenes.map((scene) => [scene.id, scene]));
  const tokens = new Map(incoming.tokens.map((token) => [token.id, token.sceneId]));
  if (host) {
    const edited = new Set(linked.map((scene) => scene.campaignId));
    for (const scene of existing) {
      if (scenes.has(scene.id)) edited.add(scene.campaignId);
      else if (scene.levels.links.some((link) => scenes.has(link.destinationSceneId)) ||
        scene.levels.arrivals?.some((id) => tokens.has(id))) linked.push(scene);
    }
    if (host.state.campaigns.some(({ id }) => edited.has(id) && !host.canManage(id))) return "forbidden";
    if (!linked.length) return;
    for (const scene of existing) if (!scenes.has(scene.id)) scenes.set(scene.id, scene);
    if (linked.some((scene) => scene.levels.arrivals?.length)) {
      for (const token of host.state.tokens) if (!tokens.has(token.id)) tokens.set(token.id, token.sceneId);
    }
  }
  for (const scene of linked) {
    for (const link of scene.levels.links) {
      const other = scenes.get(link.destinationSceneId);
      if (!other || !pairedLink(scene, link, other)) return "Each passage must join two floors in the same campaign with matching endpoints";
    }
    if (scene.levels.arrivals?.some((id) => tokens.get(id) !== scene.id)) return "Each traveller must be on the floor it entered";
  }
}

/**
 * Campaign archives are JSON objects and are intentionally extensible, but
 * records that enter EngineState must satisfy the required runtime shape. This
 * validation runs before identity normalization, object writes, or state merge.
 */
export function validateCampaignArchiveShape(
  value: unknown,
  options: { maxAssetBytes: number }
): ArchiveValidationResult {
  if (!isRecord(value) || typeof value.format !== "string" || typeof value.version !== "string" || !isRecord(value.manifest) || !isRecord(value.data)) {
    return { ok: false, error: "Campaign archive must include format, version, manifest, and data" };
  }
  const manifest = value.manifest;
  const data = value.data;
  if (!timestamp(value.exportedAt)) return { ok: false, error: "Campaign archive exportedAt must be a valid timestamp" };

  const manifestRules: FieldRule[] = [
    id("campaignId"),
    name("name"),
    name("schemaVersion"),
    integer("assetCount")
  ];
  for (const rule of manifestRules) {
    if (!rule.valid(manifest[rule.field])) {
      return { ok: false, error: `Campaign archive manifest ${rule.field} must be ${rule.expected}` };
    }
  }
  if (manifest.assetFileCount !== undefined && !nonNegativeInteger(manifest.assetFileCount)) {
    return { ok: false, error: "Campaign archive manifest assetFileCount must be a non-negative integer" };
  }

  try { assertDeclarativeArchiveSystemRequirements(manifest.systemRequirements); }
  catch (error) {
    if (!(error instanceof DeclarativeArchiveDependencyError)) throw error;
    return { ok: false, error: error.message };
  }

  const defaults = emptyState() as unknown as Record<string, unknown>;
  for (const [collection, defaultValue] of Object.entries(defaults)) {
    if (!Array.isArray(defaultValue)) continue;
    const records = data[collection];
    if (records === undefined) continue;
    if (!Array.isArray(records)) return { ok: false, error: `Campaign archive ${collection} must be an array` };
    if (collection === "characterPlans" && records.length > 0) {
      return { ok: false, error: "Private character plans belong to the original table" };
    }
    if (["rulebooks", "rulebookEntries", "bookReadings", "bookReadingPages", "bookReadingEntries", "beyondCopies", "beyondBooks"].includes(collection) && records.length > 0) {
      return { ok: false, error: "Saved books belong to the original server" };
    }
    if (collection === "partyRests" && records.length > 0) {
      return { ok: false, error: "Live party rests belong to the original table" };
    }
    if (collection === "detectionChecks" && records.length > 0) {
      return { ok: false, error: "Private detection checks belong to the original table" };
    }
    if (collection === "diceReviews" && records.length > 0) {
      return { ok: false, error: "Held dice belong to the original table" };
    }
    if ((collection === "pushSubscriptions" || collection === "pushKeys") && records.length > 0) {
      return { ok: false, error: "Browser notification addresses belong to the original server" };
    }
    if (collection === "aiInstallationPolicies" && records.length > 0) {
      return { ok: false, error: "Server AI settings belong to the original server" };
    }
    if (collection === "partyRollRequests" && records.length > 0) {
      return { ok: false, error: "Live party roll requests belong to the original table" };
    }
    if (collection === "combatZones" && records.length > 0) {
      return { ok: false, error: "Armed areas and pending saves belong to the original combat" };
    }
    if (collection === "areaSpells" && records.length > 0) {
      return { ok: false, error: "Pending area spells belong to the original table" };
    }
    if (collection === "opportunityAttacks" && records.length > 0) {
      return { ok: false, error: "Pending opportunity attacks belong to the original table" };
    }
    if (collection === "tableTools" && records.length > 0) {
      return { ok: false, error: "Live table tools and ballots belong to the original table" };
    }
    if (collection === "sceneMemories" && records.length > 0) {
      return { ok: false, error: "Map memories belong to the original table" };
    }
    if (collection === "doorRequests" && records.length > 0) {
      return { ok: false, error: "Live door requests belong to the original table" };
    }
    if (collection === "pluginRecoveries" && records.length > 0) {
      return { ok: false, error: "Plugin recovery data belongs to the original campaign" };
    }
    if (collection === "campaignArchiveImportOperations" && records.length > 0) {
      return { ok: false, error: "Campaign archive operational recovery data is not portable" };
    }
    const seenIds = new Set<string>();
    const rules = archiveRecordRules[collection as keyof EngineState] ?? [];
    for (let index = 0; index < records.length; index += 1) {
      const record = records[index];
      if (!isRecord(record) || !nonEmptyString(record.id)) {
        return { ok: false, error: `Campaign archive ${collection} record ${index + 1} must be an object with a non-empty id` };
      }
      const recordId = record.id as string;
      if (seenIds.has(recordId)) return { ok: false, error: `Campaign archive ${collection} contains duplicate id ${recordId}` };
      seenIds.add(recordId);
      for (const rule of [...rules, ...timestampRules]) {
        if (!rule.valid(record[rule.field])) {
          return { ok: false, error: `Campaign archive ${collection} record ${recordId} field ${rule.field} must be ${rule.expected}` };
        }
      }
      const nestedError = validateNestedArchiveRecord(collection, record);
      if (nestedError) return { ok: false, error: `Campaign archive ${collection} record ${recordId}: ${nestedError}` };
      const dndValidationError = validateDndArchiveRecord(collection, record);
      if (dndValidationError) return { ok: false, error: `Campaign archive ${collection} record ${recordId}: ${dndValidationError}` };
    }
  }

  const assets = Array.isArray(data.assets) ? data.assets.filter(isRecord) : [];
  if (manifest.assetCount !== assets.length) {
    return { ok: false, error: `Campaign archive manifest assetCount ${manifest.assetCount} does not match ${assets.length} asset records` };
  }
  const campaigns = Array.isArray(data.campaigns) ? data.campaigns.filter(isRecord) : [];
  if (campaigns.length > 0 && !campaigns.some((campaign) => campaign.id === manifest.campaignId)) {
    return { ok: false, error: `Campaign archive manifest campaignId ${manifest.campaignId} does not match an archived campaign` };
  }

  const records = data as Partial<EngineState>;
  if (records.chat?.some((message) => message.macroInvite !== undefined && !validMacroInvitation(message))) {
    return { ok: false, error: "A macro invitation must be a plain public prompt with only its macro ID and revision" };
  }
  if (records.chat?.some((message) => "speakAs" in message || (message.speakerName !== undefined &&
      (!validSpeakerName(message.speakerName) || !["plain", "emote", "gm", "whisper"].includes(message.type) ||
        message.cardDeckId || message.rollableTableId || (message.rollId && message.inlineRollAt === undefined))))) {
    return { ok: false, error: "Character chat may include only a single-line speaker name beside the original sender" };
  }
  if (records.chat?.some((message) => message.inlineRollAt !== undefined)) {
    const rolls = new Map(records.rolls?.map((roll) => [roll.id, roll]));
    for (const message of records.chat) {
      if (message.inlineRollAt === undefined) continue;
      const roll = message.rollId && rolls.get(message.rollId);
      if (!roll || !matchesInlineRoll(message, roll)) {
        return { ok: false, error: `Chat message ${message.id} must match its linked inline roll, author and audience` };
      }
    }
  }

  const files = value.files ?? [];
  if (!Array.isArray(files)) return { ok: false, error: "Campaign archive files must be an array" };
  if (manifest.assetFileCount !== undefined && manifest.assetFileCount !== files.length) {
    return { ok: false, error: `Campaign archive manifest assetFileCount ${manifest.assetFileCount} does not match ${files.length} embedded files` };
  }
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  if (Array.isArray(data.tokens) && data.tokens.some((record) => isRecord(record) && record.lamp !== undefined && !isTokenLamp(record.lamp))) {
    return { ok: false, error: "Archived token has an invalid carried light" };
  }
  if (Array.isArray(data.tokens) && data.tokens.some((record) => isRecord(record) && record.visionCone !== undefined && !isTokenVisionCone(record.visionCone))) {
    return { ok: false, error: "Archived token has an invalid vision cone" };
  }
  for (const collection of [data.tokens, data.actors]) {
    if (!Array.isArray(collection)) continue;
    if (collection.some((record) => isRecord(record) && isMapVideoMimeType(assetsById.get(record.imageAssetId)?.mimeType))) {
      return { ok: false, error: "Archive actor and token images cannot reference video maps" };
    }
  }
  const sceneRecords = Array.isArray(data.scenes) ? data.scenes.filter(isRecord) : [];
  if (sceneRecords.some((scene) => scene.sceneMix !== undefined || scene.scenePhases !== undefined)) {
    const sources = (Array.isArray(data.audioTracks) ? data.audioTracks.filter(isRecord) : []) as unknown as AudioTrack[];
    const tracks = new Map(sources.map((track) => [track.id, track]));
    const filesById = assetsById as unknown as ReadonlyMap<string, MapAsset>;
    if ((sceneRecords as unknown as Scene[]).some((scene) => !archivedMixSourcesMatch(scene, tracks, filesById))) {
      return { ok: false, error: "Archive scene mix must use matching campaign tracks and audio assets" };
    }
  }
  if (sceneRecords.some((scene) => scene.levels)) {
    const issue = archiveLevelIssue({
      scenes: sceneRecords as unknown as Scene[],
      tokens: Array.isArray(data.tokens) ? data.tokens as Token[] : [],
    });
    if (issue) return { ok: false, error: issue };
  }
  for (const scene of sceneRecords) {
    for (const tile of sceneStates(scene).flatMap((state) => Array.isArray(state.foregroundTiles) ? state.foregroundTiles : [])) {
      if (!tile.imageAssetId) continue;
      const image = assetsById.get(tile.imageAssetId);
      if (!image || image.campaignId !== scene.campaignId || typeof image.mimeType !== "string" || !/^image\/(png|jpeg|webp|avif|gif)$/i.test(image.mimeType)) {
        return { ok: false, error: "Archive foreground images must reference image assets in the same campaign" };
      }
    }
  }
  const seenFileAssetIds = new Set<string>();
  let embeddedAssetBytes = 0;
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (!isRecord(file) || !nonEmptyString(file.assetId) || !nonEmptyString(file.name) || !nonEmptyString(file.mimeType) ||
      !nonNegativeInteger(file.sizeBytes) || !nonEmptyString(file.checksum) || file.encoding !== "base64" || typeof file.data !== "string") {
      return { ok: false, error: `Campaign archive file ${index + 1} must be a valid base64 asset record` };
    }
    const assetId = file.assetId as string;
    const fileSizeBytes = file.sizeBytes as number;
    const fileData = file.data;
    const fileChecksum = file.checksum as string;
    if (fileSizeBytes > options.maxAssetBytes) {
      return { ok: false, error: `Campaign archive file ${assetId} exceeds the configured per-asset limit` };
    }
    embeddedAssetBytes += fileSizeBytes;
    if (embeddedAssetBytes > campaignArchiveEmbeddedAssetMaxBytes()) {
      return { ok: false, error: "Campaign archive embedded assets exceed the configured aggregate limit" };
    }
    const actualChecksum = canonicalBase64Checksum(fileData, fileSizeBytes);
    if (!actualChecksum) {
      return { ok: false, error: `Campaign archive file ${assetId} contains invalid base64 data` };
    }
    if (!/^sha256:[a-f0-9]{64}$/.test(fileChecksum)) {
      return { ok: false, error: `Campaign archive file ${assetId} checksum must use sha256:<hex>` };
    }
    if (actualChecksum !== fileChecksum) {
      return { ok: false, error: `Archive asset file restore failed: Archive file checksum mismatch: ${assetId}` };
    }
    if (seenFileAssetIds.has(assetId)) return { ok: false, error: `Campaign archive contains duplicate embedded file for asset ${assetId}` };
    seenFileAssetIds.add(assetId);
    const asset = assetsById.get(assetId);
    if (!asset) return { ok: false, error: `Campaign archive file ${assetId} does not match an asset record` };
    if (asset.sizeBytes !== fileSizeBytes || asset.mimeType !== file.mimeType) {
      return { ok: false, error: `Campaign archive file ${assetId} metadata does not match its asset record` };
    }
    if (asset.checksum !== undefined && asset.checksum !== actualChecksum) {
      return { ok: false, error: `Archive asset file restore failed: Asset metadata checksum mismatch: ${assetId}` };
    }
  }

  return { ok: true, value: value as unknown as CampaignArchive };
}

function validateDndArchiveRecord(collection: string, record: Record<string, unknown>): string | undefined {
  if (record.systemId !== DND_5E_SRD_SYSTEM_ID || (collection !== "actors" && collection !== "items")) return undefined;
  const report = collection === "actors"
    ? validateDnd5eSrdActor(record as unknown as Actor)
    : validateDnd5eSrdItem(record as unknown as Item);
  // An archive restore is an authoritative state transition. Missing required
  // D&D fields are therefore just as blocking as invalid present fields. Older
  // archive versions must be upgraded explicitly before they can be accepted;
  // silently persisting an incomplete actor/item makes a successful restore
  // unusable and defeats the portability promise.
  const blocking = report.issues.find((entry) => entry.severity === "error");
  if (!blocking) return undefined;
  return `D&D ${report.rulesVersion} schema ${report.schemaVersion} validation failed at ${blocking.path || "/"} (${blocking.code}): ${blocking.message}`;
}

export function campaignArchiveImportMaxBytes(): number {
  const configured = process.env.OTTE_CAMPAIGN_ARCHIVE_IMPORT_MAX_BYTES?.trim();
  if (!configured) return 64 * 1024 * 1024;
  const parsed = Number(configured);
  if (!Number.isFinite(parsed)) return 64 * 1024 * 1024;
  return Math.max(2 * 1024 * 1024, Math.min(256 * 1024 * 1024, Math.floor(parsed)));
}

export function campaignArchiveEmbeddedAssetMaxBytes(): number {
  const configured = process.env.OTTE_CAMPAIGN_ARCHIVE_EMBEDDED_ASSET_MAX_BYTES?.trim();
  if (!configured) return 48 * 1024 * 1024;
  const parsed = Number(configured);
  if (!Number.isFinite(parsed)) return 48 * 1024 * 1024;
  return Math.max(1 * 1024 * 1024, Math.min(192 * 1024 * 1024, Math.floor(parsed)));
}

export function campaignArchiveAssetMaxFiles(): number {
  const configured = process.env.OTTE_CAMPAIGN_ARCHIVE_ASSET_MAX_FILES?.trim();
  if (!configured) return 10_000;
  const parsed = Number(configured);
  if (!Number.isFinite(parsed)) return 10_000;
  return Math.max(1, Math.min(100_000, Math.floor(parsed)));
}

function validateNestedArchiveRecord(collection: string, record: Record<string, unknown>): string | undefined {
  if (collection === "tokens" && ("tokenFaces" in record || "faceChange" in record || "tokenFaceSets" in record || "faces" in record)) {
    return "Private token faces must be separate from public tokens";
  }
  if (collection === "campaignSessions" && record.runSteps !== undefined && !validRunSteps(record.runSteps)) {
    return "Invalid session steps";
  }
  if (collection === "tokenFaceSets" && Object.keys(record).some((key) => !["id", "campaignId", "tokenId", "faces", "createdAt", "updatedAt"].includes(key))) {
    return "Unknown token face set field";
  }
  if (collection === "cardDecks" && !validArchivedCardDeck(record)) return "Expected a valid deck definition without live hands, piles or draw order";
  if (collection === "rolls" && record.requiresChatModeration !== undefined && record.requiresChatModeration !== true) {
    return "requiresChatModeration must be true when present";
  }
  if (collection === "rolls" && record.hasPrivateChatLink !== undefined) return "hasPrivateChatLink is a response-only field";
  if (collection === "chat" && record.cardDeckId !== undefined && !nonEmptyString(record.cardDeckId)) return "cardDeckId must be an identifier";
  if (collection === "tableRules" && !validArchivedTableRules(record)) return "Table rules must be disabled drafts with no history or authorizations";
  if (collection === "tableClocks" && !validArchivedTableClock(record)) return "Invalid progress clock";
  if (collection === "characterHistories" && !validArchivedHistory(record)) return "Invalid advancement history. Only summaries can be imported.";
  if (collection === "chat" && record.rollableTableId !== undefined && !nonEmptyString(record.rollableTableId)) return "rollableTableId must be an identifier";
  if (collection === "chat" && record.tableDraws !== undefined && !validTableDraws(record)) return "Invalid rollable table draw receipts";
  if (collection === "journals") {
    if (record.kind !== undefined && !oneOf("folder", "entry")(record.kind)) return "kind must be folder or entry";
    if (record.canonStatus !== undefined && !oneOf("draft", "in_review", "canonical", "rejected")(record.canonStatus)) return "canonStatus must be a supported review state";
    if (record.revision !== undefined && (!Number.isInteger(record.revision) || (record.revision as number) < 1)) return "revision must be a positive integer";
    if (record.links !== undefined) {
      const linkError = validateNestedRecords(
        record.links,
        [id("id"), enumeration("targetType", "actor", "scene", "item", "journal", "handout", "encounter"), id("targetId")],
        "links"
      );
      if (linkError) return linkError;
      if ((record.links as Array<Record<string, unknown>>).some((link) => link.label !== undefined && (typeof link.label !== "string" || link.label.length > 120))) {
        return "links labels must be strings no longer than 120 characters";
      }
    }
    if (record.revisions !== undefined) {
      const revisionError = validateNestedRecords(
        record.revisions,
        [
          id("id"),
          { field: "revision", valid: (value) => Number.isInteger(value) && (value as number) >= 1, expected: "a positive integer" },
          enumeration("kind", "folder", "entry"),
          name("title"),
          text("body"),
          enumeration("visibility", "gm_only", "public", "specific_players", "specific_characters"),
          ids("visibleToUserIds"),
          ids("visibleToActorIds"),
          { field: "tags", valid: stringArray, expected: "an array of strings" },
          array("links"),
          enumeration("canonStatus", "draft", "in_review", "canonical", "rejected"),
          id("changedBy"),
          { field: "createdAt", valid: timestamp, expected: "a valid timestamp" }
        ],
        "revisions"
      );
      if (revisionError) return revisionError;
    }
  }
  if (collection === "assets" && record.video !== undefined) {
    if (!isMapVideoMimeType(record.mimeType) || !isMapVideoMetadata(record.video) || record.image !== undefined || record.renditions !== undefined
        || typeof record.sizeBytes !== "number" || record.sizeBytes <= 0 || record.sizeBytes > mapVideoLimits.bytes) {
      return "video must describe a bounded MP4 or WebM map";
    }
  }
  if (collection === "scenes") {
    if (Array.isArray(record.sceneEditHistory) && record.sceneEditHistory.some((edit) =>
      isRecord(edit) && edit.fogAfterHash !== undefined && (
        typeof edit.fogAfterHash !== "string" || !/^[0-9a-f]{64}$/.test(edit.fogAfterHash) ||
        (edit.kind !== "scene.update" && edit.kind !== "scene.fogPreset.apply") ||
        !isRecord(edit.state) || !Array.isArray(edit.state.fog) || !edit.state.fog.every(isRecord)
      ))) return "fogAfterHash must identify a fog edit with a SHA-256 digest and a prior layout";
    if (record.occupiedLevel !== undefined || (record.levels !== undefined && !validArchivedLevels(record.levels, record.width, record.height))) {
      return "levels must contain valid, distinct passages inside the map and no private undo record";
    }
    if (record.mapPins !== undefined && !validMapPinCollection(record.mapPins)) return "mapPins must contain valid distinct journal or handout pins";
    for (const gridState of sceneStates(record)) {
      if (Array.isArray(gridState.walls) && (!gridState.walls.every(isRecord) || !validDoorAccess(gridState.walls as unknown as Scene["walls"]))) {
        return "walls must contain valid player door access settings";
      }
      if (Array.isArray(gridState.walls) && !(gridState.walls as Scene["walls"]).every(validWallSight)) {
        return "walls must contain a valid sight direction for each one-way barrier";
      }
      if (gridState.weather !== undefined && !isSceneWeather(gridState.weather)) return "weather needs a supported effect and intensity from 1 to 100";
      if (gridState.daylight !== undefined && !isSceneDaylight(gridState.daylight)) return "daylight must be day, dusk or night";
      if (gridState.scenePhases !== undefined && (typeof gridState.width !== "number" || typeof gridState.height !== "number" ||
          !validPhases(gridState.scenePhases, { width: gridState.width, height: gridState.height }))) return "scenePhases must contain valid distinct scene phases";
      if (gridState.sceneMix !== undefined && !validSceneMix(gridState.sceneMix)) return "sceneMix must contain valid, distinct sound layers";
      if (gridState.soundZones !== undefined && (typeof gridState.width !== "number" || typeof gridState.height !== "number" ||
          !validSoundZones(gridState.soundZones, { width: gridState.width, height: gridState.height }))) return "soundZones must be valid map sounds inside the scene";
      if (gridState.difficultTerrain !== undefined) {
        const terrain = gridState.difficultTerrain;
        if (!Array.isArray(terrain)) return "difficultTerrain must be a list";
        const terrainError = validateNestedRecords(terrain, [id("id"), id("sceneId"), name("label"), array("points"), id("createdByUserId"), ...timestampRules], "difficultTerrain");
        if (terrainError) return terrainError;
        for (const [index, region] of terrain.entries()) {
          if (!isRecord(region) || !Array.isArray(region.points) || region.points.length < 3 || region.points.length > 64) {
            return `difficultTerrain entry ${index + 1} points must contain 3-64 coordinates`;
          }
          if (region.points.some((point) => !isRecord(point) || !finiteNumber(point.x) || !finiteNumber(point.y))) {
            return `difficultTerrain entry ${index + 1} points must use finite x and y coordinates`;
          }
          if (region.surface !== undefined && !terrainSurfaces.some((name) => name === region.surface)) {
            return `difficultTerrain entry ${index + 1} needs a supported surface`;
          }
        }
      }
      if (gridState.foregroundTiles !== undefined && !validForegroundCollection(gridState.foregroundTiles, gridState.width, gridState.height)) return "foregroundTiles must contain valid distinct areas inside the scene";
      for (const field of ["annotations", "annotationHistory"]) {
        const entries = gridState[field];
        if (entries === undefined) continue;
        if (!Array.isArray(entries) || entries.some((entry) => !isRecord(entry) || (entry.visibility !== undefined && entry.visibility !== "public" && entry.visibility !== "gm"))) return `${field} visibility must be public or gm`;
      }
      if (gridState.visibilityMode !== undefined && gridState.visibilityMode !== "fog" && gridState.visibilityMode !== "dynamic") return "visibilityMode must be fog or dynamic";
      if (gridState.gridOrigin !== undefined) {
        const origin = gridState.gridOrigin;
        if (!isRecord(origin) || Object.keys(origin).some((key) => key !== "x" && key !== "y") || !finiteNumber(origin.x) || Math.abs(origin.x as number) > 100_000 || !finiteNumber(origin.y) || Math.abs(origin.y as number) > 100_000) return "gridOrigin must contain finite x and y coordinates from -100000 to 100000";
      }
    }
    for (const [field, rules] of [
      ["walls", [id("id"), number("x1"), number("y1"), number("x2"), number("y2"), bool("blocksVision")]],
      ["lights", [id("id"), number("x"), number("y"), nonNegative("radius"), text("color")]]
    ] as Array<[string, FieldRule[]]>) {
      const error = validateNestedRecords(record[field], rules, field);
      if (error) return error;
    }
    if (record.coverOverrides !== undefined) {
      const coverError = validateNestedRecords(
        record.coverOverrides,
        [id("id"), id("sceneId"), id("sourceTokenId"), id("targetTokenId"), enumeration("level", "none", "half", "three_quarters", "total"), id("createdByUserId"), ...timestampRules],
        "coverOverrides"
      );
      if (coverError) return coverError;
    }
  }
  if (collection === "combats") {
    const combatantError = validateNestedRecords(
      record.combatants,
      [id("id"), id("tokenId"), name("name"), number("initiative"), bool("defeated")],
      "combatants"
    );
    if (combatantError) return combatantError;
    if (record.actions !== undefined) {
      const actionError = validateNestedRecords(
        record.actions,
        [id("id"), id("campaignId"), id("combatId"), id("actorId"), ids("targetActorIds"), array("actorUpdates")],
        "actions"
      );
      if (actionError) return actionError;
    }
    if (record.rewards !== undefined) {
      const rewardError = validateNestedRecords(
        record.rewards,
        [
          id("id"),
          id("campaignId"),
          id("combatId"),
          id("awardedByUserId"),
          ids("recipientActorIds"),
          integer("totalXp"),
          integer("xpPerActor"),
          integer("unallocatedXp"),
          integer("totalGp"),
          integer("gpPerActor"),
          integer("unallocatedGp"),
          { field: "loot", valid: stringArray, expected: "an array of non-empty strings" },
          ...timestampRules
        ],
        "rewards"
      );
      if (rewardError) return rewardError;
    }
  }
  if (collection === "compendia") {
    const entryError = validateNestedRecords(record.entries, [id("id"), enumeration("type", "actor", "item", "journal", "scene"), name("name")], "entries");
    if (entryError) return entryError;
  }
  if (collection === "proposals") {
    for (const field of ["changesJson", "inverseChangesJson", "revertGuardsJson"]) {
      const rows = record[field];
      if (rows === undefined) continue;
      if (field !== "revertGuardsJson") {
        const error = validateNestedRecords(rows, [name("entity"), enumeration("action", "create", "update", "delete"), object("data")], field);
        if (error) return error;
      }
      if (Array.isArray(rows)) for (const row of rows) {
        if (!isRecord(row) || row.unsetFields === undefined) continue;
        if (field !== "inverseChangesJson" || row.action !== "update" || !Array.isArray(row.unsetFields) ||
            !row.unsetFields.every((key) => typeof key === "string") || new Set(row.unsetFields).size !== row.unsetFields.length) {
          return "Invalid field removal in proposal history";
        }
      }
      // Proposal history is visible to a wider audience than a session plan.
      if (Array.isArray(rows)) for (const row of rows) {
        if (!isRecord(row) || row.entity !== "campaignSession") continue;
        const snapshot = field === "revertGuardsJson" ? row.expected : row.data;
        if (isRecord(snapshot) && "runSteps" in snapshot) return "Private session steps cannot appear in proposal history";
      }
    }
  }
  if (collection === "contentImports") {
    const error = validateNestedRecords(record.appliedRecords, [
      enumeration("collection", "actors", "items", "journals", "handouts", "encounters", "scenes", "tokens", "rollableTables"), id("id"), id("entityId")
    ], "appliedRecords");
    if (error) return error;
  }
  return undefined;
}

function validateNestedRecords(value: unknown, rules: FieldRule[], label: string): string | undefined {
  if (!Array.isArray(value)) return `${label} must be an array`;
  for (let index = 0; index < value.length; index += 1) {
    const item = value[index];
    if (!isRecord(item)) return `${label} entry ${index + 1} must be an object`;
    for (const rule of rules) {
      if (!rule.valid(item[rule.field])) return `${label} entry ${index + 1} field ${rule.field} must be ${rule.expected}`;
    }
  }
  return undefined;
}

function canonicalBase64Checksum(value: string, sizeBytes: number): string | undefined {
  if (value.length !== Math.ceil(sizeBytes / 3) * 4) return undefined;
  const padding = sizeBytes % 3 === 0 ? 0 : 3 - (sizeBytes % 3);
  const contentLength = value.length - padding;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (index >= contentLength) {
      if (code !== 61) return undefined;
      continue;
    }
    const valid =
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      code === 43 ||
      code === 47;
    if (!valid) return undefined;
  }
  const hash = createHash("sha256");
  let decodedBytes = 0;
  const chunkCharacters = 64 * 1024;
  for (let offset = 0; offset < value.length; offset += chunkCharacters) {
    const chunk = Buffer.from(value.slice(offset, Math.min(value.length, offset + chunkCharacters)), "base64");
    decodedBytes += chunk.length;
    if (decodedBytes > sizeBytes) return undefined;
    hash.update(chunk);
  }
  return decodedBytes === sizeBytes ? `sha256:${hash.digest("hex")}` : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
