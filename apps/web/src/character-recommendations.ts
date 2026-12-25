import { dnd5eAbilities, dnd5eStandardArray, type Dnd5eAbility } from "@open-tabletop/api-contracts/domain-types";
import { dndPreferredStartingWeapon } from "@open-tabletop/api-contracts/dnd-gear";
import type { Dnd5eAbilityScores } from "@open-tabletop/api-contracts/character-scores";
import type { CharacterCreateInput, CharacterOriginsInfo } from "./character-creator-dialog.js";

/** Preferences, never grants. Only options present in the current table's
 * catalog survive a recommendation. The host still evaluates the full build. */
interface ClassSuggestion {
  species: string;
  background: string;
  approach: string;
  priorities: Dnd5eAbility[];
  skills: string[];
  cantrips?: string[];
  spells?: string[];
}

export const classSuggestions: Readonly<Record<string, ClassSuggestion>> = {
  fighter: {
    species: "orc", background: "soldier", approach: "Hold the front line with heavy armor and a greatsword.",
    priorities: ["strength", "constitution", "dexterity", "wisdom"], skills: ["perception", "survival"]
  },
  barbarian: {
    species: "goliath", background: "soldier", approach: "Lead the charge with a greataxe and Rage.",
    priorities: ["strength", "constitution", "dexterity", "wisdom"], skills: ["perception", "survival"]
  },
  bard: {
    species: "halfling", background: "acolyte", approach: "Inspire allies, heal at range and talk your way past trouble.",
    priorities: ["charisma", "dexterity", "constitution", "wisdom"], skills: ["performance", "persuasion", "deception"],
    cantrips: ["vicious-mockery", "mage-hand"], spells: ["healing-word", "heroism", "thunderwave", "charm-person"]
  },
  cleric: {
    species: "dwarf", background: "acolyte", approach: "Shield the party with protective magic and healing.",
    priorities: ["wisdom", "constitution", "strength", "dexterity", "charisma"], skills: ["medicine", "persuasion"],
    cantrips: ["guidance", "sacred-flame", "spare-the-dying"], spells: ["bless", "command", "cure-wounds", "healing-word"]
  },
  druid: {
    species: "elf", background: "sage", approach: "Control the terrain and tend wounds with nature magic.",
    priorities: ["wisdom", "constitution", "dexterity", "intelligence"], skills: ["nature", "perception"],
    cantrips: ["guidance", "produce-flame"], spells: ["cure-wounds", "entangle", "faerie-fire", "goodberry"]
  },
  paladin: {
    species: "dragonborn", background: "soldier", approach: "Protect allies with a shield, sword and healing touch.",
    priorities: ["strength", "charisma", "constitution", "wisdom"], skills: ["persuasion", "insight"],
    spells: ["bless", "cure-wounds"]
  },
  monk: {
    species: "human", background: "soldier", approach: "Fight unarmored and follow a spear strike with a swift punch.",
    priorities: ["dexterity", "wisdom", "constitution", "strength"], skills: ["acrobatics", "insight"]
  },
  ranger: {
    species: "elf", background: "criminal", approach: "Scout ahead and cover the party with a longbow.",
    priorities: ["dexterity", "wisdom", "constitution", "strength"], skills: ["perception", "survival", "nature"],
    spells: ["alarm", "goodberry"]
  },
  rogue: {
    species: "halfling", background: "criminal", approach: "Slip past guards and strike from hiding with a shortbow.",
    priorities: ["dexterity", "constitution", "wisdom", "intelligence", "charisma"], skills: ["perception", "investigation", "acrobatics", "deception"]
  },
  sorcerer: {
    species: "dragonborn", background: "acolyte", approach: "Use innate magic to attack at range and turn aside a hit.",
    priorities: ["charisma", "constitution", "dexterity", "wisdom"], skills: ["arcana", "persuasion"],
    cantrips: ["fire-bolt", "light", "message", "acid-splash"], spells: ["shield", "sleep"]
  },
  warlock: {
    species: "tiefling", background: "acolyte", approach: "Hurl Eldritch Blast and recover Pact Magic on a short rest.",
    priorities: ["charisma", "constitution", "dexterity", "wisdom"], skills: ["arcana", "investigation"],
    cantrips: ["eldritch-blast", "prestidigitation"], spells: ["hellish-rebuke", "hex"]
  },
  wizard: {
    species: "gnome", background: "sage", approach: "Prepare a versatile spellbook for defense, discovery and damage.",
    priorities: ["intelligence", "constitution", "dexterity", "wisdom"], skills: ["investigation", "insight"],
    cantrips: ["fire-bolt", "light", "mage-hand"], spells: ["magic-missile", "shield", "burning-hands", "detect-magic", "charm-person", "alarm"]
  }
};

