import { dnd5eAbilities as abilityNames, dndCustomContentKinds, type DndCustomContentKind } from "@open-tabletop/api-contracts/domain-types";
import { dndMechanicKeys } from "@open-tabletop/api-contracts/dnd-mechanics";
import type { ContentImportLicense } from "@open-tabletop/core";
import { plainBuilderText } from "./builder-device-draft.js";
import { builderText, formatList, monsterSizes, only, parseList, parseNamedFeatures, unparsedLines } from "./dnd-builder-inputs.js";

export { dndCustomContentKinds, type DndCustomContentKind };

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

export { abilityNames };
export const schools = ["abjuration", "conjuration", "divination", "enchantment", "evocation", "illusion", "necromancy", "transmutation"];
export const itemCategories = ["weapon", "armor", "adventuring-gear", "tool", "consumable", "ammunition", "treasure"];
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
    class: {
      description: "", hitDie: "d8", primaryAbilities: [], savingThrows: [], skillProficiencies: [], skillChoiceCount: 2,
      features: [], featLevels: [4, 8, 12, 16, 19], subclassSelectionLevel: 3,
      multiclassPrerequisiteMode: "all", multiclassPrerequisites: [], spellcastingProgression: "none", startingEquipment: [],
    },
    subclass: { description: "", parentClass: "", selectionLevel: 3, spellcastingProgression: "none", features: [] },
    condition: { description: "", effects: [], stacking: "manual" },
    rule: { description: "" }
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
  // Free-form lists keep unfinished separators. Visual row editors keep their fields separate.
  for (const [key, value] of Object.entries(input.data)) {
    if (Array.isArray(value) && (kind === "monster" || kind === "condition" ||
        ["classes", "properties", "prerequisites", "startingEquipment", "languages"].includes(key))) {
      input.data[key] = formatList(value);
    }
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
const listOf = (item: Check, limit: number): Check => (value) => Array.isArray(value) && value.length <= limit && value.every(item);
/** Rules pieces nest. Keep them as plain, bounded data and leave the rules check to the preview. */
function pieces(value: unknown): boolean {
  let left = 4_000;
  const plain = (entry: unknown, depth: number): boolean => {
    if (--left < 0 || depth > 12) return false;
    if (entry === undefined || typeof entry === "boolean") return true;
    if (typeof entry === "number") return numeric(entry);
    if (typeof entry === "string") return builderText(entry);
    if (Array.isArray(entry)) return entry.every((row) => plain(row, depth + 1));
    return !!entry && typeof entry === "object" && Object.entries(entry).every(([key, row]) =>
      /^[a-zA-Z][a-zA-Z0-9-]{0,39}$/.test(key) && !["constructor", "prototype"].includes(key) && plain(row, depth + 1));
  };
  return plain(value, 0);
}
const mechanics = Object.fromEntries([...dndMechanicKeys, "creature"].map((key) => [key, optional(pieces)]));
const resources = optional(pieces);
const named = {
  ability: optional(pieces), passive: optional(pieces), triggers: optional(pieces),
  name: builderText, description: builderText,
  roll: optional(fields({
    formula: builderText, timing: choice(["action", "bonus", "reaction"]),
    effect: choice(["roll", "damage", "healing"]), damageType: optional(builderText)
  })),
};
// Keep unfinished rows written before the visual editor, including malformed rows.
const visualRows = (levels = false): Check => (value) =>
  rows(value) || listOf(fields(levels ? { ...named, level: numeric } : named), 100)(value);
const choiceList = (item: Check, limit: number): Check => (value) => builderText(value) || listOf(item, limit)(value);
const casting = optional(choice(["intelligence", "wisdom", "charisma"]));
const dataRules: Record<DndCustomContentKind, Record<string, Check>> = {
  monster: {
    size: choice(monsterSizes), creatureType: builderText, armorClass: numeric, hitPoints: numeric, hitDice: builderText,
    challengeRating: builderText, proficiencyBonus: numeric, speed: walk, senses: maybeText, languages: maybeText,
    abilities: fields(Object.fromEntries(abilityNames.map((ability) => [ability, numeric]))), actions: rows, traits: optional(rows)
  },
  spell: {
    level: numeric, school: choice(schools), castingTime: builderText, range: builderText, duration: builderText,
    classes: builderText, components: fields({ verbal: flag, somatic: flag, material: maybeText }), ritual: flag,
    concentration: flag, damageFormula: maybeText, damageType: maybeText, healingFormula: maybeText,
    spellcastingAbility: casting, attackType: optional(choice(["melee", "ranged"])), saveAbility: optional(choice(abilityNames)),
    saveSuccess: optional(choice(["half", "none"])), ...mechanics, description: builderText, higherLevels: maybeText
  },
  item: {
    category: choice(itemCategories), costGp: numeric, weightLb: numeric, properties: builderText, damageFormula: maybeText,
    damageType: maybeText, ammunitionType: maybeText, requiresAttunement: flag, consumable: flag, description: builderText,
    quantity: optional(numeric), capacityLb: optional(numeric), rarity: maybeText, healingFormula: maybeText,
    armorClass: optional(numeric), armorType: optional(choice(["light", "medium", "heavy", "shield"])),
    weaponKind: optional(choice(["melee", "ranged"])), weaponCategory: optional(choice(["simple", "martial"])),
    ability: optional(choice(["strength", "dexterity"])), range: maybeText
  },
  feat: {
    resources, category: choice(featCategories), repeatable: flag, prerequisites: builderText, benefits: visualRows(), description: builderText,
    abilityIncrease: optional(choice(abilityNames)), grantedSkill: maybeText, minimumLevel: optional(numeric)
  },
  species: {
    creatureType: builderText, sizeOptions: choiceList(choice(monsterSizes), 4),
    speed: fields({ walk: numeric, swim: optional(numeric), burrow: optional(numeric), fly: optional(numeric), climb: optional(numeric) }),
    resources, languages: builderText, traits: visualRows(), description: builderText
  },
  background: {
    abilityScoreOptions: choiceList(choice(abilityNames), 3), skillProficiencies: choiceList(builderText, 2), originFeat: builderText, toolProficiency: maybeText,
    startingEquipment: builderText, startingGp: optional(numeric), description: builderText
  },
  class: {
    description: builderText, hitDie: choice(["d6", "d8", "d10", "d12"]),
    primaryAbilities: listOf(choice(abilityNames), 3), savingThrows: listOf(choice(abilityNames), 2),
    skillProficiencies: listOf(builderText, 30), skillChoiceCount: numeric, resources, features: visualRows(true),
    featLevels: listOf(numeric, 20), subclassSelectionLevel: numeric, spellcastingProgression: choice(progressions),
    spellcastingAbility: casting, multiclassPrerequisiteMode: choice(["all", "any"]),
    multiclassPrerequisites: listOf(fields({ ability: choice(abilityNames), minimum: numeric }), 6), startingEquipment: maybeText, startingGp: optional(numeric)
  },
  subclass: {
    parentClass: builderText, selectionLevel: numeric, spellcastingProgression: choice(progressions), resources, features: visualRows(true), description: builderText
  },
  condition: {
    stacking: choice(stackingRules), defaultDuration: maybeText, endSaveAbility: optional(choice(["", ...abilityNames])),
    effects: rows, description: builderText
  },
  rule: { topic: maybeText, description: builderText }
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
