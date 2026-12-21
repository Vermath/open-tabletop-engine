import type { CharacterImportDraft } from "@open-tabletop/api-contracts";
import type { Actor, Item } from "@open-tabletop/core";
import {
  DND_5E_SRD_SYSTEM_ID, applyDnd5eSrdWeaponMasteryAdvancement, dnd5eInventoryApplyPatch, dnd5eInventoryGraphIssues,
  dnd5eSrdActorClassLevels, dnd5eSrdCharacterImport, dnd5eSrdImportedProgression,
  dnd5eSrdSpellcastingClassProfile, type CharacterImportResult,
} from "@open-tabletop/system-sdk";
import { compendiumEntryForSystem } from "./system-catalog.js";
import { isRecord } from "./route-input.js";

type Selection = CharacterImportDraft["items"][number];

export function portableCatalogItems(actor: Actor, items: Item[], warnings: string[]) {
  const available = items.flatMap((item) => {
    const id = item.data.compendiumId;
    if (item.systemId !== actor.systemId || item.actorId !== actor.id || item.campaignId !== actor.campaignId ||
        typeof id !== "string" || compendiumEntryForSystem(actor.systemId, id)?.type !== item.type) return [];
    return [{ item, id }];
  });
  const positions = new Map(available.map(({ item }, index) => [item.id, index]));
  return available.map(({ item, id }) => {
    const data = item.data;
    const entry = { entryId: id, quantity: data.quantity ?? 1, equipped: data.equipped };
    if (actor.systemId !== DND_5E_SRD_SYSTEM_ID) return entry;
    if (item.type === "spell") {
      if (data.speciesSpell || data.alwaysPrepared && !data.cantrip) {
        const warning = "Check spells with special grants. Free casts and always-prepared exceptions stay in this campaign.";
        if (!warnings.includes(warning)) warnings.push(warning);
      }
      return {
        ...entry, prepared: data.prepared,
        ...(data.classSpell && typeof data.spellcastingClass === "string" ? { spellcastingClass: data.spellcastingClass } : {}),
      };
    }
    const inventory = isRecord(data.dnd5eInventory) ? data.dnd5eInventory : {};
    const position = (value: unknown) => typeof value === "string" ? positions.get(value) : undefined;
    return {
      ...entry, quantity: inventory.quantity ?? entry.quantity,
      parentIndex: position(inventory.parentItemId), ammunitionIndex: position(inventory.ammunitionSourceItemId),
    };
  });
}

/** Rebuild each casting class separately. A single catalog spell can have
 * two independent abilities and preparation states on the same character. */
function restoreClassSpells(actor: Actor, rows: Selection[], imported: CharacterImportResult) {
  const grants = new Map<string, CharacterImportResult["items"]>();
  const preparedSpellsByClass: Record<string, string[]> = {};
  const spellcasting = isRecord(actor.data.spellcasting) ? actor.data.spellcasting : {};
  let remaining = rows.filter((row) => row.spellcastingClass).length;
  if (!remaining) return;
  for (const { className, level } of dnd5eSrdActorClassLevels(actor)) {
    const profile = dnd5eSrdSpellcastingClassProfile(className, level);
    if (!profile) continue;
    const choices = rows.filter((row) => {
      if (row.spellcastingClass !== className) return false;
      const entry = compendiumEntryForSystem(actor.systemId, row.entryId);
      if (entry?.type !== "spell") return false;
      const { level: tier, classes } = entry.data;
      return typeof tier === "number" && tier <= profile.maxSpellLevel && Array.isArray(classes) &&
        classes.some((name) => String(name).toLowerCase() === className.toLowerCase());
    });
    if (!choices.length) continue;
    // Materialize the host's own spell grants. No ability, cost, free casting
    // flag or arbitrary item data from a file is accepted as authority.
    const normalized = dnd5eSrdCharacterImport({ name: actor.name, data: {
      class: className, level,
      spellbookSpells: choices.map(({ entryId }) => entryId),
      preparedSpells: choices.filter((row) => row.prepared === true).map(({ entryId }) => entryId),
    } });
    const casting = normalized.data.spellcasting;
    if (!isRecord(casting)) continue;
    if (!spellcasting.className || className === actor.data.class) Object.assign(spellcasting, casting);
    if (className === "Wizard") spellcasting.spellbookSpells = casting.spellbookSpells;
    preparedSpellsByClass[className] = Array.isArray(casting.preparedSpells) ? casting.preparedSpells : [];
    for (const spell of normalized.items) {
      const copies = grants.get(spell.entryId) ?? [];
      copies.push(spell);
      grants.set(spell.entryId, copies);
      remaining--;
    }
  }
  if (remaining) imported.warnings.push("Some spell sources were unavailable or duplicated. Check the casting class and preparation after import.");
  if (!grants.size) return;
  actor.data.spellcasting = { ...spellcasting, preparedSpellsByClass };
  imported.items = imported.items.flatMap((item) => grants.get(item.entryId) ?? [item]);
}

