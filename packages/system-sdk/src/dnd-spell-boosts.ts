import { dndSpellBoost, dndSpellBoostChoices, dndSpellEffects, type DndSpellRollMode } from "@open-tabletop/api-contracts/dnd-spell-effects";
import type { Actor, Item } from "@open-tabletop/api-contracts";
import { normalizeConditionRecords } from "./dnd-condition-lifecycle.js";

type JsonRecord = Record<string, unknown>;
export type BoostedRoll = "attack-roll" | "saving-throw" | "ability-check" | "skill-check" | "tool-check" | "initiative";

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

/** Spells whose numbers change by themselves once cast. Homebrew copies keep their own manual handling. */
export function boostSpellId(item: Pick<Item, "type" | "data">): string | undefined {
  const id = item.data.compendiumId;
  return item.type === "spell" && typeof id === "string" && (dndSpellBoost(id) || dndSpellBoostChoices(id).length || id === "aid") ? id : undefined;
}

/** Aid raises the maximum by its own amount. A caster's healing bonuses only restore current Hit Points. */
export function aidMaximumIncrease({ data }: Pick<Item, "data">, slotLevel: number): number {
  const whole = (value: unknown, fallback: number) => Number.isSafeInteger(Number(value ?? undefined)) ? Number(value) : fallback;
  return whole(data.hitPointMaximumIncreaseFormula, 5) + whole(data.upcastFormula, 5) * Math.max(0, slotLevel - whole(data.level, 2));
}

export interface BoostTerm { label: string; formula: string }

/** Dice and flat numbers a roll gains, in casting order. */
export function spellRollTerms(actor: Pick<Actor, "data">, roll: BoostedRoll, options: { ability?: string; skill?: string } = {}): BoostTerm[] {
  const effects = dndSpellEffects(actor.data);
  const terms = effects.flatMap(({ name, boost }): BoostTerm[] => {
    const parts: Array<string | undefined> = [];
    if (roll === "attack-roll") parts.push(boost.attackDie);
    else if (roll === "saving-throw") {
      parts.push(boost.saveDie, boost.saves ? String(boost.saves) : undefined);
      const flat = options.ability && record(boost.savesBy)[options.ability];
      if (flat) parts.push(String(flat));
    } else if (boost.checkDie && (!boost.skill || boost.skill === options.skill)) parts.push(boost.checkDie);
    return parts.filter((part) => part !== undefined).map((part) => ({ label: name, formula: part.startsWith("-") ? part : `+${part}` }));
  });
  // The combat helper and older tables mark Bless as a condition.
  if ((roll === "saving-throw" || roll === "attack-roll") && !effects.some(({ spellId }) => spellId === "bless") &&
      normalizeConditionRecords(actor.data.conditions).some(({ id }) => id === "blessed")) terms.push({ label: "Blessed", formula: "+1d4" });
  return terms;
}

export const spellRollFormula = (...input: Parameters<typeof spellRollTerms>) => spellRollTerms(...input).map(({ formula }) => formula).join("");

export function spellRollModes(actor: Pick<Actor, "data">, roll: BoostedRoll, ability?: string): Record<DndSpellRollMode, string[]> {
  const modes: Record<DndSpellRollMode, string[]> = { advantage: [], disadvantage: [] };
  for (const { name, boost } of dndSpellEffects(actor.data)) {
    if (roll === "attack-roll") {
      if (boost.attackMode) modes[boost.attackMode].push(name);
      continue;
    }
    const rule = roll === "saving-throw" ? boost.saveMode : boost.checkMode;
    if (!rule) continue;
    const applies = ability ? rule.abilities === "all" || rule.abilities.some((entry) => entry === ability) : rule.abilities === "all" || rule.death;
    if (applies) modes[rule.mode].push(name);
  }
  return modes;
}

export function spellAttackedModes(target: Pick<Actor, "data">): Record<DndSpellRollMode, string[]> {
  const modes: Record<DndSpellRollMode, string[]> = { advantage: [], disadvantage: [] };
  for (const { name, boost } of dndSpellEffects(target.data)) if (boost.attacksAgainst) modes[boost.attacksAgainst].push(name);
  return modes;
}

/** Aid is the only boost that changes a stored number, so ending it must give the points back. */
export function withoutSpellHitPoints(data: JsonRecord, ended: unknown[]): JsonRecord {
  const added = ended.reduce<number>((sum, row) => {
    const value = record(row);
    return value.kind === "spellBoost" && typeof value.hitPointMaximum === "number" ? sum + value.hitPointMaximum : sum;
  }, 0);
  const hp = record(data.hp);
  if (!added || typeof hp.max !== "number") return data;
  const max = Math.max(1, hp.max - added);
  return { ...data, hp: { ...hp, max, ...(typeof hp.current === "number" && { current: Math.min(hp.current, max) }) } };
}
