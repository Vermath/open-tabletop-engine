import type { Actor, CampaignMember, PermissionName, Token } from "@open-tabletop/core";
import { canCampaign, canManageSceneSecrets, canReadActorPrivateData, canUpdateActorForUser } from "./campaign-record-access.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import type { StateStore } from "./store.js";

export type RulesTokenVisibility = (store: StateStore, userId: string, campaignId: string, token: Token) => boolean;

const seatPermissions: PermissionName[] = ["campaign.read", "actor.read", "scene.read", "token.read", "dice.roll"];
const reviewPermissions: PermissionName[] = ["actor.readPrivate", "actor.update", "combat.manage", "chat.write", "chat.read"];

export function rulesReviewSeat(store: StateStore, campaignId: string, userId: string) {
  const member = activeCampaignSeat(store.state, campaignId, userId)?.member;
  if (!member || !["owner", "gm", "player"].includes(member.role) ||
      !seatPermissions.every(permission => canCampaign(store, userId, campaignId, permission))) return;
  if (member.role !== "player" && (!canManageSceneSecrets(store, userId, campaignId) ||
      !reviewPermissions.every(permission => canCampaign(store, userId, campaignId, permission)))) return;
  return member;
}

export function mayProposeRuleAction(store: StateStore, seat: CampaignMember, actor: Actor) {
  return (seat.role !== "player" || actor.ownerUserId === seat.userId) &&
    canReadActorPrivateData(store, seat.userId, seat.campaignId, actor) && canUpdateActorForUser(store, seat.userId, actor);
}
