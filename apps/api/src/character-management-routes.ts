import type { DuplicateCharacter, UndoCharacterAdvancement } from "@open-tabletop/api-contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { actorItems, canReadActorPrivateData } from "./campaign-record-access.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { duplicateCharacter, previewCharacterDuplicate } from "./character-duplicate.js";
import { characterHistory, undoAdvancement } from "./character-history.js";
import { creationIdentity } from "./creation-identity.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { findSystemActor } from "./system-actor-access.js";
import type { SystemActorParams } from "./system-actor-changes.js";

export function registerCharacterManagementRoutes(app: FastifyInstance, deps: AuthenticatedCampaignRoutes) {
  const { store, requireUser, requireCampaignPermission } = deps;
  function access(
    { params, headers }: Pick<FastifyRequest<{ Params: SystemActorParams }>, "params" | "headers">, reply: FastifyReply,
    permission?: "actor.create" | "actor.update",
  ) {
    const { campaignId, systemId, actorId } = params;
    const userId = requireUser(store, reply, headers);
    if (typeof userId !== "string") return { response: userId };
    const allowed = requireCampaignPermission(store, reply, headers, campaignId, "actor.read");
    if (allowed !== true) return { response: allowed };
    if (permission) {
      const write = requireCampaignPermission(store, reply, headers, campaignId, permission);
      if (write !== true) return { response: write };
    }
    const actor = findSystemActor(store, campaignId, systemId, actorId);
    if (!actor) return { response: notFound(reply, "System actor not found") };
    if (!canReadActorPrivateData(store, userId, campaignId, actor)) return { response: forbidden(reply, "Missing permission: actor.readPrivate") };
    if (permission === "actor.create" && actor.type !== "character") return { response: badRequest(reply, "Choose a player character to copy.") };
    reply.header("Cache-Control", "private, no-store");
    return { actor, userId };
  }

  app.get<{ Params: SystemActorParams }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/advancement/history", async (request, reply) => {
      const editor = access(request, reply);
      if ("response" in editor) return editor.response;
      return characterHistory(store, editor);
    },
  );

  app.post<{ Params: SystemActorParams; Body: UndoCharacterAdvancement }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/advancement/undo", async (request, reply) => {
      const editor = access(request, reply, "actor.update");
      if ("response" in editor) return editor.response;
      if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Advancement undo requires an Idempotency-Key header.");
      if (!isRecord(request.body) || Object.keys(request.body).length !== 2 ||
          !normalizeNonEmptyString(request.body.entryId) || !normalizeNonEmptyString(request.body.expectedUpdatedAt)) {
        return badRequest(reply, "Use the exact advancement and sheet revision from history.");
      }
      const result = undoAdvancement(deps, editor, request.body);
      return result.receipt ?? conflict(reply, result.error);
    },
  );

  app.get<{ Params: SystemActorParams }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/duplicate", async (request, reply) => {
      const editor = access(request, reply, "actor.create");
      if ("response" in editor) return editor.response;
      const result = previewCharacterDuplicate(store, editor.actor);
      return result.preview ?? conflict(reply, result.error);
    },
  );

  app.post<{ Params: SystemActorParams; Body: DuplicateCharacter }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/duplicate", async (request, reply) => {
      const editor = access(request, reply, "actor.create");
      if ("response" in editor) return editor.response;
      const { userId, actor } = editor;
      const key = opaqueHeaderText(request.headers["idempotency-key"]);
      if (!key) return badRequest(reply, "Duplicating a character requires an Idempotency-Key header.");
      const name = normalizeNonEmptyString(request.body?.name);
      if (!isRecord(request.body) || Object.keys(request.body).length !== 3 || !name || name.length > 120 ||
        /[\u0000-\u001f\u007f]/u.test(name) || !normalizeNonEmptyString(request.body.expectedUpdatedAt) ||
        !normalizeNonEmptyString(request.body.reviewHash)) {
        return badRequest(reply, "Choose a new name up to 120 characters and review the current sheet.");
      }
      const { prefix, id } = creationIdentity("act", actor.campaignId, userId, key, ["duplicate", actor.id, actor.systemId, request.body]);
      const previous = store.state.actors.find((row) => row.campaignId === actor.campaignId && row.id.startsWith(prefix));
      if (previous) {
        if (previous.id !== id || previous.systemId !== actor.systemId) return conflict(reply, "That request key belongs to a different character.");
        if (!canReadActorPrivateData(store, userId, actor.campaignId, previous)) return forbidden(reply, "Missing permission: actor.readPrivate");
        return reply.header("Idempotency-Replayed", "true").code(201).send({
          actorId: id, updatedAt: previous.updatedAt, itemCount: actorItems(store, previous).length,
        });
      }
      const result = previewCharacterDuplicate(store, actor);
      if (!result.preview) return conflict(reply, result.error);
      if (actor.updatedAt !== request.body.expectedUpdatedAt || result.preview.reviewHash !== request.body.reviewHash) {
        return conflict(reply, "The source sheet or its items changed. Review the copy again.");
      }
      if (store.state.actors.some((row) => row.campaignId === actor.campaignId && row.name.trim().toLowerCase() === name.toLowerCase())) {
        return conflict(reply, "That name is already in this campaign. Choose a different name.");
      }
      return reply.code(201).send(duplicateCharacter(deps, userId, actor, result.items, id, name));
    },
  );
}
