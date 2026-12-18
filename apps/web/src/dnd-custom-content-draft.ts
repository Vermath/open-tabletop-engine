import type { ContentImportLicense } from "@open-tabletop/core";
import { plainBuilderText } from "./builder-device-draft.js";
import { builderText, formatList, monsterSizes, only, parseList, parseNamedFeatures, unparsedLines } from "./dnd-builder-inputs.js";

export const dndCustomContentKinds = ["monster", "spell", "item", "feat", "species", "background", "subclass", "condition"] as const;
export type DndCustomContentKind = (typeof dndCustomContentKinds)[number];

export interface DndCustomContentDraft {
  kind: DndCustomContentKind;
  name: string;
  summary: string;
  sourceName: string;
  sourceVersion: string;
  contentVersion: string;
  license: ContentImportLicense;
  data: Record<string, unknown>;
}

export interface DndCustomContentIssue {
  path: string;
  code: string;
  message: string;
}

export const abilityNames = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"] as const;
export const schools = ["abjuration", "conjuration", "divination", "enchantment", "evocation", "illusion", "necromancy", "transmutation"];
export const itemCategories = ["weapon", "armor", "adventuring-gear", "tool", "consumable", "treasure"];
export const featCategories = ["origin", "general", "fighting-style", "epic-boon"];
export const progressions = ["none", "full", "half", "third", "pact"];
export const stackingRules = ["replace", "refresh", "stack", "manual"];

export type CustomInput = DndCustomContentDraft & { missingLicenseUrl?: true };

export function defaultDndCustomContentDraft(kind: DndCustomContentKind): DndCustomContentDraft {
  const common = {
    kind,
    name: "",
    summary: "",
    sourceName: "Campaign homebrew",
    sourceVersion: "1",
    contentVersion: "1.0.0",
    license: { name: "Private home game", usage: "private_home_game" as const }
  };
  const dataByKind: Record<DndCustomContentKind, Record<string, unknown>> = {
    monster: { size: "medium", creatureType: "Humanoid", armorClass: 10, hitPoints: 1, hitDice: "1d8", challengeRating: "0", proficiencyBonus: 2, speed: { walk: 30 }, abilities: Object.fromEntries(abilityNames.map((ability) => [ability, 10])), actions: [] },
    spell: { level: 0, school: "evocation", castingTime: "1 action", range: "Self", duration: "Instantaneous", description: "", classes: [], components: { verbal: true, somatic: false }, ritual: false, concentration: false },
    item: { category: "adventuring-gear", description: "", costGp: 0, weightLb: 0, properties: [], requiresAttunement: false, consumable: false },
    feat: { category: "origin", description: "", prerequisites: [], repeatable: false, benefits: [] },
    species: { description: "", creatureType: "Humanoid", sizeOptions: ["medium"], speed: { walk: 30 }, traits: [], languages: [] },
    background: { description: "", abilityScoreOptions: [], skillProficiencies: [], originFeat: "", startingEquipment: [] },
    subclass: { description: "", parentClass: "", selectionLevel: 3, spellcastingProgression: "none", features: [] },
    condition: { description: "", effects: [], stacking: "manual" }
  };
  return { ...common, data: dataByKind[kind] };
}

export function parseCustomFeatureRows(value: string): Array<{ level: number; name: string; description: string }> {
  return value.split(/\r?\n/).flatMap((line) => {
    const [levelText, name, ...descriptionParts] = line.split("|").map((part) => part.trim());
    const level = Number(levelText);
    const description = descriptionParts.join(" | ");
    return levelText && Number.isInteger(level) && name && description ? [{ level, name, description }] : [];
  });
}

export function blankCustomInput(kind: DndCustomContentKind): CustomInput {
  const input = defaultDndCustomContentDraft(kind);
  // All list controls start as text. Existing records retain their structured
  // arrays, including optional server fields, until explicitly edited.
  for (const [key, value] of Object.entries(input.data)) {
    if (Array.isArray(value)) input.data[key] = formatList(value);
  }
  return input;
}

type Check = (value: unknown) => boolean;
const optional = (check: Check): Check => (value) => value === undefined || check(value);
const choice = (values: readonly string[]): Check => (value) => typeof value === "string" && values.includes(value);
const numeric: Check = (value) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1_000_000_000;
const flag: Check = (value) => typeof value === "boolean";
const rows: Check = (value) => typeof value === "string" && plainBuilderText(value, 420_000);

function fields(rules: Record<string, Check>): Check {
  const keys = Object.keys(rules);
  return (value) => only(value, keys) && keys.every((key) => rules[key]!(value[key]));
}

