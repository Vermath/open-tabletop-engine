import type { Actor, CompendiumCatalogEntry as Entry, Item } from "@open-tabletop/api-contracts";
import { DND_CUSTOM_CLASSES_DATA_KEY, DND_CUSTOM_SUBCLASSES_DATA_KEY } from "./dnd-custom-content.js";
import { applyDndHomebrewOrigin, fields, labels, list, missingHomebrewAbilities } from "./dnd-homebrew-grants.js";
import { homebrewResourcePools } from "./dnd-homebrew-abilities.js";
import { dndHomebrewEquipmentData } from "./dnd-homebrew-equipment.js";
import { DND_5E_SRD_SYSTEM_ID } from "./dnd-static-content.js";
import type {
  CharacterTemplate, CharacterTemplateItem, Dnd5eSrdCharacterOrigins, Dnd5eSrdClassSpellChoice, dnd5eSrdClassAdvancementProfile,
} from "./system-rules.js";

export type Fields = Record<string, unknown>;
export type Rows = Pick<Dnd5eSrdCharacterOrigins, "backgrounds" | "species" | "classSkillChoices" | "classLanguageChoices" | "classStartingEquipment" |
  "backgroundStartingEquipment" | "classWeaponMasteryChoices" | "classSpellChoices" | "spellOptions">;

export interface DndCampaignOrigins extends Rows {
  entries: ReadonlyMap<string, Entry>;
  templates: CharacterTemplate[];
  /** The book each option is from, and short text for its traits, features and feat, by option id. */
  guides: Record<string, { from: string; text: Record<string, string> }>;
}
/** Something a campaign rule puts on the new sheet that no catalog lists. */
export type DndGrantedItem = Pick<Item, "name" | "type" | "data">;

export const key = (value: string) => value.trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ");
const same = (a: unknown, b: string) => typeof a === "string" && key(a) === key(b);
export const names = (value: unknown) => list(value).map((row) => String(fields(row).name ?? "")).filter(Boolean);

export function blankActor(data: Fields): Actor {
  const now = "1970-01-01T00:00:00.000Z";
  return { id: "new-character", campaignId: "new-character", systemId: DND_5E_SRD_SYSTEM_ID, type: "character", name: "New character", data, permissions: {}, createdAt: now, updatedAt: now };
}

export const classSpells = ({ spellOptions }: Pick<DndCampaignOrigins, "spellOptions">, className: string) => {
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

export const originFeat = (entries: Iterable<Entry>, background: Entry) => [...entries].find((entry) =>
  entry.type === "feat" && entry.data.category === "origin" && same(entry.name, String(background.data.originFeat)));

/** Finish a build that used campaign entries. The creator has already placed the scores, skills, coins and gear. */
export function assembleCampaignOrigins(
  campaign: DndCampaignOrigins, build: { data: Fields; items: CharacterTemplateItem[] },
  chosen: { templateId: string; speciesId: string; backgroundId: string },
  profileFor: typeof dnd5eSrdClassAdvancementProfile,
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
  const profile = profileFor(hero, className);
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
