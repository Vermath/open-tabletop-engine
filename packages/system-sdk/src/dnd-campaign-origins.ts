import type { CompendiumCatalogEntry as Entry } from "@open-tabletop/api-contracts";
import { dataWithDndCustomAdvancementContent } from "./dnd-custom-content.js";
import { dndHomebrewCastingAbility } from "./dnd-homebrew-equipment.js";
import { reviewedDndHomebrew } from "./dnd-homebrew.js";
import { fields, labels, list } from "./dnd-homebrew-grants.js";
import { DND_5E_SRD_SYSTEM_ID, DND_5E_SRD_VERSION } from "./dnd-static-content.js";
import {
  blankActor, classSpells, dndClassSpellChoicesWithCampaign, key, names, originFeat, type DndCampaignOrigins, type Fields, type Rows,
} from "./dnd-campaign-assembly.js";
export { dndClassSpellChoicesWithCampaign, type DndCampaignOrigins, type DndGrantedItem } from "./dnd-campaign-assembly.js";
import {
  dnd5eSrdAdvancementSpellSlots, dnd5eSrdCharacterOrigins, dnd5eSrdCharacterTemplates, dnd5eSrdClassAdvancementProfile, dnd5eSrdCompendium,
  type Dnd5eSrdCharacterOrigins, type Dnd5eSrdStartingEquipmentPackage,
} from "./system-rules.js";
export { attachDndCampaignOrigins } from "./system-rules.js";
import { dnd5eSrdSkills, normalizeDnd5eSrdSkillId } from "./dnd-check-proficiencies.js";

// Classes, species and backgrounds from the campaign, as the same rows the guided
// level-one creator uses for the SRD. The creator's rules stay in one place.

const short = (text: unknown) => typeof text !== "string" ? "" : text.length > 320 ? text.slice(0, 317).trimEnd() + "…" : text;
const texts = (rows: unknown) => Object.fromEntries(list(rows).map(fields).map((row) => [String(row.name ?? ""), short(row.description)]).filter(([name, text]) => name && text));
const source = DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION;
const noPage = { source, sourcePage: 0, sourcePdfPage: 0 };

/** Level-one counts. A book's class says how it casts, not how many spells it starts with. */
const startingSpells: Record<string, { cantrips: number; spells: number; slots: number }> = {
  full: { cantrips: 3, spells: 4, slots: 2 }, half: { cantrips: 0, spells: 2, slots: 2 }, pact: { cantrips: 2, spells: 2, slots: 1 },
};

let gear: Map<string, Entry> | undefined;
/** "2 Daggers" or "Rope (50 feet)" as something the catalog has. */
function gearNamed(text: string): { entryId: string; quantity: number } | undefined {
  gear ??= new Map(dnd5eSrdCompendium().filter((entry) => entry.type === "item").map((entry) => [key(entry.name), entry]));
  const [, count, rest] = /^(\d{1,3})?\s*(?:x|×)?\s*(.+)$/i.exec(text.trim()) ?? [];
  const name = key(rest ?? "").replace(/^(?:an?|the) /, "");
  const plain = name.replace(/\s*\([^)]*\)$/, "");
  const entry = [name, plain, name.replace(/s$/, ""), plain.replace(/s$/, "")].map((guess) => gear!.get(guess)).find(Boolean);
  return entry && { entryId: entry.id, quantity: Number(count ?? 1) || 1 };
}

/** The starting gear a book lists, ready to grant where the catalog has it. */
function packagesFor(rules: Fields, coins: number | undefined): Dnd5eSrdStartingEquipmentPackage[] {
  const listed = labels(rules.startingEquipment), gp = typeof rules.startingGp === "number" ? rules.startingGp : 0;
  const found = listed.map((text) => ({ text, row: gearNamed(text) }));
  const later = found.filter(({ row }) => !row).map(({ text }) => text);
  const own: Dnd5eSrdStartingEquipmentPackage = {
    id: "book", gp, choices: [], grants: found.flatMap(({ row }) => row ? [row] : []),
    label: [...found.filter(({ row }) => row).map(({ text }) => text), gp && gp + " GP", later.length && "add yourself: " + later.join(", ")].filter(Boolean).join(", ") || "Agree on gear with your GM",
  };
  return coins === undefined ? [own] : [own, { id: "coins", label: coins + " GP", gp: coins, grants: [], choices: [] }];
}

