import type { PartyRest, PartyRestParticipant, StoredPartyRest, StoredPartyRestParticipant } from "@open-tabletop/api-contracts";
import type { Actor } from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import type { FastifyRequest } from "fastify";
import { availableRestHitDice } from "./actor-advancement.js";
import { potionTrackerRevision } from "./potion-tracker.js";
import { canCampaign, canReadActorPrivateData, canUpdateActorForUser } from "./campaign-record-access.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import { isRecord } from "./route-input.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

export function partyRestSeat(store: StateStore, campaignId: string, userId: string) {
  const member = activeCampaignSeat(store.state, campaignId, userId)?.member;
  if (!member || !canCampaign(store, userId, campaignId, "campaign.read") ||
      !canCampaign(store, userId, campaignId, "actor.read")) return;
  const manager = ["owner", "gm", "assistant_gm"].includes(member.role) &&
    canCampaign(store, userId, campaignId, "combat.manage") && canCampaign(store, userId, campaignId, "actor.readPrivate") &&
    canCampaign(store, userId, campaignId, "actor.update");
  if (!manager && (member.role !== "player" || !canCampaign(store, userId, campaignId, "actor.updateOwned"))) return;
  return { member, manager, canRoll: canCampaign(store, userId, campaignId, "dice.roll") };
}

export type RestSeat = NonNullable<ReturnType<typeof partyRestSeat>>;

export function partyCharacter(store: StateStore, campaignId: string, actorId: string) {
  return store.state.actors.find(actor => actor.id === actorId && actor.campaignId === campaignId &&
    actor.type === "character" && actor.systemId === DND_5E_SRD_SYSTEM_ID);
}

/** Invites belong to a specific character and seat, including when the owner is offline. */
export function partyRestBinding(store: StateStore, actor: Actor) {
  const owner = actor.ownerUserId ? partyRestSeat(store, actor.campaignId, actor.ownerUserId) : undefined;
  const trackerRevision = potionTrackerRevision(store, actor);
  const binding = hashStableJson([actor.campaignId, actor.id, actor.createdAt, actor.updatedAt, actor.ownerUserId,
    owner && [owner.member.id, owner.member.role, owner.member.createdAt, owner.canRoll], ...(trackerRevision ? [trackerRevision] : [])]);
  return { binding, owner };
}

export function canChooseRest(store: StateStore, seat: RestSeat, actor: Actor) {
  const { userId } = seat.member;
  // The GM may make personal choices only for unowned or their own characters.
  return (actor.ownerUserId ? actor.ownerUserId === userId : seat.manager) &&
    canReadActorPrivateData(store, userId, actor.campaignId, actor) && canUpdateActorForUser(store, userId, actor);
}

function visibleParticipant(store: StateStore, seat: RestSeat, rest: StoredPartyRest, row: StoredPartyRestParticipant): PartyRestParticipant[] {
  const { actorId, expectedActorUpdatedAt, updatedAt } = row;
  const actor = partyCharacter(store, rest.campaignId, actorId);
  const current = actor && partyRestBinding(store, actor);
  if (!actor || !current || current.binding !== row.binding) {
    return seat.manager ? [{ actorId, expectedActorUpdatedAt, updatedAt, stale: true }] : [];
  }
  const personal = canChooseRest(store, seat, actor);
  if (!seat.manager && !personal) return [];
  const inviting = rest.phase === "inviting";
  return [{
    actorId, expectedActorUpdatedAt, updatedAt,
    ...(inviting && personal && { canChoose: true, pools: availableRestHitDice(actor) }),
    ...(inviting && current.owner && !row.choice && { awaitingOwner: true }),
    ...(row.choice && { choice: row.choice }), ...(row.recovery && { recovery: row.recovery }),
  }];
}

export function partyRestForUser(store: StateStore, campaignId: string, userId: string): PartyRest | undefined {
  const rest = store.state.partyRests.find(plan => plan.campaignId === campaignId);
  if (!rest) return;
  const seat = partyRestSeat(store, campaignId, userId);
  if (!seat || (!seat.manager && rest.phase !== "inviting")) return;
  const participants = rest.participants.flatMap(row => visibleParticipant(store, seat, rest, row));
  if (!seat.manager && !participants.length) return;
  const { id, phase, restType, appliedCount } = rest;
  // Other players' replies do not change this seat's revision or reveal their presence.
  const updatedAt = seat.manager ? rest.updatedAt : participants.reduce((at, row) => at < row.updatedAt ? row.updatedAt : at, rest.createdAt);
  return { id, phase, restType, updatedAt, participants, ...(seat.manager && appliedCount && { appliedCount }) };
}

export function partyRestReplayAllowed(store: StateStore, request: FastifyRequest, userId: string) {
  if (request.routeOptions.url !== "/api/v1/campaigns/:campaignId/party-rest") return true;
  if (!isRecord(request.params) || typeof request.params.campaignId !== "string" || !isRecord(request.body)) return false;
  const { campaignId } = request.params;
  const seat = partyRestSeat(store, campaignId, userId);
  if (!seat) return false;
  if (request.body.action !== "choose") return seat.manager;
  const actor = typeof request.body.actorId === "string" && partyCharacter(store, campaignId, request.body.actorId);
  return !!actor && canChooseRest(store, seat, actor);
}
