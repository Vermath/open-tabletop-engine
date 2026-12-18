import type {
  DeclarativeScalarSchema, DeclarativeSystemField, DeclarativeSystemManifest, DeclarativeSystemRoll,
} from "@open-tabletop/core";
import { parseDeclarativeScalar } from "./declarative-system-client.js";

export const sheetLimits = { bytes: 65_536, fields: 32, rolls: 32, choices: 16, modifiers: 4, count: 20, text: 1_000 } as const;
export const sheetDice = [4, 6, 8, 10, 12, 20, 100] as const satisfies readonly DeclarativeSystemRoll["dice"]["sides"][];
export type FieldKind = "integer" | "string" | "choice" | "boolean";
export const fieldNames: Record<FieldKind, string> = { integer: "Number", string: "Text", choice: "Choice", boolean: "Checkbox" };
export interface SheetField extends DeclarativeSystemField {
  path: [string];
  schema: DeclarativeScalarSchema;
  value: string | number | boolean;
}
export interface SheetDraft {
  id: string;
  name: string;
  version: string;
  fields: SheetField[];
  rolls: DeclarativeSystemRoll[];
}
export type BuilderStep = "system" | "fields" | "rolls" | "preview" | "setup";
export type SheetCheck =
  | { ok: true; manifest: DeclarativeSystemManifest; json: string; bytes: number }
  | { ok: false; message: string; step: "system" | "fields" | "rolls"; key?: string };

export function safeKey(text: string) {
  return text.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(text) &&
    text !== "prototype" && !Object.hasOwn(Object.prototype, text);
}

export function systemKey(name: string): string {
  const key = name.normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").slice(0, 64).replace(/^-|-$/g, "");
  return key && !safeKey(key) ? "my-" + key : key;
}

export function nextKey(prefix: string, keys: string[]) {
  let next = 1;
  while (keys.includes(prefix + "-" + next)) next++;
  return prefix + "-" + next;
}

export function fieldKind(field: SheetField): FieldKind {
  if (field.schema.type === "string" && field.schema.enum) return "choice";
  return field.schema.type === "number" ? "integer" : field.schema.type;
}

export function makeField(key: string, kind: FieldKind, label = ""): SheetField {
  const base = { path: [key] as [string], label, editable: true };
  switch (kind) {
    case "integer": return { ...base, schema: { type: "integer", minimum: 0, maximum: 6 }, value: 3 };
    case "boolean": return { ...base, schema: { type: "boolean" }, value: false };
    case "choice": return { ...base, schema: { type: "string", maxLength: 64, enum: ["Ready", "Tired"] }, value: "Ready" };
    case "string": return { ...base, schema: { type: "string", maxLength: 80 }, value: "" };
  }
}

export function makeRoll(id: string, label = ""): DeclarativeSystemRoll {
  return { id, label, dice: { count: 1, sides: 20, bonus: 0, addFields: [] } };
}

export function linkedRolls(draft: SheetDraft, key: string): DeclarativeSystemRoll[] {
  return draft.rolls.filter((roll) => roll.cost?.path[0] === key || roll.dice.addFields.some(([id]) => id === key));
}

export function moveEntry<T>(rows: T[], index: number, step: -1 | 1): T[] {
  const target = index + step;
  if (target < 0 || target >= rows.length || index < 0 || index >= rows.length) return rows;
  const next = rows.slice();
  next.splice(target, 0, ...next.splice(index, 1));
  return next;
}

function fieldProblem(field: SheetField) {
  const { schema, value } = field;
  if (!field.label.trim() || field.label.length > 128) return "Give this field a label of 1–128 characters.";
  if (field.path.length !== 1 || !safeKey(field.path[0])) return "Choose a safe field key.";
  if (schema.type === "integer") {
    if (![schema.minimum, schema.maximum].every(Number.isSafeInteger)) return "Use whole numbers for both limits.";
    if (schema.minimum > schema.maximum) return "The minimum can’t exceed the maximum.";
    if (typeof value !== "number" || !Number.isSafeInteger(value)) return "Enter a whole number for the starting value.";
  } else if (schema.type === "string") {
    if (!Number.isInteger(schema.maxLength) || schema.maxLength < 1 || schema.maxLength > sheetLimits.text) {
      return "Set the text limit between 1 and 1,000.";
    }
    if (schema.enum && (schema.enum.length < 2 || schema.enum.length > sheetLimits.choices
      || schema.enum.some((entry) => !entry.trim() || entry.length > schema.maxLength)
      || new Set(schema.enum).size !== schema.enum.length)) return "Add 2–16 distinct choices that fit the text limit.";
    if (typeof value !== "string") return "Enter starting text.";
  } else if (schema.type !== "boolean") return "Use a supported field type.";
  try {
    parseDeclarativeScalar(schema, typeof value === "number" ? String(value) : value);
  } catch (error) {
    return error instanceof Error ? error.message : "Check the field’s starting value.";
  }
}

