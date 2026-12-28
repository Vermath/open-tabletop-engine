import { checkAssetDestinations, reserveAssets } from "./asset-reservations.js";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  createId,
  exceedsSceneVisionBudget,
  nowIso,
  type AuditLog,
  type Campaign,
  type CampaignArchive,
  type CampaignArchiveImportAssetInverseStep,
  type CampaignArchiveImportOperation,
  type CampaignArchiveImportRecordInverseStep,
  type CampaignArchiveImportRollbackConflict,
  type EngineState,
  type MapAsset,
} from "@open-tabletop/core";
import type { ArchiveAssetRestoreTransaction } from "./archive-asset-restore.js";
import type { AssetStorage } from "./asset-storage.js";
import type { StateStore } from "./store.js";
import { assertDeclarativeSystemRecord, assertDeclarativeSystemStateCandidate, DeclarativeSystemStateError } from "./declarative-system-state.js";
import { advanceImportedDeclarativeBindingRevisions } from "./declarative-system-host.js";
import { groupBy } from "./collection-counts.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";

export interface CampaignArchiveImportOperationSummary {
  id: string;
  campaignIds: string[];
  status: CampaignArchiveImportOperation["status"];
  mode: CampaignArchiveImportOperation["mode"];
  scope: CampaignArchiveImportOperation["scope"];
  collections: string[];
  createdAt: string;
  updatedAt: string;
  recordCount: number;
  assetFileCount: number;
  remainingRecordCount: number;
  remainingAssetFileCount: number;
  lastRollbackAt?: string;
  lastRollbackConflicts: CampaignArchiveImportRollbackConflict[];
}

export interface CampaignArchiveImportRollbackPreview extends CampaignArchiveImportOperationSummary {
  impact: {
    restoreRecords: number;
    deleteRecords: number;
    restoreAssetFiles: number;
    deleteAssetFiles: number;
  };
  conflicts: CampaignArchiveImportRollbackConflict[];
}

export interface CampaignArchiveImportRollbackResult {
  operation: CampaignArchiveImportOperationSummary;
  rolledBackRecords: number;
  rolledBackAssetFiles: number;
  conflicts: CampaignArchiveImportRollbackConflict[];
  campaignUpdatedAt?: string;
}

type RecordDecision = {
  step: CampaignArchiveImportRecordInverseStep;
  current?: unknown;
  outcome: "apply" | "satisfied" | "conflict";
  reason?: CampaignArchiveImportRollbackConflict["reason"];
};

type AssetDecision = {
  step: CampaignArchiveImportAssetInverseStep;
  outcome: "apply" | "satisfied" | "conflict";
  reason?: CampaignArchiveImportRollbackConflict["reason"];
  currentBody?: Buffer;
  inverseBody?: Buffer;
};

type RollbackPlan = {
  records: RecordDecision[];
  assets: AssetDecision[];
  conflicts: CampaignArchiveImportRollbackConflict[];
};

const operationalReferenceCollections = new Set<keyof EngineState>([
  "auditLogs",
  "campaignArchiveImportOperations",
  "campaignWebhookDeliveries",
  "idempotencyRecords",
  "jobs",
]);

export async function prepareCampaignArchiveImportAssetSteps(
  assetStorage: AssetStorage,
  _stateBefore: EngineState,
  archive: CampaignArchive,
  operationId: string,
): Promise<CampaignArchiveImportAssetInverseStep[]> {
  const filesByAssetId = new Map((archive.files ?? []).map((file) => [file.assetId, file]));
  const steps: CampaignArchiveImportAssetInverseStep[] = [];
  try {
    for (const incoming of archive.data.assets) {
      const file = filesByAssetId.get(incoming.id);
      if (!file) continue;
      const targetAsset: MapAsset = { ...incoming, url: `/api/v1/assets/${incoming.id}/blob`, storage: undefined };
      const previousBody = await assetStorage.read(targetAsset);
      let inverseAsset: MapAsset | undefined;
      if (previousBody) {
        const previousChecksum = checksum(previousBody);
        if (previousChecksum === file.checksum) continue;
        const at = nowIso();
        inverseAsset = {
          id: createId("arcinv"),
          campaignId: "__archive_import_recovery",
          name: `${operationId}-${incoming.id}`,
          url: "",
          mimeType: incoming.mimeType,
          sizeBytes: previousBody.length,
          checksum: previousChecksum,
          createdAt: at,
          updatedAt: at,
        };
      }
      steps.push({
        assetId: incoming.id,
        action: previousBody ? "restore" : "delete",
        targetAsset,
        expectedChecksum: file.checksum,
        ...(inverseAsset ? { inverseAsset } : {}),
      });
      // A provider may durably store the object before rejecting the write.
      // Register its cleanup target before attempting the upload.
      if (previousBody && inverseAsset) inverseAsset.storage = await assetStorage.put(inverseAsset, previousBody, { operationId });
    }
    return steps;
  } catch (error) {
    await deleteCampaignArchiveImportInverseObjects(assetStorage, steps);
    throw error;
  }
}

