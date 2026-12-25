import { dnd5eIndependentSpellOrigin } from "@open-tabletop/api-contracts/dnd-spells";
import type { Dnd5eSrdSpellClass } from "@open-tabletop/api-contracts";
import type { Actor, Item } from "@open-tabletop/core";
import type { ActorActionOption, RulesCompendiumEntry } from "../actor-sheet-data.js";
import { dnd5eSrdCharacterLevel, dnd5eSrdClassLevel } from "../dnd-class-levels.js";
import { numericValue, recordValue, stringValue } from "../sheet-format.js";

type Spell = Pick<Item, "name" | "data">;

export const spellActionVariants = [
  ["attack", "Attack"], ["damage", "Damage"], ["healing", "Healing"],
  ["effect", "Effect"], ["secondary-damage", "Secondary damage"]
] as const;

export function ownedSpell(actor: Actor, item: Item) {
  return item.type === "spell" && item.actorId === actor.id &&
    item.campaignId === actor.campaignId && item.systemId === actor.systemId;
}

export function spellSource({ data }: Spell) {
  return stringValue(data.preparedForClass) ?? stringValue(data.spellcastingClass);
}

export function spellDisplaySource(item: Spell) {
  return spellSource(item) ?? stringValue(item.data.originFeat) ?? (item.data.speciesSpell === true ? "Species" : undefined);
}

/** Multiclass characters can have two independent copies of the same action.
 * Disambiguate the visible choices while preserving the host's exact IDs. */
export function duplicateSpellLabels(actor: Actor, items: Item[], options: ReadonlyMap<string, ActorActionOption>) {
  const first = new Map<string, { id: string; label: string }>();
  const labels = new Map<string, string>();
  for (const item of items) {
    if (!ownedSpell(actor, item)) continue;
    const source = spellDisplaySource(item);
    for (const [suffix] of spellActionVariants) {
      const id = "spell-" + item.id + "-" + suffix;
      const action = options.get(id);
      if (!action) continue;
      const label = source ? action.label + " · " + source : action.label;
      const previous = first.get(action.label);
      if (previous) {
        labels.set(previous.id, previous.label);
        labels.set(id, label);
      } else first.set(action.label, { id, label });
    }
  }
  return labels;
}

export function spellEntryId({ data }: Spell) {
  return stringValue(data.compendiumId ?? data.compendiumEntryId);
}

export function spellLevel({ data }: Spell) {
  return data.cantrip === true ? 0 : numericValue(data.level, -1);
}

/** An action from a campaign class, species or feat. It sits with the spells because it works like one. */
export const isAbility = ({ data }: Spell) => typeof data.homebrewAbility === "string";

export function spellLevelLabel(spell: Spell) {
  if (isAbility(spell)) return "Ability";
  const level = spellLevel(spell);
  return level < 0 ? "Spell" : level === 0 ? "Cantrip" : "Level " + level;
}

export function compareSpells(a: Spell, b: Spell) {
  return spellLevel(a) - spellLevel(b) || a.name.localeCompare(b.name) ||
    (spellSource(a) ?? "").localeCompare(spellSource(b) ?? "");
}

export function outsideCapacity(item: Item) {
  return item.data.alwaysPrepared === true || spellLevel(item) === 0;
}

export function futureSpell(actor: Actor, item: Item) {
  const level = numericValue(item.data.minimumCharacterLevel, 0);
  return level > dnd5eSrdCharacterLevel(actor) ? level : undefined;
}

/** The roll and inventory can refresh separately. An old prepared ritual
 * must never make an unprepared copy act like a Wizard book entry. */
export function eligibleRitual(actor: Actor, item: Item, metadata?: Record<string, unknown>) {
  if (!metadata || metadata.ritualCastable !== true || item.data.ritual !== true ||
      !ownedSpell(actor, item) || futureSpell(actor, item) || spellLevel(item) < 1 ||
      (metadata.sourceItemId !== undefined && metadata.sourceItemId !== item.id)) return false;
  if (metadata.ritualSource === "prepared") return item.data.prepared === true;
  if (metadata.ritualSource !== "spellbook" || item.data.inSpellbook !== true ||
      !dnd5eSrdClassLevel(actor, "Wizard")) return false;
  const entry = spellEntryId(item);
  const spells = recordValue(actor.data.spellcasting).spellbookSpells;
  const book = Array.isArray(spells) ? spells : actor.data.spellbookSpells;
  return Boolean(entry && Array.isArray(book) && book.includes(entry));
}

/** Restrict the shortcut to the standard lists offered by this sheet. The
 * preview endpoint repeats every eligibility check using canonical data. */
export function classOptions(
  actor: Actor, entries: RulesCompendiumEntry[], items: Item[], profile: Dnd5eSrdSpellClass,
) {
  if (!profile.canChooseClassSpells || profile.timing !== "long-rest") return [];
  const key = profile.className.toLowerCase();
  const owned = new Set(items.filter((item) => {
    if (!ownedSpell(actor, item)) return false;
    const source = spellSource(item);
    if (source) return source.toLowerCase() === key;
    if (dnd5eIndependentSpellOrigin(item.data, profile.ability)) return false;
    return !(item.data.speciesSpell === true && futureSpell(actor, item));
  }).map(spellEntryId));
  return entries.filter((entry) => {
    const level = entry.data.level;
    return entry.type === "spell" && !entry.id.startsWith("campaign-item:") && !owned.has(entry.id) &&
      Array.isArray(entry.data.classes) && entry.data.classes.some((value) => stringValue(value)?.toLowerCase() === key) &&
      typeof level === "number" && Number.isInteger(level) && level >= 1 && level <= profile.maxSpellLevel;
  }).sort(compareSpells);
}
