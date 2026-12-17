import { createHash, randomUUID } from "node:crypto";
import {
  createEvent, createTimestamped, layoutUniversalVtt, parseUniversalVtt, UniversalVttError,
  roomKeyPermissions, type EngineEvent, type EngineState, type JournalEntry, type PermissionName,
  type Scene, type SceneMapPin, type UniversalVttImportInput, type UniversalVttImportResult,
} from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ArchiveAssetRestoreTransaction } from "./archive-asset-restore.js";
import { AssetUploadError, prepareUploadedAsset } from "./asset-upload.js";
import type { AssetStorage } from "./asset-storage.js";
import type { CampaignWebhookTransport } from "./campaign-webhooks.js";
import type { StateStore } from "./store.js";

interface UniversalVttImportDependencies {
  store: StateStore;
  assetStorage: AssetStorage;
  maxAssetBytes: number;
  scannerTransport?: CampaignWebhookTransport;
  requirePermission(reply: FastifyReply, headers: FastifyRequest["headers"], campaignId: string, permission: PermissionName): true | FastifyReply;
  currentUserId(headers: FastifyRequest["headers"]): string;
  requireExpectedRevision(reply: FastifyReply, input: { resourceType: "campaign"; resourceId: string; currentUpdatedAt: string; expectedUpdatedAt: unknown; current: unknown; label: string }): true | FastifyReply;
  nextRevisionTimestamp(current: string): string;
  attachAssetTransaction(request: FastifyRequest, transaction: ArchiveAssetRestoreTransaction, snapshot: EngineState): void;
  broadcast(event: EngineEvent): void;
}

function invalid(reply: FastifyReply, message: string, path?: string) {
  return reply.code(400).send({ error: "invalid_universal_vtt", message, ...(path ? { path } : {}) });
}

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** One GM journal per map. Numbered pins point to the same editable key.
 * Keep its text and any generation seed out of shared scene metadata. */
function prepareRoomKey(key: NonNullable<UniversalVttImportInput["gmRoomKey"]>, name: string, campaignId: string,
  userId: string, layout: Pick<Scene, "width" | "height">) {
  const printable = (value: string, max: number) => typeof value === "string" && !!value.trim() &&
    value.length <= max && !/[\u0000-\u0008\u000b-\u001f\u007f]/.test(value);
  if (!key || !printable(key.introduction, 600) || !Array.isArray(key.rooms) || !key.rooms.length || key.rooms.length > 20) {
    throw new UniversalVttError("gmRoomKey", "Add an introduction and 1–20 rooms.");
  }
  const notes = [key.introduction.trim()];
  for (const [index, room] of key.rooms.entries()) {
    if (!room || !printable(room.label, 40) || /[\n\t]/.test(room.label) || !printable(room.note, 600) ||
        !Number.isFinite(room.x) || !Number.isFinite(room.y) || room.x < 0 || room.y < 0 ||
        room.x > layout.width || room.y > layout.height) {
      throw new UniversalVttError(`gmRoomKey.rooms[${index}]`, "Add a label, note and position inside the final map.");
    }
    notes.push(room.label.trim() + "\n" + room.note.trim());
  }
  const journal: JournalEntry = createTimestamped("jnl", {
    campaignId, kind: "entry" as const, title: name.trim() + " · Room key", body: notes.join("\n\n"),
    visibility: "gm_only" as const, visibleToUserIds: [], visibleToActorIds: [], tags: ["room-key"],
    links: [], revision: 1, revisions: [], canonStatus: "in_review" as const, createdBy: userId, updatedBy: userId,
  });
  const pins: SceneMapPin[] = key.rooms.map(({ label, x, y }) => ({
    id: "pin_" + randomUUID(), label: label.trim(), x, y, targetType: "journal", targetId: journal.id, audience: "gm",
  }));
  return { journal, pins };
}

// Large wall networks can exceed the general response replay budget. A compact
// receipt lets a retry recover the exact unmodified scene without writing a second map.
interface ImportReceipt {
  keyHash: string;
  inputHash: string;
  sceneUpdatedAt: string;
  assetUpdatedAt: string;
  campaignUpdatedAt: string;
  deduplicated: boolean;
  warnings: string[];
}

