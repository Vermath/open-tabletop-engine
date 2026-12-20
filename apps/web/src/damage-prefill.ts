import type { Actor, ChatMessage, DiceRoll, PermissionName } from "@open-tabletop/core";
import type { DiceRollVerification } from "./api.js";

export type HpReduction = { kind: "hp"; from: number; amount: number; revision: number; viewerId: string };
export type RollTotal = { kind: "roll"; amount: number; formula: string; rollId: string };
export type LegendaryHit = { kind: "legendary"; amount: number; criticalHit: boolean; components: { amount: number; damageType: string }[] };
type EnvironmentHit = { kind: "environment"; formula: string; damageType: string };
export type DamagePrefill = HpReduction | RollTotal | LegendaryHit | EnvironmentHit;

/** Only standalone public dice can become damage. A sheet action may already
 * have changed HP. Never infer a total or an audience from the chat text. */
export function publicDamageRoll(campaignId: string, message: ChatMessage, roll: DiceRoll, concealed: boolean) {
  return Boolean(campaignId && message.id && roll.id && roll.fairness && roll.formula && !concealed &&
    message.type === "roll" && message.rollId === roll.id && message.userId === roll.userId &&
    message.campaignId === campaignId && roll.campaignId === campaignId &&
    message.visibility === "public" && roll.visibility === "public" && message.recipientUserIds?.length === 0 &&
    !roll.requiresChatModeration && !roll.hasPrivateChatLink &&
    !message.sceneId && !message.cardDeckId && !message.rollableTableId && !roll.actorId && !roll.heroicInspiration &&
    Number.isSafeInteger(roll.total) && roll.total > 0);
}

export function verifiedDamageTotal(roll: DiceRoll, replay: DiceRollVerification): RollTotal | undefined {
  if (!replay.verified || replay.rollId !== roll.id || replay.formula !== roll.formula || replay.expected.total !== roll.total ||
      replay.recomputed?.total !== roll.total || !Number.isSafeInteger(roll.total) || roll.total <= 0) return;
  return { kind: "roll", amount: roll.total, formula: roll.formula, rollId: roll.id };
}

export function editableDamageActor(actor: Actor, campaignId: string, viewerId: string, permissions: readonly PermissionName[]) {
  const owner = actor.ownerUserId === viewerId;
  const mayRead = owner || permissions.includes("actor.readPrivate") || actor.permissions[viewerId]?.includes("actor.readPrivate");
  const mayUpdate = permissions.includes("actor.update") || (owner && permissions.includes("actor.updateOwned"));
  return Boolean(viewerId && actor.campaignId === campaignId && actor.systemId === "dnd-5e-srd" &&
    !("redacted" in actor && actor.redacted === true) && mayRead && mayUpdate);
}
