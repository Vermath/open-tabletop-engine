import { dnd5eIndependentSpellOrigin } from "@open-tabletop/api-contracts/dnd-spells";
import { advancementOptionsForActor } from "./system-catalog.js";
import { isRecord, normalizeNonEmptyString } from "./route-input.js";
import { actorSpellItems, spellCompendiumId } from "./actor-spells.js";
import type { Actor, Item } from "@open-tabletop/core";
import { rollFormula } from "@open-tabletop/dice-engine";
import {
  DND_5E_SRD_SYSTEM_ID,
  dnd5eSrdAdvancementCantrips,
  dnd5eSrdAdvancementSkillPool,
  dnd5eSrdAdvancementWizardBook,
  dnd5eSrdAdvancementClassName,
  dnd5eSrdAdvancementEligibleFeats,
  dnd5eSrdAdvancementFeatGrant,
  dnd5eSrdCanMulticlassInto,
  dnd5eSrdClassHitDieSize,
  dnd5eSrdSubclassOptionsForActor,
  dnd5eSrdCharacterLevel,
  dnd5eSrdCurrentSpellGrant,
  dnd5eSrdCharacterProgression,
  dnd5eSrdClassAdvancementProfile,
  dnd5eSrdClassLevel,
  dnd5eSrdClassProfilesForActor,
  dnd5eSrdMulticlassTraining,
  dnd5eSrdPreparedSpellIdsForClass,
  dnd5eSrdProgressionFeat,
  dnd5eSrdSpellReplacementLimit,
  dnd5eSrdStoredSubclassId,
  dnd5eSrdStoredWeaponMasteryIds,
  dnd5eSrdHitDicePools,
  dnd5eSrdWeaponMasteryChoiceCount,
  dnd5eSrdWeaponMasteryEligibleWeaponIds,
  dnd5eSrdXpProgress,
  dnd5eSrdAdvancementSpells,
  dnd5eSrdCompendiumEntry,
  type SystemRestOptions,
  dnd5eSrdSpellcastingClassProfile,
} from "@open-tabletop/system-sdk";
import type { StateStore } from "./store.js";

/** A future lineage grant only covers a class choice at the same ability
 * when that grant actually unlocks. Match the path shown and confirmed. */
function alwaysPreparedForClass(actor: Actor, spells: Item[], ability: string) {
  const level = dnd5eSrdCharacterLevel(actor) + 1;
  return spells.flatMap((item) => {
    if (dnd5eIndependentSpellOrigin(item.data, ability)) return [];
    const { minimumCharacterLevel, alwaysPrepared } = dnd5eSrdCurrentSpellGrant(actor, item, level).data;
    if (alwaysPrepared !== true || (typeof minimumCharacterLevel === "number" && Number.isInteger(minimumCharacterLevel) && minimumCharacterLevel > level)) return [];
    const entryId = spellCompendiumId(item);
    return entryId ? [entryId.toLowerCase()] : [];
  });
}

export function advancementSpellContext(store: StateStore, actor: Actor, className?: string) {
  const path = dnd5eSrdAdvancementPath(actor, className);
  const profile = dnd5eSrdSpellcastingClassProfile(path.className, path.nextClassLevel);
  const spellItems = actorSpellItems(store, actor);
  return { spellItems, alwaysPreparedSpellIds: profile ? alwaysPreparedForClass(actor, spellItems, profile.spellcastingAbility) : [] };
}

export function dnd5eSrdAdvancementPath(
  actor: Actor,
  requestedClassName?: string,
): { className: string; nextClassLevel: number; grantsFeat: boolean } {
  const target = requestedClassName?.trim() || dnd5eSrdAdvancementClassName(actor);
  const className = dnd5eSrdClassAdvancementProfile(actor, target)?.name ?? target;
  const nextClassLevel = dnd5eSrdClassLevel(actor, className) + 1;
  return { className, nextClassLevel, grantsFeat: dnd5eSrdAdvancementFeatGrant(className, nextClassLevel, actor) !== undefined };
}

type WeaponOption = { id: string; name: string; mastery: string };

