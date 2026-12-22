/** Stellar Frontiers: an original, MIT-licensed science-fiction ruleset. */
import type { Actor, Item } from "@open-tabletop/api-contracts";
import { normalizeConditionRecords } from "./dnd-condition-lifecycle.js";
import type {
  AdvancementOption, AppliedCondition, CharacterImportInput, CharacterImportResult, CharacterTemplate, EncounterPlan,
  EncounterThreat, EncounterThreatSelection, GenericFantasySheet, QuickRoll, RulesCompendiumEntry, SystemActionConsumption,
  SystemActionUseResult, SystemRestResult, SystemRestType,
} from "./index.js";
import { STELLAR_FRONTIERS_ENTRIES, STELLAR_FRONTIERS_TEMPLATES, STELLAR_FRONTIERS_THREATS } from "./stellar-frontiers-content.js";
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

const COMPENDIUM = withCompendiumProvenance<StellarFrontiersCompendiumEntry>([...STELLAR_FRONTIERS_ENTRIES], STELLAR_FRONTIERS_COMPENDIUM_PROVENANCE);

export interface StellarFrontiersDefense {
  value: number;
  parts: Array<{ label: string; value: number }>;
}

export interface StellarFrontiersSheet extends GenericFantasySheet {
  strain?: { current?: number; max?: number };
  talents: Item[];
  defense: StellarFrontiersDefense;
}

/** Every check, attack and contest shares one d20 expression. */
function aptitudeFormula(actor: Actor, aptitude: string, items: Item[] = [], bonus = 0): string {
  const conditions = stellarFrontiersActorConditions(actor).map((condition) => recordValue(stellarFrontiersCompendiumEntry(condition.id)?.data));
  const hindered = conditions.some((data) => data.rollMode === "disadvantage" && (!Array.isArray(data.aptitudes) || data.aptitudes.includes(aptitude)));
  const armor = wornArmor(actor, items);
  const penalty = aptitude === "pilot" ? numericValue(armor?.data.pilotPenalty, 0) : 0;
  const boosts = conditions.map((data) => stringValue(data.rollBonusFormula)).filter((formula) => formula !== undefined).map((formula) => `+${formula}`);
  const losses = conditions.map((data) => stringValue(data.rollPenaltyFormula)).filter((formula) => formula !== undefined).map((formula) => `-${formula}`);
  return `${hindered ? "2d20kl1" : "1d20"}${formatSignedNumber(stellarFrontiersAptitudeModifier(actor, aptitude) + bonus - penalty)}${[...boosts, ...losses].join("")}`;
}

export function stellarFrontiersAptitudeCheck(actor: Actor, aptitude: string, items: Item[] = []): QuickRoll {
  return { id: `aptitude-${aptitude}`, label: `${aptitude.charAt(0).toUpperCase()}${aptitude.slice(1)} Check`, formula: aptitudeFormula(actor, aptitude, items) };
}

/** The best suit counts unless it was taken off. Armor doesn't stack. */
function wornArmor(actor: Actor, items: Item[]): Item | undefined {
  return items.filter((item) => itemBelongsToActor(actor, item) && item.data.category === "armor" && item.data.equipped !== false)
    .sort((left, right) => numericValue(right.data.defenseBonus, 0) - numericValue(left.data.defenseBonus, 0))[0];
}

/** Defense is 10 + Pilot, plus one suit of armor and any conditions. */
export function stellarFrontiersDefense(actor: Actor, items: Item[] = []): StellarFrontiersDefense {
  const armor = wornArmor(actor, items);
  const parts = [
    { label: "Base", value: numericValue(actor.data.baseDefense, 10) },
    { label: "Pilot", value: stellarFrontiersAptitudeModifier(actor, "pilot") - numericValue(armor?.data.pilotPenalty, 0) },
    ...(armor ? [{ label: armor.name, value: numericValue(armor.data.defenseBonus, 0) }] : []),
    ...stellarFrontiersActorConditions(actor).map((condition) => ({ label: condition.name, value: numericValue(recordValue(stellarFrontiersCompendiumEntry(condition.id)?.data).defenseBonus, 0) })),
  ].filter(({ label, value }) => value !== 0 || label === "Base");
  return { value: parts.reduce((total, part) => total + part.value, 0), parts };
}