export function withCampaignArchiveImportRecoveryCleanup(
  transaction: ArchiveAssetRestoreTransaction,
  assetStorage: AssetStorage,
  steps: CampaignArchiveImportAssetInverseStep[],
): ArchiveAssetRestoreTransaction {
  return {
    get restoredFiles() {
      return transaction.restoredFiles;
    },
    commit: () => transaction.commit(),
    async rollback() {
      try {
        await transaction.rollback();
      } finally {
        await deleteCampaignArchiveImportInverseObjects(assetStorage, steps);
      }
    },
  };
}

export async function deleteCampaignArchiveImportInverseObjects(
  assetStorage: AssetStorage,
  steps: CampaignArchiveImportAssetInverseStep[],
): Promise<void> {
  await Promise.allSettled(steps.map((step) => step.inverseAsset ? assetStorage.delete(step.inverseAsset) : Promise.resolve(false)));
}

export function createCampaignArchiveImportOperation(input: {
  id: string;
  stateBefore: EngineState;
  stateAfter: EngineState;
  archive: CampaignArchive;
  campaignIds: string[];
  createdByUserId: string;
  mode: CampaignArchiveImportOperation["mode"];
  scope: CampaignArchiveImportOperation["scope"];
  collections: string[];
  assetSteps: CampaignArchiveImportAssetInverseStep[];
}): CampaignArchiveImportOperation {
  const at = nowIso();
  const recordSteps: CampaignArchiveImportRecordInverseStep[] = [];
  const before = recordReader(input.stateBefore);
  const after = recordReader(input.stateAfter);
  for (const collection of Object.keys(input.archive.data) as Array<keyof EngineState>) {
    if (collection === "campaignArchiveImportOperations") continue;
    const incoming = input.archive.data[collection] as Array<{ id: string }>;
    if (incoming.length === 0) continue;
    for (const record of incoming) {
      const previous = before(collection, record.id);
      const current = after(collection, record.id);
      if (!current || sameRecord(collection, previous, current)) continue;
      recordSteps.push({
        collection,
        id: record.id,
        action: previous ? "restore" : "delete",
        ...(previous ? { before: structuredClone(previous) } : {}),
        after: structuredClone(current),
      });
    }
  }
  const campaignIds = [...new Set(input.campaignIds)];
  const finalizedAssetSteps = input.assetSteps.map((step) => ({
    ...step,
    targetAsset: structuredClone(after("assets", step.assetId) ?? step.targetAsset),
  }));
  return {
    id: input.id,
    campaignIds,
    createdByUserId: input.createdByUserId,
    status: "applied",
    mode: input.mode,
    scope: input.scope,
    collections: [...input.collections],
    campaignRevisions: Object.fromEntries(campaignIds.flatMap((campaignId) => {
      const campaign = after("campaigns", campaignId);
      return campaign ? [[campaignId, campaign.updatedAt]] : [];
    })),
    recordSteps,
    assetSteps: finalizedAssetSteps,
    createdAt: at,
    updatedAt: at,
  };
}

export function publicCampaignArchiveImportOperation(operation: CampaignArchiveImportOperation): CampaignArchiveImportOperationSummary {
  return {
    id: operation.id,
    campaignIds: [...operation.campaignIds],
    status: operation.status,
    mode: operation.mode,
    scope: operation.scope,
    collections: [...operation.collections],
    createdAt: operation.createdAt,
    updatedAt: operation.updatedAt,
    recordCount: operation.recordSteps.length,
    assetFileCount: operation.assetSteps.length,
    remainingRecordCount: operation.recordSteps.filter((step) => !step.rolledBackAt).length,
    remainingAssetFileCount: operation.assetSteps.filter((step) => !step.rolledBackAt).length,
    lastRollbackAt: operation.lastRollbackAt,
    lastRollbackConflicts: [...(operation.lastRollbackConflicts ?? [])],
  };
}

