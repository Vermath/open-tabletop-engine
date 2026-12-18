import { rollFormula } from "@open-tabletop/dice-engine";
import type { DeclarativeSystemRoll } from "@open-tabletop/core";
import { parseDeclarativeScalar, type DeclarativeFieldInput } from "./declarative-system-client.js";
import { checkSheet, type SheetDraft } from "./sheet-builder-model.js";

export type SampleInputs = Record<string, DeclarativeFieldInput>;

interface SampleRoll {
  id: string;
  label: string;
  formula: string;
  modifier: number;
  cost?: { key: string; label: string; before: number; after: number; amount: number };
  problem?: string;
}

export interface SampleResult { roll: SampleRoll; faces: number[]; total: number; inputs: SampleInputs }

export function sampleValue(key: string, initial: number | string | boolean, inputs: SampleInputs) {
  if (Object.hasOwn(inputs, key)) return inputs[key]!;
  return typeof initial === "number" ? String(initial) : initial;
}

function projectRoll(draft: SheetDraft, values: Map<string, number>, input: DeclarativeSystemRoll): SampleRoll {
  const { dice, cost, id, label } = input;
  const modifier = Number(dice.addFields.reduce((sum, [key]) => sum + BigInt(values.get(key!)!), BigInt(dice.bonus)));
  const formula = dice.count + "d" + dice.sides + (modifier > 0 ? "+" + modifier : modifier < 0 ? String(modifier) : "");
  const result: SampleRoll = { id, label, formula, modifier };
  if (cost) {
    const field = draft.fields.find((row) => row.path[0] === cost.path[0])!;
    const key = field.path[0];
    const before = values.get(key)!;
    const after = before - cost.amount;
    result.cost = { key, label: field.label, before, after, amount: cost.amount };
    if (field.schema.type === "integer" && after < field.schema.minimum) {
      result.problem = "Need " + (field.schema.minimum + cost.amount) + " " + field.label + " to roll.";
    }
  }
  return result;
}

/** Sandbox values and results never touch a live actor or a chat command. */
export function sampleRolls(draft: SheetDraft, inputs: SampleInputs): { rolls: SampleRoll[]; problem?: string } {
  const checked = checkSheet(draft);
  if (!checked.ok) return { rolls: [], problem: "Finish the sheet to try its rolls." };
  const values = new Map<string, number>();
  for (const { path: [key], schema, value, label } of draft.fields) {
    try {
      const parsed = parseDeclarativeScalar(schema, sampleValue(key, value, inputs));
      if (typeof parsed === "number") values.set(key, parsed);
    } catch (error) {
      return { rolls: [], problem: label + " · " + (error instanceof Error ? error.message : "Check the sample value.") };
    }
  }
  return { rolls: draft.rolls.map((roll) => projectRoll(draft, values, roll)) };
}

export function trySampleRoll(roll: SampleRoll, inputs: SampleInputs, rng?: () => number): SampleResult {
  if (roll.problem) throw new Error(roll.problem);
  const result = rollFormula(roll.formula, { rng });
  return {
    roll, total: result.total, faces: result.terms[0]?.results ?? [],
    inputs: roll.cost ? { ...inputs, [roll.cost.key]: String(roll.cost.after) } : inputs,
  };
}
