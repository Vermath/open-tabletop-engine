import type { CompendiumCatalogEntry } from "@open-tabletop/api-contracts";

export interface DndMonsterNamedFeature {
  name: string;
  description: string;
}

export interface DndMonsterActionOverride extends DndMonsterNamedFeature {
  kind?: "action" | "bonusAction" | "reaction";
  attackBonus?: number;
  range?: string;
  damageFormula?: string;
  damageType?: string;
  save?: { ability: string; dc: number; success?: string };
  condition?: string;
  effects?: string[];
  recharge?: string;
}

/** Explicit, allow-listed monster fields that a campaign template or variant may replace. */
/** Convert an immutable SRD stat block into the custom-builder shape without losing structured actions. */
export function dnd5eMonsterContentDataFromStatBlock(value: Record<string, unknown>): Record<string, unknown> {
  const speed = parseMonsterSpeed(value.speed);
  const legendary = record(value.legendaryActions);
  const options = textArray(legendary.options);
  const description = actionArray(value.actions).find((action) => action.name === "Legendary Actions")?.description;
  return cleanJson({
    size: normalizedMonsterSize(value.size),
    creatureType: text(value.creatureType),
    alignment: text(value.alignment),
    armorClass: finiteNumber(value.armorClass),
    initiative: finiteNumber(value.initiative),
    hitPoints: finiteNumber(value.hitPoints),
    hitDice: text(value.hitDice),
    challengeRating: text(value.challengeRating),
    xp: finiteNumber(value.xp),
    proficiencyBonus: finiteNumber(value.proficiencyBonus),
    speed,
    abilities: numericRecord(value.abilities),
    savingThrows: numericRecord(value.saves),
    skills: numericRecord(value.skills),
    senses: textArray(value.senses),
    languages: textArray(value.languages),
    gear: textArray(value.gear),
    traits: featureArray(value.traits),
    actions: actionArray(value.actions),
    reactions: [],
    legendaryActions: options.map((name) => ({ name, description: description ?? name })),
    legendaryActionUses: finiteNumber(legendary.uses),
    legendaryActionInLairUses: finiteNumber(legendary.inLairUses),
  });
}

/** Convert a reviewed custom monster entry into the actor-data contract used by D&D combat and sheets. */
export function dnd5eCustomMonsterActorData(entry: CompendiumCatalogEntry): Record<string, unknown> | undefined {
  if (entry.type !== "monster" || entry.data.customContentKind !== "monster") return undefined;
  return dnd5eMonsterActorData({ id: entry.id, summary: entry.summary, rulesVersion: entry.provenance.rulesVersion, data: record(entry.data) });
}

/** The same conversion for a stat block that lives inside a spell or feature. */
export function dnd5eMonsterActorData({ id, summary, rulesVersion, data }: { id: string; summary: string; rulesVersion: string; data: Record<string, unknown> }): Record<string, unknown> {
  const hitPoints = finiteNumber(data.hitPoints) ?? 1;
  const armorClass = finiteNumber(data.armorClass) ?? 10;
  const explicitInitiative = finiteNumber(data.initiative);
  const initiative = explicitInitiative ?? 0;
  const challengeRating = text(data.challengeRating) ?? "0";
  const xp = finiteNumber(data.xp) ?? 0;
  const actions = actionArray(data.actions).map(({ description, ...action }) => ({ ...action, summary: description }));
  const reactionActions = featureArray(data.reactions).map((feature) => ({ name: feature.name, kind: "reaction", summary: feature.description }));
  const legendaryActions = featureArray(data.legendaryActions);
  const uses = finiteNumber(data.legendaryActionUses);
  const inLairUses = finiteNumber(data.legendaryActionInLairUses);
  // A variant inherits the reviewed pool and options. An explicit empty
  // override removes it. Older narrative-only custom actions remain manual.
  const profile = uses && legendaryActions.length > 0 ? {
    uses, inLairUses, options: legendaryActions.map((feature) => feature.name), resolution: "reviewed-manual",
  } : undefined;
  const statBlock = cleanJson({
    source: rulesVersion,
    size: titleCase(text(data.size) ?? "medium"),
    creatureType: text(data.creatureType) ?? "Monster",
    alignment: text(data.alignment) ?? "Unaligned",
    armorClass,
    ...(explicitInitiative !== undefined ? { initiative: explicitInitiative } : {}),
    hitPoints,
    hitDice: text(data.hitDice) ?? "1d8",
    speed: formatMonsterSpeed(record(data.speed)),
    challengeRating,
    xp,
    proficiencyBonus: finiteNumber(data.proficiencyBonus) ?? 2,
    abilities: numericRecord(data.abilities),
    saves: numericRecord(data.savingThrows),
    skills: numericRecord(data.skills),
    senses: textArray(data.senses),
    languages: textArray(data.languages),
    gear: textArray(data.gear),
    traits: featureArray(data.traits).map((feature) => ({ name: feature.name, summary: feature.description })),
    actions: [...actions, ...reactionActions, ...(profile ? [] :
      legendaryActions.map((feature) => ({ name: feature.name, kind: "reaction", summary: feature.description })))],
    legendaryActions: profile,
  });
  return {
    ruleset: rulesVersion,
    level: challengeRatingNumber(challengeRating),
    monster: {
      threatId: id,
      role: text(data.creatureType)?.toLowerCase() ?? "monster",
      summary,
      statBlock,
      ...(isRecord(data.monsterVariant) ? { variant: jsonClone(data.monsterVariant) } : {}),
    },
    hp: { current: hitPoints, max: hitPoints },
    armorClass,
    initiative,
    challengeRating,
    xp,
    proficiencyBonus: finiteNumber(data.proficiencyBonus) ?? 2,
    attributes: numericRecord(data.abilities),
    saveProficiencies: [],
    skillProficiencies: Object.keys(numericRecord(data.skills)),
    toolProficiencies: [],
    conditions: [],
  };
}