function replayImport(state: EngineState, campaignId: string, userId: string, keyHash: string, inputHash: string, reply: FastifyReply) {
  const audit = state.auditLogs.find((entry) => entry.campaignId === campaignId && entry.actorUserId === userId &&
    entry.action === "scene.importUniversalVtt" && (entry.after as ImportReceipt | undefined)?.keyHash === keyHash);
  if (!audit) return;
  const receipt = audit.after as ImportReceipt;
  if (receipt.inputHash !== inputHash) return reply.code(409).send({ error: "conflict", message: "That import key was already used for a different map." });
  const scene = state.scenes.find((item) => item.id === audit.targetId && item.campaignId === campaignId);
  const asset = scene && state.assets.find((item) => item.id === scene.backgroundAssetId && item.campaignId === campaignId);
  if (!scene || !asset || scene.updatedAt !== receipt.sceneUpdatedAt || asset.updatedAt !== receipt.assetUpdatedAt) {
    return reply.code(409).send({ error: "import_already_applied", message: "The import completed, then the map changed. Check your campaign scenes." });
  }
  const { campaignUpdatedAt, warnings, deduplicated } = receipt;
  return reply.code(201).header("Idempotency-Replayed", "true").send({ scene, asset, campaignUpdatedAt, warnings, deduplicated } satisfies UniversalVttImportResult);
}

