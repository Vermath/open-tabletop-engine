import { compendiumEntryForSystem, removeSystemCondition } from "./system-catalog.js";
import { canCampaign } from "./campaign-record-access.js";
import { opaqueHeaderText } from "./route-input.js";
import { cloneRecord } from "./stable-json.js";
import { badRequest, conflict, forbidden, notFound } from "./route-errors.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { DND_5E_SRD_SYSTEM_ID, applyDnd5eSrdAttunement, dnd5eSrdAttunementPrerequisite, dnd5eSrdAttunementState } from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import {
  type ActorEditRoutes,
  type SystemActorParams,
  requireSystemActorEditor,
  staleActorRevision,
  actorChangePayload,
  prepareActorCondition,
  saveActorChange,
} from "./system-actor-changes.js";

export function registerActorConditionRoutes(app: FastifyInstance, dependencies: ActorEditRoutes) {
  const { store } = dependencies;
  app.post<{ Params: SystemActorParams; Body: { conditionId?: string; level?: unknown; expectedUpdatedAt?: unknown; overrideReason?: unknown } }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/conditions",
    async (request, reply) => {
      const editor = requireSystemActorEditor(dependencies, request, reply);
      if ("response" in editor) return editor.response;
      const { actor, userId } = editor;
      const idempotencyKey = opaqueHeaderText(request.headers["idempotency-key"]);
      if (!idempotencyKey) return badRequest(reply, "Applying a condition requires an Idempotency-Key header");
      const body = request.body ?? {};
      if (typeof body.expectedUpdatedAt !== "string" || !body.expectedUpdatedAt.trim()) {
        return badRequest(reply, "Condition expectedUpdatedAt is required");
      }
      if (body.expectedUpdatedAt !== actor.updatedAt) {
        return staleActorRevision(store, reply, editor, body.expectedUpdatedAt);
      }
      const entry = compendiumEntryForSystem(request.params.systemId, body.conditionId ?? "");
      if (!entry || entry.type !== "condition") return notFound(reply, "Condition not found");
      if (body.overrideReason !== undefined && typeof body.overrideReason !== "string")
        return badRequest(reply, "Condition overrideReason must be a string");
      const overrideReason = typeof body.overrideReason === "string" ? body.overrideReason.trim() : "";
      if (body.overrideReason !== undefined && !overrideReason) return badRequest(reply, "Condition overrideReason cannot be empty");
      if (overrideReason && !canCampaign(store, userId, actor.campaignId, "actor.update")) {
        return forbidden(reply, "Only a campaign actor manager can override condition immunity");
      }
      const reviewedUpdatedAt = actor.updatedAt;
      const changedAt = nextRevisionTimestamp(actor.updatedAt);
      const prepared = prepareActorCondition(store, actor, entry.id, changedAt, {
        level: body.level,
        ...(overrideReason ? { overrideReason } : {}),
      });
      if ("error" in prepared) return badRequest(reply, prepared.error);
      actor.data = prepared.data;
      actor.updatedAt = changedAt;
      saveActorChange(dependencies, editor, {
        action: "actor.conditionApplied",
        before: { updatedAt: reviewedUpdatedAt },
        after: { updatedAt: changedAt, conditionId: entry.id, ...(overrideReason ? { overrideReason } : {}) },
      });
      return { entry, ...actorChangePayload(store, editor) };
    },
  );

  app.delete<{ Params: SystemActorParams & { conditionId: string }; Querystring: { expectedUpdatedAt?: string } }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/conditions/:conditionId",
    async (request, reply) => {
      const editor = requireSystemActorEditor(dependencies, request, reply);
      if ("response" in editor) return editor.response;
      const { actor } = editor;
      if (typeof request.query.expectedUpdatedAt !== "string" || !request.query.expectedUpdatedAt.trim()) {
        return badRequest(reply, "Condition expectedUpdatedAt is required");
      }
      if (request.query.expectedUpdatedAt !== actor.updatedAt) {
        return staleActorRevision(store, reply, editor, request.query.expectedUpdatedAt);
      }
      const reviewedUpdatedAt = actor.updatedAt;
      actor.data = removeSystemCondition(actor, request.params.conditionId);
      actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
      saveActorChange(dependencies, editor, {
        action: "actor.conditionRemoved",
        before: { updatedAt: reviewedUpdatedAt, conditionId: request.params.conditionId },
        after: { updatedAt: actor.updatedAt },
      });
      return actorChangePayload(store, editor);
    },
  );

  app.post<{
    Params: SystemActorParams;
    Body: { itemId?: unknown; attuned?: unknown; expectedItemUpdatedAt?: unknown; expectedUpdatedAt?: unknown; overrideReason?: unknown; breakCurse?: unknown };
  }>("/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/attunement", async (request, reply) => {
    const editor = requireSystemActorEditor(dependencies, request, reply);
    if ("response" in editor) return editor.response;
    const { actor, userId, privateDataVisible } = editor;
    if (actor.systemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Attunement is currently available only for the D&D 5.5e SRD system");
    const body = request.body ?? {};
    if (typeof body.itemId !== "string" || !body.itemId.trim()) return badRequest(reply, "Attunement itemId is required");
    if (typeof body.attuned !== "boolean") return badRequest(reply, "Attunement attuned must be true or false");
    if (typeof body.expectedUpdatedAt !== "string" || !body.expectedUpdatedAt.trim())
      return badRequest(reply, "Attunement expectedUpdatedAt is required");
    if (body.overrideReason !== undefined && typeof body.overrideReason !== "string")
      return badRequest(reply, "Attunement overrideReason must be a string");
    if (body.breakCurse !== undefined && typeof body.breakCurse !== "boolean")
      return badRequest(reply, "Attunement breakCurse must be true or false");
    if (body.breakCurse === true && body.attuned) return badRequest(reply, "Breaking a curse is available only while unattuning an item");
    if (body.expectedUpdatedAt !== actor.updatedAt) {
      return staleActorRevision(store, reply, editor, body.expectedUpdatedAt);
    }
    const itemId = body.itemId.trim();
    const item = store.state.items.find(
      (candidate) =>
        candidate.id === itemId &&
        candidate.actorId === actor.id &&
        candidate.campaignId === actor.campaignId &&
        candidate.systemId === actor.systemId,
    );
    if (!item) return badRequest(reply, "Attunement item must exist and belong to this actor");
    if (body.expectedItemUpdatedAt !== undefined && body.expectedItemUpdatedAt !== item.updatedAt) {
      return conflict(reply, "The item changed. Check its latest attunement requirements and try again.");
    }
    const overrideReason = typeof body.overrideReason === "string" ? body.overrideReason.trim() : "";
    if (body.overrideReason !== undefined && !overrideReason) return badRequest(reply, "Attunement overrideReason cannot be empty");
    if (body.breakCurse === true && !overrideReason) return badRequest(reply, "Breaking a cursed attunement requires a documented overrideReason");
    if ((overrideReason || body.breakCurse === true) && !canCampaign(store, userId, actor.campaignId, "actor.update")) {
      return forbidden(
        reply,
        body.breakCurse === true
          ? "Only a campaign actor manager can record a broken curse"
          : "Only a campaign actor manager can override the attunement limit",
      );
    }
    const before = cloneRecord(actor.data);
    const previousUpdatedAt = actor.updatedAt;
    try {
      actor.data = applyDnd5eSrdAttunement(actor, item, body.attuned, {
        items: store.state.items,
        ...(overrideReason ? { overrideReason } : {}),
        ...(body.breakCurse === true ? { breakCurse: true } : {}),
      });
    } catch (error) {
      return badRequest(reply, error instanceof Error ? error.message : "Attunement change failed");
    }
    actor.updatedAt = nextRevisionTimestamp(previousUpdatedAt);
    const attunement = dnd5eSrdAttunementState(actor);
    const prerequisite = dnd5eSrdAttunementPrerequisite(actor, item, store.state.items);
    saveActorChange(dependencies, editor, {
      action: body.attuned ? "actor.itemAttuned" : "actor.itemUnattuned",
      before,
      after: {
        data: cloneRecord(actor.data),
        itemId: item.id,
        attuned: body.attuned,
        attunement,
        ...(overrideReason ? { overrideReason } : {}),
        ...(body.breakCurse === true ? { breakCurse: true } : {}),
      },
    });
    return { ...actorChangePayload(store, editor, item), ...(privateDataVisible ? { attunement, prerequisite } : {}) };
  });
}
