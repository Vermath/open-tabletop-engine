import { rewardShares, suggestedExperience } from "@open-tabletop/api-contracts/encounter-rewards";
import type {
  Actor, Combat, EncounterRewardPreview, EncounterSplit, Item,
} from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID, dnd5eInventoryItemsForOwner, dnd5eInventorySummary, dnd5ePartyStashData,
  dnd5eSrdXpProgress, readDndControlledCreature,
} from "@open-tabletop/system-sdk";
import { actorItems, canCampaign, canReadActorPrivateData, canUpdateActorForUser } from "./campaign-record-access.js";
import { DND_CHARACTER_REVIEW_DATA_KEY, dndCharacterReviewFingerprint, readDndCharacterReview } from "./dnd-character-review.js";
import { campaignDndPartyStash } from "./dnd-inventory.js";
import { isRecord } from "./route-input.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

export function canReviewEncounterRewards(store: StateStore, userId: string, campaignId: string): boolean {
  const seat = store.state.members.find((row) => row.userId === userId && row.campaignId === campaignId);
  const permissions = ["combat.manage", "campaign.update", "actor.read", "actor.readPrivate", "actor.update", "token.reveal"] as const;
  return !!seat && ["gm", "owner", "assistant_gm"].includes(seat.role) &&
    permissions.every((permission) => canCampaign(store, userId, campaignId, permission));
}

export function rewardedData(
  store: StateStore, userId: string, actor: Actor,
  { xpPerActor: xp, gpPerActor: gp }: Pick<EncounterRewardPreview, "xpPerActor" | "gpPerActor">,
  awardedItems: Item[] = [],
): Actor["data"] {
  const data = { ...actor.data };
  if (xp > 0) {
    const before = typeof data.xp === "number" && Number.isFinite(data.xp) ? Math.max(0, Math.floor(data.xp)) : 0;
    data.xp = before + xp;
  }
  if (gp > 0) {
    const currency = isRecord(data.currency) ? { ...data.currency } : {};
    const before = typeof currency.gp === "number" && Number.isFinite(currency.gp) ? currency.gp : 0;
    data.currency = { ...currency, gp: before + gp };
  }
  // Only the GM's balance change can carry a current approval forward. Keep
  // XP and currency in the normal fingerprint for all other sheet edits.
  const review = readDndCharacterReview(actor);
  if (review?.status === "approved" && actor.systemId === DND_5E_SRD_SYSTEM_ID && actor.type === "character" &&
      (xp > 0 || gp > 0) && !awardedItems.some((item) => item.actorId === actor.id) &&
      canReviewEncounterRewards(store, userId, actor.campaignId)) {
    const owned = actorItems(store, actor);
    if (review.fingerprint === dndCharacterReviewFingerprint(actor, owned)) {
      data[DND_CHARACTER_REVIEW_DATA_KEY] = { ...review, fingerprint: dndCharacterReviewFingerprint({ ...actor, data }, owned) };
    }
  }
  return data;
}

function threatXp(actor?: Actor) {
  const monster = actor?.data.monster;
  if (!isRecord(monster)) return;
  const xp = isRecord(monster.statBlock) ? monster.statBlock.xp : monster.xp;
  return typeof xp === "number" && Number.isSafeInteger(xp) && xp >= 0 && xp <= 1_000_000_000 ? xp : undefined;
}

function isEnemy(actor: Actor) {
  const role = String(actor.data.role ?? actor.data.category ?? "");
  return [role, actor.type].some((name) => ["adversary", "enemy", "monster"].includes(name.toLowerCase())) || !!actor.data.monster;
}

export interface EncounterPlan {
  preview: EncounterRewardPreview;
  recipients: Actor[];
  stash?: Item;
}