function rollProblem(roll: DeclarativeSystemRoll, fields: SheetField[]) {
  const { dice, cost } = roll;
  if (!roll.label.trim() || roll.label.length > 128) return "Name this roll in 1–128 characters.";
  if (!safeKey(roll.id)) return "Choose a safe roll key.";
  if (!Number.isInteger(dice.count) || dice.count < 1 || dice.count > sheetLimits.count || !sheetDice.includes(dice.sides)) {
    return "Choose 1–20 dice with supported sides.";
  }
  if (!Number.isSafeInteger(dice.bonus)) return "Enter a whole number for the fixed bonus.";
  if (dice.addFields.length > sheetLimits.modifiers || new Set(dice.addFields.map(([id]) => id)).size !== dice.addFields.length) {
    return "Choose up to four different number fields.";
  }
  let floor = BigInt(dice.bonus);
  let ceiling = floor + BigInt(dice.count * dice.sides);
  for (const path of dice.addFields) {
    const field = fields.find((row) => row.path[0] === path[0]);
    if (path.length !== 1 || field?.schema.type !== "integer") return "A modifier needs an existing number field.";
    floor += BigInt(field.schema.minimum);
    ceiling += BigInt(field.schema.maximum);
  }
  if (floor < BigInt(Number.MIN_SAFE_INTEGER) || ceiling > BigInt(Number.MAX_SAFE_INTEGER)) return "The roll can exceed safe integer limits.";
  if (cost) {
    const field = fields.find((row) => row.path[0] === cost.path[0]);
    if (cost.path.length !== 1 || field?.schema.type !== "integer" || field.schema.minimum < 0) {
      return "A cost needs a number field with a minimum of zero or more.";
    }
    if (!Number.isSafeInteger(cost.amount) || cost.amount < 1 || cost.amount > field.schema.maximum - field.schema.minimum) {
      return "The cost must be a positive whole number within the resource’s range.";
    }
  }
}

export function checkSheet(draft: SheetDraft): SheetCheck {
  const { fields, rolls } = draft;
  if (!draft.name.trim() || draft.name.length > 120) return { ok: false, step: "system", message: "Name your system in 1–120 characters." };
  if (!safeKey(draft.id)) return { ok: false, step: "system", message: "Use lowercase letters, numbers and single hyphens in the system ID." };
  if (draft.version.length > 64 || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(draft.version)) {
    return { ok: false, step: "system", message: "Use a version like 1.0.0." };
  }
  if (!fields.length || fields.length > sheetLimits.fields) return { ok: false, step: "fields", message: "Include 1–32 sheet fields." };
  if (rolls.length > sheetLimits.rolls) return { ok: false, step: "rolls", message: "Keep up to 32 quick rolls." };
  const fieldKeys = new Set<string>();
  for (const field of fields) {
    const key = field.path[0];
    const problem = fieldKeys.has(key) ? "Field keys must be unique." : fieldProblem(field);
    if (problem) return { ok: false, step: "fields", key, message: (field.label.trim() || "New field") + " · " + problem };
    fieldKeys.add(key);
  }
  const rollKeys = new Set<string>();
  for (const roll of rolls) {
    const problem = rollKeys.has(roll.id) ? "Roll keys must be unique." : rollProblem(roll, fields);
    if (problem) return { ok: false, step: "rolls", key: roll.id, message: (roll.label.trim() || "New roll") + " · " + problem };
    rollKeys.add(roll.id);
  }
  const costs = rolls.some((roll) => !!roll.cost);
  const manifest: DeclarativeSystemManifest = {
    id: draft.id, name: draft.name.trim(), version: draft.version, compatibleCore: ">=0.3.0 <0.4.0", entrypoints: {},
    schemas: {
      actor: {
        type: "object", additionalProperties: false, required: [...fieldKeys],
        properties: Object.fromEntries(fields.map((field) => [field.path[0], field.schema])),
      },
      item: { type: "object", additionalProperties: false, required: [], properties: {} },
    },
    definition: {
      kind: "declarative-v1", actorTypes: ["character"], itemTypes: ["gear"],
      actorDefaults: Object.fromEntries(fields.map((field) => [field.path[0], field.value])),
      itemDefaults: {},
      sheet: { fields: fields.map(({ label, path, editable }) => ({ path, label: label.trim(), editable })) },
      quickRolls: rolls.map(({ id, label, dice, cost }) => ({ id, label: label.trim(), dice, ...(cost && { cost }) })),
    },
    permissions: ["actor.read"],
    capabilities: ["data-model", "actor-sheet"],
  };
  if (costs || fields.some((field) => field.editable)) manifest.permissions.push("actor.updateOwned");
  if (rolls.length) {
    manifest.permissions.push("dice.roll", "chat.write");
    manifest.capabilities.push("quick-rolls");
  }
  if (costs) manifest.capabilities.push("actions");
  const json = JSON.stringify(manifest);
  const bytes = new TextEncoder().encode(json).length;
  if (bytes > sheetLimits.bytes) return { ok: false, step: "fields", message: "This file exceeds 64 KiB. Shorten labels, options or starting text." };
  return { ok: true, manifest, json, bytes };
}
