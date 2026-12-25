import type { OpportunityMode, OpportunityResult } from "@open-tabletop/api-contracts";
import { createTimestamped, type Actor, type Combat, type DiceRoll, type StoredOpportunityAttack } from "@open-tabletop/core";
import {
  combineDnd5eSrdD20RollMode, dnd5eSrdTargetArmorClass, dnd5eSrdCriticalDamageFormula,
  dnd5eGreatWeaponBonus, dnd5eSrdNaturalD20FromRollTerms, resolveDnd5eSrdAction,
} from "@open-tabletop/system-sdk";
import { resolveDamageBatch } from "./dnd-damage-batch.js";
import { heldDice } from "./held-dice.js";
import { OpportunityError, changedOpportunity, type OpportunityContext } from "./opportunity-context.js";
import { isRecord } from "./route-input.js";
import { hashStableJson } from "./stable-json.js";
import { softensCritical } from "./soft-criticals.js";
import type { StateStore } from "./store.js";

export type OpportunityResolution = ReturnType<typeof resolveOpportunity>;

/** The roll and apply phases execute the same rules. Apply requires exactly
 * the previously inspected dice, including a concentration save if needed. */
export function resolveOpportunity(
  store: StateStore, userId: string, entry: StoredOpportunityAttack, context: OpportunityContext,
  option: number, mode: OpportunityMode, now: string,
) {
  const { campaignId, review } = entry;
  const { target, combat, choices, inventory } = context;
  const selected = choices[option];
  if (!selected) throw new OpportunityError("Choose an available melee attack.");
  const { actor, strike } = selected;
  const dice: DiceRoll[] = [];
  const held = heldDice(store, { actor, purpose: "opportunity" });
  function roll(formula: string, label: string) {
    if (review.result) {
      const prior = entry.dice[dice.length];
      if (prior?.formula !== formula || prior.label !== label) throw changedOpportunity();
      dice.push(prior);
      return prior;
    }
    const { rolled, fairness } = held.roll(formula);
    const value = createTimestamped("roll", {
      userId, campaignId, formula, label, terms: rolled.terms, total: rolled.total, fairness, visibility: "whisper" as const,
    });
    dice.push(value);
    return value;
  }

  const items = inventory.get(actor.id) ?? [];
  const recipient = { actor: target, items: inventory.get(target.id) ?? [], weaponTargeting: selected.targeting,
    criticalHitsBecomeNormalHits: softensCritical(store, combat, actor, target, [strike.damage]) };
  const resolve = (rollTotal?: number, naturalD20?: number) => {
    const resolution = resolveDnd5eSrdAction({
      actor, items, combat, now,
      roll: { ...strike.attack, metadata: { ...strike.attack.metadata, action: "reaction" } },
      targets: [{ ...recipient, rollTotal, naturalD20 }],
    });
    if (resolution.blocked) throw new OpportunityError(resolution.blocked.reason, 409);
    if (resolution.action.kind !== "reaction" || resolution.rolls.length !== 1 ||
        resolution.actorUpdates.length !== 1 || resolution.actorUpdates[0]?.actorId !== actor.id || resolution.itemUpdates.length) {
      throw new OpportunityError("Resolve this special attack manually.");
    }
    return resolution;
  };
  const base = resolve().rolls[0]!;
  const { d20 } = combineDnd5eSrdD20RollMode(
    [...base.advantageSources, ...(mode === "advantage" ? ["GM ruling"] : [])],
    [...base.disadvantageSources, ...(mode === "disadvantage" ? ["GM ruling"] : [])],
  );
  const formula = base.formula.replace(/^(?:1d20|2d20k[hl]1)/i, d20);
  const attack = roll(formula, "Opportunity attack");
  const natural = dnd5eSrdNaturalD20FromRollTerms(attack.terms);
  if (natural === undefined) throw new OpportunityError("Choose an attack with one kept d20.");
  const action = resolve(attack.total, natural);
  const outcomes = action.action.metadata.criticalOutcomes;
  const outcome = Array.isArray(outcomes) && outcomes.find(row => isRecord(row) && row.targetActorId === target.id);
  if (!isRecord(outcome) || !["hit", "critical-hit", "miss"].includes(String(outcome.outcome))) throw changedOpportunity();
  const criticalHit = outcome.finalCritical === true;
  const ac = dnd5eSrdTargetArmorClass(recipient, target, combat);
  const result: OpportunityResult = { option, mode, formula, natural, total: attack.total, ac,
    outcome: outcome.outcome === "miss" ? "miss" : criticalHit ? "critical-hit" : "hit" };

  const changed = new Map<string, Actor>([[actor.id, { ...actor, data: action.actorUpdates[0]!.after }]]);
  let tracker: Combat | undefined;
  if (result.outcome !== "miss") {
    // Damage belongs to this reaction, never to the actor's next normal
    // attack. The off-turn hit does not arm or consume a turn continuation.
    result.damageFormula = criticalHit ? dnd5eSrdCriticalDamageFormula(strike.damage) : strike.damage;
    const rolled = roll(result.damageFormula, "Opportunity damage");
    const weapon = items.find((item) => strike.attack.id === "item-" + item.id + "-attack");
    const bonus = weapon && dnd5eGreatWeaponBonus(actor, weapon, "item-" + weapon.id + "-damage", rolled.terms);
    result.raw = Math.max(0, rolled.total);
    const amount = Math.max(0, rolled.total + (bonus ?? 0));
    if (amount > result.raw) result.greatWeaponBonus = amount - result.raw;
    if (!Number.isSafeInteger(amount) || amount > 9999) throw new OpportunityError("Review this weapon's damage formula.");
    const state = { ...store.state, actors: store.state.actors.map(a => changed.get(a.id) ?? a) };
    const damage = resolveDamageBatch({
      state, campaignId, combat, now,
      hits: [{ actorId: target.id, components: [{ amount, damageType: strike.damageType }], criticalHit }],
      rollSave: (_, save) => roll(save.formula, "Opportunity concentration").total,
    });
    tracker = damage.combat;
    for (const update of damage.actors) changed.set(update.id, update);
    const hit = damage.outcomes[0]!;
    result.damage = hit.totalDamage;
    result.absorbed = hit.absorbedByTemporaryHitPoints;
    result.hpAfter = hit.hitPointsAfter;
    if (hit.lifecycle) result.lifeState = hit.lifecycle.state;
    if (hit.concentration) {
      // The batch can also carry internal bookkeeping for automatic
      // failures. Keep the saved review within the public review schema.
      const { passed, dc, total } = hit.concentration;
      result.concentration = { passed, ...(dc !== undefined && { dc }), ...(total !== undefined && { total }) };
    }
    if (hit.totalDamage) action.effects.push({
      type: "damage", targetActorId: target.id, targetActorName: target.name, damageType: strike.damageType, amount: hit.totalDamage,
    });
  }
  if (review.result && (dice.length !== entry.dice.length || hashStableJson(review.result) !== hashStableJson(result))) {
    throw changedOpportunity();
  }
  return { actor, action, result, dice, tracker, actors: [...changed.values()] };
}