const walk = fields({ walk: numeric });
const maybeText = optional(builderText);
const dataRules: Record<DndCustomContentKind, Record<string, Check>> = {
  monster: {
    size: choice(monsterSizes), creatureType: builderText, armorClass: numeric, hitPoints: numeric, hitDice: builderText,
    challengeRating: builderText, proficiencyBonus: numeric, speed: walk, senses: maybeText, languages: maybeText,
    abilities: fields(Object.fromEntries(abilityNames.map((ability) => [ability, numeric]))), actions: rows, traits: optional(rows)
  },
  spell: {
    level: numeric, school: choice(schools), castingTime: builderText, range: builderText, duration: builderText,
    classes: builderText, components: fields({ verbal: flag, somatic: flag, material: maybeText }), ritual: flag,
    concentration: flag, damageFormula: maybeText, description: builderText, higherLevels: maybeText
  },
  item: {
    category: choice(itemCategories), costGp: numeric, weightLb: numeric, properties: builderText, damageFormula: maybeText,
    damageType: maybeText, ammunitionType: maybeText, requiresAttunement: flag, consumable: flag, description: builderText
  },
  feat: { category: choice(featCategories), repeatable: flag, prerequisites: builderText, benefits: rows, description: builderText },
  species: { creatureType: builderText, sizeOptions: builderText, speed: walk, languages: builderText, traits: rows, description: builderText },
  background: {
    abilityScoreOptions: builderText, skillProficiencies: builderText, originFeat: builderText, toolProficiency: maybeText,
    startingEquipment: builderText, startingGp: optional(numeric), description: builderText
  },
  subclass: {
    parentClass: builderText, selectionLevel: numeric, spellcastingProgression: choice(progressions), features: rows, description: builderText
  },
  condition: {
    stacking: choice(stackingRules), defaultDuration: maybeText, endSaveAbility: optional(choice(["", ...abilityNames])),
    effects: rows, description: builderText
  }
};

// Allow unfinished fields, but never accept server metadata or hidden inputs
// that the editor cannot display. Full D&D rule validation belongs to preview.
const validators = new Map(dndCustomContentKinds.map((kind) => [kind, fields({
  kind: (value) => value === kind, name: builderText, summary: builderText, sourceName: builderText,
  sourceVersion: builderText, contentVersion: builderText,
  license: fields({ name: builderText, usage: choice(["private_home_game", "user_provided", "open"]), attribution: maybeText }),
  missingLicenseUrl: optional((value) => value === true),
  data: fields({ ...dataRules[kind], manualAdjudication: maybeText })
})] as const));

export function validCustomInput(value: unknown): value is CustomInput {
  if (!value || typeof value !== "object" || !("kind" in value)) return false;
  return validators.get(value.kind as DndCustomContentKind)?.(value) ?? false;
}

export function storedCustomInput(input: CustomInput) {
  const { url, ...license } = input.license;
  const stored = { ...input, license, ...(url ? { missingLicenseUrl: true as const } : {}) };
  return validCustomInput(stored) ? stored : undefined;
}

const listKeys = ["senses", "languages", "classes", "properties", "prerequisites", "sizeOptions", "abilityScoreOptions", "skillProficiencies", "startingEquipment"];
const rowKeys = ["actions", "traits", "benefits", "effects", "features"];

export function prepareCustomContent({ missingLicenseUrl, ...input }: CustomInput) {
  const data = { ...input.data };
  const issues: DndCustomContentIssue[] = [];
  if (missingLicenseUrl) issues.push({ path: "license.url", code: "link_omitted", message: "Re-enter the license URL or choose to continue without it." });
  for (const key of listKeys) {
    const text = data[key];
    if (typeof text === "string") data[key] = parseList(text);
  }
  for (const key of rowKeys) {
    const text = data[key];
    if (typeof text !== "string") continue;
    const parse = key === "features" ? parseCustomFeatureRows : parseNamedFeatures;
    const missed = unparsedLines(text, parse);
    if (missed.length) {
      const lines = missed.slice(0, 8).join(", ") + (missed.length > 8 ? "…" : "");
      const format = key === "features" ? "Level | Name | Description" : "Name: Description";
      issues.push({ path: `data.${key}`, code: "unfinished_rows", message: `Check line${missed.length === 1 ? "" : "s"} ${lines}. Use “${format}” for every nonblank row.` });
    } else data[key] = parse(text);
  }
  return { payload: { ...input, data }, issues };
}
