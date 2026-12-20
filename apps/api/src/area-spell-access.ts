import type { AreaSpell, CampaignMember, StoredAreaSpell } from "@open-tabletop/core";
import { canReadSceneRecord } from "./campaign-record-access.js";
import { rulesReviewSeat as areaSpellSeat, mayProposeRuleAction as mayProposeSpell, type RulesTokenVisibility } from "./rules-review-seat.js";
import type { StateStore } from "./store.js";

export { areaSpellSeat, mayProposeSpell };
export type SpellVisibility = RulesTokenVisibility;
export type InvitedSeat = StoredAreaSpell["invitedSeats"][number];

export function ownsSpell(seat: CampaignMember, pending: StoredAreaSpell) {
  return pending.authorId === seat.userId && pending.memberId === seat.id && pending.memberRevision === seat.updatedAt;
}

export function liveSpell(pending: StoredAreaSpell, now = Date.now()) {
  return Date.parse(pending.createdAt) + 30 * 60_000 > now;
}

/** Do not hand a successor owner, rejoined seat or a player on a different
 * floor an earlier request, even while the GM is reviewing the reaction. */
export function areaSpellsForUser(store: StateStore, campaignId: string, userId: string, visible: SpellVisibility): AreaSpell[] {
  const pending = store.state.areaSpells.filter(entry => entry.campaignId === campaignId && liveSpell(entry));
  if (!pending.length) return [];
  const seat = areaSpellSeat(store, campaignId, userId);
  if (!seat) return [];
  const result: AreaSpell[] = [];
  for (const entry of pending) {
    const { id, stage, createdAt, updatedAt, spellName, review } = entry;
    const base = { id, campaignId, createdAt, updatedAt, stage };
    const mine = ownsSpell(seat, entry);
    if (seat.role !== "player") {
      result.push({ ...base, spellName, review, ...(mine && { mine: true }) });
      continue;
    }
    const { aim } = review;
    const scene = store.state.scenes.find(row => row.campaignId === campaignId && row.id === aim.sceneId);
    if (!scene || !canReadSceneRecord(store, userId, scene)) continue;
    const caster = store.state.tokens.find(row => row.id === aim.casterTokenId && row.sceneId === scene.id && row.actorId === review.casterId);
    if (!caster || !visible(store, userId, campaignId, caster)) continue;
    // A single seat can have two different characters in a cast. Show its
    // own request and any independent invitations in the same review.
    const author = mine && store.state.actors.find(row => row.id === review.casterId && row.campaignId === campaignId);
    const own = author && mayProposeSpell(store, seat, author);
    if (stage !== "invited" || scene.updatedAt !== aim.expectedSceneUpdatedAt || caster.updatedAt !== aim.expectedTokenUpdatedAt) {
      if (own) result.push({ ...base, mine: true, spellName });
      continue;
    }
    const offers: NonNullable<AreaSpell["offers"]> = [];
    for (const invitation of entry.invitedSeats) {
      if (invitation.userId !== userId || invitation.memberId !== seat.id || invitation.memberRevision !== seat.updatedAt) continue;
      const actor = store.state.actors.find(row => row.id === invitation.actorId && row.campaignId === campaignId);
      const token = store.state.tokens.find(row => row.id === invitation.tokenId && row.sceneId === scene.id && row.actorId === invitation.actorId);
      if (!token || token.updatedAt !== invitation.tokenRevision || !visible(store, userId, campaignId, token) ||
          !actor || actor.updatedAt !== invitation.actorRevision || !mayProposeSpell(store, seat, actor)) continue;
      const counter = review.counters.find(row => row.actorId === actor.id && row.invited);
      if (counter) {
        const { player: _, ...offer } = counter;
        offers.push(offer);
      }
    }
    if (own || offers.length) result.push({ ...base, ...(own && { mine: true, spellName }), ...(offers.length > 0 && { offers }) });
  }
  return result;
}
