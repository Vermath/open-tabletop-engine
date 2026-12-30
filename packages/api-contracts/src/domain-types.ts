// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import type { StoredTableRules } from "./table-rules.js";
import type { StoredCharacterPlan } from "./character-plans.js";
import type { StoredCharacterHistory } from "./character-management.js";
import type { StoredDetection } from "./detection.js";
import type { StoredPartyRest } from "./party-rest.js";
import type { MapAmbience, SceneMixLayer, ScenePhase, SceneSoundZone } from "./audio-cue.js";
import type { StoredTableTools, TableClock } from "./table-tools.js";
import type { AreaSpellSlot, StoredAreaSpell } from "./area-spells.js";
import type { StoredCombatZone } from "./combat-zones.js";
import type { StoredOpportunityAttack } from "./opportunity-attacks.js";
export type ID = string;

export type Visibility = "gm_only" | "public" | "specific_players" | "specific_characters";
export type UserRole = "owner" | "gm" | "assistant_gm" | "player" | "observer" | "plugin" | "ai_assistant";
export type ScimAssignableRole = Extract<UserRole, "gm" | "assistant_gm" | "player" | "observer">;
export type OrganizationMemberRole = "owner" | "admin" | "member";
export type GridType = "square" | "gridless" | "hex-flat" | "hex-pointy" | "isometric" | "dimetric";
export type ProposalStatus = "draft" | "pending" | "approved" | "rejected" | "applied" | "reverted";
export type MessageType = "plain" | "emote" | "whisper" | "roll" | "system" | "gm" | "ooc" | "ai" | "plugin";
export type ChatModerationStatus = "open" | "follow_up" | "reviewed";

export interface Timestamps {
  createdAt: string;
  updatedAt: string;
}

export interface User extends Timestamps {
  id: ID;
  displayName: string;
  email?: string;
  passwordHash?: string;
  serverAdmin?: boolean;
  mfa?: UserMfaSettings;
  scim?: UserScimProfile;
  disabledAt?: string;
  disabledByUserId?: ID;
  disabledReason?: string;
  passwordUpdatedAt?: string;
  passwordResetRequired?: boolean;
  preferences?: UserPreferences;
}

export interface UserPreferences {
  theme: "midnight" | "ember";
  dice3dEnabled: boolean;
  reducedMotion: boolean;
  interfaceSounds?: { enabled: boolean; volume: number };
  chatNotifications: "all" | "mentions" | "none";
}

export interface UserMfaSettings {
  totpSecret?: string;
  totpPendingAt?: string;
  /** Last accepted time step for this secret, never included in the public profile. */
  totpLastUsedStep?: number;
  totpEnabledAt?: string;
  recoveryCodeHashes?: string[];
  recoveryCodesUpdatedAt?: string;
  lastVerifiedAt?: string;
}

export interface UserScimProfile {
  userName?: string;
  externalId?: string;
  syncedAt?: string;
}

export interface ScimGroup extends Timestamps {
  id: ID;
  displayName: string;
  externalId?: string;
  memberUserIds: ID[];
}

export interface ScimGroupRoleMapping extends Timestamps {
  id: ID;
  groupId?: ID;
  groupExternalId?: string;
  groupDisplayName?: string;
  campaignId: ID;
  role: ScimAssignableRole;
}

/** Only the creation response contains the raw agent credential. */
export interface McpGrant {
  administration?: "workspace" | "server";
  id: ID;
  name: string;
  organizationId?: ID;
  createdAt: string;
  expiresAt: string;
}

export interface McpGrantRequest {
  administration?: McpGrant["administration"];
  name: string;
  lifetimeHours: number;
  expectedSessionId: string;
  expectedOrganizationId?: string;
}

export interface McpConsentRequest {
  decision: "preview" | "approve" | "deny";
  parameters: Record<string, string>;
  expectedSessionId?: string;
  expectedOrganizationId?: string;
  lifetimeHours?: number;
  administration?: McpGrant["administration"];
}

export interface McpConsentPreview {
  sessionId: string;
  userName: string;
  organizationId: string;
  organizationName?: string;
  clientName: string;
  redirectUri: string;
  administration?: McpGrant["administration"];
  sessionExpiresAt: string;
}

export interface UserSession extends Timestamps {
  /** Short-lived OAuth codes. Only the digest is stored. */
  mcpAuthorizations?: Array<{
    codeHash: string;
    challenge: string;
    clientId: string;
    redirectUri: string;
    resource: string;
    expiresAt: string;
    grant: McpGrantRequest;
  }>;
  mcpGrants?: Array<McpGrant & { tokenHash: string }>;
  id: ID;
  userId: ID;
  tokenHash: string;
  /** A short-lived cookie child awaiting confirmation of a legacy-bearer upgrade. */
  cookieUpgradeParentSessionId?: ID;
  cookieUpgradeExpiresAt?: string;
  /** Set only after a cookie child atomically replaces its legacy-bearer family. */
  cookieUpgradeConfirmedAt?: string;
  /** Original expiry restored only after a client confirms a deferred cookie activation. */
  deferredCookieSessionExpiresAt?: string;
  activeOrganizationId?: ID;
  expiresAt: string;
  lastSeenAt: string;
}

export interface AuthIdentity extends Timestamps {
  id: ID;
  userId: ID;
  provider: "oidc";
  issuer: string;
  subject: string;
  email?: string;
}

export interface OAuthLoginState extends Timestamps {
  id: ID;
  provider: "oidc";
  issuer: string;
  stateHash: string;
  codeVerifier: string;
  nonceHash: string;
  redirectUri: string;
  returnTo?: string;
  expiresAt: string;
}

export interface PasswordResetToken extends Timestamps {
  id: ID;
  userId: ID;
  email: string;
  tokenHash: string;
  expiresAt: string;
  usedAt?: string;
  requestedByUserId?: ID;
}

export interface EmailOutboxMessage extends Timestamps {
  id: ID;
  /** Stable logical delivery identity reused across transport retries. */
  deliveryId?: ID;
  /** Monotonic local attempt counter for transport diagnostics. */
  deliveryAttempts?: number;
  lastDeliveryAttemptAt?: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
  status: "pending" | "delivered" | "failed";
  provider: "outbox" | "webhook";
  sentAt?: string;
  error?: string;
  metadata?: Record<string, string>;
}

export interface OrganizationWorkspace extends Timestamps {
  id: ID;
  name: string;
  ownerUserId: ID;
  defaultSystemId: ID;
  defaultCampaignVisibility: "private" | "invite_only" | "public";
  defaultPermissionTemplate: "standard" | "player_authoring" | "ai_assisted" | "assistant_ops";
  defaultInviteRole: Exclude<UserRole, "owner" | "plugin" | "ai_assistant">;
  defaultSceneName: string;
  defaultSceneFolder: string;
  defaultSceneWidth: number;
  defaultSceneHeight: number;
  defaultSceneGridSize: number;
  onboardingTitle: string;
  onboardingBody: string;
}

export interface OrganizationMember extends Timestamps {
  id: ID;
  organizationId: ID;
  userId: ID;
  role: OrganizationMemberRole;
}

export interface Campaign extends Timestamps {
  id: ID;
  organizationId?: ID;
  ownerUserId: ID;
  name: string;
  description: string;
  defaultSystemId: ID;
  /** Exact selected versions for declarative systems; omitted on legacy campaigns. */
  systemBindings?: SystemManifestIdentity[];
  visibility: "private" | "invite_only" | "public";
  /** Last committed authoritative realtime event cursor. Legacy campaigns start at zero. */
  eventSequence?: number;
  /** Campaign-scoped AI transmission and local-retention policy. Legacy rows use the conservative API defaults. */
  aiPolicy?: AiCampaignPolicy;
  /** The AI model someone picked for this campaign. Undefined follows the server, then the provider's own default. */
  aiModel?: string;
  /** Undefined preserves the legacy optional character-review workflow. */
  characterReviewPolicy?: DndCharacterReviewPolicy;
  /** Versioned campaign-level rules choices. Unknown toggle keys are preserved for installed systems. */
  rulesProfile?: CampaignRulesProfile;
  archivedAt?: string;
  archivedByUserId?: ID;
  restoredAt?: string;
  restoredByUserId?: ID;
}

export interface CampaignMember extends Timestamps {
  id: ID;
  campaignId: ID;
  userId: ID;
  role: UserRole;
  source?: CampaignMemberSource;
}

export type CampaignMemberSource = CampaignMemberScimSource;

export interface CampaignMemberScimSource {
  type: "scim_group";
  groupId: ID;
  mappingId: ID;
}

export interface CampaignInvite extends Timestamps {
  id: ID;
  campaignId: ID;
  tokenHash: string;
  email?: string;
  role: UserRole;
  invitedByUserId: ID;
  acceptedByUserId?: ID;
  acceptedAt?: string;
  expiresAt: string;
  revokedAt?: string;
}

/** Opt-in startup data scoped to the active workspace and the current user's permissions. */
export interface SessionWorkspaceResources {
  campaigns: Campaign[];
  organizationMembers: Array<OrganizationMember & { user: Pick<User, "id" | "displayName" | "email"> }>;
  /** Only present for workspace managers. Never includes invite secrets. */
  organizationInvites?: Array<Omit<CampaignInvite, "tokenHash"> & {
    status: "pending" | "accepted" | "expired" | "revoked";
    campaign: Pick<Campaign, "id" | "name">;
  }>;
}

export interface World extends Timestamps {
  id: ID;
  campaignId: ID;
  name: string;
  description: string;
}

/** Older hosts may return the world without the new campaign revision. */
export interface WorldCreationReceipt extends World {
  campaignUpdatedAt?: string;
}

export type WorldRecordKind = "npc" | "location" | "quest" | "faction";
export type WorldRecordLifecycle = "draft" | "active" | "inactive" | "resolved" | "archived";

/** Typed campaign knowledge independent of free-form journal prose. */
export interface WorldRecord extends Timestamps {
  id: ID;
  campaignId: ID;
  worldId?: ID;
  kind: WorldRecordKind;
  name: string;
  summary: string;
  description: string;
  lifecycle: WorldRecordLifecycle;
  visibility: Visibility;
  tags: string[];
  metadata: Record<string, unknown>;
  createdByUserId: ID;
  updatedByUserId: ID;
  resolvedAt?: string;
  archivedAt?: string;
}

export type WorldRelationType =
  | "located_in"
  | "member_of"
  | "allied_with"
  | "opposed_to"
  | "serves"
  | "leads"
  | "involved_in"
  | "related_to";

/** A typed, revisioned edge between two world records. */
export interface WorldRelation extends Timestamps {
  id: ID;
  campaignId: ID;
  worldId?: ID;
  sourceRecordId: ID;
  targetRecordId: ID;
  type: WorldRelationType;
  label?: string;
  notes?: string;
  visibility: Visibility;
  createdByUserId: ID;
  updatedByUserId: ID;
}

export interface SceneMapPin extends VisionPoint {
  id: ID;
  label: string;
  targetType: "journal" | "handout";
  targetId: ID;
  audience: "gm" | "readers";
}

/** Day and dusk provide ambient illumination on dynamic scenes. Night and
 * an omitted setting require individual lights or a suitable sense. */
export type SceneDaylight = "day" | "dusk" | "night";

/** Ambient map effect. Omit for clear conditions. Motion preferences belong to each viewer. */
export interface SceneWeather {
  kind: "rain" | "snow" | "mist" | "embers" | "storm";
  /** Whole percent, 1–100. */
  intensity: number;
}

/** A scene-local rectangle in map pixels. A cue has no art and never obscures the board. */
export interface SceneForegroundTile extends VisionPoint {
  id: ID;
  width: number;
  height: number;
  kind: "roof" | "canopy" | "image" | "cue";
  label: string;
  audience: "players" | "gm";
  /** Omitted shapes are rectangular. */
  shape?: "rectangle" | "ellipse";
  /** Optional #rrggbb tint for built-in art. */
  tint?: string;
  imageAssetId?: ID;
  /** False by default. When true the roof stays raised for everyone. */
  lifted?: boolean;
  /** False by default. Only labelled tiles show their name on the map. */
  showLabel?: boolean;
  /** Authoring only. Players receive current messages through their vision snapshot. */
  entryText?: string;
}

export type SceneForegroundCommand = SceneForegroundTile | { remove: ID };

/** Authoritative per-seat state. This is never persisted on the scene. */
export interface SceneForegroundView {
  raisedTileIds: ID[];
  entries: Array<{ tileId: ID; label: string; text: string }>;
}

/** One end of a two-way passage. The landing on the other floor uses its own map coordinates. */
export interface SceneLevelArea extends VisionPoint {
  label: string;
  width: number;
  height: number;
}

export interface SceneLevelLink extends SceneLevelArea {
  id: ID;
  kind: "stairs" | "portal";
  audience: "players" | "gm";
  destinationSceneId: ID;
}

/** A GM can undo the latest crossing until either floor or any traveller changes. */
export interface SceneLevelTransfer {
  id: ID;
  fromSceneId: ID;
  toSceneId: ID;
  at: string;
  activated: boolean;
  tokens: Array<{ id: ID; x: number; y: number; admitted: boolean }>;
  /** Temporary map-local references restored only by an unchanged inverse. */
  priorCoverOverrides?: SceneCoverOverride[];
  priorTemplateTargets?: Array<{ annotationId: ID; tokenIds: ID[] }>;
}

/** The GM edits paired links. Each floor is a complete scene with its own vision model. */
export interface SceneLevels {
  links: SceneLevelLink[];
  /** Only tokens that actually arrived may grant a seat access to a different floor. */
  arrivals?: ID[];
  undo?: SceneLevelTransfer;
}

/** No destination details go to a player before a crossing. */
export interface SceneLevelOffer {
  linkId: ID;
  tokenId: ID;
  label: string;
  kind: SceneLevelLink["kind"];
}

export type SceneLevelCommand = { expectedUpdatedAt: string } & (
  | {
      action: "connect"; linkId: ID; kind: SceneLevelLink["kind"]; audience: SceneLevelLink["audience"];
      destinationSceneId: ID; expectedDestinationUpdatedAt: string;
      entry: SceneLevelArea; exit: SceneLevelArea;
    }
  | { action: "remove"; linkId: ID; expectedDestinationUpdatedAt: string }
  | {
      action: "travel"; linkId: ID; tokens: Array<{ id: ID; expectedUpdatedAt: string }>;
      /** Only GMs can request a change to the table's active floor. */
      activate?: boolean; expectedDestinationUpdatedAt?: string;
    }
  | { action: "undo"; transferId: ID }
);

export interface SceneLevelResult {
  action: SceneLevelCommand["action"];
  movedCount: number;
}

export interface Scene extends Timestamps {
  id: ID;
  campaignId: ID;
  worldId?: ID;
  name: string;
  width: number;
  height: number;
  gridType: GridType;
  gridSize: number;
  /** Square-grid intersection origin in scene pixels. Missing means { x: 0, y: 0 }. */
  gridOrigin?: VisionPoint;
  /** Missing or fog retains authored fog; dynamic requires live token sight and illumination. */
  visibilityMode?: "fog" | "dynamic";
  backgroundAssetId?: ID;
  weather?: SceneWeather;
  daylight?: SceneDaylight;
  /** Private placement. A listening player receives only audible layers in the seat's vision. */
  soundZones?: SceneSoundZone[];
  /** Private GM prep. A scene change never starts audio by itself. */
  sceneMix?: SceneMixLayer[];
  /** Private GM cues. Saving does not publish a phase. */
  scenePhases?: ScenePhase[];
  folder?: string;
  active: boolean;
  sortOrder: number;
  fog: FogRegion[];
  fogHistory?: FogHistoryEntry[];
  activationHistory?: SceneActivationHistoryEntry[];
  annotationHistory?: SceneAnnotationHistoryEntry[];
  walls: Wall[];
  lights: LightSource[];
  annotations: SceneAnnotation[];
  mapPins?: SceneMapPin[];
  /** Ordered from back to front. Missing on legacy scenes means no overhead layer. */
  foregroundTiles?: SceneForegroundTile[];
  /** Omitted on standalone maps and never included in the player scene projection. */
  levels?: SceneLevels;
  /** Response only. This player controls an arrival on an otherwise inactive floor. */
  occupiedLevel?: boolean;
  /** Explicitly authored movement-cost areas. Missing on legacy scenes. */
  difficultTerrain?: DifficultTerrainRegion[];
  /** GM-authored cover rulings between a source and target token. Missing on legacy scenes. */
  coverOverrides?: SceneCoverOverride[];
  metadata: Record<string, unknown>;
  /** Optional member-specific delegation scoped to this scene only. */
  permissions?: Record<ID, PermissionName[]>;
  sceneEditHistory?: SceneEditSnapshot[];
}

// Use explicit write fields. A read model may contain server-managed state,
// even when it is supplied by spreading a value instead of an object literal.
type WriteFields<T, K extends keyof T> =
  Partial<Pick<T, K>> & { [P in Exclude<keyof T, K>]?: never };

type SceneWriteKey =
  | "worldId" | "name" | "width" | "height" | "gridType" | "gridSize" | "gridOrigin"
  | "visibilityMode" | "backgroundAssetId" | "weather" | "daylight" | "soundZones"
  | "sceneMix" | "scenePhases" | "folder" | "active" | "sortOrder" | "fog" | "walls" | "lights"
  | "annotations" | "metadata";

export type SceneCreateInput = WriteFields<Scene, SceneWriteKey | "difficultTerrain" | "coverOverrides"> & {
  expectedUpdatedAt: string;
};

type ScenePatchFields = Omit<WriteFields<Scene, SceneWriteKey>, "worldId" | "weather" | "daylight" | "backgroundAssetId"> & {
  worldId?: string | null;
  weather?: Scene["weather"] | null;
  daylight?: Scene["daylight"] | null;
  backgroundAssetId?: string | null;
};
export interface SceneMoveCommand {
  direction: "up" | "down";
  neighborId: string;
  expectedNeighborUpdatedAt: string;
}

