import { dnd5eAbilities } from "@open-tabletop/api-contracts/domain-types";
import { emberVaultId, emberVaultLayout, type Actor } from "@open-tabletop/core";
import { appendActionFormulaBonus, genericFantasyAttributeModifier } from "./actor-sheet-data.js";
import { formatActorConditions, parseActorConditions } from "./actor-conditions.js";
import { blankCanvasDemoCampaignId, blankCanvasDemoSystemId } from "./blank-canvas-demo.js";
import { titleCaseLabel } from "./sheet-format.js";

const trialActors = new Set([...emberVaultLayout.heroes, ...emberVaultLayout.adversaries]
  .map(({ id }) => emberVaultId("act", "ember_vault_" + id)));

export function isVaultDemoActor(actor?: Actor): actor is Actor {
  return actor?.campaignId === blankCanvasDemoCampaignId && actor.systemId === blankCanvasDemoSystemId && trialActors.has(actor.id);
}

/** Six basic checks for the local trial. A connected sheet always uses its
 * authoritative quick rolls, including any system or item effects. */
export function vaultDemoChecks(actor: Actor) {
  const conditions = parseActorConditions(formatActorConditions(actor));
  const die = conditions.includes("poisoned") ? "2d20kl1" : "1d20";
  const bonus = conditions.includes("blessed") ? "+1d4" : "";
  return dnd5eAbilities.map((key) => ({
    id: "ability-" + key, label: titleCaseLabel(key) + " Check",
    formula: appendActionFormulaBonus(die, genericFantasyAttributeModifier(actor, key)) + bonus,
  }));
}