function dnd5eSrdAdvancementWeaponMasteryInfo(actor: Actor, className: string, nextClassLevel: number, weapons: Map<string, WeaponOption>) {
  const requiredCount = dnd5eSrdWeaponMasteryChoiceCount(className, nextClassLevel);
  const priorCount = dnd5eSrdWeaponMasteryChoiceCount(className, nextClassLevel - 1);
  const selectedWeaponIds = requiredCount ? dnd5eSrdStoredWeaponMasteryIds(actor, className) : [];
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

function dnd5eSrdNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function availableRestHitDice(actor: Actor) {
  const storedPools = dnd5eSrdHitDicePools(actor);
  const primaryClassName = dnd5eSrdAdvancementClassName(actor);
  const aggregate = isRecord(actor.data.hitDice) ? actor.data.hitDice : {};
  return storedPools.length > 0
      ? storedPools
      : [
          {
            className: primaryClassName,
            size: normalizeNonEmptyString(aggregate.size) ?? dnd5eSrdClassHitDieSize(primaryClassName, actor),
            current: Math.max(0, Math.floor(dnd5eSrdNumber(aggregate.current, dnd5eSrdNumber(aggregate.max, 0)))),
            max: Math.max(0, Math.floor(dnd5eSrdNumber(aggregate.max, 0))),
          },
        ];
}

export function planRestHitDice(actor: Actor, selections: Array<{ className?: string }>) {
  if (!Array.isArray(selections) || selections.length > 20) throw new Error("A Short Rest can spend at most 20 Hit Dice at once");
  const pools = availableRestHitDice(actor);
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
    return { className: pool.className, formula: `1${pool.size}` };
  });
}

export function dnd5eSrdServerRestHitDice(actor: Actor, selections: Array<{ className?: string }>): NonNullable<SystemRestOptions["hitDice"]> {
  return planRestHitDice(actor, selections).map(({ className, formula }) => ({ className, roll: rollFormula(formula).total }));
}

// Keep stale choices available for recovery or cancellation. Only commit needs the original sheet revision.
export function pendingAdvancementForActor(store: StateStore, actor: Actor) {
  return store.state.pendingAdvancements.find((entry) =>
    entry.actorId === actor.id && entry.campaignId === actor.campaignId && entry.systemId === actor.systemId,
  );
}