function classRows(entry: Entry, rows: DndCampaignOrigins) {
  const rules = entry.data, templateId = entry.id, className = entry.name;
  const data = dataWithDndCustomAdvancementContent({}, [entry]) as Fields;
  const hero = blankActor(data);
  const profile = dnd5eSrdClassAdvancementProfile(hero, className);
  // A subclass at level 1 needs a choice the creator doesn't have. The workshop does.
  if (!profile?.custom || Number(rules.subclassSelectionLevel) < 2) return;
  const hp = Number(profile.hitDie.slice(1));
  // The engine has no level table for a campaign class's Pact Magic, so its one starting slot is set here.
  const slots = rules.spellcastingProgression === "pact" ? { level1: { current: 1, max: 1, recovery: "short" } }
    : dnd5eSrdAdvancementSpellSlots(hero, [{ className, level: 1 }], className, 1);
  rows.templates.push({
    id: templateId, systemId: DND_5E_SRD_SYSTEM_ID, name: className, summary: entry.summary, actorType: "character", items: [],
    data: {
      ruleset: DND_5E_SRD_VERSION, level: 1, class: className, classes: [{ className, level: 1 }], species: "Human", background: "Soldier", proficiencyBonus: 2,
      // Ten in everything, so the creator adds the chosen Constitution to a plain hit die.
      hp: { current: hp, max: hp }, attributes: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
      hitDice: { current: 1, max: 1, size: profile.hitDie }, saveProficiencies: labels(rules.savingThrows), skillProficiencies: [], toolProficiencies: [],
      currency: { gp: 0, sp: 0, cp: 0 }, resources: {}, spellSlots: slots, conditions: [], feats: [],
      features: profile.features.filter((feature) => feature.level === 1).map((feature) => feature.name),
      primaryAbilities: labels(rules.primaryAbilities),
    },
  });
  const known = new Set(dnd5eSrdSkills().map((skill) => skill.id));
  const skillIds = labels(rules.skillProficiencies).map(normalizeDnd5eSrdSkillId).filter((id) => known.has(id));
  rows.classSkillChoices.push({ templateId, className, count: Math.min(Number(rules.skillChoiceCount) || 0, skillIds.length), skillIds, source });
  rows.classLanguageChoices.push({ templateId, className, count: 0, fixedLanguageIds: [], languageIds: [], source });
  rows.classStartingEquipment.push({ templateId, className, packages: packagesFor(rules, undefined), toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [], ...noPage });
  rows.classWeaponMasteryChoices.push({ templateId, className, count: 0, weaponIds: [], ...noPage });
  const { cantripIds, levelOneSpellIds } = classSpells(rows, className);
  const start = startingSpells[String(rules.spellcastingProgression)] ?? { cantrips: 0, spells: 0, slots: 0 };
  rows.classSpellChoices.push({
    templateId, className, cantripIds, levelOneSpellIds, alwaysPreparedSpellIds: [], spellbookSpellCount: 0,
    ...(start.slots && { spellcastingAbility: dndHomebrewCastingAbility(hero, className) as "intelligence" }),
    cantripCount: Math.min(start.cantrips, cantripIds.length), preparedSpellCount: Math.min(start.spells, levelOneSpellIds.length),
    slotPool: rules.spellcastingProgression === "pact" ? "pact-magic" : start.slots ? "spellcasting" : "none", slotCount: start.slots,
    slotRecovery: !start.slots ? "none" : rules.spellcastingProgression === "pact" ? "short" : "long", changeTiming: start.slots ? "long-rest" : "none", ...noPage,
  });
}

