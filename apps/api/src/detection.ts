import type { DetectionObserver, DetectionResult, DetectionReview, StoredDetection } from "@open-tabletop/api-contracts";
import {
  checkFire, tokenCenter,
  type Actor, type Scene, type Token,
} from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, dnd5eSrdActorConditions } from "@open-tabletop/system-sdk";
import { canCampaign, canManageSceneSecrets, canReadActorPrivateData, canReadSceneRecord, canUpdateActorForUser } from "./campaign-record-access.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import type { CreatureSight } from "./creature-sight.js";
import { detectionSkills, visibleCheck } from "./detection-skills.js";
import type { detectionTurn } from "./detection-turn.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

type Seat = { campaignId: string; userId: string; seatId: string; joinedAt: string; canJudge: boolean };
type Piece = { actor: Actor; token: Token };
export type DetectionAccess = Piece & Seat & { scene: Scene };
export type DetectionVisibility = (store: StateStore, userId: string, campaignId: string, token: Token) => boolean;
export type ProjectedSight = (store: StateStore, token: Token, campaignId: string) => (userId: string) => boolean;

export function detectionSeat(store: StateStore, campaignId: string, userId: string): Seat | undefined {
  const member = activeCampaignSeat(store.state, campaignId, userId)?.member;
  if (!member || !canCampaign(store, userId, campaignId, "campaign.read") ||
      !canCampaign(store, userId, campaignId, "actor.read") || !canCampaign(store, userId, campaignId, "token.read")) return;
  const canJudge = ["owner", "gm", "assistant_gm"].includes(member.role) && canManageSceneSecrets(store, userId, campaignId) &&
    canCampaign(store, userId, campaignId, "token.update") && canCampaign(store, userId, campaignId, "actor.readPrivate") &&
    canCampaign(store, userId, campaignId, "actor.update");
  if (!canJudge && (member.role !== "player" || !canCampaign(store, userId, campaignId, "actor.updateOwned"))) return;
  return { campaignId, userId, seatId: member.id, joinedAt: member.createdAt, canJudge };
}

export function detectionAccess(store: StateStore, seat: Seat, tokenId: string, visible: DetectionVisibility): DetectionAccess | undefined {
  const { userId, campaignId, canJudge } = seat;
  const token = store.state.tokens.find(row => row.id === tokenId);
  const scene = token && store.state.scenes.find(row => row.id === token.sceneId && row.campaignId === campaignId);
  if (!token || !scene || !canReadSceneRecord(store, userId, scene)) return;
  const actor = store.state.actors.find(row => row.id === token.actorId && row.campaignId === campaignId);
  if (!actor || actor.systemId !== DND_5E_SRD_SYSTEM_ID || (!canJudge && actor.ownerUserId !== userId) ||
      !canReadActorPrivateData(store, userId, campaignId, actor) || !canUpdateActorForUser(store, userId, actor) ||
      !visible(store, userId, campaignId, token)) return;
  return { ...seat, token, scene, actor };
}

// A new piece or a change in the actor's ownership/seat never inherits a roll.
export function detectionBinding(store: StateStore, { actor, token }: Piece) {
  const owner = actor.ownerUserId && activeCampaignSeat(store.state, actor.campaignId, actor.ownerUserId)?.member;
  return hashStableJson([actor.campaignId, token.sceneId, token.id, token.createdAt, actor.id, actor.createdAt,
    actor.ownerUserId, owner && [owner.id, owner.createdAt, owner.role]]);
}

export function currentDetection(store: StateStore, piece: Piece) {
  const row = store.state.detectionChecks.find(row => row.campaignId === piece.actor.campaignId && row.tokenId === piece.token.id);
  return row?.binding === detectionBinding(store, piece) ? row : undefined;
}

export function detectionReview(store: StateStore, access: DetectionAccess, current: StoredDetection | undefined, turn: ReturnType<typeof detectionTurn>): DetectionReview {
  const { token, actor, canJudge, userId, campaignId } = access;
  const skills = detectionSkills(store, actor);
  const hide = visibleCheck(current?.hide);
  const canRoll = canCampaign(store, userId, campaignId, "dice.roll");
  return {
    // Never include any other piece or the observer list in a player's revision.
    revision: hashStableJson([detectionBinding(store, access), userId, access.seatId, access.joinedAt, canJudge, canRoll,
      token.updatedAt, actor.updatedAt, skills, current?.updatedAt, turn?.binding, turn?.review]),
    canRoll, canJudge, ...skills,
    ...(turn && canRoll && { turn: turn.review }),
    ...(hide && { hide, ...((!hide.roll || hide.total >= 15) && { dc: hide.total }) }),
    ...(current?.search && { search: visibleCheck(current.search) }),
  };
}

