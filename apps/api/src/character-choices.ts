import { abilityRollFormula, characterScoreIssue } from "@open-tabletop/api-contracts/character-scores";
import { characterChoiceProperties, type CharacterPlan } from "@open-tabletop/api-contracts/character-plans";
import type { Dnd5eSrdCharacterOriginOptions } from "@open-tabletop/system-sdk";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";
import { canReadStoredDiceRoll } from "./campaign-record-access.js";
import { verifyDiceRollRecord } from "./fair-dice.js";

const choiceKeys = Object.keys(characterChoiceProperties satisfies Record<keyof Dnd5eSrdCharacterOriginOptions, unknown>);

/** Keep creation metadata limited to the choices the rules engine accepts. */
export function characterOriginOptions(body: Dnd5eSrdCharacterOriginOptions): Dnd5eSrdCharacterOriginOptions {
  return Object.fromEntries(choiceKeys.filter((key) => Object.hasOwn(body, key)).map((key) => [key, body[key as keyof Dnd5eSrdCharacterOriginOptions]]));
}

/** Check ownership and the exact face order, including dropped dice. The
 * SDK also checks the assignment against these groups on later reviews. */
export function recordedScoreIssue(
  store: AuthenticatedCampaignRoutes["store"], campaignId: string, creatorId: string, options: Dnd5eSrdCharacterOriginOptions, plan?: CharacterPlan,
) {
  const issue = characterScoreIssue(options);
  if (issue || !options.scoreRoll) return issue;
  const { rollId, dice } = options.scoreRoll;
  const userId = rollId === plan?.choices.scoreRoll?.rollId ? plan.userId : creatorId;
  const roll = store.state.rolls.find((entry) => entry.id === rollId && entry.campaignId === campaignId && entry.userId === userId);
  if (!roll || roll.formula !== abilityRollFormula || roll.heroicInspiration ||
      !canReadStoredDiceRoll(store, userId, roll) || !verifyDiceRollRecord(roll).verified ||
      dice.some((group, index) => group.some((face, offset) => roll.terms[index]?.results?.[offset] !== face))) {
    return { field: "scoreRoll", code: "roll_unavailable", message: "These dice could not be verified for your seat. Roll again or choose another score method." };
  }
}