export function registerUniversalVttImportRoute(app: FastifyInstance, dependencies: UniversalVttImportDependencies): void {
  const { store, assetStorage } = dependencies;
  app.post<{ Params: { campaignId: string }; Body: UniversalVttImportInput }>("/api/v1/campaigns/:campaignId/scenes/import-universal-vtt", { bodyLimit: 16 * 1024 * 1024 + 65536 }, async (request, reply) => {
    const allowed = dependencies.requirePermission(reply, request.headers, request.params.campaignId, "scene.create");
    if (allowed !== true) return allowed;
    if (typeof request.headers["idempotency-key"] !== "string" || !request.headers["idempotency-key"].trim()) return invalid(reply, "Universal VTT import requires an Idempotency-Key header.");
    const campaign = store.state.campaigns.find((candidate) => candidate.id === request.params.campaignId);
    if (!campaign) return reply.code(404).send({ error: "not_found", message: "Campaign not found" });
    const input = request.body;
    if (input.gmRoomKey !== undefined) {
      for (const permission of roomKeyPermissions) {
        const access = dependencies.requirePermission(reply, request.headers, campaign.id, permission);
        if (access !== true) return access;
      }
    }
    if (typeof input.name !== "string" || !input.name.trim() || input.name.trim().length > 160) return invalid(reply, "Scene name must be 1-160 characters.", "/name");
    if (typeof input.sourceFileName !== "string" || !input.sourceFileName.trim() || input.sourceFileName.length > 255 || /[\u0000-\u001f\u007f]/.test(input.sourceFileName)) return invalid(reply, "Source filename must be 1-255 printable characters.", "/sourceFileName");
    const userId = dependencies.currentUserId(request.headers);
    const keyHash = digest([campaign.id, userId, request.headers["idempotency-key"].trim()]);
    // Keep receipts for pre-room-key imports replayable.
    const inputHash = digest([input.name, input.sourceFileName, input.expectedCampaignUpdatedAt, input.document,
      Object.entries(input.options ?? {}).sort(), ...(input.gmRoomKey === undefined ? [] : [input.gmRoomKey])]);
    const replay = replayImport(store.state, campaign.id, userId, keyHash, inputHash, reply);
    if (replay) return replay;
    const revision = dependencies.requireExpectedRevision(reply, { resourceType: "campaign", resourceId: campaign.id, currentUpdatedAt: campaign.updatedAt, expectedUpdatedAt: input.expectedCampaignUpdatedAt, current: campaign, label: "Universal VTT import" });
    if (revision !== true) return revision;
    let plan, layout, roomKey;
    try {
      plan = parseUniversalVtt(input.document);
      layout = layoutUniversalVtt(plan, input.options);
      if (input.gmRoomKey !== undefined) roomKey = prepareRoomKey(input.gmRoomKey, input.name, campaign.id, userId, layout);
    } catch (error) {
      if (error instanceof UniversalVttError) return invalid(reply, error.message, error.path);
      throw error;
    }
    const before = store.state;
    const writtenObjects: Array<Parameters<AssetStorage["delete"]>[0]> = [];
    let settled = false;
    const transaction: ArchiveAssetRestoreTransaction = {
      get restoredFiles() { return writtenObjects.length; },
      async commit() { settled = true; writtenObjects.length = 0; },
      async rollback() {
        if (settled) return;
        const failures: unknown[] = [];
        for (const object of [...writtenObjects].reverse()) {
          try { await assetStorage.delete(object); } catch (error) { failures.push(error); }
        }
        if (failures.length) throw new AggregateError(failures, "Universal VTT image cleanup failed; imported scene remains rolled back.");
        settled = true;
        writtenObjects.length = 0;
      },
    };
    dependencies.attachAssetTransaction(request, transaction, before);
    try {
      const { settings, width, height, gridOrigin } = layout;
      const prepared = await prepareUploadedAsset({
        store, storage: assetStorage, maxAssetBytes: dependencies.maxAssetBytes, scannerTransport: dependencies.scannerTransport,
        campaignId: campaign.id, name: `${input.name.trim()}.${plan.image.contentType === "image/png" ? "png" : "webp"}`,
        mimeType: plan.image.contentType, body: Buffer.from(plan.image.dataBase64, "base64"), requiredImageDimensions: { width, height },
        transform: settings.rotation || width !== plan.width || height !== plan.height ? { rotation: settings.rotation } : undefined,
        beforeObjectWrite: (asset) => writtenObjects.push(asset),
      });
      const scene: Scene = createTimestamped("scn", {
        id: `scn_${randomUUID()}`, campaignId: campaign.id, name: input.name.trim(), width, height, gridType: settings.gridType, gridSize: settings.gridSize,
        ...(gridOrigin ? { gridOrigin } : {}), visibilityMode: settings.visibilityMode, backgroundAssetId: prepared.asset.id,
        active: false, sortOrder: Math.max(0, ...store.state.scenes.filter((candidate) => candidate.campaignId === campaign.id).map((candidate) => candidate.sortOrder)) + 1,
        fog: [], fogHistory: [], walls: layout.walls.map((wall) => ({ ...wall, id: `wall_${randomUUID()}` })),
        lights: layout.lights.map((light) => ({ ...light, id: `light_${randomUUID()}` })),
        ...(roomKey ? { mapPins: roomKey.pins } : {}),
        annotations: [], difficultTerrain: [], coverOverrides: [], metadata: {
          gridOverlayVisible: settings.showGrid,
          mapCalibrationComplete: true,
          universalVtt: { format: plan.format, sourceFileName: input.sourceFileName, ...plan.provenance, provenanceSource: "user-provided", importedByUserId: userId, settings },
        },
      });
      const updatedCampaign = { ...campaign, updatedAt: dependencies.nextRevisionTimestamp(campaign.updatedAt) };
      const warnings = [...layout.warnings, ...prepared.renditionWarnings.map((warning) => warning.message)];
      const receipt: ImportReceipt = {
        keyHash, inputHash, sceneUpdatedAt: scene.updatedAt, assetUpdatedAt: prepared.asset.updatedAt,
        campaignUpdatedAt: updatedCampaign.updatedAt, warnings, deduplicated: prepared.deduplicated,
      };
      const audit = createTimestamped("audit", {
        campaignId: campaign.id, actorUserId: userId, actorType: "user" as const, action: "scene.importUniversalVtt",
        targetType: "scene", targetId: scene.id, after: {
          ...receipt, settings, sourceFileName: input.sourceFileName, format: plan.format, assetId: prepared.asset.id,
          ...(roomKey ? { roomCount: roomKey.pins.length } : {}),
          checksum: prepared.asset.checksum, wallCount: scene.walls.length, lightCount: scene.lights.length, active: false, provenanceSource: "user-provided",
        },
      });
      const next: EngineState = {
        ...before, campaigns: before.campaigns.map((candidate) => candidate.id === campaign.id ? updatedCampaign : candidate),
        scenes: [...before.scenes, scene], assets: prepared.deduplicated ? before.assets : [...before.assets, prepared.asset],
        journals: roomKey ? [...before.journals, roomKey.journal] : before.journals,
        auditLogs: [...before.auditLogs, audit],
      };
      if (request.raw.aborted) throw new Error("Universal VTT import request was aborted before commit.");
      store.replace(next);
      if (roomKey) dependencies.broadcast(createEvent({ campaignId: campaign.id, type: "journal.created", actorUserId: userId, targetId: roomKey.journal.id, payload: roomKey.journal }));
      if (!prepared.deduplicated) dependencies.broadcast(createEvent({ campaignId: campaign.id, type: "asset.created", actorUserId: userId, targetId: prepared.asset.id, payload: prepared.asset }));
      dependencies.broadcast(createEvent({ campaignId: campaign.id, type: "scene.created", actorUserId: userId, targetId: scene.id, payload: scene }));
      dependencies.broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: updatedCampaign }));
      return reply.code(201).send({ scene, asset: prepared.asset, campaignUpdatedAt: updatedCampaign.updatedAt, warnings, deduplicated: prepared.deduplicated });
    } catch (error) {
      store.state = before;
      await transaction.rollback();
      if (error instanceof AssetUploadError) return reply.code(error.statusCode).send(error.payload);
      throw error;
    }
  });
}
