import { dnd5eIndependentSpellOrigin } from "@open-tabletop/api-contracts/dnd-spells";
import { campaignCompendiumEntry, compendiumItemData } from "./campaign-compendium.js";
import { isRecord, normalizeNonEmptyString } from "./route-input.js";
import { cloneRecord, hashStableJson } from "./stable-json.js";
import { createTimestamped, type Actor, type Item, type CompendiumCatalogEntry } from "@open-tabletop/core";
import { actorItems } from "./campaign-record-access.js";
import { missingHomebrewAbilities, dnd5eSrdAdvancementSpellGrants, dnd5eSrdCantripProgression, dnd5eSrdClassSpellGrantData, dnd5eSrdSpellcastingClassProfile, type Dnd5eSrdSpellAdvancementPlan } from "@open-tabletop/system-sdk";
import type { StateStore } from "./store.js";
import { spellCompendiumId } from "./actor-spells.js";

export function dnd5eSrdSpellAdvancementPlanFromValue(value: unknown): Dnd5eSrdSpellAdvancementPlan | undefined {
  if (!isRecord(value) || typeof value.className !== "string") return undefined;
  const integer = (entry: unknown): entry is number => typeof entry === "number" && Number.isInteger(entry) && entry > 0;
  const stringArray = (entry: unknown): entry is string[] =>
    Array.isArray(entry) && entry.every((item) => typeof item === "string" && item.trim().length > 0);
  if (!integer(value.classLevel) || !integer(value.maxSpellLevel) || !integer(value.preparedSpellCapacity)) return undefined;
  const profile = dnd5eSrdSpellcastingClassProfile(value.className, value.classLevel);
  if (
    !profile ||
    value.className !== profile.className ||
    value.spellcastingAbility !== profile.spellcastingAbility ||
    value.acquisitionMode !== profile.acquisitionMode ||
    value.maxSpellLevel !== profile.maxSpellLevel ||
    value.preparedSpellCapacity !== profile.preparedSpellCapacity
  )
    return undefined;
  if (
    !stringArray(value.preparedSpellIds) ||
    !stringArray(value.wizardSpellbookAdditions) ||
    !stringArray(value.resultingSpellbookSpellIds) ||
    !stringArray(value.materializedSpellIds)
  )
    return undefined;
  if (value.preparedSpellIds.length !== value.preparedSpellCapacity || new Set(value.preparedSpellIds).size !== value.preparedSpellIds.length)
    return undefined;
  if (
    profile.className === "Wizard" &&
    (value.wizardSpellbookAdditions.length !== profile.spellbookAdditions ||
      new Set(value.wizardSpellbookAdditions).size !== profile.spellbookAdditions)
  )
    return undefined;
  if (profile.className !== "Wizard" && (value.wizardSpellbookAdditions.length > 0 || value.resultingSpellbookSpellIds.length > 0))
    return undefined;
  if (value.wizardSpellbookRecovery !== undefined) {
    const recovered = value.wizardSpellbookRecovery;
    if (profile.className !== "Wizard" || profile.classLevel < 2 || !stringArray(recovered) || !recovered.length ||
        new Set(recovered).size !== recovered.length) return undefined;
    for (const id of recovered) {
      if (!value.resultingSpellbookSpellIds.includes(id) || value.wizardSpellbookAdditions.includes(id)) return undefined;
    }
  }
  if (value.cantripIds !== undefined && (!stringArray(value.cantripIds) || !value.cantripIds.length ||
      value.cantripIds.length !== dnd5eSrdCantripProgression(profile.className, profile.classLevel).additions)) return undefined;
  const expected = dnd5eSrdAdvancementSpellGrants(profile, value.preparedSpellIds, value.resultingSpellbookSpellIds, value.cantripIds ?? []);
  if (new Set(expected.materializedSpellIds).size !== expected.materializedSpellIds.length) return undefined;
  if (value.alwaysPreparedSpellIds !== undefined && !stringArray(value.alwaysPreparedSpellIds)) return undefined;
  if (hashStableJson(value.alwaysPreparedSpellIds ?? []) !== hashStableJson(profile.alwaysPreparedSpellIds)) return undefined;
  if (hashStableJson(value.materializedSpellIds) !== hashStableJson(expected.materializedSpellIds)) return undefined;
  if (!Array.isArray(value.spellGrants) || hashStableJson(value.spellGrants) !== hashStableJson(expected.spellGrants)) return undefined;
  return structuredClone(value) as Dnd5eSrdSpellAdvancementPlan;
}

interface SpellMutation {
  existing?: Item;
  entry: Pick<CompendiumCatalogEntry, "name">;
  data: Record<string, unknown>;
}

