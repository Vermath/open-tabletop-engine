import type { Actor, AreaSpell, CampaignMember, PermissionName, StoredAreaSpell, Token } from "@open-tabletop/core";
import { canCampaign, canManageSceneSecrets, canReadActorPrivateData, canReadSceneRecord, canUpdateActorForUser } from "./campaign-record-access.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import type { StateStore } from "./store.js";

export type SpellVisibility = (store: StateStore, userId: string, campaignId: string, token: Token) => boolean;
export type InvitedSeat = StoredAreaSpell["invitedSeats"][number];

const seatPermissions: PermissionName[] = ["campaign.read", "actor.read", "scene.read", "token.read", "dice.roll"];
const reviewPermissions: PermissionName[] = ["actor.readPrivate", "actor.update", "combat.manage", "chat.write", "chat.read"];

export function areaSpellSeat(store: StateStore, campaignId: string, userId: string) {
  const member = activeCampaignSeat(store.state, campaignId, userId)?.member;
  if (!member || !["owner", "gm", "player"].includes(member.role) ||
      !seatPermissions.every(permission => canCampaign(store, userId, campaignId, permission))) return;
  if (member.role !== "player" && (!canManageSceneSecrets(store, userId, campaignId) ||
      !reviewPermissions.every(permission => canCampaign(store, userId, campaignId, permission)))) return;
  return member;
}

export function mayProposeSpell(store: StateStore, seat: CampaignMember, actor: Actor) {
  return (seat.role !== "player" || actor.ownerUserId === seat.userId) &&
    canReadActorPrivateData(store, seat.userId, seat.campaignId, actor) && canUpdateActorForUser(store, seat.userId, actor);
}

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
    if (mine) {
      const actor = store.state.actors.find(row => row.id === review.casterId && row.campaignId === campaignId);
      if (actor && mayProposeSpell(store, seat, actor)) result.push({ ...base, mine: true, spellName });
      continue;
    }
    if (stage !== "invited" || scene.updatedAt !== aim.expectedSceneUpdatedAt || caster.updatedAt !== aim.expectedTokenUpdatedAt) continue;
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
    if (offers.length) result.push({ ...base, offers });
  }
  return result;
}
