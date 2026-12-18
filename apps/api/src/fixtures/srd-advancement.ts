import type { Actor, Item } from "@open-tabletop/core";
import {
  DND_5E_SRD_PREPARED_SPELL_CAPACITY,
  dnd5eSrdCompendium,
  dnd5eSrdWeaponMasteryChoiceCount,
  dnd5eSrdWeaponMasteryEligibleWeaponIds
} from "@open-tabletop/system-sdk";

// The bundled catalog is static. Filter a fresh list on every level-up,
// keeping the actor's current spells and items authoritative.
let catalog: ReturnType<typeof dnd5eSrdCompendium> | undefined;

export function srdAdvancementPayload(nextClassLevel: number, className: string, actor: Actor, actorItems: Item[]) {
  const abilityChoicesByLevel: Record<number, Record<string, number>> = {
    4: { strength: 2 },
    6: { charisma: 2 },
    8: { dexterity: 2 },
    10: { intelligence: 2 },
    12: { constitution: 2 },
    14: { strength: 2 },
    16: { wisdom: 2 },
  };
  const normalizedClass = className.toLowerCase();
  const subclassByClass: Record<string, string> = {
    barbarian: "path-of-the-berserker",
    bard: "college-of-lore",
    cleric: "life-domain",
    druid: "circle-of-the-land",
    fighter: "champion",
    monk: "warrior-of-the-open-hand",
    paladin: "oath-of-devotion",
    ranger: "hunter",
    rogue: "thief",
    sorcerer: "draconic-sorcery",
    warlock: "fiend-patron",
    wizard: "evoker",
  };
  const generalFeatLevels = normalizedClass === "fighter"
    ? new Set([4, 6, 8, 12, 14, 16])
    : normalizedClass === "rogue"
      ? new Set([4, 8, 10, 12, 16])
      : new Set([4, 8, 12, 16]);
  const abilityChoices = generalFeatLevels.has(nextClassLevel) ? abilityChoicesByLevel[nextClassLevel] : undefined;
  const priorMasteryCount = dnd5eSrdWeaponMasteryChoiceCount(className, nextClassLevel - 1);
  const masteryCount = dnd5eSrdWeaponMasteryChoiceCount(className, nextClassLevel);
  const weaponMasteryChoices = masteryCount > 0 && (nextClassLevel === 2 || masteryCount !== priorMasteryCount)
    ? dnd5eSrdWeaponMasteryEligibleWeaponIds(className).slice(0, masteryCount)
    : undefined;
  const canonicalSpellcastingClass = Object.keys(DND_5E_SRD_PREPARED_SPELL_CAPACITY)
    .find((candidate) => candidate.toLowerCase() === normalizedClass);
  const preparedSpellCapacity = canonicalSpellcastingClass
    ? DND_5E_SRD_PREPARED_SPELL_CAPACITY[canonicalSpellcastingClass]?.[nextClassLevel - 1]
    : undefined;
  const spellcasting = actor.data.spellcasting && typeof actor.data.spellcasting === "object" && !Array.isArray(actor.data.spellcasting)
    ? actor.data.spellcasting as Record<string, unknown>
    : {};
  const currentPreparedByClass = spellcasting.preparedSpellsByClass && typeof spellcasting.preparedSpellsByClass === "object" && !Array.isArray(spellcasting.preparedSpellsByClass)
    ? Object.entries(spellcasting.preparedSpellsByClass as Record<string, unknown>)
      .find(([candidate]) => candidate.toLowerCase() === normalizedClass)?.[1]
    : undefined;
  const currentPrepared = Array.isArray(currentPreparedByClass) ? currentPreparedByClass : spellcasting.preparedSpells;
  const currentPreparedSpellIds = Array.isArray(currentPrepared)
    ? currentPrepared.filter((spellId): spellId is string => typeof spellId === "string" && spellId.length > 0)
    : [];
  const maxSpellLevel = canonicalSpellcastingClass
    ? normalizedClass === "warlock"
      ? Math.min(5, Math.ceil(nextClassLevel / 2))
      : normalizedClass === "paladin" || normalizedClass === "ranger"
        ? Math.min(5, Math.ceil(nextClassLevel / 4))
        : Math.min(9, Math.ceil(nextClassLevel / 2))
    : 0;
  const eligibleSpellIds = canonicalSpellcastingClass
    ? (catalog ??= dnd5eSrdCompendium())
      .filter((entry) => entry.type === "spell"
        && typeof entry.data.level === "number"
        && entry.data.level >= 1
        && entry.data.level <= maxSpellLevel
        && Array.isArray(entry.data.classes)
        && entry.data.classes.some((candidate) => typeof candidate === "string" && candidate.toLowerCase() === normalizedClass))
      .sort((left, right) => Number(left.data.level) - Number(right.data.level) || left.id.localeCompare(right.id))
      .map((entry) => entry.id)
    : [];
  const alwaysPreparedSpellIds = new Set(actorItems.flatMap((item) => {
    if (item.type !== "spell" || item.data.alwaysPrepared !== true) return [];
    const minimumLevel = typeof item.data.minimumCharacterLevel === "number" ? item.data.minimumCharacterLevel : 1;
    const compendiumId = item.data.compendiumId ?? item.data.compendiumEntryId;
    return minimumLevel <= nextClassLevel && typeof compendiumId === "string" ? [compendiumId] : [];
  }));
  const currentSpellbookSpellIds = Array.isArray(spellcasting.spellbookSpells)
    ? spellcasting.spellbookSpells.filter((spellId): spellId is string => typeof spellId === "string" && spellId.length > 0)
    : [];
  const wizardSpellbookAdditions = normalizedClass === "wizard"
    ? eligibleSpellIds.filter((spellId) => !currentSpellbookSpellIds.includes(spellId)).slice(0, 2)
    : undefined;
  const resultingSpellbookSpellIds = normalizedClass === "wizard"
    ? [...new Set([...currentSpellbookSpellIds, ...(wizardSpellbookAdditions ?? [])])]
    : eligibleSpellIds;
  const classPreparedSpellChoices = preparedSpellCapacity === undefined
    ? undefined
    : [...new Set([
      ...currentPreparedSpellIds.filter((spellId) => !alwaysPreparedSpellIds.has(spellId)),
      ...resultingSpellbookSpellIds.filter((spellId) => !alwaysPreparedSpellIds.has(spellId))
    ])].slice(0, preparedSpellCapacity);
  return {
    optionId: "level-up",
    hitPointMode: "fixed" as const,
    ...(nextClassLevel === 3 ? { subclassId: subclassByClass[normalizedClass] } : {}),
    ...(weaponMasteryChoices ? { weaponMasteryChoices } : {}),
    ...(wizardSpellbookAdditions ? { wizardSpellbookAdditions } : {}),
    ...(classPreparedSpellChoices ? { classPreparedSpellChoices } : {}),
    ...(abilityChoices ? { featId: "ability-score-improvement", abilityChoices } : {}),
    ...(nextClassLevel === 19 ? { featId: "boon-of-fortitude", abilityChoices: { strength: 1 } } : {})
  };
}
