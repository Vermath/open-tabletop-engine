import type { Scene, Token } from "@open-tabletop/core";
import { canCampaign, canReadSceneRecord } from "./campaign-record-access.js";
import type { StateStore } from "./store.js";

/** A player can act only on their current floor, with current campaign
 * membership and effective permission to read and move pieces there. */
export function boardPlayerSeat(store: StateStore, userId: string, scene: Scene) {
  const seat = store.state.members.find((member) => member.campaignId === scene.campaignId && member.userId === userId && member.role === "player");
  if (!seat || !store.state.users.some((user) => user.id === userId && !user.disabledAt) ||
      !canReadSceneRecord(store, userId, scene) || !canCampaign(store, userId, scene.campaignId, "token.read") ||
      !canCampaign(store, userId, scene.campaignId, "token.move")) return;
  // An approval can arrive after the original seat lost workspace access.
  const org = store.state.campaigns.find((row) => row.id === scene.campaignId)?.organizationId;
  if (org && !store.state.organizationMembers.some((row) => row.organizationId === org && row.userId === userId) &&
      !store.state.organizations.some((row) => row.id === org && row.ownerUserId === userId)) return;
  return seat;
}

export function isTokenOwnedByUser(store: StateStore, userId: string, token: Token): boolean {
  return Boolean(token.ownerUserIds?.includes(userId) || (token.actorId && store.state.actors.some((actor) => actor.id === token.actorId && actor.ownerUserId === userId)));
}