export async function previewCampaignArchiveImportRollback(
  state: EngineState,
  assetStorage: AssetStorage,
  operation: CampaignArchiveImportOperation,
): Promise<CampaignArchiveImportRollbackPreview> {
  const plan = await campaignArchiveImportRollbackPlan(state, assetStorage, operation);
  return {
    ...publicCampaignArchiveImportOperation(operation),
    impact: {
      restoreRecords: plan.records.filter((item) => item.outcome !== "conflict" && item.step.action === "restore").length,
      deleteRecords: plan.records.filter((item) => item.outcome !== "conflict" && item.step.action === "delete").length,
      restoreAssetFiles: plan.assets.filter((item) => item.outcome !== "conflict" && item.step.action === "restore").length,
      deleteAssetFiles: plan.assets.filter((item) => item.outcome !== "conflict" && item.step.action === "delete").length,
    },
    conflicts: plan.conflicts,
  };
}

export async function rollbackCampaignArchiveImportOperation(input: {
  store: StateStore;
  assetStorage: AssetStorage;
  operationId: string;
  campaignId: string;
  userId: string;
}): Promise<CampaignArchiveImportRollbackResult> {
  const stateBeforeRollback = input.store.state;
  const operation = stateBeforeRollback.campaignArchiveImportOperations.find((candidate) => candidate.id === input.operationId && candidate.campaignIds.includes(input.campaignId));
  if (!operation) throw new CampaignArchiveImportRecoveryError("archive_import_operation_not_found", 404);
  checkAssetDestinations(input.store, [
    ...operation.assetSteps.map((step) => step.assetId),
    ...operation.recordSteps.filter((step) => step.collection === "assets").map((step) => step.id),
  ]);
  const plan = await campaignArchiveImportRollbackPlan(stateBeforeRollback, input.assetStorage, operation);
  const appliedAt = nowIso();
  const nextState = stateForCampaignArchiveImportRollback(stateBeforeRollback, operation, plan, appliedAt, input.userId);
  const assetWrites = plan.assets.filter((decision) => decision.outcome === "apply");
  const release = reserveAssets(input.store, assetWrites.map(({ step }) => step.assetId), "restore");
  const attemptedAssetWrites: AssetDecision[] = [];
  try {
    for (const decision of assetWrites) {
      attemptedAssetWrites.push(decision);
      if (decision.step.action === "restore") {
        if (!decision.inverseBody) throw new Error(`Archive import inverse bytes are missing for ${decision.step.assetId}`);
        await input.assetStorage.put(decision.step.targetAsset, decision.inverseBody, { operationId: operation.id });
      } else {
        await input.assetStorage.delete(decision.step.targetAsset);
      }
    }
    input.store.replace(nextState);
    input.store.flush?.();
  } catch (error) {
    const failures: Error[] = [];
    try {
      if (input.store.restoreDurableState) input.store.restoreDurableState();
      else {
        input.store.replace(stateBeforeRollback);
        input.store.flush?.();
      }
    } catch (rollbackError) {
      input.store.state = stateBeforeRollback;
      failures.push(rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError)));
    }
    for (const decision of attemptedAssetWrites.reverse()) {
      try {
        if (decision.currentBody) await input.assetStorage.put(decision.step.targetAsset, decision.currentBody, { operationId: operation.id });
        else await input.assetStorage.delete(decision.step.targetAsset);
      } catch (rollbackError) {
        failures.push(rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError)));
      }
    }
    if (failures.length > 0) throw new Error(`Campaign archive rollback failed and compensation was incomplete: ${failures.map((failure) => failure.message).join("; ")}`, { cause: error });
    throw error;
  } finally {
    release();
  }

  const nextOperation = nextState.campaignArchiveImportOperations.find((candidate) => candidate.id === operation.id)!;
  await deleteCampaignArchiveImportInverseObjects(input.assetStorage, nextOperation.assetSteps.filter((step) => Boolean(step.rolledBackAt)));
  return {
    operation: publicCampaignArchiveImportOperation(nextOperation),
    rolledBackRecords: plan.records.filter((item) => item.outcome !== "conflict").length,
    rolledBackAssetFiles: plan.assets.filter((item) => item.outcome !== "conflict").length,
    conflicts: plan.conflicts,
    campaignUpdatedAt: nextState.campaigns.find((campaign) => campaign.id === input.campaignId)?.updatedAt,
  };
}

