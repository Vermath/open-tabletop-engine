import { pageClipLimits, type PageClipInput, type PageClipResult } from "@open-tabletop/api-contracts";
import { createEvent, createTimestamped, normalizeHandout, type EngineState, type Scene } from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { AssetUploadError, beginImageImport, prepareUploadedAsset, type ImageImportDependencies } from "./asset-upload.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, notFound } from "./route-errors.js";

const signature = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

/** A clip is a raster export. Refuse document bytes, embedded metadata, animation,
 * noncanonical transport encodings and hidden payloads beyond the final chunk. */
export function readPageClipPng(input: PageClipInput): Buffer | undefined {
  const { width, height, pngBase64 } = input;
  if (width * height > pageClipLimits.pixels || pngBase64.length > Math.ceil(pageClipLimits.bytes / 3) * 4) return;
  const png = Buffer.from(pngBase64, "base64");
  if (png.length < 57 || png.length > pageClipLimits.bytes || png.toString("base64") !== pngBase64 ||
    !png.subarray(0, 16).equals(signature) || png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height ||
    png[24] !== 8 || (png[25] !== 2 && png[25] !== 6)) return;
  let pixels = false;
  for (let offset = 33; offset + 12 <= png.length;) {
    const length = png.readUInt32BE(offset);
    const chunk = png.toString("latin1", offset + 4, offset + 8);
    offset += length + 12;
    if (chunk === "IEND") return pixels && !length && offset === png.length ? png : undefined;
    if (chunk === "IDAT") pixels = true;
    else if (!["sRGB", "gAMA", "cHRM", "pHYs", "bKGD", "sBIT"].includes(chunk)) return;
  }
}

export function registerPageClipRoutes(app: FastifyInstance, dependencies: ImageImportDependencies) {
  const { store, broadcast, requireCampaignPermission } = dependencies;
  app.post<{ Params: { campaignId: string }; Body: PageClipInput }>("/api/v1/campaigns/:campaignId/page-clips",
    { bodyLimit: 12 * 1024 * 1024 }, async (request, reply) => {
      const { campaignId } = request.params;
      const input = request.body;
      const permissions = input.destination === "handout" ? ["scene.create", "handout.create", "handout.readSecret"] as const : ["scene.create"] as const;
      for (const permission of permissions) {
        const access = requireCampaignPermission(store, reply, request.headers, campaignId, permission);
        if (access !== true) return access;
      }
      const userId = dependencies.currentUserId(store, request.headers)!;
      if (typeof request.headers["idempotency-key"] !== "string" || !request.headers["idempotency-key"].trim()) return badRequest(reply, "Saving a clipping requires an Idempotency-Key header.");
      const campaign = store.state.campaigns.find((row) => row.id === campaignId);
      if (!campaign) return notFound(reply, "Campaign not found");
      const revision = requireExpectedRevision(reply, {
        resourceType: "campaign", resourceId: campaign.id, currentUpdatedAt: campaign.updatedAt,
        expectedUpdatedAt: input.expectedCampaignUpdatedAt, current: campaign, label: "Page clipping",
      });
      if (revision !== true) return revision;
      const title = input.title.trim();
      if (!title || /[\u0000-\u001f\u007f]/.test(title)) return badRequest(reply, "Enter a one-line title for the clipping.");
      const { width, height } = input;
      const cell = input.destination === "scene" ? input.squareGridSize : undefined;
      if (cell !== undefined && (width % cell || height % cell || Math.max(width, height) > cell * pageClipLimits.cellsPerSide)) {
        return badRequest(reply, "Fit the clipping to whole squares, up to 200 on each side.");
      }
      const body = readPageClipPng(input);
      if (!body) return badRequest(reply, "Use a flattened PNG matching the preview dimensions, up to 8 MiB and 8 megapixels.");
      const { stage, upload, rollback } = beginImageImport(dependencies, request);
      try {
        const { before, result: { asset } } = await stage(campaignId, () => prepareUploadedAsset({
          ...upload, campaignId, body, mimeType: "image/png", pageClip: true, requiredImageDimensions: { width, height },
          name: (title.replace(/[^\p{L}\p{N}._ -]/gu, "").replace(/^[. ]+|[. ]+$/g, "") || "Clipping") + ".png",
        }));
        const campaignUpdatedAt = nextRevisionTimestamp(campaign.updatedAt);
        const updatedCampaign = { ...campaign, updatedAt: campaignUpdatedAt };
        const result: PageClipResult = input.destination === "handout" ? {
          destination: "handout", asset, campaignUpdatedAt,
          handout: normalizeHandout(createTimestamped("hnd", {
            campaignId, title, body: input.caption?.trim() ?? "", visibility: "gm_only" as const, assetIds: [asset.id],
            tags: ["clipping"], visibleToActorIds: [], visibleToUserIds: [], readByUserIds: [], createdBy: userId, updatedBy: userId,
          }))
        } : {
          destination: "scene", asset, campaignUpdatedAt,
          scene: createTimestamped("scn", {
            campaignId, name: title, width, height, gridType: cell ? "square" : "gridless", gridSize: cell ?? 70, active: false, visibilityMode: "fog",
            sortOrder: before.scenes.reduce((max, scene) => scene.campaignId === campaignId ? Math.max(max, scene.sortOrder) : max, 0) + 1,
            backgroundAssetId: asset.id, fog: [], walls: [], lights: [], annotations: [],
            metadata: { gridOverlayVisible: false, mapCalibrationComplete: true },
          } satisfies Omit<Scene, "id" | "createdAt" | "updatedAt">)
        };
        const audit = createTimestamped("audit", {
          campaignId, actorUserId: userId, actorType: "user" as const, action: "pageClip.created", targetType: result.destination,
          targetId: result.destination === "scene" ? result.scene.id : result.handout.id, after: { assetId: asset.id, width, height }
        });
        const next: EngineState = {
          ...before, campaigns: before.campaigns.map((item) => item.id === campaignId ? updatedCampaign : item),
          assets: [...before.assets, asset], auditLogs: [...before.auditLogs, audit],
          handouts: result.destination === "handout" ? [...before.handouts, result.handout] : before.handouts,
          scenes: result.destination === "scene" ? [...before.scenes, result.scene] : before.scenes,
        };
        if (request.raw.aborted) throw new Error("Clipping upload aborted before commit.");
        store.replace(next);
        broadcast(createEvent({ campaignId, type: "asset.created", actorUserId: userId, targetId: asset.id, payload: asset }));
        if (result.destination === "handout") {
          broadcast(createEvent({ campaignId, type: "handout.created", actorUserId: userId, targetId: result.handout.id, payload: result.handout }));
        } else {
          broadcast(createEvent({ campaignId, type: "scene.created", actorUserId: userId, targetId: result.scene.id, payload: result.scene }));
        }
        broadcast(createEvent({ campaignId, type: "campaign.updated", actorUserId: userId, targetId: campaignId, payload: updatedCampaign }));
        return reply.code(201).send(result);
      } catch (error) {
        await rollback();
        if (error instanceof AssetUploadError) return reply.code(error.statusCode).send(error.payload);
        throw error;
      }
    });
}