export type SceneUpdateInput = { expectedUpdatedAt: string } & (
  | (ScenePatchFields & { mapPin?: never; foregroundTile?: never; mapMemory?: never; move?: never })
  | ({ [K in keyof Scene]?: never } & (
    | { mapPin: SceneMapPin | { remove: string }; foregroundTile?: never; mapMemory?: never; move?: never }
    | { foregroundTile: SceneForegroundCommand; mapPin?: never; mapMemory?: never; move?: never }
    | { mapMemory: SceneMemoryCommand; mapPin?: never; foregroundTile?: never; move?: never }
    | { move: SceneMoveCommand; mapPin?: never; foregroundTile?: never; mapMemory?: never }
  ))
);

export type SceneAnnotationUpdateInput = WriteFields<SceneAnnotation,
  | "label" | "visibility" | "color" | "layer" | "groupId" | "groupLabel"
  | "sortOrder" | "templateSaveAbility" | "templateSaveDc" | "templateDamageFormula"
  | "templateDamageType" | "snapToGrid" | "points" | "radius"
> & { expiresInSeconds?: number; expectedUpdatedAt: string };

export type LightSourceInput = WriteFields<LightSource,
  | "x" | "y" | "radius" | "brightRadius" | "dimRadius" | "color"
  | "intensity" | "kind" | "magical" | "animation"
> & { expectedUpdatedAt: string };

export interface PluginChatCommandInput {
  command: string;
  args?: string;
  sceneId?: never;
  actorId?: never;
  tokenId?: never;
}

export interface SystemActorAdvanceInput {
  optionId?: string;
  featId?: string;
  abilityChoices?: Record<string, number>;
  multiclassInto?: string;
  subclassId?: never;
  weaponMasteryChoices?: never;
  hitPointMode?: "fixed" | "roll";
  expectedUpdatedAt?: string;
  preparedPreviewKey?: string;
}

export type Dnd5eSrdAdvancementCommitInput = {
  [K in Exclude<keyof SystemActorAdvanceInput, "preparedPreviewKey" | "expectedUpdatedAt">]?: never;
} & {
  preparedPreviewKey: string;
  expectedUpdatedAt: string;
};

/** Returned by scene creation. Older hosts may return the scene alone. */
export interface SceneCreationReceipt extends Scene {
  /** Campaign revision after creation, separate from the new scene's updatedAt. */
  campaignUpdatedAt?: string;
}

export interface SceneDuplicationSource {
  sceneId: ID;
  expectedUpdatedAt: string;
  /** Optional single-scene name override. Defaults to `<source name> Copy`. */
  name?: string;
}

export interface SceneDuplicationRequest {
  /** Stable client operation identity used to derive every copied record id. */
  operationId: ID;
  expectedUpdatedAt: string;
  sources: SceneDuplicationSource[];
  dryRun?: boolean;
}

export type SceneDuplicationCopyCollection =
  | "scenes"
  | "tokens"
  | "actors"
  | "items"
  | "calculationOverrides"
  | "encounters";

export interface SceneDuplicationCopy {
  collection: SceneDuplicationCopyCollection;
  sourceId: ID;
  targetId: ID;
  sourceName?: string;
  targetName?: string;
}

export interface SceneDuplicationSkippedReference {
  collection: "encounters" | "combats" | "campaignSessions" | "fogPresets";
  id: ID;
  reason: "partial_encounter" | "combat_history" | "session_reference" | "fog_preset_reference";
}

export interface SceneDuplicationSharedReference {
  collection: "assets" | "worlds" | "actors";
  id: ID;
  referencedBy: ID[];
}

export interface SceneDuplicationPlan {
  operationId: ID;
  campaignId: ID;
  copies: SceneDuplicationCopy[];
  skippedReferences: SceneDuplicationSkippedReference[];
  sharedReferences: SceneDuplicationSharedReference[];
  counts: Record<SceneDuplicationCopyCollection, number>;
}

export interface SceneDuplicationResult {
  dryRun: boolean;
  plan: SceneDuplicationPlan;
  scenes: Scene[];
  tokens: Token[];
  actors: Actor[];
  items: Item[];
  calculationOverrides: CalculationOverride[];
  encounters: Encounter[];
  campaign?: Campaign;
}

/** The editable geometry/layout fields a scene-edit undo restores. */
export interface SceneEditableState {
  worldId?: ID;
  name: string;
  width: number;
  height: number;
  gridType: GridType;
  gridSize: number;
  /** Square-grid intersection origin in scene pixels. Missing means { x: 0, y: 0 }. */
  gridOrigin?: VisionPoint;
  visibilityMode?: "fog" | "dynamic";
  backgroundAssetId?: ID;
  weather?: SceneWeather;
  daylight?: SceneDaylight;
  soundZones?: SceneSoundZone[];
  sceneMix?: SceneMixLayer[];
  /** Private GM cues. Saving does not publish a phase. */
  scenePhases?: ScenePhase[];
  folder?: string;
  fog: FogRegion[];
  walls: Wall[];
  lights: LightSource[];
  annotations: SceneAnnotation[];
  foregroundTiles?: SceneForegroundTile[];
  difficultTerrain?: DifficultTerrainRegion[];
  coverOverrides?: SceneCoverOverride[];
  metadata: Record<string, unknown>;
}

/** A pre-mutation snapshot pushed before a scene edit so a GM can undo the last N changes. */
export interface SceneEditSnapshot {
  id: ID;
  at: string;
  byUserId?: ID;
  kind: string;
  /** SHA-256 of the resulting fog layout when this edit changed it. */
  fogAfterHash?: string;
  state: SceneEditableState;
}

export interface SceneActivationHistoryEntry {
  id: ID;
  sceneId: ID;
  activatedAt: string;
  activatedByUserId?: ID;
  previousActiveSceneId?: ID;
  deactivatedSceneIds: ID[];
  source: "create" | "activate";
}

export interface FogRegion {
  id: ID;
  x: number;
  y: number;
  radius: number;
  hidden: boolean;
  shape?: FogShape;
  mode?: FogMode;
  points?: VisionPoint[];
}

export type FogShape = "circle" | "polygon";
export type FogMode = "reveal" | "hide";

export interface FogPreset extends Timestamps {
  id: ID;
  campaignId: ID;
  name: string;
  description?: string;
  sourceSceneId?: ID;
  regions: FogPresetRegion[];
  metadata: Record<string, unknown>;
}

export type FogPresetRegion = Omit<FogRegion, "id">;

export interface FogHistoryEntry extends Timestamps {
  id: ID;
  sceneId: ID;
  action: FogHistoryAction;
  fogId: ID;
  actorUserId: ID;
  region?: FogRegion;
  targetHistoryId?: ID;
}

export type FogHistoryAction = "create" | "delete" | "undo";

export type WallKind = "wall" | "terrain" | "door" | "window";

/** Omitted on existing maps. Player use is opt-in per door or window. */
export type DoorAccess = "gm" | "ask" | "operate";

export type DoorInteraction =
  | { action: "use" | "ask"; tokenId: ID; expectedTokenUpdatedAt: string; open: boolean }
  | { action: "approve"; requestId: ID; unlock?: boolean }
  | { action: "decline" | "withdraw"; requestId: ID };

export interface DoorOffer extends VisionPoint {
  wallId: ID;
  kind: "door" | "window";
  tokenId: ID;
  tokenUpdatedAt: string;
  access: "operate" | "ask";
  open: boolean;
  locked: boolean;
  request?: { id: ID; expiresAt: string; declined: boolean };
}

/** A private review receipt for a scene editor. No general scene read carries requests. */
export interface DoorPrompt extends VisionPoint {
  id: ID;
  sceneId: ID;
  sceneName: string;
  sceneUpdatedAt: string;
  tokenName: string;
  playerName: string;
  wallId: ID;
  kind: "door" | "window";
  open: boolean;
  locked: boolean;
  expiresAt: string;
}

export interface StoredDoorRequest extends Timestamps {
  id: ID;
  campaignId: ID;
  sceneId: ID;
  sceneUpdatedAt: string;
  tokenId: ID;
  tokenUpdatedAt: string;
  userId: ID;
  memberId: ID;
  wallId: ID;
  open: boolean;
  declined: boolean;
  expiresAt: string;
}

export interface Wall {
  id: ID;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  blocksVision: boolean;
  /** Block sources on this side looking from start to end. Defaults to both.
   * Applies to sight and shadow-casting light. Movement stays bidirectional. */
  blocksVisionFrom?: "both" | "left" | "right";
  blocksMovement?: boolean;
  kind?: WallKind;
  /** Open doors and windows do not block vision or movement. */
  open?: boolean;
  /** A locked door stays closed until a scene editor unlocks it. */
  locked?: boolean;
  /** A GM-only closed door presented as a solid wall until deliberately revealed. */
  concealed?: boolean;
  playerAccess?: DoorAccess;
}

export interface CampaignRulesProfile {
  profileId: string;
  rulesVersion: string;
  toggles: Record<string, boolean>;
}

export type LightSourceKind = "light" | "darkness";

export interface LightSource {
  id: ID;
  x: number;
  y: number;
  radius: number;
  brightRadius?: number;
  dimRadius?: number;
  color: string;
  intensity?: number;
  /** Defaults to light for records created before typed lighting. */
  kind?: LightSourceKind;
  /** Distinguishes effects such as magical darkness from mundane darkness. */
  magical?: boolean;
  /** When false, walls do not block this light. Defaults to true. */
  shadows?: boolean;
  /** Visual glow animation. Vision geometry uses the authored radius. */
  animation?: "none" | "flicker" | "pulse";
}

/** Artwork only. All difficult ground uses the same movement multiplier. */
export const terrainSurfaces = ["plain", "water", "roots", "rubble", "ice", "mud", "embers"] as const;
export type TerrainSurface = typeof terrainSurfaces[number];

export interface DifficultTerrainRegion extends Timestamps {
  id: ID;
  sceneId: ID;
  label: string;
  /** Polygon vertices in scene-space coordinates. */
  points: VisionPoint[];
  color?: string;
  surface?: TerrainSurface;
  createdByUserId: ID;
}

export type CoverLevel = "none" | "half" | "three_quarters" | "total";

export interface SceneCoverOverride extends Timestamps {
  id: ID;
  sceneId: ID;
  sourceTokenId: ID;
  targetTokenId: ID;
  level: CoverLevel;
  note?: string;
  createdByUserId: ID;
}

/** Exact map positions selected for one D&D weapon attack. A GM ruling
 * replaces the map tests, ignoring cover and fixing the final roll mode. */
export interface DndWeaponTargetingInput {
  sceneId: ID;
  sourceTokenId: ID;
  targetTokenId: ID;
  expectedSceneUpdatedAt: string;
  expectedSourceUpdatedAt: string;
  expectedTargetUpdatedAt: string;
  mode?: "melee" | "ranged" | "thrown";
  ruling?: "normal" | "advantage" | "disadvantage";
}

export interface ScenePathMeasurement {
  sceneId: ID;
  points: VisionPoint[];
  /** Physical distance outside authored difficult-terrain regions. */
  normalDistance: number;
  /** Physical distance inside one or more authored difficult-terrain regions. */
  difficultTerrainDistance: number;
  /** Physical path length before terrain cost is applied. */
  totalDistance: number;
  /** Movement cost with difficult-terrain distance counted twice. */
  movementCostDistance: number;
  unit: "scene" | "feet";
}

export type SceneAnnotationKind = "ping" | "ruler" | "template" | "drawing";
export type SceneAnnotationLayer = "measurement" | "effects" | "drawings" | "notes";
export type SceneTemplateShape = "circle" | "line" | "cone";

/** Review every active member of a single group and audience on one scene revision. */
export type SceneAnnotationGroupRequest = {
  expectedUpdatedAt: string;
  annotationIds: ID[];
} & (
  | { action: "move"; delta: VisionPoint }
  | { action: "recolor"; color: string }
  | { action: "delete" }
);

export interface SceneAnnotation extends Timestamps {
  id: ID;
  sceneId: ID;
  kind: SceneAnnotationKind;
  createdByUserId: ID;
  /** Omitted on legacy annotations, which remain public. */
  visibility?: "public" | "gm";
  label?: string;
  layer?: SceneAnnotationLayer;
  groupId?: ID;
  groupLabel?: string;
  sortOrder?: number;
  templateShape?: SceneTemplateShape;
  templateSaveAbility?: string;
  templateSaveDc?: number;
  templateDamageFormula?: string;
  templateDamageType?: string;
  snapToGrid?: boolean;
  affectedTokenIds?: ID[];
  rulesSystemId?: ID;
  effectHint?: string;
  color: string;
  points: VisionPoint[];
  radius?: number;
  expiresAt?: string;
}

export interface SceneAnnotationHistoryEntry extends Timestamps {
  id: ID;
  sceneId: ID;
  annotationId: ID;
  visibility?: "public" | "gm";
  action: "create" | "update" | "delete";
  kind: SceneAnnotationKind;
  layer?: SceneAnnotationLayer;
  groupId?: ID;
  groupLabel?: string;
  templateShape?: SceneTemplateShape;
  templateSaveAbility?: string;
  templateSaveDc?: number;
  templateDamageFormula?: string;
  templateDamageType?: string;
  affectedTokenIds?: ID[];
  rulesSystemId?: ID;
  actorUserId: ID;
}

export interface VisionPoint {
  x: number;
  y: number;
}

export type VisionPolygonSource = "token" | "fog" | "light";

export interface VisionPolygon {
  id: ID;
  source: VisionPolygonSource;
  sourceId: ID;
  points: VisionPoint[];
  radius?: number;
  lightLevel?: "bright" | "dim";
  color?: string;
  opacity?: number;
  mode?: FogMode;
  senseType?: TokenSenseType;
  lightingEffect?: LightSourceKind;
  magical?: boolean;
  /** Render a carried light only when the host has admitted its source. */
  lamp?: VisionPoint & { animation: TokenLamp["animation"] };
}

/** Exploration remembers map artwork only. Live visibility governs tokens and interactions. */
export type SceneMemoryMode = "individual" | "party";
export type SceneMemoryCommand = { mode: SceneMemoryMode | "off" } | { reset: true };

export interface SceneMemoryMask {
  columns: number;
  rows: number;
  /** Base64 bit set, row-major, least significant bit first. */
  cells: string;
}

export interface SceneMemoryView {
  mode: SceneMemoryMode;
  sceneUpdatedAt: Timestamps["updatedAt"];
  /** Opaque identity changes on reset. No source token or seat IDs are sent. */
  generation: ID;
  mask?: SceneMemoryMask;
}

/** Host-only discovery data stays with the original campaign membership. */
export interface StoredSceneMemory extends Timestamps {
  id: ID;
  campaignId: ID;
  sceneId: ID;
  surface: string;
  mode: SceneMemoryMode;
  masks: Array<SceneMemoryMask & { userId?: ID; memberId?: ID }>;
}

export interface VisionSnapshot {
  sceneId: ID;
  userId: ID;
  fogActive: boolean;
  polygons: VisionPolygon[];
  sceneUpdatedAt?: Timestamps["updatedAt"];
  visibleTokens?: Token[];
  visibleTokenAssets?: MapAsset[];
  foreground?: SceneForegroundView;
  visibleForegroundAssets?: MapAsset[];
  levelOffers?: SceneLevelOffer[];
  doorOffers?: DoorOffer[];
  doorPrompts?: DoorPrompt[];
  mapAmbience?: MapAmbience;
  mapMemory?: SceneMemoryView;
  /** Render authored fog and magical darkness with an opaque live-sight mask. */
  strictVisibility?: boolean;
}

/** Active map as seen by an observer with no owned tokens, without workspace or character data. */
export interface TableDisplayBoard {
  scene: Scene;
  vision: Pick<VisionSnapshot, "sceneId" | "userId" | "fogActive" | "polygons" | "foreground" | "strictVisibility">;
  tokens: Token[];
  assets: MapAsset[];
  /** Only references combatants with a visible token on this map. */
  turn?: { round: number; currentTokenId?: ID; nextTokenId?: ID };
}

export interface TableDisplayResponse {
  readOnly: true;
  campaignId: ID;
  /** Absent until the GM activates a scene. */
  board?: TableDisplayBoard;
}

export interface VisionPointSample {
  sceneId: ID;
  userId: ID;
  point: VisionPoint;
  fogActive: boolean;
  visible: boolean;
  revealedBy: VisionPointSamplePolygon[];
  hiddenBy: VisionPointSamplePolygon[];
  illuminatedBy: VisionPointSamplePolygon[];
  blockedBy: VisionPointSampleWall[];
}

export interface VisionPointSamplePolygon {
  polygonId: ID;
  source: VisionPolygonSource;
  sourceId: ID;
  mode?: FogMode;
  radius?: number;
  lightLevel?: "bright" | "dim";
  color?: string;
  opacity?: number;
  senseType?: TokenSenseType;
  lightingEffect?: LightSourceKind;
  magical?: boolean;
}

export interface VisionPointSampleWall {
  wallId: ID;
  kind?: WallKind;
  blocksMovement?: boolean;
  source: VisionPolygonSource;
  sourceId: ID;
  intersection?: VisionPoint;
  distanceFromSource?: number;
  distanceToPoint?: number;
}

export interface MapAsset extends Timestamps {
  id: ID;
  campaignId: ID;
  name: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  checksum?: string;
  folder?: string;
  tags?: string[];
  storage?: AssetStorageRef;
  lifecycle?: AssetLifecycle;
  security?: AssetSecurityScan;
  /** Optional, rebuildable image derivatives. Original bytes remain authoritative. */
  renditions?: AssetRendition[];
  image?: AssetImageMetadata;
  /** Inspected, managed MP4 or WebM background. Never a token image. */
  video?: AssetVideoMetadata;
}

export interface AssetVideoMetadata {
  width: number;
  height: number;
  durationMs: number;
}

export type AssetRenditionKind = "thumbnail" | "optimized";

export interface AssetImageMetadata {
  width: number;
  height: number;
  animated?: boolean;
}

export interface AssetRendition {
  kind: AssetRenditionKind;
  mimeType: "image/webp";
  sizeBytes: number;
  checksum: string;
  width: number;
  height: number;
  storage: AssetStorageRef;
  createdAt: string;
}