/** A natural 20 always lands and a natural 1 never does. Any other total must meet Defense. */
export function stellarFrontiersAttackHits(target: Actor, targetItems: Item[], total: number, naturalD20?: number): boolean {
  if (naturalD20 === 20 || naturalD20 === 1) return naturalD20 === 20;
  return total >= stellarFrontiersDefense(target, targetItems).value;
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
    const targetCondition = stringValue(data.targetCondition);
    const against = { against: "defense", ...(targetCondition && { condition: targetCondition }) };
    if (damage && aptitude) {
      rolls.push({
        id: `${prefix}-${item.id}-attack`,
        label: `${item.name} Attack`,
        formula: aptitudeFormula(actor, aptitude, items, numericValue(data.attackBonus, 0)),
        // The damage roll spends a grenade or torpedo, so one throw costs one.
        metadata: { actionType: "attack", aptitude, ...against }
      });
    }
    if (data.contest === true && aptitude && targetCondition) {
      rolls.push({
        id: `${prefix}-${item.id}-effect`,
        label: `${item.name} Effect`,
        formula: aptitudeFormula(actor, aptitude, items),
        metadata: { ...stellarFrontiersActionMetadata(data, "effect", aptitude), against: "defense", condition: targetCondition }
      });
    }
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
    ...Object.keys(aptitudes ?? { combat: 2, tech: 2, pilot: 1, science: 1, charm: 0 }).map((aptitude) => stellarFrontiersAptitudeCheck(actor, aptitude, items)),
    { ...stellarFrontiersAptitudeCheck(actor, "pilot", items), id: "initiative", label: "Initiative" },
    ...stellarFrontiersActionRolls(actor, items)
  ];
}

export function stellarFrontiersCompendium(): StellarFrontiersCompendiumEntry[] {
  return structuredClone(COMPENDIUM);
}

export function stellarFrontiersCompendiumEntry(entryId: string): StellarFrontiersCompendiumEntry | undefined {
  const entry = COMPENDIUM.find((candidate) => candidate.id === entryId);
  return entry && structuredClone(entry);
}

export function stellarFrontiersCharacterTemplates(): CharacterTemplate[] {
  return structuredClone([...STELLAR_FRONTIERS_TEMPLATES]);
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
      ...(Object.keys(recordValue(source.hp)).length > 0 && { hp: normalizePool(source.hp, 10 + 4 * rank) }),
      resources: normalizeResourcePools(source.resources, {}),
      conditions: conditions.map((id) => ({ id })),
      milestones: normalizeStringArray(source.milestones)
    },
    items,
    warnings
  };
}

export function stellarFrontiersEncounterThreats(): EncounterThreat[] {
  return structuredClone([...STELLAR_FRONTIERS_THREATS]);
}

export function stellarFrontiersEncounterPlan(party: Actor[], selections: EncounterThreatSelection[]): EncounterPlan {
  return buildEncounterPlan({
    systemId: "stellar-frontiers",
    partyRating: party.reduce((total, actor) => total + numericValue(actor.data.rank, 1) * 90, 0) || 90,
    threats: stellarFrontiersEncounterThreats(),
    selections
  });
}

const aptitudeNames = ["combat", "tech", "pilot", "science", "charm"] as const;
const maxAptitude = 6;
/** The aptitude each background improves when the player doesn't choose one. */
const backgroundAptitudes: Record<string, string> = { "Freighter Pilot": "pilot", "Ship Tech": "tech", "Breach Marine": "combat", "Field Medic": "science", Envoy: "charm" };

export function stellarFrontiersAdvancementOptions(actor: Actor): AdvancementOption[] {
  const rank = numericValue(actor.data.rank, 1);
  if (rank >= 10) return [];
  const nextValue = rank + 1;
  const talent = nextValue % 2 === 1 ? " Then choose a talent from the compendium." : "";
  return [
    {
      id: "rank-up",
      systemId: "stellar-frontiers",
      name: `Rank ${nextValue}`,
      summary: `Increase rank, strain capacity, and a core aptitude.${talent}`,
      nextValue
    },
    ...aptitudeNames.filter((aptitude) => stellarFrontiersAptitudeModifier(actor, aptitude) < maxAptitude).map((aptitude) => ({
      id: `rank-up-${aptitude}`,
      systemId: "stellar-frontiers",
      name: `Rank ${nextValue}: ${titleCaseWords(aptitude)}`,
      summary: `Increase rank, strain capacity, and ${titleCaseWords(aptitude)}.${talent}`,
      nextValue
    }))
  ];
}

