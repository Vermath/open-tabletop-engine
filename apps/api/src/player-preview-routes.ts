import type { Campaign, Scene } from "@open-tabletop/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";

/** Only active flags differ from the original. Activation history, membership, split
 * level arrivals and revisions remain untouched. This view cannot be persisted. */
function activationView(store: StateStore, selected: Scene): StateStore {
  const scenes = store.state.scenes.map((scene) => scene.campaignId === selected.campaignId
    ? { ...scene, active: scene.id === selected.id } : scene);
  function rejectWrites(): never { throw new Error("The activation preview is read-only"); }
  return { state: { ...store.state, scenes }, save: rejectWrites, replace: rejectWrites };
}

export function registerPlayerPreviewRoutes<TSnapshot>(app: FastifyInstance, dependencies: {
  store: StateStore;
  requirePreviewAccess(reply: FastifyReply, headers: FastifyRequest["headers"], scene: Scene, projected: boolean): true | FastifyReply;
  canReadScene(view: StateStore, userId: string, scene: Scene): boolean;
  canReadCampaign(userId: string, campaignId: string): boolean;
  isActiveUserId(userId: string): boolean;
  requesterUserId(headers: FastifyRequest["headers"]): string;
  snapshot(userId: string, campaign: Campaign, sceneId: string, requesterUserId: string, projection?: StateStore): TSnapshot;
}): void {
  app.get<{ Params: { sceneId: string }; Querystring: { userId?: string; projection?: string } }>("/api/v1/scenes/:sceneId/player-preview", async (request, reply) => {
    const scene = dependencies.store.state.scenes.find((candidate) => candidate.id === request.params.sceneId);
    if (!scene) return reply.code(404).send({ error: "not_found", message: "Scene not found" });
    const projected = request.query.projection === "activation";
    const allowed = dependencies.requirePreviewAccess(reply, request.headers, scene, projected);
    if (allowed !== true) return allowed;
    if (request.query.projection !== undefined && !projected) return reply.code(400).send({ error: "bad_request", message: "Invalid preview projection" });
    const userId = typeof request.query.userId === "string" ? request.query.userId.trim() : undefined;
    if (!userId) return reply.code(400).send({ error: "bad_request", message: "Choose a player to preview" });
    const member = dependencies.store.state.members.find((candidate) => candidate.campaignId === scene.campaignId
      && candidate.userId === userId && (candidate.role === "player" || (projected && candidate.role === "observer")));
    const campaign = dependencies.store.state.campaigns.find((candidate) => candidate.id === scene.campaignId);
    const user = member && dependencies.store.state.users.find((candidate) => candidate.id === userId);
    if (!campaign || !user || (campaign.organizationId && !dependencies.store.state.organizationMembers.some((candidate) => candidate.organizationId === campaign.organizationId && candidate.userId === userId) && !dependencies.store.state.organizations.some((organization) => organization.id === campaign.organizationId && organization.ownerUserId === userId)) || !dependencies.isActiveUserId(userId) || !dependencies.canReadCampaign(userId, scene.campaignId)) {
      return reply.code(404).send({ error: "not_found", message: "Player preview unavailable" });
    }
    const projection = projected ? activationView(dependencies.store, scene) : undefined;
    const target = projection?.state.scenes.find((candidate) => candidate.id === scene.id) ?? scene;
    if (!dependencies.canReadScene(projection ?? dependencies.store, userId, target)) {
      return reply.code(404).send({ error: "not_found", message: "Player preview unavailable" });
    }
    reply.header("Cache-Control", "no-store");
    return { readOnly: true as const, ...(projected ? { projection: "activation" as const } : {}),
      player: { id: user.id, displayName: user.displayName },
      snapshot: dependencies.snapshot(userId, campaign, scene.id, dependencies.requesterUserId(request.headers), projection) };
  });
}