export class CampaignArchiveImportRecoveryError extends Error {
  constructor(readonly code: string, readonly statusCode: 400 | 404 | 409) {
    super(code);
  }
}

async function planAssetRollback(
  storage: AssetStorage,
  step: CampaignArchiveImportAssetInverseStep,
  record: RecordDecision | undefined,
): Promise<AssetDecision> {
  if (record?.outcome === "conflict") return { step, outcome: "conflict", reason: "record_changed" };
  const currentBody = await storage.read(step.targetAsset);
  if (step.action === "delete" && !currentBody) return { step, outcome: "satisfied" };
  const currentChecksum = currentBody && checksum(currentBody);
  const inverse = step.inverseAsset;
  if (step.action === "restore" && inverse && currentBody?.length === inverse.sizeBytes && currentChecksum === inverse.checksum) {
    return { step, outcome: "satisfied" };
  }
  if (currentBody && currentChecksum === step.expectedChecksum) {
    if (step.action === "delete") return { step, outcome: "apply", currentBody };
    // Check the original copy independently. A damaged backup must not
    // overwrite the valid live file or leave a stale metadata checksum.
    const inverseBody = inverse && await storage.read(inverse);
    if (inverse && inverseBody && inverseBody.length === inverse.sizeBytes && checksum(inverseBody) === inverse.checksum) {
      return { step, outcome: "apply", currentBody, inverseBody };
    }
  }
  if (record) {
    record.outcome = "conflict";
    record.reason = "asset_bytes_changed";
  }
  return { step, outcome: "conflict", reason: "asset_bytes_changed" };
}

async function campaignArchiveImportRollbackPlan(
  state: EngineState,
  assetStorage: AssetStorage,
  operation: CampaignArchiveImportOperation,
): Promise<RollbackPlan> {
  const read = recordReader(state);
  const records: RecordDecision[] = operation.recordSteps.filter((step) => !step.rolledBackAt).map((step) => {
    const current = read(step.collection, step.id);
    if (step.action === "delete" && current === undefined) return { step, outcome: "satisfied" };
    if (step.action === "restore" && sameRecord(step.collection, current, step.before)) return { step, outcome: "satisfied" };
    if (sameRecord(step.collection, current, step.after)) return { step, current, outcome: "apply" };
    return { step, outcome: "conflict", reason: "record_changed" };
  });

  const assets: AssetDecision[] = [];
  const assetRecords = new Map(records.filter(({ step }) => step.collection === "assets").map((record) => [record.step.id, record]));
  for (const step of operation.assetSteps) {
    if (!step.rolledBackAt) assets.push(await planAssetRollback(assetStorage, step, assetRecords.get(step.assetId)));
  }

  addReferenceConflicts(state, records);
  for (const decision of assets) {
    const recordDecision = assetRecords.get(decision.step.assetId);
    if (recordDecision?.outcome === "conflict" && decision.outcome !== "conflict") {
      decision.outcome = "conflict";
      decision.reason = recordDecision.reason ?? "record_changed";
    }
  }
  const conflicts = uniqueConflicts([
    ...records.filter((item) => item.outcome === "conflict").map((item) => ({ collection: String(item.step.collection), id: item.step.id, reason: item.reason ?? "record_changed" })),
    ...assets.filter((item) => item.outcome === "conflict").map((item) => ({ collection: "assetFiles", id: item.step.assetId, reason: item.reason ?? "asset_bytes_changed" })),
  ]);
  return { records, assets, conflicts };
}

