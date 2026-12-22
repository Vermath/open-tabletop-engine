/** Result shapes and error helpers shared by the AI tools. */
import type {
  CompendiumProvenance, FogMode, FogShape, MapAsset, PermissionName, SceneAnnotationKind, SceneAnnotationLayer, TokenLayer,
  Visibility, WallKind,
} from "@open-tabletop/core";
import { isRecord } from "./route-input.js";

export function aiToolErrorCode(output: unknown): string | undefined {
  if (!isRecord(output)) return undefined;
  const error = output.error;
  return typeof error === "string" && error.trim() ? error.trim().slice(0, 120) : undefined;
}

export interface ProposalToolOutput {
  proposalId: string;
  title: string;
  changeCount: number;
  [key: string]: unknown;
}

export interface AutoAppliedProposalToolOutput {
  proposalId: string;
  boardStateChanged: boolean;
  proposal?: Record<string, unknown>;
  sceneIds: string[];
  createdSceneIds: string[];
  updatedSceneIds: string[];
  tokenIds: string[];
  createdTokenIds: string[];
  assetIds: string[];
  createdAssetIds: string[];
  actorIds: string[];
  createdActorIds: string[];
}

export interface ToolErrorOutput {
  error: string;
  permission?: PermissionName;
  [key: string]: unknown;
}

interface GeneratedImageAssetToolOutput {
  asset: MapAsset;
  provider: string;
  model?: string;
  revisedPrompt?: string;
  sourcePrompt: string;
}

export interface AiToolExecutionResult {
  output: unknown;
  failed: boolean;
  /** What the tool threw, for the server's own use. */
  cause?: unknown;
}

export interface MemoryToolOutput {
  memoryId: string;
  visibility: Visibility;
}

export interface MemorySearchToolOutput {
  query: string;
  visibility: "public" | "gm_only" | "any";
  count: number;
  memories: Array<{ id: string; text: string; visibility: Visibility; sourceIds: string[]; approvedByUserId?: string; createdAt: string; updatedAt: string }>;
}

export interface ChatReadToolOutput {
  query: string;
  sceneId?: string;
  visibility: "public" | "gm_only" | "whisper" | "any";
  count: number;
  messages: Array<{ id: string; sceneId?: string; userId: string; type: string; body: string; visibility: "public" | "gm_only" | "whisper"; recipientUserIds: string[]; rollId?: string; createdAt: string; updatedAt: string }>;
}

export interface RollReadToolOutput {
  query: string;
  visibility: "public" | "gm_only" | "whisper" | "any";
  count: number;
  rolls: Array<{ id: string; userId: string; formula: string; label?: string; visibility: "public" | "gm_only" | "whisper"; total: number; termCount: number; messageId?: string; messageBody?: string; createdAt: string; updatedAt: string }>;
}

export interface JournalReadToolOutput {
  query: string;
  visibility: "public" | "gm_only" | "any";
  count: number;
  entries: Array<{ id: string; title: string; body: string; visibility: Visibility; tags: string[]; createdAt: string; updatedAt: string }>;
}

export interface SceneReadToolOutput {
  sceneId?: string;
  activeOnly: boolean;
  count: number;
  scenes: Array<{ id: string; name: string; active: boolean; width: number; height: number; gridType: string; gridSize: number; backgroundAssetId?: string; fogRegionCount: number; wallCount: number; terrainWallCount: number; lightCount: number; fogSamples: Array<{ id: string; shape: FogShape; mode: FogMode; hidden: boolean; x: number; y: number; radius: number; pointCount: number }>; wallSamples: Array<{ id: string; kind: WallKind; x1: number; y1: number; x2: number; y2: number; blocksVision: boolean; blocksMovement: boolean }>; lightSamples: Array<{ id: string; x: number; y: number; radius: number; brightRadius?: number; dimRadius?: number; color: string; intensity?: number }>; createdAt: string; updatedAt: string }>;
}

export interface BoardStateToolOutput {
  scene: { id: string; name: string; active: boolean; width: number; height: number; gridType: string; gridSize: number; backgroundAssetId?: string };
  mapAsset?: { id: string; name: string; mimeType: string; sizeBytes: number; width?: number; height?: number; lifecycleStatus: string };
  tokens: Array<{ id: string; name: string; actorId?: string; x: number; y: number; width: number; height: number; layer: TokenLayer; hidden: boolean; disposition: string; imageAssetId?: string }>;
  tokenLayerCounts: Record<TokenLayer, number>;
  selectedTokens: string[];
  fog: { active: boolean; regionCount: number; historyCount: number; sample: Array<{ id: string; mode: FogMode; shape: FogShape; hidden: boolean; x: number; y: number; radius: number; pointCount: number }> };
  walls: { count: number; terrainCount: number; sample: Array<{ id: string; kind: WallKind; x1: number; y1: number; x2: number; y2: number; blocksVision: boolean; blocksMovement: boolean }> };
  lights: { count: number; sample: Array<{ id: string; x: number; y: number; radius: number; brightRadius?: number; dimRadius?: number; color: string; intensity?: number }> };
  annotations: { count: number; layerCounts: Record<SceneAnnotationLayer, number>; sample: Array<{ id: string; kind: SceneAnnotationKind; layer: SceneAnnotationLayer; pointCount: number; color?: string; label?: string }> };
  activeCombat?: { id: string; round: number; turnIndex: number; combatantCount: number; currentCombatantId?: string; combatants: Array<{ id: string; tokenId: string; actorId?: string; name: string; initiative: number; defeated: boolean }> };
}

