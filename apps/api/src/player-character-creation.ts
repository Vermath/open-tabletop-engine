import { createEvent, type Actor, type DndPlayerCreationPolicy, type Encounter, type Token } from "@open-tabletop/core";
import { validCharacterPlanChoices, validPlayerCharacterCreation } from "@open-tabletop/api-contracts/character-plans";
import { DND_5E_SRD_LEVEL_ONE_CREATION_MODE, DND_5E_SRD_SYSTEM_ID, dnd5eSrdXpThresholds } from "@open-tabletop/system-sdk";
import { canCampaign } from "./campaign-record-access.js";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { activeCampaignSeat } from "./campaign-seat.js";
import { characterOfferIsAuthorized } from "./campaign-snapshot.js";
import { campaignCharacterClaimRoster } from "./character-claims.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";

export function validPlayerCreationPolicy(input: unknown): input is DndPlayerCreationPolicy {
  return isRecord(input) && Object.keys(input).length === 2 && typeof input.useOfferedPositions === "boolean" &&
    typeof input.startingLevel === "number" && Number.isInteger(input.startingLevel) &&
    input.startingLevel >= 1 && input.startingLevel <= dnd5eSrdXpThresholds.length;
}

type Position = { actor: Actor; tokens: Token[]; encounters: Encounter[] };
type DirectCreation = { xp: number; position?: Position };
type Refusal = { error: "bad_request" | "forbidden" | "conflict"; message: string };

/** A player gets exactly the guided character route. No general actor,
 * token, encounter, import or permission-management grants are minted. */
export function preparePlayerCharacter(
  store: StateStore, campaignId: string, systemId: string, userId: string, body: unknown,
): DirectCreation | Refusal {
  const seat = activeCampaignSeat(store.state, campaignId, userId);
  const policy = seat?.campaign.characterReviewPolicy;
  const options = policy?.playerCreation;
  if (!seat || seat.member.role !== "player" || systemId !== DND_5E_SRD_SYSTEM_ID || seat.campaign.defaultSystemId !== systemId ||
      policy?.mode !== "optional" || !validPlayerCreationPolicy(options) ||
      !(["campaign.read", "actor.read", "actor.updateOwned"] as const).every(p => canCampaign(store, userId, campaignId, p))) {
    return { error: "forbidden", message: "Direct character creation is not available for this seat." };
  }
  if (!isRecord(body) || body.ownerUserId !== userId || body.creationMode !== DND_5E_SRD_LEVEL_ONE_CREATION_MODE ||
      body.sourcePlanId !== undefined) {
    return { error: "forbidden", message: "Create a guided character for your own player seat." };
  }
  const { playerCreation, ownerUserId: _owner, creationMode: _mode, ...choices } = body;
  if (!validPlayerCharacterCreation(playerCreation) || !validCharacterPlanChoices(choices)) {
    return { error: "bad_request", message: "Send only your current seat, a character name and guided character choices." };
  }
  if (seat.member.id !== playerCreation.memberId || seat.member.updatedAt !== playerCreation.memberUpdatedAt ||
      policy.updatedAt !== playerCreation.policyUpdatedAt) {
    return { error: "conflict", message: "Your membership or the campaign settings changed. Reopen the character creator." };
  }
  if (store.state.actors.some(a => a.campaignId === campaignId && a.type === "character" && a.ownerUserId === userId)) {
    return { error: "conflict", message: "You already have a character. Open your sheet in Party." };
  }
  const xp = dnd5eSrdXpThresholds[options.startingLevel - 1]!;
  const slot = playerCreation.position;
  if (!options.useOfferedPositions) {
    return slot ? { error: "forbidden", message: "Starting positions are not enabled here." } : { xp };
  }
  if (!canCampaign(store, userId, campaignId, "scene.read") || !canCampaign(store, userId, campaignId, "token.read")) {
    return { error: "forbidden", message: "You need access to the board to take a starting position." };
  }
  const unavailable: Refusal = { error: "conflict", message: "That starting position is unavailable. Choose an open position or reopen the creator." };
  if (!slot) return unavailable;
  const entry = campaignCharacterClaimRoster(store.state, campaignId).find(({ actor }) => actor.id === slot.actorId);
  if (!entry?.eligible || entry.actor.systemId !== systemId || !characterOfferIsAuthorized(store, entry.actor) ||
      entry.actor.updatedAt !== slot.expectedUpdatedAt || entry.tokens.some(t => t.hidden || (t.layer ?? "player") !== "player")) return unavailable;
  const { actor, tokens } = entry;
  const manager = actor.characterClaimOfferedByUserId ?? seat.campaign.ownerUserId;
  const encounters = store.state.encounters.filter(e => e.campaignId === campaignId && e.partyActorIds?.includes(actor.id));
  if (!activeCampaignSeat(store.state, campaignId, manager) ||
      (encounters.length && !canCampaign(store, manager, campaignId, "combat.manage"))) return unavailable;
  const ids = new Set(tokens.map(t => t.id));
  if (store.state.combats.some(c => c.campaignId === campaignId && c.active &&
    (encounters.some(e => e.id === c.encounterId) || c.combatants.some(m => m.actorId === actor.id || ids.has(m.tokenId))))) return unavailable;
  return { xp, position: { actor, tokens, encounters } };
}

/** Synchronous with sheet creation. All validation has completed. Keep the
 * offered sheet private and intact, and preserve prepared token identities. */
export function applyPlayerCharacter(
  { store, broadcast }: CampaignRouteDependencies, userId: string, created: Actor, direct: DirectCreation,
) {
  const { campaignId } = created;
  const position = direct.position;
  created.data.xp = direct.xp;
  if (position) {
    const { actor, tokens, encounters } = position;
    delete actor.characterClaimOffered;
    delete actor.characterClaimOfferedByUserId;
    actor.updatedAt = nextRevisionTimestamp(actor.updatedAt);
    for (const token of tokens) {
      token.name = created.name;
      token.actorId = created.id;
      token.ownerUserIds = [userId];
      delete token.imageAssetId;
      token.updatedAt = nextRevisionTimestamp(token.updatedAt);
    }
    for (const encounter of encounters) {
      encounter.partyActorIds = encounter.partyActorIds!.map(id => id === actor.id ? created.id : id);
      encounter.updatedAt = nextRevisionTimestamp(encounter.updatedAt);
    }
  }
  appendServerAuditLog(store, userId, {
    campaignId, action: "actor.playerCreated", targetType: "actor", targetId: created.id,
    after: { startingXp: direct.xp, positionActorId: position?.actor.id, tokens: position?.tokens.length ?? 0, encounters: position?.encounters.length ?? 0 },
  });
  return () => {
    if (!position) return;
    const { actor, tokens, encounters } = position;
    broadcast(createEvent({ campaignId, type: "actor.updated", targetId: actor.id, payload: actor }));
    for (const token of tokens) broadcast(createEvent({ campaignId, type: "token.updated", actorUserId: userId, targetId: token.id, payload: token }));
    for (const encounter of encounters) broadcast(createEvent({ campaignId, type: "encounter.updated", actorUserId: userId, targetId: encounter.id, payload: encounter }));
  };
}
