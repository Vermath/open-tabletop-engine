/** Mystic Noir: an original, MIT-licensed investigation ruleset. */
import type { Actor, Item } from "@open-tabletop/api-contracts";
import { normalizeConditionRecords } from "./dnd-condition-lifecycle.js";
import type {
  AdvancementOption, AppliedCondition, CharacterImportInput, CharacterImportResult, CharacterTemplate, EncounterPlan,
  EncounterThreat, EncounterThreatSelection, GenericFantasySheet, QuickRoll, RulesCompendiumEntry, SystemActionConsumption,
  SystemActionUseResult, SystemRestResult, SystemRestType,
} from "./index.js";
import {
  actionItemForRoll, appendFormulaBonus, buildEncounterPlan, bundledExampleCompendiumProvenance, clampInteger,
  conditionsAfterRest, consumeResourcePool, formatSignedNumber, importSource, itemBelongsToActor, normalizeImportConditions,
  normalizeImportItems, normalizeNumberRecord, normalizePool, normalizeResourcePools, normalizeStringArray, numericValue,
  recordValue, recoverResourcePools, stringValue, titleCaseWords, uniqueStrings, withCompendiumProvenance,
} from "./system-support.js";

export type MysticNoirCompendiumType = "clue" | "ritual" | "condition";

export interface MysticNoirCompendiumEntry extends RulesCompendiumEntry {
  type: MysticNoirCompendiumType;
}

const MYSTIC_NOIR_COMPENDIUM_PROVENANCE = bundledExampleCompendiumProvenance("mystic-noir", "Mystic Noir");

export interface MysticNoirSheet extends GenericFantasySheet {
  composure?: { current?: number; max?: number };
  clues: Item[];
  rituals: Item[];
}

function mysticNoirConditionRollEffects(actor: Actor, skill: string): { d20: string; bonus: string; metadata?: Record<string, unknown> } {
  const conditions = mysticNoirActorConditions(actor);
  const disadvantageSources: string[] = [];
  const bonuses: string[] = [];
  const bonusSources: string[] = [];
  for (const condition of conditions) {
    const entry = mysticNoirCompendiumEntry(condition.id);
    const data = recordValue(entry?.data);
    const affectedSkills = normalizeStringArray(data.affectedSkills);
    const appliesToSkill = affectedSkills.length === 0 || affectedSkills.includes(skill);
    if (!appliesToSkill) continue;
    if (stringValue(data.rollMode) === "disadvantage") disadvantageSources.push(condition.id);
    const rollBonusFormula = stringValue(data.rollBonusFormula);
    if (rollBonusFormula) {
      bonuses.push(`+${rollBonusFormula}`);
      bonusSources.push(condition.id);
    }
  }
  const metadata: Record<string, unknown> = {};
  if (disadvantageSources.length > 0) metadata.conditionRollMode = "disadvantage";
  const conditionSources = uniqueStrings([...disadvantageSources, ...bonusSources]);
  if (conditionSources.length > 0) metadata.conditionSources = conditionSources;
  if (bonusSources.length > 0) metadata.conditionBonusSources = bonusSources;
  return {
    d20: disadvantageSources.length > 0 ? "2d20kl1" : "1d20",
    bonus: bonuses.join(""),
    ...(Object.keys(metadata).length > 0 ? { metadata } : {})
  };
}

function mysticNoirActionMetadata(data: Record<string, unknown>, actionType: string, skill?: string): Record<string, unknown> {
  const metadata: Record<string, unknown> = { actionType };
  if (skill) metadata.skill = skill;
  const resourceCost = recordValue(data.resourceCost);
  const resource = stringValue(resourceCost.resource);
  const amount = Math.floor(numericValue(resourceCost.amount, 0));
  if (resource && amount > 0) metadata.resourceCost = { resource, amount };
  const pressureCondition = stringValue(data.pressureCondition);
  if (pressureCondition) metadata.pressureCondition = pressureCondition;
  const clearsCondition = stringValue(data.clearsCondition);
  if (clearsCondition) metadata.clearsCondition = clearsCondition;
  const composureCost = Math.floor(numericValue(data.composureCost, 0));
  if (composureCost > 0) metadata.composureCost = composureCost;
  const composureHeal = Math.floor(numericValue(data.composureHeal, 0));
  if (composureHeal > 0) metadata.composureHeal = composureHeal;
  const tags = normalizeStringArray(data.tags);
  if (tags.length > 0) metadata.tags = tags;
  return metadata;
}

