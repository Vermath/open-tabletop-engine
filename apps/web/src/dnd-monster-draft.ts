import type { ContentImportLicense } from "@open-tabletop/core";
import { builderText as text, monsterSizes, only } from "./dnd-builder-inputs.js";
import type { DndMonsterOverrides } from "./dnd-monster-variant-panel.js";

// Local fields hold exactly what the GM typed, including unfinished rows.
// The server's parsed overrides and base stat blocks never enter this shape.
export const overrideKinds = {
  size: "size", creatureType: "text", alignment: "text", armorClass: "number", initiative: "number",
  hitPoints: "number", hitDice: "text", challengeRating: "text", xp: "number", proficiencyBonus: "number",
  speed: "map", abilities: "map", savingThrows: "map", skills: "map", actions: "actions",
  senses: "list", languages: "list", gear: "list", traits: "named", reactions: "named", legendaryActions: "named",
  manualAdjudication: "text",
} as const satisfies Record<keyof DndMonsterOverrides, string>;
export type OverrideFields = Partial<Record<keyof DndMonsterOverrides, string>>;
type Reference = { id: string; version: string };
type Base = Reference & { kind: "bundled" | "campaign" };
export interface VariantIdentity {
  name: string;
  summary: string;
  sourceName: string;
  sourceVersion: string;
  contentVersion: string;
  license: ContentImportLicense;
}
export interface TemplateInput {
  name: string;
  description: string;
  overrides: OverrideFields;
}
export interface VariantInput {
  identity: VariantIdentity;
  base?: Base;
  template?: Reference;
  overrides: OverrideFields;
}

export const emptyTemplate: TemplateInput = { name: "", description: "", overrides: {} };
export const emptyVariant: VariantInput = {
  identity: {
    name: "", summary: "", sourceName: "Campaign homebrew", sourceVersion: "1", contentVersion: "1.0.0",
    license: { name: "Private home game", usage: "private_home_game" },
  },
  overrides: {},
};

function validFields(value: unknown) {
  return only(value, Object.keys(overrideKinds)) && Object.entries(value).every(([key, input]) => {
    if (!text(input)) return false;
    const kind = overrideKinds[key as keyof OverrideFields];
    if (kind === "number") return input === "" || (/^-?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?$/i.test(input) && Number.isFinite(Number(input)));
    return kind !== "size" || !input || monsterSizes.includes(input);
  });
}

export function validTemplateInput(value: unknown): value is TemplateInput {
  return only(value, ["name", "description", "overrides"]) && text(value.name) && text(value.description) && validFields(value.overrides);
}

function reference(value: unknown, base: boolean) {
  return only(value, base ? ["kind", "id", "version"] : ["id", "version"]) &&
    (!base || value.kind === "campaign" || value.kind === "bundled") &&
    [value.id, value.version].every((part) => text(part) && part.trim() && part.length <= 256);
}

export function validVariantInput(value: unknown): value is VariantInput {
  if (!only(value, ["identity", "overrides", "base", "template"]) || !validFields(value.overrides)) return false;
  const { identity, base, template } = value;
  const labels = ["name", "summary", "sourceName", "sourceVersion", "contentVersion"];
  return only(identity, [...labels, "license"]) && labels.every((field) => text(identity[field])) &&
    only(identity.license, ["name", "usage"]) && text(identity.license.name) &&
    (identity.license.usage === "private_home_game" || identity.license.usage === "user_provided" || identity.license.usage === "open") &&
    (base === undefined || reference(base, true)) && (template === undefined || reference(template, false));
}

export function baseReference({ id, version, kind }: Base): Base {
  return { id, version, kind };
}

/** Never substitute the first available monster or silently drop a removed template. */
export function monsterChoices<B extends Base, T extends Reference>(draft: VariantInput | undefined, bases: B[], templates: T[]) {
  const { base: original, template: scaling } = draft ?? emptyVariant;
  const base = original ? bases.find((row) => row.id === original.id && row.kind === original.kind &&
    row.version === original.version) : draft ? undefined : bases[0];
  const template = scaling && templates.find((row) => row.id === scaling.id && row.version === scaling.version);
  return { base, template, missingBase: !!draft && !base, missingTemplate: !!scaling && !template };
}
