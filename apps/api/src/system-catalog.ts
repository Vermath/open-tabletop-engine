import type { Actor, SystemCapability } from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID,
  dnd5eSrdCharacterImport,
  dnd5eSrdCharacterTemplates,
  dnd5eSrdCompendium,
  dnd5eSrdCompendiumEntry,
  dnd5eSrdEncounterPlan,
  dnd5eSrdEncounterThreats,
  genericFantasyCharacterImport,
  genericFantasyCharacterTemplates,
  genericFantasyCompendium,
  genericFantasyCompendiumEntry,
  genericFantasyEncounterPlan,
  genericFantasyEncounterThreats,
  mysticNoirCharacterImport,
  mysticNoirCharacterTemplates,
  mysticNoirCompendium,
  mysticNoirCompendiumEntry,
  mysticNoirEncounterPlan,
  mysticNoirEncounterThreats,
  stellarFrontiersCharacterImport,
  stellarFrontiersCharacterTemplates,
  stellarFrontiersCompendium,
  stellarFrontiersCompendiumEntry,
  stellarFrontiersEncounterPlan,
  stellarFrontiersEncounterThreats,
  type CharacterImportInput,
  type CharacterImportResult,
  type CharacterTemplate,
  type EncounterPlan,
  type EncounterThreatSelection,
} from "@open-tabletop/system-sdk";
import { systemRuntimeCapabilities } from "./registries.js";

export const DEFAULT_SYSTEM_ID = DND_5E_SRD_SYSTEM_ID;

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
  if (!hasSystemRuntimeCapability(systemId, capability))
    throw new UnsupportedSystemCapabilityError(systemId, capability);
}

// Only the bundled systems execute SDK code. Installed manifests remain data-only.
const catalogs = {
  [DND_5E_SRD_SYSTEM_ID]: {
    characterTemplates: dnd5eSrdCharacterTemplates,
    characterImport: dnd5eSrdCharacterImport,
    compendium: dnd5eSrdCompendium,
    compendiumEntry: dnd5eSrdCompendiumEntry,
    encounterThreats: dnd5eSrdEncounterThreats,
    encounterPlan: dnd5eSrdEncounterPlan,
  },
  "generic-fantasy": {
    characterTemplates: genericFantasyCharacterTemplates,
    characterImport: genericFantasyCharacterImport,
    compendium: genericFantasyCompendium,
    compendiumEntry: genericFantasyCompendiumEntry,
    encounterThreats: genericFantasyEncounterThreats,
    encounterPlan: genericFantasyEncounterPlan,
  },
  "stellar-frontiers": {
    characterTemplates: stellarFrontiersCharacterTemplates,
    characterImport: stellarFrontiersCharacterImport,
    compendium: stellarFrontiersCompendium,
    compendiumEntry: stellarFrontiersCompendiumEntry,
    encounterThreats: stellarFrontiersEncounterThreats,
    encounterPlan: stellarFrontiersEncounterPlan,
  },
  "mystic-noir": {
    characterTemplates: mysticNoirCharacterTemplates,
    characterImport: mysticNoirCharacterImport,
    compendium: mysticNoirCompendium,
    compendiumEntry: mysticNoirCompendiumEntry,
    encounterThreats: mysticNoirEncounterThreats,
    encounterPlan: mysticNoirEncounterPlan,
  },
};

function systemCatalog(systemId: string, capability: SystemCapability) {
  if (!Object.hasOwn(catalogs, systemId)) throw new UnsupportedSystemCapabilityError(systemId, capability);
  return catalogs[systemId as keyof typeof catalogs];
}

export function characterTemplatesForSystem(systemId: string): CharacterTemplate[] {
  return systemCatalog(systemId, "character-templates").characterTemplates();
}

export function characterImportForSystem(
  systemId: string,
  input: CharacterImportInput,
): CharacterImportResult {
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

export function encounterPlanForSystem(
  systemId: string,
  party: Actor[],
  threats: EncounterThreatSelection[],
): EncounterPlan {
  return systemCatalog(systemId, "encounter-builder").encounterPlan(party, threats);
}
