import { dnd5eSrdNaturalD20FromRollTerms, resolveDnd5eSrdAction, type Dnd5eSrdActionResolutionInput, type RulesActionResolutionResult } from "@open-tabletop/system-sdk";
import { sameReviewedRolls, type FairActionRollResult, type VerifiedActorRoll } from "./prepared-actor-roll.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { resolveWeaponStrike, type StrikeDamage } from "./weapon-strike.js";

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
  reacting = false,
) {
  const proof: FairActionRollResult[] = [];
  const rolledResults: FairActionRollResult[] = [];
  function take(rolls: Step[], privateRoll = false): FairActionRollResult[] | undefined {
    // A defense can prevent a knockout and create a new, private concentration
    // check. No attack, damage or previously reviewed save may be rerolled.
    const newSave = reacting && privateRoll && review?.rolledResults.length === proof.length;
    const stored = newSave ? undefined : review?.rolledResults.slice(proof.length, proof.length + rolls.length);
    if (stored && !sameReviewedRolls(stored, rolls)) return;
    const results = stored ?? rolls.map((resolutionRoll) => ({ resolutionRoll, ...rollFormulaWithFairness(resolutionRoll.formula) }));
    proof.push(...results);
    if (!privateRoll) rolledResults.push(...results);
    return results;
  }
  const initial = take(plan.rolls);
  if (!initial) return changed;
  const byTarget = new Map(initial.map((result) => [result.resolutionRoll.targetActorId, result.rolled]));
  const self = byTarget.get(undefined);
  const selfRollResult = self && { total: self.total, naturalD20: dnd5eSrdNaturalD20FromRollTerms(self.terms) };
  let resolution = resolveDnd5eSrdAction({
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
  });
  if (strike && !resolution.blocked) {
    const result = resolveWeaponStrike(input, resolution, strike, (step, privateRoll) => take([step], privateRoll)?.[0]);
    if (!result) return changed;
    if ("error" in result) return result;
    resolution = result.resolution;
  }
  if (!reacting && review && proof.length !== review.rolledResults.length) return changed;
  return { resolution, rolledResults, proof };
}
