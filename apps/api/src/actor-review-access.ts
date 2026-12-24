import { DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import type { Actor, Combat, DiceRoll, DndRulesMutationUndoResult } from "@open-tabletop/core";
import type { FastifyRequest } from "fastify";
import { canCampaign, canReadActorPrivateData, canReadStoredDiceRoll, canUpdateActorForUser, itemPayloadForUser, redactedActorPayload, redactedItemPayload } from "./campaign-record-access.js";
import { isRecord } from "./route-input.js";
import type { StateStore } from "./store.js";
import { campaignActorsById, findSystemActor } from "./system-actor-access.js";

const actorPrefix = "/api/v1/campaigns/:campaignId/systems/:systemId/actors/:actorId/";
const privateReviews = new Set(["rules-preview", "typed-damage/apply", "combat-vitals", "spell-preparation/preview", "spell-preparation/apply", "advance", "rest"]);

export function readableActorRoll(store: StateStore, userId: string, campaignId: string, actorId: string, rollId: string): DiceRoll | undefined {
  const roll = store.state.rolls.find((row) => row.id === rollId && row.campaignId === campaignId && row.actorId === actorId);
  return roll && canCampaign(store, userId, campaignId, "chat.read") && canReadStoredDiceRoll(store, userId, roll) ? roll : undefined;
}

// Preview dice have no stored IDs. A committed action may have several.
// Tactical Mind also repeats the total of the earlier failed check.
function actorRollReplayDenial(store: StateStore, userId: string, actor: Actor, receipt: unknown) {
  const unavailable = "The roll is no longer available to this reader";
  if (!isRecord(receipt)) return unavailable;
  const { campaignId, id: actorId } = actor;
  const resolution = isRecord(receipt.resolution) ? receipt.resolution : undefined;
  const rolls = Array.isArray(receipt.rolls) ? receipt.rolls : [receipt.roll];
  const ids = new Set<string>();
  for (const roll of rolls) if (isRecord(roll) && typeof roll.id === "string") ids.add(roll.id);
  const tacticalMind = resolution?.tacticalMind;
  if (isRecord(tacticalMind) && typeof tacticalMind.failedCheckRollId === "string") {
    if (!canUpdateActorForUser(store, userId, actor)) return "Missing permission: actor.update";
    ids.add(tacticalMind.failedCheckRollId);
  }
  for (const id of ids) if (!readableActorRoll(store, userId, campaignId, actorId, id)) return unavailable;

  // A receipt with another character's private changes must remain readable
  // by the caller. Already redacted targets carry no private sheets.
  const targets = new Set<string>();
  for (const row of Array.isArray(receipt.updatedActors) ? receipt.updatedActors : []) {
    if (isRecord(row) && typeof row.id === "string" && !row.redacted) targets.add(row.id);
  }
  for (const row of Array.isArray(resolution?.actorUpdates) ? resolution.actorUpdates : []) {
    if (isRecord(row) && typeof row.actorId === "string" &&
        [row.before, row.after].some((data) => isRecord(data) && Object.keys(data).length)) targets.add(row.actorId);
  }
  targets.delete(actorId);
  if (!targets.size) return;
  const current = campaignActorsById(store.state.actors, campaignId, targets);
  if (current.size !== targets.size || [...current.values()].some((row) => !canReadActorPrivateData(store, userId, campaignId, row))) {
    return "Missing permission: actor.readPrivate";
  }
}

/** Ownership and per-actor grants can change while the seat's campaign grants stay the same. */
export function actorReviewReplayDenial(store: StateStore, request: FastifyRequest, userId: string, responseBody: string): string | undefined {
  const path = request.routeOptions.url;
  if (path === "/api/v1/actors/:actorId" && request.method === "PATCH" && isRecord(request.body) && request.body.endPotionEffect) {
    const receipt: unknown = JSON.parse(responseBody);
    const actor = isRecord(receipt) && store.state.actors.find(row => row.id === receipt.id && row.campaignId === receipt.campaignId);
    if (!actor || !canUpdateActorForUser(store, userId, actor) || !canReadActorPrivateData(store, userId, actor.campaignId, actor)) {
      return "This potion receipt is no longer available to this seat.";
    }
    return;
  }
  if (!path?.startsWith(actorPrefix)) return;
  const operation = path.slice(actorPrefix.length);
  const { params, body } = request;
  if (!isRecord(params)) return;
  const { actorId, campaignId, systemId } = params;
  if (operation === "duplicate" || operation === "advancement/undo") {
    const denied = "Missing permission: actor.readPrivate";
    if (typeof actorId !== "string" || typeof campaignId !== "string" || typeof systemId !== "string") return denied;
    const permission = operation === "duplicate" ? "actor.create" : "actor.update";
    if (!canCampaign(store, userId, campaignId, "actor.read") || !canCampaign(store, userId, campaignId, permission)) return denied;
    const receipt: unknown = JSON.parse(responseBody);
    if (!isRecord(receipt) || typeof receipt.actorId !== "string") return denied;
    for (const id of new Set([actorId, receipt.actorId])) {
      const actor = findSystemActor(store, campaignId, systemId, id);
      if (!actor || !canReadActorPrivateData(store, userId, campaignId, actor)) return denied;
    }
    return;
  }
  if (operation !== "roll" && (!privateReviews.has(operation) || systemId !== DND_5E_SRD_SYSTEM_ID)) return;
  if (typeof actorId !== "string" || typeof campaignId !== "string" || typeof systemId !== "string") return "Missing permission: actor.readPrivate";
  if (operation === "roll") {
    const actor = findSystemActor(store, campaignId, systemId, actorId);
    if (!actor || !canReadActorPrivateData(store, userId, campaignId, actor)) return "Missing permission: actor.readPrivate";
    return actorRollReplayDenial(store, userId, actor, JSON.parse(responseBody));
  }
  if (!isRecord(body)) return "Missing permission: actor.readPrivate";

  // Idempotency has already matched the request body. Damage previews include
  // both targeting forms. A committed batch includes the exact target revisions.
  const actorIds = new Set([actorId]);
  if (operation === "rules-preview" && body.operation === "typed-damage") {
    if (Array.isArray(body.targetActorIds)) {
      for (const id of body.targetActorIds) if (typeof id === "string") actorIds.add(id.trim());
    }
    if (Array.isArray(body.targetDamages)) {
      for (const entry of body.targetDamages) if (isRecord(entry) && typeof entry.actorId === "string") actorIds.add(entry.actorId.trim());
    }
  } else if (operation === "typed-damage/apply" && isRecord(body.expectedActorUpdatedAt)) {
    for (const id of Object.keys(body.expectedActorUpdatedAt)) actorIds.add(id);
  }
  const write = operation !== "rules-preview" || body.prepare === true;
  const actors = campaignActorsById(store.state.actors, campaignId, actorIds);
  if (actors.size !== actorIds.size) return "Missing permission: actor.readPrivate";
  for (const actor of actors.values()) {
    if (actor.systemId !== systemId || !canReadActorPrivateData(store, userId, campaignId, actor)) return "Missing permission: actor.readPrivate";
    if (write && !canUpdateActorForUser(store, userId, actor)) return "Missing permission: actor.update";
  }
}

/** Undo restores exact server-owned data. Its receipt includes the same data
 * twice, as the restored rows and inside the mutation history. Project both
 * from the same visible rows, checking current shares even on a retry. */
export function dndUndoPayloadForUser(
  store: StateStore,
  userId: string,
  result: DndRulesMutationUndoResult,
  projectCombat: (store: StateStore, userId: string, combat: Combat) => Combat,
): DndRulesMutationUndoResult {
  // What was on the target and who an area caught are private to the GM.
  const { spentRiders: _riders, zoneContacts: _contacts, ...mutation } = result.mutation;
  const { campaignId, roots } = mutation;
  const sheets = campaignActorsById(store.state.actors, campaignId, new Set(result.actors.map((actor) => actor.id)));
  const actors = result.actors.map((actor) => {
    const current = sheets.get(actor.id);
    return current && canReadActorPrivateData(store, userId, campaignId, current) ? actor : redactedActorPayload(actor);
  });
  const owners = new Map<string, string>();
  if (result.items.length) {
    for (const item of store.state.items) {
      if (item.campaignId === campaignId && item.actorId) owners.set(item.id, item.actorId);
    }
  }
  const items = result.items.map((item) => {
    const ownerId = owners.get(item.id);
    if (!ownerId) return redactedItemPayload(item);
    return itemPayloadForUser(store, userId, item, ownerId === item.actorId ? [ownerId] : [item.actorId, ownerId]);
  });
  const sheetsById = new Map(actors.map((actor) => [actor.id, actor.data]));
  const itemsById = new Map(items.map((item) => [item.id, item.data]));
  return {
    undone: true,
    actors,
    items,
    ...(result.combat ? { combat: projectCombat(store, userId, result.combat) } : {}),
    mutation: {
      ...mutation,
      roots: {
        actors: roots.actors.map((root) => ({ ...root, before: { ...root.before, data: sheetsById.get(root.actorId) ?? {} } })),
        items: roots.items.map((root) => ({ ...root, before: { ...root.before, data: itemsById.get(root.itemId) ?? {} } })),
        ...(roots.combat ? { combat: { ...roots.combat, before: projectCombat(store, userId, roots.combat.before) } } : {}),
      },
    },
  };
}
