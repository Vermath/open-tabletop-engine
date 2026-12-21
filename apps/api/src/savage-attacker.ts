import { dndSavageAttackerWeapon } from "@open-tabletop/api-contracts/dnd-gear";
import type { Actor, Item } from "@open-tabletop/core";
import {
  dnd5eGreatWeaponBonus, savageAttackerProblem, type Dnd5eSrdActionResolutionInput,
} from "@open-tabletop/system-sdk";
import type { FairActionRollResult } from "./prepared-actor-roll.js";
import { isRecord } from "./route-input.js";
import type { StrikeDamage } from "./weapon-strike.js";

export interface SavageAttack {
  rollId: string;
  weapon: Item;
}

// Check the declaration before generating dice. The SDK verifies the actual
// hit and spends the turn's use on the damage step, never on the attack roll.
export function planSavageAttack(
  input: Dnd5eSrdActionResolutionInput, strike?: StrikeDamage, defending?: string,
): SavageAttack | { error: string; status: 400 | 409 } {
  const { actor, combat } = input;
  const damage = strike?.roll ?? input.roll;
  const weapon = dndSavageAttackerWeapon(actor, damage, input.items ?? []);
  if (!weapon) return { status: 400, error: "Savage Attacker requires the feat and an eligible equipped weapon." };
  const problem = savageAttackerProblem(strike
    ? { ...input, roll: damage, options: { ...input.options, applyEffect: true } }
    : input, weapon);
  if (problem) return { status: 409, error: problem.reason };
  // A submitted damage update has not reached the actor yet. A defender may
  // still replay its own hit with the original dice and the chosen reaction.
  if (combat?.actions?.some(action => {
    if (action.id === defending || action.status !== "pending_gm" || action.actorId !== actor.id ||
        action.expectedCombatUpdatedAt !== combat.updatedAt) return false;
    const resolution = action.resolution;
    return isRecord(resolution) && isRecord(resolution.action) &&
      isRecord(resolution.action.metadata) && resolution.action.metadata.savageAttackerUsed === true;
  })) return { status: 409, error: "A Savage Attacker hit is awaiting GM confirmation." };
  return { weapon, rollId: damage.id };
}

/** Compare each complete pool before resistance, using exactly the same
 * adjustment as the damage resolver. Return the original, unaltered die. */
export function compareWeaponRolls(actor: Actor, plan: SavageAttack, first: FairActionRollResult, second: FairActionRollResult) {
  const total = ({ rolled }: FairActionRollResult) =>
    rolled.total + (dnd5eGreatWeaponBonus(actor, plan.weapon, plan.rollId, rolled.terms) ?? 0);
  const totals = [total(first), total(second)] as const;
  const kept = totals[1] > totals[0] ? 1 : 0;
  return { result: kept === 1 ? second : first, choice: { totals, kept } };
}
