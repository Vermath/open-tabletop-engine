import { dndStrikeDamage } from "@open-tabletop/api-contracts/dnd-gear";
import type { Actor, Item } from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  dnd5eSrdConcentrationCheck, resolveDnd5eSrdAction,
  type Dnd5eSrdActionResolutionInput, type Dnd5eSrdCalculationOverrideContext,
  type QuickRoll, type RulesActionResolutionResult,
} from "@open-tabletop/system-sdk";
import type { FairActionRollResult } from "./prepared-actor-roll.js";
import { systemActionFormula } from "./system-catalog.js";
import { dnd5eSrdCriticalOutcomesForCombatAction } from "./pending-combat-action.js";

export interface StrikeDamage { roll: QuickRoll; calculationContext?: Dnd5eSrdCalculationOverrideContext }
type Roll = (roll: FairActionRollResult["resolutionRoll"], privateRoll?: boolean) => FairActionRollResult | undefined;
type Resolution = RulesActionResolutionResult;

export function planWeaponStrike(
  input: Dnd5eSrdActionResolutionInput, quickRolls: QuickRoll[], calculationContext?: Dnd5eSrdCalculationOverrideContext,
): StrikeDamage | { error: string } {
  const { actor, items, roll, combat, options, targets } = input;
  const target = targets?.[0]?.actor;
  if (!target || targets?.length !== 1 || target.id === actor.id || target.systemId !== DND_5E_SRD_SYSTEM_ID) {
    return { error: "Choose one other D&D character as the target of this strike." };
  }
  if (!combat?.active || ![actor, target].every((row) => combat.combatants.some((turn) => turn.actorId === row.id))) {
    return { error: "Both characters must be in the active combat to resolve a strike." };
  }
  if (options?.continuationId || options?.effectChoice || options?.saveOutcomes && Object.keys(options.saveOutcomes).length) {
    return { error: "A strike determines its own hit, damage and concentration save." };
  }
  const pair = dndStrikeDamage(actor.id, roll, items ?? [], quickRolls);
  if (!pair) return { error: "Choose an equipped weapon or monster attack with one damage type and no additional choices." };
  return { roll: pair.damage, calculationContext };
}

function actorAfter(actor: Actor, resolution: Resolution) {
  const update = resolution.actorUpdates.find((row) => row.actorId === actor.id);
  return update ? { ...actor, data: update.after } : actor;
}

/** Keep the original before-image for undo, even when both stages update a
 * character (for example, granting then consuming a weapon damage choice). */
function combine(attack: Resolution, damage: Resolution): Resolution {
  const actors = new Map(attack.actorUpdates.map((row) => [row.actorId, row]));
  for (const row of damage.actorUpdates) {
    const first = actors.get(row.actorId);
    actors.set(row.actorId, first ? { ...row, before: first.before, reason: [first.reason, row.reason].join(". ") } : row);
  }
  const items = new Map([...attack.itemUpdates, ...damage.itemUpdates].map((item) => [item.id, item]));
  return {
    ...attack,
    ...(damage.action.metadata.savageAttackerUsed === true && { action: {
      ...attack.action, ledger: damage.action.ledger,
      metadata: { ...attack.action.metadata, savageAttackerUsed: true },
    } }),
    rolls: [...attack.rolls, ...damage.rolls], actorUpdates: [...actors.values()], itemUpdates: [...items.values()],
    effects: [...attack.effects, ...damage.effects], conditions: [...attack.conditions, ...damage.conditions],
    pendingSaves: [...attack.pendingSaves, ...damage.pendingSaves],
    pendingReactions: [...attack.pendingReactions, ...damage.pendingReactions],
    concentrationCleanups: [...(attack.concentrationCleanups ?? []), ...(damage.concentrationCleanups ?? [])],
    warnings: [...new Set([...attack.warnings, ...damage.warnings])],
    auditEvents: [...attack.auditEvents, ...damage.auditEvents],
  };
}

/** A normal hit and a Graze miss both use the damage actually applied to
 * calculate the save. The caller can reapply its own stage with the verdict. */
