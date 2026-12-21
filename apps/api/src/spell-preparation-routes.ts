import { findSystemActor } from "./system-actor-access.js";
import { canReadActorPrivateData, canUpdateActorForUser, actorPayloadForUser } from "./campaign-record-access.js";
import { isStringRecord, isRecord, opaqueHeaderText } from "./route-input.js";
import { cloneRecord } from "./stable-json.js";
import { badRequest, forbidden, notFound, conflict } from "./route-errors.js";
import { ownedItemRevisionMismatch } from "./resource-revision.js";
import {
  createEvent,
  type Item,
  type Dnd5eSrdSpellPreparationApplyRequest,
  type Dnd5eSrdSpellPreparationMutationResult,
  type Dnd5eSrdSpellPreparationPreviewRequest,
  type Dnd5eSrdSpellPreparationPreviewResponse,
} from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdPreparedSpellLists } from "@open-tabletop/system-sdk";
import { planSpellPreparation } from "./prepare-class-spells.js";
import type { FastifyInstance, FastifyReply } from "fastify";
import type { StateStore } from "./store.js";
import { actorSpellItems, spellCompendiumId, nextSpellRevision } from "./actor-spells.js";
import {
  saveActorChange,
  staleActorRevision,
  type ActorMutation,
  type ReviewedActorRoutes,
  type SystemActorParams,
} from "./system-actor-changes.js";

function verifySpellRevisions(
  store: StateStore,
  access: ActorMutation,
  body: Dnd5eSrdSpellPreparationPreviewRequest | Dnd5eSrdSpellPreparationApplyRequest,
  phase: "preview" | "apply",
  reply: FastifyReply,
): { spellItems: Item[] } | { response: FastifyReply } {
  if (typeof body.expectedActorUpdatedAt !== "string" || !body.expectedActorUpdatedAt.trim() || !isStringRecord(body.expectedItemUpdatedAt)) {
    return { response: badRequest(reply, "Actor and spell item revisions are required") };
  }
  if (body.expectedActorUpdatedAt !== access.actor.updatedAt) {
    return { response: staleActorRevision(store, reply, access, body.expectedActorUpdatedAt) };
  }
  const spellItems = actorSpellItems(store, access.actor);
  const mismatch = ownedItemRevisionMismatch(spellItems, body.expectedItemUpdatedAt);
  if (!mismatch) return { spellItems };
  const timing =
    phase === "preview" ? "the preparation preview. Reload and preview again." : "spell preparation was applied. Reload and preview again.";
  return {
    response: reply.code(409).send({
      error: "conflict",
      code: "stale_write",
      message: mismatch.name + " changed before " + timing,
      resourceType: "item",
      resourceId: mismatch.id,
      expectedUpdatedAt: body.expectedItemUpdatedAt[mismatch.id],
      currentUpdatedAt: mismatch.updatedAt,
    }),
  };
}

