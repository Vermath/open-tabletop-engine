import { advancementOptionsForActor } from "./system-catalog.js";
import { isRecord, normalizeNonEmptyString, stringArrayValue } from "./route-input.js";
import type { Actor } from "@open-tabletop/core";
import { rollFormula } from "@open-tabletop/dice-engine";
import {
  DND_5E_SRD_SYSTEM_ID,
  dnd5eSrdAdvancementClassName,
  dnd5eSrdAdvancementEligibleFeats,
  dnd5eSrdAdvancementFeatGrant,
  dnd5eSrdCanMulticlassInto,
  dnd5eSrdClassHitDieSize,
  dnd5eSrdSubclassOptionsForActor,
  dnd5eSrdGeneralFeats,
  dnd5eSrdHitDicePools,
  dnd5eSrdMulticlassPrerequisites,
  dnd5eSrdWeaponMasteryChoiceCount,
  dnd5eSrdWeaponMasteryEligibleWeaponIds,
  dnd5eSrdXpProgress,
  dnd5eSrdAdvancementSpells,
  dnd5eSrdCompendiumEntry,
  type SystemRestOptions,
  dnd5eSrdSpellcastingClassProfile,
} from "@open-tabletop/system-sdk";
import type { StateStore } from "./store.js";

function dnd5eSrdActorClassLevel(actor: Actor, className: string): number {
  if (Array.isArray(actor.data.classes)) {
    for (const value of actor.data.classes) {
      const entry = isRecord(value) ? value : {};
      const entryClassName = normalizeNonEmptyString(entry.className) ?? normalizeNonEmptyString(entry.class);
      if (entryClassName?.toLowerCase() !== className.toLowerCase()) continue;
      return Math.max(0, Math.floor(dnd5eSrdNumber(entry.level, 0)));
    }
  }
  return normalizeNonEmptyString(actor.data.class)?.toLowerCase() === className.toLowerCase()
    ? Math.max(1, Math.floor(dnd5eSrdNumber(actor.data.level, 1)))
    : 0;
}

export function dnd5eSrdAdvancementPath(
  actor: Actor,
  requestedClassName?: string,
): { className: string; nextClassLevel: number; grantsFeat: boolean } {
  const className = requestedClassName ?? dnd5eSrdAdvancementClassName(actor);
  const nextClassLevel = dnd5eSrdActorClassLevel(actor, className) + 1;
  return { className, nextClassLevel, grantsFeat: dnd5eSrdAdvancementFeatGrant(className, nextClassLevel, actor) !== undefined };
}

function dnd5eSrdStoredWeaponMasteryIds(actor: Actor, className: string): string[] {
  const ids = new Set<string>();
  const storedByClass = isRecord(actor.data.weaponMasteriesByClass) ? actor.data.weaponMasteriesByClass : {};
  const storedClassKey = Object.keys(storedByClass).find((candidate) => candidate.toLowerCase() === className.toLowerCase());
  const byClass = storedClassKey ? storedByClass[storedClassKey] : undefined;
  if (Array.isArray(byClass)) {
    for (const raw of byClass) {
      const weaponId = normalizeNonEmptyString(isRecord(raw) ? raw.weaponId : undefined);
      if (weaponId) ids.add(weaponId);
    }
  }
  const primaryClass = normalizeNonEmptyString(actor.data.class);
  if (Array.isArray(actor.data.weaponMasteries)) {
    for (const raw of actor.data.weaponMasteries) {
      const entry = isRecord(raw) ? raw : {};
      const entryClassName = normalizeNonEmptyString(entry.className) ?? primaryClass;
      const weaponId = normalizeNonEmptyString(entry.weaponId);
      if (weaponId && entryClassName?.toLowerCase() === className.toLowerCase()) ids.add(weaponId);
    }
  }
  return [...ids];
}

type WeaponOption = { id: string; name: string; mastery: string };