export function applyStellarFrontiersAdvancement(actor: Actor, optionId: string): Record<string, unknown> {
  const option = stellarFrontiersAdvancementOptions(actor).find((item) => item.id === optionId);
  if (!option) throw new Error(`Unknown advancement: ${optionId}`);
  const chosen = aptitudeNames.find((aptitude) => optionId === `rank-up-${aptitude}`) ?? backgroundAptitudes[stringValue(actor.data.background) ?? ""] ?? "tech";
  const aptitudes = { ...recordValue(actor.data.aptitudes), [chosen]: Math.max(stellarFrontiersAptitudeModifier(actor, chosen), Math.min(maxAptitude, stellarFrontiersAptitudeModifier(actor, chosen) + 1)) };
  const strain = recordValue(actor.data.strain);
  const milestones = normalizeStringArray(actor.data.milestones);
  const milestone = `Rank ${option.nextValue} Field Promotion`;
  if (!milestones.includes(milestone)) milestones.push(milestone);
  const vitality = vitalityPool(actor);
  return {
    ...actor.data,
    rank: option.nextValue,
    aptitudes,
    strain: {
      current: numericValue(strain.current, numericValue(strain.max, 5)) + 1,
      max: numericValue(strain.max, 5) + 1
    },
    // Older characters take harm as strain until a GM gives them vitality.
    ...(vitality && { hp: { ...vitality, current: vitality.current + 4, max: vitality.max + 4 } }),
    resources: normalizeResourcePools(actor.data.resources),
    milestones
  };
}

function vitalityPool(actor: Actor): { current: number; max: number } | undefined {
  return actor.data.hp && typeof actor.data.hp === "object" ? { ...recordValue(actor.data.hp), ...normalizePool(actor.data.hp, 14) } : undefined;
}

export function applyStellarFrontiersRest(actor: Actor, restType: SystemRestType): SystemRestResult {
  const strain = normalizePool(actor.data.strain, 5);
  const recoverAmount = restType === "long" ? strain.max - strain.current : Math.min(2, strain.max - strain.current);
  const nextStrain = { ...strain, current: strain.current + Math.max(0, recoverAmount) };
  const vitality = vitalityPool(actor);
  const healed = vitality ? Math.min(vitality.max - vitality.current, restType === "long" ? vitality.max : 2 + numericValue(actor.data.rank, 1)) : 0;
  const resources = recoverResourcePools(actor.data.resources, restType);
  const conditionUpdate = conditionsAfterRest(actor, stellarFrontiersCompendiumEntry, restType);
  const data = {
    ...actor.data,
    strain: nextStrain,
    ...(vitality && { hp: { ...vitality, current: vitality.current + healed } }),
    resources: resources.value,
    conditions: conditionUpdate.conditions
  };
  return {
    systemId: "stellar-frontiers",
    actorId: actor.id,
    restType,
    summary: `${actor.name} completed ${restType === "long" ? "downtime" : "a breather"}`,
    recovered: { strain: Math.max(0, recoverAmount), ...(vitality && { hp: healed }), resources: resources.recovered },
    removedConditions: conditionUpdate.removed,
    data
  };
}

export function stellarFrontiersSheet(actor: Actor, items: Item[] = []): StellarFrontiersSheet {
  const strain = actor.data.strain as { current?: number; max?: number } | undefined;
  const vitality = vitalityPool(actor);
  const pools = [vitality && `${vitality.current}/${vitality.max} vitality`, strain && `${strain.current ?? "?"}/${strain.max ?? "?"} strain`].filter(Boolean);
  const defense = stellarFrontiersDefense(actor, items);
  return {
    actorId: actor.id,
    summary: `${actor.name}${pools.length ? ` (${pools.join(", ")})` : ""}`,
    data: actor.data,
    defense,
    quickRolls: stellarFrontiersQuickRolls(actor, items),
    conditions: stellarFrontiersActorConditions(actor),
    inventory: items.filter((item) => item.actorId === actor.id && item.type !== "talent" && item.type !== "spell"),
    spells: [],
    talents: items.filter((item) => item.actorId === actor.id && item.type === "talent")
  };
}

export function useStellarFrontiersAction(actor: Actor, items: Item[] = [], rollId: string): SystemActionUseResult {
  const item = actionItemForRoll(actor, items, rollId, ["gear", "talent"]);
  if (item && rollId.endsWith("-attack")) return { systemId: "stellar-frontiers", actorId: actor.id, rollId, consumed: [], data: actor.data, items: [] };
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
      const max = Math.floor(numericValue(resourceCost.max, 0));
      // A talent learned from the compendium brings its own charges.
      const pools = max > 0 && !recordValue(data.resources)[resource]
        ? { ...recordValue(data.resources), [resource]: { current: max, max, recovery: stringValue(resourceCost.recovery) ?? "long" } } : data.resources;
      const result = consumeResourcePool(pools, resource, amount, label, "resource");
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