function stateForCampaignArchiveImportRollback(
  state: EngineState,
  operation: CampaignArchiveImportOperation,
  plan: RollbackPlan,
  appliedAt: string,
  userId: string,
): EngineState {
  const next = stateWithRecordDecisions(state, plan.records, "commit");
  // These collections receive new entries and revision bumps below. Detach
  // them even if no inverse record directly touched the collection.
  next.campaigns = structuredClone(next.campaigns);
  next.campaignArchiveImportOperations = [...next.campaignArchiveImportOperations];
  next.auditLogs = [...next.auditLogs];

  const operationIndex = next.campaignArchiveImportOperations.findIndex((candidate) => candidate.id === operation.id);
  const nextOperation = structuredClone(operation);
  const successfulRecordKeys = new Set(plan.records.filter((item) => item.outcome !== "conflict").map((item) => `${String(item.step.collection)}:${item.step.id}`));
  const successfulAssetIds = new Set(plan.assets.filter((item) => item.outcome !== "conflict").map((item) => item.step.assetId));
  nextOperation.recordSteps = nextOperation.recordSteps.map((step) => successfulRecordKeys.has(`${String(step.collection)}:${step.id}`) ? { ...step, rolledBackAt: appliedAt } : step);
  nextOperation.assetSteps = nextOperation.assetSteps.map((step) => successfulAssetIds.has(step.assetId) ? { ...step, rolledBackAt: appliedAt } : step);
  const remaining = nextOperation.recordSteps.some((step) => !step.rolledBackAt) || nextOperation.assetSteps.some((step) => !step.rolledBackAt);
  nextOperation.status = remaining ? "partially_rolled_back" : "rolled_back";
  nextOperation.lastRollbackAt = appliedAt;
  nextOperation.lastRollbackByUserId = userId;
  nextOperation.lastRollbackConflicts = plan.conflicts;
  nextOperation.rolledBackAt = remaining ? undefined : appliedAt;
  nextOperation.updatedAt = appliedAt;
  next.campaignArchiveImportOperations[operationIndex] = nextOperation;

  for (const campaignId of operation.campaignIds) {
    const campaign = next.campaigns.find((candidate) => candidate.id === campaignId);
    if (campaign) campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
  }
  const auditCampaignIds = operation.campaignIds.length > 0 ? operation.campaignIds : [undefined];
  for (const campaignId of auditCampaignIds) {
    next.auditLogs.push({
      id: createId("audit"),
      campaignId,
      actorUserId: userId,
      actorType: "user",
      action: "campaign.archive_import.rollback",
      targetType: "campaign_archive_import_operation",
      targetId: operation.id,
      after: {
        status: nextOperation.status,
        restoredRecordCount: plan.records.filter((item) => item.outcome !== "conflict").length,
        restoredAssetFileCount: plan.assets.filter((item) => item.outcome !== "conflict").length,
        conflictCount: plan.conflicts.length,
      },
      createdAt: appliedAt,
      updatedAt: appliedAt,
    } satisfies AuditLog);
  }
  advanceImportedDeclarativeBindingRevisions(state, next, nextRevisionTimestamp);
  return next;
}