export interface AssetStorageRef {
  provider: "local" | "s3";
  key: string;
  bucket?: string;
}

export interface AssetLifecycle {
  status: "active" | "archived" | "deleted";
  expiresAt?: string;
  updatedAt?: string;
  updatedByUserId?: ID;
  reason?: string;
  storageDeletedAt?: string;
  cleanupReason?: string;
}

export interface AssetSecurityScan {
  status: "clean";
  scanner: string;
  scannedAt: string;
  findings: AssetSecurityFinding[];
}

export interface AssetSecurityFinding {
  code: string;
  severity: "low" | "medium" | "high";
  message: string;
}

export type TokenLayer = "map" | "player" | "gm";

export type TokenSenseType = "normal" | "darkvision" | "blindsight" | "tremorsense" | "truesight";

export interface TokenSense {
  type: TokenSenseType;
  /** Range in scene-space units, matching the existing token vision radii. */
  range: number;
}

/** Normal vision, darkvision and truesight face this direction.
 * Blindsight and tremorsense stay omnidirectional. Omit for all-round sight. */
export interface TokenVisionCone {
  angle: number;
  facing: number;
}

/** A carried lamp illuminates existing sight. Radii are in map pixels.
 * Facing is clockwise from north. Angle is a 15–180 degree beam or a full circle. */
export interface TokenLamp {
  lit: boolean;
  ownerControl: boolean;
  brightRadius: number;
  dimRadius: number;
  angle: number;
  facing: number;
  color: string;
  animation: "none" | "flicker" | "pulse";
}

/** Only the switch and the aim can be delegated to a token owner. */
export type TokenLampControl = { lit: boolean; facing?: number } | { facing: number; lit?: boolean };

export interface TokenFace {
  imageAssetId: ID;
  label: string;
}

/** Private GM choices. The current picture is always the token's imageAssetId. */
export interface TokenFaceSet extends Timestamps {
  id: ID;
  campaignId: ID;
  tokenId: ID;
  faces: TokenFace[];
}

export type TokenFaceCommand =
  | { action: "set"; faces: TokenFace[] | null; imageAssetId?: ID | null }
  | { action: "show"; imageAssetId: ID }
  | { action: "next" | "roll" };

export interface Token extends Timestamps {
  id: ID;
  sceneId: ID;
  actorId?: ID;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  /** Vertical position in game-world feet; zero is ground level. */
  elevation?: number;
  layer?: TokenLayer;
  hidden: boolean;
  locked: boolean;
  visionEnabled: boolean;
  visionRadius: number;
  brightVisionRadius?: number;
  dimVisionRadius?: number;
  /** Optional typed senses layered on top of legacy bright/dim vision. */
  senses?: TokenSense[];
  visionCone?: TokenVisionCone;
  lamp?: TokenLamp;
  disposition: "friendly" | "neutral" | "hostile";
  imageAssetId?: ID;
  ownerUserIds?: ID[];
  notes?: string;
  conditions?: TokenCondition[];
  auras?: TokenAura[];
  targetedByUserIds?: ID[];
  metadata: Record<string, unknown>;
}

/** Fields for a token update. The request also requires the inspected token's expectedUpdatedAt. */
export type TokenPatchInput = Partial<Pick<Token,
  | "name" | "x" | "y" | "width" | "height" | "rotation" | "elevation" | "layer" | "hidden" | "locked"
  | "visionEnabled" | "visionRadius" | "senses" | "disposition" | "ownerUserIds" | "notes" | "conditions"
  | "auras" | "targetedByUserIds" | "metadata"
>> & {
  /** With x and y, takes back the latest step instead of walking there. */
  undo?: boolean;
  /** Null detaches the actor. Omission keeps the current link. */
  actorId?: ID | null;
  /** Null clears the token's image. Omission keeps the current art. */
  imageAssetId?: ID | null;
  /** Null restores the runtime-derived bright radius. */
  brightVisionRadius?: number | null;
  /** Null restores the runtime-derived dim radius. */
  dimVisionRadius?: number | null;
  /** Null restores full-circle vision. */
  visionCone?: Token["visionCone"] | null;
  /** Configure or detach a carried light as a standalone token patch. */
  lamp?: TokenLamp | null;
  /** An authorized owner may switch or aim their existing light. */
  lampControl?: TokenLampControl;
  /** Standalone GM edit. Private alternatives are returned only in the GM campaign snapshot. */
  faceChange?: TokenFaceCommand;
};

/** One image, placed in a single operation with no actor, sight or lighting. */
export interface BoardArtInput {
  expectedUpdatedAt: string;
  imageAssetId: ID;
  layer: "map" | "player";
  width: number;
  height: number;
  /** Up to six top-left coordinates in scene pixels. */
  positions: VisionPoint[];
}

export interface BoardArtResult {
  tokens: Token[];
  sceneUpdatedAt: string;
}

/** One revision-guarded position update in an atomic scene token move. */
export interface TokenMoveBatchEntry {
  tokenId: ID;
  x: number;
  y: number;
  expectedUpdatedAt: string;
}

/** Optional review for a single move. Route and stops are token centres in scene
 * pixels. Cost and base budget are feet on a grid or pixels on a gridless map. */
export interface TokenMovementPlan {
  budget: number;
  dash: boolean;
  /** In combat, reject steps leaving a visible opponent's reach for every mover. */
  avoidReactions?: boolean;
  via: VisionPoint[];
  route: VisionPoint[];
  cost: number;
  reviewedReactions?: ID[];
  /** A group uses one allowance per piece. The outer route belongs to the
   * leader. Followers are ordered independently of the batch destinations. */
  group?: {
    mode: "formation" | "single-file";
    leaderTokenId: ID;
    followers: Array<{ tokenId: ID; route: VisionPoint[]; cost: number; reviewedReactions?: ID[] }>;
  };
}

/** All entries are validated before any token is moved. */
export interface TokenMoveBatchRequest {
  /** Reject the whole move if scene geometry or grid settings changed after preparation. */
  expectedSceneUpdatedAt: string;
  changes: TokenMoveBatchEntry[];
  /** Rebuild the route against the caller's live map and sight before committing. */
  movementPlan?: TokenMovementPlan;
  /** Takes back the latest step, and gives its distance back during that creature's turn. */
  undo?: boolean;
}

export interface TokenMoveBatchResult {
  tokens: Token[];
  movedAt: string;
  /** One revision-guarded inverse command that restores every moved token. */
  undo: TokenMoveBatchRequest;
}

export interface TokenCondition {
  id: ID;
  name: string;
}

export interface TokenAura {
  id: ID;
  name: string;
  radius: number;
  color?: string;
}

export interface CharacterClaimOption {
  actorId: ID;
  name: string;
  updatedAt: string;
  offered: boolean;
}

export interface CharacterClaimResult {
  actorId: ID;
  sceneId: ID;
  tokenId: ID;
}

export interface Actor extends Timestamps {
  /** Explicit GM opt-in for a player character. */
  characterClaimOffered?: boolean;
  characterClaimOfferedByUserId?: ID;
  id: ID;
  campaignId: ID;
  worldId?: ID;
  systemId: ID;
  ownerUserId?: ID;
  type: string;
  name: string;
  imageAssetId?: ID;
  data: Record<string, unknown>;
  permissions: Record<ID, PermissionName[]>;
}

export interface Item extends Timestamps {
  id: ID;
  campaignId: ID;
  worldId?: ID;
  systemId: ID;
  actorId?: ID;
  type: string;
  name: string;
  data: Record<string, unknown>;
}

export type CharacterTransferStatus = "pending" | "accepted" | "declined" | "cancelled";

export interface CharacterTransfer extends Timestamps {
  id: ID;
  campaignId: ID;
  actorId: ID;
  fromUserId?: ID;
  toUserId: ID;
  initiatedByUserId: ID;
  actorUpdatedAt: string;
  status: CharacterTransferStatus;
  resolvedAt?: string;
  resolvedByUserId?: ID;
}

/** Prepared D&D commit families whose exact state roots can be undone. */
export type DndRulesMutationKind = "typed_damage" | "vitals" | "combatant_sync" | "action" | "effect_schedule" | "concentration";

export type DndRulesMutationStatus = "applied" | "undone";

/**
 * Exact pre-commit actor root plus the revision written by the commit.
 * Undo requires the exact afterRevision or a recorded restoration of it by the host.
 */
export interface DndRulesMutationActorRoot {
  actorId: ID;
  before: {
    data: Record<string, unknown>;
    revision: string;
  };
  afterRevision: string;
}

/**
 * Exact pre-commit item root plus the revision written by the commit.
 * Undo must require the current Item.updatedAt to equal `afterRevision`.
 */
export interface DndRulesMutationItemRoot {
  itemId: ID;
  before: {
    data: Record<string, unknown>;
    revision: string;
  };
  afterRevision: string;
}

/**
 * Combat mutations retain the full pre-commit row because scheduled effects
 * can change combatants, history, and schedule events in one atomic commit.
 */
export interface DndRulesMutationCombatRoot {
  combatId: ID;
  /** Requests this commit left alone are not copied. They stay on the tracker. */
  before: Combat;
  /** Requests this commit added. Present when `before.actions` holds only the requests it changed. */
  addedActionIds?: ID[];
  afterRevision: string;
}

export interface DndRulesMutationRoots {
  actors: DndRulesMutationActorRoot[];
  items: DndRulesMutationItemRoot[];
  combat?: DndRulesMutationCombatRoot;
}

/**
 * Durable, server-authored undo ledger for prepared D&D rules commits.
 * Root snapshots must be captured before mutation and stored as detached data.
 */
export interface DndRulesMutation extends Timestamps {
  id: ID;
  campaignId: ID;
  kind: DndRulesMutationKind;
  preparedPreviewKey: string;
  committedByUserId: ID;
  status: DndRulesMutationStatus;
  roots: DndRulesMutationRoots;
  /** Inverse also needs a current, server-only combat zone revision. */
  combatZoneChange?: true;
  /** Pieces the rules moved. Undo puts each one back unless it has moved since. */
  tokenMoves?: Array<{ tokenId: ID; x: number; y: number; afterRevision: string }>;
  /** Saves those moves asked for in areas on the map. Undo withdraws the ones still waiting. */
  zoneContacts?: Array<{ zoneId: ID; contactIds: ID[]; seen: Array<{ round: number; turn: ID; actorId: ID }> }>;
  /** One-attack bonuses this attack used up on its targets. Undo gives them back. */
  spentRiders?: Array<{ actorId: ID; effect: Record<string, unknown> }>;
  /** Private guard for linked automation. A verified inverse can restore a root at a new revision. */
  tableEffects?: { outstanding: number; actors: Array<{ actorId: ID; updatedAt: string }>; combatUpdatedAt?: string };
  undoneAt?: string;
  undoneByUserId?: ID;
}

export interface DndRulesMutationUndoDescriptor {
  mutationId: ID;
  expectedActorUpdatedAt: Record<ID, string>;
  expectedItemUpdatedAt: Record<ID, string>;
  expectedCombatUpdatedAt?: string;
}

export type DndRulesMutationUndoRequest = Omit<DndRulesMutationUndoDescriptor, "mutationId">;

export interface DndRulesMutationUndoResult {
  undone: true;
  mutation: DndRulesMutation;
  actors: Actor[];
  items: Item[];
  combat?: Combat;
}

export interface Dnd5eSrdPreparedActionCommitRequest {
  preparedPreviewKey: string;
  expectedUpdatedAt: string;
}

export type Dnd5eSrdConcentrationEndInput =
  | { prepare: true; reason?: string }
  | {
      preparedPreviewKey: string;
      expectedActorUpdatedAt: Record<string, string>;
      expectedCombatUpdatedAt: Record<string, string>;
      reason?: string;
    };

export interface Dnd5eSrdConcentrationEndResult {
  actor: Actor;
  concentrationEnded: true;
  status?: "ready";
  review?: {
    reason: string;
    actorUpdates: Array<{ actorId: ID; before: Record<string, unknown>; after: Record<string, unknown> }>;
    changes: Array<{ actorId: ID; reason: string; removedEffectIds: string[]; removedConditionIds: string[] }>;
    combatUpdates: Array<{ combatId: ID; before: Combat; after: Combat }>;
  };
  preparation?: {
    preparedPreviewKey: string;
    actorId: string;
    request: { reason: string };
    revisions: {
      actorUpdatedAt: Record<string, string>;
      combatUpdatedAt: Record<string, string>;
    };
    resolutionHash: string;
  };
  updatedActors?: Actor[];
  updatedCombats?: Combat[];
  rulesMutationId?: string;
  undo?: DndRulesMutationUndoDescriptor;
}

/** A table-reported save must match the actual pending check on the current sheet. */
export interface Dnd5eSrdConcentrationCheck {
  actorId: ID;
  expectedActorUpdatedAt: string;
  /** Total for this hit after defenses, before temporary HP. */
  damage: number;
  dc: number;
}

/** A single total (possibly rolled by the server), or independently defended components. */
export type Dnd5eSrdTypedDamageInput = {
  operation: "typed-damage";
  /** A critical hit against a creature at 0 HP causes two failed Death Saves. */
  criticalHit?: boolean;
  /** Additional recipients. The actor in the route is always included. */
  targetActorIds?: ID[];
  /** Record a successful save only. Failed saves require separate, reviewed concentration cleanup. */
  successfulConcentrationSaves?: Dnd5eSrdConcentrationCheck[];
} & ({
  amount?: number;
  formula?: string;
  damageType: string | string[];
  components?: never;
  /** Per-target totals for known saving throw outcomes and manual rulings. */
  targetDamages?: Array<{ actorId: ID; amount: number; damageType?: string | string[] }>;
} | {
  components: Array<{ amount: number; damageType: string }>;
  amount?: never;
  formula?: never;
  damageType?: never;
  targetDamages?: never;
});

export interface Dnd5eSrdTypedDamageApplyRequest {
  preparedPreviewKey: string;
  expectedActorUpdatedAt: Record<ID, string>;
  expectedItemUpdatedAt: Record<ID, string>;
  /** Required when the reviewed targets participate in an active combat. */
  expectedCombatUpdatedAt?: string;
}

export interface Dnd5eSrdTypedDamageApplyResult {
  applied: true;
  actor: Actor;
  actors: Actor[];
  /** Present when applying damage synchronized an active combatant lifecycle. */
  combat?: Combat;
  previews: Array<{ actorId: ID; actorName: string; preview: Record<string, unknown> }>;
  rulesMutationId: ID;
  undo: DndRulesMutationUndoDescriptor;
}

/** A DM-authored combat-panel adjustment whose rules math remains server-owned. */
export type Dnd5eSrdCombatVitalsKind = "healing" | "temporaryHitPoints";

export interface Dnd5eSrdCombatVitalsRequest {
  kind: Dnd5eSrdCombatVitalsKind;
  amount: number;
  /** Must be explicitly true for an authorized resurrection effect to clear dead state. */
  revivesDead?: boolean;
  expectedActorUpdatedAt: string;
  /** Required exactly when the actor participates in an active combat. */
  expectedCombatUpdatedAt?: string;
}

export interface Dnd5eSrdCombatVitalsAdjustmentResult {
  kind: Dnd5eSrdCombatVitalsKind;
  pool: "hp" | "temporaryHitPoints" | "temporaryHp" | "tempHp";
  requestedAmount: number;
  appliedAmount: number;
  before: number;
  after: number;
  max: number;
  recoveredFromZero: boolean;
}

export interface Dnd5eSrdCombatVitalsMutationResult {
  actor: Actor;
  /** Present when the actor participated in an active combat at commit time. */
  combat?: Combat;
  adjustment: Dnd5eSrdCombatVitalsAdjustmentResult;
  rulesMutationId: ID;
  undo: DndRulesMutationUndoDescriptor;
}

/** Exact paired result for a D&D combatant edit that also changes its linked actor sheet. */
export interface Dnd5eSrdCombatantSyncMutationResult {
  combat: Combat;
  actor: Actor;
  rulesMutationId: ID;
  undo: DndRulesMutationUndoDescriptor;
}

export interface Dnd5eSrdPendingAdvancementCancelRequest {
  pendingAdvancementId: ID;
  expectedUpdatedAt: string;
}

export interface Dnd5eSrdPendingAdvancementCancelResult {
  cancelled: true;
  actorId: ID;
  pendingAdvancementId: ID;
}

/** Durable lifecycle for a rules-previewed actor advancement awaiting confirmation. */
export type Dnd5eSrdPendingAdvancementStatus = "draft" | "ready";

/**
 * Server-authored advancement state. `preparedPreviewKey` binds the stored
 * request to the preview that was prepared against `actorUpdatedAt`.
 */
export interface Dnd5eSrdPendingAdvancement extends Timestamps {
  id: ID;
  campaignId: ID;
  actorId: ID;
  systemId: "dnd-5e-srd";
  status: Dnd5eSrdPendingAdvancementStatus;
  request: Record<string, unknown>;
  preparedPreviewKey?: string;
  actorUpdatedAt: string;
  createdByUserId: ID;
}

export type Dnd5eSrdSpellPreparationTiming = "long-rest" | "class-level";

/** Private sheet guidance. Actual changes still require a checked preview. */
export interface Dnd5eSrdSpellClass {
  className: string;
  classLevel: number;
  ability: string;
  attackBonus: number;
  saveDc: number;
  maxSpellLevel: number;
  capacity: number;
  timing: Dnd5eSrdSpellPreparationTiming;
  replacements: number | "any";
  canChooseClassSpells: boolean;
}

export type Dnd5eSrdSpellPreparationBlockerCode =
  | "unsupported_actor"
  | "manual_legacy_spellcasting"
  | "capacity_unverified"
  | "later_level_spell_acquisition_manual"
  | "timing_mismatch"
  | "always_prepared_excluded"
  | "spell_not_owned"
  | "class_spell_unverified"
  | "class_source_ambiguous"
  | "spell_level_unavailable"
  | "wizard_spellbook_unverified"
  | "capacity_exceeded"
  | "change_limit_exceeded"
  | "duplicate_selection";

