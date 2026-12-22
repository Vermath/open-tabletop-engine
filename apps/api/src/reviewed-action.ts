import { dnd5eSrdNaturalD20FromRollTerms, resolveDnd5eSrdAction, type Dnd5eSrdActionResolutionInput, type RulesActionResolutionResult } from "@open-tabletop/system-sdk";
import { sameReviewedRolls, type FairActionRollResult, type VerifiedActorRoll } from "./prepared-actor-roll.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { resolveWeaponStrike, type StrikeDamage } from "./weapon-strike.js";
import { compareWeaponRolls, type SavageAttack } from "./savage-attacker.js";

type Step = FairActionRollResult["resolutionRoll"];
const changed = { error: "D&D action rolls changed after review. Review the action again." };

/**
 * Each stage is planned from server data, including the previous stage's results.
 * Confirmation consumes the exact reviewed sequence and can never generate a die.
 * Only the attack and damage are public. A target's save is kept in the proof.
 */
export function rollReviewedAction(
  input: Dnd5eSrdActionResolutionInput,
  plan: RulesActionResolutionResult,
  review?: VerifiedActorRoll,
  strike?: StrikeDamage,
  { reacting = false, savage, roll = rollFormulaWithFairness }: { reacting?: boolean; savage?: SavageAttack; roll?: (formula: string) => ReturnType<typeof rollFormulaWithFairness> } = {},
) {
  let damageChoice: ReturnType<typeof compareWeaponRolls>["choice"] | undefined;
  const proof: FairActionRollResult[] = [];
  const rolledResults: FairActionRollResult[] = [];
  function take(rolls: Step[], privateRoll = false): FairActionRollResult[] | undefined {
    // Shield can replace a hit with Graze, skipping the original damage die.
    // Preserve the same private save by identity even if its position shifted.
    // If the original hit was a knockout, a new save may now be necessary.
    // Only the matching damage stage gets a second pool. Both draws belong
    // to the private review. Selection precedes the one result per target map.
    const first = rolls[0];
    const twice = savage && !privateRoll && rolls.length === 1 && first?.rollId === savage.rollId;
    const steps = twice ? [first!, first!] : rolls;
    let stored = review?.rolledResults.slice(proof.length, proof.length + steps.length);
    if (reacting && privateRoll && review) {
      const privateResults = review.rolledResults.filter(({ resolutionRoll }) => resolutionRoll.rollId === rolls[0]?.rollId);
      stored = privateResults.length ? privateResults : undefined;
    }
    if (stored && !sameReviewedRolls(stored, steps)) return;
    const results = stored ?? steps.map((resolutionRoll) => ({ resolutionRoll, ...roll(resolutionRoll.formula) }));
    proof.push(...results);
    if (twice) {
      if (damageChoice) return;
      const { result, choice } = compareWeaponRolls(input.actor, savage, results[0]!, results[1]!);
      damageChoice = choice;
      rolledResults.push(result);
      return [result];
    }
    if (!privateRoll) rolledResults.push(...results);
    return results;
  }
  const initial = take(plan.rolls);
  if (!initial) return changed;
  const byTarget = new Map(initial.map((result) => [result.resolutionRoll.targetActorId, result.rolled]));
  const self = byTarget.get(undefined);
  const selfRollResult = self && { total: self.total, naturalD20: dnd5eSrdNaturalD20FromRollTerms(self.terms) };
  const rolledInput = {
    ...input,
    targets: input.targets?.map((target) => {
      const roll = byTarget.get(target.actor.id);
      return {
        ...target,
        rollTotal: (roll ?? initial[0]?.rolled)?.total,
        rollTerms: (roll ?? initial[0]?.rolled)?.terms,
        ...(roll && { naturalD20: dnd5eSrdNaturalD20FromRollTerms(roll.terms) }),
      };
    }),
    options: selfRollResult ? { ...input.options, selfRollResult } : input.options,
  };
  let resolution = resolveDnd5eSrdAction(rolledInput);
  if (strike && !resolution.blocked) {
    const result = resolveWeaponStrike(rolledInput, resolution, strike, (step, privateRoll) => take([step], privateRoll)?.[0], Boolean(savage));
    if (!result) return changed;
    if ("error" in result) return result;
    resolution = result.resolution;
  }
  if (savage && !resolution.blocked) {
    // A miss, including a Shield response, neither rolls nor spends damage.
    if (Boolean(damageChoice) !== (resolution.action.metadata.savageAttackerUsed === true)) return changed;
    if (damageChoice) resolution.action.metadata.savageAttacker = damageChoice;
  }
  if (!reacting && review && proof.length !== review.rolledResults.length) return changed;
  return { resolution, rolledResults, proof };
}
