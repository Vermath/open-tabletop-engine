/** Stellar Frontiers: an original, MIT-licensed science-fiction ruleset. */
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
  recordValue, recoverResourcePools, stringValue, titleCaseWords, withCompendiumProvenance,
} from "./system-support.js";

export type StellarFrontiersCompendiumType = "gear" | "talent" | "condition";

export interface StellarFrontiersCompendiumEntry extends RulesCompendiumEntry {
  type: StellarFrontiersCompendiumType;
}

const STELLAR_FRONTIERS_COMPENDIUM_PROVENANCE = bundledExampleCompendiumProvenance("stellar-frontiers", "Stellar Frontiers");

export interface StellarFrontiersSheet extends GenericFantasySheet {
  strain?: { current?: number; max?: number };
  talents: Item[];
}

export function stellarFrontiersAptitudeCheck(actor: Actor, aptitude: string): QuickRoll {
  const modifier = stellarFrontiersAptitudeModifier(actor, aptitude);
  const label = `${aptitude.charAt(0).toUpperCase()}${aptitude.slice(1)} Check`;
  const conditions = stellarFrontiersActorConditions(actor);
  const d20 = conditions.some((condition) => condition.id === "jammed") ? "2d20kl1" : "1d20";
  const bonus = conditions.some((condition) => condition.id === "locked-in") ? "+1d6" : "";
  return {
    id: `aptitude-${aptitude}`,
    label,
    formula: `${d20}${formatSignedNumber(modifier)}${bonus}`
  };
}

function stellarFrontiersActionMetadata(data: Record<string, unknown>, actionType: string, aptitude?: string): Record<string, unknown> {
  const metadata: Record<string, unknown> = { actionType };
  if (aptitude) metadata.aptitude = aptitude;
  const strainCost = Math.floor(numericValue(data.strainCost, 0));
  if (strainCost > 0) metadata.strainCost = strainCost;
  const resourceCost = recordValue(data.resourceCost);
  const resource = stringValue(resourceCost.resource);
  const amount = Math.floor(numericValue(resourceCost.amount, 0));
  if (resource && amount > 0) metadata.resourceCost = { resource, amount };
  const clearsCondition = stringValue(data.clearsCondition);
  if (clearsCondition) metadata.clearsCondition = clearsCondition;
  const appliesCondition = stringValue(data.appliesCondition);
  if (appliesCondition) metadata.appliesCondition = appliesCondition;
  if (stringValue(data.category) === "consumable") metadata.consumable = true;
  const tags = normalizeStringArray(data.tags);
  if (tags.length > 0) metadata.tags = tags;
  return metadata;
}

export function stellarFrontiersActionRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  return items.filter((item) => itemBelongsToActor(actor, item)).flatMap((item) => {
    const data = recordValue(item.data);
    const rolls: QuickRoll[] = [];
    const prefix = item.type === "talent" ? "talent" : "gear";
    const aptitude = stringValue(data.aptitude);
    const damage = stringValue(data.damage);
    if (damage) {
      rolls.push({
        id: `${prefix}-${item.id}-damage`,
        label: `${item.name} Damage`,
        formula: aptitude ? appendFormulaBonus(damage, stellarFrontiersAptitudeModifier(actor, aptitude)) : damage,
        metadata: stellarFrontiersActionMetadata(data, "damage", aptitude)
      });
    }
    const healingFormula = stringValue(data.healingFormula);
    if (healingFormula) {
      rolls.push({
        id: `${prefix}-${item.id}-healing`,
        label: `${item.name} Healing`,
        formula: aptitude ? appendFormulaBonus(healingFormula, stellarFrontiersAptitudeModifier(actor, aptitude)) : healingFormula,
        metadata: stellarFrontiersActionMetadata(data, "healing", aptitude)
      });
    }
    const bonusFormula = stringValue(data.bonusFormula);
    if (bonusFormula) {
      rolls.push({
        id: `${prefix}-${item.id}-boost`,
        label: `${item.name} Boost`,
        formula: aptitude ? appendFormulaBonus(bonusFormula, stellarFrontiersAptitudeModifier(actor, aptitude)) : bonusFormula,
        metadata: stellarFrontiersActionMetadata(data, "boost", aptitude)
      });
    }
    return rolls;
  });
}

export function stellarFrontiersQuickRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  const aptitudes = actor.data.aptitudes as Record<string, number> | undefined;
  return [
    ...Object.keys(aptitudes ?? { combat: 2, tech: 2, pilot: 1, science: 1, charm: 0 }).map((aptitude) => stellarFrontiersAptitudeCheck(actor, aptitude)),
    ...stellarFrontiersActionRolls(actor, items)
  ];
}