export interface Dnd5eSrdSpellPreparationBlocker {
  code: Dnd5eSrdSpellPreparationBlockerCode;
  message: string;
  itemId?: ID;
}

export interface Dnd5eSrdSpellPreparationCapacity {
  className: string;
  limit: number;
  selected: number;
  alwaysPrepared: number;
  source: "stored" | "class-progression" | "level-one-class";
  classes?: Array<{ className: string; limit: number; selected: number }>;
}

export interface Dnd5eSrdSpellPreparationChange {
  itemId: ID;
  name: string;
  compendiumEntryId: string;
  /** A new canonical class spell the host will add on apply. */
  grant?: { className: string; level: number; contentVersion: string };
  fromPrepared: boolean;
  toPrepared: boolean;
}

export interface Dnd5eSrdSpellPreparationPlan {
  status: "ready" | "blocked";
  actorId: ID;
  className?: string;
  timing: Dnd5eSrdSpellPreparationTiming;
  requiredTiming?: Dnd5eSrdSpellPreparationTiming;
  capacity?: Dnd5eSrdSpellPreparationCapacity;
  selectedSpellIds: ID[];
  eligibleSpellIds: ID[];
  alwaysPreparedSpellIds: ID[];
  ritualCastableSpellIds?: ID[];
  changes: Dnd5eSrdSpellPreparationChange[];
  blockers: Dnd5eSrdSpellPreparationBlocker[];
  warnings: string[];
}

export interface Dnd5eSrdSpellPreparationPreviewRequest {
  selectedSpellIds: ID[];
  /** Optional Long Rest additions. Existing entries use owned ids above. */
  newClassSpells?: Array<{ className: string; compendiumEntryId: string }>;
  timing: Dnd5eSrdSpellPreparationTiming;
  expectedActorUpdatedAt: string;
  expectedItemUpdatedAt: Record<ID, string>;
}

export interface Dnd5eSrdSpellPreparationPreviewResponse extends Dnd5eSrdSpellPreparationPlan {
  preparedPreviewKey: string;
  actorUpdatedAt: string;
  itemUpdatedAt: Record<ID, string>;
}

export interface Dnd5eSrdSpellPreparationApplyRequest {
  preparedPreviewKey: string;
  expectedActorUpdatedAt: string;
  expectedItemUpdatedAt: Record<ID, string>;
}

export interface Dnd5eSrdSpellPreparationMutationResult {
  applied: true;
  actor: Actor;
  items: Item[];
  plan: Dnd5eSrdSpellPreparationPlan;
}

export type DndControlledCreatureKind = "summon" | "transformation" | "persistent_companion";

export interface DndControlledCreatureSource {
  kind: "spell" | "feature";
  /** Actor that cast the spell or used the feature. */
  actorId: ID;
  /** Actor-owned spell or feature Item, when the action originated from an Item. */
  itemId?: ID;
  name: string;
  systemId: "dnd-5e-srd";
  rulesVersion: string;
}

/** Durable link back to the reviewed action whose consequences commit with the lifecycle. */
export interface DndControlledCreatureOriginatingAction {
  actorId: ID;
  rollId: string;
  label: string;
  preparedPreviewKey: string;
  resolutionHash: string;
}

export type DndControlledCreatureDuration =
  | { mode: "rounds"; combatId: ID; expiresAtRound: number }
  | { mode: "until_time"; expiresAt: string }
  | { mode: "until_dismissed" }
  | { mode: "persistent" };

export interface DndControlledCreatureConcentration {
  sourceActorId: ID;
  groupId: string;
}

export type DndControlledCreatureInitiative =
  | { mode: "shared"; sourceActorId: ID }
  | { mode: "independent"; value?: number };

export interface DndControlledCreatureCommandRequirement {
  required: boolean;
  action: "action" | "bonus_action" | "reaction" | "free" | "none";
  note?: string;
}

export interface DndControlledCreatureLastCommand {
  commandedAt: string;
  commandedByUserId: ID;
  action: DndControlledCreatureCommandRequirement["action"];
  note?: string;
  combatId?: ID;
  round?: number;
}

export interface DndControlledCreatureTransformationSnapshot {
  actor: {
    name: string;
    type: string;
    imageAssetId?: ID;
    data: Record<string, unknown>;
  };
  /** Only items changed by the transformation are captured. */
  items: Array<{
    id: ID;
    actorId?: ID;
    data: Record<string, unknown>;
  }>;
  combatants: Array<{
    combatId: ID;
    combatantId: ID;
    initiative: number;
  }>;
}

/** Typed metadata stored at Actor.data.dnd5eControlledCreature. */
export interface DndControlledCreatureRecord extends Timestamps {
  version: 1;
  id: ID;
  campaignId: ID;
  kind: DndControlledCreatureKind;
  status: "active" | "dismissed" | "expired" | "concentration_ended" | "reverted";
  source: DndControlledCreatureSource;
  originatingAction?: DndControlledCreatureOriginatingAction;
  controllerUserId: ID;
  controllerActorId: ID;
  ownerUserId: ID;
  linkedActorId: ID;
  linkedTokenIds: ID[];
  duration: DndControlledCreatureDuration;
  concentration?: DndControlledCreatureConcentration;
  initiative: DndControlledCreatureInitiative;
  command: DndControlledCreatureCommandRequirement;
  lastCommand?: DndControlledCreatureLastCommand;
  transformation?: {
    hpCarryover: "preserve" | "replace";
    equipmentCarryover: "preserve" | "suppress";
    snapshot: DndControlledCreatureTransformationSnapshot;
  };
}

export interface DndControlledCreatureActorTemplate {
  name: string;
  type: string;
  imageAssetId?: ID;
  data: Record<string, unknown>;
}

export interface DndControlledCreatureTokenTemplate {
  name?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  hidden?: boolean;
  disposition: "friendly" | "neutral" | "hostile";
  imageAssetId?: ID;
}

export interface DndControlledCreatureCreateRequest {
  kind: DndControlledCreatureKind;
  sceneId?: ID;
  combatId?: ID;
  targetActorId?: ID;
  source: DndControlledCreatureSource;
  originatingAction?: DndControlledCreatureOriginatingAction;
  controllerUserId: ID;
  controllerActorId: ID;
  ownerUserId: ID;
  actor: DndControlledCreatureActorTemplate;
  token?: DndControlledCreatureTokenTemplate;
  duration: DndControlledCreatureDuration;
  concentration?: DndControlledCreatureConcentration;
  initiative: DndControlledCreatureInitiative;
  command: DndControlledCreatureCommandRequirement;
  transformation?: {
    hpCarryover?: "preserve" | "replace";
    equipmentCarryover?: "preserve" | "suppress";
  };
  /** A human confirmed every warning returned by the immediately preceding preview. */
  manualReviewConfirmed?: boolean;
}

export type DndControlledCreatureHandoffManualField =
  | "actor.name"
  | "actor.type"
  | "actor.statBlock"
  | "actor.hitPoints"
  | "sceneId"
  | "token"
  | "duration"
  | "concentration"
  | "initiative"
  | "command"
  | "transformation.form"
  | "transformation.equipmentCarryover";

export interface DndControlledCreatureHandoffManualChoice {
  field: DndControlledCreatureHandoffManualField;
  reason: string;
}

export interface DndControlledCreatureCreatePrefill {
  kind: DndControlledCreatureKind;
  source: DndControlledCreatureSource;
  originatingAction?: DndControlledCreatureOriginatingAction;
  controllerUserId?: ID;
  controllerActorId: ID;
  ownerUserId?: ID;
  sceneId?: ID;
  combatId?: ID;
  targetActorId?: ID;
  actor?: {
    name?: string;
    type?: string;
    imageAssetId?: ID;
    data?: Record<string, unknown>;
  };
  token?: Partial<DndControlledCreatureTokenTemplate>;
  duration?: DndControlledCreatureDuration;
  concentration?: DndControlledCreatureConcentration;
  initiative?: DndControlledCreatureInitiative;
  command?: DndControlledCreatureCommandRequirement;
  transformation?: {
    hpCarryover?: "preserve" | "replace";
    equipmentCarryover?: "preserve" | "suppress";
  };
}

/** Typed bridge emitted by a spell/feature action before any resource is spent. */
export interface DndControlledCreatureActionHandoff {
  version: 1;
  status: "supported" | "manual_required";
  action: {
    actorId: ID;
    rollId: string;
    label: string;
    preparedPreviewKey?: string;
    resolutionHash?: string;
    /** Human-readable resource cost for this review only. The host charges the verified action. */
    payment?: string;
  };
  prefill: DndControlledCreatureCreatePrefill;
  /** Choose one source-provided stat block and a listed creature type. Preserve all other fields. */
  forms?: Array<{ id: string; name: string; summary: string; types: string[]; data: Record<string, unknown> }>;
  sourcedFields: string[];
  manualChoices: DndControlledCreatureHandoffManualChoice[];
}

export type DndControlledCreatureManualReviewCategory = "stat_block" | "hit_points" | "equipment" | "concentration" | "initiative";

export interface DndControlledCreatureManualReview {
  id: string;
  category: DndControlledCreatureManualReviewCategory;
  message: string;
  resolution: string;
}

export interface DndControlledCreatureRevisionSet {
  actors: Record<ID, string>;
  items: Record<ID, string>;
  tokens: Record<ID, string>;
  combats: Record<ID, string>;
  scenes: Record<ID, string>;
  encounters: Record<ID, string>;
}

export interface DndControlledCreaturePreview {
  campaignId: ID;
  systemId: "dnd-5e-srd";
  previewToken: string;
  ready: boolean;
  summary: string;
  errors: string[];
  manualReview: DndControlledCreatureManualReview[];
  warnings: string[];
  requiredRevisions: DndControlledCreatureRevisionSet;
  affected: {
    actorIds: ID[];
    itemIds: ID[];
    tokenIds: ID[];
    combatIds: ID[];
    sceneIds: ID[];
  };
}

export interface DndControlledCreatureConfirmRequest {
  request: DndControlledCreatureCreateRequest;
  previewToken: string;
  expectedUpdatedAt: DndControlledCreatureRevisionSet;
}

export interface DndControlledCreatureEndRequest {
  reason: "dismissed" | "expired";
  expectedUpdatedAt: DndControlledCreatureRevisionSet;
}

export interface DndControlledCreatureCommandRequest {
  expectedUpdatedAt: DndControlledCreatureRevisionSet;
  note?: string;
  combatId?: ID;
  round?: number;
}

export interface DndControlledCreatureConcentrationEndRequest {
  sourceActorId: ID;
  groupId: string;
  reason?: string;
  expectedUpdatedAt: DndControlledCreatureRevisionSet;
}

export interface DndControlledCreatureMutationResult {
  action: "created" | "transformed" | "commanded" | "dismissed" | "expired" | "concentration_ended" | "reverted";
  records: DndControlledCreatureRecord[];
  actors: Actor[];
  tokens: Token[];
  combats: Combat[];
  removedActorIds: ID[];
  removedTokenIds: ID[];
}

/** Opt-in creation of a player's first guided character. Starting XP never skips advancement choices. */
export interface DndPlayerCreationPolicy {
  startingLevel: number;
  useOfferedPositions: boolean;
}

export interface DndCharacterReviewPolicy {
  mode: "optional" | "required";
  playerCreation?: DndPlayerCreationPolicy;
  updatedAt: string;
  updatedByUserId: ID;
}

/** The same builder inventory drives the web editor, SDK and OpenAPI contract. */
export const dndCustomContentKinds = Object.freeze(["monster", "spell", "item", "feat", "species", "background", "class", "subclass", "condition", "rule"] as const);
export type DndCustomContentKind = typeof dndCustomContentKinds[number];

export const dnd5eAbilities = Object.freeze(["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"] as const);
export const dnd5eStandardArray: readonly number[] = Object.freeze([15, 14, 13, 12, 10, 8]);
export type Dnd5eAbility = typeof dnd5eAbilities[number];
export type Dnd5eAbilityScoreMethod = "standard-array" | "point-buy" | "rolled" | "manual";
export type Dnd5eStandardArrayAssignment = Record<Dnd5eAbility, number>;

export interface DndCharacterReviewValidationIssue {
  entityKind: "actor" | "item";
  entityId: ID;
  path: string;
  severity: "error" | "warning";
  code: string;
  message: string;
}

/** Portable validation evidence captured at submission time. */
export interface DndCharacterReviewValidationSnapshot {
  systemId: "dnd-5e-srd";
  rulesVersion: string;
  actorSchemaVersion: string;
  itemSchemaVersion: string;
  errors: number;
  warnings: number;
  issues: DndCharacterReviewValidationIssue[];
}

export interface DndCharacterReviewDecision {
  status: "approved" | "changes_requested";
  decidedAt: string;
  decidedByUserId: ID;
  /** Required for changes_requested and for approval that overrides validation errors. */
  reason?: string;
  overrideValidation: boolean;
}

/** Typed metadata stored at Actor.data.dnd5eCharacterReview. */
export interface DndCharacterReviewState {
  version: 1;
  id: ID;
  status: "submitted" | "approved" | "changes_requested";
  fingerprint: string;
  submittedAt: string;
  submittedByUserId: ID;
  validation: DndCharacterReviewValidationSnapshot;
  decision?: DndCharacterReviewDecision;
}

export type DndCharacterReviewEffectiveStatus = "not_submitted" | "submitted" | "approved" | "changes_requested" | "stale";

export interface DndCharacterReviewEntry {
  actor: Actor;
  review?: DndCharacterReviewState;
  effectiveStatus: DndCharacterReviewEffectiveStatus;
  stale: boolean;
  currentFingerprint: string;
  currentValidation: DndCharacterReviewValidationSnapshot;
  expectedActorUpdatedAt: string;
  expectedItemUpdatedAt: Record<ID, string>;
}

export interface DndCharacterReviewListResponse {
  policy: { mode: DndCharacterReviewPolicy["mode"]; configured: boolean; playerCreation?: DndPlayerCreationPolicy };
  campaignUpdatedAt: string;
  entries: DndCharacterReviewEntry[];
}

export interface DndCharacterReviewSubmitRequest {
  expectedActorUpdatedAt: string;
  expectedItemUpdatedAt: Record<ID, string>;
}

export interface DndCharacterReviewDecisionRequest {
  action: "approve" | "request_changes";
  expectedActorUpdatedAt: string;
  expectedFingerprint: string;
  reason?: string;
  overrideValidation?: boolean;
}

export interface DndCharacterReviewPolicyUpdateRequest {
  mode: DndCharacterReviewPolicy["mode"];
  /** Omit to preserve, null to disable. Required review always disables direct creation. */
  playerCreation?: DndPlayerCreationPolicy | null;
  expectedCampaignUpdatedAt: string;
}

/** D&D inventory ownership is explicit for actorless party-stash items. Actor-bound items continue to use Item.actorId. */
export type Dnd5eInventoryOwnerRef =
  | { kind: "actor"; actorId: ID }
  | { kind: "party_stash"; stashId: ID };

/** Typed metadata stored under Item.data.dnd5eInventory by the strict inventory routes. */
export interface Dnd5eInventoryMetadata {
  version: 1;
  quantity: number;
  weightLb: number;
  storage?: { kind: "party_stash"; stashId: ID };
  parentItemId?: ID;
  container?: {
    capacityLb: number;
    extradimensional?: boolean;
  };
  /** Shots spent from this stack since the last post-fight decision. */
  ammunitionSpent?: number;
  /** Initial capacity for consumable gear with a fixed use counter. */
  useLimit?: number;
  /** Selected ammunition stack for a weapon. The stack must share the same owner and match the weapon's ammunition kind. */
  ammunitionSourceItemId?: ID;
}

export interface Dnd5eContainerSummary {
  itemId: ID;
  name: string;
  capacityLb: number;
  contentsWeightLb: number;
  remainingCapacityLb: number;
  overCapacityByLb: number;
  depth: number;
  extradimensional: boolean;
}

export interface Dnd5eCarryingSummary {
  owner: Dnd5eInventoryOwnerRef;
  itemCount: number;
  totalQuantity: number;
  carriedWeightLb: number;
  /** Already included in carriedWeightLb, at 50 coins per pound. */
  coinWeightLb?: number;
  pushDragLiftLb?: number;
  capacityLb?: number;
  remainingCapacityLb?: number;
  overCapacityByLb: number;
  status: "within_capacity" | "over_capacity" | "manual_review";
  containers: Dnd5eContainerSummary[];
  warnings: string[];
}

/** Campaign-scoped Item.data.dnd5ePartyStash payload. */
export interface Dnd5ePartyStashData {
  version: 1;
  name: string;
  capacityLb?: number;
  currency: Record<string, number>;
}

export interface Dnd5eMerchantCatalogEntry {
  id: ID;
  name: string;
  type: string;
  unitPriceGp: number;
  sellPriceGp?: number;
  /** Undefined means the merchant does not track stock for this entry. */
  availableQuantity?: number;
  compendiumEntryId?: ID;
  data: Record<string, unknown>;
}

/** The server keeps the DC and attempt ledger private to shop managers. */
export interface Dnd5eShopTerms {
  open: boolean;
  dc: number;
  /** Discount for meeting the DC exactly. Zero disables bargaining. */
  discountPercent: number;
  /** Optional percentage points earned per point over the DC. Set together with maxDiscountPercent. */
  bonusPerPoint?: number;
  /** Optional maximum total discount. Omit both settings for a flat discount. */
  maxDiscountPercent?: number;
  allowSales: boolean;
}

export interface Dnd5eShopAttempt {
  userId: ID;
  actorId: ID;
  rollId: ID;
  formula: string;
  total: number;
  success: boolean;
}

export interface Dnd5eShopState extends Omit<Dnd5eShopTerms, "dc"> {
  dc?: number;
  openingId?: ID;
  attempts?: Dnd5eShopAttempt[];
  /** Net units paid for in this opening. Managers see the ledger, shoppers only their own quantities. */
  purchases?: { actorId: ID; catalogEntryId: ID; quantity: number }[];
}

