import type { CampaignMember, OpportunityAttack, StoredOpportunityAttack } from "@open-tabletop/core";
import { canCampaign, canReadSceneRecord } from "./campaign-record-access.js";
import { mayProposeRuleAction, rulesReviewSeat, type RulesTokenVisibility } from "./rules-review-seat.js";
import type { StateStore } from "./store.js";

export function opportunitySeat(store: StateStore, campaignId: string, userId: string) {
  return canCampaign(store, userId, campaignId, "token.move") ? rulesReviewSeat(store, campaignId, userId) : undefined;
}

export function ownsOpportunity(member: CampaignMember, entry: StoredOpportunityAttack) {
  return entry.authorId === member.userId && entry.memberId === member.id && entry.memberRevision === member.updatedAt;
}

export function liveOpportunity(entry: StoredOpportunityAttack) {
  return Date.parse(entry.createdAt) + 30 * 60_000 > Date.now();
}

/** A player's own handle must not reveal whether a hidden creature is
 * nearby. Even the time of the GM's roll stays private. */
export function opportunitiesForUser(
  store: StateStore, campaignId: string, userId: string, visible: RulesTokenVisibility,
): OpportunityAttack[] {
  const pending = store.state.opportunityAttacks.filter(row => row.campaignId === campaignId && liveOpportunity(row));
  if (!pending.length) return [];
  const seat = opportunitySeat(store, campaignId, userId);
  if (!seat) return [];
  const entries: OpportunityAttack[] = [];
  for (const row of pending) {
    const { id, sceneId, moverTokenId, createdAt, updatedAt, review } = row;
    const mine = ownsOpportunity(seat, row);
    const visibleFields = { id, campaignId, sceneId, moverTokenId, createdAt };
    if (seat.role !== "player") {
      entries.push({ ...visibleFields, updatedAt, review, ...(mine && { mine: true }) });
      continue;
    }
    if (!mine) continue;
    const scene = store.state.scenes.find(s => s.id === sceneId && s.campaignId === campaignId);
    const token = store.state.tokens.find(t => t.sceneId === sceneId && t.id === moverTokenId);
    const actor = store.state.actors.find(a => a.campaignId === campaignId && a.id === token?.actorId);
    if (scene && token && actor && canReadSceneRecord(store, userId, scene) && mayProposeRuleAction(store, seat, actor)
        && visible(store, userId, campaignId, token)) entries.push({ ...visibleFields, mine: true, updatedAt: createdAt });
  }
  return entries;
}