export function stellarFrontiersCompendium(): StellarFrontiersCompendiumEntry[] {
  return withCompendiumProvenance<StellarFrontiersCompendiumEntry>([
    {
      id: "laser-carbine",
      type: "gear",
      name: "Laser Carbine",
      summary: "Reliable medium-range energy weapon.",
      data: { category: "weapon", damage: "1d8", aptitude: "combat", tags: ["energy", "rifle"] }
    },
    {
      id: "med-patch",
      type: "gear",
      name: "Med Patch",
      summary: "Single-use field treatment that restores minor harm.",
      data: { category: "consumable", healingFormula: "1d6+2", quantity: 1 }
    },
    {
      id: "overclock",
      type: "talent",
      name: "Overclock",
      summary: "Spend strain to add speed to a tech action.",
      data: { strainCost: 1, bonusFormula: "1d6", aptitude: "tech" }
    },
    {
      id: "evasive-burst",
      type: "talent",
      name: "Evasive Burst",
      summary: "Spend a short-rest maneuver charge to shake off a systems jam.",
      data: { resourceCost: { resource: "evasiveBurst", label: "Evasive Burst", amount: 1 }, bonusFormula: "1d8", aptitude: "pilot", clearsCondition: "jammed", tags: ["maneuver", "pilot"] }
    },
    {
      id: "hull-sealant",
      type: "gear",
      name: "Hull Sealant",
      summary: "Single-use emergency sealant that stabilizes a vacuum breach.",
      data: { category: "consumable", healingFormula: "1d4+1", quantity: 1, clearsCondition: "vacuum-exposed", tags: ["repair", "breach"] }
    },
    {
      id: "field-repair",
      type: "talent",
      name: "Field Repair",
      summary: "Spend a field-repair charge to patch critical strain during a mission.",
      data: { resourceCost: { resource: "fieldRepair", label: "Field Repair", amount: 1 }, healingFormula: "1d6", aptitude: "tech", clearsCondition: "jammed", tags: ["repair", "tech"] }
    },
    {
      id: "locked-in",
      type: "condition",
      name: "Locked In",
      summary: "Adds 1d6 to Stellar Frontiers aptitude checks.",
      data: { rollBonusFormula: "1d6", shortRestClears: true }
    },
    {
      id: "jammed",
      type: "condition",
      name: "Jammed",
      summary: "Rolls Stellar Frontiers aptitude checks with disadvantage.",
      data: { rollMode: "disadvantage", shortRestClears: true }
    },
    {
      id: "vacuum-exposed",
      type: "condition",
      name: "Vacuum Exposed",
      summary: "Marks a character exposed to hard vacuum or suit breach.",
      data: { hazard: "vacuum", longRestClears: true }
    }
  ], STELLAR_FRONTIERS_COMPENDIUM_PROVENANCE);
}

export function stellarFrontiersCompendiumEntry(entryId: string): StellarFrontiersCompendiumEntry | undefined {
  return stellarFrontiersCompendium().find((entry) => entry.id === entryId);
}