export interface Dnd5eShopOffer {
  merchantId: ID;
  purchases?: Dnd5eShoppingLine[];
  formula?: string;
  /** Only for the selected character. Never expose other shoppers' checks. */
  result?: Omit<Dnd5eShopAttempt, "userId" | "actorId">;
  unavailable?: string;
  /** The server's earned percentage for this hero, including any bonus. */
  discountPercent: number;
}

export interface Dnd5eShoppingLine {
  catalogEntryId: ID;
  quantity: number;
}

/** Campaign-scoped Item.data.dnd5eMerchant payload. */
export interface Dnd5eMerchantData {
  version: 1;
  name: string;
  description: string;
  buybackRate: number;
  /** Undefined means merchant liquidity is resolved manually by the GM. */
  currency?: Record<string, number>;
  catalog: Dnd5eMerchantCatalogEntry[];
  /** Existing merchants without a shop remain available at their list price. */
  shop?: Dnd5eShopState;
}

/** Typed combat-loot lifecycle stored under Item.data.dnd5eLoot. */
export interface Dnd5eLootData {
  version: 1;
  combatId: ID;
  rewardId: ID;
  status: "available" | "claimed" | "assigned";
  claimedByUserId?: ID;
  claimedForActorId?: ID;
  assignedByUserId?: ID;
  assignedToActorId?: ID;
  assignedAt?: string;
}

export interface Dnd5eInventoryOverview {
  campaignId: ID;
  campaignUpdatedAt: string;
  actor?: Actor;
  actorItems: Item[];
  actorSummary?: Dnd5eCarryingSummary;
  attunement?: {
    limit: number;
    activeAttunedItemIds: ID[];
    inactiveAttunedItemIds: ID[];
    overrideReason?: string;
    restrictions: { itemId: ID; reason: string }[];
  };
  partyStash?: Item;
  partyStashItems: Item[];
  partyStashSummary?: Dnd5eCarryingSummary;
  merchants: Item[];
  shopOffers?: Dnd5eShopOffer[];
  lootItems: Item[];
  warnings: string[];
}

export type JournalEntryKind = "folder" | "entry";

export type JournalEntityType =
  | "actor"
  | "scene"
  | "item"
  | "journal"
  | "handout"
  | "encounter";

/** A deliberate knowledge-graph edge authored on a journal entry. */
export interface JournalEntityLink {
  id: ID;
  targetType: JournalEntityType;
  targetId: ID;
  label?: string;
}

export type JournalCanonStatus = "draft" | "in_review" | "canonical" | "rejected";

/** Immutable content snapshot captured before each journal mutation. */
export interface JournalEntryRevision {
  id: ID;
  revision: number;
  kind: JournalEntryKind;
  parentId?: ID;
  title: string;
  body: string;
  visibility: Visibility;
  visibleToUserIds: ID[];
  visibleToActorIds: ID[];
  tags: string[];
  links: JournalEntityLink[];
  canonStatus: JournalCanonStatus;
  changedBy: ID;
  createdAt: string;
}

export interface JournalBacklink {
  sourceEntryId: ID;
  sourceTitle: string;
  link: JournalEntityLink;
}

export interface JournalEntry extends Timestamps {
  id: ID;
  campaignId: ID;
  worldId?: ID;
  parentId?: ID;
  /** Legacy entries normalize to `entry`. */
  kind?: JournalEntryKind;
  title: string;
  body: string;
  visibility: Visibility;
  visibleToUserIds: ID[];
  visibleToActorIds: ID[];
  tags: string[];
  /** Legacy entries normalize to an empty list. API payloads filter inaccessible targets. */
  links?: JournalEntityLink[];
  /** Monotonic content revision; legacy entries normalize to 1. */
  revision?: number;
  /** Internal immutable history. Normal journal reads omit this field. */
  revisions?: JournalEntryRevision[];
  /** AI- or player-authored content is never canonical without an explicit DM review action. */
  canonStatus?: JournalCanonStatus;
  canonReviewedBy?: ID;
  canonReviewedAt?: string;
  canonReviewNote?: string;
  createdBy: ID;
  updatedBy: ID;
}

export type PresentationTarget = { targetId: ID; expectedUpdatedAt: string } & (
  | { targetType: "handout"; sceneId?: never; pinId?: never }
  | { targetType: "handout" | "journal"; sceneId: ID; pinId: ID }
);

export type PresentContentRequest = PresentationTarget & { recipientUserIds: ID[] };

export interface PresentationReceipt {
  deliveredUserIds: ID[];
}

export interface Handout extends Timestamps {
  id: ID;
  campaignId: ID;
  worldId?: ID;
  title: string;
  body: string;
  visibility: Visibility;
  assetIds: ID[];
  /** Added after the original archive schema; omitted values normalize to empty arrays. */
  visibleToUserIds?: ID[];
  visibleToActorIds?: ID[];
  tags?: string[];
  readByUserIds?: ID[];
  createdBy?: ID;
  updatedBy?: ID;
}

/** A one-message request to publish this actor revision's display name. */
export interface ChatSpeaker {
  actorId: ID;
  expectedActorUpdatedAt: string;
}

export interface ChatMessage extends Timestamps {
  id: ID;
  campaignId: ID;
  sceneId?: ID;
  userId: ID;
  type: MessageType;
  body: string;
  visibility: "public" | "gm_only" | "whisper";
  recipientUserIds: ID[];
  /** The agreed name at send time. userId remains the account that sent it. */
  speakerName?: string;
  rollId?: ID;
  /** UTF-16 offset of the server-rendered total in body for an inline roll. */
  inlineRollAt?: number;
  /** Immutable reference only. Access to the named public revision is checked for each roller. */
  macroInvite?: { macroId: ID; expectedMacroUpdatedAt: string };
  rollableTableId?: ID;
  /** Server-selected tickets in result order. Absent on legacy draws. */
  tableDraws?: TableDrawReceipt[];
  cardDeckId?: ID;
  replyToMessageId?: ID;
  moderationStatus?: ChatModerationStatus;
  moderatedByUserId?: ID;
  moderatedAt?: string;
  editedByUserId?: ID;
  editedAt?: string;
}

export interface PartyRollRecipient {
  actorId: ID;
  actorName: string;
  userId: ID;
  unavailable?: true;
  result?: Pick<DiceRoll, "id" | "formula" | "total">;
}

export interface PartyRollChallenge {
  dc: number;
  rule: "any" | "half" | "all";
  audience: "gm_only" | "recipients";
}

export interface PartyRollCreate {
  rollId: string;
  actorIds: ID[];
  instruction?: string;
  challenge?: PartyRollChallenge;
  /** Guard the intended audience against character transfers while composing. */
  expectedRecipients?: Array<{ actorId: ID; recipientVersion: string }>;
}

export interface PartyRollClose {
  action: "close";
  requestId: ID;
  expectedUpdatedAt: string;
}

export interface PartyRollRequest extends Timestamps {
  id: ID;
  campaignId: ID;
  rollId: string;
  label: string;
  instruction?: string;
  challenge?: PartyRollChallenge;
  closedAt?: string;
  recipients: PartyRollRecipient[];
}

/** Installation-local retry and seat identity. Never included in player or GM responses. */
export interface StoredPartyRollRequest extends PartyRollRequest {
  creation?: { scopedKeyHash: string; inputHash: string };
  closure?: { scopedKeyHash: string; inputHash: string };
  recipients: Array<PartyRollRecipient & { memberId?: ID }>;
}

export interface PartyRollChoice {
  actorId: ID;
  actorName: string;
  playerName: string;
  recipientVersion: string;
  rolls: Array<{ id: string; label: string }>;
}

export interface DiceRoll extends Timestamps {
  id: ID;
  campaignId: ID;
  userId: ID;
  /** Actor whose sheet/action produced the roll. Generic dice rolls omit it. */
  actorId?: ID;
  formula: string;
  label?: string;
  visibility: "public" | "gm_only" | "whisper";
  terms: DiceRollTerm[];
  total: number;
  fairness?: DiceRollFairness;
  /** This check has already set a shop price and cannot be rerolled. */
  settledHaggle?: true;
  heroicInspiration?: DiceRollHeroicInspirationLink;
  /** A deleted, conflicting private chat link leaves the result and any remaining linked text visible only to chat moderators. */
  requiresChatModeration?: true;
  /** Response only. A live chat link restricts this imported roll beyond its recorded visibility, even outside the current page. */
  hasPrivateChatLink?: true;
}

export type DiceRollHeroicInspirationLink =
  | {
      kind: "original";
      actorId: ID;
      rerollRollId: ID;
    }
  | {
      kind: "reroll";
      actorId: ID;
      originalRollId: ID;
      selectedTermIndex: number;
      selectedResultIndex: number;
      originalResult: number;
      replacementResult: number;
    };

/**
 * Deterministic replay metadata for a server-authoritative roll. The public
 * `fairness` field name is retained for compatibility, but the seed hash and
 * reveal are stored with the result. They prove only that the recorded formula,
 * seed, and result replay consistently; they are not a witnessed pre-roll
 * commitment and do not prove that the host selected its seed fairly.
 */
export interface DiceRollFairness {
  algorithm: "xmur3-mulberry32";
  serverSeed: string;
  serverSeedHash: string;
  clientSeed?: string;
}

export interface TableDrawReceipt {
  tableId: ID;
  tableUpdatedAt: string;
  /** Zero-based position in the original table revision. */
  entryIndex: number;
  /** One-based ticket within the pool remaining for this pick. */
  ticket: number;
  ticketCount: number;
}

export interface RollableTableEntry {
  text: string;
  weight: number;
  link?: { kind: "journal" | "actor" | "item"; id: ID };
}

export interface RollableTableInput {
  name: string;
  category: "loot" | "encounter" | "rumor";
  visibility: "public" | "gm_only";
  entries: RollableTableEntry[];
}

export interface RollableTable extends RollableTableInput, Timestamps {
  id: ID;
  campaignId: ID;
}

export type CardBack = "indigo" | "crimson" | "jade" | "slate";
export type CardSymbol = "star" | "moon" | "sun" | "leaf" | "flame" | "eye" | "key" | "crown" | "sword" | "gem";

export interface CustomCard {
  name: string;
  text?: string;
  symbol: CardSymbol;
  copies: number;
}

export type CardDeckContents =
  | { kind: "standard"; jokers: boolean }
  | { kind: "custom"; cards: CustomCard[] };

export interface CardDeckSettings {
  name: string;
  visibility: "public" | "gm_only";
  allowPlayerDraw: boolean;
  back: CardBack;
}

export interface CardDeckInput extends CardDeckSettings {
  contents: CardDeckContents;
}

export type CardFace =
  | Omit<CustomCard, "copies">
  | { name: string; suit: "clubs" | "diamonds" | "hearts" | "spades"; rank: "A" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "10" | "J" | "Q" | "K" }
  | { name: string; suit: "joker"; rank: "Red" | "Black" };

export type CardDeckRound =
  | { phase: "choosing"; prompt: string; answerCount: number; choiceUpdatedAt?: string; selectedCardId?: ID }
  | { phase: "revealed"; prompt: string; answers: Array<{ id: ID; face: CardFace }>; winner?: { answerId: ID; userId: ID } };

/** Only a participant can see the offered face. A partner's hand IDs stay private. */
export type CardDeckTrade =
  | { id: ID; role: "sender"; partnerUserId: ID; yourCardId: ID; theirFace?: CardFace }
  | { id: ID; role: "recipient"; partnerUserId: ID; yourCardId?: ID; theirFace: CardFace };

/** Seat-specific view. A hidden card has no face or link to its position in the definition. */
export interface CardDeck extends CardDeckSettings, Timestamps {
  id: ID;
  campaignId: ID;
  viewerUserId: ID;
  kind: CardDeckContents["kind"];
  /** Only managers receive the editable definition. It contains no live card identifiers. */
  contents?: CardDeckContents;
  size: number;
  drawCount: number;
  handCounts: Array<{ userId: ID; count: number }>;
  hand: Array<{ id: ID; face: CardFace }>;
  table: Array<{ id: ID; userId: ID; face?: CardFace }>;
  discard: Array<{ id: ID; face?: CardFace }>;
  round?: CardDeckRound;
  trades?: CardDeckTrade[];
  scores?: Array<{ userId: ID; points: number }>;
}

export type CardDeckRoundAction =
  | { type: "round.start"; prompt: string }
  | { type: "round.choose"; cardId: ID }
  | { type: "round.withdraw" }
  | { type: "round.reveal" }
  | { type: "round.award"; answerId: ID }
  | { type: "round.close" }
  | { type: "round.resetScores" };

export type CardDeckTradeAction =
  | { type: "trade.offer"; cardId: ID; userId: ID }
  | { type: "trade.counter"; tradeId: ID; cardId: ID }
  | { type: "trade.accept"; tradeId: ID }
  | { type: "trade.cancel"; tradeId: ID };

export type CardDeckAction =
  | CardDeckRoundAction
  | CardDeckTradeAction
  | { type: "edit"; input: CardDeckInput }
  | { type: "shuffle" }
  | { type: "recall"; from: "all" | "table" | "discard" | "hands" }
  | { type: "deal"; userIds: ID[]; count: number }
  | { type: "draw"; count: number }
  | { type: "give"; cardId: ID; userId: ID }
  | { type: "play"; cardId: ID; faceDown: boolean }
  | { type: "reveal"; cardId: ID }
  | { type: "revealAll" }
  | { type: "take"; cardId: ID }
  | { type: "discard"; cardId: ID; from: "hand" | "table" };

export interface CardDeckActionRequest {
  action: CardDeckAction;
  expectedUpdatedAt: string;
}

/** Server-only card locations. Positions refer to individual copies in the expanded definition. */
export interface StoredCardGame {
  drawPile: number[];
  hands: Array<{ userId: ID; cards: Array<{ id: ID; position: number }> }>;
  table: Array<{ id: ID; userId: ID; position: number; faceDown: boolean }>;
  discard: Array<{ id: ID; position: number; faceDown: boolean }>;
  trades?: Array<{
    id: ID;
    sender: { userId: ID; seat: string; cardId: ID };
    recipient: { userId: ID; seat: string; cardId?: ID };
  }>;
  round?:
    | { phase: "choosing"; prompt: string; startedAt: string; choices: Array<{ userId: ID; updatedAt: string; cardId?: ID }> }
    | { phase: "revealed"; prompt: string; answers: Array<{ id: ID; position: number; userId: ID }>; winnerId?: ID };
  scores?: Array<{ userId: ID; points: number }>;
}

export interface StoredCardDeck extends Timestamps {
  id: ID;
  campaignId: ID;
  input: CardDeckInput;
  /** Omitted from portable campaign archives. */
  game?: StoredCardGame;
  creation?: { keyHash: string; inputHash: string };
}

export interface DiceMacro extends Timestamps {
  id: ID;
  campaignId: ID;
  createdBy: ID;
  name: string;
  formula: string;
  visibility: "public" | "gm_only";
}

/** The enclosing roll formula is the reviewed, fully resolved dice expression.
 * The server checks it against a campaign macro revision or a personal template. */
export type DiceMacroReview = (
  | { macroId: ID; expectedMacroUpdatedAt: string; inviteMessageId?: ID; template?: never }
  | { template: string; macroId?: never; expectedMacroUpdatedAt?: never; inviteMessageId?: never }
) & {
  actorId?: ID;
  expectedActorUpdatedAt?: string;
  visibility: "public" | "gm_only";
  inputs: { name: string; value: number }[];
  d20?: "normal" | "advantage" | "disadvantage";
};

export type AudioTrackKind = "music" | "ambient" | "sfx";

/**
 * A GM-curated soundboard entry. `playing`/`volume`/`loop` are synced to every
 * connected client so ambient beds and sound effects play in unison.
 */
export interface AudioTrack extends Timestamps {
  id: ID;
  campaignId: ID;
  createdBy: ID;
  name: string;
  url: string;
  kind: AudioTrackKind;
  loop: boolean;
  playing: boolean;
  volume: number;
  startedAt?: string;
}

export interface DiceRollTerm {
  type: "die" | "modifier" | "binding";
  sign?: -1;
  sides?: number;
  count?: number;
  /** dF has three equally likely outcomes, stored directly as -1, 0 and 1. */
  fate?: true;
  /** Count matching kept faces instead of adding their values. */
  success?: { comparison: "atLeast" | "atMost"; target: number };
  results?: number[];
  kept?: number[];
  exploded?: number[];
  keep?: "highest" | "lowest";
  keepCount?: number;
  drop?: "highest" | "lowest";
  dropCount?: number;
  reroll?: number;
  rerolled?: number[];
  value?: number;
  path?: string;
}

export interface Encounter extends Timestamps {
  id: ID;
  campaignId: ID;
  worldId?: ID;
  /** Rules package used to build this encounter. Omitted on legacy/freeform encounters. */
  systemId?: ID;
  name: string;
  summary: string;
  tokenIds: ID[];
  difficulty?: string;
  /** Exact party snapshot used for difficulty planning. */
  partyActorIds?: ID[];
  /** Reopenable threat composition from the system encounter builder. */
  threats?: Array<{ id: ID; count: number }>;
}

export interface CompendiumMonsterPlacementInput {
  entryId: string;
  expectedUpdatedAt: string;
  x: number;
  y: number;
}

export interface CompendiumMonsterPlacement {
  placementId: ID;
  actor: Actor;
  sceneToken: Token;
  scene: Scene;
}

export interface CompendiumPlacementHistoryInput {
  direction: "undo" | "redo";
  expectedUpdatedAt: string;
}

export type CompendiumPlacementHistoryResult =
  | { direction: "undo"; actorId: ID; tokenId: ID; scene: Scene }
  | ({ direction: "redo" } & CompendiumMonsterPlacement);

export interface EncounterMonsterPlacementDraft {
  threatId?: ID;
  customMonsterItemId?: ID;
  name?: string;
  ownerUserId?: ID;
  x: number;
  y: number;
  width: number;
  height: number;
  layer?: TokenLayer;
  disposition?: Token["disposition"];
}

export interface EncounterMonsterPlacementBatchInput {
  /** Saved encounter whose newly-created scene tokens are being placed. */
  encounterId: ID;
  systemId: ID;
  expectedUpdatedAt: string;
  /** For a reviewed formation, guard the saved roster and only stage its missing threats. */
  expectedEncounterUpdatedAt?: string;
  placements: EncounterMonsterPlacementDraft[];
}