function dnd5eSrdAdvancementWeaponMasteryInfo(actor: Actor, className: string, nextClassLevel: number, weapons: Map<string, WeaponOption>) {
  const requiredCount = dnd5eSrdWeaponMasteryChoiceCount(className, nextClassLevel);
  const priorCount = dnd5eSrdWeaponMasteryChoiceCount(className, nextClassLevel - 1);
  const selectedWeaponIds = dnd5eSrdStoredWeaponMasteryIds(actor, className);
  const requiresSelection = requiredCount > 0 && (requiredCount !== priorCount || selectedWeaponIds.length !== requiredCount);
  const eligibleWeaponIds = dnd5eSrdWeaponMasteryEligibleWeaponIds(className);
  const options = eligibleWeaponIds.flatMap((id) => {
    const existing = weapons.get(id);
    if (existing) return [existing];
    const entry = dnd5eSrdCompendiumEntry(id);
    if (!entry) return [];
    const summary = { id, name: entry.name, mastery: normalizeNonEmptyString(entry.data.mastery) ?? "mastery" };
    weapons.set(id, summary);
    return [summary];
  });
  return { className, nextClassLevel, requiredCount, requiresSelection, selectedWeaponIds, options };
}

function dnd5eSrdAdvancementFeatInfo(feat: ReturnType<typeof dnd5eSrdGeneralFeats>[number]) {
  const abilityPoints = Math.max(0, Math.floor(dnd5eSrdNumber(feat.data.abilityPoints, dnd5eSrdNumber(feat.data.abilityIncrease, 0))));
  const configuredChoices = stringArrayValue(feat.data.abilityChoices);
  return {
    id: feat.id,
    name: feat.name,
    category: feat.category,
    summary: feat.summary,
    abilityPoints,
    abilityChoices:
      abilityPoints > 0 && configuredChoices.length === 0
        ? ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"]
        : configuredChoices,
    maximumScore: Math.max(1, Math.floor(dnd5eSrdNumber(feat.data.maximumScore, 20))),
  };
}

export function dnd5eSrdNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function dnd5eSrdServerRestHitDice(actor: Actor, selections: Array<{ className?: string }>): NonNullable<SystemRestOptions["hitDice"]> {
  if (!Array.isArray(selections) || selections.length > 20) throw new Error("A Short Rest can spend at most 20 Hit Dice at once");
  const storedPools = dnd5eSrdHitDicePools(actor);
  const primaryClassName = dnd5eSrdAdvancementClassName(actor);
  const aggregate = isRecord(actor.data.hitDice) ? actor.data.hitDice : {};
  const pools =
    storedPools.length > 0
      ? storedPools
      : [
          {
            className: primaryClassName,
            size: normalizeNonEmptyString(aggregate.size) ?? dnd5eSrdClassHitDieSize(primaryClassName),
            current: Math.max(0, Math.floor(dnd5eSrdNumber(aggregate.current, dnd5eSrdNumber(aggregate.max, 0)))),
            max: Math.max(0, Math.floor(dnd5eSrdNumber(aggregate.max, 0))),
          },
        ];
  const selectedCountByClass = new Map<string, number>();
  return selections.map((selection) => {
    if (!isRecord(selection)) throw new Error("Each Hit Die selection must be an object");
    const requestedClassName = typeof selection.className === "string" ? selection.className.trim() : "";
    if (pools.length > 1 && !requestedClassName) throw new Error("A className is required when spending a multiclass Hit Point Die");
    const pool = requestedClassName ? pools.find((candidate) => candidate.className.toLowerCase() === requestedClassName.toLowerCase()) : pools[0];
    if (!pool) throw new Error(`No Hit Point Dice pool exists for ${requestedClassName}`);
    const selectedCount = (selectedCountByClass.get(pool.className) ?? 0) + 1;
    if (selectedCount > pool.current) throw new Error(`${pool.className} has only ${pool.current} Hit Point Dice remaining`);
    selectedCountByClass.set(pool.className, selectedCount);
    return { className: pool.className, roll: rollFormula(`1${pool.size}`).total };
  });
}

/** Preserve catalog order and precedence, including colliding custom names. */
function firstByName<T>(values: readonly T[], name: (value: T) => string): T[] {
  const first = new Map<string, T>();
  for (const value of values) {
    const key = name(value).toLowerCase();
    if (!first.has(key)) first.set(key, value);
  }
  return [...first.values()];
}