const firstNames = ["Ash", "Briar", "Corin", "Dara", "Ember", "Finn", "Hollis", "Kit", "Lark", "Morgan", "Nima", "Orin", "Quill", "Runa", "Sable", "Vale"];
const familyNames = ["Alder", "Bramble", "Crow", "Dawn", "Fallow", "Flint", "Hawthorn", "Lake", "Marsh", "Reed", "Rowan", "Rush", "Slate", "Swift", "Tarn", "Wren"];

export function suggestCharacterName(previous = ""): string {
  const index = Math.floor(Math.random() * firstNames.length * familyNames.length);
  const nameAt = (i: number) => firstNames[i % firstNames.length] + " " + familyNames[Math.floor(i / firstNames.length) % familyNames.length];
  return nameAt(index) === previous ? nameAt(index + 1) : nameAt(index);
}

/** A class from the campaign says which abilities matter. The rest follows from that. */
export function classSuggestion(templateId: string, catalog?: CharacterOriginsInfo): ClassSuggestion | undefined {
  const template = catalog?.campaignTemplates?.find((row) => row.id === templateId);
  if (!catalog || !template) return classSuggestions[templateId];
  const listed = template.data?.primaryAbilities;
  const primary = dnd5eAbilities.filter((ability) => Array.isArray(listed) && listed.includes(ability));
  const fits = catalog.backgrounds.find((row) => primary.length > 0 && row.abilityScores.includes(primary[0]!));
  return {
    species: "human", background: fits?.id ?? "soldier", approach: template.summary, skills: [],
    priorities: [...new Set<Dnd5eAbility>([...primary, "constitution", "dexterity", "wisdom"])]
  };
}

export function classPriorities(templateId: string, catalog?: CharacterOriginsInfo) {
  return [...new Set([...(classSuggestion(templateId, catalog)?.priorities ?? []), ...dnd5eAbilities])];
}

export function suggestScores(templateId: string, scores: readonly number[] = dnd5eStandardArray, catalog?: CharacterOriginsInfo): Dnd5eAbilityScores {
  const sorted = [...scores].sort((a, b) => b - a);
  return Object.fromEntries(classPriorities(templateId, catalog).map((ability, i) => [ability, sorted[i]!])) as Dnd5eAbilityScores;
}

function choose(available: string[], count: number, preferred: Array<string | undefined> = [], taken: string[] = []) {
  return [...new Set([...preferred, ...available])].filter((id): id is string =>
    !!id && available.includes(id) && !taken.includes(id)).slice(0, count);
}

function equipmentChoices(
  kit: CharacterOriginsInfo["classStartingEquipment"][number]["packages"][number],
  current: Record<string, string> = {}, tools: string[] = []
) {
  const choices = kit.choices.filter((choice) => !choice.matchSelection);
  if (!choices.length) return;
  return Object.fromEntries(choices.map((choice) =>
    [choice.id, choose(choice.optionIds, 1, [current[choice.id], ...tools])[0]!]));
}