export interface EncounterMonsterPlacementResult {
  threat: Record<string, unknown>;
  actor: Actor;
  sceneToken: Token;
  sheet?: Record<string, unknown>;
}

export interface EncounterMonsterPlacementBatchResult {
  placements: EncounterMonsterPlacementResult[];
  scene: Scene;
  /** Authoritative encounter revision containing exactly the placed token IDs. */
  encounter: Encounter;
  /** Present when placement also linked the encounter to the campaign's one live session. */
  campaignSession?: CampaignSession;
}

export type CampaignSessionStatus = "planned" | "live" | "completed";

/** Private instructions for a session manager. A step is never an executable command. */
export type CampaignSessionStep = {
  id: ID;
  title: string;
  note?: string;
  /** Separate text a GM can explicitly add to the session notes during play. */
  recapNote?: string;
} & (
  | { kind: "note" | "rewards" | "recap" }
  | { kind: "scene" | "encounter" | "handout"; targetId?: ID }
  | {
      kind: "roll";
      rollId: string;
      recipients?: PartyRollCreate["expectedRecipients"];
      instruction?: string;
      dc?: number;
    }
);

export interface CampaignSession extends Timestamps {
  id: ID;
  campaignId: ID;
  status: CampaignSessionStatus;
  title: string;
  number: number;
  agenda: string;
  runSteps?: CampaignSessionStep[];
  notes: string;
  scheduledFor?: string;
  startedAt?: string;
  endedAt?: string;
  sceneIds: ID[];
  encounterIds: ID[];
  recapProposalId?: ID;
  recapJournalId?: ID;
  createdBy: ID;
  updatedBy: ID;
}

export interface Combat extends Timestamps {
  id: ID;
  campaignId: ID;
  encounterId?: ID;
  active: boolean;
  round: number;
  turnIndex: number;
  /** Caller-visible turn identities. Missing ids represent hidden combatants without leaking or mislabeling them. */
  turnPresentation?: {
    currentCombatantId?: ID;
    nextCombatantId?: ID;
    /** Manager-only closing opportunity. Never persisted with the raw combat. */
    legendaryAction?: CombatLegendaryActionPrompt;
    /** Manager-only reminders computed from the complete, unredacted initiative order. */
    environmentActions?: Array<{ mechanicId: ID; when: "before" | "after" }>;
  };
  manualTurnOrder?: boolean;
  combatants: Combatant[];
  /** Every open request, plus the latest decided ones. */
  actions?: CombatAction[];
  /** Confirmed requests no longer listed in `actions`. */
  olderConfirmedActions?: number;
  /** Immutable, server-authored encounter reward distributions. */
  rewards?: CombatReward[];
  /** GM-authored lair actions and regional effects. These remain prompts, not an executable rules DSL. */
  environmentMechanics?: CombatEnvironmentMechanic[];
  /** Bounded, server-authored history of explicit environment-mechanic triggers. */
  environmentMechanicTriggers?: CombatEnvironmentMechanicTrigger[];
  /** Bounded, server-authored history of deterministic scheduled-effect evaluations. */
  effectScheduleEvents?: RulesEffectScheduleEvent[];
  /** Reviewed legendary actions and, for the DM, any closing window before the next actor resets. */
  legendaryActionPrompts?: CombatLegendaryActionPrompt[];
  /** The server plays every creature no person plays, as the GM who asked for it. */
  monsterPilot?: MonsterPilot;
}

/** How hard the monsters try. All three follow the rules and never touch the dice. */
export type MonsterPilotStyle = "gentle" | "fair" | "tough";

export interface MonsterPilot {
  /** Whose permissions it uses. It stops the moment they lose them. */
  userId: ID;
  style: MonsterPilotStyle;
  /** Why it stopped, in plain words. The GM can fix it and carry on. */
  problem?: string;
}

export interface CombatLegendaryActionPrompt extends Timestamps {
  id: ID;
  actorId: ID;
  combatantId: ID;
  actorName: string;
  round: number;
  afterTurnIndex: number;
  remainingUses: number;
  maximumUses: number;
  options: string[];
  resolution: "reviewed-manual";
  /** The next monster needs this window *before* advancing to its own turn. */
  atTurnEnd?: boolean;
  /** A receipt for a used window. Remaining uses belong to later windows. */
  spentOption?: string;
  /** Present only when the encounter's pool may still be set on first use. */
  inLairUses?: number;
  /** Server-derived, structured attack choices. Never inferred from description text. */
  strikes?: DndLegendaryStrike[];
}

export interface DndLegendaryStrike {
  optionName: string;
  name: string;
  attackBonus: number;
  range: string;
  reminder: string;
  components: { formula: string; damageType: string }[];
}

export interface DndLegendaryTarget {
  name: string;
  targetActorId: ID;
  expectedTargetUpdatedAt: string;
  mode: "normal" | "advantage" | "disadvantage";
}

export interface DndLegendaryStrikeResult extends DndLegendaryTarget {
  dice: number[];
  attackBonus: number;
  total: number;
  armorClass: number;
  hit: boolean;
  criticalHit: boolean;
  components: { formula: string; damageType: string; amount: number }[];
}

export interface Dnd5eSrdLegendaryActionSpendRequest {
  promptId: ID;
  optionName: string;
  cost: number;
  expectedActorUpdatedAt: string;
  expectedCombatUpdatedAt: string;
  inLair?: boolean;
  strike?: DndLegendaryTarget;
}

export interface Dnd5eSrdLegendaryActionUse {
  id: ID;
  actorId: ID;
  optionName: string;
  cost: number;
  round: number;
  afterTurnIndex: number;
  remainingUses: number;
  maximumUses: number;
  usedAt: string;
  usedByUserId: ID;
  strike?: DndLegendaryStrikeResult;
}

export interface Dnd5eSrdLegendaryActionSpendResult {
  actor: Actor;
  combat: Combat;
  use: Dnd5eSrdLegendaryActionUse;
}

export type CombatEnvironmentMechanicKind = "lair_action" | "regional_effect";
export type CombatEnvironmentMechanicTiming = "initiative_count" | "round_start" | "round_end" | "manual";

export interface CombatEnvironmentMechanicSchedule {
  timing: CombatEnvironmentMechanicTiming;
  /** Required only for initiative-count scheduling. */
  initiativeCount?: number;
  startsAtRound: number;
  intervalRounds: number;
}

export interface CombatEnvironmentMechanicOption {
  id: ID;
  name: string;
  description: string;
  /** Starts a separate typed damage review. Triggering never changes HP. */
  damage?: { formula: string; damageType: string };
}

export interface CombatEnvironmentMechanic extends Timestamps {
  id: ID;
  kind: CombatEnvironmentMechanicKind;
  name: string;
  description: string;
  visibility: "public" | "gm_only";
  enabled: boolean;
  schedule: CombatEnvironmentMechanicSchedule;
  options: CombatEnvironmentMechanicOption[];
  triggerCount: number;
  lastTriggeredRound?: number;
  lastTriggeredAt?: string;
  lastOptionId?: ID;
}

export interface CombatEnvironmentMechanicTrigger extends Timestamps {
  id: ID;
  mechanicId: ID;
  mechanicKind: CombatEnvironmentMechanicKind;
  mechanicName: string;
  round: number;
  turnIndex: number;
  optionId?: ID;
  optionName?: string;
  damage?: CombatEnvironmentMechanicOption["damage"];
  summary: string;
  visibility: "public" | "gm_only";
  triggeredByUserId: ID;
}

export type RulesEffectScheduleTiming =
  | "start_turn"
  | "end_turn"
  | "start_round"
  | "end_round"
  | "initiative_count"
  | "time"
  | "manual";

export interface RulesEffectRepeatSave {
  ability: string;
  dc?: number;
  endsOn: "success" | "failure";
}

/** Optional shape embedded in actor rulesEngine.activeEffects records. */
export interface RulesEffectSchedule {
  timing: RulesEffectScheduleTiming;
  anchorActorId?: ID;
  initiativeCount?: number;
  nextRound?: number;
  intervalRounds?: number;
  remainingTriggers?: number;
  expiresAtRound?: number;
  expiresAt?: string;
  repeatSave?: RulesEffectRepeatSave;
}

export interface RulesEffectScheduleEvent extends Timestamps {
  id: ID;
  effectId: ID;
  actorId: ID;
  label: string;
  phase: RulesEffectScheduleTiming;
  round: number;
  turnIndex: number;
  status: "triggered" | "save_required" | "save_succeeded" | "save_failed" | "expired";
  saveAbility?: string;
  saveDc?: number;
  outcome?: "success" | "failure";
}

export interface CombatReward extends Timestamps {
  id: ID;
  campaignId: ID;
  combatId: ID;
  awardedByUserId: ID;
  recipientActorIds: ID[];
  totalXp: number;
  xpPerActor: number;
  unallocatedXp: number;
  totalGp: number;
  gpPerActor: number;
  unallocatedGp: number;
  loot: string[];
  /** A reviewed distribution of the encounter's remaining XP and treasure. */
  settlement?: boolean;
  /** Durable Item records created by the strict D&D loot workflow. */
  lootItemIds?: ID[];
  note?: string;
}

export interface Combatant {
  id: ID;
  tokenId: ID;
  actorId?: ID;
  /** GM-reviewed hidden participants are omitted from non-manager combat payloads until revealed. */
  hidden?: boolean;
  /** Surprise is reviewed at combat start and imposes disadvantage on D&D initiative. */
  surprised?: boolean;
  name: string;
  initiative: number;
  defeated: boolean;
  readiness?: "normal" | "ready" | "delayed";
  conditions?: string[];
  deathSaveSuccesses?: number;
  deathSaveFailures?: number;
  deathSaveOutcome?: "stable" | "dead";
  resourceKey?: string;
  resourceLabel?: string;
  resourceUsed?: boolean;
  resourceSpent?: boolean;
}

/** The defender and GM see this choice on a pending strike. Spending is
 * staged until the GM confirms the exact revised action. */
export type StrikeDefenseChoice = "pass" | "shield" | "dodge" | "deflect";
export interface StrikeDefense {
  actorId: ID;
  actorName: string;
  shieldSlots: AreaSpellSlot[];
  uncannyDodge: boolean;
  deflectFormula?: string;
  choice?: StrikeDefenseChoice;
  slot?: AreaSpellSlot;
  reduction?: number;
  summary?: string;
}
export interface StrikeDefenseInput {
  expectedUpdatedAt: string;
  expectedUserId: ID;
  choice: StrikeDefenseChoice;
  slot?: AreaSpellSlot;
}

export interface CombatAction extends Timestamps {
  defense?: StrikeDefense;
  id: ID;
  campaignId: ID;
  combatId: ID;
  actorId: ID;
  actorName: string;
  requestedByUserId: ID;
  status: "pending_gm" | "confirmed" | "rejected" | "failed";
  rollId: string;
  actionLabel: string;
  targetActorIds: ID[];
  applyEffect: boolean;
  consumeResources: boolean;
  /** Prepared preview that authored this consequential action. */
  preparedPreviewKey?: string;
  /** Exact same-turn predecessor ticket selected for a guarded follow-up. */
  continuationId?: ID;
  /** Server-authored critical evidence inherited from the predecessor attack. */
  criticalOutcomes?: Dnd5eSrdCriticalOutcome[];
  /** Exact mutable roots required when a GM confirms the pending action. */
  expectedActorUpdatedAt?: Record<ID, string>;
  expectedItemUpdatedAt?: Record<ID, string>;
  expectedCombatUpdatedAt?: string;
  resolution?: unknown;
  rolls: CombatActionRoll[];
  actorUpdates: CombatActionActorUpdate[];
  itemUpdates?: CombatActionItemUpdate[];
  effects?: CombatActionEffect[];
  resultSummary?: string;
  confirmedByUserId?: ID;
  confirmedAt?: string;
  rejectedByUserId?: ID;
  rejectedAt?: string;
  rejectionReason?: string;
  failureReason?: string;
}

export type Dnd5eSrdAttackOutcome = "miss" | "hit" | "critical-hit" | "unresolved";

/** Inspectable, server-authored evidence that binds an attack to later damage. */
export interface Dnd5eSrdCriticalOutcome {
  targetActorId: ID;
  naturalD20?: number;
  criticalMinimum: number;
  outcome: Dnd5eSrdAttackOutcome;
  criticalNegated: boolean;
  finalCritical: boolean;
}

export interface CombatActionRoll {
  label: string;
  formula: string;
  terms: DiceRollTerm[];
  total: number;
  /** Present for newly prepared server-authoritative rolls; absent on legacy pending actions. */
  fairness?: DiceRollFairness;
  targetActorId?: ID;
  visibility: "public" | "gm_only" | "whisper";
}