function withConcentration(
  target: Actor, items: Item[] | undefined, damage: Resolution, roll: Roll,
  resolve: (outcome: "success" | "failure") => Resolution,
): Resolution | undefined {
  const applied = damage.effects.find((effect) => effect.type === "damage" && effect.targetActorId === target.id);
  if (!applied) return damage;
  const save = damage.pendingSaves.find((row) => row.actorId === target.id && row.ability === "constitution" && row.dc !== undefined);
  if (save && typeof save.dc === "number") {
    const check = dnd5eSrdConcentrationCheck(target, applied.amount, items);
    const automatic = check.metadata?.automaticFailure === true;
    const result = automatic ? undefined : roll({
      rollId: check.id, label: check.label, targetActorId: target.id, formula: check.formula, baseFormula: check.formula,
      advantageSources: [], disadvantageSources: [],
    }, true);
    if (!result && !automatic) return;
    const passed = Boolean(result && result.rolled.total >= save.dc);
    damage = resolve(passed ? "success" : "failure");
    const message = `Concentration ${passed ? "held" : "ended"} (${result ? result.rolled.total : "automatic failure"} against DC ${save.dc})`;
    damage.auditEvents.push({
      code: "strike.concentration", actorId: target.id, rollId: check.id, message,
      data: { passed, dc: save.dc, automatic, ...(result && { formula: check.formula, total: result.rolled.total, terms: result.rolled.terms, fairness: result.fairness }) },
    });
  }
  return damage;
}

/** Damage consumes the SDK's real hit ticket. No critical flag, AC, damage
 * formula, resource amount or save outcome is supplied by the caller. */
export function resolveWeaponStrike(input: Dnd5eSrdActionResolutionInput, attack: Resolution, strike: StrikeDamage, roll: Roll, savageAttacker = false): { resolution: Resolution } | { error: string } | undefined {
  const choice = input.targets![0]!;
  const outcome = dnd5eSrdCriticalOutcomesForCombatAction(attack.action.metadata.criticalOutcomes)
    .find((row) => row.targetActorId === choice.actor.id);
  if (!outcome || outcome.outcome === "unresolved") return { error: "The attack could not be resolved. Roll the attack separately." };
  attack.action.metadata.strike = true;
  if (outcome.outcome === "miss") {
    const resolution = withConcentration(choice.actor, choice.items, attack, roll, (verdict) => resolveDnd5eSrdAction({
      ...input, options: { ...input.options, saveOutcomes: { [choice.actor.id + ":concentration"]: verdict } },
    }));
    if (!resolution) return;
    resolution.action.metadata.strike = true;
    return { resolution };
  }
  const continuationId = attack.action.metadata.continuationId;
  if (typeof continuationId !== "string") return { error: "A confirmed weapon hit is needed to roll damage." };

  const actor = actorAfter(input.actor, attack);
  const target = actorAfter(choice.actor, attack);
  const items = (input.items ?? []).map((item: Item) => attack.itemUpdates.find((row) => row.id === item.id) ?? item);
  const formula = systemActionFormula(actor, items, strike.roll.id, {}, strike.calculationContext) ?? strike.roll.formula;
  const resolve = (rolled?: FairActionRollResult["rolled"], save?: "success" | "failure") => resolveDnd5eSrdAction({
    actor, items, combat: input.combat, now: input.now,
    roll: { ...strike.roll, formula },
    targets: [{ actor: target, items: choice.items, rollTotal: rolled?.total, rollTerms: rolled?.terms, strikeReduction: choice.strikeReduction }],
    options: {
      commit: true, consumeResources: false, applyEffect: true, continuationId,
      ...(savageAttacker && { savageAttacker }),
      ...(save && { saveOutcomes: { [target.id + ":concentration"]: save } }),
    },
  });
  const plan = resolve();
  if (plan.blocked || plan.pendingChoice || plan.rolls.length !== 1) {
    return { error: plan.blocked?.reason ?? "Roll this weapon's damage separately to complete its choices." };
  }
  const hit = roll(plan.rolls[0]!);
  if (!hit) return;
  const damage = resolve(hit.rolled);
  const applied = damage.effects.find((effect) => effect.type === "damage" && effect.targetActorId === target.id);
  if (damage.blocked || !applied) return { error: damage.blocked?.reason ?? "Unable to resolve damage for this target." };
  const final = withConcentration(target, choice.items, damage, roll, (verdict) => resolve(hit.rolled, verdict));
  if (!final) return;
  if (final.blocked || final.pendingSaves.length) return { error: "Review the weapon damage and saves separately." };
  return { resolution: combine(attack, final) };
}
