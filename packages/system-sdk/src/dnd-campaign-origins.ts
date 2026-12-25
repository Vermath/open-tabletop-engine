import type { Actor, CompendiumCatalogEntry as Entry, Item } from "@open-tabletop/api-contracts";
import { dnd5eSrdSkills, normalizeDnd5eSrdSkillId } from "./dnd-check-proficiencies.js";
import { DND_CUSTOM_CLASSES_DATA_KEY, DND_CUSTOM_SUBCLASSES_DATA_KEY, dataWithDndCustomAdvancementContent } from "./dnd-custom-content.js";
import { homebrewResourcePools } from "./dnd-homebrew-abilities.js";
import { dndHomebrewCastingAbility, dndHomebrewEquipmentData } from "./dnd-homebrew-equipment.js";
import { applyDndHomebrewOrigin, missingHomebrewAbilities, reviewedDndHomebrew } from "./dnd-homebrew.js";
import { DND_5E_SRD_SYSTEM_ID, DND_5E_SRD_VERSION } from "./dnd-static-content.js";
import {
  dnd5eSrdAdvancementSpellSlots, dnd5eSrdCharacterOrigins, dnd5eSrdCharacterTemplates, dnd5eSrdClassAdvancementProfile, dnd5eSrdCompendium,
  type CharacterTemplate, type CharacterTemplateItem, type Dnd5eSrdCharacterOrigins, type Dnd5eSrdClassSpellChoice, type Dnd5eSrdStartingEquipmentPackage,
} from "./index.js";

// Classes, species and backgrounds from the campaign, as the same rows the guided
// level-one creator uses for the SRD. The creator's rules stay in one place.

type Fields = Record<string, unknown>;
type Rows = Pick<Dnd5eSrdCharacterOrigins, "backgrounds" | "species" | "classSkillChoices" | "classLanguageChoices" | "classStartingEquipment" |
  "backgroundStartingEquipment" | "classWeaponMasteryChoices" | "classSpellChoices" | "spellOptions">;

export interface DndCampaignOrigins extends Rows {
  entries: ReadonlyMap<string, Entry>;
  templates: CharacterTemplate[];
  /** The book each option is from, and short text for its traits, features and feat, by option id. */
  guides: Record<string, { from: string; text: Record<string, string> }>;
}
/** Something a campaign rule puts on the new sheet that no catalog lists. */
export type DndGrantedItem = Pick<Item, "name" | "type" | "data">;

const fields = (value: unknown): Fields => value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
const labels = (value: unknown): string[] => Array.isArray(value) ? value.filter((name): name is string => typeof name === "string") : [];
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const key = (value: string) => value.trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ");
const same = (a: unknown, b: string) => typeof a === "string" && key(a) === key(b);
const names = (value: unknown) => list(value).map((row) => String(fields(row).name ?? "")).filter(Boolean);
const short = (text: unknown) => typeof text !== "string" ? "" : text.length > 320 ? text.slice(0, 317).trimEnd() + "…" : text;
const texts = (rows: unknown) => Object.fromEntries(list(rows).map(fields).map((row) => [String(row.name ?? ""), short(row.description)]).filter(([name, text]) => name && text));
const source = DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION;
const noPage = { source, sourcePage: 0, sourcePdfPage: 0 };

/** Level-one counts. A book's class says how it casts, not how many spells it starts with. */
const startingSpells: Record<string, { cantrips: number; spells: number; slots: number }> = {
  full: { cantrips: 3, spells: 4, slots: 2 }, half: { cantrips: 0, spells: 2, slots: 2 }, pact: { cantrips: 2, spells: 2, slots: 1 },
};

function blankActor(data: Fields): Actor {
  const now = "1970-01-01T00:00:00.000Z";
  return { id: "new-character", campaignId: "new-character", systemId: DND_5E_SRD_SYSTEM_ID, type: "character", name: "New character", data, permissions: {}, createdAt: now, updatedAt: now };
}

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

const classSpells = ({ spellOptions }: Pick<DndCampaignOrigins, "spellOptions">, className: string) => {
  const own = spellOptions.filter((spell) => spell.classes.includes(key(className)));
  return { cantripIds: own.filter((spell) => spell.level === 0).map((spell) => spell.id), levelOneSpellIds: own.filter((spell) => spell.level === 1).map((spell) => spell.id) };
};

