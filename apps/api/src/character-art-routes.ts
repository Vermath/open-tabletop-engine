import { createEvent, createTimestamped, type Actor, type EngineState, type MapAsset, type Token } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import sharp from "sharp";
import { scanUploadedAsset } from "./asset-operations.js";
import { validTokenArt } from "./asset-records.js";
import { AssetUploadError, beginImageImport, prepareUploadedAsset, type ImageImportDependencies } from "./asset-upload.js";
import { actorPayloadForUser, canUpdateActorForUser } from "./campaign-record-access.js";
import { requireCampaignActiveOrganization, requireUser } from "./request-access.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, forbidden, notFound } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";

const artTypes = ["image/png", "image/jpeg", "image/webp", "image/gif"];
/** Sharp enough for a sheet and a zoomed-in token, small enough for a phone. */
const longestSide = 1024;

/** The same creature should look the same on its sheet and on the map. Tokens given their own picture keep it. */
export function wearArt(state: EngineState, actor: Actor, imageAssetId: string | undefined): { actor: Actor; tokens: Token[] } {
  const faces = new Set(state.tokenFaceSets.map((set) => set.tokenId));
  const tokens = state.tokens
    .filter((token) => token.actorId === actor.id && token.imageAssetId !== imageAssetId && !faces.has(token.id) &&
      (!token.imageAssetId || token.imageAssetId === actor.imageAssetId))
    .map((token) => ({ ...token, imageAssetId, updatedAt: nextRevisionTimestamp(token.updatedAt) }));
  return { actor: { ...actor, imageAssetId, updatedAt: nextRevisionTimestamp(actor.updatedAt) }, tokens };
}

/** Players may dress their own characters. Nobody needs to manage the map or its files for that. */
export function registerCharacterArtRoutes(app: FastifyInstance, dependencies: ImageImportDependencies) {
  const { store, broadcast } = dependencies;

  function artist(request: FastifyRequest<{ Params: { actorId: string } }>, reply: FastifyReply) {
    const actor = store.state.actors.find((row) => row.id === request.params.actorId);
    if (!actor) return { refused: notFound(reply, "Actor not found") };
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return { refused: userId };
    const organization = requireCampaignActiveOrganization(store, reply, request.headers, userId, actor.campaignId);
    if (organization !== true) return { refused: organization };
    if (!canUpdateActorForUser(store, userId, actor)) return { refused: forbidden(reply, "Missing permission: actor.update") };
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return { refused: badRequest(reply, "Changing a picture requires an Idempotency-Key header") };
    return { actor, userId };
  }

  function wear(state: EngineState, userId: string, actor: Actor, imageAssetId: string | undefined, asset?: MapAsset) {
    const worn = wearArt(state, actor, imageAssetId);
    const tokens = new Map(worn.tokens.map((token) => [token.id, token]));
    const audit = createTimestamped("audit", {
      campaignId: actor.campaignId, actorUserId: userId, actorType: "user" as const, action: "actor.artChanged", targetType: "actor", targetId: actor.id,
      before: { imageAssetId: actor.imageAssetId }, after: { imageAssetId, tokenCount: tokens.size, uploaded: Boolean(asset) },
    });
    store.replace({
      ...state,
      assets: asset && !state.assets.includes(asset) ? [...state.assets, asset] : state.assets,
      actors: state.actors.map((row) => row.id === actor.id ? worn.actor : row),
      tokens: state.tokens.map((row) => tokens.get(row.id) ?? row),
      auditLogs: [...state.auditLogs, audit],
    });
    const { campaignId } = actor;
    if (asset) broadcast(createEvent({ campaignId, type: "asset.created", actorUserId: userId, targetId: asset.id, payload: asset }));
    broadcast(createEvent({ campaignId, type: "actor.updated", actorUserId: userId, targetId: actor.id, payload: worn.actor }));
    for (const token of worn.tokens) broadcast(createEvent({ campaignId, type: "token.updated", actorUserId: userId, targetId: token.id, payload: token }));
    return { actor: actorPayloadForUser(store, userId, worn.actor), ...(asset ? { asset } : {}), tokenCount: tokens.size };
  }

  app.post<{ Params: { actorId: string }; Body: Buffer }>("/api/v1/actors/:actorId/art", async (request, reply) => {
    const access = artist(request, reply);
    if (!access.actor) return access.refused;
    const { actor, userId } = access;
    const mimeType = String(request.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase();
    const body = request.body;
    if (!artTypes.includes(mimeType) || !Buffer.isBuffer(body)) return badRequest(reply, "Choose a PNG, JPEG, WebP or GIF picture.");
    if (!body.length) return badRequest(reply, "That picture is empty.");
    if (body.length > dependencies.maxAssetBytes) return reply.code(413).send({ error: "asset_too_large", message: "That picture is too large." });
    const name = `${actor.name.replace(/[^\p{L}\p{N}._ -]/gu, "").replace(/^[. ]+|[. ]+$/g, "").slice(0, 80) || "Character"}.webp`;
    const revision = actor.updatedAt;
    const { stage, upload, rollback } = beginImageImport(dependencies, request);
    try {
      const { before, result: { asset } } = await stage(actor.campaignId, async () => {
        const scan = await scanUploadedAsset(body, mimeType, name, { externalTransport: dependencies.scannerTransport });
        if (scan.blocked) throw new AssetUploadError(422, { error: "asset_security_blocked", message: "That picture failed the security scan.", scanner: scan.scanner, findings: scan.findings });
        let picture: { data: Buffer; info: { width: number; height: number } };
        try {
          // A new encoding drops the camera's location and settles which way is up.
          picture = await sharp(body, { failOn: "error", limitInputPixels: 64_000_000, animated: false }).autoOrient()
            .resize({ width: longestSide, height: longestSide, fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer({ resolveWithObject: true });
        } catch {
          throw new AssetUploadError(400, { error: "bad_request", message: "That picture could not be read. Try another one." });
        }
        return prepareUploadedAsset({
          ...upload, campaignId: actor.campaignId, body: picture.data, mimeType: "image/webp", name, independent: true,
          requiredImageDimensions: { width: picture.info.width, height: picture.info.height },
        });
      });
      if (request.raw.aborted) throw new Error("Picture upload stopped before it was saved.");
      const current = before.actors.find((row) => row.id === actor.id && row.campaignId === actor.campaignId);
      if (!current || current.updatedAt !== revision || !canUpdateActorForUser(store, userId, current)) {
        throw new AssetUploadError(409, { error: "stale_write", message: "This character changed. Review the sheet and try again." });
      }
      return wear(before, userId, current, asset.id, { ...asset, folder: "tokens/characters", tags: ["token", "character"] });
    } catch (error) {
      await rollback();
      if (error instanceof AssetUploadError) return reply.code(error.statusCode).send(error.payload);
      throw error;
    }
  });

  app.put<{ Params: { actorId: string }; Body: { imageAssetId?: unknown } }>("/api/v1/actors/:actorId/art", async (request, reply) => {
    const access = artist(request, reply);
    if (!access.actor) return access.refused;
    const { actor, userId } = access;
    const wanted = request.body?.imageAssetId;
    if (wanted !== null && (typeof wanted !== "string" || !validTokenArt(store, userId, actor.campaignId, wanted))) return badRequest(reply, "Choose an available picture from this campaign.");
    return wear(store.state, userId, actor, wanted ?? undefined);
  });
}
