import {
  rewardShares, suggestedExperience, type EncounterRewardPreview, type EncounterSplit,
} from "@open-tabletop/api-contracts/encounter-rewards";
import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";

export function rewardDraftKey(seat: CampaignMemberInfo | undefined, combatId: string) {
  if (!seat || !["owner", "gm", "assistant_gm"].includes(seat.role) ||
      !(["combat.manage", "campaign.update", "actor.read", "actor.readPrivate", "actor.update", "token.reveal"] as const)
        .every((name) => seat.permissions.includes(name))) return;
  return localDraftKeyForSeat("encounter-rewards", seat, combatId);
}
const bounded = (value: unknown, max: number) => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) <= max;
const text = (value: unknown, max = 160) => typeof value === "string" && value.length <= max;
const list = (value: unknown, max: number) => value === undefined ||
  (Array.isArray(value) && value.length <= max && new Set(value).size === value.length && value.every((id) => !!id && text(id)));

export function validSplit(value: unknown): value is EncounterSplit {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) =>
    !["totalXp", "totalGp", "recipientActorIds", "omitCombatantIds", "items", "note"].includes(key))) return false;
  const { totalXp, totalGp, note, recipientActorIds, omitCombatantIds, items } = value as EncounterSplit;
  if ((totalXp !== undefined && !bounded(totalXp, 1e9)) || (totalGp !== undefined && !bounded(totalGp, 1e9)) ||
      !list(recipientActorIds, 100) || !list(omitCombatantIds, 500) || (note !== undefined && !text(note, 500))) return false;
  return items === undefined || (Array.isArray(items) && items.length <= 50 && items.every((item) => !!item &&
    Object.keys(item).every((key) => ["name", "quantity", "weightLb", "recipientActorId"].includes(key)) &&
    text(item.name) && bounded(item.quantity, 999999) && Number.isFinite(item.weightLb) && item.weightLb >= 0 &&
    item.weightLb <= 1e6 && (item.recipientActorId === undefined || text(item.recipientActorId))));
}

/** Immediate local arithmetic while editing. The resulting preview is never an authorization. */
export function estimateSplit(basis: EncounterRewardPreview, draft: EncounterSplit): EncounterRewardPreview {
  const threats = basis.threats.map((row) => ({ ...row, included: !draft.omitCombatantIds?.includes(row.combatantId) }));
  const suggestedXp = suggestedExperience(threats, basis.priorXp);
  const { totalXp = suggestedXp, totalGp = 0, items = [] } = draft;
  const selected = new Set(draft.recipientActorIds ?? basis.party.filter((actor) => actor.included).map((actor) => actor.actorId));
  const shares = rewardShares(totalXp, totalGp, selected.size);
  const party = basis.party.map((actor) => {
    const included = selected.has(actor.actorId);
    const afterXp = actor.xp + (included ? shares.xpPerActor : 0);
    return { ...actor, included, afterXp, readyToLevel: actor.nextLevelXp !== undefined && afterXp >= actor.nextLevelXp };
  });
  const blockers = [];
  if (!validSplit(draft)) blockers.push("Check the amounts and the number of recipients.");
  if (draft.omitCombatantIds?.some((id) => !threats.some((row) => row.combatantId === id)) ||
      selected.size !== party.filter((row) => row.included).length) {
    blockers.push("The roster changed. Use the current party to recalculate.");
  }
  if ((totalXp || totalGp) && !selected.size) blockers.push("Choose who shares the XP and gold.");
  if (!shares.xpPerActor && !shares.gpPerActor && !items.length) blockers.push("Include enough XP or gold for one each, or add treasure.");
  if (items.some((item) => !item.name.trim() || item.quantity < 1)) blockers.push("Give every stack a name and a positive quantity.");
  if (items.some((item) => item.recipientActorId && !selected.has(item.recipientActorId))) blockers.push("Choose an included character or the party stash.");
  return { ...basis, ...shares, previewKey: "", threats, party, suggestedXp, totalXp, totalGp, items, blockers };
}