/** Entries that no longer pass the builder's rules, or that share a name with an SRD option, are left out. */
export function dndCampaignOrigins(selections: readonly Entry[]): DndCampaignOrigins {
  const rows: DndCampaignOrigins = {
    entries: new Map(), templates: [], backgrounds: [], species: [], classSkillChoices: [], classLanguageChoices: [], classStartingEquipment: [],
    backgroundStartingEquipment: [], classWeaponMasteryChoices: [], classSpellChoices: [], spellOptions: [], guides: {},
  };
  const entries = selections.flatMap((entry) => {
    try { return [reviewedDndHomebrew(entry)]; } catch { return []; }
  }).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  rows.entries = new Map(entries.map((entry) => [entry.id, entry]));
  const srd = dnd5eSrdCharacterOrigins();
  const taken = { class: new Set(dnd5eSrdCharacterTemplates().map((row) => key(row.name))), species: new Set(srd.species.map((row) => key(row.name))), background: new Set(srd.backgrounds.map((row) => key(row.name))) };
  const guide = (entry: Entry): Record<string, string> => {
    if (entry.type !== "background") return texts(entry.type === "species" ? entry.data.traits : list(entry.data.features).filter((row) => fields(row).level === 1));
    const feat = originFeat(entries, entry);
    return feat ? { [String(entry.data.originFeat)]: short(feat.data.description) } : {};
  };
  const fresh = (kind: keyof typeof taken) => entries.filter((entry) => {
    if (entry.type !== kind || taken[kind].has(key(entry.name))) return false;
    taken[kind].add(key(entry.name));
    rows.guides[entry.id] = { from: entry.provenance.sourceName, text: guide(entry) };
    return true;
  });
  for (const { id, name, summary, data } of entries.filter((entry) => entry.type === "spell")) {
    if (data.level !== 0 && data.level !== 1) continue;
    rows.spellOptions.push({
      id, name, summary, level: data.level, classes: labels(data.classes).map(key), ritual: data.ritual === true,
      school: String(data.school ?? ""), castingTime: String(data.castingTime ?? ""), range: String(data.range ?? ""), source,
    });
  }
  for (const entry of fresh("class")) classRows(entry, rows);
  for (const entry of fresh("species")) {
    const rules = entry.data, sizes = labels(rules.sizeOptions);
    const size = sizes.includes("medium") ? "medium" : sizes[0] ?? "medium";
    rows.species.push({
      id: entry.id, name: entry.name, creatureType: String(rules.creatureType ?? "Humanoid"), size: size.charAt(0).toUpperCase() + size.slice(1), speed: Number(fields(rules.speed).walk ?? 30),
      traits: names(rules.traits), summary: entry.summary, source,
    });
  }
  for (const entry of fresh("background")) {
    const rules = entry.data, tool = typeof rules.toolProficiency === "string" && rules.toolProficiency.trim();
    rows.backgrounds.push({
      id: entry.id, name: entry.name, abilityScores: labels(rules.abilityScoreOptions), feat: String(rules.originFeat), skillProficiencies: labels(rules.skillProficiencies).map(normalizeDnd5eSrdSkillId),
      toolProficiencies: tool ? [tool] : [], startingGp: Number(rules.startingGp ?? 0), summary: entry.summary, source,
    });
    rows.backgroundStartingEquipment.push({ backgroundId: entry.id, backgroundName: entry.name, packages: packagesFor(rules, 50), toolProficiencyChoice: { count: 0, optionIds: [] }, ...noPage });
  }
  return rows;
}

/** What the creator offers at this table. */
export function dndOriginsWithCampaign(campaign: DndCampaignOrigins): Dnd5eSrdCharacterOrigins {
  const origins = dnd5eSrdCharacterOrigins();
  const { entries: _entries, templates: _templates, guides: _guides, ...rows } = campaign;
  return { ...origins, ...Object.fromEntries(Object.entries(rows).map(([name, added]) => [name, [...origins[name as keyof Rows], ...added]])),
    classSpellChoices: dndClassSpellChoicesWithCampaign(campaign, origins.classSpellChoices) };
}
