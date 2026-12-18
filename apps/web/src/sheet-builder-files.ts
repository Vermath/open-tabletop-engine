import type { DeclarativeSystemManifest, DeclarativeSystemRoll, SystemManifestIdentity } from "@open-tabletop/core";
import { plainBuilderText } from "./builder-device-draft.js";
import { checkSheet, safeKey, sheetDice, sheetLimits, type SheetDraft, type SheetField } from "./sheet-builder-model.js";

const tooLarge = "Choose a sheet file of 64 KiB or less.";
function unsupported(): never {
  throw new Error("Choose a JSON file saved by Sheet builder. Other rules packages can use Install rules manifest.");
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : unsupported();
}
function list(value: unknown, max: number): unknown[] {
  return Array.isArray(value) && value.length <= max ? value : unsupported();
}
function text(value: unknown) {
  return typeof value === "string" ? value : unsupported();
}
function number(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) ? value : unsupported();
}
function flag(value: unknown) {
  return typeof value === "boolean" ? value : unsupported();
}
function path(value: unknown): [string] {
  const key = text(list(value, 1)[0]);
  return safeKey(key) ? [key] : unsupported();
}

function readField(value: unknown, properties: Record<string, unknown>, defaults: Record<string, unknown>): SheetField {
  const input = record(value);
  const field = { path: path(input.path), label: text(input.label), editable: flag(input.editable) };
  const key = field.path[0];
  if (!Object.hasOwn(properties, key) || !Object.hasOwn(defaults, key)) return unsupported();
  const schema = record(properties[key]);
  const start = defaults[key];
  switch (schema.type) {
    case "integer": return { ...field, schema: { type: "integer", minimum: number(schema.minimum), maximum: number(schema.maximum) }, value: number(start) };
    case "boolean": return { ...field, schema: { type: "boolean" }, value: flag(start) };
    case "string": return {
      ...field, value: text(start), schema: {
        type: "string", maxLength: number(schema.maxLength),
        ...(schema.enum !== undefined && { enum: list(schema.enum, sheetLimits.choices).map(text) }),
      },
    };
    default: return unsupported();
  }
}

function readRoll(value: unknown): DeclarativeSystemRoll {
  const input = record(value);
  const dice = record(input.dice);
  const sides = sheetDice.find((item) => item === dice.sides);
  if (!sides) return unsupported();
  const roll: DeclarativeSystemRoll = {
    id: text(input.id), label: text(input.label),
    dice: { count: number(dice.count), sides, bonus: number(dice.bonus), addFields: list(dice.addFields, sheetLimits.modifiers).map(path) },
  };
  if (input.cost !== undefined) {
    const cost = record(input.cost);
    roll.cost = { path: path(cost.path), amount: number(cost.amount) };
  } else if (Object.hasOwn(input, "cost")) roll.cost = undefined; // Editor just removed a cost.
  return roll;
}

// Traverse the bounded generated shape only. Unknown or unsupported fields
// cannot quietly disappear, become live code or enter another registration.
function exactShape(expected: unknown, actual: unknown): boolean {
  if (expected === null || typeof expected !== "object") return expected === actual;
  if (Array.isArray(expected)) return Array.isArray(actual) && expected.length === actual.length &&
    expected.every((entry, index) => exactShape(entry, actual[index]));
  const candidate = record(actual);
  return Object.keys(expected).length === Object.keys(candidate).length &&
    Object.entries(expected).every(([key, item]) => Object.hasOwn(candidate, key) && exactShape(item, candidate[key]));
}

/** Unfinished designs can have missing labels and inconsistent limits.
 * Validate storage shape and keys here. The normal review still runs before
 * practice rolls, downloads or registration. */
export function recoverableSheet(value: unknown): value is SheetDraft {
  try {
    const input = record(value);
    const draft: SheetDraft = {
      id: text(input.id), name: text(input.name), version: text(input.version),
      fields: list(input.fields, sheetLimits.fields).map((item) => {
        const field = record(item);
        const [key] = path(field.path);
        return readField(field, { [key]: field.schema }, { [key]: field.value });
      }),
      rolls: list(input.rolls, sheetLimits.rolls).map(readRoll),
    };
    if (!plainBuilderText(draft.id, 64) || !plainBuilderText(draft.name, 120) || !plainBuilderText(draft.version, 64)
      || new Set(draft.fields.map(({ path }) => path[0])).size !== draft.fields.length
      || new Set(draft.rolls.map(({ id }) => id)).size !== draft.rolls.length
      || draft.rolls.some((roll) => !safeKey(roll.id) || !plainBuilderText(roll.label, 128))
      || draft.fields.some((field) => !plainBuilderText(field.label, 128)
        || (typeof field.value === "string" && !plainBuilderText(field.value, sheetLimits.text))
        || (field.schema.type === "string" && field.schema.enum?.some((entry) => !plainBuilderText(entry, sheetLimits.text))))
    ) return false;
    return exactShape(draft, value) && new TextEncoder().encode(JSON.stringify(draft)).length <= sheetLimits.bytes;
  } catch { return false; }
}

export function reopenSheet(json: string): SheetDraft {
  if (json.length > sheetLimits.bytes || new TextEncoder().encode(json).length > sheetLimits.bytes) throw new Error(tooLarge);
  let input: Record<string, unknown>;
  try { input = record(JSON.parse(json)); }
  catch { throw new Error("Open a valid JSON sheet file."); }
  const def = record(input.definition);
  const properties = record(record(record(input.schemas).actor).properties);
  const defaults = record(def.actorDefaults);
  const draft: SheetDraft = {
    id: text(input.id), name: text(input.name), version: text(input.version),
    fields: list(record(def.sheet).fields, sheetLimits.fields).map((item) => readField(item, properties, defaults)),
    rolls: list(def.quickRolls, sheetLimits.rolls).map(readRoll),
  };
  const result = checkSheet(draft);
  if (!result.ok) throw new Error(result.message);
  if (!exactShape(result.manifest, input)) return unsupported();
  return draft;
}

export async function readSheetFile(file: File) {
  if (file.size > sheetLimits.bytes) throw new Error(tooLarge);
  let content: string;
  try { content = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
  catch { throw new Error("Choose a readable UTF-8 JSON file."); }
  return reopenSheet(content);
}

function canonical(value: unknown): string {
  if (!value || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const data = record(value);
  return "{" + Object.keys(data).sort().map((key) => JSON.stringify(key) + ":" + canonical(data[key])).join(",") + "}";
}

/** Compare the exact reviewed package with the host identity before offering binding. */
export async function sheetIdentity(manifest: DeclarativeSystemManifest): Promise<SystemManifestIdentity> {
  const data = new TextEncoder().encode(canonical(JSON.parse(JSON.stringify(manifest))));
  const digest = await crypto.subtle.digest("SHA-256", data);
  const checksum = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return { systemId: manifest.id, version: manifest.version, checksum };
}