function addReferenceConflicts(state: EngineState, decisions: RecordDecision[]): void {
  const deletions = decisions.filter(({ step, outcome }) => outcome === "apply" && step.action === "delete");
  const campaignRuleRestores = new Map(decisions.filter((decision) => {
    if (decision.step.collection !== "campaigns" || decision.step.action !== "restore") return false;
    const current = state.campaigns.find((campaign) => campaign.id === decision.step.id);
    const restored = decision.step.before as Campaign | undefined;
    return restored && (current?.defaultSystemId !== restored.defaultSystemId
      || !isDeepStrictEqual(current?.systemBindings ?? [], restored.systemBindings ?? []));
  }).map((decision) => [decision.step.id, decision]));
  const tableRestores = decisions.filter(({ step, outcome }) => outcome === "apply" && step.action === "restore" &&
    (step.collection === "scenes" || step.collection === "tokens" || step.collection === "combats"));
  if (!deletions.length && !campaignRuleRestores.size && !tableRestores.length) return;
  let changed = true;
  while (changed) {
    const candidate = stateWithRecordDecisions(state, decisions, "preview");
    changed = protectReferencedRows(candidate, deletions);
    if (changed) continue;
    // Recompute after a conflict. A retained token or fight can itself
    // prevent an otherwise safe deletion in the next pass.
    changed = protectTableRestores(candidate, tableRestores);
    if (changed) continue;
    if (!campaignRuleRestores.size) return;
    for (const [campaignId, decision] of campaignRuleRestores) {
      if (decision.outcome !== "apply") continue;
      const scopedCandidate = {
        campaigns: candidate.campaigns.filter((campaign) => campaign.id === campaignId),
        actors: candidate.actors.filter((actor) => actor.campaignId === campaignId),
        items: candidate.items.filter((item) => item.campaignId === campaignId),
        systemInstallations: candidate.systemInstallations,
      };
      try {
        // Use the final surviving records on both sides to isolate the effect
        // of restoring this campaign's pins/default, including empty campaigns.
        assertDeclarativeSystemStateCandidate({
          ...scopedCandidate,
          campaigns: state.campaigns.filter((campaign) => campaign.id === campaignId),
        }, scopedCandidate);
      } catch (error) {
        if (!(error instanceof DeclarativeSystemStateError)) throw error;
        decision.outcome = "conflict";
        decision.reason = "reference_conflict";
        changed = true;
      }
    }
    if (changed) continue;
    if (![...campaignRuleRestores.values()].some((decision) => decision.outcome === "conflict")) return;
    const read = recordReader(candidate);
    for (const decision of decisions) {
      const collection = decision.step.collection;
      if (decision.outcome !== "apply" || decision.step.action !== "restore" || (collection !== "actors" && collection !== "items")) continue;
      const restored = read(collection, decision.step.id);
      if (!restored || campaignRuleRestores.get(restored.campaignId)?.outcome !== "conflict") continue;
      try {
        // A blocked campaign restore retains the current pin. Old actor/item
        // data must still fit that pin before it can be an independent safe step.
        assertDeclarativeSystemRecord(candidate, collection, restored);
      } catch (error) {
        if (!(error instanceof DeclarativeSystemStateError)) throw error;
        decision.outcome = "conflict";
        decision.reason = "reference_conflict";
        changed = true;
      }
    }
  }
}

/** A later edit to a different row can invalidate a formerly valid map or
 * roster without changing the imported row's revision. Match the import
 * rules in both rollback preview and commit, preserving independent steps. */
function protectTableRestores(candidate: EngineState, restores: RecordDecision[]): boolean {
  if (!restores.some(({ outcome }) => outcome === "apply")) return false;
  const read = recordReader(candidate);
  const activeMaps = groupBy(candidate.scenes.filter((scene) => scene.active), (scene) => scene.campaignId);
  const activeFights = groupBy(candidate.combats.filter((combat) => combat.active), (combat) => combat.campaignId);
  const affected = groupBy(restores.filter(({ outcome }) => outcome === "apply"), ({ step }) => step.collection);
  const tokens = groupBy(candidate.tokens, (token) => token.sceneId);
  const overBudget = new Map<string, boolean>();
  const exceedsBudget = (id: string) => {
    if (!overBudget.has(id)) {
      const scene = read("scenes", id);
      overBudget.set(id, !scene || exceedsSceneVisionBudget(scene.walls ?? [], scene.lights ?? [], tokens.get(id) ?? []));
    }
    return overBudget.get(id);
  };
  let changed = false;
  function block(decision: RecordDecision) {
    decision.outcome = "conflict";
    decision.reason = "reference_conflict";
    changed = true;
  }
  for (const record of affected.get("scenes") ?? []) {
    const scene = read("scenes", record.step.id);
    if (!scene || (scene.active && activeMaps.get(scene.campaignId)!.length > 1) || exceedsBudget(scene.id)) block(record);
  }
  if (changed) return true;
  for (const record of affected.get("tokens") ?? []) {
    const token = read("tokens", record.step.id);
    const scene = token && read("scenes", token.sceneId);
    if (!token || !scene || (token.actorId && read("actors", token.actorId)?.campaignId !== scene.campaignId) ||
        exceedsBudget(token.sceneId)) block(record);
  }
  if (changed) return true;
  for (const record of affected.get("combats") ?? []) {
    const combat = read("combats", record.step.id);
    if (!combat || (combat.active && activeFights.get(combat.campaignId)!.length > 1) ||
        combat.combatants.some((participant) => {
          const token = read("tokens", participant.tokenId);
          return !token || read("scenes", token.sceneId)?.campaignId !== combat.campaignId ||
            (participant.actorId && read("actors", participant.actorId)?.campaignId !== combat.campaignId);
        })) block(record);
  }
  return changed;
}