export function actorAdvancementInfo(store: StateStore, actor: Actor, includeProgression = false) {
  const options = advancementOptionsForActor(actor);
  if (actor.systemId !== DND_5E_SRD_SYSTEM_ID) return { actorId: actor.id, options };
  const pendingAdvancement = pendingAdvancementForActor(store, actor);
  const summary = {
    actorId: actor.id,
    options,
    xp: dnd5eSrdXpProgress(actor),
    ...(pendingAdvancement ? { pendingAdvancement: structuredClone(pendingAdvancement) } : {}),
    ...(includeProgression ? { progression: dnd5eSrdCharacterProgression(actor) } : {}),
  };
  if (summary.xp.level >= 20) return summary;
  const primaryPath = dnd5eSrdAdvancementPath(actor);
  const nextCharacterLevel = summary.xp.level + 1;
  const weapons = new Map<string, WeaponOption>();
  const candidates = new Map<string, ReturnType<typeof dnd5eSrdSubclassOptionsForActor>>();
  function subclasses(className: string) {
    const stored = candidates.get(className);
    if (stored) return stored;
    const options = dnd5eSrdSubclassOptionsForActor(actor, className);
    candidates.set(className, options);
    return options;
  }
  const multiclassOptions = dnd5eSrdClassProfilesForActor(actor).map((profile) => {
    const path = dnd5eSrdAdvancementPath(actor, profile.name);
    const { className, nextClassLevel, grantsFeat } = path;
    const { reasons } = dnd5eSrdCanMulticlassInto(actor, className);
    const requiresSubclass = nextClassLevel >= profile.subclassSelectionLevel && !dnd5eSrdStoredSubclassId(actor, className);
    if (requiresSubclass && !subclasses(className).some((option) => option.selectionLevel <= nextClassLevel)) {
      reasons.push(`Attach a ${className} subclass for class level ${nextClassLevel} before advancing.`);
    }
    const training = dnd5eSrdMulticlassTraining(actor, className);
    const feats = grantsFeat
      ? dnd5eSrdAdvancementEligibleFeats(actor, { nextClassLevel, nextCharacterLevel }).map((feat) => dnd5eSrdProgressionFeat(actor, feat))
      : [];
    return {
      ...path,
      eligible: reasons.length === 0,
      reasons,
      requiresSubclass,
      ...(training ? { training } : {}),
      ...(grantsFeat ? { feats } : {}),
      weaponMastery: dnd5eSrdAdvancementWeaponMasteryInfo(actor, className, nextClassLevel, weapons),
    };
  });
  const primary = multiclassOptions.find((option) => option.className === primaryPath.className);
  const advancementPaths = multiclassOptions.filter((option) => option.eligible || option === primary);
  const subclassOptions = advancementPaths
    .flatMap((path) =>
      subclasses(path.className).map((option) => ({
        id: option.id,
        name: option.name,
        className: option.className,
        selectionLevel: option.selectionLevel,
        ...(option.summary ? { summary: option.summary } : {}),
        featureNames: [...new Set(option.features.flatMap((feature) => [...feature.names]))],
        ...(option.alwaysPreparedSpells?.length ? { alwaysPreparedSpells: [...option.alwaysPreparedSpells] } : {}),
      })),
    );
  const spellItems = actorSpellItems(store, actor);
  const spellAdvancementPaths = advancementPaths.flatMap((path) => {
    const profile = dnd5eSrdSpellcastingClassProfile(path.className, path.nextClassLevel);
    if (!profile) return [];
    const ownedAlwaysPrepared = alwaysPreparedForClass(actor, spellItems, profile.spellcastingAbility);
    const alwaysPreparedSpellIds = [...new Set([...ownedAlwaysPrepared, ...profile.alwaysPreparedSpellIds])];
    const cantrips = dnd5eSrdAdvancementCantrips(actor, profile.className, profile.classLevel, alwaysPreparedSpellIds);
    const replacementLimit = profile.classLevel > 1
      ? dnd5eSrdSpellReplacementLimit(profile.className) : undefined;
    return [{
      className: profile.className,
      nextClassLevel: profile.classLevel,
      spellcastingAbility: profile.spellcastingAbility,
      acquisitionMode: profile.acquisitionMode,
      maxSpellLevel: profile.maxSpellLevel,
      preparedSpellCapacity: profile.preparedSpellCapacity,
      spellbookAdditions: profile.spellbookAdditions,
      ...(profile.className === "Wizard" && profile.classLevel > 1 ? {
        wizardBook: dnd5eSrdAdvancementWizardBook(actor, spellItems, alwaysPreparedSpellIds),
      } : {}),
      ...(cantrips ? { cantrips } : {}),
      currentPreparedSpellIds: dnd5eSrdPreparedSpellIdsForClass(actor, profile.className).filter((id) => !alwaysPreparedSpellIds.includes(id)),
      ...(typeof replacementLimit === "number" ? { replacementLimit } : {}),
      ...(alwaysPreparedSpellIds.length ? { alwaysPreparedSpellIds } : {}),
      eligibleSpells: dnd5eSrdAdvancementSpells(profile.className, profile.maxSpellLevel),
    }];
  });
  return {
    ...summary,
    advancementClassName: primaryPath.className,
    skillPool: dnd5eSrdAdvancementSkillPool(actor),
    nextClassLevel: primaryPath.nextClassLevel,
    grantsFeat: primaryPath.grantsFeat,
    requiresSubclass: primary?.requiresSubclass ?? false,
    subclassOptions,
    weaponMastery: primary?.weaponMastery,
    feats: primary?.feats ?? [],
    multiclassOptions,
    ...(spellAdvancementPaths.length > 0 ? { spellAdvancement: { paths: spellAdvancementPaths } } : {}),
  };
}
