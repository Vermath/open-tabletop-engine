import type { Actor } from "@open-tabletop/api-contracts";
import { dnd5eSrdContinuationTrigger } from "./dnd-action-continuations.js";
import {
  DND_5E_SRD_ACTION_SURGE_ROLL_ID,
  DND_5E_SRD_DIVINE_SMITE_ROLL_ID,
  DND_5E_SRD_DRACONIC_COMPANION_ROLL_ID,
  DND_5E_SRD_FAITHFUL_STEED_ROLL_ID,
  DND_5E_SRD_HUNTERS_MARK_DAMAGE_ROLL_ID,
  DND_5E_SRD_SECOND_WIND_ROLL_ID,
  DND_5E_SRD_SNEAK_ATTACK_DAMAGE_ROLL_ID,
  DND_5E_SRD_WILD_COMPANION_ROLL_ID
} from "./dnd-roll-identifiers.js";
import { dnd5eSrdCreatureTypeMatches } from "./dnd-rules-completion.js";
import type { Dnd5eSrdActionResolutionInput, QuickRoll } from "./index.js";

// Some class-feature buttons cast a spell without a separate spell item.
export const classSpellActions = new Set([
  DND_5E_SRD_DIVINE_SMITE_ROLL_ID,
  DND_5E_SRD_DRACONIC_COMPANION_ROLL_ID,
  DND_5E_SRD_FAITHFUL_STEED_ROLL_ID,
  DND_5E_SRD_HUNTERS_MARK_DAMAGE_ROLL_ID,
  DND_5E_SRD_WILD_COMPANION_ROLL_ID
]);

const smiteBonusTypes = ["Fiend", "Undead"];

/** Both spell and class entries require the hit, then spend a Bonus Action.
 * A top-level "on-hit" activation would incorrectly waive the action and slot. */
export function divineSmiteEffect(): QuickRoll["metadata"] {
  return {
    divineSmite: true, effectKind: "damage", action: "Bonus Action",
    continuation: { role: "feature", activation: "on-hit", ...dnd5eSrdContinuationTrigger("melee-weapon-or-unarmed-hit") },
    trigger: "immediately after hitting with a Melee weapon or Unarmed Strike",
    damageType: "Radiant",
    creatureTypeBonus: { types: [...smiteBonusTypes], formula: "1d8" }
  };
}

export function applySmiteBonus(roll: QuickRoll, target?: Actor): QuickRoll {
  if (!roll.metadata?.divineSmite || !target || !dnd5eSrdCreatureTypeMatches(target, smiteBonusTypes)) return roll;
  // All of these dice are damage from the hit, so add them before critical doubling.
  return { ...roll, formula: roll.formula + "+1d8" };
}

export function classActionProblem({ actor, roll, combat, targets = [], options = {} }: Dnd5eSrdActionResolutionInput) {
  if (roll.metadata?.shiningSmite && combat && targets.length !== 1) {
    return { code: "single_hit_required", reason: "Choose the creature you hit with a melee weapon or Unarmed Strike." };
  }
  if (roll.id === DND_5E_SRD_ACTION_SURGE_ROLL_ID && !options.consumeResources) {
    return { code: "action_surge_spend_required", reason: "Enable Resources to spend one use of Action Surge." };
  }
  if (roll.id === DND_5E_SRD_SECOND_WIND_ROLL_ID && options.applyEffect) {
    if (targets.length !== 1 || targets[0]?.actor.id !== actor.id) {
      return { code: "second_wind_self", reason: "Second Wind can only heal you. Select yourself as the target." };
    }
    if (!options.consumeResources) {
      return { code: "second_wind_spend_required", reason: "Enable Resources to spend one use of Second Wind when healing." };
    }
  }
  if (targets.length > 1 && (roll.metadata?.divineSmite || roll.id === DND_5E_SRD_SNEAK_ATTACK_DAMAGE_ROLL_ID)) {
    return { code: "single_hit_required", reason: "Choose just one creature you hit for this extra damage." };
  }
  if (roll.metadata?.divineSmite && options.applyEffect && !options.consumeResources) {
    return { code: "divine_smite_spend_required", reason: "Enable Resources and choose a spell slot or available free cast to apply Divine Smite." };
  }
}
