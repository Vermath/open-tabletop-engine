import { boardArtTokens, createEvent, createId, validBoardArt, type BoardArtInput, type BoardArtResult, type EngineEvent } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { canCampaign, canReadSceneRecord } from "./campaign-record-access.js";
import { badRequest, forbidden, notFound } from "./route-errors.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

interface Dependencies {
  store: StateStore;
  requireUser(store: StateStore, reply: FastifyReply, headers: FastifyRequest["headers"]): string | FastifyReply;
  validTokenArt(store: StateStore, userId: string, campaignId: string, imageAssetId: string): boolean;
  canReadHiddenTokens(store: StateStore, userId: string, campaignId: string): boolean;
  broadcast(event: EngineEvent): void;
}

/** The shared scene mutation guard enforces the revision and retry key. */
export function registerBoardArtRoutes(app: FastifyInstance, deps: Dependencies) {
  const { store, requireUser, validTokenArt, canReadHiddenTokens, broadcast } = deps;
  app.post<{ Params: { sceneId: string }; Body: BoardArtInput }>("/api/v1/scenes/:sceneId/tokens/art", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const scene = store.state.scenes.find((item) => item.id === request.params.sceneId);
    if (!scene || !canReadSceneRecord(store, userId, scene)) return notFound(reply, "Scene not found");
    const { campaignId } = scene;
    if (!canCampaign(store, userId, campaignId, "token.create")) return forbidden(reply, "Placing images requires token.create.");
    const input = request.body;
    if (!validBoardArt(scene, input)) return badRequest(reply, "Choose one to six distinct positions that fit on the map.");
    const asset = store.state.assets.find((item) => item.campaignId === campaignId && item.id === input.imageAssetId);
    if (!asset || !validTokenArt(store, userId, campaignId, input.imageAssetId)) return badRequest(reply, "Choose an available image from this campaign.");

    const sceneUpdatedAt = nextRevisionTimestamp(scene.updatedAt);
    const owner = canReadHiddenTokens(store, userId, campaignId) ? undefined : userId;
    const tokens = boardArtTokens(scene.id, asset, input, () => createId("tok"), sceneUpdatedAt, owner);
    store.state.tokens.push(...tokens);
    scene.updatedAt = sceneUpdatedAt;
    appendServerAuditLog(store, userId, {
      campaignId, action: "token.create.art", targetType: "scene", targetId: scene.id,
      after: { imageAssetId: asset.id, tokenIds: tokens.map((token) => token.id), layer: input.layer }
    });
    store.save();
    for (const token of tokens) broadcast(createEvent({ campaignId, type: "token.created", actorUserId: userId, targetId: token.id, payload: token }));
    broadcast(createEvent({ campaignId, type: "scene.updated", actorUserId: userId, targetId: scene.id, payload: scene }));
    return { tokens, sceneUpdatedAt } satisfies BoardArtResult;
  });
}