export function mysticNoirSkillCheck(actor: Actor, skill: string): QuickRoll {
  const modifier = mysticNoirSkillModifier(actor, skill);
  const label = `${skill.charAt(0).toUpperCase()}${skill.slice(1)} Check`;
  const rollEffects = mysticNoirConditionRollEffects(actor, skill);
  return {
    id: `skill-${skill}`,
    label,
    formula: `${rollEffects.d20}${formatSignedNumber(modifier)}${rollEffects.bonus}`,
    ...(rollEffects.metadata ? { metadata: rollEffects.metadata } : {})
  };
}

export function mysticNoirActionRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  return items.filter((item) => itemBelongsToActor(actor, item)).flatMap((item) => {
    const data = recordValue(item.data);
    const rolls: QuickRoll[] = [];
    const prefix = item.type === "ritual" ? "ritual" : "clue";
    const skill = stringValue(data.skill);
    const bonusFormula = stringValue(data.bonusFormula);
    if (bonusFormula) {
      rolls.push({
        id: `${prefix}-${item.id}-insight`,
        label: `${item.name} Insight`,
        formula: skill ? appendFormulaBonus(bonusFormula, mysticNoirSkillModifier(actor, skill)) : bonusFormula,
        metadata: mysticNoirActionMetadata(data, "insight", skill)
      });
    }
    const protectionFormula = stringValue(data.protectionFormula);
    if (protectionFormula) {
      rolls.push({
        id: `${prefix}-${item.id}-ward`,
        label: `${item.name} Ward`,
        formula: skill ? appendFormulaBonus(protectionFormula, mysticNoirSkillModifier(actor, skill)) : protectionFormula,
        metadata: mysticNoirActionMetadata(data, "ward", skill)
      });
    }
    const pressureFormula = stringValue(data.pressureFormula);
    if (pressureFormula) {
      rolls.push({
        id: `${prefix}-${item.id}-pressure`,
        label: `${item.name} Pressure`,
        formula: skill ? appendFormulaBonus(pressureFormula, mysticNoirSkillModifier(actor, skill)) : pressureFormula,
        metadata: mysticNoirActionMetadata(data, "pressure", skill)
      });
    }
    return rolls;
  });
}

export function mysticNoirQuickRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  const skills = actor.data.skills as Record<string, number> | undefined;
  return [
    ...Object.keys(skills ?? { investigation: 1, resolve: 1, influence: 1, stealth: 1, occult: 1 }).map((skill) => mysticNoirSkillCheck(actor, skill)),
    ...mysticNoirActionRolls(actor, items)
  ];
}

export function mysticNoirCompendium(): MysticNoirCompendiumEntry[] {
  return withCompendiumProvenance<MysticNoirCompendiumEntry>([
    {
      id: "case-notebook",
      type: "clue",
      name: "Case Notebook",
      summary: "Organized leads that sharpen an investigation roll.",
      data: { category: "casework", bonusFormula: "1d4", skill: "investigation", resourceCost: { resource: "lead", amount: 1 }, tags: ["notes", "lead"] }
    },
    {
      id: "warding-rite",
      type: "ritual",
      name: "Warding Rite",
      summary: "A protective ritual that reinforces resolve under pressure.",
      data: { category: "protection", protectionFormula: "1d6", skill: "resolve", resourceCost: { resource: "ward", amount: 1 }, tags: ["ward", "ritual"] }
    },
    {
      id: "informant-network",
      type: "clue",
      name: "Informant Network",
      summary: "Street contacts that surface leverage at the cost of faction attention.",
      data: { category: "contacts", bonusFormula: "1d6", skill: "influence", resourceCost: { resource: "lead", amount: 1 }, pressureCondition: "marked", tags: ["contact", "leverage"] }
    },
    {
      id: "banishing-sigil",
      type: "ritual",
      name: "Banishing Sigil",
      summary: "A prepared sign that forces supernatural pressure back into the dark.",
      data: { category: "banishment", pressureFormula: "2d6", skill: "occult", resourceCost: { resource: "ward", amount: 1 }, clearsCondition: "exposed", tags: ["sigil", "ritual"] }
    },
    {
      id: "midnight-stakeout",
      type: "clue",
      name: "Midnight Stakeout",
      summary: "Patient surveillance that creates leverage but risks personal exposure.",
      data: { category: "surveillance", bonusFormula: "1d4", skill: "stealth", resourceCost: { resource: "lead", amount: 1 }, composureCost: 1, pressureCondition: "exposed", tags: ["surveillance", "risk"] }
    },
    {
      id: "grounding-mantra",
      type: "ritual",
      name: "Grounding Mantra",
      summary: "A stabilizing rite that restores composure and clears Shaken.",
      data: { category: "stabilization", protectionFormula: "1d4", skill: "resolve", resourceCost: { resource: "ward", amount: 1 }, composureHeal: 2, clearsCondition: "shaken", tags: ["recovery", "ritual"] }
    },
    {
      id: "focused",
      type: "condition",
      name: "Focused",
      summary: "Adds 1d4 to Mystic Noir skill checks.",
      data: { rollBonusFormula: "1d4", shortRestClears: true }
    },
    {
      id: "shaken",
      type: "condition",
      name: "Shaken",
      summary: "Rolls Mystic Noir skill checks with disadvantage.",
      data: { rollMode: "disadvantage", shortRestClears: true }
    },
    {
      id: "marked",
      type: "condition",
      name: "Marked",
      summary: "Marks a character as watched by a rival faction.",
      data: { factionPressure: true, longRestClears: true }
    },
    {
      id: "exposed",
      type: "condition",
      name: "Exposed",
      summary: "Rolls Influence and Stealth checks with disadvantage until a short rest.",
      data: { rollMode: "disadvantage", affectedSkills: ["influence", "stealth"], shortRestClears: true }
    },
    {
      id: "bolstered",
      type: "condition",
      name: "Bolstered",
      summary: "Adds 1d6 to Resolve and Occult checks until a short rest.",
      data: { rollBonusFormula: "1d6", affectedSkills: ["resolve", "occult"], shortRestClears: true }
    }
  ], MYSTIC_NOIR_COMPENDIUM_PROVENANCE);
}

