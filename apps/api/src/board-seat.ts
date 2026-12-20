import type { Scene, Token } from "@open-tabletop/core";
import { canCampaign, canReadSceneRecord } from "./campaign-record-access.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import type { StateStore } from "./store.js";

/** A player can act only on their current floor, with current campaign
 * membership and effective permission to read and move pieces there. */
export function boardPlayerSeat(store: StateStore, userId: string, scene: Scene) {
  const seat = activeCampaignSeat(store.state, scene.campaignId, userId);
  if (seat?.member.role !== "player" || !canReadSceneRecord(store, userId, scene) || !canCampaign(store, userId, scene.campaignId, "token.read") ||
      !canCampaign(store, userId, scene.campaignId, "token.move")) return;
  return seat.member;
}

export function isTokenOwnedByUser(store: StateStore, userId: string, token: Token): boolean {
  return Boolean(token.ownerUserIds?.includes(userId) || (token.actorId && store.state.actors.some((actor) => actor.id === token.actorId && actor.ownerUserId === userId)));
}
