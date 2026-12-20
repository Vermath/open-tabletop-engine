import type { DetectionCheck, DetectionPassive, DetectionResult, StoredDetection } from "@open-tabletop/api-contracts";
import type { Actor } from "@open-tabletop/core";
import {
  applyDnd5eSrdCalculationOverridesToRolls, combineDnd5eSrdD20RollMode, dnd5eSrdArmorClass,
  dnd5eSrdFormulaOverride, dnd5eSrdPerception, dnd5eSrdSkillCheck, type Dnd5eSrdEffectiveCalculationOverride, type QuickRoll,
} from "@open-tabletop/system-sdk";
import { calculationOverrideContextForActor } from "./actor-runtime.js";
import { actorItems } from "./campaign-record-access.js";
import { rollFormulaWithFairness } from "./fair-dice.js";
import type { StateStore } from "./store.js";

function labels(value: unknown) {
  return Array.isArray(value) ? value.filter((label): label is string => typeof label === "string") : [];
}

function skillMode(roll: QuickRoll, armor?: string) {
  return combineDnd5eSrdD20RollMode(
    labels(roll.metadata?.advantageSources),
    [...labels(roll.metadata?.disadvantageSources), ...(armor ? [armor] : [])],
  );
}

function modeNotes(mode: ReturnType<typeof skillMode>) {
  return [
    ...mode.advantageSources.map(label => "Advantage from " + label),
    ...mode.disadvantageSources.map(label => "Disadvantage from " + label),
  ];
}

function overrideNote(override: Dnd5eSrdEffectiveCalculationOverride) {
  return `${override.source} override from ${override.baseValue} to ${override.effectiveValue} · ${override.reason}`;
}

const d20 = /^(?:1d20|2d20k[hl]1)/u;

export function detectionSkills(store: StateStore, actor: Actor) {
  const items = actorItems(store, actor);
  const overrides = calculationOverrideContextForActor(store, actor, items);
  const armor = dnd5eSrdArmorClass(actor, items);
  const { roll: perception, passive: base } = dnd5eSrdPerception(actor);
  const stealth = dnd5eSrdSkillCheck(actor, "stealth");
  const perceptionMode = skillMode(perception);
  const stealthMode = skillMode(stealth, armor.stealthDisadvantage ? armor.armorName : undefined);

  function check(roll: QuickRoll, mode: ReturnType<typeof skillMode>): DetectionCheck {
    const override = dnd5eSrdFormulaOverride(overrides, roll.id);
    if (override && overrides) {
      const [effective] = applyDnd5eSrdCalculationOverridesToRolls([roll], overrides);
      return { formula: effective!.formula, sources: [overrideNote(override)] };
    }
    return { formula: roll.formula.replace(d20, mode.d20), sources: modeNotes(mode) };
  }

  // Use the unmodified skill's flat bonus, including monster stat blocks,
  // Expertise and Exhaustion. Active-roll formula overrides affect Search
  // only. A numeric Passive Perception override sets the final score.
  const manual = overrides?.effective.find(row => row.target.kind === "number" && row.target.sheetPath === "passivePerception");
  const adjustment = perceptionMode.mode === "normal" ? 0 : perceptionMode.mode === "advantage" ? 5 : -5;
  const passive: DetectionPassive = manual
    ? { base, adjustment: 0, score: Number(manual.effectiveValue), sources: [overrideNote(manual)] }
    : { base, adjustment, score: base + adjustment, sources: modeNotes(perceptionMode) };
  return { passive, perception: check(perception, perceptionMode), stealth: check(stealth, stealthMode) };
}

export function rollDetection(check: DetectionCheck, checkedAt: string): NonNullable<StoredDetection["hide"]> {
  const { rolled, fairness } = rollFormulaWithFairness(check.formula);
  const faces = rolled.terms.flatMap(term => term.results ?? []);
  return { checkedAt, total: rolled.total, roll: { ...check, faces }, fairness };
}

export function visibleCheck(result?: DetectionResult): DetectionResult | undefined {
  if (!result) return;
  return { checkedAt: result.checkedAt, total: result.total, ...(result.roll && { roll: result.roll }) };
}