export interface TokenReadToolOutput {
  tokenId?: string;
  sceneId?: string;
  query: string;
  count: number;
  tokens: Array<{ id: string; sceneId: string; actorId?: string; name: string; x: number; y: number; width: number; height: number; rotation: number; hidden: boolean; locked: boolean; layer: TokenLayer; visionEnabled: boolean; visionRadius: number; brightVisionRadius?: number; dimVisionRadius?: number; disposition: "friendly" | "neutral" | "hostile"; imageAssetId?: string; createdAt: string; updatedAt: string }>;
}

export interface AssetReadToolOutput {
  assetId?: string;
  query: string;
  count: number;
  assets: Array<{ id: string; name: string; mimeType: string; sizeBytes: number; checksum?: string; url: string; storageProvider: string; lifecycleStatus: string; expiresAt?: string; storageDeletedAt?: string; securityStatus: string; securityScanner?: string; securityFindingCount: number; highSecurityFindingCount: number; createdAt: string; updatedAt: string }>;
}

export interface CombatReadToolOutput {
  combatId?: string;
  activeOnly: boolean;
  count: number;
  combats: Array<{ id: string; encounterId?: string; active: boolean; round: number; turnIndex: number; combatantCount: number; currentCombatantId?: string; combatants: Array<{ id: string; tokenId: string; actorId?: string; name: string; initiative: number; defeated: boolean; readiness?: "normal" | "ready" | "delayed"; conditions?: string[]; deathSaveSuccesses?: number; deathSaveFailures?: number; resourceLabel?: string; resourceUsed?: boolean }>; createdAt: string; updatedAt: string }>;
}

export interface EncounterReadToolOutput {
  encounterId?: string;
  query: string;
  count: number;
  encounters: Array<{ id: string; name: string; summary: string; difficulty?: string; tokenCount: number; tokenIds: string[]; createdAt: string; updatedAt: string }>;
}

export interface ActorReadToolOutput {
  actorId?: string;
  query: string;
  count: number;
  actors: Array<{ id: string; name: string; type: string; systemId: string; privateDataVisible: boolean; ownerUserId?: string; imageAssetId?: string; pools: Record<string, { current?: number; max?: number }>; conditions: string[]; itemCount: number; items: Array<{ id: string; name: string; type: string; quantity?: number; equipped?: boolean }>; actions: Array<{ rollId: string; label: string; formula: string }>; createdAt: string; updatedAt: string }>;
}

export interface CompendiumToolOutput {
  systemId: string;
  entries: Array<{ id: string; type: string; name: string; summary: string; provenance?: CompendiumProvenance }>;
}

export function autoAppliedProposalIdFromToolOutput(output: unknown): string | undefined {
  if (!isRecord(output) || output.autoApplied !== true || !isRecord(output.autoAppliedProposal)) return undefined;
  return typeof output.autoAppliedProposal.proposalId === "string" ? output.autoAppliedProposal.proposalId : undefined;
}

export function missingPermissionToolOutput(permission: PermissionName): ToolErrorOutput {
  return { error: "missing_permission", permission };
}

export function toolError(error: string, details: Record<string, unknown> = {}): ToolErrorOutput {
  return { error, ...details };
}

export function failedToolOutput(output: ToolErrorOutput): AiToolExecutionResult {
  return { output, failed: true };
}

export function isProposalToolOutput(value: unknown): value is ProposalToolOutput {
  return isRecord(value) && typeof value.proposalId === "string";
}

export function isToolErrorOutput(value: unknown): value is ToolErrorOutput {
  return isRecord(value) && typeof value.error === "string";
}

export function isGeneratedImageAssetToolOutput(value: unknown): value is GeneratedImageAssetToolOutput {
  return isRecord(value) && isRecord(value.asset) && typeof value.asset.id === "string" && typeof value.provider === "string" && typeof value.sourcePrompt === "string";
}

export function aiToolErrorHttpStatus(output: ToolErrorOutput): number {
  if (output.error === "missing_permission") return 403;
  if (output.error === "not_found") return 404;
  if (output.error === "conflict") return 409;
  if (output.error === "asset_too_large" || output.error === "asset_quota_exceeded") return 413;
  if (output.error === "image_generation_failed" || output.error === "tool_failed") return 502;
  return 400;
}
