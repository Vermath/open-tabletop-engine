import type { Actor, Item } from "@open-tabletop/core";
import { actorActionOptions, type ActorSheetQuickRoll } from "../actor-sheet-data.js";
import { stringValue } from "../sheet-format.js";
import { compareSpells, eligibleRitual, futureSpell, ownedSpell, spellLevel, spellLevelLabel, spellSource } from "./spells.js";

const variants = [
  ["attack", "Attack"], ["damage", "Damage"], ["healing", "Healing"],
  ["effect", "Effect"], ["secondary-damage", "Secondary damage"]
] as const;

export interface BookSpell {
  item: Item;
  actions: Array<{ label: string; roll: ActorSheetQuickRoll }>;
  status: string;
  source?: string;
  ritual: boolean;
  future?: number;
}

export function bookSpells(actor: Actor, items: Item[], quickRolls?: ActorSheetQuickRoll[]): BookSpell[] {
  const owned = items.filter((item) => ownedSpell(actor, item)).sort(compareSpells);
  // Use only actions both offered on the current private sheet and available
  // in Actions. A saved formula alone isn't permission to cast a spell.
  const rolls = new Map(quickRolls?.map((roll) => [roll.id, roll]));
  const available = new Set(quickRolls && actorActionOptions(actor, owned, quickRolls).map((action) => action.rollId));
  return owned.map((item) => {
    const future = futureSpell(actor, item);
    const actions = future ? [] : variants.flatMap(([suffix, label]) => {
      const roll = rolls.get("spell-" + item.id + "-" + suffix);
      if (!roll || !available.has(roll.id)) return [];
      const source = roll.metadata?.sourceItemId;
      if (source !== undefined && source !== item.id) return [];
      return [{ label, roll }];
    });
    const ritual = actions.some(({ roll }) => eligibleRitual(actor, item, roll.metadata));
    const status = future ? "Unlocks at character level " + future
      : item.data.prepared === false ? (ritual ? "Ritual only" : "Unprepared")
      : spellLevel(item) === 0 ? "Cantrip"
      : item.data.alwaysPrepared === true ? "Always prepared"
      : item.data.prepared === true ? "Prepared" : "Known";
    const source = spellSource(item) ?? (item.data.speciesSpell === true ? "Species" : undefined);
    return { item, actions, future, status, ritual, source };
  });
}

export const filters = ["All spells", "Prepared", "Unprepared", "Rituals", "Concentration", "Cantrips"] as const;
export type SpellFilter = typeof filters[number];

export function matchesSpell(row: BookSpell, filter: SpellFilter, search: string) {
  const { item, status, source } = row;
  if (filter === "Rituals" && !row.ritual && item.data.ritual !== true) return false;
  if (filter === "Concentration" && item.data.concentration !== true) return false;
  if (filter === "Prepared" && (item.data.prepared !== true || row.future || spellLevel(item) === 0)) return false;
  if (filter === "Unprepared" && (item.data.prepared !== false || row.future)) return false;
  if (filter === "Cantrips" && spellLevel(item) !== 0) return false;
  const query = search.trim().toLocaleLowerCase();
  return !query || [item.name, spellLevelLabel(item), source, status, stringValue(item.data.school), stringValue(item.data.damageType)]
    .some((part) => part?.toLocaleLowerCase().includes(query));
}
