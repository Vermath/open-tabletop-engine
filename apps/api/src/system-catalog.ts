import type { Actor, Item, SystemCapability } from "@open-tabletop/core";
import * as sdk from "@open-tabletop/system-sdk";
import { systemRuntimeCapabilities } from "./registries.js";

export const DEFAULT_SYSTEM_ID = sdk.DND_5E_SRD_SYSTEM_ID;

export class UnsupportedSystemCapabilityError extends Error {
  constructor(
    readonly systemId: string,
    readonly capability: SystemCapability,
  ) {
    super(`System ${systemId} does not provide the ${capability} capability in this server runtime`);
    this.name = "UnsupportedSystemCapabilityError";
  }
}

export function hasSystemRuntimeCapability(systemId: string, capability: SystemCapability): boolean {
  return systemRuntimeCapabilities(systemId).includes(capability);
}

export function assertSystemRuntimeCapability(systemId: string, capability: SystemCapability): void {
  if (!hasSystemRuntimeCapability(systemId, capability)) throw new UnsupportedSystemCapabilityError(systemId, capability);
}

// Only the bundled systems execute SDK code. Installed manifests remain data-only.
const catalogs = {
  [sdk.DND_5E_SRD_SYSTEM_ID]: {
    characterTemplates: sdk.dnd5eSrdCharacterTemplates,
    characterImport: sdk.dnd5eSrdCharacterImport,
    compendium: sdk.dnd5eSrdCompendium,
    compendiumEntry: sdk.dnd5eSrdCompendiumEntry,
    encounterThreats: sdk.dnd5eSrdEncounterThreats,
    encounterPlan: sdk.dnd5eSrdEncounterPlan,
    sheet: sdk.dnd5eSrdSheet,
    quickRolls: sdk.dnd5eSrdQuickRolls,
    actionFormula: sdk.dnd5eSrdActionFormula,
    useAction: sdk.useDnd5eSrdAction,
    applyCondition: sdk.applyDnd5eSrdCondition,
    removeCondition: sdk.removeDnd5eSrdCondition,
    advancementOptions: sdk.dnd5eSrdAdvancementOptions,
    applyAdvancement: sdk.applyDnd5eSrdAdvancement,
    applyRest: sdk.applyDnd5eSrdRest,
  },
  "generic-fantasy": {
    characterTemplates: sdk.genericFantasyCharacterTemplates,
    characterImport: sdk.genericFantasyCharacterImport,
    compendium: sdk.genericFantasyCompendium,
    compendiumEntry: sdk.genericFantasyCompendiumEntry,
    encounterThreats: sdk.genericFantasyEncounterThreats,
    encounterPlan: sdk.genericFantasyEncounterPlan,
    sheet: sdk.genericFantasySheet,
    quickRolls: sdk.genericFantasyQuickRolls,
    actionFormula: sdk.genericFantasyActionFormula,
    useAction: sdk.useGenericFantasyAction,
    applyCondition: sdk.applyGenericFantasyCondition,
    removeCondition: sdk.removeGenericFantasyCondition,
    advancementOptions: sdk.genericFantasyAdvancementOptions,
    applyAdvancement: sdk.applyGenericFantasyAdvancement,
    applyRest: sdk.applyGenericFantasyRest,
  },
  "stellar-frontiers": {
    characterTemplates: sdk.stellarFrontiersCharacterTemplates,
    characterImport: sdk.stellarFrontiersCharacterImport,
    compendium: sdk.stellarFrontiersCompendium,
    compendiumEntry: sdk.stellarFrontiersCompendiumEntry,
    encounterThreats: sdk.stellarFrontiersEncounterThreats,
    encounterPlan: sdk.stellarFrontiersEncounterPlan,
    sheet: sdk.stellarFrontiersSheet,
    quickRolls: sdk.stellarFrontiersQuickRolls,
    actionFormula: undefined,
    useAction: sdk.useStellarFrontiersAction,
    applyCondition: sdk.applyStellarFrontiersCondition,
    removeCondition: sdk.removeStellarFrontiersCondition,
    advancementOptions: sdk.stellarFrontiersAdvancementOptions,
    applyAdvancement: sdk.applyStellarFrontiersAdvancement,
    applyRest: sdk.applyStellarFrontiersRest,
  },
  "mystic-noir": {
    characterTemplates: sdk.mysticNoirCharacterTemplates,
    characterImport: sdk.mysticNoirCharacterImport,
    compendium: sdk.mysticNoirCompendium,
    compendiumEntry: sdk.mysticNoirCompendiumEntry,
    encounterThreats: sdk.mysticNoirEncounterThreats,
    encounterPlan: sdk.mysticNoirEncounterPlan,
    sheet: sdk.mysticNoirSheet,
    quickRolls: sdk.mysticNoirQuickRolls,
    actionFormula: undefined,
    useAction: sdk.useMysticNoirAction,
    applyCondition: sdk.applyMysticNoirCondition,
    removeCondition: sdk.removeMysticNoirCondition,
    advancementOptions: sdk.mysticNoirAdvancementOptions,
    applyAdvancement: sdk.applyMysticNoirAdvancement,
    applyRest: sdk.applyMysticNoirRest,
  },
};