export function actorAdvancementInfo(store: StateStore, actor: Actor) {
  const options = advancementOptionsForActor(actor);
  if (actor.systemId !== DND_5E_SRD_SYSTEM_ID) return { actorId: actor.id, options };
  const pendingAdvancement = store.state.pendingAdvancements.find((candidate) => candidate.actorId === actor.id);
  const primaryPath = dnd5eSrdAdvancementPath(actor);
  const featContext = {
    nextClassLevel: primaryPath.nextClassLevel,
    nextCharacterLevel: Math.max(1, Math.floor(dnd5eSrdNumber(actor.data.level, 1))) + 1,
  };
  const weapons = new Map<string, WeaponOption>();
  const selected = new Map<string, unknown>();
  if (isRecord(actor.data.subclasses)) {
    for (const [name, value] of Object.entries(actor.data.subclasses)) {
      if (!selected.has(name.toLowerCase())) selected.set(name.toLowerCase(), value);
    }
  }
  const candidates = new Map<string, ReturnType<typeof dnd5eSrdSubclassOptionsForActor>>();
  function subclasses(className: string) {
    const stored = candidates.get(className);
    if (stored) return stored;
    const options = dnd5eSrdSubclassOptionsForActor(actor, className);
    candidates.set(className, options);
    return options;
  }
  function needsSubclass(path: ReturnType<typeof dnd5eSrdAdvancementPath>, offered?: readonly { className: string; selectionLevel: number }[]) {
    const key = path.className.toLowerCase();
    const existing =
      selected.get(key) ?? ((normalizeNonEmptyString(actor.data.class)?.toLowerCase() ?? "") === key ? actor.data.subclass : undefined);
    return !normalizeNonEmptyString(existing) && (offered ?? subclasses(path.className)).some(
      (option) => option.className.toLowerCase() === key && path.nextClassLevel >= option.selectionLevel,
    );
  }
  const multiclassOptions = Object.keys(dnd5eSrdMulticlassPrerequisites).map((className) => {
    const eligibility = dnd5eSrdCanMulticlassInto(actor, className);
    const path = dnd5eSrdAdvancementPath(actor, className);
    const requiresSubclass = needsSubclass(path);
    return {
      className,
      eligible: eligibility.eligible,
      reasons: eligibility.reasons,
      nextClassLevel: path.nextClassLevel,
      grantsFeat: path.grantsFeat,
      requiresSubclass,
      weaponMastery: dnd5eSrdAdvancementWeaponMasteryInfo(actor, path.className, path.nextClassLevel, weapons),
    };
  });
  const advancementPaths = firstByName([
    { className: primaryPath.className, nextClassLevel: primaryPath.nextClassLevel },
    ...multiclassOptions.filter((option) => option.eligible).map(({ className, nextClassLevel }) => ({ className, nextClassLevel })),
  ], (path) => path.className);
  const subclassOptions = advancementPaths
    .flatMap((path) =>
      firstByName(subclasses(path.className), (option) => option.id).map((option) => ({
        id: option.id,
        name: option.name,
        className: option.className,
        selectionLevel: option.selectionLevel,
        ...(option.summary ? { summary: option.summary } : {}),
        featureNames: [...new Set(option.features.flatMap((feature) => [...feature.names]))],
        ...(option.alwaysPreparedSpells?.length ? { alwaysPreparedSpells: [...option.alwaysPreparedSpells] } : {}),
      })),
    );
  const requiresSubclass = needsSubclass(primaryPath, subclassOptions);
  const spellAdvancementPaths = advancementPaths.flatMap((path) => {
    const profile = dnd5eSrdSpellcastingClassProfile(path.className, path.nextClassLevel);
    if (!profile) return [];
    return [
      {
        className: profile.className,
        nextClassLevel: profile.classLevel,
        spellcastingAbility: profile.spellcastingAbility,
        acquisitionMode: profile.acquisitionMode,
        maxSpellLevel: profile.maxSpellLevel,
        preparedSpellCapacity: profile.preparedSpellCapacity,
        spellbookAdditions: profile.spellbookAdditions,
        eligibleSpells: dnd5eSrdAdvancementSpells(profile.className, profile.maxSpellLevel),
      },
    ];
  });
  return {
    actorId: actor.id,
    options,
    xp: dnd5eSrdXpProgress(actor),
    advancementClassName: primaryPath.className,
    nextClassLevel: primaryPath.nextClassLevel,
    grantsFeat: primaryPath.grantsFeat,
    requiresSubclass,
    subclassOptions,
    weaponMastery: dnd5eSrdAdvancementWeaponMasteryInfo(actor, primaryPath.className, primaryPath.nextClassLevel, weapons),
    ...(pendingAdvancement ? { pendingAdvancement: structuredClone(pendingAdvancement) } : {}),
    feats: primaryPath.grantsFeat ? dnd5eSrdAdvancementEligibleFeats(actor, featContext).map(dnd5eSrdAdvancementFeatInfo) : [],
    multiclassOptions,
    ...(spellAdvancementPaths.length > 0 ? { spellAdvancement: { paths: spellAdvancementPaths } } : {}),
  };
}