export function restorePortableTraining(actor: Actor, source: CharacterImportDraft, imported: CharacterImportResult) {
  const { data } = source;
  if (data.classes || data.subclasses) actor.data = dnd5eSrdImportedProgression(actor, data);
  for (const key of ["armorTraining", "weaponProficiencies", "languages"]) {
    if (Array.isArray(data[key])) actor.data[key] = data[key];
  }
  const masteries = data.weaponMasteriesByClass;
  if (isRecord(masteries)) {
    for (const { className, level } of dnd5eSrdActorClassLevels(actor)) {
      const choices = masteries[className];
      if (!Array.isArray(choices)) continue;
      try {
        actor.data = applyDnd5eSrdWeaponMasteryAdvancement(actor, className, level, choices);
      } catch {
        imported.warnings.push("Check Weapon Mastery on the new sheet. The " + className + " choices did not match the catalog.");
      }
    }
  }
  restoreClassSpells(actor, source.items, imported);
  imported.data = structuredClone(actor.data);
}

/** Lookup by occurrence, even after catalog filtering and merging spell grants.
 * An out-of-file link cannot target another character or a shared stash. */
export function linkImportedItems(items: Item[], rows: Selection[], warnings: string[]) {
  const remaining = new Set(items);
  const matched = rows.map((row) => {
    const item = items.find((candidate) => remaining.has(candidate) && row.entryId === candidate.data.compendiumId &&
      (!row.spellcastingClass || candidate.data.spellcastingClass === row.spellcastingClass));
    if (!item) return;
    remaining.delete(item);
    if (row.equipped !== undefined && item.type !== "spell") item.data.equipped = row.equipped;
    if (row.prepared !== undefined && item.type === "spell" && !item.data.alwaysPrepared) item.data.prepared = row.prepared;
    return item;
  });
  const staged = new Map<Item, Item>();
  let skipped = false;
  rows.forEach((row, index) => {
    if (row.parentIndex === undefined && row.ammunitionIndex === undefined) return;
    const item = matched[index];
    const parent = row.parentIndex !== undefined ? matched[row.parentIndex] : undefined;
    const supply = row.ammunitionIndex !== undefined ? matched[row.ammunitionIndex] : undefined;
    if (!item || (row.parentIndex !== undefined && !parent) || (row.ammunitionIndex !== undefined && !supply)) {
      skipped = true;
      return;
    }
    try {
      staged.set(item, dnd5eInventoryApplyPatch(item, { parentItemId: parent?.id, ammunitionSourceItemId: supply?.id }));
    } catch { skipped = true; }
  });
  if (staged.size) {
    const linked = items.map((item) => staged.get(item) ?? item);
    if (dnd5eInventoryGraphIssues(linked).length) skipped = true;
    else items.splice(0, items.length, ...linked);
  }
  if (skipped) warnings.push("Check packs and ammunition. Links that could not be verified at this table were left out.");
}
