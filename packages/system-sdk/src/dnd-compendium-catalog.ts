import type { CompendiumProvenance } from "@open-tabletop/api-contracts";
import { DND_5E_SRD_SYSTEM_ID, DND_5E_SRD_VERSION } from "./dnd-static-content.js";
import type { EncounterThreat, GenericFantasyCompendiumEntry } from "./index.js";

export const DND_5E_SRD_COMPENDIUM_PROVENANCE: CompendiumProvenance = {
  sourceKind: "srd",
  sourceName: "Dungeons & Dragons System Reference Document",
  sourceVersion: "5.2.1",
  contentVersion: "5.2.1",
  systemId: DND_5E_SRD_SYSTEM_ID,
  systemVersion: "5.2.1",
  rulesVersion: DND_5E_SRD_VERSION,
  license: {
    name: "Creative Commons Attribution 4.0 International",
    url: "https://creativecommons.org/licenses/by/4.0/",
    usage: "srd",
    attribution: "Dungeons & Dragons System Reference Document 5.2.1 by Wizards of the Coast LLC, licensed under CC BY 4.0."
  }
};

/** Attach the official attribution to a single variant without materializing the catalog. */
export function dnd5eSrdCompendiumProvenance(): CompendiumProvenance {
  return structuredClone(DND_5E_SRD_COMPENDIUM_PROVENANCE);
}

/** Compact source entries for the standalone compendium; actors are instantiated on placement. */
export function monsterCatalogEntries(threats: readonly EncounterThreat[]) {
  return threats.map((threat) => ({
    id: `srd-monster:${threat.id}`,
    type: "monster",
    name: threat.name,
    summary: threat.summary,
    data: { challengeRating: threat.challengeRating },
    provenance: dnd5eSrdCompendiumProvenance(),
  }));
}

interface AdvancementSpell {
  id: string;
  name: string;
  level: number;
  school?: string;
  ritual: boolean;
  classes: string[];
  source: string;
}

// Index only the bundled catalog. Campaign content belongs to the host, and
// public callers receive independent records they can safely customize.
export function buildDnd5eSrdIndex(entries: GenericFantasyCompendiumEntry[]) {
  const byId = new Map<string, GenericFantasyCompendiumEntry>();
  const conditionIds = new Set<string>();
  const spellsByClass = new Map<string, AdvancementSpell[]>();
  for (const entry of entries) {
    if (!byId.has(entry.id)) byId.set(entry.id, entry);
    if (entry.type === "condition") conditionIds.add(entry.id);
    const { level, classes, school, ritual } = entry.data;
    if (entry.type !== "spell" || typeof level !== "number" || !Number.isInteger(level) || level < 1 || !Array.isArray(classes)) continue;
    const spell: AdvancementSpell = {
      id: entry.id,
      name: entry.name,
      level,
      ...(typeof school === "string" ? { school } : {}),
      ritual: ritual === true,
      classes: classes.filter((value): value is string => typeof value === "string"),
      source: entry.provenance.sourceName
    };
    for (const key of new Set(spell.classes.map((name) => name.toLowerCase()))) {
      const options = spellsByClass.get(key) ?? [];
      options.push(spell);
      spellsByClass.set(key, options);
    }
  }
  for (const options of spellsByClass.values()) {
    options.sort((left, right) => left.level - right.level || left.name.localeCompare(right.name) || left.id.localeCompare(right.id));
  }
  return { entries, byId, conditionIds, spellsByClass };
}