/** A new spell joins the list of every class it names, built in or not. */
export function dndClassSpellChoicesWithCampaign(campaign: DndCampaignOrigins, srd: readonly Dnd5eSrdClassSpellChoice[]): Dnd5eSrdClassSpellChoice[] {
  return [...srd.map((choice) => {
    if (!choice.spellcastingAbility) return choice;
    const own = classSpells(campaign, choice.className);
    return { ...choice, cantripIds: [...choice.cantripIds, ...own.cantripIds], levelOneSpellIds: [...choice.levelOneSpellIds, ...own.levelOneSpellIds] };
  }), ...campaign.classSpellChoices];
}

const originFeat = (entries: Iterable<Entry>, background: Entry) => [...entries].find((entry) =>
  entry.type === "feat" && entry.data.category === "origin" && same(entry.name, String(background.data.originFeat)));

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

/** Finish a build that used campaign entries. The creator has already placed the scores, skills, coins and gear. */
export function attachDndCampaignOrigins(
  campaign: DndCampaignOrigins, build: { data: Fields; items: CharacterTemplateItem[] },
  chosen: { templateId: string; speciesId: string; backgroundId: string },
): { data: Fields; items: CharacterTemplateItem[]; granted: DndGrantedItem[] } {
  const { entries } = campaign, { data } = build;
  const custom = entries.get(chosen.templateId), species = entries.get(chosen.speciesId), background = entries.get(chosen.backgroundId);
  const className = String(data.class);
  const hero = blankActor(data);
  if (custom) {
    data[DND_CUSTOM_CLASSES_DATA_KEY] = [structuredClone(custom)];
    data.spellSlots = structuredClone(campaign.templates.find((row) => row.id === custom.id)!.data.spellSlots);
    delete data.spellcasting;
    delete data.primaryAbilities;
  }
  // Subclasses for this class wait on the sheet until the level that chooses one.
  const profile = dnd5eSrdClassAdvancementProfile(hero, className);
  const subclasses = [...entries.values()].filter((entry) => entry.type === "subclass" && same(entry.data.parentClass, className) && entry.data.selectionLevel === profile?.subclassSelectionLevel);
  if (subclasses.length) data[DND_CUSTOM_SUBCLASSES_DATA_KEY] = structuredClone(subclasses);
  if (species) {
    const traits = new Set(names(species.data.traits));
    // The sheet lists these with their rules, so they don't need a second mention as bare names.
    data.features = labels(data.features).filter((name) => !traits.has(name));
    data.movement = structuredClone(species.data.speed);
    data.languages = [...new Set([...labels(data.languages), ...labels(species.data.languages).map((name) => name.toLowerCase())])];
    data.dnd5eHomebrew = [...list(data.dnd5eHomebrew), structuredClone(species)];
  }
  if (background) {
    data.dnd5eHomebrew = [...list(data.dnd5eHomebrew), structuredClone(background)];
    const feat = originFeat(entries.values(), background);
    if (feat) {
      data.feats = labels(data.feats).filter((name) => !same(name, feat.name));
      applyDndHomebrewOrigin(hero, feat, undefined, { changes: [], warnings: [] });
    }
  }
  const added = Object.entries(homebrewResourcePools(data)).filter(([name]) => !(name in fields(data.resources)));
  if (added.length) data.resources = { ...fields(data.resources), ...Object.fromEntries(added) };
  const spells = build.items.flatMap((item): DndGrantedItem[] => {
    const entry = entries.get(item.entryId);
    if (!entry) return [];
    const { prepared, alwaysPrepared, ...rules } = dndHomebrewEquipmentData(entry, hero);
    const { source: _source, ...grant } = item.data ?? {};
    // A campaign class has no preparation table, so what it learns stays ready.
    const own = custom && grant.classSpell ? { prepared, alwaysPrepared } : grant;
    return [{ type: "spell", name: entry.name, data: { ...rules, ...own, compendiumId: entry.id, compendiumProvenance: structuredClone(entry.provenance) } }];
  });
  return { data, items: build.items.filter((item) => !entries.has(item.entryId)), granted: [...missingHomebrewAbilities(hero, []), ...spells] };
}
