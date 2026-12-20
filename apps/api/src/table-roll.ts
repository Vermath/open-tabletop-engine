import { createEvent, createTimestamped, type ChatMessage, type DiceRoll } from "@open-tabletop/core";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { rollFormulaWithFairness } from "./fair-dice.js";

export function makeTableRoll(
  input: Pick<DiceRoll, "campaignId" | "userId" | "formula" | "label" | "visibility"> & { id?: string }, clientSeed?: string,
): DiceRoll {
  const { rolled, fairness } = rollFormulaWithFairness(input.formula, { clientSeed });
  return createTimestamped("roll", { ...input, terms: rolled.terms, total: rolled.total, fairness });
}

/** Stage the complete pair before either event. A whispered roll needs
 * its linked message for the recipient check on each socket. */
export function saveTableMessage({ store, broadcast }: CampaignRouteDependencies, message: ChatMessage, roll?: DiceRoll) {
  if (roll) store.state.rolls.push(roll);
  store.state.chat.push(message);
  store.save();
  const sender = { campaignId: message.campaignId, actorUserId: message.userId };
  if (roll) broadcast(createEvent({ ...sender, type: "dice.roll.created", targetId: roll.id, payload: roll }));
  broadcast(createEvent({ ...sender, type: "chat.message.created", targetId: message.id, payload: message }));
}