export function stellarFrontiersCharacterTemplates(): CharacterTemplate[] {
  return [
    {
      id: "freighter-pilot",
      systemId: "stellar-frontiers",
      name: "Freighter Pilot",
      summary: "Fast ship handler with practical tech instincts.",
      actorType: "character",
      data: {
        rank: 1,
        background: "Freighter Pilot",
        aptitudes: { combat: 1, tech: 2, pilot: 3, science: 1, charm: 1 },
        strain: { current: 2, max: 5 },
        resources: { evasiveBurst: { current: 1, max: 1, recovery: "short" } },
        conditions: [],
        milestones: ["Dockside Veteran"]
      },
      items: [{ entryId: "laser-carbine" }]
    },
    {
      id: "ship-tech",
      systemId: "stellar-frontiers",
      name: "Ship Tech",
      summary: "Engineer with overclocked repairs and field hardware.",
      actorType: "character",
      data: {
        rank: 1,
        background: "Ship Tech",
        aptitudes: { combat: 1, tech: 3, pilot: 1, science: 2, charm: 0 },
        strain: { current: 3, max: 6 },
        resources: { fieldRepair: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        milestones: ["Patch Cable Genius"]
      },
      items: [{ entryId: "med-patch" }, { entryId: "overclock" }, { entryId: "field-repair" }]
    }
  ];
}

export function stellarFrontiersCharacterTemplate(templateId: string): CharacterTemplate | undefined {
  return stellarFrontiersCharacterTemplates().find((template) => template.id === templateId);
}

export function stellarFrontiersCharacterImport(input: CharacterImportInput): CharacterImportResult {
  const source = importSource(input);
  const rank = clampInteger(source.rank, 1, 10, 1);
  const aptitudes = normalizeNumberRecord(source.aptitudes, { combat: 1, tech: 1, pilot: 1, science: 1, charm: 0 });
  const strain = normalizePool(source.strain, 4 + rank);
  const warnings: string[] = [];
  const conditions = normalizeImportConditions(source.conditions ?? input.conditions, stellarFrontiersCompendiumEntry, warnings);
  const items = normalizeImportItems(source.items ?? input.items, stellarFrontiersCompendiumEntry, warnings, conditions);
  return {
    systemId: "stellar-frontiers",
    actorType: "character",
    name: stringValue(input.name) || stringValue(source.name) || "Imported Spacer",
    data: {
      rank,
      background: stringValue(source.background) || "Independent Operator",
      aptitudes,
      strain,
      resources: normalizeResourcePools(source.resources, {}),
      conditions: conditions.map((id) => ({ id })),
      milestones: normalizeStringArray(source.milestones)
    },
    items,
    warnings
  };
}

export function stellarFrontiersEncounterThreats(): EncounterThreat[] {
  return [
    {
      id: "boarding-drone",
      systemId: "stellar-frontiers",
      name: "Boarding Drone",
      summary: "Automated pressure unit with short-range suppression.",
      role: "skirmisher",
      budget: 45
    },
    {
      id: "void-raider",
      systemId: "stellar-frontiers",
      name: "Void Raider",
      summary: "Armed raider suited for corridors and cargo holds.",
      role: "soldier",
      budget: 70
    },
    {
      id: "corsair-ace",
      systemId: "stellar-frontiers",
      name: "Corsair Ace",
      summary: "Elite rival pilot or boarding captain.",
      role: "elite",
      budget: 180
    }
  ];
}

export function stellarFrontiersEncounterPlan(party: Actor[], selections: EncounterThreatSelection[]): EncounterPlan {
  return buildEncounterPlan({
    systemId: "stellar-frontiers",
    partyRating: party.reduce((total, actor) => total + numericValue(actor.data.rank, 1) * 90, 0) || 90,
    threats: stellarFrontiersEncounterThreats(),
    selections
  });
}

export function stellarFrontiersAdvancementOptions(actor: Actor): AdvancementOption[] {
  const rank = numericValue(actor.data.rank, 1);
  if (rank >= 10) return [];
  return [
    {
      id: "rank-up",
      systemId: "stellar-frontiers",
      name: `Rank ${rank + 1}`,
      summary: "Increase rank, strain capacity, and a core aptitude.",
      nextValue: rank + 1
    }
  ];
}

export function applyStellarFrontiersAdvancement(actor: Actor, optionId: string): Record<string, unknown> {
  const option = stellarFrontiersAdvancementOptions(actor).find((item) => item.id === optionId);
  if (!option) throw new Error(`Unknown advancement: ${optionId}`);
  const aptitudes = { ...((actor.data.aptitudes as Record<string, number> | undefined) ?? {}) };
  const background = typeof actor.data.background === "string" ? actor.data.background : "";
  const primaryAptitude = background === "Freighter Pilot" ? "pilot" : "tech";
  aptitudes[primaryAptitude] = numericValue(aptitudes[primaryAptitude], 0) + 1;
  const strain = actor.data.strain as { current?: number; max?: number } | undefined;
  const milestones = normalizeStringArray(actor.data.milestones);
  const milestone = `Rank ${option.nextValue} Field Promotion`;
  if (!milestones.includes(milestone)) milestones.push(milestone);
  const resources = normalizeResourcePools(actor.data.resources);
  return {
    ...actor.data,
    rank: option.nextValue,
    aptitudes,
    strain: {
      current: numericValue(strain?.current, numericValue(strain?.max, 5)) + 1,
      max: numericValue(strain?.max, 5) + 1
    },
    resources,
    milestones
  };
}

export function applyStellarFrontiersRest(actor: Actor, restType: SystemRestType): SystemRestResult {
  const strain = normalizePool(actor.data.strain, 5);
  const recoverAmount = restType === "long" ? strain.max - strain.current : Math.min(2, strain.max - strain.current);
  const nextStrain = { ...strain, current: strain.current + Math.max(0, recoverAmount) };
  const resources = recoverResourcePools(actor.data.resources, restType);
  const conditionUpdate = conditionsAfterRest(actor, stellarFrontiersCompendiumEntry, restType);
  const data = {
    ...actor.data,
    strain: nextStrain,
    resources: resources.value,
    conditions: conditionUpdate.conditions
  };
  return {
    systemId: "stellar-frontiers",
    actorId: actor.id,
    restType,
    summary: `${actor.name} completed ${restType === "long" ? "downtime" : "a breather"}`,
    recovered: { strain: Math.max(0, recoverAmount), resources: resources.recovered },
    removedConditions: conditionUpdate.removed,
    data
  };
}

export function stellarFrontiersSheet(actor: Actor, items: Item[] = []): StellarFrontiersSheet {
  const strain = actor.data.strain as { current?: number; max?: number } | undefined;
  return {
    actorId: actor.id,
    summary: `${actor.name}${strain ? ` (${strain.current ?? "?"}/${strain.max ?? "?"} strain)` : ""}`,
    data: actor.data,
    quickRolls: stellarFrontiersQuickRolls(actor, items),
    conditions: stellarFrontiersActorConditions(actor),
    inventory: items.filter((item) => item.actorId === actor.id && item.type !== "talent" && item.type !== "spell"),
    spells: [],
    talents: items.filter((item) => item.actorId === actor.id && item.type === "talent")
  };
}

export function useStellarFrontiersAction(actor: Actor, items: Item[] = [], rollId: string): SystemActionUseResult {
  const item = actionItemForRoll(actor, items, rollId, ["gear", "talent"]);
  const consumed: SystemActionConsumption[] = [];
  let data = { ...actor.data };
  const updatedItems: Item[] = [];
  if (item) {
    const itemData = recordValue(item.data);
    const strainCost = Math.floor(numericValue(itemData.strainCost, 0));
    if (strainCost > 0) {
      const strain = normalizePool(data.strain, 5);
      if (strain.current < strainCost) throw new Error(`Insufficient strain for ${item.name}`);
      const remaining = strain.current - strainCost;
      data = { ...data, strain: { ...strain, current: remaining } };
      consumed.push({ type: "strain", key: "strain", label: "Strain", amount: strainCost, remaining });
    }
    const resourceCost = recordValue(itemData.resourceCost);
    const resource = stringValue(resourceCost.resource);
    const amount = Math.floor(numericValue(resourceCost.amount, 0));
    if (resource && amount > 0) {
      const label = stringValue(resourceCost.label) || titleCaseWords(resource);
      const result = consumeResourcePool(data.resources, resource, amount, label, "resource");
      data = { ...data, resources: result.pools };
      consumed.push(result.consumed);
    }
    if (stringValue(itemData.category) === "consumable") {
      const quantity = Math.floor(numericValue(itemData.quantity, 1));
      if (quantity < 1) throw new Error(`${item.name} has no remaining uses`);
      const remaining = quantity - 1;
      updatedItems.push({ ...item, data: { ...itemData, quantity: remaining } });
      consumed.push({ type: "itemQuantity", key: item.id, label: item.name, amount: 1, remaining });
    }
    data = applyStellarFrontiersActionSideEffects(data, itemData);
  }
  return { systemId: "stellar-frontiers", actorId: actor.id, rollId, consumed, data, items: updatedItems };
}

function applyStellarFrontiersActionSideEffects(data: Record<string, unknown>, itemData: Record<string, unknown>): Record<string, unknown> {
  const conditions = normalizeConditionRecords(data.conditions);
  const clearsCondition = stringValue(itemData.clearsCondition);
  const keptConditions = clearsCondition ? conditions.filter((condition) => condition.id !== clearsCondition) : conditions;
  const appliesCondition = stringValue(itemData.appliesCondition);
  if (appliesCondition) {
    const entry = stellarFrontiersCompendiumEntry(appliesCondition);
    if (!entry || entry.type !== "condition") throw new Error(`Unknown Stellar Frontiers condition: ${appliesCondition}`);
    if (!keptConditions.some((condition) => condition.id === appliesCondition)) keptConditions.push({ id: appliesCondition });
  }
  return { ...data, conditions: keptConditions };
}

export function stellarFrontiersActorConditions(actor: Actor): AppliedCondition[] {
  const rawConditions = normalizeConditionRecords(actor.data.conditions);
  return rawConditions.map((condition) => {
    const entry = stellarFrontiersCompendiumEntry(condition.id);
    return {
      id: condition.id,
      name: entry?.name ?? condition.id,
      summary: entry?.summary ?? "",
      appliedAt: condition.appliedAt
    };
  });
}

export function applyStellarFrontiersCondition(actor: Actor, conditionId: string, appliedAt?: string): Record<string, unknown> {
  const entry = stellarFrontiersCompendiumEntry(conditionId);
  if (!entry || entry.type !== "condition") throw new Error(`Unknown condition: ${conditionId}`);
  const conditions = normalizeConditionRecords(actor.data.conditions);
  if (!conditions.some((condition) => condition.id === conditionId)) conditions.push({ id: conditionId, appliedAt });
  return { ...actor.data, conditions };
}

export function removeStellarFrontiersCondition(actor: Actor, conditionId: string): Record<string, unknown> {
  const conditions = normalizeConditionRecords(actor.data.conditions).filter((condition) => condition.id !== conditionId);
  return { ...actor.data, conditions };
}

function stellarFrontiersAptitudeModifier(actor: Actor, aptitude: string): number {
  const aptitudes = actor.data.aptitudes as Record<string, number> | undefined;
  return numericValue(aptitudes?.[aptitude], 0);
}