export function suggestCharacter(
  templateId: string, catalog: CharacterOriginsInfo, identity: Pick<CharacterCreateInput, "ownerUserId" | "name">,
  current?: CharacterCreateInput
): CharacterCreateInput | undefined {
  const choice = classSuggestion(templateId, catalog);
  if (!choice) return;
  const speciesId = current?.speciesId ?? choice.species;
  const background = catalog.backgrounds.find((row) => row.id === (current?.backgroundId ?? choice.background));
  const skills = catalog.classSkillChoices.find((row) => row.templateId === templateId);
  const languages = catalog.classLanguageChoices.find((row) => row.templateId === templateId);
  const equipment = catalog.classStartingEquipment.find((row) => row.templateId === templateId);
  const gear = catalog.backgroundStartingEquipment.find((row) => row.backgroundId === background?.id);
  const mastery = catalog.classWeaponMasteryChoices.find((row) => row.templateId === templateId);
  const spells = catalog.classSpellChoices.find((row) => row.templateId === templateId);
  const kit = equipment?.packages.find((row) => row.id === current?.classEquipmentPackageId) ?? equipment?.packages[0];
  const supplies = gear?.packages.find((row) => row.id === current?.backgroundEquipmentPackageId) ?? gear?.packages[0];
  if (!background || !skills || !equipment || !gear || !mastery || !spells || !kit || !supplies ||
      !catalog.species.some((row) => row.id === speciesId)) return;

  const language = catalog.originLanguageChoice;
  const originLanguages = choose(language.languageIds, language.count, [...(current?.originLanguageChoices ?? []), speciesId, "elvish", "draconic"], language.fixedLanguageIds);
  const classSkills = choose(skills.skillIds, skills.count, [...(current?.classSkillProficiencies ?? []), ...choice.skills],
    [...background.skillProficiencies, ...(speciesId === "human" && current?.skillProficiency ? [current.skillProficiency] : [])]);
  const tools = choose(equipment.toolProficiencyChoice.optionIds, equipment.toolProficiencyChoice.count,
    [...(current?.classToolProficiencyChoices ?? []), "flute", "lute", "drum"]);
  const priorities = classPriorities(templateId, catalog);
  const boosts = choose(background.abilityScores, 2, priorities);
  const preferredWeapon = dndPreferredStartingWeapon(templateId);
  const kitItems = kit.grants.map((row) => row.entryId);
  const result: CharacterCreateInput = {
    ownerUserId: identity.ownerUserId, name: identity.name.trim() ? identity.name : suggestCharacterName(),
    creationMode: "level-one-srd", speciesId, backgroundId: background.id,
    abilityScoreMethod: current?.abilityScoreMethod ?? "standard-array",
    abilityScoreIncreases: current?.abilityScoreIncreases ?? { [boosts[0]!]: 2, [boosts[1]!]: 1 },
    originLanguageChoices: originLanguages,
    classLanguageChoices: languages ? choose(languages.languageIds, languages.count, current?.classLanguageChoices,
      [...language.fixedLanguageIds, ...originLanguages, ...languages.fixedLanguageIds]) : [],
    classSkillProficiencies: classSkills, classToolProficiencyChoices: tools,
    classEquipmentPackageId: kit.id, backgroundEquipmentPackageId: supplies.id,
    classEquipmentChoices: equipmentChoices(kit, current?.classEquipmentChoices, tools),
    backgroundEquipmentChoices: equipmentChoices(supplies, current?.backgroundEquipmentChoices),
    backgroundToolProficiencyChoice: choose(gear.toolProficiencyChoice.optionIds, gear.toolProficiencyChoice.count,
      [current?.backgroundToolProficiencyChoice])[0],
    weaponMasteryChoices: choose(mastery.weaponIds, mastery.count,
      [...(current?.weaponMasteryChoices ?? []), kitItems.find((id) => id === preferredWeapon), ...kitItems])
  };
  if (result.abilityScoreMethod === "standard-array") result.standardArrayAssignment = current?.standardArrayAssignment ?? suggestScores(templateId, undefined, catalog);
  else {
    result.abilityScores = current?.abilityScores;
    if (result.abilityScoreMethod === "rolled") result.scoreRoll = current?.scoreRoll;
  }

  const known = [...classSkills, ...background.skillProficiencies];
  if (speciesId === "human") {
    result.skillProficiency = choose(catalog.skills.map((skill) => skill.id), 1, [current?.skillProficiency, "perception"], known)[0];
    if (result.skillProficiency) known.push(result.skillProficiency);
    result.originFeat = choose(catalog.originFeats, 1, [current?.originFeat, "Skilled"], [background.feat])[0];
    if (result.originFeat === "Skilled") {
      const excluded = [...known, ...equipment.fixedToolProficiencyIds, ...tools, ...background.toolProficiencies, result.backgroundToolProficiencyChoice ?? ""];
      result.skilledProficiencyChoices = choose(catalog.skilledProficiencyOptions.map((row) => row.id), 3,
        [...(current?.skilledProficiencyChoices ?? []), "stealth", "medicine", "survival"], excluded);
      known.push(...result.skilledProficiencyChoices.filter((id) => catalog.skills.some((skill) => skill.id === id)));
    }
  }
  if (speciesId === "dragonborn") result.draconicAncestry = current?.draconicAncestry ?? "gold";
  if (speciesId === "goliath") result.giantAncestry = current?.giantAncestry ?? "cloud";
  if (speciesId === "elf") {
    result.elfLineage = current?.elfLineage ?? "wood-elf";
    if (result.elfLineage === "high-elf") result.elfCantrip = current?.elfCantrip ?? "prestidigitation";
  }
  if (speciesId === "gnome") result.gnomeLineage = current?.gnomeLineage ?? "forest-gnome";
  if (speciesId === "tiefling") result.tieflingLegacy = current?.tieflingLegacy ?? "infernal";
  const castingAbility = choose(catalog.spellcastingAbilities, 1, priorities)[0];
  if (["elf", "gnome", "tiefling"].includes(speciesId)) result.speciesSpellcastingAbility = current?.speciesSpellcastingAbility ?? castingAbility;
  if (templateId === "fighter") result.fightingStyle = current?.fightingStyle ?? "defense";
  if (templateId === "cleric") result.divineOrder = current?.divineOrder ?? "protector";
  if (templateId === "druid") result.primalOrder = current?.primalOrder ?? "warden";
  if (templateId === "warlock") result.eldritchInvocation = current?.eldritchInvocation ?? "eldritch-mind";
  if (templateId === "rogue") result.rogueExpertiseChoices = choose(known, 2, [...(current?.rogueExpertiseChoices ?? []), "stealth", "perception"]);

  // Retain deliberate choices before using defaults from any source. The
  // spellbook contains the prepared subset and counts only once.
  const granted = [...spells.alwaysPreparedSpellIds];
  const preferences = [
    ...(current?.classCantripChoices ?? []), ...(current?.classPreparedSpellChoices ?? []), ...(current?.wizardSpellbookChoices ?? []),
    ...(current?.backgroundMagicInitiateCantrips ?? []), current?.backgroundMagicInitiateSpell,
    ...(current?.originFeatMagicInitiateCantrips ?? []), current?.originFeatMagicInitiateSpell,
    ...(current?.pactTomeCantripChoices ?? []), ...(current?.pactTomeRitualChoices ?? [])
  ];
  function pickSpells(ids: string[], count: number, selected: Array<string | undefined> = [], defaults: string[] = []) {
    const unclaimed = ids.filter((id) => !preferences.includes(id));
    const picks = choose(ids, count, [...selected, ...defaults.filter((id) => unclaimed.includes(id)), ...unclaimed], granted);
    granted.push(...picks);
    return picks;
  }
  const bonus = result.divineOrder === "thaumaturge" || result.primalOrder === "magician" ? 1 : 0;
  result.classCantripChoices = pickSpells(spells.cantripIds, spells.cantripCount + bonus, current?.classCantripChoices, choice.cantrips);
  if (spells.spellbookSpellCount) {
    result.wizardSpellbookChoices = pickSpells(spells.levelOneSpellIds, spells.spellbookSpellCount,
      [...(current?.wizardSpellbookChoices ?? []), ...(current?.classPreparedSpellChoices ?? [])], choice.spells);
    result.classPreparedSpellChoices = choose(result.wizardSpellbookChoices, spells.preparedSpellCount, current?.classPreparedSpellChoices);
  } else result.classPreparedSpellChoices = pickSpells(spells.levelOneSpellIds, spells.preparedSpellCount, current?.classPreparedSpellChoices, choice.spells);

  for (const source of ["background", "originFeat"] as const) {
    const feat = catalog.originFeatOptions.find((option) => option.id === (source === "background" ? background.feat : result.originFeat));
    const list = feat?.magicInitiateClass;
    if (!list) continue;
    const options = (level: number) => catalog.spellOptions.filter((row) => row.level === level && row.classes.includes(list)).map((row) => row.id);
    const cantrips = `${source}MagicInitiateCantrips` as const;
    const spell = `${source}MagicInitiateSpell` as const;
    const ability = `${source}MagicInitiateAbility` as const;
    result[cantrips] = pickSpells(options(0), 2, current?.[cantrips], ["guidance", "light", "ray-of-frost", "mending"]);
    result[spell] = pickSpells(options(1), 1, [current?.[spell]], ["healing-word", "sanctuary", "shield", "magic-missile"])[0];
    result[ability] = current?.[ability] ?? castingAbility;
  }
  if (result.eldritchInvocation === "pact-of-the-tome") {
    result.pactTomeCantripChoices = pickSpells(catalog.spellOptions.filter((row) => !row.level).map((row) => row.id), 3, current?.pactTomeCantripChoices);
    result.pactTomeRitualChoices = pickSpells(catalog.spellOptions.filter((row) => row.level === 1 && row.ritual).map((row) => row.id), 2, current?.pactTomeRitualChoices);
  }
  return result;
}
