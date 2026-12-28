import type { Actor } from "./domain-types.js";

type Character = Pick<Actor, "data">;

const text = (value: unknown) => typeof value === "string" && value.trim() ? value.trim() : undefined;
const record = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

function selected(actor: Character, className: string) {
  const key = className.toLowerCase();
  const stored = Object.entries(record(actor.data.subclasses)).find(([name]) => name.toLowerCase() === key)?.[1];
  return text(stored) ?? (text(actor.data.class)?.toLowerCase() === key ? text(actor.data.subclass) : undefined);
}

/** The sheet and the rules engine must offer the same subclass actions.
 * Explicit per-class selections take precedence over stale legacy grants.
 * Each caller uses its own existing class-level reader. */
export function dndSubclassChecks(levelOf: (actor: Character, className: string) => number) {
  function hasLevel(actor: Character, className: string, minimum: number, ...selections: string[]) {
    const choice = selected(actor, className)?.toLowerCase();
    return !!choice && levelOf(actor, className) >= minimum &&
      selections.some((name) => name.toLowerCase() === choice);
  }

  const subclass = (className: string, ...names: string[]) => {
    const choices = names.map((name) => name.toLowerCase());
    return (minimum: number, legacyFeatures: string[], resource?: string) => (actor: Character): boolean => {
      const choice = selected(actor, className);
      if (choice) return choices.includes(choice.toLowerCase()) && levelOf(actor, className) >= minimum;
      const features = actor.data.features;
      return (Array.isArray(features) && legacyFeatures.some((feature) => features.includes(feature))) ||
        (resource !== undefined && resource in record(actor.data.resources));
    };
  };

  const fighter = subclass("Fighter", "champion");
  const cleric = subclass("Cleric", "life-domain", "Life Domain");
  const bard = subclass("Bard", "college-of-lore", "College of Lore");
  const paladin = subclass("Paladin", "oath-of-devotion", "Oath of Devotion");
  const ranger = subclass("Ranger", "hunter");
  const monk = subclass("Monk", "warrior-of-the-open-hand", "Warrior of the Open Hand");
  const sorcerer = subclass("Sorcerer", "draconic-sorcery", "Draconic Sorcery");
  const wizard = subclass("Wizard", "evoker");
  const warlock = subclass("Warlock", "fiend-patron", "Fiend Patron");
  const druid = subclass("Druid", "circle-of-the-moon", "Circle of the Moon");
  const rogue = subclass("Rogue", "thief");
  const barbarian = subclass("Barbarian", "path-of-the-berserker", "Path of the Berserker");

  return {
    dnd5eSrdHasSelectedSubclassLevel: hasLevel,
    dnd5eSrdLegacySubclassStateAllowed: (actor: Character, className: string) => !selected(actor, className),
    dnd5eSrdHasChampionImprovedCritical: fighter(3, ["Improved Critical"]),
    dnd5eSrdHasChampionRemarkableAthlete: fighter(3, ["Remarkable Athlete"]),
    dnd5eSrdHasChampionHeroicWarrior: fighter(10, ["Heroic Warrior"]),
    dnd5eSrdHasChampionSuperiorCritical: fighter(15, ["Superior Critical"]),
    dnd5eSrdHasChampionSurvivor: fighter(18, ["Survivor"]),
    dnd5eSrdHasLifeDisciple: cleric(3, ["Disciple of Life"]),
    dnd5eSrdHasLifePreserveLife: cleric(3, ["Preserve Life"]),
    dnd5eSrdHasLifeBlessedHealer: cleric(6, ["Blessed Healer"]),
    dnd5eSrdHasLifeSupremeHealing: cleric(17, ["Supreme Healing"]),
    dnd5eSrdHasLoreCuttingWords: bard(3, ["College of Lore", "Cutting Words"]),
    dnd5eSrdHasLoreMagicalDiscoveries: bard(6, ["Magical Discoveries"]),
    dnd5eSrdHasLorePeerlessSkill: bard(14, ["Peerless Skill"]),
    dnd5eSrdHasDevotionSacredWeapon: paladin(3, ["Oath of Devotion", "Sacred Weapon"]),
    dnd5eSrdHasDevotionAura: paladin(7, ["Aura of Devotion"]),
    dnd5eSrdHasDevotionSmiteProtection: paladin(15, ["Smite of Protection"]),
    dnd5eSrdHasDevotionHolyNimbus: paladin(20, ["Holy Nimbus"], "holyNimbus"),
    dnd5eSrdHasHunterLore: ranger(3, ["Hunter", "Hunter's Lore"]),
    dnd5eSrdHasHunterPrey: ranger(3, ["Hunter's Prey"]),
    dnd5eSrdHasHunterDefensiveTactics: ranger(7, ["Defensive Tactics"]),
    dnd5eSrdHasHunterSuperiorPrey: ranger(11, ["Superior Hunter's Prey"]),
    dnd5eSrdHasHunterSuperiorDefense: ranger(15, ["Superior Hunter's Defense"]),
    dnd5eSrdHasOpenHandTechnique: monk(3, ["Warrior of the Open Hand", "Open Hand Technique"]),
    dnd5eSrdHasOpenHandWholeness: monk(6, ["Wholeness of Body"], "wholenessOfBody"),
    dnd5eSrdHasOpenHandFleetStep: monk(11, ["Fleet Step"]),
    dnd5eSrdHasOpenHandQuiveringPalm: monk(17, ["Quivering Palm"]),
    dnd5eSrdHasDraconicResilience: sorcerer(3, ["Draconic Sorcery", "Draconic Resilience"]),
    dnd5eSrdHasDraconicElementalAffinity: sorcerer(6, ["Elemental Affinity"]),
    dnd5eSrdHasDraconicWings: sorcerer(14, ["Dragon Wings"], "dragonWings"),
    dnd5eSrdHasDraconicCompanion: sorcerer(18, ["Dragon Companion"], "dragonCompanion"),
    dnd5eSrdHasEvokerPotentCantrip: wizard(3, ["Evoker", "Potent Cantrip"]),
    dnd5eSrdHasEvokerSculptSpells: wizard(6, ["Sculpt Spells"]),
    dnd5eSrdHasEvokerEmpoweredEvocation: wizard(10, ["Empowered Evocation"]),
    dnd5eSrdHasEvokerOverchannel: wizard(14, ["Overchannel"], "overchannel"),
    dnd5eSrdHasFiendDarkBlessing: warlock(3, ["Fiend Patron", "Dark One's Blessing"]),
    dnd5eSrdHasFiendDarkLuck: warlock(6, ["Dark One's Own Luck"], "fiendLuck"),
    dnd5eSrdHasFiendResilience: warlock(10, ["Fiendish Resilience"]),
    dnd5eSrdHasFiendHurlThroughHell: warlock(14, ["Hurl Through Hell"], "hurlThroughHell"),
    dnd5eSrdHasMoonCircleForms: druid(3, ["Circle of the Moon", "Circle Forms"]),
    dnd5eSrdHasMoonImprovedCircleForms: druid(6, ["Improved Circle Forms"]),
    dnd5eSrdHasMoonlightStep: druid(10, ["Moonlight Step"], "moonlightStep"),
    dnd5eSrdHasMoonLunarForm: druid(14, ["Lunar Form"]),
    dnd5eSrdHasThiefFastHands: rogue(3, ["Fast Hands"]),
    dnd5eSrdHasThiefSecondStoryWork: rogue(3, ["Second-Story Work"]),
    dnd5eSrdHasThiefSupremeSneak: rogue(9, ["Supreme Sneak"]),
    dnd5eSrdHasThiefUseMagicDevice: rogue(13, ["Use Magic Device"]),
    dnd5eSrdHasThiefReflexes: rogue(17, ["Thief's Reflexes"]),
    dnd5eSrdHasBerserkerFrenzy: barbarian(3, ["Frenzy"]),
    dnd5eSrdHasBerserkerMindlessRage: barbarian(6, ["Mindless Rage"]),
    dnd5eSrdHasBerserkerRetaliation: barbarian(10, ["Retaliation"]),
    dnd5eSrdHasBerserkerIntimidatingPresence: barbarian(14, ["Intimidating Presence"]),
  };
}
