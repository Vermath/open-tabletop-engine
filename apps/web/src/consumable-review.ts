import type { PreparedActorActionResponse } from "./actor-action-review.js";

/** Only the host knows the actual effects and prices. The sheet records what the player saw. */
export interface ConsumableCheck {
  actorId: string;
  actorUpdatedAt: string;
  itemId: string;
  itemUpdatedAt: string;
  targetActorId: string;
  combatUpdatedAt?: string;
  quantity: number;
  formula: string;
  effect: "healing" | "condition" | "utility";
  effectChoice?: string;
  kind: "action" | "bonusAction";
}

/** Check the receipt before a one-click use. Other costs and administering
 * a dose to someone else always go through the regular review. */
export function checkPreparedConsumable(prepared: PreparedActorActionResponse, input: ConsumableCheck): boolean {
  const { resolution, preparation } = prepared;
  const revisions = preparation.revisions;
  if (preparation.sourceActorId !== input.actorId || revisions.actorUpdatedAt[input.actorId] !== input.actorUpdatedAt ||
      revisions.itemUpdatedAt[input.itemId] !== input.itemUpdatedAt || revisions.combatUpdatedAt !== input.combatUpdatedAt ||
      resolution.action?.kind !== input.kind || prepared.rolls?.[0]?.formula !== input.formula) {
    throw new Error("The item, character or turn changed. Check your loadout before using this dose.");
  }
  const spent = resolution.resourceConsumption ?? [];
  const dose = spent.find(row => row.type === "itemQuantity" && row.key === input.itemId);
  if (dose?.amount !== 1 || dose.remaining !== input.quantity - 1) {
    throw new Error("The host did not confirm the displayed cost of one dose. Check the item in Actions.");
  }
  const effect = resolution.effects?.find(row => row.type === input.effect && row.targetActorId === input.targetActorId);
  if (!effect) throw new Error("That dose has no supported effect here. Review it in Actions instead.");
  if (effect.type === "healing" && typeof effect.before === "number" && typeof effect.after === "number" && effect.after <= effect.before) {
    throw new Error("That character would not regain any HP. Nothing was spent.");
  }
  if (input.effectChoice && effect.effectChoice !== input.effectChoice) throw new Error("Check the selected resistance before using this dose.");
  return input.targetActorId === input.actorId && spent.length === 1 && resolution.effects?.length === 1 &&
    prepared.rolls?.length === 1 && !resolution.actorUpdates?.some(row => row.actorId !== input.actorId) &&
    !resolution.itemUpdates?.some(row => row.id !== input.itemId);
}