export function mysticNoirCompendiumEntry(entryId: string): MysticNoirCompendiumEntry | undefined {
  return mysticNoirCompendium().find((entry) => entry.id === entryId);
}

export function mysticNoirCharacterTemplates(): CharacterTemplate[] {
  return [
    {
      id: "field-investigator",
      systemId: "mystic-noir",
      name: "Field Investigator",
      summary: "Case-first operator with strong leads and steady instincts.",
      actorType: "character",
      data: {
        rank: 1,
        archetype: "Field Investigator",
        skills: { investigation: 3, resolve: 2, influence: 1, stealth: 2, occult: 1 },
        composure: { current: 4, max: 6 },
        resources: { lead: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        breakthroughs: ["First Lead"]
      },
      items: [{ entryId: "case-notebook" }]
    },
    {
      id: "occult-scholar",
      systemId: "mystic-noir",
      name: "Occult Scholar",
      summary: "Ritual specialist with careful research and defensive wards.",
      actorType: "character",
      data: {
        rank: 1,
        archetype: "Occult Scholar",
        skills: { investigation: 2, resolve: 2, influence: 1, stealth: 1, occult: 3 },
        composure: { current: 3, max: 5 },
        resources: { ward: { current: 1, max: 1, recovery: "short" } },
        conditions: [],
        breakthroughs: ["Catalogued Omen"]
      },
      items: [{ entryId: "warding-rite" }]
    }
  ];
}

export function mysticNoirCharacterTemplate(templateId: string): CharacterTemplate | undefined {
  return mysticNoirCharacterTemplates().find((template) => template.id === templateId);
}

export function mysticNoirCharacterImport(input: CharacterImportInput): CharacterImportResult {
  const source = importSource(input);
  const rank = clampInteger(source.rank, 1, 12, 1);
  const skills = normalizeNumberRecord(source.skills, { investigation: 1, resolve: 1, influence: 1, stealth: 1, occult: 1 });
  const composure = normalizePool(source.composure, 5 + rank);
  const warnings: string[] = [];
  const conditions = normalizeImportConditions(source.conditions ?? input.conditions, mysticNoirCompendiumEntry, warnings);
  const items = normalizeImportItems(source.items ?? input.items, mysticNoirCompendiumEntry, warnings, conditions);
  return {
    systemId: "mystic-noir",
    actorType: "character",
    name: stringValue(input.name) || stringValue(source.name) || "Imported Investigator",
    data: {
      rank,
      archetype: stringValue(source.archetype) || "Independent Investigator",
      skills,
      composure,
      resources: normalizeResourcePools(source.resources, {}),
      conditions: conditions.map((id) => ({ id })),
      breakthroughs: normalizeStringArray(source.breakthroughs)
    },
    items,
    warnings
  };
}

export function mysticNoirEncounterThreats(): EncounterThreat[] {
  return [
    {
      id: "arcane-ward",
      systemId: "mystic-noir",
      name: "Arcane Ward",
      summary: "Static pressure that complicates movement and investigation.",
      role: "hazard",
      budget: 40
    },
    {
      id: "masked-agent",
      systemId: "mystic-noir",
      name: "Masked Agent",
      summary: "Skilled rival who pushes the crew into costly choices.",
      role: "rival",
      budget: 60
    },
    {
      id: "rift-echo",
      systemId: "mystic-noir",
      name: "Rift Echo",
      summary: "Major supernatural pressure for a climactic case scene.",
      role: "elite",
      budget: 150
    }
  ];
}

export function mysticNoirEncounterPlan(party: Actor[], selections: EncounterThreatSelection[]): EncounterPlan {
  return buildEncounterPlan({
    systemId: "mystic-noir",
    partyRating: party.reduce((total, actor) => total + numericValue(actor.data.rank, 1) * 80, 0) || 80,
    threats: mysticNoirEncounterThreats(),
    selections
  });
}

export function mysticNoirAdvancementOptions(actor: Actor): AdvancementOption[] {
  const rank = numericValue(actor.data.rank, 1);
  if (rank >= 12) return [];
  return [
    {
      id: "case-breakthrough",
      systemId: "mystic-noir",
      name: `Case Breakthrough ${rank + 1}`,
      summary: "Increase rank, composure capacity, and the character's core investigative skill.",
      nextValue: rank + 1
    }
  ];
}

export function applyMysticNoirAdvancement(actor: Actor, optionId: string): Record<string, unknown> {
  const option = mysticNoirAdvancementOptions(actor).find((item) => item.id === optionId);
  if (!option) throw new Error(`Unknown advancement: ${optionId}`);
  const skills = { ...((actor.data.skills as Record<string, number> | undefined) ?? {}) };
  const archetype = typeof actor.data.archetype === "string" ? actor.data.archetype : "";
  const primarySkill = archetype === "Occult Scholar" ? "occult" : "investigation";
  skills[primarySkill] = numericValue(skills[primarySkill], 1) + 1;
  const composure = actor.data.composure as { current?: number; max?: number } | undefined;
  const breakthroughs = normalizeStringArray(actor.data.breakthroughs);
  const breakthrough = `Case ${option.nextValue} Breakthrough`;
  if (!breakthroughs.includes(breakthrough)) breakthroughs.push(breakthrough);
  const resources = normalizeResourcePools(actor.data.resources);
  return {
    ...actor.data,
    rank: option.nextValue,
    skills,
    composure: {
      current: numericValue(composure?.current, numericValue(composure?.max, 5)) + 1,
      max: numericValue(composure?.max, 5) + 1
    },
    resources,
    breakthroughs
  };
}

export function applyMysticNoirRest(actor: Actor, restType: SystemRestType): SystemRestResult {
  const composure = normalizePool(actor.data.composure, 5);
  const recoverAmount = restType === "long" ? composure.max - composure.current : Math.min(2, composure.max - composure.current);
  const nextComposure = { ...composure, current: composure.current + Math.max(0, recoverAmount) };
  const resources = recoverResourcePools(actor.data.resources, restType);
  const conditionUpdate = conditionsAfterRest(actor, mysticNoirCompendiumEntry, restType);
  const data = {
    ...actor.data,
    composure: nextComposure,
    resources: resources.value,
    conditions: conditionUpdate.conditions
  };
  return {
    systemId: "mystic-noir",
    actorId: actor.id,
    restType,
    summary: `${actor.name} completed ${restType === "long" ? "downtime" : "a breather"}`,
    recovered: { composure: Math.max(0, recoverAmount), resources: resources.recovered },
    removedConditions: conditionUpdate.removed,
    data
  };
}

export function mysticNoirSheet(actor: Actor, items: Item[] = []): MysticNoirSheet {
  const composure = actor.data.composure as { current?: number; max?: number } | undefined;
  return {
    actorId: actor.id,
    summary: `${actor.name}${composure ? ` (${composure.current ?? "?"}/${composure.max ?? "?"} composure)` : ""}`,
    data: actor.data,
    quickRolls: mysticNoirQuickRolls(actor, items),
    conditions: mysticNoirActorConditions(actor),
    inventory: items.filter((item) => item.actorId === actor.id && item.type !== "clue" && item.type !== "ritual" && item.type !== "spell" && item.type !== "talent"),
    spells: [],
    clues: items.filter((item) => item.actorId === actor.id && item.type === "clue"),
    rituals: items.filter((item) => item.actorId === actor.id && item.type === "ritual")
  };
}

export function useMysticNoirAction(actor: Actor, items: Item[] = [], rollId: string): SystemActionUseResult {
  const item = actionItemForRoll(actor, items, rollId, ["clue", "ritual"]);
  const consumed: SystemActionConsumption[] = [];
  let data = { ...actor.data };
  if (item) {
    const itemData = recordValue(item.data);
    const cost = recordValue(itemData.resourceCost);
    const resource = stringValue(cost.resource);
    const amount = Math.floor(numericValue(cost.amount, 0));
    if (resource && amount > 0) {
      const result = consumeResourcePool(data.resources, resource, amount, titleCaseWords(resource), "resource");
      data = { ...data, resources: result.pools };
      consumed.push(result.consumed);
    }
    const composureCost = Math.floor(numericValue(itemData.composureCost, 0));
    if (composureCost > 0) {
      const result = consumeComposure(data.composure, composureCost);
      data = { ...data, composure: result.composure };
      consumed.push(result.consumed);
    }
    data = applyMysticNoirActionSideEffects(data, itemData);
  }
  return { systemId: "mystic-noir", actorId: actor.id, rollId, consumed, data, items: [] };
}

function applyMysticNoirActionSideEffects(data: Record<string, unknown>, itemData: Record<string, unknown>): Record<string, unknown> {
  const conditions = normalizeConditionRecords(data.conditions);
  const clearsCondition = stringValue(itemData.clearsCondition);
  const keptConditions = clearsCondition ? conditions.filter((condition) => condition.id !== clearsCondition) : conditions;
  const pressureCondition = stringValue(itemData.pressureCondition);
  if (pressureCondition) {
    const entry = mysticNoirCompendiumEntry(pressureCondition);
    if (!entry || entry.type !== "condition") throw new Error(`Unknown Mystic Noir pressure condition: ${pressureCondition}`);
    if (!keptConditions.some((condition) => condition.id === pressureCondition)) keptConditions.push({ id: pressureCondition });
  }
  const composureHeal = Math.floor(numericValue(itemData.composureHeal, 0));
  if (composureHeal > 0) {
    const composure = normalizePool(data.composure, 5);
    return {
      ...data,
      composure: { ...composure, current: Math.min(composure.max, composure.current + composureHeal) },
      conditions: keptConditions
    };
  }
  return { ...data, conditions: keptConditions };
}

export function mysticNoirActorConditions(actor: Actor): AppliedCondition[] {
  const rawConditions = normalizeConditionRecords(actor.data.conditions);
  return rawConditions.map((condition) => {
    const entry = mysticNoirCompendiumEntry(condition.id);
    return {
      id: condition.id,
      name: entry?.name ?? condition.id,
      summary: entry?.summary ?? "",
      appliedAt: condition.appliedAt
    };
  });
}

export function applyMysticNoirCondition(actor: Actor, conditionId: string, appliedAt?: string): Record<string, unknown> {
  const entry = mysticNoirCompendiumEntry(conditionId);
  if (!entry || entry.type !== "condition") throw new Error(`Unknown condition: ${conditionId}`);
  const conditions = normalizeConditionRecords(actor.data.conditions);
  if (!conditions.some((condition) => condition.id === conditionId)) conditions.push({ id: conditionId, appliedAt });
  return { ...actor.data, conditions };
}

export function removeMysticNoirCondition(actor: Actor, conditionId: string): Record<string, unknown> {
  const conditions = normalizeConditionRecords(actor.data.conditions).filter((condition) => condition.id !== conditionId);
  return { ...actor.data, conditions };
}

function mysticNoirSkillModifier(actor: Actor, skill: string): number {
  const skills = actor.data.skills as Record<string, number> | undefined;
  return numericValue(skills?.[skill], 1);
}

function consumeComposure(value: unknown, amount: number): { composure: { current: number; max: number }; consumed: SystemActionConsumption } {
  const composure = normalizePool(value, 5);
  if (composure.current < amount) throw new Error("Insufficient composure");
  const next = { ...composure, current: composure.current - amount };
  return {
    composure: next,
    consumed: {
      type: "composure",
      key: "composure",
      label: "Composure",
      amount,
      remaining: next.current
    }
  };
}
