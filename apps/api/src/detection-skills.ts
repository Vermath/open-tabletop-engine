import type { DetectionCheck, DetectionPassive, DetectionResult, StoredDetection } from "@open-tabletop/api-contracts";
import type { Actor } from "@open-tabletop/core";
import {
  applyDnd5eSrdCalculationOverridesToRolls, dnd5eSrdStealthArmor,
  dnd5eSrdFormulaOverride, dnd5eSrdPerception, dnd5eSrdSkillCheck, type Dnd5eSrdEffectiveCalculationOverride, type QuickRoll,
} from "@open-tabletop/system-sdk";
import { calculationOverrideContextForActor } from "./actor-runtime.js";
import { actorItems } from "./campaign-record-access.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import type { StateStore } from "./store.js";

function labels(value: unknown) {
  return Array.isArray(value) ? value.filter((label): label is string => typeof label === "string") : [];
}

function modeNotes(roll: QuickRoll, armor?: string) {
  return [
    ...labels(roll.metadata?.advantageSources).map(label => "Advantage from " + label),
    ...labels(roll.metadata?.disadvantageSources).map(label => "Disadvantage from " + (label === "Equipped armor" && armor ? armor : label)),
  ];
}

function overrideNote(override: Dnd5eSrdEffectiveCalculationOverride) {
  const source = { gm_manual: "GM", house_rule: "House rule", migration: "Migration", plugin: "Plugin" }[override.source];
  return `${source} override from ${override.baseValue} to ${override.effectiveValue} · ${override.reason}`;
}

export function detectionSkills(store: StateStore, actor: Actor) {
  const items = actorItems(store, actor);
  const overrides = calculationOverrideContextForActor(store, actor, items);
  const armor = dnd5eSrdStealthArmor(actor, items);
  const { roll: perception, base, adjustment, passive: score } = dnd5eSrdPerception(actor);
  const stealth = dnd5eSrdSkillCheck(actor, "stealth", items);

  function check(roll: QuickRoll, armorName?: string): DetectionCheck {
    const override = dnd5eSrdFormulaOverride(overrides, roll.id);
    if (override && overrides) {
      const [effective] = applyDnd5eSrdCalculationOverridesToRolls([roll], overrides);
      return { formula: effective!.formula, sources: [overrideNote(override)] };
    }
    return { formula: roll.formula, sources: modeNotes(roll, armorName) };
  }

  // Use the unmodified skill's flat bonus, including monster stat blocks,
  // Expertise and Exhaustion. Active-roll formula overrides affect Search
  // only. A numeric Passive Perception override sets the final score.
  const manual = overrides?.effective.find(row => row.target.kind === "number" && row.target.sheetPath === "passivePerception");
  const passive: DetectionPassive = manual
    ? { base, adjustment: 0, score: Number(manual.effectiveValue), sources: [overrideNote(manual)] }
    : { base, adjustment, score, sources: modeNotes(perception) };
  return { passive, perception: check(perception), stealth: check(stealth, armor?.name) };
}

export function rollDetection(check: DetectionCheck, checkedAt: string): NonNullable<StoredDetection["hide"]> {
  const { rolled, fairness } = rollFormulaWithFairness(check.formula);
  const faces = rolled.terms.flatMap(term => term.results ?? []);
  return { checkedAt, total: rolled.total, roll: { ...check, faces }, fairness };
}

export function visibleCheck(result?: DetectionResult): DetectionResult | undefined {
  if (!result) return;
  return { checkedAt: result.checkedAt, total: result.total, ...(result.roll && { roll: result.roll }), ...(result.spent && { spent: result.spent }) };
}