/** Resolve and validate every grant before changing the actor or any item. */
export function planAdvancementSpells(
  store: StateStore,
  actor: Actor,
  spellAdvancement: Dnd5eSrdSpellAdvancementPlan,
  currentSpellItems: Item[],
): { changes: SpellMutation[] } | { error: string } {
  const spellItemMutations: SpellMutation[] = [];
  const cantrips = new Set(spellAdvancement.cantripIds ?? []);
  const classFeatures = new Set(spellAdvancement.alwaysPreparedSpellIds ?? []);
  const selectedSpellIds = new Set(spellAdvancement.preparedSpellIds);
  const materializedSpellIds = new Set(spellAdvancement.materializedSpellIds);

  const classKey = spellAdvancement.className.toLowerCase();
  const matchesClass = (source: unknown): boolean =>
    isRecord(source) && source.kind === "class" && typeof source.className === "string" && source.className.toLowerCase() === classKey;
  const existingByEntryId = new Map<string, Item[]>();
  // Materialized choices come first, then earlier class grants in inventory order.
  const affectedEntryIds = new Set(materializedSpellIds);
  for (const item of currentSpellItems) {
    const entryId = spellCompendiumId(item);
    if (!entryId) continue;
    // One item has one preparation state and casting ability. A spell on
    // two class lists needs two independent items. Legacy merged records
    // keep their assigned class. An automatic grant must never repurpose
    // a separate origin or GM spell with the same catalog id.
    const classes = Array.isArray(item.data.spellSources)
      ? item.data.spellSources.filter((source) => isRecord(source) && source.kind === "class")
      : [];
    if (!classes.length && dnd5eIndependentSpellOrigin(item.data)) continue;
    const assigned = normalizeNonEmptyString(item.data.preparedForClass) ?? normalizeNonEmptyString(item.data.spellcastingClass);
    if (classes.length || item.data.classSpell === true) {
      if (assigned ? assigned.toLowerCase() !== classKey : classes.some((source) => !matchesClass(source))) continue;
    }
    if (classFeatures.has(entryId) && !classes.some(matchesClass) &&
        !(item.data.classSpell === true && assigned?.toLowerCase() === classKey)) continue;
    const group = existingByEntryId.get(entryId);
    if (group) group.push(item);
    else existingByEntryId.set(entryId, [item]);
    const leveled = typeof item.data.level === "number" && item.data.level >= 1;
    if (!leveled || !classes.some(matchesClass)) continue;
    if (spellAdvancement.className === "Wizard" && !materializedSpellIds.has(entryId)) {
      return { error: "The stored Wizard spellbook disagrees with its class-spell items; repair the sheet before advancing" };
    }
    affectedEntryIds.add(entryId);
  }
  for (const entryId of affectedEntryIds) {
    const entry = campaignCompendiumEntry(store, actor.campaignId, actor.systemId, entryId);
    if (!entry || entry.type !== "spell")
      return { error: `${entryId} is no longer available as a canonical SRD spell; preview the advancement again` };
    const classes = Array.isArray(entry.data.classes) ? entry.data.classes.filter((value): value is string => typeof value === "string") : [];
    const spellLevel = typeof entry.data.level === "number" && Number.isInteger(entry.data.level) ? entry.data.level : -1;
    const cantrip = cantrips.has(entryId);
    const correctLevel = cantrip ? spellLevel === 0 : spellLevel >= 1 && spellLevel <= spellAdvancement.maxSpellLevel;
    if (!classes.some((value) => value.toLowerCase() === classKey) || !correctLevel) {
      return { error: `${entry.name} is no longer eligible for this ${spellAdvancement.className} advancement; preview the advancement again` };
    }
    const existingItems = existingByEntryId.get(entryId) ?? [];
    // Older quick-start Rangers carried an untagged copy. Reuse only the
    // untouched starter, never a renamed, edited or separately granted spell.
    if (!existingItems.length && entryId === "hunters-mark" && actor.data.class === "Ranger" && spellAdvancement.classLevel > 1) {
      const original = hashStableJson({ ...entry.data, compendiumId: entryId, quantity: 1 });
      const starter = currentSpellItems.find((item) => item.name === entry.name && hashStableJson(item.data) === original);
      if (starter) existingItems.push(starter);
    }
    const targets: Array<Item | undefined> = existingItems.length > 0 ? existingItems : [undefined];
    for (const existing of targets) {
      const sources =
        existing && Array.isArray(existing.data.spellSources)
          ? (structuredClone(existing.data.spellSources).filter((source) => isRecord(source)) as Record<string, unknown>[])
          : [];
      const alwaysPrepared = classFeatures.has(entryId) || existing?.data.alwaysPrepared === true;
      const grantData = dnd5eSrdClassSpellGrantData({
        compendiumEntryId: entryId,
        className: spellAdvancement.className,
        selectedAtLevel: spellAdvancement.classLevel,
        prepared: alwaysPrepared || selectedSpellIds.has(entryId),
        cantrip,
        alwaysPrepared,
        inSpellbook: spellAdvancement.className === "Wizard",
      });
      const held = sources.find(matchesClass);
      if (!held) {
        sources.push({ ...grantData.spellSources[0]! });
      } else if (classFeatures.has(entryId)) {
        held.selection = "always-prepared";
      }
      const data = {
        ...(existing ? cloneRecord(existing.data) : {}),
        ...compendiumItemData(entry, existing),
        ...grantData,
        inSpellbook: existing?.data.inSpellbook === true || grantData.inSpellbook,
        spellSources: sources,
        ...(!cantrip && spellAdvancement.className === "Wizard" ? { preparationMode: "spellbook" } : {}),
      };
      spellItemMutations.push({ ...(existing ? { existing } : {}), entry, data });
    }
  }

  return { changes: spellItemMutations };
}

/** Actions that the next level unlocks in pinned campaign content. */
export function planHomebrewAbilities(store: StateStore, actor: Actor, nextData: Actor["data"]): SpellMutation[] {
  return missingHomebrewAbilities({ ...actor, data: nextData }, actorItems(store, actor)).map(({ name, data }) => ({ entry: { name }, data }));
}

export function writeAdvancementSpells(store: StateStore, actor: Actor, spellItemMutations: SpellMutation[], changedAt: string) {
  const changedSpellItems: Item[] = [];
  for (const mutation of spellItemMutations) {
    const item =
      mutation.existing ??
      createTimestamped("itm", {
        campaignId: actor.campaignId,
        systemId: actor.systemId,
        actorId: actor.id,
        type: "spell",
        name: mutation.entry.name,
        data: mutation.data,
      });
    item.data = mutation.data;
    item.updatedAt = changedAt;
    if (!mutation.existing) {
      item.createdAt = changedAt;
      store.state.items.push(item);
    }
    changedSpellItems.push(item);
  }

  return changedSpellItems;
}