function parseMonsterSpeed(value: unknown): Record<string, number> {
  if (isRecord(value)) return numericRecord(value);
  const source = text(value) ?? "";
  const result: Record<string, number> = {};
  const labeled = /\b(Burrow|Climb|Fly|Swim)\s+(\d+)\s*ft\.?/gi;
  for (const match of source.matchAll(labeled)) result[match[1]!.toLowerCase()] = Number(match[2]);
  const walk = source.match(/^\s*(\d+)\s*ft\.?/i);
  result.walk = walk ? Number(walk[1]) : 0;
  return result;
}

function formatMonsterSpeed(value: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of ["walk", "burrow", "climb", "fly", "swim"]) {
    const amount = finiteNumber(value[key]);
    if (amount === undefined) continue;
    parts.push(`${key === "walk" ? "" : `${titleCase(key)} `}${amount} ft.`.trim());
  }
  return parts.join(", ") || "0 ft.";
}

function featureArray(value: unknown): DndMonsterNamedFeature[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const feature = record(item);
    const name = text(feature.name);
    const description = text(feature.description) ?? text(feature.summary);
    return name && description ? [{ name, description }] : [];
  });
}

function actionArray(value: unknown): DndMonsterActionOverride[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const action = record(item);
    const name = text(action.name);
    const description = text(action.description) ?? text(action.summary) ?? (name ? `${name} is resolved using the reviewed stat block.` : undefined);
    if (!name || !description) return [];
    return [{
      name,
      description,
      ...(["action", "bonusAction", "reaction"].includes(text(action.kind) ?? "") ? { kind: text(action.kind) as DndMonsterActionOverride["kind"] } : {}),
      ...(finiteNumber(action.attackBonus) !== undefined ? { attackBonus: finiteNumber(action.attackBonus) } : {}),
      ...(text(action.range) ? { range: text(action.range) } : {}),
      ...(text(action.damageFormula) ? { damageFormula: text(action.damageFormula) } : {}),
      ...(text(action.damageType) ? { damageType: text(action.damageType) } : {}),
      ...(isRecord(action.save) ? { save: cleanJson(action.save) as DndMonsterActionOverride["save"] } : {}),
      ...(text(action.condition) ? { condition: text(action.condition) } : {}),
      ...(textArray(action.effects).length > 0 ? { effects: textArray(action.effects) } : {}),
      ...(text(action.recharge) ? { recharge: text(action.recharge) } : {}),
    }];
  });
}

function numericRecord(value: unknown): Record<string, number> {
  return Object.fromEntries(Object.entries(record(value)).flatMap(([key, nested]) => finiteNumber(nested) === undefined ? [] : [[key, finiteNumber(nested)!]]));
}

function textArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function titleCase(value: string): string {
  return value ? value[0]!.toUpperCase() + value.slice(1) : value;
}

function normalizedMonsterSize(value: unknown): string | undefined {
  return text(value)?.toLowerCase().match(/\b(tiny|small|medium|large|huge|gargantuan)\b/)?.[1];
}

function challengeRatingNumber(value: string): number {
  const fraction = value.match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/);
  if (fraction) {
    const denominator = Number(fraction[2]);
    return denominator > 0 ? Number(fraction[1]) / denominator : 0;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function record(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function cleanJson<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => cleanJson(item)) as T;
  if (isRecord(value)) {
    return Object.fromEntries(Object.entries(value).flatMap(([key, nested]) => nested === undefined ? [] : [[key, cleanJson(nested)]])) as T;
  }
  return value;
}

export function jsonClone<T>(value: T): T {
  return cleanJson(structuredClone(value));
}