export function registerSpellPreparationRoutes(app: FastifyInstance, dependencies: ReviewedActorRoutes) {
  const { store, broadcast, requireUser, readPreparedPreview } = dependencies;

  function spellEditor(params: SystemActorParams, userId: string, reply: FastifyReply): ActorMutation | { response: FastifyReply } {
    const actor = findSystemActor(store, params.campaignId, params.systemId, params.actorId);
    if (!actor || actor.systemId !== DND_5E_SRD_SYSTEM_ID || actor.type.toLocaleLowerCase() !== "character") {
      return { response: notFound(reply, "D&D character not found") };
    }
    if (!canUpdateActorForUser(store, userId, actor)) return { response: forbidden(reply, "Missing permission: actor.update") };
    if (!canReadActorPrivateData(store, userId, actor.campaignId, actor)) {
      return { response: forbidden(reply, "Missing permission: actor.readPrivate") };
    }
    return { actor, userId };
  }

  app.post<{ Params: SystemActorParams; Body: Dnd5eSrdSpellPreparationPreviewRequest }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/spell-preparation/preview",
    async (request, reply) => {
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      const idempotencyKey = opaqueHeaderText(request.headers["idempotency-key"]);
      if (!idempotencyKey) return badRequest(reply, "Spell-preparation previews require an Idempotency-Key header");
      const access = spellEditor(request.params, userId, reply);
      if ("response" in access) return access.response;
      const { actor } = access;
      const body = request.body;
      if (!body || !Array.isArray(body.selectedSpellIds) || body.selectedSpellIds.some((itemId) => typeof itemId !== "string" || !itemId.trim())) {
        return badRequest(reply, "selectedSpellIds must be an array of non-empty actor-owned item IDs");
      }
      if (body.timing !== "long-rest" && body.timing !== "class-level") {
        return badRequest(reply, "Spell-preparation timing must be long-rest or class-level");
      }
      const verified = verifySpellRevisions(store, access, body, "preview", reply);
      if ("response" in verified) return verified.response;
      const { spellItems } = verified;
      const prepared = planSpellPreparation(store, actor, spellItems, body);
      if ("error" in prepared) return badRequest(reply, prepared.error);
      return {
        ...prepared.plan,
        preparedPreviewKey: idempotencyKey,
        actorUpdatedAt: actor.updatedAt,
        itemUpdatedAt: Object.fromEntries(spellItems.map((item) => [item.id, item.updatedAt])),
      } satisfies Dnd5eSrdSpellPreparationPreviewResponse;
    },
  );

  app.post<{ Params: SystemActorParams; Body: Dnd5eSrdSpellPreparationApplyRequest }>(
    "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/spell-preparation/apply",
    async (request, reply) => {
      const userId = requireUser(store, reply, request.headers);
      if (typeof userId !== "string") return userId;
      if (!opaqueHeaderText(request.headers["idempotency-key"]))
        return badRequest(reply, "Applying spell preparation requires an Idempotency-Key header");
      const access = spellEditor(request.params, userId, reply);
      if ("response" in access) return access.response;
      const { actor } = access;
      const body = request.body;
      if (!body || typeof body.preparedPreviewKey !== "string" || !body.preparedPreviewKey.trim()) {
        return badRequest(reply, "preparedPreviewKey must identify a ready spell-preparation preview");
      }
      if ("newClassSpells" in body || "selectedSpellIds" in body) {
        return badRequest(reply, "Choose spells during the preparation preview.");
      }
      const verified = verifySpellRevisions(store, access, body, "apply", reply);
      if ("response" in verified) return verified.response;
      const { spellItems } = verified;

      const previewPath = `/api/v1/campaigns/${request.params.campaignId}/systems/${request.params.systemId}/actors/${request.params.actorId}/spell-preparation/preview`;
      const reviewed = readPreparedPreview(store, request.headers, { userId, key: body.preparedPreviewKey, path: previewPath });
      if ("reason" in reviewed) return conflict(reply, `Spell-preparation preview is ${reviewed.reason}; preview the changes again`);
      const storedPreview = reviewed.value;
      if (
        !isRecord(storedPreview) ||
        storedPreview.status !== "ready" ||
        storedPreview.actorId !== actor.id ||
        storedPreview.preparedPreviewKey !== body.preparedPreviewKey ||
        (storedPreview.timing !== "long-rest" && storedPreview.timing !== "class-level") ||
        !Array.isArray(storedPreview.selectedSpellIds) ||
        !Array.isArray(storedPreview.changes) ||
        storedPreview.selectedSpellIds.some((itemId) => typeof itemId !== "string") ||
        typeof storedPreview.actorUpdatedAt !== "string" ||
        !isStringRecord(storedPreview.itemUpdatedAt)
      ) {
        return conflict(reply, "Spell preparation is not ready to apply; preview the changes again");
      }
      if (storedPreview.actorUpdatedAt !== body.expectedActorUpdatedAt || ownedItemRevisionMismatch(spellItems, storedPreview.itemUpdatedAt)) {
        return conflict(reply, "Spell-preparation revisions no longer match the reviewed preview; preview the changes again");
      }

      const prepared = planSpellPreparation(store, actor, spellItems, {
        selectedSpellIds: storedPreview.selectedSpellIds as string[],
        timing: storedPreview.timing,
      }, storedPreview.changes);
      if ("error" in prepared) return conflict(reply, prepared.error);
      const { plan, additions } = prepared;
      if (plan.status !== "ready") return conflict(reply, "Spell preparation is no longer rules-ready; preview the changes again");

      // The active class list can differ from a stored future lineage grant.
      const previous = new Set(plan.selectedSpellIds);
      for (const change of plan.changes) {
        if (change.fromPrepared) previous.add(change.itemId);
        else previous.delete(change.itemId);
      }
      const beforePreparedSpells = [...previous].sort();
      const changedAt = nextSpellRevision(actor, spellItems);
      if (additions.length) {
        for (const item of additions) item.createdAt = changedAt;
        spellItems.push(...additions);
        store.state.items.push(...additions);
      }
      const changeByItemId = new Map(plan.changes.map((change) => [change.itemId, change]));
      const spellById = new Map<string, Item>();
      for (const item of spellItems) {
        if (!spellById.has(item.id)) spellById.set(item.id, item);
        const change = changeByItemId.get(item.id);
        if (!change) continue;
        item.data = { ...structuredClone(item.data), prepared: item.data.alwaysPrepared === true || change.toPrepared };
        item.updatedAt = changedAt;
      }
      const selected = plan.selectedSpellIds.flatMap((itemId) => spellById.get(itemId) ?? []);
      const selectedCompendiumIds = selected.flatMap((item) => {
        const entryId = spellCompendiumId(item);
        return entryId ? [entryId] : [];
      });
      actor.data = {
        ...structuredClone(actor.data),
        spellcasting: {
          ...(isRecord(actor.data.spellcasting) ? cloneRecord(actor.data.spellcasting) : {}),
          preparedSpells: [...new Set(selectedCompendiumIds)],
          preparedSpellsByClass: dnd5eSrdPreparedSpellLists(actor, selected),
          lastPreparation: { timing: plan.timing, appliedAt: changedAt, appliedByUserId: userId },
        },
      };
      actor.updatedAt = changedAt;
      saveActorChange(dependencies, access, {
        action: "system.actor.spellPreparationApplied",
        before: { preparedSpellIds: beforePreparedSpells },
        after: {
          preparedSpellIds: [...plan.selectedSpellIds],
          timing: plan.timing,
          capacity: plan.capacity,
          changes: plan.changes.map((change) => ({ itemId: change.itemId, fromPrepared: change.fromPrepared, toPrepared: change.toPrepared })),
        },
      });
      for (const change of plan.changes) {
        const item = spellById.get(change.itemId);
        if (item)
          broadcast(createEvent({ campaignId: item.campaignId, type: change.grant ? "item.created" : "item.updated", actorUserId: userId, targetId: item.id, payload: item }));
      }
      return {
        applied: true,
        actor: actorPayloadForUser(store, userId, actor),
        items: spellItems.map((item) => structuredClone(item)),
        plan,
      } satisfies Dnd5eSrdSpellPreparationMutationResult;
    },
  );
}