function bundledCatalog(systemId: string) {
  return Object.hasOwn(catalogs, systemId) ? catalogs[systemId as keyof typeof catalogs] : undefined;
}

function systemCatalog(systemId: string, capability: SystemCapability) {
  const catalog = bundledCatalog(systemId);
  if (!catalog) throw new UnsupportedSystemCapabilityError(systemId, capability);
  return catalog;
}

export function characterTemplatesForSystem(systemId: string): sdk.CharacterTemplate[] {
  return systemCatalog(systemId, "character-templates").characterTemplates();
}

export function characterImportForSystem(systemId: string, input: sdk.CharacterImportInput): sdk.CharacterImportResult {
  return systemCatalog(systemId, "character-import").characterImport(input);
}

export function compendiumEntriesForSystem(systemId: string) {
  return systemCatalog(systemId, "compendium").compendium();
}

export function compendiumEntryForSystem(systemId: string, entryId: string) {
  return systemCatalog(systemId, "compendium").compendiumEntry(entryId);
}

export function encounterThreatsForSystem(systemId: string) {
  return systemCatalog(systemId, "encounter-builder").encounterThreats();
}

export function encounterPlanForSystem(systemId: string, party: Actor[], threats: sdk.EncounterThreatSelection[]): sdk.EncounterPlan {
  return systemCatalog(systemId, "encounter-builder").encounterPlan(party, threats);
}

export function systemSheet(actor: Actor, items: Item[], calculationContext?: sdk.Dnd5eSrdCalculationOverrideContext) {
  const sheet = systemCatalog(actor.systemId, "actor-sheet").sheet(actor, items);
  return actor.systemId === sdk.DND_5E_SRD_SYSTEM_ID && calculationContext?.effective.length
    ? sdk.applyDnd5eSrdCalculationOverridesToSheet(sheet, calculationContext)
    : sheet;
}

export function systemQuickRolls(actor: Actor, items: Item[] = [], calculationContext?: sdk.Dnd5eSrdCalculationOverrideContext) {
  const rolls = systemCatalog(actor.systemId, "quick-rolls").quickRolls(actor, items);
  return actor.systemId === sdk.DND_5E_SRD_SYSTEM_ID && calculationContext?.effective.length
    ? sdk.applyDnd5eSrdCalculationOverridesToRolls(rolls, calculationContext)
    : rolls;
}

export function systemActionFormula(
  actor: Actor,
  items: Item[],
  rollId: string,
  options: sdk.SystemActionUseOptions,
  calculationContext?: sdk.Dnd5eSrdCalculationOverrideContext,
): string | undefined {
  const catalog = bundledCatalog(actor.systemId);
  if (!catalog) {
    assertSystemRuntimeCapability(actor.systemId, "actions");
    return undefined;
  }
  if (actor.systemId === sdk.DND_5E_SRD_SYSTEM_ID) {
    const override = sdk.dnd5eSrdFormulaOverride(calculationContext, rollId);
    if (override) return sdk.dnd5eSrdSafeOverrideFormula(override.effectiveValue);
  }
  return catalog.actionFormula?.(actor, items, rollId, options);
}

export function useSystemAction(actor: Actor, items: Item[], rollId: string, options: sdk.SystemActionUseOptions = {}): sdk.SystemActionUseResult {
  return systemCatalog(actor.systemId, "actions").useAction(actor, items, rollId, options);
}

export function applySystemCondition(
  actor: Actor,
  conditionId: string,
  appliedAt?: string,
  options: sdk.Dnd5eSrdConditionApplyOptions = {},
): Record<string, unknown> {
  return systemCatalog(actor.systemId, "conditions").applyCondition(actor, conditionId, appliedAt, options);
}

export function removeSystemCondition(actor: Actor, conditionId: string): Record<string, unknown> {
  return systemCatalog(actor.systemId, "conditions").removeCondition(actor, conditionId);
}

export function advancementOptionsForActor(actor: Actor) {
  return systemCatalog(actor.systemId, "advancement").advancementOptions(actor);
}

export function applySystemAdvancement(actor: Actor, optionId: string): Record<string, unknown> {
  return systemCatalog(actor.systemId, "advancement").applyAdvancement(actor, optionId);
}

export function applySystemRest(actor: Actor, restType: sdk.SystemRestType, options: sdk.SystemRestOptions = {}): sdk.SystemRestResult {
  return systemCatalog(actor.systemId, "rest").applyRest(actor, restType, options);
}