export function planEncounterRewards(store: StateStore, combat: Combat, userId: string, split: EncounterSplit): EncounterPlan {
  const { campaignId } = combat;
  const actors = store.state.actors.filter((actor) => actor.campaignId === campaignId && actor.systemId === DND_5E_SRD_SYSTEM_ID);
  const roster = new Map(actors.map((actor) => [actor.id, actor]));
  const scenes = new Set(store.state.scenes.filter((scene) => scene.campaignId === campaignId).map((scene) => scene.id));
  const tokens = new Map(store.state.tokens.filter((token) => scenes.has(token.sceneId)).map((token) => [token.id, token]));
  const omitted = new Set(split.omitCombatantIds);
  const threats: EncounterRewardPreview["threats"] = [];
  const participants = new Set<string>();
  const hostile = new Set<string>();
  const seen = new Set<string>();
  const blockers: string[] = [];
  for (const row of combat.combatants) {
    const token = tokens.get(row.tokenId);
    const id = row.actorId ?? token?.actorId;
    const actor = id && roster.get(id);
    if (actor && readDndControlledCreature(actor)) continue;
    const enemy = token?.disposition === "hostile" || (!!actor && isEnemy(actor) && token?.disposition !== "friendly");
    if (actor) (enemy ? hostile : participants).add(actor.id);
    if (!row.defeated || !enemy || seen.has(row.id)) continue;
    seen.add(row.id);
    const xp = actor ? threatXp(actor) : undefined;
    threats.push({ combatantId: row.id, name: row.name.slice(0, 500) || "Opponent", included: !omitted.has(row.id), ...(xp !== undefined && { xp }) });
  }
  if ([...omitted].some((id) => !seen.has(id))) blockers.push("A defeated opponent changed. Reopen the encounter.");
  const available = actors.filter((actor) => actor.type === "character" && !hostile.has(actor.id) && !isEnemy(actor) &&
    !readDndControlledCreature(actor) && canReadActorPrivateData(store, userId, campaignId, actor) && canUpdateActorForUser(store, userId, actor));
  const present = available.filter((actor) => participants.has(actor.id));
  const selected = new Set(split.recipientActorIds ?? (present.length ? present : available).map((actor) => actor.id));
  const recipients = available.filter((actor) => selected.has(actor.id));
  if (recipients.length !== selected.size) blockers.push("A recipient is no longer available. Review the party.");
  if (selected.size > 100) blockers.push("Choose up to 100 recipients.");
  if (available.length > 500 || threats.length > 500) throw new Error("Split rewards manually for a roster over 500.");
  const priorXp = (combat.rewards ?? []).reduce((total, reward) => total + reward.totalXp, 0);
  const remainingXp = suggestedExperience(threats, priorXp);
  const suggestedXp = Math.min(1_000_000_000, remainingXp);
  const { totalXp = suggestedXp, totalGp = 0 } = split;
  if (remainingXp > 1_000_000_000 && split.totalXp === undefined) blockers.push("Choose an XP award up to one billion.");
  if ((totalXp || totalGp) && !recipients.length) blockers.push("Choose who shares the XP and gold.");
  const shares = rewardShares(totalXp, totalGp, recipients.length);
  const items = (split.items ?? []).map((item) => ({ ...item, name: item.name.trim() }));
  if (items.some((item) => !item.name || /[\u0000-\u001f]/.test(item.name))) blockers.push("Name each treasure stack.");
  if (items.some((item) => item.recipientActorId && !recipients.some((actor) => actor.id === item.recipientActorId))) {
    blockers.push("Give each item to a selected character or the party stash.");
  }
  if (!shares.xpPerActor && !shares.gpPerActor && !items.length) blockers.push("Include enough XP or gold for one each, or add treasure.");
  const storesItems = items.some((item) => !item.recipientActorId);
  const stash = storesItems ? campaignDndPartyStash(store, campaignId) : undefined;
  const existing = stash ? dnd5eInventoryItemsForOwner(store.state.items, { kind: "party_stash", stashId: stash.id }) : [];
  if (stash) {
    const info = dnd5ePartyStashData(stash)!;
    if (info.capacityLb !== undefined) {
      const summary = dnd5eInventorySummary({ kind: "party_stash", stashId: stash.id }, existing, { currency: info.currency });
      const added = items.reduce((weight, item) => weight + (!item.recipientActorId ? item.weightLb * item.quantity : 0), 0);
      if (summary.carriedWeightLb + added > info.capacityLb) blockers.push("This treasure would exceed the party stash capacity.");
    }
  }
  const party = available.map((actor) => {
    const included = selected.has(actor.id);
    const { level, xp, nextLevelXp } = dnd5eSrdXpProgress(actor);
    const afterXp = xp + (included ? shares.xpPerActor : 0);
    return { actorId: actor.id, name: actor.name.slice(0, 500) || "Character", included, inCombat: participants.has(actor.id),
      level, xp, afterXp, ...(nextLevelXp !== undefined && { nextLevelXp }), readyToLevel: nextLevelXp !== undefined && afterXp >= nextLevelXp };
  });
  const summary = {
    combatId: combat.id, threats, party, priorXp, suggestedXp, totalXp, totalGp, ...shares,
    items, newStash: storesItems && !stash, blockers,
  };
  const previewKey = hashStableJson([
    userId, campaignId, combat.updatedAt, summary, split,
    storesItems && store.state.campaigns.find((row) => row.id === campaignId)?.updatedAt,
    available.map((actor) => [actor.id, actor.updatedAt]),
    stash && [stash.id, stash.updatedAt, existing.map((item) => [item.id, item.updatedAt])],
  ]);
  return { preview: { status: "preview", ...summary, previewKey }, recipients, stash };
}