type ImportCollection = CampaignArchiveImportRecordInverseStep["collection"];
type ImportRow = { id: string; updatedAt: string };

function collectionIndex(state: EngineState, collection: ImportCollection): Map<string, ImportRow> {
  const rows = state[collection] as ImportRow[];
  return new Map(rows.map((row) => [row.id, row]));
}

/** Only visit collections touched by this import. Each is indexed once. */
function recordReader(state: EngineState) {
  const indexes = new Map<ImportCollection, Map<string, ImportRow>>();
  return <C extends ImportCollection>(collection: C, id: string): EngineState[C][number] | undefined => {
    let index = indexes.get(collection);
    if (!index) {
      index = collectionIndex(state, collection);
      indexes.set(collection, index);
    }
    return index.get(id) as EngineState[C][number] | undefined;
  };
}

/** Both validation and commit must see the same surviving rows in the same
 * order. Map.set replaces an existing row in place and appends missing ones. */
function stateWithRecordDecisions(state: EngineState, decisions: RecordDecision[], mode: "preview" | "commit"): EngineState {
  const next = { ...state };
  const applicable = decisions.filter((decision) => decision.outcome === "apply");
  for (const [collection, changes] of groupBy(applicable, ({ step }) => step.collection)) {
    const rows = collectionIndex(state, collection);
    for (const { step } of changes) {
      if (step.action === "delete") {
        rows.delete(step.id);
      } else if (step.before !== undefined) {
        const restored = structuredClone(step.before) as ImportRow;
        // A restored hand needs a new revision so stale actions cannot consume it twice.
        const current = rows.get(step.id);
        if (mode === "commit" && collection === "cardDecks" && current) restored.updatedAt = nextRevisionTimestamp(current.updatedAt);
        rows.set(step.id, restored);
      }
    }
    Reflect.set(next, collection, [...rows.values()]);
  }
  return next;
}

function protectReferencedRows(state: EngineState, deletions: RecordDecision[]): boolean {
  const pending = groupBy(deletions.filter(({ outcome }) => outcome === "apply"), ({ step }) => step.id);
  if (!pending.size) return false;
  const retained = new Set<string>();
  function collect(value: unknown, key?: string): void {
    if (typeof value === "string") {
      if (key !== "id" && pending.has(value)) retained.add(value);
    } else if (Array.isArray(value)) {
      for (const child of value) collect(child);
    } else if (value && typeof value === "object") {
      for (const [name, child] of Object.entries(value)) collect(child, name);
    }
  }
  for (const collection of Object.keys(state) as Array<keyof EngineState>) {
    if (!operationalReferenceCollections.has(collection)) collect(state[collection]);
  }
  // A blocked deletion may reference another imported row. Set iteration
  // visits newly added IDs once, including chains and cycles, without
  // repeatedly searching the whole campaign for each possible deletion.
  for (const id of retained) {
    for (const decision of pending.get(id)!) {
      decision.outcome = "conflict";
      decision.reason = "reference_conflict";
      if (!operationalReferenceCollections.has(decision.step.collection)) collect(decision.current);
    }
  }
  return retained.size > 0;
}

function sameRecord(collection: keyof EngineState, left: unknown, right: unknown): boolean {
  if (collection !== "campaigns") return isDeepStrictEqual(jsonComparable(left), jsonComparable(right));
  return isDeepStrictEqual(jsonComparable(withoutCampaignRevision(left)), jsonComparable(withoutCampaignRevision(right)));
}

function withoutCampaignRevision(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const { updatedAt: _updatedAt, ...record } = value as Record<string, unknown>;
  return record;
}

function jsonComparable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(jsonComparable);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, child]) => child !== undefined)
      .map(([key, child]) => [key, jsonComparable(child)]),
  );
}

function uniqueConflicts(conflicts: CampaignArchiveImportRollbackConflict[]): CampaignArchiveImportRollbackConflict[] {
  return [...new Map(conflicts.map((conflict) => [`${conflict.collection}:${conflict.id}`, conflict])).values()];
}

function checksum(body: Buffer): string {
  return `sha256:${createHash("sha256").update(body).digest("hex")}`;
}