function sight(scene: Scene, observer: Piece, target: Piece, creatureSight: CreatureSight) {
  const fire = checkFire(scene, tokenCenter(observer.token), [target.token]);
  const line = fire.lines.get(target.token.id)!;
  const sightNotes: string[] = [];
  if (fire.onWall) sightNotes.push("Observer on a wall");
  if (line.physical === 0 && line.sight > 0) sightNotes.push("Physical cover");
  const eye = creatureSight(scene, observer.token, target.token);
  if (!eye.visible) sightNotes.push("Outside individual sight");
  else if (eye.senses.length) sightNotes.push("In range · " + eye.senses.join(", "));
  else sightNotes.push("Open view");
  const conditions = dnd5eSrdActorConditions(observer.actor);
  if (conditions.some(row => row.id === "blinded")) sightNotes.push("Blinded");
  if (conditions.some(row => row.id === "deafened")) sightNotes.push("Deafened");
  if (dnd5eSrdActorConditions(target.actor).some(row => row.id === "invisible")) sightNotes.push("Invisible subject");
  return { clearRays: line.sight, sightNotes };
}

function comparison(observer: Token, passive: number, search: DetectionResult | undefined, subject: Token, hide: DetectionResult) {
  // Recheck on movement and after every new attempt at hiding.
  const current = search && search.checkedAt > hide.checkedAt && search.checkedAt >= observer.updatedAt &&
    search.checkedAt >= subject.updatedAt;
  const activeHit = current && search.total >= hide.total;
  const passiveHit = passive >= hide.total;
  const noticedBy: DetectionObserver["noticedBy"] = activeHit ? (passiveHit ? "both" : "search") : passiveHit ? "passive" : undefined;
  return { current, noticedBy };
}

function conscious(actor: Actor) {
  return actor.data.lifeState !== "dead" && actor.data.lifeState !== "defeated" &&
    !dnd5eSrdActorConditions(actor).some(entry => entry.id === "dead" || entry.id === "unconscious");
}

/** Compare independent checks. Matching a DC never overrides an obstacle,
 * confirms a sense, changes a target's location or grants a new map view. */
export function detectionObservers(store: StateStore, target: DetectionAccess, review: DetectionReview, project: ProjectedSight, creatureSight: CreatureSight) {
  if (!target.canJudge) return;
  const { scene, campaignId, token } = target;
  const tokens = store.state.tokens.filter(row => row.sceneId === scene.id);
  const actors = new Map(store.state.actors.filter(actor => actor.campaignId === campaignId &&
    actor.systemId === DND_5E_SRD_SYSTEM_ID && actor.id !== target.actor.id).map(actor => [actor.id, actor]));
  const candidates = tokens.flatMap(row => {
    const actor = row.actorId && actors.get(row.actorId);
    if (!actor || !conscious(actor)) return [];
    const owner = actor.ownerUserId && activeCampaignSeat(store.state, campaignId, actor.ownerUserId)?.member;
    return [{ actor, token: row, player: owner && owner.role === "player" ? owner.userId : undefined }];
  });
  const distance = (row: Token) => Math.hypot(row.x - token.x, row.y - token.y);
  candidates.sort((a, b) => Number(!!b.player) - Number(!!a.player) || distance(a.token) - distance(b.token));
  const selected = candidates.slice(0, 48);
  if (candidates.length > selected.length) review.remainingObservers = candidates.length - selected.length;
  review.matches = !conscious(target.actor) ? [] : selected.flatMap(candidate => {
    const hide = currentDetection(store, candidate)?.hide;
    if (!hide || (hide.roll && hide.total < 15)) return [];
    const { noticedBy } = comparison(token, review.passive.score, review.search, candidate.token, hide);
    return noticedBy ? [{ name: candidate.token.name, dc: hide.total, noticedBy }] : [];
  });
  if (!review.hide || review.dc === undefined) return;
  const projected = project(store, token, campaignId);
  const observers: DetectionObserver[] = [];
  for (const observer of selected) {
    const { passive } = detectionSkills(store, observer.actor);
    const search = currentDetection(store, observer)?.search;
    const { current, noticedBy } = comparison(observer.token, passive.score, search, token, review.hide);
    const owner = observer.player;
    observers.push({
      name: observer.token.name, passive, ...sight(scene, observer, target, creatureSight),
      ...(current ? { search: visibleCheck(search) } : search && { staleSearch: true }),
      ...(noticedBy && { noticedBy }),
      ...(owner && { ownerWouldSee: canCampaign(store, owner, campaignId, "token.read") &&
        canReadSceneRecord(store, owner, scene) && projected(owner) }),
    });
  }
  review.observers = observers;
}