export interface CombatActionActorUpdate {
  actorId: ID;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface CombatActionItemUpdate {
  itemId: ID;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

export interface CombatActionEffect {
  type: string;
  targetActorId: ID;
  amount?: number;
}

export type CompendiumSourceKind = "srd" | "bundled" | "user";

/** Portable content identity kept beside every compendium entry and imported actor item. */
export interface CompendiumProvenance {
  sourceKind: CompendiumSourceKind;
  sourceName: string;
  sourceVersion: string;
  contentVersion: string;
  systemId: ID;
  systemVersion: string;
  rulesVersion: string;
  license: ContentImportLicense;
}

export interface CompendiumCatalogEntry {
  id: ID;
  type: string;
  name: string;
  summary: string;
  data: Record<string, unknown>;
  provenance: CompendiumProvenance;
}

export interface CompendiumProvenanceSummary {
  totalEntries: number;
  filteredEntries: number;
  types: Record<string, number>;
  sources: Array<{
    sourceKind: CompendiumSourceKind;
    sourceName: string;
    sourceVersion: string;
    contentVersion: string;
    license: ContentImportLicense;
    entryCount: number;
  }>;
}

export type CompendiumConflictKind = "exact_duplicate" | "version_conflict";
export type CompendiumConflictChoice = "keep_existing" | "replace_existing" | "merge_existing";

export interface CompendiumConflict {
  kind: CompendiumConflictKind;
  entryId: ID;
  requestedVersion: string;
  existingVersion?: string;
  existingItemId?: ID;
  choices: CompendiumConflictChoice[];
}

export type CalculationSourceKind = "actor" | "system" | "class" | "feature" | "item" | "condition" | "override" | "manual";

export interface CalculationSource {
  kind: CalculationSourceKind;
  id: ID;
  name: string;
  version?: string;
  url?: string;
}

export interface CalculationTerm {
  label: string;
  /** Numeric contribution. Negative values are penalties. */
  signedValue?: number;
  /** Dice, multiplication, cap, or other non-additive contribution. */
  formula?: string;
  source: CalculationSource;
}

export interface CalculationFlags {
  manual: boolean;
  override: boolean;
  unsupported: boolean;
  ambiguous: boolean;
  reasons: string[];
}

export interface CalculationFieldExplanation {
  id: ID;
  group: "abilities" | "defenses" | "vitality" | "checks" | "skills" | "magic" | "actions";
  label: string;
  result: number | string;
  unit?: string;
  /** Terms are intentionally ordered in evaluation/display order. */
  terms: CalculationTerm[];
  flags: CalculationFlags;
}

export interface ActorCalculationExplanation {
  actorId: ID;
  systemId: ID;
  systemVersion: string;
  rulesVersion: string;
  source: {
    name: string;
    version: string;
    license: ContentImportLicense;
  };
  fields: CalculationFieldExplanation[];
}

export type CalculationOverrideSource = "gm_manual" | "house_rule" | "migration" | "plugin";

/** Durable, reasoned per-field override ledger entry. Cleared rows remain as history. */
export interface CalculationOverride extends Timestamps {
  id: ID;
  campaignId: ID;
  actorId: ID;
  /** Explicit compatibility scope. Legacy rows without this scope are historical annotations only. */
  systemId?: ID;
  rulesVersion?: string;
  fieldId: ID;
  source: CalculationOverrideSource;
  baseValue: number | string;
  effectiveValue: number | string;
  reason: string;
  createdByUserId: ID;
  clearedAt?: string;
  clearedByUserId?: ID;
  clearReason?: string;
}

export type CampaignCompatibilityStatus = "compatible" | "warning" | "blocking";
export type CampaignCompatibilityIssueSeverity = Exclude<CampaignCompatibilityStatus, "compatible">;
export type CampaignCompatibilityIssueGroup = "core" | "archive" | "system" | "reference" | "validation" | "compendium" | "manual";

export interface CampaignCompatibilityIssue {
  id: ID;
  group: CampaignCompatibilityIssueGroup;
  severity: CampaignCompatibilityIssueSeverity;
  code: string;
  title: string;
  detail: string;
  action: string;
  entityType?: "campaign" | "system" | "actor" | "item" | "condition";
  entityId?: ID;
}

export interface CampaignSystemCoverage {
  systemId: ID;
  name?: string;
  installedVersion?: string;
  compatibleCore?: string;
  coreCompatible: boolean;
  bundled: boolean;
  default: boolean;
  actorCount: number;
  itemCount: number;
  actorRulesVersions: Record<string, number>;
  itemContentVersions: Record<string, number>;
}

export interface CampaignCompatibilityRepairCandidate {
  id: ID;
  entityKind: "actor" | "item";
  entityId: ID;
  path: string;
  operation: "add" | "remove" | "replace";
  before?: unknown;
  after: unknown;
  issue: {
    severity: "error" | "warning";
    code: string;
    message: string;
  };
  rationale: string;
  inverse: {
    operation: "add" | "remove" | "replace";
    path: string;
    before?: unknown;
    after?: unknown;
  };
}

export interface CampaignCompatibilityReport {
  campaignId: ID;
  readOnly: true;
  status: CampaignCompatibilityStatus;
  summary: {
    compatible: number;
    warning: number;
    blocking: number;
    totalIssues: number;
  };
  platform: {
    coreVersion: string;
    currentArchiveVersion: CampaignArchiveVersion;
    supportedArchiveVersions: CampaignArchiveVersion[];
    dndRulesVersion: string;
    dndActorSchemaVersion: string;
    dndItemSchemaVersion: string;
  };
  systems: CampaignSystemCoverage[];
  validation: {
    actorReports: number;
    itemReports: number;
    errors: number;
    warnings: number;
    repairPreview: {
      /** Deterministic candidates only; the read-only report never applies them. */
      automaticChanges: number;
      manualIssues: number;
      note: string;
      candidates: CampaignCompatibilityRepairCandidate[];
    };
  };
  compendium: {
    trackedEntries: number;
    currentEntries: number;
    driftedEntries: number;
    missingProvenance: number;
    unknownEntries: number;
  };
  calculationFlags: {
    manualFields: number;
    overrideFields: number;
    unsupportedFields: number;
    ambiguousFields: number;
  };
  issues: CampaignCompatibilityIssue[];
}

export interface CompendiumPack extends Timestamps {
  id: ID;
  systemId: ID;
  name: string;
  entries: CompendiumEntry[];
}

export interface CompendiumEntry {
  id: ID;
  type: "actor" | "item" | "journal" | "scene";
  name: string;
  data: unknown;
  provenance?: CompendiumProvenance;
}

export interface Proposal extends Timestamps {
  id: ID;
  campaignId: ID;
  createdByUserId?: ID;
  createdByType: "user" | "ai" | "plugin";
  sourceId?: ID;
  title: string;
  summary: string;
  status: ProposalStatus;
  changesJson: ProposalChange[];
  diffJson: Record<string, unknown>;
  approvalRequired: boolean;
  approvedByUserId?: ID;
  appliedByUserId?: ID;
  appliedAt?: string;
  revertedByUserId?: ID;
  revertedAt?: string;
  /** Reverse-ordered, domain-aware changes captured at apply time. */
  inverseChangesJson?: Array<ProposalChange & {
    /** Fields absent before the update. JSON cannot represent an undefined value. */
    unsetFields?: string[];
  }>;
  /**
   * Post-apply entity snapshots used to reject a revert after any affected
   * record has changed. A null expected value means the entity must remain
   * absent until the proposal is reverted.
   */
  revertGuardsJson?: ProposalRevertGuard[];
  history?: ProposalHistoryEntry[];
}

export interface ProposalRevertGuard {
  entity: ProposalChange["entity"];
  id: ID;
  expected: Record<string, unknown> | null;
}

export interface ProposalHistoryEntry {
  action: "created" | "approved" | "rejected" | "applied" | "reverted" | "revised";
  status: ProposalStatus;
  previousStatus?: ProposalStatus;
  at: string;
  actorUserId?: ID;
  actorType: "user" | "ai" | "plugin" | "server_admin" | "system";
  auditAction?: string;
  note?: string;
}

export interface ProposalChange {
  entity:
    | "campaign"
    | "world"
    | "scene"
    | "token"
    | "actor"
    | "item"
    | "journal"
    | "handout"
    | "chat"
    | "roll"
    | "diceMacro"
    | "encounter"
    | "combat"
    | "asset"
    | "fogPreset"
    | "pluginStorage"
    /** Internal inverse-change entities used to restore lifecycle associations. */
    | "campaignSession"
    | "aiMemory";
  action: "create" | "update" | "delete";
  id?: ID;
  data: Record<string, unknown>;
}

export interface AiThread extends Timestamps {
  id: ID;
  campaignId: ID;
  userId: ID;
  provider: string;
  title: string;
  prompt?: string;
  /** Effective approval when this turn began. Older threads without a mode require manual review on retry. */
  approvalMode?: "manual" | "auto";
  /** The host applied work during this turn, even if the provider stopped before reporting it. */
  hasAppliedChanges?: boolean;
  status?: "running" | "completed" | "failed" | "cancelled";
  startedAt?: string;
  completedAt?: string;
  failedAt?: string;
  durationMs?: number;
  retryAttempts?: number;
  eventCount?: number;
  toolCallCount?: number;
  advertisedToolNames?: string[];
  advertisedTools?: AiThreadAdvertisedTool[];
  providerError?: string;
  assistantMessage?: string;
  /** Permission-filtered source registry advertised to the provider for this turn. */
  sources?: AiSourceReference[];
  /** Structured claims validated against `sources`; unsupported claims are retained for review, never promoted. */
  citations?: AiCitation[];
  citationWarnings?: AiCitationWarning[];
  contextScopes?: AiContextScope[];
  policyRevision?: number;
  /** Local operational-retention deadline. This does not assert deletion by an upstream provider. */
  retentionExpiresAt?: string;
  usage?: AiUsageMetrics;
}

/** Server-wide diagnostics expose only operational fields from campaign threads. */
export type AdminAiThreadSummary = Pick<AiThread,
  | "id" | "campaignId" | "provider" | "status" | "startedAt" | "completedAt" | "failedAt"
  | "durationMs" | "retryAttempts" | "eventCount" | "toolCallCount" | "usage" | "createdAt" | "updatedAt"
> & { campaignName?: string };

export type AdminAiToolCallSummary = Pick<AiToolCall,
  "id" | "threadId" | "toolName" | "status" | "durationMs" | "retry" | "createdAt" | "updatedAt"
> & {
  campaignId?: ID;
  campaignName?: string;
  provider?: string;
  threadStatus?: AiThread["status"];
  error?: string;
};

export type AiSourceKind =
  | "official_open_rules"
  | "campaign_canon"
  | "campaign_note"
  | "chat"
  | "roll"
  | "scene"
  | "actor"
  | "item"
  | "generated_model";

export type AiSourceTrust =
  | "authoritative_open_rules"
  | "reviewed_canon"
  | "untrusted_campaign_content"
  | "model_generated";

export type AiContextScope = "public" | "gm_private";

export interface AiSourceProvenance {
  sourceName: string;
  sourceVersion?: string;
  contentVersion?: string;
  license?: string;
}

export interface AiSourceReference {
  id: ID;
  kind: AiSourceKind;
  title: string;
  locator?: string;
  provenance?: AiSourceProvenance;
  visibility: AiContextScope;
  trust: AiSourceTrust;
}

export interface AiCitationClaim {
  sourceId: ID;
  locator?: string;
}

export interface AiCitation extends AiCitationClaim {
  status: "verified" | "unsupported";
  reason?: "unknown_source" | "locator_mismatch";
  source?: AiSourceReference;
}

export interface AiCitationWarning {
  code: "rules_answer_without_verified_open_rules_citation" | "unsupported_citation";
  message: string;
}

export interface AiCampaignPolicy {
  enabled: boolean;
  status: "enabled" | "disabled";
  contextScopes: AiContextScope[];
  providerTransmissionDisclosure: string;
  retentionDays: number;
  revision: number;
  updatedByUserId?: ID;
  updatedAt?: string;
}

/** The AI choices a server admin has made for the whole installation. Never travels in an archive. */
export interface StoredAiInstallationPolicy extends Timestamps, AiCampaignPolicy {
  id: ID;
  updatedAt: string;
}

export interface AiThreadAdvertisedTool {
  name: string;
  requiredPermissions: string[];
  permissionSafe?: boolean;
}

export interface EncounterPlanThreat {
  id: string;
  name: string;
  role: string;
  count: number;
  budgetEach: number;
  budgetTotal: number;
  challengeRating?: string;
  data?: Record<string, unknown>;
}

export interface EncounterPlan {
  systemId: string;
  partyRating: number;
  threatBudget: number;
  difficulty: "trivial" | "easy" | "standard" | "hard" | "deadly";
  difficultyBudgets?: {
    easy: number;
    standard: number;
    hard: number;
  };
  summary: string;
  threats: EncounterPlanThreat[];
}

export interface AiEncounterDesignResponse {
  proposal: Proposal;
  encounter: Encounter;
  scene: Scene;
  memory: AiMemoryFact;
  thread: AiThread;
  design: {
    name: string;
    summary: string;
    difficulty: string;
    sceneName: string;
    objectives: string[];
    complications: string[];
    monsters: { id: string; count: number }[];
    mapPrompt: string;
    mapSize: "standard" | "large";
    rehearsal?: { simulation: unknown; verdict: "fair" | "too_hard" | "too_easy" };
    monstersBefore?: { id: string; count: number }[];
  };
  plan?: EncounterPlan;
  providerOutput: string;
  events: { type: string; [key: string]: unknown }[];
  fallbackUsed: boolean;
}

export interface AiEvaluationSnapshot {
  campaignId: ID;
  evaluationCount: number;
  passedEvaluationCount: number;
  failedEvaluationCount: number;
  averageScore: number;
  failedChecks: { name: string; count: number }[];
  evaluations: AiEvaluationRun[];
}

export interface AiPrivacySelection {
  mode?: "expired" | "all";
  before?: string;
  limit?: number;
}

export type AiPrivacyRequest = AiPrivacySelection & (
  | { dryRun?: true; expectedTargetSetHash?: string }
  | { dryRun: false; confirmation: "CLEAR_AI_OPERATIONAL_HISTORY"; expectedTargetSetHash: string }
);

export interface AiPrivacyResult {
  targetSetHash: string;
  localOperationalHistoryOnly: true;
  providerDeletion: "not_requested_or_verified";
  mode: "expired" | "all";
  before: string;
  limit: number;
  dryRun: boolean;
  categories: { aiThreads: number; aiToolCalls: number; aiEvaluations: number };
  preserved: {
    approvedCanonMemory: number;
    candidateMemory: number;
    proposals: number;
    auditLogs: number;
  };
}

export interface AiEvaluationRun extends Timestamps {
  id: ID;
  campaignId: ID;
  userId: ID;
  threadId: ID;
  provider: string;
  name: string;
  status: "passed" | "failed";
  score: number;
  summary: string;
  checks: AiEvaluationCheck[];
}

export interface AiEvaluationCheck {
  name: string;
  status: "passed" | "failed";
  expected: unknown;
  actual: unknown;
}

export interface AiUsageMetrics {
  promptCharacters?: number;
  contextCharacters?: number;
  responseCharacters?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
}

export type AiMemoryFactType =
  | "canon_fact"
  | "rumor"
  | "secret"
  | "npc_profile"
  | "location_profile"
  | "faction_profile"
  | "quest_hook"
  | "unresolved_thread"
  | "character_goal"
  | "session_summary"
  | "timeline_event"
  | "retconned_fact"
  | "ai_suggestion";

export type AiMemoryFactStatus = "candidate" | "approved" | "rejected" | "retconned";

export interface AiMemoryFactSource {
  type: string;
  id?: ID;
  label?: string;
}

export interface AiMemoryFact extends Timestamps {
  id: ID;
  campaignId: ID;
  worldId?: ID;
  text: string;
  visibility: Visibility;
  sourceIds: ID[];
  /** Optional on legacy rows; API and persistence normalization infer a value. */
  type?: AiMemoryFactType;
  subject?: string;
  status?: AiMemoryFactStatus;
  confidence?: number;
  source?: AiMemoryFactSource;
  createdBy?: "user" | "ai" | "plugin" | "system";
  approvedByUserId?: ID;
  approvedAt?: string;
  rejectedByUserId?: ID;
  rejectedAt?: string;
  retconnedByUserId?: ID;
  retconnedAt?: string;
}

export interface AiToolCall extends Timestamps {
  id: ID;
  threadId: ID;
  toolName: string;
  input: unknown;
  output: unknown;
  status: "started" | "completed" | "failed";
  durationMs?: number;
  retry?: {
    retriedAt: string;
    startedCallId: ID;
    resultCallId: ID;
    resultStatus: "completed" | "failed";
  };
}

export interface AuditLog extends Timestamps {
  id: ID;
  campaignId?: ID;
  actorUserId?: ID;
  actorType: "user" | "ai" | "plugin" | "system";
  action: string;
  targetType: string;
  targetId?: ID;
  before?: unknown;
  after?: unknown;
}

export type PermissionName =
  | "campaign.read"
  | "campaign.update"
  | "campaign.delete"
  | "world.read"
  | "world.create"
  | "world.update"
  | "world.delete"
  | "scene.read"
  | "scene.create"
  | "scene.update"
  | "scene.delete"
  | "scene.activate"
  | "token.read"
  | "token.create"
  | "token.update"
  | "token.move"
  | "token.delete"
  | "token.reveal"
  | "actor.read"
  | "actor.create"
  | "actor.update"
  | "actor.delete"
  | "actor.readPrivate"
  | "actor.updateOwned"
  | "journal.read"
  | "journal.readSecret"
  | "journal.create"
  | "journal.update"
  | "journal.delete"
  | "handout.read"
  | "handout.readSecret"
  | "handout.create"
  | "handout.update"
  | "handout.delete"
  | "chat.read"
  | "chat.write"
  | "chat.moderate"
  | "combat.manage"
  | "plugin.install"
  | "plugin.configure"
  | "dice.roll"
  | "ai.use"
  | "ai.readPublicMemory"
  | "ai.readGmMemory"
  | "ai.proposeChanges"
  | "ai.applyChanges";

export type SystemCapability =
  | "data-model"
  | "actor-sheet"
  | "quick-rolls"
  | "actions"
  | "conditions"
  | "advancement"
  | "rest"
  | "compendium"
  | "character-templates"
  | "character-import"
  | "character-origins"
  | "encounter-builder"
  | "monster-builder";

/** Exact immutable identity of a registered declarative rules package. */
export interface SystemManifestIdentity {
  systemId: ID;
  version: string;
  /** Lowercase SHA-256 of recursively key-sorted complete manifest JSON. */
  checksum: string;
}

/** The deliberately small, inline JSON schema subset supported by declarative-v1. */
export type DeclarativeSystemSchema =
  | DeclarativeSystemObjectSchema
  | { type: "integer" | "number"; minimum: number; maximum: number; enum?: number[] }
  | { type: "string"; maxLength: number; enum?: string[] }
  | { type: "boolean"; enum?: boolean[] };

export interface DeclarativeSystemObjectSchema {
  type: "object";
  properties: Record<string, DeclarativeSystemSchema>;
  required: string[];
  additionalProperties: false;
}

/** Paths always address own properties beneath actor.data, never actor metadata. */
export type DeclarativeSystemPath = string[];

export interface DeclarativeSystemField {
  path: DeclarativeSystemPath;
  label: string;
  editable: boolean;
}

export interface DeclarativeSystemRoll {
  id: string;
  label: string;
  dice: {
    count: number;
    sides: 4 | 6 | 8 | 10 | 12 | 20 | 100;
    bonus: number;
    addFields: DeclarativeSystemPath[];
  };
  cost?: { path: DeclarativeSystemPath; amount: number };
}

export interface DeclarativeSystemDefinition {
  kind: "declarative-v1";
  actorTypes: string[];
  itemTypes: string[];
  actorDefaults: Record<string, unknown>;
  itemDefaults: Record<string, unknown>;
  sheet: { fields: DeclarativeSystemField[] };
  quickRolls: DeclarativeSystemRoll[];
}

export type SystemManifestSchemas =
  | { actor: string; item: string }
  | { actor: DeclarativeSystemObjectSchema; item: DeclarativeSystemObjectSchema };

/** Executable data interpreted by the trusted host; it contains no package code. */
export interface DeclarativeSystemManifest extends SystemManifestData {
  entrypoints: { client?: never; server?: never };
  schemas: { actor: DeclarativeSystemObjectSchema; item: DeclarativeSystemObjectSchema };
  definition: DeclarativeSystemDefinition;
}

export type CampaignArchiveSystemRequirement = Pick<SystemManifestData, "id" | "name" | "version" | "compatibleCore" | "capabilities"> & {
  identity?: SystemManifestIdentity;
  manifest?: DeclarativeSystemManifest;
};

export interface DeclarativeValidationIssue {
  path: string[];
  code: string;
  message: string;
}

export type DeclarativeScalarSchema = Exclude<DeclarativeSystemSchema, { type: "object" }>;

export interface DeclarativeSheetField {
  path: string[];
  label: string;
  /** Author's UI hint only; the host separately enforces actor permissions. */
  editable: boolean;
  /** True only when every segment of the path is required. */
  required: boolean;
  present: boolean;
  value?: string | number | boolean;
  schema: DeclarativeScalarSchema;
}

export interface DeclarativeResourceCost {
  path: string[];
  amount: number;
  before: number;
  after: number;
}

export interface DeclarativeQuickRoll {
  id: string;
  label: string;
  formula?: string;
  /** Rules/data availability only; never an authorization assertion. */
  available: boolean;
  cost?: DeclarativeResourceCost;
  issues: DeclarativeValidationIssue[];
}

export interface DeclarativeActorSheet {
  kind: "declarative-v1";
  actorId: string;
  actorUpdatedAt: string;
  system: SystemManifestIdentity;
  fields: DeclarativeSheetField[];
  quickRolls: DeclarativeQuickRoll[];
}

/** Idempotency is supplied through the existing command header. */
export interface DeclarativeActionRequest {
  rollId: string;
  expectedActorUpdatedAt: string;
  expectedSystem: SystemManifestIdentity;
}

/** Serializable system package metadata. Runtime code remains server-controlled. */
export interface SystemManifestData {
  id: string;
  name: string;
  version: string;
  compatibleCore: string;
  entrypoints: {
    client?: string;
    server?: string;
  };
  schemas: SystemManifestSchemas;
  definition?: DeclarativeSystemDefinition;
  permissions: PermissionName[];
  capabilities: SystemCapability[];
}

/** Durable record of an administrator-approved system registration. */
export interface SystemInstallation extends Timestamps {
  id: ID;
  manifest: SystemManifestData;
  /** Required for executable registrations; legacy metadata records omit it. */
  checksum?: string;
  installedByUserId: ID;
  authorizedByCampaignId: ID;
  source: "api";
}

export interface PermissionGrant extends Timestamps {
  id: ID;
  subjectType: "user" | "role" | "plugin" | "ai_assistant";
  subjectId: ID;
  campaignId: ID;
  permissions: PermissionName[];
  expiresAt?: string;
  metadata?: Record<string, unknown>;
}

export interface PluginStorageEntry extends Timestamps {
  id: ID;
  campaignId: ID;
  pluginId: ID;
  key: string;
  value: unknown;
  updatedByType: "user" | "plugin";
  updatedById: ID;
}

/** Server-local, campaign-scoped undo data. Excluded from campaign archives and snapshots. */
export interface StoredPluginRecovery extends Timestamps {
  id: ID;
  campaignId: ID;
  organizationId?: ID;
  campaignCreatedAt: string;
  pluginId: ID;
  expiresAt: string;
  grant: PermissionGrant;
  storage: PluginStorageEntry[];
  closedProposals: number;
}

export type PluginReviewStatus = "pending" | "approved" | "rejected";

export interface PluginReview extends Timestamps {
  id: ID;
  reviewKey: string;
  pluginId: ID;
  packageId: ID;
  version: string;
  checksum: string;
  sourceType: "local" | "registry";
  registryUrl?: string;
  packageUrl?: string;
  status: PluginReviewStatus;
  notes?: string;
  reviewedByUserId?: ID;
  reviewedAt?: string;
}

export type ContentImportStatus = "previewed" | "applied" | "rolled_back" | "deleted";

export type ContentImportEntityKind = "actor" | "item" | "journal" | "handout" | "encounter" | "scene" | "rollable_table";

export interface ContentImportSource {
  sourceType: "user_upload" | "adapter" | "manual";
  adapterId?: ID;
  sourceName: string;
  sourceUrl?: string;
  submittedByUserId: ID;
  submittedAt: string;
  license: ContentImportLicense;
  notes?: string;
}

export interface ContentImportLicense {
  name: string;
  url?: string;
  usage: "srd" | "open" | "user_provided" | "private_home_game";
  attribution?: string;
}

export interface ContentImportEntity {
  id: ID;
  kind: ContentImportEntityKind;
  name: string;
  selectedByDefault: boolean;
  provenance: ContentImportSource;
  data: Record<string, unknown>;
  warnings: string[];
}

export interface ContentImportAppliedRecord {
  collection: "actors" | "items" | "journals" | "handouts" | "encounters" | "scenes" | "tokens" | "rollableTables";
  id: ID;
  entityId: ID;
  /**
   * Fingerprint of the exact record created by the import. Legacy applied
   * records omit this value and cannot be rolled back automatically because
   * the engine cannot prove that the current content is still import-owned.
   */
  fingerprint?: string;
}

export interface ContentImportBatch extends Timestamps {
  id: ID;
  campaignId: ID;
  status: ContentImportStatus;
  source: ContentImportSource;
  entities: ContentImportEntity[];
  selectedEntityIds: ID[];
  appliedRecords: ContentImportAppliedRecord[];
  appliedAt?: string;
  appliedByUserId?: ID;
  rolledBackAt?: string;
  rolledBackByUserId?: ID;
  deletedAt?: string;
  deletedByUserId?: ID;
}

export type CampaignArchiveVersion = "0.1.0" | "0.2.0";

export type CampaignArchiveApplyMode = "upsert" | "reject_conflicts" | "skip_conflicts";

export interface CampaignArchiveReviewOptions {
  /** Rename a single complete campaign while regenerating IDs. */
  copyName?: string;
  /** Request an action-specific fingerprint with a dry run. */
  reviewFor?: CampaignArchiveApplyMode;
  /** Check the reviewed file, scope, caller and destination records before applying. */
  expectedReviewFingerprint?: string;
}

export interface CampaignArchiveReview {
  fingerprint: string;
  mode: CampaignArchiveApplyMode;
  targets: Array<Pick<Campaign, "id" | "name" | "updatedAt">>;
}

export interface CampaignArchive {
  format: "ottx";
  version: CampaignArchiveVersion;
  exportedAt: string;
  manifest: {
    campaignId: ID;
    name: string;
    schemaVersion: string;
    exportScope?: "campaign" | "world" | "selected_collections";
    exportScopeId?: ID;
    exportCollections?: Array<keyof EngineState>;
    dependencyWarnings?: string[];
    redactionMode?: "portable";
    compatibilityNotes?: string[];
    systemRequirements?: CampaignArchiveSystemRequirement[];
    assetCount: number;
    assetFileCount?: number;
  };
  data: EngineState;
  files?: CampaignArchiveFile[];
}

export interface CampaignArchiveFile {
  assetId: ID;
  name: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  encoding: "base64";
  data: string;
}

export type CampaignArchiveImportOperationStatus = "applied" | "partially_rolled_back" | "rolled_back";

export type CampaignArchiveImportRollbackConflictReason = "record_changed" | "asset_bytes_changed" | "reference_conflict";

export interface CampaignArchiveImportRollbackConflict {
  collection: string;
  id: ID;
  reason: CampaignArchiveImportRollbackConflictReason;
}

/**
 * Installation-local inverse for exactly one row changed by a campaign
 * archive import. Portable archives deliberately exclude this recovery data.
 */
export interface CampaignArchiveImportRecordInverseStep {
  collection: Exclude<keyof EngineState, "campaignArchiveImportOperations">;
  id: ID;
  action: "restore" | "delete";
  before?: unknown;
  after: unknown;
  rolledBackAt?: string;
}

/** Durable object reference used to restore the exact pre-import asset bytes. */
export interface CampaignArchiveImportAssetInverseStep {
  assetId: ID;
  action: "restore" | "delete";
  targetAsset: MapAsset;
  expectedChecksum?: string;
  inverseAsset?: MapAsset;
  rolledBackAt?: string;
}

/** Operational recovery ledger entry for one successful archive import. */
export interface CampaignArchiveImportOperation extends Timestamps {
  id: ID;
  campaignIds: ID[];
  createdByUserId: ID;
  status: CampaignArchiveImportOperationStatus;
  mode: "upsert" | "reject_conflicts" | "skip_conflicts";
  scope: "all" | "assets_only" | "selected_collections";
  collections: string[];
  campaignRevisions: Record<ID, string>;
  recordSteps: CampaignArchiveImportRecordInverseStep[];
  assetSteps: CampaignArchiveImportAssetInverseStep[];
  lastRollbackAt?: string;
  lastRollbackByUserId?: ID;
  lastRollbackConflicts?: CampaignArchiveImportRollbackConflict[];
  rolledBackAt?: string;
}

/**
 * Explicitly supported outbound campaign webhook events. Chat, dice, member,
 * content-import, AI, and agent events are intentionally absent because their
 * payloads may contain private or unbounded user-authored content.
 */
export type CampaignWebhookEventType =
  | "campaign.updated"
  | "campaign.session.created"
  | "campaign.session.updated"
  | "campaign.session.started"
  | "campaign.session.completed"
  | "campaign.session.deleted"
  | "world.created"
  | "world.updated"
  | "world.deleted"
  | "scene.created"
  | "scene.updated"
  | "scene.deleted"
  | "scene.activated"
  | "scene.levels.changed"
  | "token.created"
  | "token.updated"
  | "token.moved"
  | "token.deleted"
  | "actor.created"
  | "actor.updated"
  | "actor.deleted"
  | "item.created"
  | "item.updated"
  | "item.deleted"
  | "journal.created"
  | "journal.updated"
  | "journal.deleted"
  | "handout.created"
  | "handout.updated"
  | "handout.deleted"
  | "asset.created"
  | "asset.updated"
  | "asset.deleted"
  | "audio.updated"
  | "audio.deleted"
  | "combat.started"
  | "combat.roundAdvanced"
  | "combat.turnChanged"
  | "combat.ended"
  | "encounter.created"
  | "encounter.updated"
  | "encounter.deleted"
  | "proposal.created"
  | "proposal.updated"
  | "proposal.approved"
  | "proposal.rejected"
  | "proposal.applied"
  | "proposal.reverted";

export type CampaignWebhookEnvelopeEventType = CampaignWebhookEventType | "webhook.test";

/** Internal replay metadata. Raw idempotency keys and signing secrets are never stored here. */
export interface CampaignWebhookRotationIdempotencyRecord {
  keyHash: string;
  requestHash: string;
  userId: ID;
  createdAt: string;
}

/** Stored server-side. `signingSecret` must be removed from every public DTO. */
export interface CampaignWebhookSubscription extends Timestamps {
  id: ID;
  campaignId: ID;
  name: string;
  url: string;
  eventTypes: CampaignWebhookEventType[];
  enabled: boolean;
  signingSecret: string;
  secretHint: string;
  createdByUserId: ID;
  updatedByUserId: ID;
  creationIdempotencyKeyHash?: string;
  creationRequestHash?: string;
  rotationIdempotencyRecords?: CampaignWebhookRotationIdempotencyRecord[];
  /** @deprecated Retained only to recognize replay metadata written by early builds. */
  lastRotationIdempotencyKeyHash?: string;
}

export type CampaignWebhookDeliveryStatus = "queued" | "delivered" | "failed";

/**
 * A metadata-only delivery ledger. Request/response bodies and signing headers
 * are deliberately not persisted.
 */
export interface CampaignWebhookDelivery extends Timestamps {
  id: ID;
  campaignId: ID;
  webhookId: ID;
  eventId: ID;
  eventType: CampaignWebhookEnvelopeEventType;
  occurredAt: string;
  resourceType?: string;
  resourceId?: ID;
  attempt: number;
  status: CampaignWebhookDeliveryStatus;
  responseStatus?: number;
  responseBytes?: number;
  durationMs?: number;
  deliveredAt?: string;
  failedAt?: string;
  errorCode?: string;
  retryOfDeliveryId?: ID;
  initiatedByUserId?: ID;
}

export type DiceReviewPurpose = "action" | "damage" | "rest" | "advancement" | "area-spell" | "opportunity";

/** Dice already shown in a review. They stay with the character until an action uses them. */
export interface DiceReview extends Timestamps {
  id: ID;
  campaignId: ID;
  actorId: ID;
  actorName: string;
  purpose: DiceReviewPurpose;
  status: "held" | "used" | "released";
  reviewCount: number;
  /** How often an undo returned the dice to the character. */
  returned?: number;
  closedByUserId?: ID;
  reviews: Array<{ at: string; userId: ID; label: string; rolls: Array<{ formula: string; total: number }> }>;
}

/** Seeds and review keys never leave the server. */
export interface StoredDiceReview extends Omit<DiceReview, "reviews"> {
  seeds: string[];
  usedKey?: string;
  reviews: Array<DiceReview["reviews"][number] & { key: string }>;
  /** Reviews that left the list while they could still be committed. */
  olderReviews?: Array<{ userId: ID; key: string }>;
}

export interface EngineState {
  users: User[];
  sessions: UserSession[];
  identities: AuthIdentity[];
  oauthStates: OAuthLoginState[];
  passwordResetTokens: PasswordResetToken[];
  emailOutbox: EmailOutboxMessage[];
  scimGroups: ScimGroup[];
  scimGroupRoleMappings: ScimGroupRoleMapping[];
  organizations: OrganizationWorkspace[];
  organizationMembers: OrganizationMember[];
  invites: CampaignInvite[];
  campaigns: Campaign[];
  members: CampaignMember[];
  worlds: World[];
  worldRecords: WorldRecord[];
  worldRelations: WorldRelation[];
  scenes: Scene[];
  assets: MapAsset[];
  tokens: Token[];
  tokenFaceSets: TokenFaceSet[];
  actors: Actor[];
  calculationOverrides: CalculationOverride[];
  characterPlans: StoredCharacterPlan[];
  rulebooks: import("./rulebooks.js").StoredRulebook[];
  rulebookEntries: import("./rulebooks.js").StoredRulebookEntry[];
  /** Books that the AI is turning into entries. Gone once the GM saves or drops them. */
  bookReadings: import("./book-readings.js").StoredBookReading[];
  bookReadingPages: import("./book-readings.js").StoredBookPage[];
  bookReadingEntries: import("./book-readings.js").StoredBookEntry[];
  /** What a GM copied from their D&D Beyond account. One row per book. */
  beyondCopies: import("./beyond-copy.js").StoredBeyondCopy[];
  beyondBooks: import("./beyond-copy.js").StoredBeyondBook[];
  characterTransfers: CharacterTransfer[];
  items: Item[];
  dndRulesMutations: DndRulesMutation[];
  pendingAdvancements: Dnd5eSrdPendingAdvancement[];
  characterHistories: StoredCharacterHistory[];
  partyRests: StoredPartyRest[];
  detectionChecks: StoredDetection[];
  diceReviews: StoredDiceReview[];
  pushSubscriptions: StoredPushSubscription[];
  pushKeys: StoredPushKey[];
  aiInstallationPolicies: StoredAiInstallationPolicy[];
  journals: JournalEntry[];
  handouts: Handout[];
  chat: ChatMessage[];
  rolls: DiceRoll[];
  partyRollRequests: StoredPartyRollRequest[];
  areaSpells: StoredAreaSpell[];
  combatZones: StoredCombatZone[];
  opportunityAttacks: StoredOpportunityAttack[];
  tableRules: StoredTableRules[];
  tableTools: StoredTableTools[];
  sceneMemories: StoredSceneMemory[];
  doorRequests: StoredDoorRequest[];
  tableClocks: TableClock[];
  diceMacros: DiceMacro[];
  rollableTables: RollableTable[];
  cardDecks: StoredCardDeck[];
  audioTracks: AudioTrack[];
  encounters: Encounter[];
  campaignSessions: CampaignSession[];
  combats: Combat[];
  compendia: CompendiumPack[];
  proposals: Proposal[];
  aiThreads: AiThread[];
  aiEvaluations: AiEvaluationRun[];
  aiMemory: AiMemoryFact[];
  aiToolCalls: AiToolCall[];
  auditLogs: AuditLog[];
  permissionGrants: PermissionGrant[];
  systemInstallations: SystemInstallation[];
  pluginStorage: PluginStorageEntry[];
  pluginRecoveries: StoredPluginRecovery[];
  pluginReviews: PluginReview[];
  contentImports: ContentImportBatch[];
  /** Installation-local recovery data; never included in OTTX archives. */
  campaignArchiveImportOperations: CampaignArchiveImportOperation[];
  fogPresets: FogPreset[];
  campaignWebhooks: CampaignWebhookSubscription[];
  campaignWebhookDeliveries: CampaignWebhookDelivery[];
  idempotencyRecords: IdempotencyRecord[];
  jobs: WorkerJobRecord[];
}

/** What a device wants to hear about while its player is away. */
export interface PushTopics {
  turns: boolean;
  rolls: boolean;
  sessions: boolean;
}

/** One browser on one account. The address and keys never leave the server again. */
export interface StoredPushSubscription extends Timestamps {
  id: ID;
  userId: ID;
  /** Notifications stop when this sign-in ends. */
  sessionId?: ID;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  topics: PushTopics;
  senderKey: string;
  origin: string;
  reminded?: string[];
}

export interface StoredPushKey extends Timestamps {
  id: ID;
  publicKey: string;
  privateKey: string;
}

export interface IdempotencyRecord extends Timestamps {
  key: string;
  method: string;
  path: string;
  userId?: ID;
  requestHash: string;
  authorizationHash: string;
  /** A command or storage receipt is only valid for its original campaign grant. */
  pluginInstallationRevision?: string;
  /** Server-only reviewed action. Never part of a public response or replay. */
  actorReview?: string;
  statusCode: number;
  contentType?: string;
  responseBody: string;
  /** Large responses are stored as base64 deflate. */
  responseEncoding?: "deflate";
}

export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export type JobType =
  | "campaign.export"
  | "campaign.import"
  | "asset.storage.migrate"
  | "asset.storage.cleanup"
  | "storage.backup"
  | "storage.restoreDrill"
  | "ai.memory.extract"
  | "ai.session.recap"
  | "report.bundle";

export interface JobProgress {
  current?: number;
  total?: number;
  percent?: number;
  message?: string;
}

export interface JobLogEntry {
  at: string;
  level: "info" | "warning" | "error";
  message: string;
  details?: Record<string, unknown>;
}

export interface WorkerJobRecord extends Timestamps {
  id: ID;
  type: JobType;
  status: JobStatus;
  payload: unknown;
  output?: unknown;
  error?: string;
  progress?: JobProgress;
  attempts: number;
  maxAttempts: number;
  queuedAt: string;
  startedAt?: string;
  completedAt?: string;
  cancelledAt?: string;
  cancelledByUserId?: ID;
  leasedBy?: string;
  /** Caller-supplied durable identity for the state transition that acquired the current/last lease. */
  leaseRequestId?: string;
  /** Stable request fingerprint used to distinguish an exact lease replay from token reuse. */
  leaseRequestHash?: string;
  /** Monotonic lease epoch. Every fresh or reclaimed lease increments this value. */
  leaseRevision?: number;
  leaseExpiresAt?: string;
  lastHeartbeatAt?: string;
  dispatchStartedAt?: string;
  /** Private, short-lived worker output. Never serialized into a public job or a lease. */
  exportArtifacts?: { asset: MapAsset; leaseRevision: number; expiresAt: string }[];
  createdByUserId?: ID;
  updatedByUserId?: ID;
  logs: JobLogEntry[];
}

/** Optional adjustments applied identically by the local preview and the server. */
export interface UniversalVttImportOptions {
  rotation?: 0 | 90 | 180 | 270;
  gridSize?: number;
  gridType?: GridType;
  showGrid?: boolean;
  includeWalls?: boolean;
  portals?: "doors" | "open_as_windows" | "omit";
  includeLights?: boolean;
  visibilityMode?: "fog" | "dynamic";
}

/** User-supplied Universal VTT document and the campaign revision authorizing import. */
export interface UniversalVttImportInput {
  name: string;
  sourceFileName: string;
  document: string;
  options?: UniversalVttImportOptions;
  /** Optional private journal and linked GM pins in final scene pixels. */
  gmRoomKey?: {
    introduction: string;
    rooms: Array<VisionPoint & { label: string; note: string }>;
  };
  expectedCampaignUpdatedAt: string;
}

/** Canonical records created by a validated Universal VTT scene import. */
export interface UniversalVttImportResult {
  scene: Scene;
  asset: MapAsset;
  campaignUpdatedAt: string;
  warnings: string[];
  deduplicated: boolean;
}
