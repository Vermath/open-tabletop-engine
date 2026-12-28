import type { GenericFantasyCompendiumEntry } from "./index.js";
import {
  DND_5E_SRD_VERSION,
  DND_5E_SRD_CANTRIP_D6_SCALING,
  DND_5E_SRD_CANTRIP_D8_SCALING,
  DND_5E_SRD_CANTRIP_D10_SCALING,
  DND_5E_SRD_CANTRIP_D12_SCALING,
} from "./dnd-static-content.js";

/** Supply fresh spell entries. The combined catalog adds provenance and shared class lists. */
export function dnd5eSrdSpellEntries(): Array<Omit<GenericFantasyCompendiumEntry, "provenance">> {
  return [
    {
      id: "acid-arrow",
      type: "spell",
      name: "Acid Arrow",
      summary: "Level 2 Wizard evocation spell with initial acid damage and later acid damage.",
      data: { level: 2, school: "evocation", action: "action", range: "90 ft", damageFormula: "4d4", upcastFormula: "1d4", damageType: "acid", secondaryDamageFormula: "2d4", secondaryUpcastFormula: "1d4", secondaryDamageType: "acid", classes: ["wizard"], spellAttack: true, missEffect: "half initial damage only", delayedDamageTrigger: "end of target's next turn on a hit", source: DND_5E_SRD_VERSION }
    },
    {
      id: "acid-splash",
      type: "spell",
      name: "Acid Splash",
      summary: "Sorcerer and Wizard evocation cantrip that bursts acid in a small area.",
      data: { level: 0, school: "evocation", action: "action", range: "60 ft", damageFormula: "1d6", damageType: "acid", classes: ["sorcerer", "wizard"], area: "5-foot-radius sphere", save: { ability: "dexterity" }, cantripScaling: structuredClone(DND_5E_SRD_CANTRIP_D6_SCALING), source: DND_5E_SRD_VERSION }
    },
    {
      id: "alarm",
      type: "spell",
      name: "Alarm",
      summary: "Level 1 abjuration ritual that wards an area and alerts the caster to intrusion.",
      data: { level: 1, school: "abjuration", action: "1 minute or ritual", range: "30 ft", classes: ["ranger", "wizard"], duration: "8 hours", ritual: true, area: "up to 20-foot cube", alarmOptions: ["audible", "mental"], audibleRangeFt: 60, mentalRangeMiles: 1, designatedSafeCreatures: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "aid",
      type: "spell",
      name: "Aid",
      summary: "Level 2 abjuration spell that raises current and maximum hit points for several allies.",
      data: { level: 2, school: "abjuration", action: "action", range: "30 ft", healingFormula: "5", upcastFormula: "5", hitPointMaximumIncreaseFormula: "5", classes: ["bard", "cleric", "druid", "paladin", "ranger"], duration: "8 hours", targetCount: 3, source: DND_5E_SRD_VERSION }
    },
    {
      id: "alter-self",
      type: "spell",
      name: "Alter Self",
      summary: "Level 2 transmutation spell that changes the caster's body for aquatic adaptation, disguise, or natural weapons.",
      data: { level: 2, school: "transmutation", action: "action", range: "self", classes: ["sorcerer", "wizard"], concentration: true, duration: "up to 1 hour", options: ["Aquatic Adaptation", "Change Appearance", "Natural Weapons"], swimSpeedEqualsSpeed: true, breatheUnderwater: true, naturalWeaponDamageFormula: "1d6", naturalWeaponDamageTypes: ["bludgeoning", "piercing", "slashing"], naturalWeaponUsesSpellcastingAbility: true, canChangeOptionAsMagicAction: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "animal-friendship",
      type: "spell",
      name: "Animal Friendship",
      summary: "Level 1 enchantment spell that charms a Beast for a day unless harmed by the caster or allies.",
      data: { level: 1, school: "enchantment", action: "action", range: "30 ft", classes: ["bard", "druid", "ranger"], duration: "24 hours", targetCreatureType: "Beast", save: { ability: "wisdom" }, condition: "Charmed", endsWhenDamagedByCasterOrAllies: true, upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "animal-messenger",
      type: "spell",
      name: "Animal Messenger",
      summary: "Level 2 enchantment ritual that sends a Tiny Beast to deliver a short message.",
      data: { level: 2, school: "enchantment", action: "action or ritual", range: "30 ft", classes: ["bard", "druid", "ranger"], duration: "24 hours", ritual: true, targetCreatureType: "Tiny Beast", targetChallengeRating: 0, save: { ability: "charisma" }, messageWordLimit: 25, travelMilesPerDay: 25, flyingTravelMilesPerDay: 50, upcastDurationHours: 48, source: DND_5E_SRD_VERSION }
    },
    {
      id: "animal-shapes",
      type: "spell",
      name: "Animal Shapes",
      summary: "Level 8 transmutation spell that shape-shifts willing creatures into Large or smaller Beasts.",
      data: { level: 8, school: "transmutation", action: "action", range: "30 ft", classes: ["druid"], duration: "24 hours", targetCount: "any willing creatures in range", beastChallengeRatingMax: 4, beastSizeMax: "Large", replacesStatisticsWithBeast: true, retainsHitPointsAndMentalAbilityScores: true, preventsSpellcasting: true, equipmentMelds: true, temporaryHitPoints: "chosen Beast's Hit Points for first form", canRetransformAsMagicAction: true, targetCanEndAsBonusAction: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "animate-dead",
      type: "spell",
      name: "Animate Dead",
      summary: "Level 3 necromancy spell that animates a Skeleton or Zombie and lets the caster maintain control.",
      data: { level: 3, school: "necromancy", action: "1 minute", range: "10 ft", classes: ["cleric", "wizard"], duration: "instantaneous", targetCreatureType: "Medium or Small Humanoid corpse or bones", creates: ["skeleton", "zombie"], controlDuration: "24 hours", commandAction: "bonus", commandRangeFt: 60, defaultCommand: "Dodge and avoid harm", recastReassertsControl: true, reassertControlCount: 4, upcastCreatedOrControlled: { base: 1, perSlotAbove: 2 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "animate-objects",
      type: "spell",
      name: "Animate Objects",
      summary: "Level 5 transmutation spell that animates unattended objects as allied Constructs.",
      data: { level: 5, school: "transmutation", action: "action", range: "120 ft", classes: ["bard", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", targetObjectRestrictions: ["nonmagical", "unworn", "unfixed", "not Gargantuan"], targetCountFormula: "@spellcasting", largeObjectCost: 2, hugeObjectCost: 3, summon: { statBlock: "Animated Object", size: "Huge or smaller", type: "Construct", armorClass: 15, hitPointsBySize: { mediumOrSmaller: 10, large: 20, huge: 40 }, speed: "30 ft.", blindsightFt: 30, immunities: ["poison", "psychic", "Charmed", "Exhaustion", "Frightened", "Paralyzed", "Poisoned"], slamDamageBySize: { mediumOrSmaller: "1d4+3", large: "1d6+3", huge: "1d12+3" } }, commandAction: "bonus", commandRangeFt: 500, upcastSlamDamage: { mediumOrSmaller: "1d4", large: "1d6", huge: "1d12" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "antilife-shell",
      type: "spell",
      name: "Antilife Shell",
      summary: "Level 5 abjuration spell that keeps most living creatures from passing through a close aura.",
      data: { level: 5, school: "abjuration", action: "action", range: "self", classes: ["druid"], concentration: true, duration: "up to 1 hour", area: "10-foot emanation", blocksCreatureTypesExcept: ["Construct", "Undead"], allowsRangedAndReachThroughBarrier: true, endsIfForcedThroughBarrierByCasterMovement: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "antimagic-field",
      type: "spell",
      name: "Antimagic Field",
      summary: "Level 8 abjuration spell that suppresses spells, magic actions, magic items, teleportation, and planar travel nearby.",
      data: { level: 8, school: "abjuration", action: "action", range: "self", classes: ["cleric", "wizard"], concentration: true, duration: "up to 1 hour", area: "10-foot emanation", suppressesSpells: true, blocksMagicActions: true, suppressesMagicItems: true, blocksTeleportation: true, blocksPlanarTravel: true, closesPortals: true, dispelMagicHasNoEffect: true, excludedSources: ["Artifact", "deity"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "antipathysympathy",
      type: "spell",
      name: "Antipathy/Sympathy",
      summary: "Level 8 enchantment spell that repels or attracts a chosen kind of creature for days.",
      data: { level: 8, school: "enchantment", action: "1 hour", range: "60 ft", classes: ["bard", "druid", "wizard"], duration: "10 days", targetSizeMax: "Huge", targetKindSpecified: true, triggerRangeFt: 120, save: { ability: "wisdom" }, modeOptions: ["Antipathy", "Sympathy"], antipathyCondition: "Frightened", sympathyCondition: "Charmed", forcedMovement: "toward or away from the target by safest route", immunityOnSuccessfulSave: "1 minute", charmCanEndWhenTargetDamagesCreature: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "arcane-eye",
      type: "spell",
      name: "Arcane Eye",
      summary: "Level 4 divination spell that creates an invisible remote sensor the caster can move.",
      data: { level: 4, school: "divination", action: "action", range: "30 ft", classes: ["wizard"], concentration: true, duration: "up to 1 hour", sensor: "Invisible, invulnerable hovering eye", darkvisionFt: 30, seesEveryDirection: true, moveAction: "bonus", moveFt: 30, minimumOpeningDiameterInches: 1, blockedBySolidBarriers: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "arcane-hand",
      type: "spell",
      name: "Arcane Hand",
      summary: "Level 5 evocation spell that creates a large magical hand with attack, push, grapple, and cover options.",
      data: { level: 5, school: "evocation", action: "action", range: "120 ft", damageFormula: "5d8", upcastFormula: "2d8", damageType: "force", classes: ["sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", spellAttack: true, attackRange: "melee", summon: { statBlock: "Arcane Hand", size: "Large", armorClass: 20, hitPointsFormula: "@casterHitPointMaximum", moveFt: 60 }, options: ["Clenched Fist", "Forceful Hand", "Grasping Hand", "Interposing Hand"], pushSave: { ability: "strength" }, pushDistanceFormula: "5 + 5*@spellcasting", grappleSave: { ability: "dexterity" }, grappleCondition: "Grappled", crushDamageFormula: "4d6+@spellcasting", crushUpcastFormula: "2d6", coverGranted: "Half Cover", enemyTerrain: "Difficult Terrain", source: DND_5E_SRD_VERSION }
    },
    {
      id: "arcane-lock",
      type: "spell",
      name: "Arcane Lock",
      summary: "Level 2 abjuration spell that magically locks an object until dispelled.",
      data: { level: 2, school: "abjuration", action: "action", range: "touch", classes: ["wizard"], duration: "until dispelled", consumedMaterialCostGp: 25, targets: ["door", "window", "gate", "container", "hatch"], preventsNonmagicalUnlocking: true, designatedSafeCreatures: true, passwordUnlockDuration: "1 minute", passwordRangeFt: 5, source: DND_5E_SRD_VERSION }
    },
    {
      id: "arcane-sword",
      type: "spell",
      name: "Arcane Sword",
      summary: "Level 7 evocation spell that creates a spectral sword for repeated melee spell attacks.",
      data: { level: 7, school: "evocation", action: "action", range: "90 ft", damageFormula: "4d12+@spellcasting", damageType: "force", classes: ["bard", "wizard"], concentration: true, duration: "up to 1 minute", spellAttack: true, attackRange: "melee", materialCostGp: 250, summon: { statBlock: "Spectral Sword", hover: true, moveFt: 30 }, repeatAttackAction: "bonus", source: DND_5E_SRD_VERSION }
    },
    {
      id: "arcanists-magic-aura",
      type: "spell",
      name: "Arcanist's Magic Aura",
      summary: "Level 2 illusion spell that masks a creature's type or changes an object's apparent magical aura.",
      data: { level: 2, school: "illusion", action: "action", range: "touch", classes: ["wizard"], duration: "24 hours", options: ["Mask", "False Aura"], targetRestrictions: ["willing creature", "unworn unattended object"], maskChangesCreatureTypeForMagic: true, falseAuraOptions: ["nonmagical appears magical", "magic item appears nonmagical", "change apparent magic school"], permanentAfterDailyCasts: 30, source: DND_5E_SRD_VERSION }
    },
    {
      id: "astral-projection",
      type: "spell",
      name: "Astral Projection",
      summary: "Level 9 necromancy spell that sends willing creatures' astral bodies into the Astral Plane.",
      data: { level: 9, school: "necromancy", action: "1 hour", range: "10 ft", classes: ["cleric", "warlock", "wizard"], duration: "until dispelled", consumedMaterialCostGp: 1100, targetCount: 9, targetMustBeWilling: true, destinationPlane: "Astral Plane", bodyCondition: "Unconscious", bodySuspendedAnimation: true, noFoodAirOrAging: true, silverCord: true, cordCutEffect: "body and astral form die", endsAtZeroHitPoints: true, dismissAction: "magic", source: DND_5E_SRD_VERSION }
    },
    {
      id: "augury",
      type: "spell",
      name: "Augury",
      summary: "Level 2 divination ritual that asks for an omen about a planned course of action.",
      data: { level: 2, school: "divination", action: "1 minute or ritual", range: "self", classes: ["cleric", "druid", "wizard"], duration: "instantaneous", ritual: true, materialCostGp: 25, forecastWindowMinutes: 30, omenOptions: ["Weal", "Woe", "Weal and woe", "Indifference"], repeatBeforeLongRestFailureChancePercent: 25, repeatFailureChanceCumulative: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "awaken",
      type: "spell",
      name: "Awaken",
      summary: "Level 5 transmutation spell that grants intelligence, speech, and mobility to a Beast or Plant.",
      data: { level: 5, school: "transmutation", action: "8 hours", range: "touch", classes: ["bard", "druid"], duration: "instantaneous", consumedMaterialCostGp: 1000, validTargets: ["Beast or Plant creature with Intelligence 3 or lower", "natural noncreature plant"], intelligenceSetTo: 10, grantsLanguageKnownByCaster: true, naturalPlantBecomesCreatureType: "Plant", condition: "Charmed", conditionDuration: "30 days", endsWhenDamagedByCasterOrAllies: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "banishment",
      type: "spell",
      name: "Banishment",
      summary: "Level 4 abjuration spell that sends a failed target to a harmless demiplane or home plane.",
      data: { level: 4, school: "abjuration", action: "action", range: "30 ft", classes: ["cleric", "paladin", "sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "charisma" }, condition: "Incapacitated", destination: "harmless demiplane", extraplanarCreatureTypes: ["Aberration", "Celestial", "Elemental", "Fey", "Fiend"], permanentReturnPreventionDuration: "1 minute", upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "barkskin",
      type: "spell",
      name: "Barkskin",
      summary: "Level 2 transmutation spell that gives a willing creature AC 17 if its Armor Class is lower.",
      data: { level: 2, school: "transmutation", action: "bonus", range: "touch", classes: ["druid", "ranger"], duration: "1 hour", baseArmorClass: 17, armorClassFloor: 17, appliesIfLowerArmorClass: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "beacon-of-hope",
      type: "spell",
      name: "Beacon of Hope",
      summary: "Level 3 abjuration spell that improves Wisdom and death saves and maximizes healing received.",
      data: { level: 3, school: "abjuration", action: "action", range: "30 ft", classes: ["cleric"], concentration: true, duration: "up to 1 minute", targetCount: "any creatures in range", savingThrowAdvantage: ["wisdom"], deathSavingThrowAdvantage: true, healingReceivedMaximized: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "befuddlement",
      type: "spell",
      name: "Befuddlement",
      summary: "Level 8 enchantment spell that blasts a creature's mind and can block spellcasting and Magic actions.",
      data: { level: 8, school: "enchantment", action: "action", range: "150 ft", damageFormula: "10d12", damageType: "psychic", classes: ["bard", "druid", "warlock", "wizard"], save: { ability: "intelligence", success: "half" }, preventsSpellcasting: true, blocksMagicActions: true, repeatSaveIntervalDays: 30, endingSpells: ["greater-restoration", "heal", "wish"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "bestow-curse",
      type: "spell",
      name: "Bestow Curse",
      summary: "Level 3 necromancy spell that curses one creature with a chosen penalty or damage rider.",
      data: { level: 3, school: "necromancy", action: "action", range: "touch", classes: ["bard", "cleric", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "wisdom" }, condition: "Cursed", curseOptions: ["ability check and save disadvantage", "attack disadvantage against caster", "Dodge on failed Wisdom save", "extra necrotic damage from caster"], damageFormula: "1d8", damageType: "necrotic", trigger: "when caster damages the cursed target with an attack roll or spell", upcastDuration: { level4: "up to 10 minutes with concentration", level5: "8 hours without concentration", level7: "24 hours without concentration", level9: "until dispelled without concentration" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "black-tentacles",
      type: "spell",
      name: "Black Tentacles",
      summary: "Level 4 conjuration spell that fills an area with restraining tentacles and bludgeoning damage.",
      data: { level: 4, school: "conjuration", action: "action", range: "90 ft", damageFormula: "3d6", damageType: "bludgeoning", classes: ["wizard"], concentration: true, duration: "up to 1 minute", area: "20-foot square", terrain: "Difficult Terrain", save: { ability: "strength" }, condition: "Restrained", oncePerTurnSave: true, trigger: "when cast, when a creature enters the area, or when a creature ends its turn there", escapeCheck: { ability: "strength", skill: "athletics", dc: "spell save DC", action: "action" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "blade-barrier",
      type: "spell",
      name: "Blade Barrier",
      summary: "Level 6 evocation spell that creates a damaging wall or ring of magical blades.",
      data: { level: 6, school: "evocation", action: "action", range: "90 ft", damageFormula: "6d10", damageType: "force", classes: ["cleric"], concentration: true, duration: "up to 10 minutes", areaOptions: ["100-foot-long, 20-foot-high, 5-foot-thick straight wall", "60-foot-diameter, 20-foot-high, 5-foot-thick ringed wall"], cover: "Three-Quarters Cover", terrain: "Difficult Terrain", save: { ability: "dexterity", success: "half" }, oncePerTurnSave: true, trigger: "when a creature is in the wall, enters it, or ends its turn there", source: DND_5E_SRD_VERSION }
    },
    {
      id: "blight",
      type: "spell",
      name: "Blight",
      summary: "Level 4 necromancy spell that withers a creature or nonmagical plant with necrotic damage.",
      data: { level: 4, school: "necromancy", action: "action", range: "30 ft", damageFormula: "8d8", upcastFormula: "1d8", damageType: "necrotic", classes: ["druid", "sorcerer", "warlock", "wizard"], save: { ability: "constitution", success: "half" }, plantCreaturesAutoFail: true, nonmagicalPlantWithers: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "blindnessdeafness",
      type: "spell",
      name: "Blindness/Deafness",
      summary: "Level 2 transmutation spell that blinds or deafens a creature and scales to more targets.",
      data: { level: 2, school: "transmutation", action: "action", range: "120 ft", classes: ["bard", "cleric", "sorcerer", "wizard"], duration: "1 minute", save: { ability: "constitution" }, conditionOptions: ["Blinded", "Deafened"], repeatSave: { timing: "end of each target turn", success: "ends" }, upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "blink",
      type: "spell",
      name: "Blink",
      summary: "Level 3 transmutation spell that can move the caster between the current plane and the Ethereal Plane each turn.",
      data: { level: 3, school: "transmutation", action: "action", range: "self", classes: ["sorcerer", "wizard"], duration: "1 minute", trigger: "roll 1d6 at the end of each of your turns", blinkRoll: { die: "1d6", success: "4-6" }, destinationPlane: "Ethereal Plane", etherealSightFt: 60, returnTiming: "start of your next turn or when the spell ends", returnRangeFt: 10, endsIfAlreadyEthereal: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "blur",
      type: "spell",
      name: "Blur",
      summary: "Level 2 illusion spell that gives attacks against the caster disadvantage unless special senses bypass it.",
      data: { level: 2, school: "illusion", action: "action", range: "self", classes: ["sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", attacksAgainst: "disadvantage", bypassedBySenses: ["Blindsight", "Truesight"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "call-lightning",
      type: "spell",
      name: "Call Lightning",
      summary: "Level 3 conjuration spell that creates or controls a storm cloud for repeat lightning strikes.",
      data: { level: 3, school: "conjuration", action: "action", range: "120 ft", damageFormula: "3d10", upcastFormula: "1d10", damageType: "lightning", classes: ["druid"], concentration: true, duration: "up to 10 minutes", cloudArea: "10-foot-tall, 60-foot-radius cylinder", strikeArea: "5-foot radius", save: { ability: "dexterity", success: "half" }, repeatStrikeAction: "magic", stormBonusFormula: "1d10", controlsExistingStormOutdoors: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "calm-emotions",
      type: "spell",
      name: "Calm Emotions",
      summary: "Level 2 enchantment spell that suppresses strong emotions in Humanoids.",
      data: { level: 2, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "cleric"], concentration: true, duration: "up to 1 minute", area: "20-foot-radius sphere", targetCreatureType: "Humanoid", save: { ability: "charisma" }, effectOptions: ["immunity to Charmed and Frightened", "suppress Charmed or Frightened", "make Hostile target Indifferent"], immunity: ["Charmed", "Frightened"], suppressedConditions: ["Charmed", "Frightened"], attitudeChange: "Indifferent", attitudeEndsWhen: ["target takes damage", "target witnesses allies taking damage"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "chain-lightning",
      type: "spell",
      name: "Chain Lightning",
      summary: "Level 6 evocation spell that arcs lightning from one target to several secondary targets.",
      data: { level: 6, school: "evocation", action: "action", range: "150 ft", damageFormula: "10d8", damageType: "lightning", classes: ["sorcerer", "wizard"], save: { ability: "dexterity", success: "half" }, primaryTargetCount: 1, secondaryTargetCount: 3, secondaryTargetRangeFromPrimaryFt: 30, upcastSecondaryTargets: { base: 3, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "charm-person",
      type: "spell",
      name: "Charm Person",
      summary: "Level 1 enchantment spell that charms a Humanoid and scales to more targets.",
      data: { level: 1, school: "enchantment", action: "action", range: "30 ft", classes: ["bard", "druid", "sorcerer", "warlock", "wizard"], duration: "1 hour", targetCreatureType: "Humanoid", save: { ability: "wisdom" }, hostileTargetSaveAdvantage: true, condition: "Charmed", targetAttitude: "Friendly to caster", targetKnowsAfterSpellEnds: true, endsWhenDamagedByCasterOrAllies: true, upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "circle-of-death",
      type: "spell",
      name: "Circle of Death",
      summary: "Level 6 necromancy spell that ripples necrotic energy through a large sphere.",
      data: { level: 6, school: "necromancy", action: "action", range: "150 ft", damageFormula: "8d8", upcastFormula: "2d8", damageType: "necrotic", classes: ["sorcerer", "warlock", "wizard"], area: "60-foot-radius sphere", save: { ability: "constitution", success: "half" }, materialCostGp: 500, source: DND_5E_SRD_VERSION }
    },
    {
      id: "clone",
      type: "spell",
      name: "Clone",
      summary: "Level 8 necromancy spell that grows an inert duplicate that can receive the original creature's soul.",
      data: { level: 8, school: "necromancy", action: "1 hour", range: "touch", classes: ["wizard"], materialCostGp: 3000, consumedMaterialCostGp: 1000, vesselCostGp: 2000, duration: "instantaneous", growthDays: 120, cloneState: "inert", soulTransferOnDeath: true, requiresSoulFreeAndWilling: true, copiesPersonalityMemoriesAbilities: true, excludesEquipment: true, originalRemainsCannotBeRevived: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "cloudkill",
      type: "spell",
      name: "Cloudkill",
      summary: "Level 5 conjuration spell that creates a drifting poisonous fog sphere.",
      data: { level: 5, school: "conjuration", action: "action", range: "120 ft", damageFormula: "5d8", upcastFormula: "1d8", damageType: "poison", classes: ["sorcerer", "wizard"], concentration: true, duration: "up to 10 minutes", area: "20-foot-radius sphere", heavilyObscured: true, save: { ability: "constitution", success: "half" }, trigger: "when cast, when the sphere moves into a creature's space, or when a creature enters or ends its turn there", oncePerTurnSave: true, movesAtStartOfCasterTurn: { distanceFt: 10, direction: "away from caster" }, dispersedByStrongWind: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "commune",
      type: "spell",
      name: "Commune",
      summary: "Level 5 divination ritual that asks a deity or divine proxy up to three yes-or-no questions.",
      data: { level: 5, school: "divination", action: "1 minute", range: "self", classes: ["cleric"], ritual: true, duration: "1 minute", questionCount: 3, answerTypes: ["yes", "no", "unclear", "short phrase"], repeatBeforeLongRestFailureChancePercent: 25, cumulativeRepeatFailureChance: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "commune-with-nature",
      type: "spell",
      name: "Commune with Nature",
      summary: "Level 5 divination ritual that reveals three facts about nearby natural terrain.",
      data: { level: 5, school: "divination", action: "1 minute", range: "self", classes: ["druid", "ranger"], ritual: true, duration: "instantaneous", outdoorRadiusMiles: 3, undergroundRadiusFt: 300, failsInConstructedPlaces: true, factCount: 3, factOptions: ["settlements", "portals to other planes", "one CR 10+ Celestial/Elemental/Fey/Fiend/Undead", "prevalent plant/mineral/Beast", "bodies of water"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "comprehend-languages",
      type: "spell",
      name: "Comprehend Languages",
      summary: "Level 1 divination ritual that lets the caster understand literal spoken, signed, and written language.",
      data: { level: 1, school: "divination", action: "action", range: "self", classes: ["bard", "sorcerer", "warlock", "wizard"], ritual: true, duration: "1 hour", understandsSpokenLanguages: true, understandsSignedLanguages: true, understandsWrittenLanguages: true, requiresTouchForWriting: true, readingPace: "about 1 minute per page", doesNotDecode: ["symbols", "secret messages"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "compulsion",
      type: "spell",
      name: "Compulsion",
      summary: "Level 4 enchantment spell that charms visible creatures and forces movement with a bonus action.",
      data: { level: 4, school: "enchantment", action: "action", range: "30 ft", classes: ["bard"], concentration: true, duration: "up to 1 minute", targetSelection: "creatures of your choice you can see within range", save: { ability: "wisdom" }, condition: "Charmed", forcedMovementAction: "bonus", forcedMovementDirection: "horizontal direction designated by caster", movementRequirement: "use as much movement as possible by safest route", repeatSave: { timing: "after forced movement", success: "ends" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "cone-of-cold",
      type: "spell",
      name: "Cone of Cold",
      summary: "Level 5 evocation spell that blasts creatures in a cone with cold damage.",
      data: { level: 5, school: "evocation", action: "action", range: "self", damageFormula: "8d8", upcastFormula: "1d8", damageType: "cold", classes: ["druid", "sorcerer", "wizard"], area: "60-foot cone", save: { ability: "constitution", success: "half" }, killedCreatureBecomesFrozenStatue: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "confusion",
      type: "spell",
      name: "Confusion",
      summary: "Level 4 enchantment spell that scrambles actions and movement in an area.",
      data: { level: 4, school: "enchantment", action: "action", range: "90 ft", classes: ["bard", "druid", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: "10-foot-radius sphere", save: { ability: "wisdom" }, preventsBonusActions: true, preventsReactions: true, behaviorRoll: "1d10", behaviorTable: { "1": "no action and random movement", "2-6": "no movement or actions", "7-8": "melee attack random creature within reach", "9-10": "target chooses behavior" }, repeatSave: { timing: "end of each target turn", success: "ends" }, upcastArea: { baseRadiusFt: 10, radiusIncreaseFt: 5, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "conjure-animals",
      type: "spell",
      name: "Conjure Animals",
      summary: "Level 3 conjuration spell that creates a spectral animal pack that can move and slash nearby creatures.",
      data: { level: 3, school: "conjuration", action: "action", range: "60 ft", damageFormula: "3d10", upcastFormula: "1d10", damageType: "slashing", classes: ["druid", "ranger"], concentration: true, duration: "up to 10 minutes", summon: { form: "Large spectral intangible animal pack", creatureType: "nature spirits", chosenAnimalForms: true }, packMoveFt: 30, packMoveTiming: "when you move on your turn", strengthSaveAdvantageWithinFt: 5, damageAuraFt: 10, save: { ability: "dexterity" }, trigger: "when the pack moves within 10 feet of a creature you can see or when a creature enters or ends its turn within 10 feet of the pack", oncePerTurnSave: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "conjure-celestial",
      type: "spell",
      name: "Conjure Celestial",
      summary: "Level 7 conjuration spell that manifests an Upper Planes spirit as a movable healing or searing light.",
      data: { level: 7, school: "conjuration", action: "action", range: "90 ft", healingFormula: "4d12+@spellcasting", damageFormula: "6d12", upcastFormula: "1d12", damageType: "radiant", classes: ["cleric"], concentration: true, duration: "up to 10 minutes", area: "10-foot-radius, 40-foot-high cylinder", light: "Bright Light", effectOptions: ["Healing Light", "Searing Light"], save: { ability: "dexterity", success: "half" }, cylinderMoveFt: 30, cylinderMoveTiming: "when you move on your turn", trigger: "when cast, when the cylinder moves into a creature's space, or when a creature enters or ends its turn in the cylinder", oncePerTurnEffect: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "conjure-elemental",
      type: "spell",
      name: "Conjure Elemental",
      summary: "Level 5 conjuration spell that manifests an Elemental Planes spirit that restrains and damages nearby creatures.",
      data: { level: 5, school: "conjuration", action: "action", range: "60 ft", damageFormula: "8d8", ongoingDamageFormula: "4d8", upcastFormula: "1d8", damageTypeOptions: ["lightning", "thunder", "fire", "cold"], elementDamageTypes: { air: "lightning", earth: "thunder", fire: "fire", water: "cold" }, classes: ["druid", "wizard"], concentration: true, duration: "up to 10 minutes", summon: { form: "Large intangible Elemental Planes spirit" }, save: { ability: "dexterity" }, condition: "Restrained", trigger: "when a creature enters the spirit's space or starts its turn within 5 feet if the spirit has no creature Restrained", repeatSave: { timing: "start of each restrained target turn", failureDamageFormula: "4d8", success: "not restrained by the spirit" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "conjure-fey",
      type: "spell",
      name: "Conjure Fey",
      summary: "Level 6 conjuration spell that creates a teleporting Feywild spirit for melee spell attacks and fear.",
      data: { level: 6, school: "conjuration", action: "action", range: "60 ft", damageFormula: "3d12+@spellcasting", upcastFormula: "1d12", damageType: "psychic", classes: ["druid"], concentration: true, duration: "up to 10 minutes", summon: { form: "Medium Feywild spirit", appearance: "Fey creature of your choice" }, spellAttack: true, attackRangeFt: 5, condition: "Frightened", conditionDuration: "until the start of your next turn", fearSources: ["caster", "spirit"], repeatAttackAction: "bonus", spiritTeleportFt: 30, source: DND_5E_SRD_VERSION }
    },
    {
      id: "conjure-minor-elementals",
      type: "spell",
      name: "Conjure Minor Elementals",
      summary: "Level 4 conjuration spell that surrounds the caster with damaging elemental spirits and difficult terrain.",
      data: { level: 4, school: "conjuration", action: "action", range: "self", damageFormula: "2d8", upcastFormula: "1d8", damageTypeOptions: ["acid", "cold", "fire", "lightning"], classes: ["druid", "wizard"], concentration: true, duration: "up to 10 minutes", area: "15-foot emanation", trigger: "any attack you make hits a creature in the emanation", enemyTerrain: "Difficult Terrain", source: DND_5E_SRD_VERSION }
    },
    {
      id: "conjure-woodland-beings",
      type: "spell",
      name: "Conjure Woodland Beings",
      summary: "Level 4 conjuration spell that surrounds the caster with nature spirits for force damage and bonus Disengage.",
      data: { level: 4, school: "conjuration", action: "action", range: "self", damageFormula: "5d8", upcastFormula: "1d8", damageType: "force", classes: ["druid", "ranger"], concentration: true, duration: "up to 10 minutes", area: "10-foot emanation", save: { ability: "wisdom", success: "half" }, trigger: "when the emanation enters a creature's space or when a creature enters or ends its turn there", oncePerTurnSave: true, bonusAction: "Disengage", source: DND_5E_SRD_VERSION }
    },
    {
      id: "contact-other-plane",
      type: "spell",
      name: "Contact Other Plane",
      summary: "Level 5 divination ritual that contacts an extraplanar intelligence at personal mental risk.",
      data: { level: 5, school: "divination", action: "1 minute", range: "self", damageFormula: "6d6", damageType: "psychic", classes: ["warlock", "wizard"], ritual: true, duration: "1 minute", selfSave: { ability: "intelligence", dc: 15 }, questionCount: 5, answerTypes: ["yes", "no", "maybe", "never", "irrelevant", "unclear", "short phrase"], failedSaveCondition: "Incapacitated", failedSaveDuration: "until Long Rest", endsFailedSaveEffectWith: "Greater Restoration", source: DND_5E_SRD_VERSION }
    },
    {
      id: "contagion",
      type: "spell",
      name: "Contagion",
      summary: "Level 5 necromancy spell that inflicts necrotic damage and a persistent magical disease.",
      data: { level: 5, school: "necromancy", action: "action", range: "touch", damageFormula: "11d8", damageType: "necrotic", classes: ["cleric", "druid"], duration: "7 days", save: { ability: "constitution" }, condition: "Poisoned", chosenAbilitySaveDisadvantage: true, repeatedSave: { timing: "end of each target turn", successesToEnd: 3, failuresToLastFullDuration: 3 }, poisonRemovalRequiresConstitutionSave: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "contingency",
      type: "spell",
      name: "Contingency",
      summary: "Level 6 abjuration spell that stores a lower-level self-targeting spell until a trigger occurs.",
      data: { level: 6, school: "abjuration", action: "10 minutes", range: "self", classes: ["wizard"], duration: "10 days", materialCostGp: 1500, contingentSpellMaxLevel: 5, contingentSpellCastingTime: "action", contingentSpellTarget: "self", expendsBothSpellSlots: true, triggerDefinedOnCast: true, triggerTiming: "immediately after first trigger occurs", oneContingencyAtATime: true, endsIfMaterialNotOnPerson: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "continual-flame",
      type: "spell",
      name: "Continual Flame",
      summary: "Level 2 evocation spell that creates a permanent heatless flame on an object.",
      data: { level: 2, school: "evocation", action: "action", range: "touch", classes: ["cleric", "druid", "wizard"], duration: "until dispelled", consumedMaterialCostGp: 50, brightLightFt: 20, dimLightFt: 20, createsNoHeat: true, consumesNoFuel: true, canBeCoveredOrHidden: true, cannotBeSmotheredOrQuenched: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "control-water",
      type: "spell",
      name: "Control Water",
      summary: "Level 4 transmutation spell that controls a large cube of water with repeatable flood, part, redirect, or whirlpool effects.",
      data: { level: 4, school: "transmutation", action: "action", range: "300 ft", damageFormula: "2d8", damageType: "bludgeoning", classes: ["cleric", "druid", "wizard"], concentration: true, duration: "up to 10 minutes", area: "100-foot cube", repeatEffectAction: "magic", effectOptions: ["Flood", "Part Water", "Redirect Flow", "Whirlpool"], flood: { waterRiseFt: 20, waveHeightFt: 20, capsizingChancePercent: 25, affectedVehicleSizeMax: "Huge" }, partWater: { createsTrench: true, waterWalls: true, refillDuration: "next round" }, redirectFlow: { chosenDirection: true, canFlowOverObstacles: true }, whirlpool: { minimumArea: "50-foot square and 25 feet deep", pullFt: 10, pullRangeFt: 25, save: { ability: "strength", success: "half" }, escapeCheck: { ability: "strength", skill: "athletics", dc: "spell save DC", action: "action" } }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "control-weather",
      type: "spell",
      name: "Control Weather",
      summary: "Level 8 transmutation spell that gradually changes weather within miles of the caster.",
      data: { level: 8, school: "transmutation", action: "10 minutes", range: "self", classes: ["cleric", "druid", "wizard"], concentration: true, duration: "up to 8 hours", area: "5-mile radius", requiresOutdoors: true, endsIfCasterGoesIndoors: true, changeDelay: "1d4 x 10 minutes", weatherCategories: ["precipitation", "temperature", "wind"], stageChangePerAdjustment: 1, canChangeWindDirection: true, precipitationStages: ["Clear", "Light clouds", "Overcast or ground fog", "Rain, hail, or snow", "Torrential rain, driving hail, or blizzard"], temperatureStages: ["Heat wave", "Hot", "Warm", "Cool", "Cold", "Freezing"], windStages: ["Calm", "Moderate wind", "Strong wind", "Gale", "Storm"], endsWithGradualReturnToNormal: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "create-food-and-water",
      type: "spell",
      name: "Create Food and Water",
      summary: "Level 3 conjuration spell that creates nourishing food and clean water.",
      data: { level: 3, school: "conjuration", action: "action", range: "30 ft", classes: ["cleric", "paladin"], duration: "instantaneous", foodPounds: 45, waterGallons: 30, foodSpoilsAfterHours: 24, cleanWater: true, countersHazards: ["malnutrition", "dehydration"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "create-or-destroy-water",
      type: "spell",
      name: "Create or Destroy Water",
      summary: "Level 1 transmutation spell that creates or destroys water or rain/fog in an area.",
      data: { level: 1, school: "transmutation", action: "action", range: "30 ft", classes: ["cleric", "druid"], duration: "instantaneous", effectOptions: ["Create Water", "Destroy Water"], waterGallons: 10, area: "30-foot cube", extinguishesExposedFlames: true, destroysFog: true, upcastWaterGallons: 10, upcastCubeIncreaseFt: 5, source: DND_5E_SRD_VERSION }
    },
    {
      id: "create-undead",
      type: "spell",
      name: "Create Undead",
      summary: "Level 6 necromancy spell that animates or reasserts control over undead servants.",
      data: { level: 6, school: "necromancy", action: "1 minute", range: "10 ft", classes: ["cleric", "warlock", "wizard"], duration: "instantaneous", castRestriction: "night only", targetCorpses: { count: 3, size: ["Medium", "Small"], creatureType: "Humanoid" }, consumedMaterialCostGpEach: 150, creates: ["ghoul"], commandAction: "bonus", commandRangeFt: 120, controlDurationHours: 24, defaultNoCommandBehavior: "Dodge and move only to avoid harm", reassertsControl: true, upcastCreatedOrControlled: { level7: { ghoul: 4 }, level8: { ghoul: 5, ghastOrWight: 2 }, level9: { ghoul: 6, ghastOrWight: 3, mummy: 2 } }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "creation",
      type: "spell",
      name: "Creation",
      summary: "Level 5 illusion spell that shapes temporary Shadowfell material into an object.",
      data: { level: 5, school: "illusion", action: "1 minute", range: "30 ft", classes: ["sorcerer", "wizard"], duration: "special", objectSize: "5-foot cube", materialSource: "Shadowfell", materialCategories: ["vegetable matter", "mineral matter"], requiresSeenFormAndMaterial: true, materialDurations: { vegetableMatter: "24 hours", stoneOrCrystal: "12 hours", preciousMetals: "1 hour", gems: "10 minutes", adamantineOrMithral: "1 minute" }, shortestDurationForMixedMaterials: true, failsAsMaterialComponent: true, upcastCubeIncreaseFt: 5, source: DND_5E_SRD_VERSION }
    },
    {
      id: "darkvision",
      type: "spell",
      name: "Darkvision",
      summary: "Level 2 transmutation spell that grants long-range Darkvision to a willing creature.",
      data: { level: 2, school: "transmutation", action: "action", range: "touch", classes: ["druid", "ranger", "sorcerer", "wizard"], duration: "8 hours", grantsSense: "Darkvision", darkvisionFt: 150, target: "willing creature", source: DND_5E_SRD_VERSION }
    },
    {
      id: "daylight",
      type: "spell",
      name: "Daylight",
      summary: "Level 3 evocation spell that fills a sphere or object emanation with sunlight and dispels weaker magical darkness.",
      data: { level: 3, school: "evocation", action: "action", range: "60 ft", classes: ["cleric", "druid", "paladin", "ranger", "sorcerer"], duration: "1 hour", area: "60-foot-radius sphere", brightLightFt: 60, dimLightFt: 60, lightType: "sunlight", objectEmanationFt: 60, opaqueCoverBlocksObjectLight: true, dispelsDarknessSpellLevel: 3, source: DND_5E_SRD_VERSION }
    },
    {
      id: "death-ward",
      type: "spell",
      name: "Death Ward",
      summary: "Level 4 abjuration spell that prevents the first drop to 0 HP or instant death effect.",
      data: { level: 4, school: "abjuration", action: "action", range: "touch", classes: ["cleric", "paladin"], duration: "8 hours", preventsFirstDropToZero: true, dropToHpInstead: 1, negatesInstantDeathEffect: true, endsAfterTriggered: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "delayed-blast-fireball",
      type: "spell",
      name: "Delayed Blast Fireball",
      summary: "Level 7 evocation spell that stores and grows fire damage before exploding.",
      data: { level: 7, school: "evocation", action: "action", range: "150 ft", damageFormula: "12d6", upcastFormula: "1d6", damageType: "fire", classes: ["sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: "20-foot-radius sphere", save: { ability: "dexterity", success: "half" }, accumulatedDamageIncrease: { timing: "end of each caster turn while spell has not ended", formula: "1d6" }, beadCanBeThrownFt: 40, beadTouchSave: { ability: "dexterity" }, ignitesUnattendedObjects: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "demiplane",
      type: "spell",
      name: "Demiplane",
      summary: "Level 8 conjuration spell that creates or connects to a persistent extradimensional room.",
      data: { level: 8, school: "conjuration", action: "action", range: "60 ft", classes: ["sorcerer", "warlock", "wizard"], duration: "1 hour", createsDoor: "shadowy Medium door", doorSurfaceRequirement: "flat solid surface you can see", roomDimensionsFt: { width: 30, length: 30, height: 30 }, roomMaterialOptions: ["wood", "stone"], contentsPersistAfterDoorVanishes: true, canCreateNewDemiplane: true, canReconnectOwnDemiplane: true, canConnectKnownDemiplane: true, creaturesCanBeShuntedProneOnEnd: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "detect-evil-and-good",
      type: "spell",
      name: "Detect Evil and Good",
      summary: "Level 1 divination spell that senses certain creature types and Hallow within 30 feet.",
      data: { level: 1, school: "divination", action: "action", range: "self", classes: ["cleric", "paladin"], concentration: true, duration: "up to 10 minutes", senseRangeFt: 30, detectsCreatureTypes: ["Aberration", "Celestial", "Elemental", "Fey", "Fiend", "Undead"], detectsSpell: "Hallow", blockedBy: ["1 foot of stone, dirt, or wood", "1 inch of metal", "thin sheet of lead"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "detect-poison-and-disease",
      type: "spell",
      name: "Detect Poison and Disease",
      summary: "Level 1 divination ritual that senses poisons, poisonous creatures, and magical contagions nearby.",
      data: { level: 1, school: "divination", action: "action", range: "self", classes: ["cleric", "druid", "paladin", "ranger"], ritual: true, concentration: true, duration: "up to 10 minutes", senseRangeFt: 30, detects: ["poisons", "poisonous creatures", "venomous creatures", "magical contagions"], learnsKind: true, blockedBy: ["1 foot of stone, dirt, or wood", "1 inch of metal", "thin sheet of lead"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "dimension-door",
      type: "spell",
      name: "Dimension Door",
      summary: "Level 4 conjuration spell that teleports the caster and an optional nearby willing creature.",
      data: { level: 4, school: "conjuration", action: "action", range: "500 ft", damageFormula: "4d6", damageType: "force", classes: ["bard", "sorcerer", "warlock", "wizard"], duration: "instantaneous", teleportFt: 500, destinationDescriptionOptions: ["visible", "visualized", "distance and direction"], canBringWillingCreature: true, companionMustBeWithinFt: 5, companionArrivesWithinFt: 5, occupiedDestinationFailure: true, failureDamageFormula: "4d6", source: DND_5E_SRD_VERSION }
    },
    {
      id: "disguise-self",
      type: "spell",
      name: "Disguise Self",
      summary: "Level 1 illusion spell that changes the caster's apparent appearance and gear.",
      data: { level: 1, school: "illusion", action: "action", range: "self", classes: ["bard", "sorcerer", "wizard"], duration: "1 hour", affectsAppearance: ["self", "clothing", "armor", "weapons", "belongings on person"], heightChangeFt: 1, canAppearHeavierOrLighter: true, requiresSameBasicLimbArrangement: true, failsPhysicalInspection: true, discernAction: "Study", discernCheck: { ability: "intelligence", skill: "investigation", dc: "spell save DC" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "disintegrate",
      type: "spell",
      name: "Disintegrate",
      summary: "Level 6 transmutation spell that deals heavy force damage and can reduce targets to dust.",
      data: { level: 6, school: "transmutation", action: "action", range: "60 ft", damageFormula: "10d6+40", upcastFormula: "3d6", damageType: "force", classes: ["sorcerer", "wizard"], duration: "instantaneous", save: { ability: "dexterity" }, targetTypes: ["creature", "nonmagical object", "creation of magical force"], disintegratesAtZeroHp: true, disintegratesNonmagicalEquipment: true, revivalRequires: ["True Resurrection", "Wish"], automaticallyDisintegratesObjectSizeMax: "Large", hugeObjectPortion: "10-foot cube", source: DND_5E_SRD_VERSION }
    },
    {
      id: "dispel-evil-and-good",
      type: "spell",
      name: "Dispel Evil and Good",
      summary: "Level 5 abjuration spell that wards against certain extraplanar creatures and can break enchantments or dismiss them.",
      data: { level: 5, school: "abjuration", action: "action", range: "self", classes: ["cleric", "paladin"], concentration: true, duration: "up to 1 minute", affectedCreatureTypes: ["Celestial", "Elemental", "Fey", "Fiend", "Undead"], attacksAgainstCaster: "disadvantage", specialFunctionsEndSpell: true, breakEnchantment: { action: "magic", range: "touch", ends: ["possession", "Charmed", "Frightened"], sourceCreatureTypes: ["Celestial", "Elemental", "Fey", "Fiend", "Undead"] }, dismissal: { action: "magic", rangeFt: 5, save: { ability: "charisma" }, sendsToHomePlane: true, undeadDestination: "Shadowfell", feyDestination: "Feywild" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "divination",
      type: "spell",
      name: "Divination",
      summary: "Level 4 divination ritual that asks a divine source about a specific matter within seven days.",
      data: { level: 4, school: "divination", action: "action", range: "self", classes: ["cleric", "druid", "wizard"], ritual: true, duration: "instantaneous", consumedMaterialCostGp: 25, questionCount: 1, forecastWindowDays: 7, answerTypes: ["truthful reply", "short phrase", "cryptic rhyme"], ignoresChangedCircumstances: true, repeatBeforeLongRestFailureChancePercent: 25, cumulativeRepeatFailureChance: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "divine-favor",
      type: "spell",
      name: "Divine Favor",
      summary: "Level 1 transmutation spell that adds radiant damage to weapon attacks.",
      data: { level: 1, school: "transmutation", action: "bonus", range: "self", damageFormula: "1d4", damageType: "radiant", classes: ["paladin"], duration: "1 minute", trigger: "hit with a weapon attack", source: DND_5E_SRD_VERSION }
    },
    {
      id: "divine-word",
      type: "spell",
      name: "Divine Word",
      summary: "Level 7 evocation spell that imposes effects by current Hit Points and banishes certain extraplanar targets.",
      data: { level: 7, school: "evocation", action: "bonus", range: "30 ft", classes: ["cleric"], duration: "instantaneous", save: { ability: "charisma" }, thresholdEffects: [{ hpMax: 20, effect: "dies" }, { hpMin: 21, hpMax: 30, conditions: ["Blinded", "Deafened", "Stunned"], duration: "1 hour" }, { hpMin: 31, hpMax: 40, conditions: ["Blinded", "Deafened"], duration: "10 minutes" }, { hpMin: 41, hpMax: 50, conditions: ["Deafened"], duration: "1 minute" }], banishedCreatureTypes: ["Celestial", "Elemental", "Fey", "Fiend"], banishmentDurationHours: 24, returnBlockedExceptBySpell: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "dominate-beast",
      type: "spell",
      name: "Dominate Beast",
      summary: "Level 4 enchantment spell that charms a Beast and lets the caster command it telepathically.",
      data: { level: 4, school: "enchantment", action: "action", range: "60 ft", classes: ["druid", "ranger", "sorcerer"], concentration: true, duration: "up to 1 minute", targetCreatureType: "Beast", save: { ability: "wisdom" }, condition: "Charmed", saveAdvantageIfFightingCasterOrAllies: true, repeatSave: { timing: "whenever target takes damage", success: "ends" }, telepathicLink: true, telepathicLinkRequirement: "same plane of existence", commandAction: "none", reactionCommandRequiresCasterReaction: true, upcastDuration: { level5: "up to 10 minutes", level6: "up to 1 hour", level7: "up to 8 hours" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "dominate-monster",
      type: "spell",
      name: "Dominate Monster",
      summary: "Level 8 enchantment spell that charms a creature and lets the caster command it telepathically.",
      data: { level: 8, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 hour", targetCreatureType: "creature", save: { ability: "wisdom" }, condition: "Charmed", saveAdvantageIfFightingCasterOrAllies: true, repeatSave: { timing: "whenever target takes damage", success: "ends" }, telepathicLink: true, telepathicLinkRequirement: "same plane of existence", commandAction: "none", reactionCommandRequiresCasterReaction: true, upcastDuration: { level9: "up to 8 hours" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "dominate-person",
      type: "spell",
      name: "Dominate Person",
      summary: "Level 5 enchantment spell that charms a Humanoid and lets the caster command it telepathically.",
      data: { level: 5, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", targetCreatureType: "Humanoid", save: { ability: "wisdom" }, condition: "Charmed", saveAdvantageIfFightingCasterOrAllies: true, repeatSave: { timing: "whenever target takes damage", success: "ends" }, telepathicLink: true, telepathicLinkRequirement: "same plane of existence", commandAction: "none", reactionCommandRequiresCasterReaction: true, upcastDuration: { level6: "up to 10 minutes", level7: "up to 1 hour", level8: "up to 8 hours" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "dream",
      type: "spell",
      name: "Dream",
      summary: "Level 5 illusion spell that sends a dream messenger to a known creature on the same plane.",
      data: { level: 5, school: "illusion", action: "1 minute", range: "special", classes: ["bard", "warlock", "wizard"], duration: "8 hours", targetRequirement: "creature you know on the same plane of existence", messengerState: { condition: "Incapacitated", speed: 0 }, dreamConversation: true, canShapeDreamEnvironment: true, targetRecallsDream: true, terrifyingMessenger: { maxMessageWords: 10, save: { ability: "wisdom" }, damageFormula: "3d6", damageType: "psychic", failedRestBenefit: true }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "earthquake",
      type: "spell",
      name: "Earthquake",
      summary: "Level 8 transmutation spell that creates a destructive tremor, fissures, and structure collapse risk.",
      data: { level: 8, school: "transmutation", action: "action", range: "500 ft", classes: ["cleric", "druid", "sorcerer"], concentration: true, duration: "up to 1 minute", area: "100-foot-radius circle", terrain: "Difficult Terrain", save: { ability: "dexterity" }, failedSaveCondition: "Prone", breaksConcentrationOnFailedSave: true, fissures: { countFormula: "1d6", depthFormula: "1d10 x 10 ft", widthFt: 10 }, structureDamage: 50, collapseDamageFormula: "12d6", collapseDamageType: "bludgeoning", escapeDc: 20, source: DND_5E_SRD_VERSION }
    },
    {
      id: "entangle",
      type: "spell",
      name: "Entangle",
      summary: "Level 1 conjuration spell that creates grasping plants that restrain creatures and make difficult terrain.",
      data: { level: 1, school: "conjuration", action: "action", range: "90 ft", classes: ["druid", "ranger"], concentration: true, duration: "up to 1 minute", area: "20-foot square", terrain: "Difficult Terrain", save: { ability: "strength" }, condition: "Restrained", escapeAction: "action", escapeCheck: { ability: "strength", skill: "athletics", dc: "spell save DC" }, excludesCaster: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "enthrall",
      type: "spell",
      name: "Enthrall",
      summary: "Level 2 enchantment spell that distracts chosen creatures and penalizes Perception.",
      data: { level: 2, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "warlock"], concentration: true, duration: "up to 1 minute", save: { ability: "wisdom" }, automaticSuccessIfFightingCasterOrCompanions: true, penalty: -10, affectedChecks: ["Wisdom (Perception)", "Passive Perception"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "etherealness",
      type: "spell",
      name: "Etherealness",
      summary: "Level 7 conjuration spell that moves the caster into the Border Ethereal.",
      data: { level: 7, school: "conjuration", action: "action", range: "self", classes: ["bard", "cleric", "sorcerer", "warlock", "wizard"], duration: "up to 8 hours", destinationPlane: "Border Ethereal", perceptionRangeFt: 60, verticalMovementCostsDouble: true, onlyAffectsEtherealPlane: true, shuntedIfReturnSpaceOccupied: true, shuntDamageFormula: "2 force per foot moved", failsOnNonBorderingPlanes: true, upcastTargets: { base: 1, perSlotAbove: 3, willingCreaturesWithinFt: 10 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "expeditious-retreat",
      type: "spell",
      name: "Expeditious Retreat",
      summary: "Level 1 transmutation spell that lets the caster Dash immediately and as a Bonus Action.",
      data: { level: 1, school: "transmutation", action: "bonus", range: "self", classes: ["sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 10 minutes", immediateAction: "Dash", bonusActionGranted: "Dash", source: DND_5E_SRD_VERSION }
    },
    {
      id: "eyebite",
      type: "spell",
      name: "Eyebite",
      summary: "Level 6 necromancy spell that lets the caster repeatedly impose sleep, panic, or sickness.",
      data: { level: 6, school: "necromancy", action: "action", range: "self", classes: ["bard", "sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 minute", targetRangeFt: 60, repeatAction: "magic", save: { ability: "wisdom" }, cannotRetargetAfterSuccessfulSave: true, effectOptions: [{ name: "Asleep", condition: "Unconscious", endsOnDamageOrShakeAwake: true }, { name: "Panicked", condition: "Frightened", forcedAction: "Dash away by safest shortest route", endsIfAwayAndCannotSeeCasterFt: 60 }, { name: "Sickened", condition: "Poisoned" }], source: DND_5E_SRD_VERSION }
    },
    {
      id: "fabricate",
      type: "spell",
      name: "Fabricate",
      summary: "Level 4 transmutation spell that converts raw materials into products of the same material.",
      data: { level: 4, school: "transmutation", action: "10 minutes", range: "120 ft", classes: ["wizard"], duration: "instantaneous", objectSize: "Large or smaller", cubeCapacity: "10-foot cube or eight connected 5-foot cubes", mineralObjectSize: "Medium or smaller", mineralCubeCapacity: "5-foot cube", requiresSufficientRawMaterials: true, cannotCreate: ["creatures", "magic items"], toolProficiencyRequiredForSkilledItems: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "faithful-hound",
      type: "spell",
      name: "Faithful Hound",
      summary: "Level 4 conjuration spell that creates an invisible phantom watchdog that barks and bites enemies.",
      data: { level: 4, school: "conjuration", action: "action", range: "30 ft", classes: ["wizard"], duration: "8 hours", summon: "phantom watchdog", breakDistanceFt: 300, invisibleToOthers: true, intangible: true, invulnerable: true, alarmRangeFt: 30, passwordBypass: true, truesightFt: 30, repeatAttackTiming: "start of each caster turn", attackRangeFt: 5, save: { ability: "dexterity" }, damageFormula: "4d8", damageType: "force", moveAction: "magic", moveFt: 30, source: DND_5E_SRD_VERSION }
    },
    {
      id: "feather-fall",
      type: "spell",
      name: "Feather Fall",
      summary: "Level 1 transmutation reaction that slows falling creatures and prevents fall damage on landing.",
      data: { level: 1, school: "transmutation", action: "reaction", range: "60 ft", classes: ["bard", "sorcerer", "wizard"], duration: "1 minute", reactionTrigger: "you or a creature you can see within 60 feet falls", targetCount: 5, descentRateFtPerRound: 60, preventsFallDamage: true, endsForCreatureOnLanding: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "find-familiar",
      type: "spell",
      name: "Find Familiar",
      summary: "Level 1 conjuration ritual that summons a spirit familiar in a chosen animal form.",
      data: { level: 1, school: "conjuration", action: "1 hour", range: "10 ft", classes: ["wizard"], ritual: true, duration: "instantaneous", consumedMaterialCostGp: 10, familiarForms: ["Bat", "Cat", "Frog", "Hawk", "Lizard", "Octopus", "Owl", "Rat", "Raven", "Spider", "Weasel", "other CR 0 Beast"], creatureTypeOptions: ["Celestial", "Fey", "Fiend"], telepathyFt: 100, senseThroughFamiliarAction: "bonus", touchSpellDelivery: true, touchSpellDeliveryReactionRequired: true, familiarCannotAttack: true, dismissAction: "magic", reappearRangeFt: 30, oneFamiliarOnly: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "find-steed",
      type: "spell",
      name: "Find Steed",
      summary: "Level 2 conjuration spell that summons an otherworldly steed controlled as a mount.",
      data: { level: 2, school: "conjuration", action: "action", range: "30 ft", classes: ["paladin"], duration: "instantaneous", summon: "Otherworldly Steed", creatureTypeOptions: ["Celestial", "Fey", "Fiend"], replacesExistingSteed: true, controlledMountWhileRidden: true, sharesInitiative: true, actsIndependentlyIfCasterIncapacitated: true, disappearsAtZeroHpOrCasterDeath: true, upcastUsesSlotLevelInStatBlock: true, statBlock: { size: "Large", acFormula: "10+spell level", hpFormula: "5+10 per spell level", speedFt: 60, flySpeedFtAtSpellLevel4: 60, telepathy: "1 mile with caster", attackFormula: "@spellAttack", damageFormula: "1d8+spell level", damageTypeByCreatureType: { Celestial: "radiant", Fey: "psychic", Fiend: "necrotic" } }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "find-the-path",
      type: "spell",
      name: "Find the Path",
      summary: "Level 6 divination spell that reveals the most direct physical route to a familiar location.",
      data: { level: 6, school: "divination", action: "1 minute", range: "self", classes: ["bard", "cleric", "druid"], concentration: true, duration: "up to 1 day", materialCostGp: 100, destinationMustBeFamiliar: true, failsFor: ["another plane of existence", "moving destination", "unspecific destination"], revealsDistanceAndDirection: true, identifiesMostDirectPathAtChoices: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "find-traps",
      type: "spell",
      name: "Find Traps",
      summary: "Level 2 divination spell that senses line-of-sight traps and the general danger they pose.",
      data: { level: 2, school: "divination", action: "action", range: "120 ft", classes: ["cleric", "druid", "ranger"], duration: "instantaneous", requiresLineOfSight: true, detects: ["objects or mechanisms created to cause damage or danger"], doesNotRevealLocation: true, revealsGeneralNatureOfDanger: true, excludesNaturalHazards: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "finger-of-death",
      type: "spell",
      name: "Finger of Death",
      summary: "Level 7 necromancy spell that deals heavy necrotic damage and raises killed Humanoids as Zombies.",
      data: { level: 7, school: "necromancy", action: "action", range: "60 ft", classes: ["sorcerer", "warlock", "wizard"], duration: "instantaneous", damageFormula: "7d8+30", damageType: "necrotic", save: { ability: "constitution", success: "half" }, killedHumanoidBecomes: "Zombie", zombieRisesTiming: "start of your next turn", zombieFollowsVerbalOrders: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "fire-shield",
      type: "spell",
      name: "Fire Shield",
      summary: "Level 4 evocation spell that grants cold or fire resistance and retaliatory elemental damage.",
      data: { level: 4, school: "evocation", action: "action", range: "self", classes: ["druid", "sorcerer", "wizard"], duration: "10 minutes", brightLightFt: 10, dimLightFt: 10, shieldOptions: [{ name: "warm", resistance: ["cold"], retaliationDamageFormula: "2d8", retaliationDamageType: "fire" }, { name: "chill", resistance: ["fire"], retaliationDamageFormula: "2d8", retaliationDamageType: "cold" }], retaliationTrigger: "creature within 5 feet hits you with a melee attack roll", source: DND_5E_SRD_VERSION }
    },
    {
      id: "fire-storm",
      type: "spell",
      name: "Fire Storm",
      summary: "Level 7 evocation spell that fills contiguous cubes with fire damage and ignites objects.",
      data: { level: 7, school: "evocation", action: "action", range: "150 ft", classes: ["cleric", "druid", "sorcerer"], duration: "instantaneous", damageFormula: "7d10", damageType: "fire", save: { ability: "dexterity", success: "half" }, area: "up to ten contiguous 10-foot cubes", cubeCount: 10, ignitesUnattendedObjects: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "flame-blade",
      type: "spell",
      name: "Flame Blade",
      summary: "Level 2 evocation spell that creates a fiery blade for melee spell attacks.",
      data: { level: 2, school: "evocation", action: "bonus", range: "self", classes: ["druid", "sorcerer"], concentration: true, duration: "up to 10 minutes", spellAttack: true, attackRange: "melee", damageFormula: "3d6+@spellcasting", upcastFormula: "1d6", damageType: "fire", reEvokeAction: "bonus", brightLightFt: 10, dimLightFt: 10, source: DND_5E_SRD_VERSION }
    },
    {
      id: "flame-strike",
      type: "spell",
      name: "Flame Strike",
      summary: "Level 5 evocation spell that deals fire and radiant damage in a cylinder.",
      data: { level: 5, school: "evocation", action: "action", range: "60 ft", classes: ["cleric"], duration: "instantaneous", damageFormula: "5d6+5d6", damageTypes: ["fire", "radiant"], damageBreakdown: { fire: "5d6", radiant: "5d6" }, upcastFormula: "1d6 fire + 1d6 radiant", save: { ability: "dexterity", success: "half" }, area: "10-foot-radius, 40-foot-high cylinder", source: DND_5E_SRD_VERSION }
    },
    {
      id: "flaming-sphere",
      type: "spell",
      name: "Flaming Sphere",
      summary: "Level 2 conjuration spell that creates a movable fire sphere that damages nearby creatures.",
      data: { level: 2, school: "conjuration", action: "action", range: "60 ft", classes: ["druid", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", damageFormula: "2d6", upcastFormula: "1d6", damageType: "fire", save: { ability: "dexterity", success: "half" }, sphereDiameterFt: 5, endTurnDamageRangeFt: 5, moveAction: "bonus", moveFt: 30, barrierHeightFt: 5, pitJumpFt: 10, brightLightFt: 20, dimLightFt: 20, ignitesUnattendedObjects: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "flesh-to-stone",
      type: "spell",
      name: "Flesh to Stone",
      summary: "Level 6 transmutation spell that restrains and can petrify a creature after repeated failed saves.",
      data: { level: 6, school: "transmutation", action: "action", range: "60 ft", classes: ["druid", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "constitution" }, condition: "Restrained", successEffect: "Speed is 0 until the start of your next turn", constructsAutomaticallySucceed: true, repeatSaveTiming: "end of each target turn", successesToEnd: 3, failuresToPetrify: 3, finalCondition: "Petrified", fullConcentrationMakesPermanentUntilEnded: true, endedBy: ["Greater Restoration", "similar magic"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "floating-disk",
      type: "spell",
      name: "Floating Disk",
      summary: "Level 1 conjuration ritual that creates a floating disk that carries weight and follows the caster.",
      data: { level: 1, school: "conjuration", action: "action", range: "30 ft", classes: ["wizard"], ritual: true, duration: "1 hour", diskDiameterFt: 3, diskThicknessInches: 1, floatsAboveGroundFt: 3, carryingCapacityPounds: 500, followsWithinFt: 20, endsIfCasterMoreThanFt: 100, maxElevationChangeFt: 10, source: DND_5E_SRD_VERSION }
    },
    {
      id: "fog-cloud",
      type: "spell",
      name: "Fog Cloud",
      summary: "Level 1 conjuration spell that creates a heavily obscured sphere of fog.",
      data: { level: 1, school: "conjuration", action: "action", range: "120 ft", classes: ["druid", "ranger", "sorcerer", "wizard"], concentration: true, duration: "up to 1 hour", area: "20-foot-radius sphere", condition: "Heavily Obscured", dispersedByStrongWind: true, upcastRadiusIncreaseFt: 20, source: DND_5E_SRD_VERSION }
    },
    {
      id: "forbiddance",
      type: "spell",
      name: "Forbiddance",
      summary: "Level 6 abjuration ritual that wards a large area against teleportation, planar travel, and chosen creature types.",
      data: { level: 6, school: "abjuration", action: "10 minutes", range: "touch", classes: ["cleric"], ritual: true, duration: "1 day", materialCostGp: 1000, wardAreaSqFt: 40000, wardHeightFt: 30, blocksTeleportation: true, blocksPortals: true, blocksPlanarTravel: true, blockedPlanes: ["Astral Plane", "Ethereal Plane", "Feywild", "Shadowfell"], affectedCreatureTypes: ["Aberration", "Celestial", "Elemental", "Fey", "Fiend", "Undead"], damageFormula: "5d10", damageTypeOptions: ["radiant", "necrotic"], passwordBypass: true, cannotOverlapSameSpell: true, permanentAfterDailyCastings: 30, consumesMaterialOnPermanentCasting: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "forcecage",
      type: "spell",
      name: "Forcecage",
      summary: "Level 7 evocation spell that creates an invisible force prison that blocks escape and ethereal travel.",
      data: { level: 7, school: "evocation", action: "action", range: "100 ft", classes: ["bard", "warlock", "wizard"], concentration: true, duration: "up to 1 hour", consumedMaterialCostGp: 1500, prisonShapes: ["cage", "solid box"], cageSizeFt: 20, boxSizeFt: 10, invisible: true, immobile: true, save: { ability: "charisma" }, saveTrigger: "teleportation or interplanar travel attempt", failedSaveWastesEscapeEffect: true, extendsIntoEtherealPlane: true, blocksDispelMagic: true, pushesPartialTargetsOut: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "foresight",
      type: "spell",
      name: "Foresight",
      summary: "Level 9 divination spell that grants advantage on D20 Tests and imposes attack disadvantage against the target.",
      data: { level: 9, school: "divination", action: "1 minute", range: "touch", classes: ["bard", "druid", "warlock", "wizard"], duration: "8 hours", target: "willing creature", advantageOn: ["D20 Tests"], attacksAgainstTarget: "disadvantage", endsIfCastAgain: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "freedom-of-movement",
      type: "spell",
      name: "Freedom of Movement",
      summary: "Level 4 abjuration spell that preserves movement, blocks restraint magic, and grants automatic nonmagical escape.",
      data: { level: 4, school: "abjuration", action: "action", range: "touch", classes: ["bard", "cleric", "druid", "ranger"], duration: "1 hour", target: "willing creature", ignoresDifficultTerrain: true, magicalSpeedReductionBlocked: true, blockedConditions: ["Paralyzed", "Restrained"], swimSpeedEqualsSpeed: true, automaticEscapeCostFt: 5, automaticEscapeAppliesTo: ["nonmagical restraints", "Grappled"], upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "freezing-sphere",
      type: "spell",
      name: "Freezing Sphere",
      summary: "Level 6 evocation spell that explodes in cold damage and can freeze water or be delayed as a throwable globe.",
      data: { level: 6, school: "evocation", action: "action", range: "300 ft", classes: ["sorcerer", "wizard"], duration: "instantaneous", damageFormula: "10d6", upcastFormula: "1d6", damageType: "cold", save: { ability: "constitution", success: "half" }, area: "60-foot-radius sphere", freezesWater: { depthInches: 6, area: "30-foot square", duration: "1 minute", swimmingCreaturesCondition: "Restrained", escapeCheck: { ability: "strength", skill: "athletics", dc: "spell save DC" } }, delayedGlobe: { duration: "1 minute", thrownRangeFt: 40, slingRange: true, explodesAfterDuration: true }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "gate",
      type: "spell",
      name: "Gate",
      summary: "Level 9 conjuration spell that opens a planar portal and can call a named creature from another plane.",
      data: { level: 9, school: "conjuration", action: "action", range: "60 ft", classes: ["cleric", "sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 minute", materialCostGp: 5000, portal: { diameterFt: { min: 5, max: 20 }, destination: "precise location on a different plane of existence", oneWayFrontOnly: true, visibleDestination: true }, planarRulersCanBlock: true, namedCreatureCall: true, pseudonymTitleOrNicknameFails: true, grantsNoControlOverCreature: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "geas",
      type: "spell",
      name: "Geas",
      summary: "Level 5 enchantment spell that charms a creature under a command and punishes disobedience.",
      data: { level: 5, school: "enchantment", action: "1 minute", range: "60 ft", classes: ["bard", "cleric", "druid", "paladin", "wizard"], duration: "30 days", save: { ability: "wisdom" }, condition: "Charmed", automaticSuccessIfCannotUnderstand: true, damageFormula: "5d10", damageType: "psychic", damageLimit: "once per day", damageTrigger: "acts directly counter to command", suicidalCommandEndsSpell: true, endedBy: ["Remove Curse", "Greater Restoration", "Wish"], upcastDuration: { level7: "365 days", level8: "365 days", level9: "until ended by listed spells" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "gentle-repose",
      type: "spell",
      name: "Gentle Repose",
      summary: "Level 2 necromancy ritual that preserves remains and extends resurrection time limits.",
      data: { level: 2, school: "necromancy", action: "action", range: "touch", classes: ["cleric", "paladin", "wizard"], ritual: true, duration: "10 days", consumedMaterial: "2 Copper Pieces", target: "corpse or other remains", preventsDecay: true, preventsBecomingUndead: true, extendsRaiseDeadTimeLimits: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "giant-insect",
      type: "spell",
      name: "Giant Insect",
      summary: "Level 4 conjuration spell that summons a giant centipede, spider, or wasp ally.",
      data: { level: 4, school: "conjuration", action: "action", range: "60 ft", classes: ["druid"], concentration: true, duration: "up to 10 minutes", summon: { statBlock: "Giant Insect", forms: ["centipede", "spider", "wasp"], size: "Large", type: "Beast", armorClassFormula: "11+@spellLevel", hitPointFormula: "30+10*(@spellLevel-4)", speeds: { walk: 40, climb: 40, flyWaspOnly: 40 }, darkvisionFt: 60, multiattack: "half spell level rounded down", poisonJabFormula: "1d6+3+@spellLevel+1d4", webBoltFormula: "1d10+3+@spellLevel" }, sharesInitiative: true, obeysVerbalCommands: true, dodgeIfNoCommand: true, upcastUsesSlotLevelInStatBlock: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "glibness",
      type: "spell",
      name: "Glibness",
      summary: "Level 8 enchantment spell that floors Charisma checks at 15 and defeats magical truth detection.",
      data: { level: 8, school: "enchantment", action: "action", range: "self", classes: ["bard", "warlock"], duration: "1 hour", charismaCheckMinimumRoll: 15, magicalTruthDetectionReadsTruthful: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "globe-of-invulnerability",
      type: "spell",
      name: "Globe of Invulnerability",
      summary: "Level 6 abjuration spell that excludes lower-level outside spells from an emanation around the caster.",
      data: { level: 6, school: "abjuration", action: "action", range: "self", classes: ["sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: "10-foot emanation", immobile: true, blocksOutsideSpellLevel: 5, excludesAreaEffects: true, upcastBlockedSpellLevelIncrease: 1, source: DND_5E_SRD_VERSION }
    },
    {
      id: "glyph-of-warding",
      type: "spell",
      name: "Glyph of Warding",
      summary: "Level 3 abjuration spell that stores an explosive rune or spell glyph until triggered.",
      data: { level: 3, school: "abjuration", action: "1 hour", range: "touch", classes: ["bard", "cleric", "wizard"], duration: "until dispelled or triggered", consumedMaterialCostGp: 200, maxGlyphDiameterFt: 10, breaksIfMovedMoreThanFt: 10, perceptionCheck: { ability: "wisdom", skill: "perception", dc: "spell save DC" }, triggerConfigurable: true, explosiveRune: { area: "20-foot-radius sphere", damageFormula: "5d8", upcastFormula: "1d8", damageTypeOptions: ["acid", "cold", "fire", "lightning", "thunder"], save: { ability: "dexterity", success: "half" } }, spellGlyph: { maxStoredSpellLevel: 3, upcastStoresSpellUpToSlotLevel: true, concentrationLastsFullDuration: true }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "goodberry",
      type: "spell",
      name: "Goodberry",
      summary: "Level 1 conjuration spell that creates ten nourishing berries that each heal 1 Hit Point.",
      data: { level: 1, school: "conjuration", action: "action", range: "self", classes: ["druid", "ranger"], duration: "24 hours", berryCount: 10, consumeAction: "bonus", healingFormula: "1", nourishmentDays: 1, uneatenDisappearAtEnd: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "grease",
      type: "spell",
      name: "Grease",
      summary: "Level 1 conjuration spell that creates difficult terrain and can knock creatures prone.",
      data: { level: 1, school: "conjuration", action: "action", range: "60 ft", classes: ["sorcerer", "wizard"], duration: "1 minute", area: "10-foot square", terrain: "Difficult Terrain", nonflammable: true, save: { ability: "dexterity" }, condition: "Prone", saveTriggers: ["when grease appears", "when creature enters area", "when creature ends turn there"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "greater-invisibility",
      type: "spell",
      name: "Greater Invisibility",
      summary: "Level 4 illusion spell that gives a touched creature the Invisible condition.",
      data: { level: 4, school: "illusion", action: "action", range: "touch", classes: ["bard", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", condition: "Invisible", source: DND_5E_SRD_VERSION }
    },
    {
      id: "greater-restoration",
      type: "spell",
      name: "Greater Restoration",
      summary: "Level 5 abjuration spell that removes exhaustion, conditions, curses, and ability or hit-point maximum reductions.",
      data: { level: 5, school: "abjuration", action: "action", range: "touch", classes: ["bard", "cleric", "druid", "paladin", "ranger"], duration: "instantaneous", consumedMaterialCostGp: 100, removesOne: ["1 Exhaustion level", "Charmed", "Petrified", "curse", "cursed-item Attunement", "ability score reduction", "Hit Point maximum reduction"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "guardian-of-faith",
      type: "spell",
      name: "Guardian of Faith",
      summary: "Level 4 conjuration spell that creates an invulnerable spectral guardian that deals radiant damage.",
      data: { level: 4, school: "conjuration", action: "action", range: "30 ft", classes: ["cleric"], duration: "8 hours", summon: "Large spectral guardian", invulnerable: true, occupiedSpace: true, triggerRangeFt: 10, damageFormula: "20", damageType: "radiant", save: { ability: "dexterity", success: "half" }, totalDamageBeforeVanishes: 60, source: DND_5E_SRD_VERSION }
    },
    {
      id: "guards-and-wards",
      type: "spell",
      name: "Guards and Wards",
      summary: "Level 6 abjuration spell that wards a large area with fog, locks, webs, and selected spell effects.",
      data: { level: 6, school: "abjuration", action: "1 hour", range: "touch", classes: ["bard", "wizard"], duration: "24 hours", materialCostGp: 10, wardAreaSqFt: 2500, wardHeightFt: 20, unaffectedIndividuals: true, passwordBypassRangeFt: 5, dispelMagicAffectsIndividualEffectsOnly: true, effects: ["heavily obscured corridor fog", "misdirection at intersections", "Arcane Lock doors", "up to ten illusory doors", "Web stairs", "Dancing Lights", "Magic Mouth", "Stinking Cloud", "Gust of Wind", "Suggestion"], permanentAfterDailyCastings: 365, source: DND_5E_SRD_VERSION }
    },
    {
      id: "guidance",
      type: "spell",
      name: "Guidance",
      summary: "Divination cantrip that adds a d4 to checks using a chosen skill.",
      data: { level: 0, school: "divination", action: "action", range: "touch", classes: ["cleric", "druid"], concentration: true, duration: "up to 1 minute", target: "willing creature", bonusFormula: "1d4", affectedRolls: ["ability check using chosen skill"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "gust-of-wind",
      type: "spell",
      name: "Gust of Wind",
      summary: "Level 2 evocation spell that creates a line of wind that pushes creatures and disperses gases.",
      data: { level: 2, school: "evocation", action: "action", range: "self", classes: ["druid", "ranger", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: "60-foot by 10-foot line", save: { ability: "strength" }, pushFt: 15, movementCostMultiplierTowardCaster: 2, dispersesGasOrVapor: true, extinguishesUnprotectedFlames: true, protectedFlameExtinguishChancePercent: 50, changeDirectionAction: "bonus", source: DND_5E_SRD_VERSION }
    },
    {
      id: "hallow",
      type: "spell",
      name: "Hallow",
      summary: "Level 5 abjuration spell that hallows an area with a ward and one extra effect.",
      data: { level: 5, school: "abjuration", action: "24 hours", range: "touch", classes: ["cleric"], duration: "until dispelled", consumedMaterialCostGp: 1000, radiusFt: 60, cannotOverlapSameSpell: true, wardCreatureTypes: ["Aberration", "Celestial", "Elemental", "Fey", "Fiend", "Undead"], blocksChosenTypesEntry: true, suppressesPossessionCharmFearFromChosenTypes: true, extraEffectOptions: ["Courage", "Darkness", "Daylight", "Peaceful Rest", "Extradimensional Interference", "Fear", "Resistance", "Silence", "Tongues", "Vulnerability"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "hallucinatory-terrain",
      type: "spell",
      name: "Hallucinatory Terrain",
      summary: "Level 4 illusion spell that disguises natural terrain as another kind of natural terrain.",
      data: { level: 4, school: "illusion", action: "10 minutes", range: "300 ft", classes: ["bard", "druid", "warlock", "wizard"], duration: "24 hours", area: "150-foot cube", affectsNaturalTerrainOnly: true, doesNotChangeTactileCharacteristics: true, manufacturedStructuresEquipmentAndCreaturesUnaffected: true, discernAction: "Study", discernCheck: { ability: "intelligence", skill: "investigation", dc: "spell save DC" }, disbelievedView: "vague image superimposed on real terrain", source: DND_5E_SRD_VERSION }
    },
    {
      id: "harm",
      type: "spell",
      name: "Harm",
      summary: "Level 6 necromancy spell that deals necrotic damage and lowers hit-point maximum.",
      data: { level: 6, school: "necromancy", action: "action", range: "60 ft", classes: ["cleric"], duration: "instantaneous", damageFormula: "14d6", damageType: "necrotic", save: { ability: "constitution", success: "half" }, reducesHitPointMaximumByDamageTaken: true, hitPointMaximumMinimum: 1, source: DND_5E_SRD_VERSION }
    },
    {
      id: "heal",
      type: "spell",
      name: "Heal",
      summary: "Level 6 abjuration spell that restores 70 Hit Points and ends common conditions.",
      data: { level: 6, school: "abjuration", action: "action", range: "60 ft", classes: ["cleric", "druid"], duration: "instantaneous", healingFormula: "70", upcastHealingIncrease: 10, conditionsEnded: ["Blinded", "Deafened", "Poisoned"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "heat-metal",
      type: "spell",
      name: "Heat Metal",
      summary: "Level 2 transmutation spell that heats a metal object, deals fire damage, and can force a drop or impose disadvantage.",
      data: { level: 2, school: "transmutation", action: "action", range: "60 ft", classes: ["bard", "druid"], concentration: true, duration: "up to 1 minute", target: "manufactured metal object", damageFormula: "2d8", upcastFormula: "1d8", damageType: "fire", repeatDamageAction: "bonus", save: { ability: "constitution" }, failedSaveEffect: "drop object if possible", retainedObjectPenalty: "disadvantage on attack rolls and ability checks until start of caster's next turn", source: DND_5E_SRD_VERSION }
    },
    {
      id: "heroes-feast",
      type: "spell",
      name: "Heroes' Feast",
      summary: "Level 6 conjuration spell that creates a feast granting poison resistance, immunities, and extra Hit Points.",
      data: { level: 6, school: "conjuration", action: "10 minutes", range: "self", classes: ["bard", "cleric", "druid"], duration: "instantaneous", consumedMaterialCostGp: 1000, feastSpace: "unoccupied 10-foot cube next to caster", consumeTime: "1 hour", targetCount: 12, benefitDuration: "24 hours", resistance: ["poison"], immunity: ["Frightened", "Poisoned"], hitPointMaximumIncreaseFormula: "2d10", healingFormula: "2d10", source: DND_5E_SRD_VERSION }
    },
    {
      id: "heroism",
      type: "spell",
      name: "Heroism",
      summary: "Level 1 enchantment spell that prevents fear and grants recurring Temporary Hit Points.",
      data: { level: 1, school: "enchantment", action: "action", range: "touch", classes: ["bard", "paladin"], concentration: true, duration: "up to 1 minute", target: "willing creature", immunity: ["Frightened"], temporaryHitPointsFormula: "@spellcasting", temporaryHitPointsTiming: "start of each target turn", upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "hideous-laughter",
      type: "spell",
      name: "Hideous Laughter",
      summary: "Level 1 enchantment spell that leaves a target prone, incapacitated, and laughing.",
      data: { level: 1, school: "enchantment", action: "action", range: "30 ft", classes: ["bard", "warlock", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "wisdom" }, conditions: ["Prone", "Incapacitated"], cannotEndProneBySelf: true, repeatSaveTiming: ["end of each target turn", "each time target takes damage"], damageTriggeredSaveAdvantage: true, upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "hold-monster",
      type: "spell",
      name: "Hold Monster",
      summary: "Level 5 enchantment spell that paralyzes a creature with repeat saves.",
      data: { level: 5, school: "enchantment", action: "action", range: "90 ft", classes: ["bard", "sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "wisdom" }, condition: "Paralyzed", repeatSave: { timing: "end of each target turn", success: "ends" }, upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "holy-aura",
      type: "spell",
      name: "Holy Aura",
      summary: "Level 8 abjuration spell that protects chosen creatures and can blind Fiends or Undead attackers.",
      data: { level: 8, school: "abjuration", action: "action", range: "self", classes: ["cleric"], concentration: true, duration: "up to 1 minute", materialCostGp: 1000, area: "30-foot emanation", chosenCreatures: true, advantageOn: ["saving throws"], attacksAgainstTargets: "disadvantage", retaliationTriggerCreatureTypes: ["Fiend", "Undead"], retaliationTrigger: "hits affected creature with melee attack roll", retaliationSave: { ability: "constitution" }, retaliationCondition: "Blinded", retaliationConditionDuration: "until end of attacker's next turn", source: DND_5E_SRD_VERSION }
    },
    {
      id: "ice-storm",
      type: "spell",
      name: "Ice Storm",
      summary: "Level 4 evocation spell that deals bludgeoning and cold damage in a cylinder and leaves difficult terrain.",
      data: { level: 4, school: "evocation", action: "action", range: "300 ft", classes: ["druid", "sorcerer", "wizard"], duration: "instantaneous", damageFormula: "2d10+4d6", damageTypes: ["bludgeoning", "cold"], damageBreakdown: { bludgeoning: "2d10", cold: "4d6" }, upcastFormula: "1d10 bludgeoning", save: { ability: "dexterity", success: "half" }, area: "20-foot-radius, 40-foot-high cylinder", terrain: "Difficult Terrain", terrainDuration: "until end of caster's next turn", source: DND_5E_SRD_VERSION }
    },
    {
      id: "illusory-script",
      type: "spell",
      name: "Illusory Script",
      summary: "Level 1 illusion ritual that disguises writing for undesignated readers.",
      data: { level: 1, school: "illusion", action: "1 minute", range: "touch", classes: ["bard", "warlock", "wizard"], ritual: true, duration: "10 days", consumedMaterialCostGp: 10, designatedReadersSeeOriginal: true, othersSeeUnintelligibleScript: true, alternateMeaningHandwritingAndLanguage: true, languageMustBeKnown: true, dispelRemovesOriginalAndIllusion: true, truesightReadsHiddenMessage: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "imprisonment",
      type: "spell",
      name: "Imprisonment",
      summary: "Level 9 abjuration spell that traps a creature in one of several magical prisons until dispelled.",
      data: { level: 9, school: "abjuration", action: "1 minute", range: "30 ft", classes: ["warlock", "wizard"], duration: "until dispelled", materialCostGp: 5000, save: { ability: "wisdom" }, successfulSaveImmunityHours: 24, imprisonedNeedsNoAirFoodWater: true, imprisonedDoesNotAge: true, blocksDivination: true, blocksTeleportation: true, prisonOptions: ["Burial", "Chaining", "Hedged Prison", "Minimus Containment", "Slumber"], conditions: ["Restrained", "Unconscious"], endingTriggerRequired: true, dispelMagicRequiresSlotLevel: 9, source: DND_5E_SRD_VERSION }
    },
    {
      id: "incendiary-cloud",
      type: "spell",
      name: "Incendiary Cloud",
      summary: "Level 8 conjuration spell that creates a moving heavily obscured fiery cloud.",
      data: { level: 8, school: "conjuration", action: "action", range: "150 ft", classes: ["druid", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: "20-foot-radius sphere", condition: "Heavily Obscured", dispersedByStrongWind: true, damageFormula: "10d8", damageType: "fire", save: { ability: "dexterity", success: "half" }, saveTriggers: ["when cloud appears", "when cloud moves into creature space", "when creature enters area", "when creature ends turn there"], saveLimit: "once per turn", cloudMoveFt: 10, moveTiming: "start of each caster turn", source: DND_5E_SRD_VERSION }
    },
    {
      id: "inflict-wounds",
      type: "spell",
      name: "Inflict Wounds",
      summary: "Level 1 necromancy spell that deals necrotic damage by touch.",
      data: { level: 1, school: "necromancy", action: "action", range: "touch", classes: ["cleric"], duration: "instantaneous", damageFormula: "2d10", upcastFormula: "1d10", damageType: "necrotic", save: { ability: "constitution", success: "half" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "insect-plague",
      type: "spell",
      name: "Insect Plague",
      summary: "Level 5 conjuration spell that creates a lightly obscured, difficult-terrain swarm that deals piercing damage.",
      data: { level: 5, school: "conjuration", action: "action", range: "300 ft", classes: ["cleric", "druid", "sorcerer"], concentration: true, duration: "up to 10 minutes", area: "20-foot-radius sphere", condition: "Lightly Obscured", terrain: "Difficult Terrain", damageFormula: "4d10", upcastFormula: "1d10", damageType: "piercing", save: { ability: "constitution", success: "half" }, saveTriggers: ["when swarm appears", "when creature enters area for first time on a turn", "when creature ends turn there"], saveLimit: "once per turn", source: DND_5E_SRD_VERSION }
    },
    {
      id: "instant-summons",
      type: "spell",
      name: "Instant Summons",
      summary: "Level 6 conjuration ritual that marks an object and later summons it by crushing a sapphire.",
      data: { level: 6, school: "conjuration", action: "1 minute", range: "touch", classes: ["wizard"], ritual: true, duration: "until dispelled", materialCostGp: 1000, targetObjectWeightMaxPounds: 10, targetObjectLongestDimensionMaxFt: 6, invisibleMark: true, differentSapphireEachCasting: true, summonAction: "magic", requiresObjectNameAndCrushedSapphire: true, summonsAcrossPlanarDistance: true, heldObjectNotTransported: true, learnsHolderAndLocation: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "irresistible-dance",
      type: "spell",
      name: "Irresistible Dance",
      summary: "Level 6 enchantment spell that forces dancing and can charm a target with combat penalties.",
      data: { level: 6, school: "enchantment", action: "action", range: "30 ft", classes: ["bard", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "wisdom" }, successEffect: "target dances until end of next turn and spends all movement dancing in place", condition: "Charmed", forcedMovement: "must use all movement to dance in place", disadvantageOn: ["Dexterity saving throws", "attack rolls"], attacksAgainstTarget: "advantage", repeatSaveAction: "action", source: DND_5E_SRD_VERSION }
    },
    {
      id: "jump",
      type: "spell",
      name: "Jump",
      summary: "Level 1 transmutation spell that lets a willing creature jump up to 30 feet once each turn.",
      data: { level: 1, school: "transmutation", action: "bonus", range: "touch", classes: ["druid", "ranger", "sorcerer", "wizard"], duration: "1 minute", target: "willing creature", jumpFt: 30, movementCostFt: 10, frequency: "once on each target turn", upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "knock",
      type: "spell",
      name: "Knock",
      summary: "Level 2 transmutation spell that opens or suppresses a lock and creates an audible knock.",
      data: { level: 2, school: "transmutation", action: "action", range: "60 ft", classes: ["bard", "sorcerer", "wizard"], duration: "instantaneous", targetObjects: ["door", "box", "chest", "manacles", "padlock", "object preventing access"], unlocksOneLock: true, unsticksOrUnbars: true, suppressesArcaneLockDuration: "10 minutes", audibleFt: 300, source: DND_5E_SRD_VERSION }
    },
    {
      id: "legend-lore",
      type: "spell",
      name: "Legend Lore",
      summary: "Level 5 divination spell that reveals accurate significant lore about a famous person, place, or object.",
      data: { level: 5, school: "divination", action: "10 minutes", range: "self", classes: ["bard", "cleric", "wizard"], duration: "instantaneous", consumedMaterialCostGp: 250, additionalMaterialCostGp: 200, targetMustBeFamous: true, moreKnownInfoImprovesDetail: true, accurateButFigurative: true, failsWithTromboneIfNotFamous: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "levitate",
      type: "spell",
      name: "Levitate",
      summary: "Level 2 transmutation spell that suspends a creature or loose object and can move it vertically.",
      data: { level: 2, school: "transmutation", action: "action", range: "60 ft", classes: ["sorcerer", "wizard"], concentration: true, duration: "up to 10 minutes", riseFt: 20, objectWeightMaxPounds: 500, save: { ability: "constitution" }, unwillingCreatureSaveNegates: true, movementRequiresFixedObject: true, altitudeChangeFt: 20, moveOtherTargetAction: "magic", floatsDownAtEnd: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "light",
      type: "spell",
      name: "Light",
      summary: "Evocation cantrip that makes a touched object shed colored light.",
      data: { level: 0, school: "evocation", action: "action", range: "touch", classes: ["bard", "cleric", "sorcerer", "wizard"], duration: "1 hour", target: "Large or smaller object not worn or carried by someone else", brightLightFt: 20, dimLightFt: 20, colorChoice: true, blockedByOpaqueCover: true, endsIfCastAgain: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "locate-animals-or-plants",
      type: "spell",
      name: "Locate Animals or Plants",
      summary: "Level 2 divination ritual that reveals direction and distance to the nearest named Beast, Plant creature, or nonmagical plant.",
      data: { level: 2, school: "divination", action: "action", range: "self", classes: ["bard", "druid", "ranger"], ritual: true, duration: "instantaneous", searchRadiusMiles: 5, targetKinds: ["specific Beast kind", "specific Plant creature kind", "specific nonmagical plant kind"], revealsDirectionAndDistance: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "locate-creature",
      type: "spell",
      name: "Locate Creature",
      summary: "Level 4 divination spell that senses the direction to a familiar creature within 1,000 feet.",
      data: { level: 4, school: "divination", action: "action", range: "self", classes: ["bard", "cleric", "druid", "paladin", "ranger", "wizard"], concentration: true, duration: "up to 1 hour", searchRadiusFt: 1000, targetKinds: ["known creature", "nearest seen creature kind"], revealsDirection: true, revealsMovementDirection: true, requiresSeenWithinFt: 30, blockedBy: ["any thickness of lead"], failsAgainstDifferentForm: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "locate-object",
      type: "spell",
      name: "Locate Object",
      summary: "Level 2 divination spell that senses the direction to a familiar object or nearest object kind within 1,000 feet.",
      data: { level: 2, school: "divination", action: "action", range: "self", classes: ["bard", "cleric", "druid", "paladin", "ranger", "wizard"], concentration: true, duration: "up to 10 minutes", searchRadiusFt: 1000, targetKinds: ["known object", "nearest object kind"], revealsDirection: true, revealsMovementDirection: true, requiresSeenWithinFt: 30, blockedBy: ["any thickness of lead"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "mage-hand",
      type: "spell",
      name: "Mage Hand",
      summary: "Conjuration cantrip that creates a spectral hand for simple object manipulation at range.",
      data: { level: 0, school: "conjuration", action: "action", range: "30 ft", classes: ["bard", "sorcerer", "warlock", "wizard"], duration: "1 minute", createdObject: "spectral floating hand", moveFt: 30, carryCapacityLb: 10, maxDistanceFt: 30, controlsWithMagicAction: true, canManipulateObjects: true, restrictions: ["can't attack", "can't activate magic items", "can't carry more than 10 pounds"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "magic-circle",
      type: "spell",
      name: "Magic Circle",
      summary: "Level 3 abjuration spell that wards a cylinder against chosen Celestials, Elementals, Fey, Fiends, or Undead.",
      data: { level: 3, school: "abjuration", action: "1 minute", range: "10 ft", classes: ["cleric", "paladin", "warlock", "wizard"], duration: "1 hour", materialCostGp: 100, consumesMaterial: true, area: { shape: "cylinder", radiusFt: 10, heightFt: 20 }, affectedCreatureTypes: ["Celestial", "Elemental", "Fey", "Fiend", "Undead"], save: { ability: "charisma" }, effects: ["blocks nonmagical entry", "teleportation or interplanar entry requires Charisma save", "disadvantage on attacks against protected targets", "blocks possession and Charmed or Frightened from affected creatures"], reversible: true, upcastDurationHours: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "magic-jar",
      type: "spell",
      name: "Magic Jar",
      summary: "Level 6 necromancy spell that moves the caster's soul into a costly container and can possess a Humanoid.",
      data: { level: 6, school: "necromancy", action: "1 minute", range: "self", classes: ["wizard"], duration: "until dispelled", materialCostGp: 500, container: "gem, crystal, or reliquary", possessionRangeFt: 100, targetType: "Humanoid", save: { ability: "charisma" }, condition: "Incapacitated", protectedBy: ["Protection from Evil and Good", "Magic Circle"], retryImmunityHours: 24, bodyState: "catatonic", soulContainer: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "magic-mouth",
      type: "spell",
      name: "Magic Mouth",
      summary: "Level 2 illusion ritual that implants a triggered spoken message into an unattended object.",
      data: { level: 2, school: "illusion", action: "1 minute", range: "30 ft", classes: ["bard", "wizard"], ritual: true, duration: "until dispelled", materialCostGp: 10, consumesMaterial: true, targetRestriction: "object not worn or carried", messageWordLimit: 25, deliveryDurationMinutes: 10, triggerRadiusFt: 30, triggerSenses: ["visual", "audible"], canRepeat: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "magic-weapon",
      type: "spell",
      name: "Magic Weapon",
      summary: "Level 2 transmutation spell that makes a nonmagical weapon magical and grants attack and damage bonuses.",
      data: { level: 2, school: "transmutation", action: "bonus", range: "touch", classes: ["paladin", "ranger", "sorcerer", "wizard"], duration: "1 hour", targetRestriction: "nonmagical weapon", weaponBecomesMagical: true, attackBonus: 1, damageBonus: 1, endsIfCastAgain: true, upcastBonus: [{ slotLevels: "3-5", bonus: 2 }, { slotLevels: "6+", bonus: 3 }], source: DND_5E_SRD_VERSION }
    },
    {
      id: "magnificent-mansion",
      type: "spell",
      name: "Magnificent Mansion",
      summary: "Level 7 conjuration spell that creates a furnished extradimensional dwelling with servants and food.",
      data: { level: 7, school: "conjuration", action: "1 minute", range: "300 ft", classes: ["bard", "wizard"], duration: "24 hours", materialCostGp: 15, portalSizeFt: { width: 5, height: 10 }, floorPlanLimit: "50 contiguous 10-foot cubes", banquetCapacity: 100, servantCount: 100, servantsCanHarm: false, closedDoorImperceptible: true, expelsContentsAtEnd: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "major-image",
      type: "spell",
      name: "Major Image",
      summary: "Level 3 illusion spell that creates a moving multisensory image up to a 20-foot cube.",
      data: { level: 3, school: "illusion", action: "action", range: "120 ft", classes: ["bard", "sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 10 minutes", illusionSize: "20-foot cube", sensoryQualities: ["visual", "audible", "smell", "temperature"], cannotDealDamageOrConditions: true, moveWithMagicAction: true, investigationCheck: true, upcastPermanentAtSlotLevel: 4, upcastRemovesConcentration: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "mass-heal",
      type: "spell",
      name: "Mass Heal",
      summary: "Level 9 abjuration spell that divides 700 hit points of healing and ends several conditions.",
      data: { level: 9, school: "abjuration", action: "action", range: "60 ft", classes: ["cleric"], duration: "instantaneous", healingPool: 700, targetCount: "any number of seen creatures", conditionsEnded: ["Blinded", "Deafened", "Poisoned"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "mass-suggestion",
      type: "spell",
      name: "Mass Suggestion",
      summary: "Level 6 enchantment spell that charms up to twelve creatures into pursuing a plausible suggestion.",
      data: { level: 6, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "sorcerer", "wizard"], duration: "24 hours", targetCount: 12, suggestionWordLimit: 25, requiresHearingAndUnderstanding: true, save: { ability: "wisdom" }, condition: "Charmed", endsOnDamageByCasterOrAllies: true, harmfulSuggestionFails: true, upcastDuration: { 7: "10 days", 8: "30 days", 9: "366 days" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "maze",
      type: "spell",
      name: "Maze",
      summary: "Level 8 conjuration spell that banishes a seen creature into a labyrinthine demiplane until it escapes.",
      data: { level: 8, school: "conjuration", action: "action", range: "60 ft", classes: ["wizard"], concentration: true, duration: "up to 10 minutes", targetCount: 1, banishesTo: "labyrinthine demiplane", escapeAction: "Study", escapeCheck: { ability: "intelligence", skill: "investigation", dc: 20 }, returnsToOriginalOrNearestSpace: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "meld-into-stone",
      type: "spell",
      name: "Meld into Stone",
      summary: "Level 3 transmutation ritual that merges the caster and equipment into a stone object or surface.",
      data: { level: 3, school: "transmutation", action: "action", range: "touch", classes: ["cleric", "druid", "ranger"], ritual: true, duration: "8 hours", targetRestriction: "stone object or surface large enough to contain your body", selfOnly: true, hiddenFromNonmagicalSenses: true, perceptionDisadvantage: true, exitMovementFt: 5, partialDestructionDamageFormula: "6d6", partialDestructionDamageType: "force", fullDestructionDamage: 50, expelledCondition: "Prone", source: DND_5E_SRD_VERSION }
    },
    {
      id: "message",
      type: "spell",
      name: "Message",
      summary: "Transmutation cantrip that lets the caster whisper a private message to a target and receive a whispered reply.",
      data: { level: 0, school: "transmutation", action: "action", range: "120 ft", classes: ["bard", "druid", "sorcerer", "wizard"], duration: "1 round", targetCount: 1, privateWhisper: true, targetCanReply: true, canPassThroughSolidObjectsIfFamiliar: true, blockedBy: ["magical silence", "1 foot of stone", "1 foot of metal", "1 foot of wood", "thin sheet of lead"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "meteor-swarm",
      type: "spell",
      name: "Meteor Swarm",
      summary: "Level 9 evocation spell that drops four fiery spheres for massive fire and bludgeoning damage.",
      data: { level: 9, school: "evocation", action: "action", range: "1 mile", classes: ["sorcerer", "wizard"], duration: "instantaneous", pointCount: 4, area: { shape: "sphere", radiusFt: 40 }, damageFormula: "20d6", damageType: "fire", secondaryDamageFormula: "20d6", secondaryDamageType: "bludgeoning", save: { ability: "dexterity", success: "half" }, affectedOnlyOnce: true, ignitesFlammableObjects: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "mind-blank",
      type: "spell",
      name: "Mind Blank",
      summary: "Level 8 abjuration spell that shields a willing creature from psychic damage, charm, mind reading, and divination.",
      data: { level: 8, school: "abjuration", action: "action", range: "touch", classes: ["bard", "wizard"], duration: "24 hours", targetCount: 1, willingOnly: true, immunity: ["Psychic", "Charmed"], blocks: ["emotion sensing", "alignment sensing", "thought reading", "magical location detection", "remote observation", "mind control"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "mirage-arcane",
      type: "spell",
      name: "Mirage Arcane",
      summary: "Level 7 illusion spell that transforms a square mile of terrain with multisensory, physically interactive illusion.",
      data: { level: 7, school: "illusion", action: "10 minutes", range: "sight", classes: ["bard", "druid", "wizard"], duration: "10 days", area: { shape: "square", sizeMiles: 1 }, sensoryQualities: ["visual", "audible", "tactile", "olfactory"], canCreateDifficultTerrain: true, canAlterStructures: true, doesNotDisguiseCreatures: true, truesightRevealsTerrain: true, removedPiecesDisappear: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "mirror-image",
      type: "spell",
      name: "Mirror Image",
      summary: "Level 2 illusion spell that creates three duplicates that can absorb attacks against the caster.",
      data: { level: 2, school: "illusion", action: "action", range: "self", classes: ["bard", "sorcerer", "warlock", "wizard"], duration: "1 minute", duplicateCount: 3, redirectRollFormula: "1d6 per duplicate", redirectThreshold: 3, duplicateDestroyedOnRedirect: true, unaffectedBy: ["Blinded condition", "Blindsight", "Truesight"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "mislead",
      type: "spell",
      name: "Mislead",
      summary: "Level 5 illusion spell that makes the caster invisible while creating a controllable illusory double.",
      data: { level: 5, school: "illusion", action: "action", range: "self", classes: ["bard", "warlock", "wizard"], concentration: true, duration: "up to 1 hour", condition: "Invisible", invisibilityEndsOn: ["attack roll", "deal damage", "cast a spell"], createsDouble: true, doubleMoveMultiplier: 2, doubleControlledWithMagicAction: true, doubleIsIntangibleAndInvulnerable: true, sensesThroughDouble: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "modify-memory",
      type: "spell",
      name: "Modify Memory",
      summary: "Level 5 enchantment spell that charms and incapacitates a creature while rewriting a recent memory.",
      data: { level: 5, school: "enchantment", action: "action", range: "30 ft", classes: ["bard", "wizard"], concentration: true, duration: "up to 1 minute", targetCount: 1, save: { ability: "wisdom" }, saveAdvantageWhenFighting: true, condition: "Charmed", additionalCondition: "Incapacitated", baseMemoryAgeHours: 24, eventDurationLimitMinutes: 10, requiresSharedLanguage: true, endsOnDamageOrSpellTargeting: true, restoredBy: ["Remove Curse", "Greater Restoration"], upcastMemoryAge: { 6: "7 days", 7: "30 days", 8: "365 days", 9: "any time in the target's past" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "moonbeam",
      type: "spell",
      name: "Moonbeam",
      summary: "Level 2 evocation spell that creates a movable radiant cylinder that can force shape-shifters into true form.",
      data: { level: 2, school: "evocation", action: "action", range: "120 ft", classes: ["druid"], concentration: true, duration: "up to 1 minute", area: { shape: "cylinder", radiusFt: 5, heightFt: 40 }, light: "Dim Light", moveFt: 60, moveAction: "Magic", damageFormula: "2d10", upcastFormula: "1d10", damageType: "radiant", save: { ability: "constitution", success: "half" }, saveFrequency: "once per turn", revertsShapeShifters: true, blocksShapeShiftingUntilExit: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "move-earth",
      type: "spell",
      name: "Move Earth",
      summary: "Level 6 transmutation spell that reshapes a 40-foot terrain area every 10 minutes.",
      data: { level: 6, school: "transmutation", action: "action", range: "120 ft", classes: ["druid", "sorcerer", "wizard"], concentration: true, duration: "up to 2 hours", area: { shape: "square", sizeFt: 40 }, terrainTypes: ["dirt", "sand", "clay"], changeLimit: "half the area's largest dimension", changeCompletionMinutes: 10, canChooseNewAreaEveryMinutes: 10, cannotManipulate: ["natural stone", "stone construction"], doesNotDirectlyAffectPlantGrowth: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "nondetection",
      type: "spell",
      name: "Nondetection",
      summary: "Level 3 abjuration spell that hides a touched creature, place, or object from divination and scrying.",
      data: { level: 3, school: "abjuration", action: "action", range: "touch", classes: ["bard", "ranger", "wizard"], duration: "8 hours", materialCostGp: 25, consumesMaterial: true, targetKinds: ["willing creature", "place", "object"], objectMaxDimensionFt: 10, blocks: ["Divination spell targeting", "magical scrying sensors"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "passwall",
      type: "spell",
      name: "Passwall",
      summary: "Level 5 transmutation spell that opens a temporary passage through wood, plaster, or stone.",
      data: { level: 5, school: "transmutation", action: "action", range: "30 ft", classes: ["wizard"], duration: "1 hour", surfaceTypes: ["wood", "plaster", "stone"], openingMaxFt: { width: 5, height: 8, depth: 20 }, createsNoInstability: true, ejectsContentsAtEnd: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "phantasmal-killer",
      type: "spell",
      name: "Phantasmal Killer",
      summary: "Level 4 illusion spell that damages a target with nightmare imagery and penalizes checks and attacks.",
      data: { level: 4, school: "illusion", action: "action", range: "120 ft", classes: ["bard", "wizard"], concentration: true, duration: "up to 1 minute", damageFormula: "4d10", upcastFormula: "1d10", damageType: "psychic", save: { ability: "wisdom", success: "half and ends" }, repeatSave: "end of each target turn", effects: ["disadvantage on ability checks", "disadvantage on attack rolls"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "phantom-steed",
      type: "spell",
      name: "Phantom Steed",
      summary: "Level 3 illusion ritual that creates a Large quasi-real riding steed for 1 hour.",
      data: { level: 3, school: "illusion", action: "1 minute", range: "30 ft", classes: ["wizard"], ritual: true, duration: "1 hour", statBlock: "Riding Horse", size: "Large", speedFt: 100, travelMilesPerHour: 13, dismountGracePeriodMinutes: 1, endsOnDamage: true, equipmentVanishDistanceFt: 10, source: DND_5E_SRD_VERSION }
    },
    {
      id: "planar-ally",
      type: "spell",
      name: "Planar Ally",
      summary: "Level 6 conjuration spell that calls a Celestial, Elemental, or Fiend for negotiated service.",
      data: { level: 6, school: "conjuration", action: "10 minutes", range: "60 ft", classes: ["cleric"], duration: "instantaneous", summonedTypes: ["Celestial", "Elemental", "Fiend"], underCompulsion: false, requiresCommunicationToBargain: true, paymentGuidelinesGp: { perMinute: 100, perHour: 1000, perDay: 10000 }, maximumDays: 10, returnsHomeIfNoAgreement: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "planar-binding",
      type: "spell",
      name: "Planar Binding",
      summary: "Level 5 abjuration spell that binds an extraplanar creature to service after a Charisma save.",
      data: { level: 5, school: "abjuration", action: "1 hour", range: "60 ft", classes: ["bard", "cleric", "druid", "warlock", "wizard"], duration: "24 hours", materialCostGp: 1000, consumesMaterial: true, targetTypes: ["Celestial", "Elemental", "Fey", "Fiend"], save: { ability: "charisma" }, extendsSummoningSpellDuration: true, boundToServe: true, upcastDuration: { 6: "10 days", 7: "30 days", 8: "180 days", 9: "366 days" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "plane-shift",
      type: "spell",
      name: "Plane Shift",
      summary: "Level 7 conjuration spell that transports linked willing creatures to another plane.",
      data: { level: 7, school: "conjuration", action: "action", range: "touch", classes: ["cleric", "druid", "sorcerer", "warlock", "wizard"], duration: "instantaneous", materialCostGp: 250, requiresAttunedRod: true, willingCreatureCount: 9, requiresLinkedHands: true, destination: "different plane of existence or known teleportation circle sigil sequence", source: DND_5E_SRD_VERSION }
    },
    {
      id: "plant-growth",
      type: "spell",
      name: "Plant Growth",
      summary: "Level 3 transmutation spell that creates overgrowth or enriches plants for a year.",
      data: { level: 3, school: "transmutation", action: "action or 8 hours", range: "150 ft", classes: ["bard", "druid", "ranger"], duration: "instantaneous", modes: ["Overgrowth", "Enrichment"], overgrowthRadiusFt: 100, movementCostMultiplier: 4, canExcludeAreas: true, enrichmentRadiusMiles: 0.5, enrichmentDurationDays: 365, doublesFoodYield: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "polymorph",
      type: "spell",
      name: "Polymorph",
      summary: "Level 4 transmutation spell that turns a creature into a Beast form after a Wisdom save.",
      data: { level: 4, school: "transmutation", action: "action", range: "60 ft", classes: ["bard", "druid", "sorcerer", "wizard"], concentration: true, duration: "up to 1 hour", targetForm: "Beast", save: { ability: "wisdom" }, maxChallengeRating: "target CR or level", grantsTemporaryHitPointsFromForm: true, endsWhenTemporaryHitPointsLost: true, gearMelds: true, preventsSpeechAndSpellcasting: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "power-word-kill",
      type: "spell",
      name: "Power Word Kill",
      summary: "Level 9 enchantment spell that kills a low-hit-point creature or deals psychic damage otherwise.",
      data: { level: 9, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "sorcerer", "warlock", "wizard"], duration: "instantaneous", targetCount: 1, hitPointThreshold: 100, effectAtOrBelowThreshold: "dies", damageFormula: "12d12", damageType: "psychic", source: DND_5E_SRD_VERSION }
    },
    {
      id: "power-word-stun",
      type: "spell",
      name: "Power Word Stun",
      summary: "Level 8 enchantment spell that stuns a low-hit-point creature or reduces its speed briefly.",
      data: { level: 8, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "sorcerer", "warlock", "wizard"], duration: "instantaneous", targetCount: 1, hitPointThreshold: 150, condition: "Stunned", otherwiseSpeedFt: 0, otherwiseDuration: "until the start of your next turn", repeatSave: "end of each target turn", repeatSaveAbility: "constitution", source: DND_5E_SRD_VERSION }
    },
    {
      id: "prismatic-spray",
      type: "spell",
      name: "Prismatic Spray",
      summary: "Level 7 evocation spell that rolls a prismatic ray for each creature in a 60-foot cone.",
      data: { level: 7, school: "evocation", action: "action", range: "self", classes: ["bard", "sorcerer", "wizard"], duration: "instantaneous", area: { shape: "cone", lengthFt: 60 }, rayRollFormula: "1d8", save: { ability: "dexterity" }, rayDamageFormula: "12d6", rayDamageTypes: ["fire", "acid", "lightning", "poison", "cold"], specialRays: ["Restrained then Petrified", "Blinded then planar teleport", "two rays"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "prismatic-wall",
      type: "spell",
      name: "Prismatic Wall",
      summary: "Level 9 abjuration spell that creates a seven-layer prismatic wall or globe with layered saves and counters.",
      data: { level: 9, school: "abjuration", action: "action", range: "60 ft", classes: ["bard", "wizard"], duration: "10 minutes", forms: [{ shape: "wall", lengthFt: 90, heightFt: 30, thicknessInches: 1 }, { shape: "globe", diameterFt: 30 }], light: { brightFt: 100, dimFt: 100 }, safeForDesignatedCreatures: true, blindProximityFt: 20, blindSave: { ability: "constitution", duration: "1 minute" }, layerCount: 7, layerDamageFormula: "12d6", layerDamageTypes: ["fire", "acid", "lightning", "poison", "cold"], layerConditions: ["Restrained", "Petrified", "Blinded", "planar teleport"], layerCounters: ["25 cold damage", "strong wind", "60 force damage", "Passwall or equivalent", "25 fire damage", "Daylight bright light", "Dispel Magic"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "private-sanctum",
      type: "spell",
      name: "Private Sanctum",
      summary: "Level 4 abjuration spell that secures a cube against sound, sight, divination, teleportation, and planar travel.",
      data: { level: 4, school: "abjuration", action: "10 minutes", range: "120 ft", classes: ["wizard"], duration: "24 hours", area: { shape: "cube", minSizeFt: 5, maxSizeFt: 100 }, securityOptions: ["block sound", "block vision and Darkvision", "block divination sensors", "block divination targeting", "block teleportation", "block planar travel"], permanentAfterDays: 365, upcastSizeIncreaseFt: 100, source: DND_5E_SRD_VERSION }
    },
    {
      id: "produce-flame",
      type: "spell",
      name: "Produce Flame",
      summary: "Conjuration cantrip that creates harmless light and can be hurled as a ranged fire spell attack.",
      data: { level: 0, school: "conjuration", action: "bonus", range: "self", classes: ["druid"], duration: "10 minutes", brightLightFt: 20, dimLightFt: 20, endsIfCastAgain: true, attackRangeFt: 60, attackType: "ranged spell", damageFormula: "1d8", cantripScaling: { 5: "2d8", 11: "3d8", 17: "4d8" }, damageType: "fire", source: DND_5E_SRD_VERSION }
    },
    {
      id: "programmed-illusion",
      type: "spell",
      name: "Programmed Illusion",
      summary: "Level 6 illusion spell that creates a reusable triggered performance up to a 30-foot cube.",
      data: { level: 6, school: "illusion", action: "action", range: "120 ft", classes: ["bard", "wizard"], duration: "until dispelled", materialCostGp: 25, illusionSize: "30-foot cube", triggerRadiusFt: 30, triggerSenses: ["visual", "audible"], performanceDurationMinutes: 5, dormantAfterTriggerMinutes: 10, investigationCheck: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "project-image",
      type: "spell",
      name: "Project Image",
      summary: "Level 7 illusion spell that creates a controllable illusory copy within 500 miles.",
      data: { level: 7, school: "illusion", action: "action", range: "500 miles", classes: ["bard", "wizard"], concentration: true, duration: "up to 1 day", materialCostGp: 5, requiresSeenLocation: true, createsCopyOfSelf: true, intangible: true, endsOnDamageToImage: true, sensesThroughImage: true, moveFt: 60, moveAction: "Magic", investigationCheck: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "protection-from-energy",
      type: "spell",
      name: "Protection from Energy",
      summary: "Level 3 abjuration spell that gives a willing creature resistance to a chosen energy type.",
      data: { level: 3, school: "abjuration", action: "action", range: "touch", classes: ["cleric", "druid", "ranger", "sorcerer", "wizard"], concentration: true, duration: "up to 1 hour", willingOnly: true, resistanceChoices: ["Acid", "Cold", "Fire", "Lightning", "Thunder"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "protection-from-evil-and-good",
      type: "spell",
      name: "Protection from Evil and Good",
      summary: "Level 1 abjuration spell that wards a willing creature against Aberrations, Celestials, Elementals, Fey, Fiends, and Undead.",
      data: { level: 1, school: "abjuration", action: "action", range: "touch", classes: ["cleric", "druid", "paladin", "warlock", "wizard"], concentration: true, duration: "up to 10 minutes", materialCostGp: 25, consumesMaterial: true, willingOnly: true, protectedCreatureTypes: ["Aberration", "Celestial", "Elemental", "Fey", "Fiend", "Undead"], effects: ["disadvantage on attacks against target", "blocks possession", "blocks Charmed", "blocks Frightened"], advantageAgainstExistingEffects: ["possessed", "Charmed", "Frightened"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "protection-from-poison",
      type: "spell",
      name: "Protection from Poison",
      summary: "Level 2 abjuration spell that ends Poisoned and grants poison resistance and save advantage.",
      data: { level: 2, school: "abjuration", action: "action", range: "touch", classes: ["cleric", "druid", "paladin", "ranger"], duration: "1 hour", conditionsEnded: ["Poisoned"], resistance: ["Poison"], saveAdvantageAgainst: ["Poisoned"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "purify-food-and-drink",
      type: "spell",
      name: "Purify Food and Drink",
      summary: "Level 1 transmutation ritual that removes poison and rot from nonmagical food and drink.",
      data: { level: 1, school: "transmutation", action: "action", range: "10 ft", classes: ["cleric", "druid", "paladin"], ritual: true, duration: "instantaneous", area: { shape: "sphere", radiusFt: 5 }, targetRestriction: "nonmagical food and drink", removes: ["poison", "rot"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "raise-dead",
      type: "spell",
      name: "Raise Dead",
      summary: "Level 5 necromancy spell that revives a recently dead creature with 1 hit point and a recovery penalty.",
      data: { level: 5, school: "necromancy", action: "1 hour", range: "touch", classes: ["bard", "cleric", "paladin"], duration: "instantaneous", materialCostGp: 500, consumesMaterial: true, deathAgeLimitDays: 10, excludedCreatureTypes: ["Undead"], returnsWithHitPoints: 1, neutralizesPoisonsAtDeath: true, closesMortalWounds: true, restoresMissingBodyParts: false, resurrectionPenalty: { formula: "-4", appliesTo: "D20 Tests", reducedByLongRest: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "ray-of-frost",
      type: "spell",
      name: "Ray of Frost",
      summary: "Evocation cantrip that makes a ranged spell attack for cold damage and slows the target.",
      data: { level: 0, school: "evocation", action: "action", range: "60 ft", classes: ["sorcerer", "wizard"], duration: "instantaneous", attackType: "ranged spell", spellAttack: true, damageFormula: "1d8", cantripScaling: { 5: "2d8", 11: "3d8", 17: "4d8" }, damageType: "cold", speedReductionFt: 10, speedReductionDuration: "until the start of your next turn", source: DND_5E_SRD_VERSION }
    },
    {
      id: "regenerate",
      type: "spell",
      name: "Regenerate",
      summary: "Level 7 transmutation spell that heals, grants ongoing regeneration, and regrows severed body parts.",
      data: { level: 7, school: "transmutation", action: "1 minute", range: "touch", classes: ["bard", "cleric", "druid"], duration: "1 hour", healingFormula: "4d8+15", regenerationPerTurn: 1, regenerationTiming: "start of each target turn", regrowsBodyPartsAfterMinutes: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "reincarnate",
      type: "spell",
      name: "Reincarnate",
      summary: "Level 5 necromancy spell that creates a new playable-species body for a dead Humanoid.",
      data: { level: 5, school: "necromancy", action: "1 hour", range: "touch", classes: ["druid"], duration: "instantaneous", materialCostGp: 1000, consumesMaterial: true, targetCreatureType: "Humanoid", deathAgeLimitDays: 10, createsNewBody: true, speciesRollFormula: "1d10", speciesTable: ["Roll again", "Dragonborn", "Dwarf", "Elf", "Gnome", "Goliath", "Halfling", "Human", "Orc", "Tiefling"], retainsFormerLife: true, replacesSpeciesTraits: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "remove-curse",
      type: "spell",
      name: "Remove Curse",
      summary: "Level 3 abjuration spell that ends curses on a creature or object and breaks attunement to cursed items.",
      data: { level: 3, school: "abjuration", action: "action", range: "touch", classes: ["cleric", "paladin", "warlock", "wizard"], duration: "instantaneous", targetKinds: ["creature", "object"], endsCurses: true, cursedMagicItemCurseRemains: true, breaksCursedItemAttunement: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "resilient-sphere",
      type: "spell",
      name: "Resilient Sphere",
      summary: "Level 4 abjuration spell that encloses a Large or smaller target in an impermeable, damage-immune sphere.",
      data: { level: 4, school: "abjuration", action: "action", range: "30 ft", classes: ["wizard"], concentration: true, duration: "up to 1 minute", targetSizeMax: "Large", targetKinds: ["creature", "object"], save: { ability: "dexterity" }, barrier: "impermeable to objects, energy, and spell effects", immuneToAllDamage: true, canBreatheInside: true, insideCannotDamageOutside: true, outsideCannotDamageInside: true, rollSpeedMultiplier: 0.5, destroyedBy: ["Disintegrate"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "resistance",
      type: "spell",
      name: "Resistance",
      summary: "Abjuration cantrip that reduces one instance of a chosen damage type by 1d4.",
      data: { level: 0, school: "abjuration", action: "action", range: "touch", classes: ["cleric", "druid"], concentration: true, duration: "up to 1 minute", willingOnly: true, resistanceReductionFormula: "1d4", oncePerTurn: true, damageTypeChoices: ["Acid", "Bludgeoning", "Cold", "Fire", "Lightning", "Necrotic", "Piercing", "Poison", "Radiant", "Slashing", "Thunder"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "resurrection",
      type: "spell",
      name: "Resurrection",
      summary: "Level 7 necromancy spell that restores a long-dead creature to full hit points with a recovery penalty.",
      data: { level: 7, school: "necromancy", action: "1 hour", range: "touch", classes: ["bard", "cleric"], duration: "instantaneous", materialCostGp: 1000, consumesMaterial: true, deathAgeLimitYears: 100, excludesOldAgeDeath: true, excludedCreatureTypes: ["Undead"], returnsWithAllHitPoints: true, neutralizesPoisonsAtDeath: true, closesMortalWounds: true, restoresMissingBodyParts: true, resurrectionPenalty: { formula: "-4", appliesTo: "D20 Tests", reducedByLongRest: 1 }, casterTaxIfDeadAtLeastDays: 365, casterTax: ["can't cast spells until Long Rest", "disadvantage on D20 Tests until Long Rest"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "reverse-gravity",
      type: "spell",
      name: "Reverse Gravity",
      summary: "Level 7 transmutation spell that reverses gravity in a large cylinder and drops affected targets when it ends.",
      data: { level: 7, school: "transmutation", action: "action", range: "100 ft", classes: ["druid", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: { shape: "cylinder", radiusFt: 50, heightFt: 100 }, save: { ability: "dexterity", purpose: "grab fixed object" }, affectsUnanchoredCreaturesAndObjects: true, fallDirection: "upward", hoverAtTop: true, fallsDownwardAtEnd: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "rope-trick",
      type: "spell",
      name: "Rope Trick",
      summary: "Level 2 transmutation spell that opens a small invisible extradimensional refuge at the top of a rope.",
      data: { level: 2, school: "transmutation", action: "action", range: "touch", classes: ["wizard"], duration: "1 hour", target: "rope", portalSizeFt: { width: 3, height: 5 }, portalInvisible: true, spaceCapacity: "up to eight Medium or smaller creatures", blocksAttacksSpellsAndEffects: true, occupantsCanSeeOut: true, contentsDropAtEnd: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "sacred-flame",
      type: "spell",
      name: "Sacred Flame",
      summary: "Evocation cantrip that forces a Dexterity save for radiant damage and ignores partial cover.",
      data: { level: 0, school: "evocation", action: "action", range: "60 ft", classes: ["cleric"], duration: "instantaneous", damageFormula: "1d8", cantripScaling: { 5: "2d8", 11: "3d8", 17: "4d8" }, damageType: "radiant", save: { ability: "dexterity" }, ignoresCover: ["Half Cover", "Three-Quarters Cover"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "sanctuary",
      type: "spell",
      name: "Sanctuary",
      summary: "Level 1 abjuration spell that forces attackers to save or choose a new target.",
      data: { level: 1, school: "abjuration", action: "bonus", range: "30 ft", classes: ["cleric"], duration: "1 minute", wardedCreature: true, save: { ability: "wisdom" }, triggers: ["targeted by attack roll", "targeted by damaging spell"], failureEffect: "choose new target or lose attack or spell", doesNotProtectFromAreas: true, endsIfWardedCreature: ["makes an attack roll", "casts a spell", "deals damage"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "scrying",
      type: "spell",
      name: "Scrying",
      summary: "Level 5 divination spell that creates a magical sensor near a creature or at a known location.",
      data: { level: 5, school: "divination", action: "10 minutes", range: "self", classes: ["bard", "cleric", "druid", "warlock", "wizard"], concentration: true, duration: "up to 10 minutes", materialCostGp: 1000, targetPlaneRestriction: "same plane of existence", save: { ability: "wisdom" }, knowledgeSaveModifiers: { secondhand: 5, firsthand: 0, extensive: -5 }, connectionSaveModifiers: { likeness: -2, possession: -4, bodyPart: -10 }, retryImmunityHours: 24, sensor: "Invisible, intangible sensor within 10 feet", sensorMovesWithTarget: true, canTargetSeenLocation: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "secret-chest",
      type: "spell",
      name: "Secret Chest",
      summary: "Level 4 conjuration spell that hides a costly chest and contents on the Ethereal Plane.",
      data: { level: 4, school: "conjuration", action: "action", range: "touch", classes: ["wizard"], duration: "until dispelled", chestCostGp: 5000, replicaCostGp: 50, chestDimensionsFt: { width: 3, height: 2, depth: 2 }, capacityCubicFt: 12, storagePlane: "Ethereal Plane", recallAction: "Magic", recallDistanceFt: 5, cumulativeEndChanceStartsAfterDays: 60, cumulativeEndChancePerDayPercent: 5, endsIfCastAgain: true, endsIfReplicaDestroyed: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "seeming",
      type: "spell",
      name: "Seeming",
      summary: "Level 5 illusion spell that disguises any number of seen creatures for 8 hours.",
      data: { level: 5, school: "illusion", action: "action", range: "30 ft", classes: ["bard", "sorcerer", "wizard"], duration: "8 hours", targetCount: "any number of seen creatures", save: { ability: "charisma" }, saveForUnwilling: true, heightChangeLimitFt: 1, requiresSameBasicLimbArrangement: true, failsPhysicalInspection: true, investigationCheck: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "sending",
      type: "spell",
      name: "Sending",
      summary: "Level 3 divination spell that sends a 25-word mental message across any distance and planes.",
      data: { level: 3, school: "divination", action: "action", range: "unlimited", classes: ["bard", "cleric", "wizard"], duration: "instantaneous", messageWordLimit: 25, targetRequirement: "creature you have met or described by someone who has met it", targetCanReply: true, crossPlanar: true, crossPlanarFailureChancePercent: 5, knowsIfDeliveryFails: true, recipientBlockDurationHours: 8, source: DND_5E_SRD_VERSION }
    },
    {
      id: "sequester",
      type: "spell",
      name: "Sequester",
      summary: "Level 7 transmutation spell that hides a willing creature or object from sight, divination, and magic until dispelled.",
      data: { level: 7, school: "transmutation", action: "action", range: "touch", classes: ["wizard"], duration: "until dispelled", materialCostGp: 5000, consumesMaterial: true, targetKinds: ["object", "willing creature"], condition: "Invisible", blocks: ["Divination targeting", "magical detection", "remote magical viewing"], creatureCondition: "Unconscious", suspendedAnimation: true, preventsAging: true, removesNeedFor: ["food", "water", "air"], earlyEndConditionRadiusMiles: 1, endsOnDamage: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "shapechange",
      type: "spell",
      name: "Shapechange",
      summary: "Level 9 transmutation spell that lets the caster shape-shift into eligible non-Construct, non-Undead forms.",
      data: { level: 9, school: "transmutation", action: "action", range: "self", classes: ["druid", "wizard"], concentration: true, duration: "up to 1 hour", materialCostGp: 1500, eligibleFormMaxCr: "caster level or CR", requiresSeenForm: true, excludedCreatureTypes: ["Construct", "Undead"], grantsTemporaryHitPointsFromFirstForm: true, canChangeFormWithMagicAction: true, retainedStatistics: ["creature type", "alignment", "personality", "Intelligence", "Wisdom", "Charisma", "Hit Points", "Hit Point Dice", "proficiencies", "communication", "Spellcasting feature"], equipmentOptions: ["drops to ground", "changes size and shape to fit"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "shield-of-faith",
      type: "spell",
      name: "Shield of Faith",
      summary: "Level 1 abjuration spell that grants a creature a +2 AC bonus.",
      data: { level: 1, school: "abjuration", action: "bonus", range: "60 ft", classes: ["cleric", "paladin"], concentration: true, duration: "up to 10 minutes", armorClassBonus: 2, targetCount: 1, source: DND_5E_SRD_VERSION }
    },
    {
      id: "shillelagh",
      type: "spell",
      name: "Shillelagh",
      summary: "Transmutation cantrip that empowers a held Club or Quarterstaff to use spellcasting ability and better damage dice.",
      data: { level: 0, school: "transmutation", action: "bonus", range: "self", classes: ["druid"], duration: "1 minute", targetWeapons: ["Club", "Quarterstaff"], useSpellcastingAbilityForWeapon: true, baseDamageDie: "d8", damageTypeChoices: ["force", "weapon normal damage type"], endsIfCastAgain: true, endsIfLetGo: true, cantripDamageDieScaling: { 5: "d10", 11: "d12", 17: "2d6" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "shining-smite",
      type: "spell",
      name: "Shining Smite",
      summary: "Level 2 transmutation smite that adds radiant damage and makes the target glow, granting advantage to attacks.",
      data: { level: 2, school: "transmutation", action: "bonus reaction after hit", range: "self", classes: ["paladin"], concentration: true, duration: "up to 1 minute", trigger: "after hitting with a melee weapon or Unarmed Strike", extraDamageFormula: "2d6", upcastFormula: "1d6", damageType: "radiant", targetBrightLightFt: 5, attacksAgainstTarget: "advantage", blocksInvisibleBenefit: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "shocking-grasp",
      type: "spell",
      name: "Shocking Grasp",
      summary: "Evocation cantrip that makes a melee spell attack for lightning damage and blocks opportunity attacks.",
      data: { level: 0, school: "evocation", action: "action", range: "touch", classes: ["sorcerer", "wizard"], duration: "instantaneous", attackType: "melee spell", spellAttack: true, damageFormula: "1d8", cantripScaling: { 5: "2d8", 11: "3d8", 17: "4d8" }, damageType: "lightning", blocksOpportunityAttacksUntil: "start of target's next turn", source: DND_5E_SRD_VERSION }
    },
    {
      id: "silent-image",
      type: "spell",
      name: "Silent Image",
      summary: "Level 1 illusion spell that creates a purely visual movable image up to a 15-foot cube.",
      data: { level: 1, school: "illusion", action: "action", range: "60 ft", classes: ["bard", "sorcerer", "wizard"], concentration: true, duration: "up to 10 minutes", illusionSize: "15-foot cube", sensoryQualities: ["visual"], lacksSensoryQualities: ["sound", "smell", "other sensory effects"], moveWithMagicAction: true, physicalInteractionRevealsIllusion: true, investigationCheck: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "simulacrum",
      type: "spell",
      name: "Simulacrum",
      summary: "Level 7 illusion spell that creates a construct duplicate of a Beast or Humanoid with limited recovery.",
      data: { level: 7, school: "illusion", action: "12 hours", range: "touch", classes: ["wizard"], duration: "until dispelled", materialCostGp: 1500, consumesMaterial: true, targetTypes: ["Beast", "Humanoid"], targetMustRemainWithinFt: 10, requiresIceOrSnowPile: true, createdCreatureType: "Construct", hitPointMaximumMultiplier: 0.5, cannotCastThisSpell: true, friendlyToCaster: true, actsOnCasterTurn: true, cannotGainLevels: true, cannotRest: true, repairCostGpPerHitPoint: 100, repairDuringLongRest: true, endsAtZeroHitPoints: true, castingAgainDestroysPrevious: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "sleep",
      type: "spell",
      name: "Sleep",
      summary: "Level 1 enchantment spell that incapacitates creatures and can render them unconscious after a second failed save.",
      data: { level: 1, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: { shape: "sphere", radiusFt: 5 }, save: { ability: "wisdom" }, firstFailedSaveCondition: "Incapacitated", secondFailedSaveCondition: "Unconscious", secondSaveTiming: "end of next turn", endsOnDamage: true, wakeActionDistanceFt: 5, unaffectedBy: ["creatures that don't sleep", "Immunity to Exhaustion"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "sleet-storm",
      type: "spell",
      name: "Sleet Storm",
      summary: "Level 3 conjuration spell that creates a heavily obscured, difficult-terrain cylinder that knocks creatures prone and breaks concentration.",
      data: { level: 3, school: "conjuration", action: "action", range: "150 ft", classes: ["druid", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: { shape: "cylinder", radiusFt: 20, heightFt: 40 }, condition: "Heavily Obscured", terrain: "Difficult Terrain", dousesExposedFlames: true, save: { ability: "dexterity" }, failedSaveEffects: ["Prone", "lose Concentration"], triggerTiming: ["enters for first time on a turn", "starts turn there"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "spare-the-dying",
      type: "spell",
      name: "Spare the Dying",
      summary: "Necromancy cantrip that stabilizes a creature at 0 hit points.",
      data: { level: 0, school: "necromancy", action: "action", range: "15 ft", classes: ["cleric", "druid"], duration: "instantaneous", targetRequirement: "creature at 0 Hit Points that isn't dead", effect: "Stable", cantripRangeScaling: { 5: "30 ft", 11: "60 ft", 17: "120 ft" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "speak-with-dead",
      type: "spell",
      name: "Speak with Dead",
      summary: "Level 3 necromancy spell that lets a corpse answer up to five questions.",
      data: { level: 3, school: "necromancy", action: "action", range: "10 ft", classes: ["bard", "cleric", "wizard"], duration: "10 minutes", targetRequirement: "corpse with a mouth", failsIfUndeadWhenDied: true, retryLockoutDays: 10, questionLimit: 5, answersAreBriefCrypticOrRepetitive: true, noTruthCompulsionForEnemies: true, doesNotReturnSoul: true, cannotLearnNewInformation: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "speak-with-plants",
      type: "spell",
      name: "Speak with Plants",
      summary: "Level 3 transmutation spell that animates nearby plants for communication and terrain changes.",
      data: { level: 3, school: "transmutation", action: "action", range: "self", classes: ["bard", "druid", "ranger"], duration: "10 minutes", area: "30-foot emanation", plantsGainLimitedSentience: true, canQuestionPastDayEvents: true, canConvertPlantDifficultTerrain: true, canCreatePlantDifficultTerrain: true, plantsCannotUproot: true, communicatesWithPlantCreatures: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "spider-climb",
      type: "spell",
      name: "Spider Climb",
      summary: "Level 2 transmutation spell that grants a willing creature wall and ceiling movement with a climb speed.",
      data: { level: 2, school: "transmutation", action: "action", range: "touch", classes: ["sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 hour", willingOnly: true, climbSurfaces: ["vertical surfaces", "ceilings"], handsFree: true, climbSpeedEqualsSpeed: true, upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "spike-growth",
      type: "spell",
      name: "Spike Growth",
      summary: "Level 2 transmutation spell that turns ground into camouflaged damaging difficult terrain.",
      data: { level: 2, school: "transmutation", action: "action", range: "150 ft", classes: ["druid", "ranger"], concentration: true, duration: "up to 10 minutes", area: { shape: "sphere", radiusFt: 20 }, terrain: "Difficult Terrain", damageFormula: "2d4", damageType: "piercing", damagePerDistanceFt: 5, camouflaged: true, detectAction: "Search", detectCheck: { ability: "wisdom", skills: ["perception", "survival"] }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "stone-shape",
      type: "spell",
      name: "Stone Shape",
      summary: "Level 4 transmutation spell that reshapes a Medium or smaller stone object or 5-foot stone section.",
      data: { level: 4, school: "transmutation", action: "action", range: "touch", classes: ["cleric", "druid", "wizard"], duration: "instantaneous", targetRestriction: "Medium or smaller stone object or stone section no more than 5 feet in any dimension", canCreatePassageFt: 5, canSealStoneDoor: true, maxHinges: 2, canAddLatch: true, finerMechanicalDetailPossible: false, source: DND_5E_SRD_VERSION }
    },
    {
      id: "stoneskin",
      type: "spell",
      name: "Stoneskin",
      summary: "Level 4 transmutation spell that gives a willing creature resistance to weaponlike physical damage.",
      data: { level: 4, school: "transmutation", action: "action", range: "touch", classes: ["druid", "ranger", "sorcerer", "wizard"], concentration: true, duration: "up to 1 hour", materialCostGp: 100, consumesMaterial: true, willingOnly: true, resistance: ["Bludgeoning", "Piercing", "Slashing"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "storm-of-vengeance",
      type: "spell",
      name: "Storm of Vengeance",
      summary: "Level 9 conjuration spell that creates a vast storm with different damaging effects across turns.",
      data: { level: 9, school: "conjuration", action: "action", range: "1 mile", classes: ["druid"], concentration: true, duration: "up to 1 minute", area: { shape: "sphere", radiusFt: 300 }, initialSave: { ability: "constitution" }, initialDamageFormula: "2d6", initialDamageType: "thunder", initialCondition: "Deafened", turnEffects: { 2: { damageFormula: "4d6", damageType: "acid", targets: "creatures and objects" }, 3: { boltCount: 6, damageFormula: "10d6", damageType: "lightning", save: { ability: "dexterity", success: "half" } }, 4: { damageFormula: "2d6", damageType: "bludgeoning" }, "5-10": { damageFormula: "1d6", damageType: "cold" } }, terrain: "Difficult Terrain", condition: "Heavily Obscured", rangedWeaponAttacksImpossible: true, strongWind: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "sunbeam",
      type: "spell",
      name: "Sunbeam",
      summary: "Level 6 evocation spell that creates repeated radiant sunlight lines that can blind creatures.",
      data: { level: 6, school: "evocation", action: "action", range: "self", classes: ["cleric", "druid", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: { shape: "line", widthFt: 5, lengthFt: 60 }, damageFormula: "6d8", damageType: "radiant", save: { ability: "constitution", success: "half" }, condition: "Blinded", conditionDuration: "until the start of your next turn", repeatAction: "Magic", light: { brightFt: 30, dimFt: 30, sunlight: true }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "sunburst",
      type: "spell",
      name: "Sunburst",
      summary: "Level 8 evocation spell that creates a radiant sunlight sphere that blinds and dispels magical Darkness.",
      data: { level: 8, school: "evocation", action: "action", range: "150 ft", classes: ["cleric", "druid", "sorcerer", "wizard"], duration: "instantaneous", area: { shape: "sphere", radiusFt: 60 }, damageFormula: "12d6", damageType: "radiant", save: { ability: "constitution", success: "half" }, condition: "Blinded", conditionDuration: "1 minute", repeatSave: "end of each target turn", dispelsDarknessSpellsInArea: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "symbol",
      type: "spell",
      name: "Symbol",
      summary: "Level 7 abjuration spell that inscribes a triggered glyph with Death, Discord, Fear, Pain, Sleep, or Stunning effects.",
      data: { level: 7, school: "abjuration", action: "1 minute", range: "touch", classes: ["bard", "cleric", "druid", "wizard"], duration: "until dispelled or triggered", materialCostGp: 1000, consumesMaterial: true, glyphMaxDiameterFt: 10, objectMoveBreakDistanceFt: 10, detectionCheck: { ability: "wisdom", skill: "perception" }, triggerCustomizable: true, triggerLight: { shape: "sphere", radiusFt: 60, light: "Dim Light", durationMinutes: 10 }, targetFrequency: "once per turn", symbolEffects: ["Death", "Discord", "Fear", "Pain", "Sleep", "Stunning"], deathDamageFormula: "10d10", deathDamageType: "necrotic", deathSave: { ability: "constitution", success: "half" }, discordSave: { ability: "wisdom" }, fearCondition: "Frightened", painCondition: "Incapacitated", sleepCondition: "Unconscious", stunningCondition: "Stunned", source: DND_5E_SRD_VERSION }
    },
    {
      id: "telekinesis",
      type: "spell",
      name: "Telekinesis",
      summary: "Level 5 transmutation spell that moves or manipulates Huge or smaller creatures and objects by thought.",
      data: { level: 5, school: "transmutation", action: "action", range: "60 ft", classes: ["sorcerer", "wizard"], concentration: true, duration: "up to 10 minutes", repeatAction: "Magic", targetKinds: ["creature", "object"], targetSizeMax: "Huge", moveFt: 30, save: { ability: "strength" }, creatureCondition: "Restrained", suspendedIfLifted: true, wornObjectSave: { ability: "strength" }, fineObjectControl: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "telepathic-bond",
      type: "spell",
      name: "Telepathic Bond",
      summary: "Level 5 divination ritual that links up to eight willing creatures for long-distance telepathy.",
      data: { level: 5, school: "divination", action: "action", range: "30 ft", classes: ["bard", "wizard"], ritual: true, duration: "1 hour", targetCount: 8, willingOnly: true, requiresLanguageCapability: true, telepathy: true, worksWithoutSharedLanguage: true, distanceLimit: "any distance", blockedAcrossPlanes: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "teleport",
      type: "spell",
      name: "Teleport",
      summary: "Level 7 conjuration spell that transports a group or object to a known same-plane destination with familiarity-based outcomes.",
      data: { level: 7, school: "conjuration", action: "action", range: "10 ft", classes: ["bard", "sorcerer", "wizard"], duration: "instantaneous", willingCreatureCount: 9, objectSizeMax: "Large", objectCannotBeHeldByUnwillingCreature: true, samePlaneOnly: true, outcomeRoll: "1d100", familiarityOutcomes: ["mishap", "similar area", "off target", "on target"], mishapDamageFormula: "3d10", mishapDamageType: "force", familiarityCategories: ["permanent circle", "linked object", "very familiar", "seen casually", "viewed once or described", "false destination"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "teleportation-circle",
      type: "spell",
      name: "Teleportation Circle",
      summary: "Level 5 conjuration spell that opens a one-round portal to a known permanent teleportation circle.",
      data: { level: 5, school: "conjuration", action: "1 minute", range: "10 ft", classes: ["bard", "sorcerer", "warlock", "wizard"], duration: "1 round", materialCostGp: 50, consumesMaterial: true, circleRadiusFt: 5, destinationMustBePermanentCircle: true, samePlaneOnly: true, portalOpenUntil: "end of next turn", arrivalDistanceFt: 5, learnsInitialSigilSequences: 2, studyNewSigilSequenceMinutes: 1, permanentCircleAfterDays: 365, source: DND_5E_SRD_VERSION }
    },
    {
      id: "time-stop",
      type: "spell",
      name: "Time Stop",
      summary: "Level 9 transmutation spell that lets the caster take multiple turns while time stops for others.",
      data: { level: 9, school: "transmutation", action: "action", range: "self", classes: ["sorcerer", "wizard"], duration: "instantaneous", extraTurnsFormula: "1d4+1", endsIfAffectsOthers: true, endsIfAffectsWornOrCarriedObjectsOfOthers: true, maxDistanceFromCastFt: 1000, source: DND_5E_SRD_VERSION }
    },
    {
      id: "tiny-hut",
      type: "spell",
      name: "Tiny Hut",
      summary: "Level 3 evocation ritual that creates a stationary protective 10-foot emanation shelter.",
      data: { level: 3, school: "evocation", action: "1 minute", range: "self", classes: ["bard", "wizard"], ritual: true, duration: "8 hours", area: "10-foot emanation", failsIfCannotEncapsulateCreatures: true, originalOccupantsPassFreely: true, barsOtherCreaturesAndObjects: true, blocksSpellsAtOrBelowLevel: 3, comfortableAtmosphere: true, interiorLightOptions: ["Dim Light", "Darkness"], opaqueOutsideTransparentInside: true, endsIfCasterLeaves: true, endsIfCastAgain: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "tongues",
      type: "spell",
      name: "Tongues",
      summary: "Level 3 divination spell that grants understanding of spoken and signed languages and makes the target understandable.",
      data: { level: 3, school: "divination", action: "action", range: "touch", classes: ["bard", "cleric", "sorcerer", "warlock", "wizard"], duration: "1 hour", understandsLanguages: ["spoken", "signed"], makesSpeechAndSigningUnderstandable: true, listenerMustKnowAtLeastOneLanguage: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "transport-via-plants",
      type: "spell",
      name: "Transport via Plants",
      summary: "Level 6 conjuration spell that links two Large or larger plants on the same plane for travel.",
      data: { level: 6, school: "conjuration", action: "action", range: "10 ft", classes: ["druid"], duration: "1 minute", plantSizeMin: "Large", plantMustBeInanimate: true, samePlaneOnly: true, requiresSeenOrTouchedDestination: true, movementCostFt: 5, anyCreatureCanUse: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "tree-stride",
      type: "spell",
      name: "Tree Stride",
      summary: "Level 5 conjuration spell that lets the caster move between nearby living trees of the same kind.",
      data: { level: 5, school: "conjuration", action: "action", range: "self", classes: ["druid", "ranger"], concentration: true, duration: "up to 1 minute", treeRangeFt: 500, requiresSameKind: true, treesMustBeLiving: true, minimumTreeSize: "same size as caster", enterMovementFt: 5, exitMovementFt: 5, usesPerTurn: 1, mustEndTurnOutsideTree: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "true-polymorph",
      type: "spell",
      name: "True Polymorph",
      summary: "Level 9 transmutation spell that transforms creatures and nonmagical objects, becoming indefinite after full concentration.",
      data: { level: 9, school: "transmutation", action: "action", range: "30 ft", classes: ["bard", "warlock", "wizard"], concentration: true, duration: "up to 1 hour", lastsUntilDispelledAfterFullDuration: true, targetKinds: ["creature", "nonmagical object"], save: { ability: "wisdom" }, modes: ["creature into creature", "object into creature", "creature into object"], maxCr: "target CR or level", objectIntoCreatureMaxCr: 9, objectMustNotBeWornOrCarried: true, grantsTemporaryHitPointsFromForm: true, preventsSpeechAndSpellcasting: true, gearMelds: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "true-resurrection",
      type: "spell",
      name: "True Resurrection",
      summary: "Level 9 necromancy spell that restores a creature dead up to 200 years and can create a new body.",
      data: { level: 9, school: "necromancy", action: "1 hour", range: "touch", classes: ["cleric", "druid"], duration: "instantaneous", materialCostGp: 25000, consumesMaterial: true, deathAgeLimitYears: 200, excludesOldAgeDeath: true, returnsWithAllHitPoints: true, closesWounds: true, neutralizesPoisons: true, curesMagicalContagions: true, liftsCurses: true, restoresMissingOrgansAndLimbs: true, restoresUndeadToNonUndeadForm: true, canProvideNewBody: true, newBodyRequiresName: true, newBodyAppearsWithinFt: 10, source: DND_5E_SRD_VERSION }
    },
    {
      id: "true-seeing",
      type: "spell",
      name: "True Seeing",
      summary: "Level 6 divination spell that grants a willing creature Truesight out to 120 feet.",
      data: { level: 6, school: "divination", action: "action", range: "touch", classes: ["bard", "cleric", "sorcerer", "warlock", "wizard"], duration: "1 hour", materialCostGp: 25, consumesMaterial: true, willingOnly: true, sense: "Truesight", senseRangeFt: 120, source: DND_5E_SRD_VERSION }
    },
    {
      id: "true-strike",
      type: "spell",
      name: "True Strike",
      summary: "Divination cantrip that makes a weapon attack using spellcasting ability and scaling radiant damage.",
      data: { level: 0, school: "divination", action: "action", range: "self", classes: ["bard", "sorcerer", "warlock", "wizard"], duration: "instantaneous", requiresProficientWeapon: true, weaponCostCpMin: 1, usesSpellcastingAbilityForWeapon: true, damageTypeChoices: ["radiant", "weapon normal damage type"], extraDamageType: "radiant", cantripExtraDamageScaling: { 5: "1d6", 11: "2d6", 17: "3d6" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "unseen-servant",
      type: "spell",
      name: "Unseen Servant",
      summary: "Level 1 conjuration ritual that creates an invisible Medium force to perform simple tasks.",
      data: { level: 1, school: "conjuration", action: "action", range: "60 ft", classes: ["bard", "warlock", "wizard"], ritual: true, duration: "1 hour", createdServant: { size: "Medium", invisible: true, mindless: true, shapeless: true, ac: 10, hp: 1, strength: 2 }, canAttack: false, commandAction: "bonus", commandMoveFt: 15, interaction: "interact with an object", maxDistanceFt: 60, endsAtZeroHitPoints: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "vampiric-touch",
      type: "spell",
      name: "Vampiric Touch",
      summary: "Level 3 necromancy spell that makes repeatable melee spell attacks that heal for half necrotic damage dealt.",
      data: { level: 3, school: "necromancy", action: "action", range: "self", classes: ["sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 minute", attackType: "melee spell", damageFormula: "3d6", upcastFormula: "1d6", damageType: "necrotic", healingFromDamage: "half necrotic damage dealt", repeatAction: "Magic", source: DND_5E_SRD_VERSION }
    },
    {
      id: "vicious-mockery",
      type: "spell",
      name: "Vicious Mockery",
      summary: "Enchantment cantrip that deals psychic damage and disadvantages the target's next attack roll.",
      data: { level: 0, school: "enchantment", action: "action", range: "60 ft", classes: ["bard"], duration: "instantaneous", targetRequirement: "creature you can see or hear", save: { ability: "wisdom" }, damageFormula: "1d6", cantripScaling: { 5: "2d6", 11: "3d6", 17: "4d6" }, damageType: "psychic", nextAttackRollDisadvantage: true, disadvantageDuration: "before the end of its next turn", source: DND_5E_SRD_VERSION }
    },
    {
      id: "wall-of-fire",
      type: "spell",
      name: "Wall of Fire",
      summary: "Level 4 evocation spell that creates an opaque damaging wall or ring of fire.",
      data: { level: 4, school: "evocation", action: "action", range: "120 ft", classes: ["druid", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", wallDimensionsFt: { length: 60, height: 20, thickness: 1 }, ringDimensionsFt: { diameter: 20, height: 20, thickness: 1 }, opaque: true, damageFormula: "5d8", upcastFormula: "1d8", damageType: "fire", save: { ability: "dexterity", success: "half" }, damagingSideDistanceFt: 10, source: DND_5E_SRD_VERSION }
    },
    {
      id: "wall-of-force",
      type: "spell",
      name: "Wall of Force",
      summary: "Level 5 evocation spell that creates an invisible damage-immune wall, dome, or globe of force.",
      data: { level: 5, school: "evocation", action: "action", range: "120 ft", classes: ["wizard"], concentration: true, duration: "up to 10 minutes", invisible: true, forms: ["flat panels", "hemispherical dome", "globe"], panelCount: 10, panelSizeFt: 10, domeOrGlobeRadiusFt: 10, thicknessInches: 0.25, pushesCreaturesToOneSide: true, blocksPhysicalPassage: true, immuneToAllDamage: true, cannotBeDispelled: true, destroyedBy: ["Disintegrate"], blocksEtherealTravel: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "wall-of-ice",
      type: "spell",
      name: "Wall of Ice",
      summary: "Level 6 evocation spell that creates a damaging, breachable ice wall, dome, or globe.",
      data: { level: 6, school: "evocation", action: "action", range: "120 ft", classes: ["wizard"], concentration: true, duration: "up to 10 minutes", forms: ["flat panels", "hemispherical dome", "globe"], panelCount: 10, panelSizeFt: 10, domeOrGlobeRadiusFt: 10, thicknessFt: 1, damageFormula: "10d6", secondaryDamageFormula: "5d6", upcastFormula: "2d6 initial and 1d6 secondary", damageType: "cold", save: { ability: "dexterity", success: "half" }, wallAc: 12, hpPerSection: 30, immunity: ["Cold", "Poison", "Psychic"], vulnerability: ["Fire"], frigidAirAfterDestroyed: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "wall-of-stone",
      type: "spell",
      name: "Wall of Stone",
      summary: "Level 5 evocation spell that creates a damageable nonmagical stone wall that can become permanent.",
      data: { level: 5, school: "evocation", action: "action", range: "120 ft", classes: ["druid", "sorcerer", "wizard"], concentration: true, duration: "up to 10 minutes", wallMaterial: "nonmagical stone", panelCount: 10, panelOptions: [{ widthFt: 10, heightFt: 10, thicknessInches: 6 }, { widthFt: 10, heightFt: 20, thicknessInches: 3 }], save: { ability: "dexterity", reactionEscape: true }, wallAc: 15, hpPerInchThickness: 30, immunity: ["Poison", "Psychic"], canBridgeOrRamp: true, needsStoneSupport: true, permanentAfterFullDuration: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "wall-of-thorns",
      type: "spell",
      name: "Wall of Thorns",
      summary: "Level 6 conjuration spell that creates a sight-blocking thorn wall that damages and slows creatures.",
      data: { level: 6, school: "conjuration", action: "action", range: "120 ft", classes: ["druid"], concentration: true, duration: "up to 10 minutes", wallMaterial: "thorny brush", wallOptions: [{ lengthFt: 60, heightFt: 10, thicknessFt: 5 }, { shape: "circle", diameterFt: 20, heightFt: 20, thicknessFt: 5 }], blocksLineOfSight: true, damageFormula: "7d8", secondaryDamageFormula: "7d8", damageType: "piercing", secondaryDamageType: "slashing", upcastFormula: "1d8", save: { ability: "dexterity", success: "half" }, movementCostMultiplier: 4, saveOncePerTurn: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "warding-bond",
      type: "spell",
      name: "Warding Bond",
      summary: "Level 2 abjuration spell that links two willing creatures, improving defenses and sharing damage.",
      data: { level: 2, school: "abjuration", action: "action", range: "touch", classes: ["cleric", "paladin"], duration: "1 hour", materialCostGp: 100, targetMustBeWilling: true, bondedRangeFt: 60, effectArmorClassBonus: 1, savingThrowBonus: 1, resistance: ["all damage"], casterTakesMatchingDamage: true, endsAtZeroHitPoints: true, endsWhenSeparatedBeyondFt: 60, recastEndsExistingBond: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "water-breathing",
      type: "spell",
      name: "Water Breathing",
      summary: "Level 3 transmutation ritual that lets up to ten willing creatures breathe underwater.",
      data: { level: 3, school: "transmutation", action: "action", range: "30 ft", classes: ["druid", "ranger", "sorcerer", "wizard"], ritual: true, duration: "24 hours", targetCount: 10, targetMustBeWilling: true, grantsWaterBreathing: true, retainsNormalRespiration: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "water-walk",
      type: "spell",
      name: "Water Walk",
      summary: "Level 3 transmutation ritual that lets up to ten willing creatures move across liquid surfaces.",
      data: { level: 3, school: "transmutation", action: "action", range: "30 ft", classes: ["cleric", "druid", "ranger", "sorcerer"], ritual: true, duration: "1 hour", targetCount: 10, targetMustBeWilling: true, movementSurfaces: ["water", "acid", "mud", "snow", "quicksand", "lava"], treatsLiquidAsSolidGround: true, liquidTransitionAction: "bonus", fallingTargetPassesThroughSurface: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "weird",
      type: "spell",
      name: "Weird",
      summary: "Level 9 illusion spell that fills a sphere with psychic terrors and frightening damage.",
      data: { level: 9, school: "illusion", action: "action", range: "120 ft", classes: ["warlock", "wizard"], concentration: true, duration: "up to 1 minute", area: "30-foot-radius sphere", damageFormula: "10d10", secondaryDamageFormula: "5d10", damageType: "psychic", condition: "Frightened", save: { ability: "wisdom", success: "half damage only" }, recurringSave: { ability: "wisdom", timing: "end of each turn", success: "ends" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "wind-walk",
      type: "spell",
      name: "Wind Walk",
      summary: "Level 6 transmutation spell that turns a traveling group into fast cloud forms.",
      data: { level: 6, school: "transmutation", action: "1 minute", range: "30 ft", classes: ["druid"], duration: "8 hours", targetCount: 11, targetMustBeWilling: true, form: "cloud", flySpeedFt: 300, canHover: true, immunity: ["Prone"], resistance: ["bludgeoning", "piercing", "slashing"], allowedActions: ["Dash", "Magic action to begin reverting"], transformationDuration: "1 minute", transformationCondition: "Stunned", safeDescentFtPerRound: 60, source: DND_5E_SRD_VERSION }
    },
    {
      id: "wind-wall",
      type: "spell",
      name: "Wind Wall",
      summary: "Level 3 evocation spell that raises a damaging wind wall that blocks gases and light projectiles.",
      data: { level: 3, school: "evocation", action: "action", range: "120 ft", classes: ["druid", "ranger"], concentration: true, duration: "up to 1 minute", wallMaterial: "wind", maxLengthFt: 50, heightFt: 15, thicknessFt: 1, damageFormula: "4d8", damageType: "bludgeoning", save: { ability: "strength", success: "half" }, blocksGases: true, blocksSmallFlyingCreaturesAndObjects: true, deflectsOrdinaryProjectiles: true, blocksGaseousForm: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "wish",
      type: "spell",
      name: "Wish",
      summary: "Level 9 conjuration spell that duplicates lower-level magic or reshapes reality at great risk.",
      data: { level: 9, school: "conjuration", action: "action", range: "self", classes: ["sorcerer", "wizard"], duration: "instantaneous", duplicatesSpellLevelMax: 8, ignoresSpellRequirementsWhenDuplicating: true, wishOptions: ["Object Creation", "Instant Health", "Resistance", "Spell Immunity", "Sudden Learning", "Roll Redo", "Reshape Reality"], objectValueLimitGp: 25000, objectMaxDimensionFt: 300, instantHealthTargetCount: 21, resistanceTargetCount: 10, spellImmunityTargetCount: 10, spellImmunityDurationHours: 8, canForceRecentReroll: true, nonDuplicationStress: { spellDamageFormula: "1d10 necrotic per spell level until Long Rest", strengthBecomes: 3, recoveryDaysFormula: "2d4", wishLossChancePercent: 33 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "word-of-recall",
      type: "spell",
      name: "Word of Recall",
      summary: "Level 6 conjuration spell that teleports a small group to a previously prepared sanctuary.",
      data: { level: 6, school: "conjuration", action: "action", range: "5 ft", classes: ["cleric"], duration: "instantaneous", teleports: true, targetCount: 6, targetMustBeWilling: true, destination: "prepared sanctuary", sanctuaryPreparedByCastingThere: true, noEffectWithoutPreparedSanctuary: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "zone-of-truth",
      type: "spell",
      name: "Zone of Truth",
      summary: "Level 2 enchantment spell that creates an area where failed targets cannot deliberately lie.",
      data: { level: 2, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "cleric", "paladin"], duration: "10 minutes", area: "15-foot-radius sphere", save: { ability: "charisma" }, condition: "cannot speak a deliberate lie", casterKnowsSaveResult: true, targetAwareOfSpell: true, canBeEvasiveWhileTruthful: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "bane",
      type: "spell",
      name: "Bane",
      summary: "Level 1 enchantment spell that penalizes attacks and saves for failed targets.",
      data: { level: 1, school: "enchantment", action: "action", range: "30 ft", classes: ["bard", "cleric", "warlock"], concentration: true, duration: "up to 1 minute", save: { ability: "charisma" }, targetCount: 3, penaltyFormula: "1d4", affectedRolls: ["attack", "save"], upcastTargets: { base: 3, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "bless",
      type: "spell",
      name: "Bless",
      summary: "Level 1 enchantment spell that adds a bonus die to allied attacks and saves.",
      data: { level: 1, school: "enchantment", action: "action", range: "30 ft", classes: ["cleric", "paladin"], concentration: true, duration: "up to 1 minute", targetCount: 3, bonusFormula: "1d4", affectedRolls: ["attack", "save"], upcastTargets: { base: 3, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "burning-hands",
      type: "spell",
      name: "Burning Hands",
      summary: "Level 1 evocation spell that projects fire in a cone and scales when upcast.",
      data: { level: 1, school: "evocation", action: "action", range: "self", damageFormula: "3d6", upcastFormula: "1d6", damageType: "fire", classes: ["sorcerer", "wizard"], area: "15-foot cone", save: { ability: "dexterity", success: "half" }, ignitesUnattendedObjects: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "chromatic-orb",
      type: "spell",
      name: "Chromatic Orb",
      summary: "Level 1 evocation spell that deals selectable elemental damage and scales when upcast.",
      data: { level: 1, school: "evocation", action: "action", range: "90 ft", damageFormula: "3d8", upcastFormula: "1d8", damageType: "choice", spellAttack: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "clairvoyance",
      type: "spell",
      name: "Clairvoyance",
      summary: "Level 3 divination spell that creates a remote invisible sensor for seeing or hearing.",
      data: { level: 3, school: "divination", action: "10 minutes", range: "1 mile", classes: ["bard", "cleric", "sorcerer", "wizard"], concentration: true, duration: "up to 10 minutes", materialCostGp: 100, sensor: "Invisible, intangible, invulnerable sensor", senseOptions: ["seeing", "hearing"], canSwitchSenseAsBonusAction: true, effects: ["create sensor in a familiar or obvious location", "sensor appears as a luminous orb to See Invisibility or Truesight"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "chill-touch",
      type: "spell",
      name: "Chill Touch",
      summary: "Necromancy cantrip that makes a melee spell attack, deals necrotic damage, and briefly prevents healing.",
      data: { level: 0, school: "necromancy", action: "action", range: "touch", damageFormula: "1d10", damageType: "necrotic", classes: ["sorcerer", "warlock", "wizard"], spellAttack: true, attackRange: "melee", preventsHealing: "until the end of your next turn", cantripScaling: structuredClone(DND_5E_SRD_CANTRIP_D10_SCALING), source: DND_5E_SRD_VERSION }
    },
    {
      id: "color-spray",
      type: "spell",
      name: "Color Spray",
      summary: "Level 1 illusion spell that can blind creatures in a cone until the next turn.",
      data: { level: 1, school: "illusion", action: "action", range: "self", classes: ["bard", "sorcerer", "wizard"], area: "15-foot cone", save: { ability: "constitution" }, condition: "Blinded", conditionDuration: "until the end of your next turn", source: DND_5E_SRD_VERSION }
    },
    {
      id: "command",
      type: "spell",
      name: "Command",
      summary: "Level 1 enchantment spell that forces one creature to follow a simple command.",
      data: { level: 1, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "cleric", "paladin"], save: { ability: "wisdom" }, commandOptions: ["Approach", "Drop", "Flee", "Grovel", "Halt"], upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "darkness",
      type: "spell",
      name: "Darkness",
      summary: "Level 2 evocation spell that fills a sphere or object emanation with magical darkness.",
      data: { level: 2, school: "evocation", action: "action", range: "60 ft", classes: ["sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 10 minutes", area: "15-foot-radius sphere or emanation", effects: ["Magical Darkness", "Darkvision cannot see through it", "dispels level 2 or lower magical light"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "counterspell",
      type: "spell",
      name: "Counterspell",
      summary: "Level 3 abjuration reaction spell that interrupts another creature's spellcasting.",
      data: { level: 3, school: "abjuration", action: "reaction", range: "60 ft", classes: ["sorcerer", "warlock", "wizard"], save: { ability: "constitution" }, trigger: "when you see a creature within 60 feet casting a spell with Verbal, Somatic, or Material components", interruptsSpell: true, wastedActionOnFailure: true, spellSlotNotExpendedOnFailure: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "dancing-lights",
      type: "spell",
      name: "Dancing Lights",
      summary: "Illusion cantrip that creates up to four magical lights while concentration lasts.",
      data: { level: 0, school: "illusion", action: "action", range: "120 ft", classes: ["bard", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", effects: ["create up to four torch-sized lights", "combine into one glowing Medium or smaller form", "move the lights up to 60 feet as a Bonus Action"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "detect-magic",
      type: "spell",
      name: "Detect Magic",
      summary: "Level 1 divination spell that reveals nearby magic and schools while concentration lasts.",
      data: { level: 1, school: "divination", action: "action", range: "self", classes: ["bard", "cleric", "druid", "paladin", "ranger", "sorcerer", "wizard"], concentration: true, duration: "up to 10 minutes", ritual: true, area: "30-foot emanation", effects: ["sense magic within range", "identify magic school on a visible creature or object"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "detect-thoughts",
      type: "spell",
      name: "Detect Thoughts",
      summary: "Level 2 divination spell that senses nearby thinking creatures and can probe a target's mind.",
      data: { level: 2, school: "divination", action: "action", range: "self", classes: ["bard", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", thoughtDetectionRangeFt: 30, save: { ability: "wisdom" }, blockedBy: ["1 foot of stone, dirt, or wood", "1 inch of metal", "thin sheet of lead"], effects: ["sense thoughts of creatures within 30 feet that know languages or are telepathic", "read surface thoughts of one creature within 30 feet", "probe deeper thoughts as a Magic action"], endsWhen: ["target succeeds on Wisdom save against deeper probe", "target wins Intelligence (Arcana) check against spell save DC"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "druidcraft",
      type: "spell",
      name: "Druidcraft",
      summary: "Transmutation cantrip for minor nature effects and sensory omens.",
      data: { level: 0, school: "transmutation", action: "action", range: "30 ft", classes: ["druid"], effects: ["Weather Sensor", "Bloom", "Sensory Effect", "Fire Play"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "dispel-magic",
      type: "spell",
      name: "Dispel Magic",
      summary: "Level 3 abjuration spell that ends ongoing spells on a target, with checks for higher-level spells.",
      data: { level: 3, school: "abjuration", action: "action", range: "120 ft", classes: ["bard", "cleric", "druid", "paladin", "ranger", "sorcerer", "warlock", "wizard"], dispelsSpellLevel: 3, spellcastingAbilityCheck: { dcFormula: "10+spell level", appliesAboveSpellLevel: 3 }, upcastDispelLevelEqualsSlot: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "faerie-fire",
      type: "spell",
      name: "Faerie Fire",
      summary: "Level 1 evocation spell that outlines creatures and objects to reveal them and aid attacks.",
      data: { level: 1, school: "evocation", action: "action", range: "60 ft", classes: ["bard", "druid"], concentration: true, duration: "up to 1 minute", area: "20-foot cube", save: { ability: "dexterity" }, effects: ["affected targets shed Dim Light", "Invisible affected targets become visible", "attack rolls against affected targets have advantage"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "false-life",
      type: "spell",
      name: "False Life",
      summary: "Level 1 necromancy spell that grants temporary hit points and scales when upcast.",
      data: { level: 1, school: "necromancy", action: "action", range: "self", healingFormula: "2d4+4", upcastFormula: "5", healing: "temporaryHitPoints", classes: ["sorcerer", "wizard"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "fear",
      type: "spell",
      name: "Fear",
      summary: "Level 3 illusion spell that frightens creatures in a cone, makes them drop held objects, and drives them away.",
      data: { level: 3, school: "illusion", action: "action", range: "self", classes: ["bard", "sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 minute", area: "30-foot cone", save: { ability: "wisdom" }, condition: "Frightened", effects: ["drop held objects", "Dash away by the safest route while frightened"], endsWhen: ["successful Wisdom save after ending turn out of line of sight"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "fireball",
      type: "spell",
      name: "Fireball",
      summary: "Level 3 evocation spell that explodes into a large fire blast and scales when upcast.",
      data: { level: 3, school: "evocation", action: "action", range: "150 ft", damageFormula: "8d6", upcastFormula: "1d6", damageType: "fire", classes: ["sorcerer", "wizard"], area: "20-foot-radius sphere", save: { ability: "dexterity", success: "half" }, ignitesUnattendedObjects: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "hellish-rebuke",
      type: "spell",
      name: "Hellish Rebuke",
      summary: "Level 1 Warlock reaction spell that burns a creature that damaged you and scales when upcast.",
      data: { level: 1, school: "evocation", action: "reaction", range: "60 ft", damageFormula: "2d10", upcastFormula: "1d10", damageType: "fire", classes: ["warlock"], save: { ability: "dexterity", success: "half" }, trigger: "when damaged by a creature you can see within 60 feet", source: DND_5E_SRD_VERSION }
    },
    {
      id: "fly",
      type: "spell",
      name: "Fly",
      summary: "Level 3 transmutation spell that grants a touched willing creature a fly speed and hover.",
      data: { level: 3, school: "transmutation", action: "action", range: "touch", classes: ["sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 10 minutes", flySpeedFt: 60, canHover: true, fallWhenEndsUnlessCanStop: true, upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "gaseous-form",
      type: "spell",
      name: "Gaseous Form",
      summary: "Level 3 transmutation spell that turns a willing creature into a misty cloud with limited actions.",
      data: { level: 3, school: "transmutation", action: "action", range: "touch", classes: ["sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 hour", flySpeedFt: 10, canHover: true, resistance: ["bludgeoning", "piercing", "slashing"], immunity: ["Prone"], advantageSavingThrows: ["strength", "dexterity", "constitution"], preventsAttacks: true, preventsSpellcasting: true, preventsSpeech: true, preventsObjectInteraction: true, canPassThroughNarrowOpenings: true, liquidsTreatedAsSolid: true, effects: ["target and worn or carried equipment become a misty cloud", "target can occupy another creature's space"], endsWhen: ["target drops to 0 Hit Points", "target uses a Magic action to end the spell"], upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "hold-person",
      type: "spell",
      name: "Hold Person",
      summary: "Level 2 enchantment spell that can paralyze a Humanoid and scales to more targets when upcast.",
      data: { level: 2, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "cleric", "druid", "sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "wisdom" }, condition: "Paralyzed", targetCreatureType: "Humanoid", upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "identify",
      type: "spell",
      name: "Identify",
      summary: "Level 1 divination ritual that reveals a touched magic object's properties or ongoing spells on a creature.",
      data: { level: 1, school: "divination", action: "1 minute or ritual", range: "touch", classes: ["bard", "wizard"], ritual: true, materialCostGp: 100, effects: ["learn magic item properties", "learn whether Attunement is required", "learn charges", "learn ongoing spells affecting the target", "learn the creating spell if any"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "longstrider",
      type: "spell",
      name: "Longstrider",
      summary: "Level 1 transmutation spell that increases a creature's Speed for 1 hour.",
      data: { level: 1, school: "transmutation", action: "action", range: "touch", classes: ["bard", "druid", "ranger", "wizard"], duration: "1 hour", effects: ["target's Speed increases by 10 feet"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "mage-armor",
      type: "spell",
      name: "Mage Armor",
      summary: "Level 1 abjuration spell that sets an unarmored willing creature's base AC to 13 plus Dexterity.",
      data: { level: 1, school: "abjuration", action: "action", range: "touch", classes: ["sorcerer", "wizard"], duration: "8 hours", baseArmorClass: 13, baseArmorClassAbility: "dexterity", requiresNoArmor: true, endsWhen: ["target dons armor"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "mending",
      type: "spell",
      name: "Mending",
      summary: "Transmutation cantrip that repairs a single break or tear in an object.",
      data: { level: 0, school: "transmutation", action: "1 minute", range: "touch", classes: ["bard", "cleric", "druid", "sorcerer", "wizard"], effects: ["repair one break or tear no larger than 1 foot in any dimension"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "minor-illusion",
      type: "spell",
      name: "Minor Illusion",
      summary: "Illusion cantrip that creates a sound or image for 1 minute.",
      data: { level: 0, school: "illusion", action: "action", range: "30 ft", classes: ["bard", "sorcerer", "warlock", "wizard"], duration: "1 minute", effects: ["create a sound", "create an image no larger than a 5-foot cube"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "misty-step",
      type: "spell",
      name: "Misty Step",
      summary: "Level 2 conjuration spell that teleports the caster up to 30 feet.",
      data: { level: 2, school: "conjuration", action: "bonus", range: "self", classes: ["sorcerer", "warlock", "wizard"], teleportsFt: 30, effects: ["teleport up to 30 feet to an unoccupied space you can see"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "pass-without-trace",
      type: "spell",
      name: "Pass without Trace",
      summary: "Level 2 abjuration spell that grants a large Stealth bonus to nearby chosen creatures.",
      data: { level: 2, school: "abjuration", action: "action", range: "self", classes: ["druid", "ranger"], concentration: true, duration: "up to 1 hour", area: "30-foot emanation", bonusFormula: "10", affectedRolls: ["stealth"], effects: ["chosen creatures gain a +10 bonus to Dexterity (Stealth) checks", "chosen creatures leave no tracks"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "prestidigitation",
      type: "spell",
      name: "Prestidigitation",
      summary: "Transmutation cantrip that creates minor magical effects.",
      data: { level: 0, school: "transmutation", action: "action", range: "10 ft", classes: ["bard", "sorcerer", "warlock", "wizard"], duration: "up to 1 hour", effects: ["Sensory Effect", "Fire Play", "Clean or Soil", "Minor Sensation", "Magic Mark", "Minor Creation"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "ice-knife",
      type: "spell",
      name: "Ice Knife",
      summary: "Level 1 conjuration spell with an initial piercing hit and a secondary cold burst.",
      data: { level: 1, school: "conjuration", action: "action", range: "60 ft", damageFormula: "1d10", damageType: "piercing", secondaryDamageFormula: "2d6", secondaryUpcastFormula: "1d6", secondaryDamageType: "cold", spellAttack: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "invisibility",
      type: "spell",
      name: "Invisibility",
      summary: "Level 2 illusion spell that gives a touched creature the Invisible condition until it attacks, deals damage, or casts a spell.",
      data: { level: 2, school: "illusion", action: "action", range: "touch", classes: ["bard", "sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 hour", condition: "Invisible", endsWhen: ["make an attack roll", "deal damage", "cast a spell"], upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "lesser-restoration",
      type: "spell",
      name: "Lesser Restoration",
      summary: "Level 2 abjuration spell that ends one major condition on a touched creature.",
      data: { level: 2, school: "abjuration", action: "bonus", range: "touch", classes: ["bard", "cleric", "druid", "paladin", "ranger"], conditionsEnded: ["Blinded", "Deafened", "Paralyzed", "Poisoned"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "lightning-bolt",
      type: "spell",
      name: "Lightning Bolt",
      summary: "Level 3 evocation spell that blasts lightning in a long line and scales when upcast.",
      data: { level: 3, school: "evocation", action: "action", range: "self", damageFormula: "8d6", upcastFormula: "1d6", damageType: "lightning", classes: ["sorcerer", "wizard"], area: "100-foot line, 5 feet wide", save: { ability: "dexterity", success: "half" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "ray-of-sickness",
      type: "spell",
      name: "Ray of Sickness",
      summary: "Level 1 necromancy spell that deals poison damage and scales when upcast.",
      data: { level: 1, school: "necromancy", action: "action", range: "60 ft", damageFormula: "2d8", upcastFormula: "1d8", damageType: "poison", spellAttack: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "poison-spray",
      type: "spell",
      name: "Poison Spray",
      summary: "Necromancy cantrip that makes a ranged spell attack and deals poison damage.",
      data: { level: 0, school: "necromancy", action: "action", range: "30 ft", damageFormula: "1d12", damageType: "poison", classes: ["druid", "sorcerer", "warlock", "wizard"], spellAttack: true, cantripScaling: structuredClone(DND_5E_SRD_CANTRIP_D12_SCALING), source: DND_5E_SRD_VERSION }
    },
    {
      id: "ray-of-enfeeblement",
      type: "spell",
      name: "Ray of Enfeeblement",
      summary: "Level 2 Warlock and Wizard necromancy spell that weakens a creature after a Constitution save.",
      data: { level: 2, school: "necromancy", action: "action", range: "60 ft", classes: ["warlock", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "constitution" }, effects: ["disadvantage on Strength-based D20 Tests on a failed save", "subtracts 1d8 from damage rolls on a failed save", "disadvantage on next attack roll until start of your next turn on a successful save"], endsWhen: ["successful Constitution save at end of turn"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "scorching-ray",
      type: "spell",
      name: "Scorching Ray",
      summary: "Level 2 evocation spell that hurls three fire rays as separate ranged spell attacks.",
      data: { level: 2, school: "evocation", action: "action", range: "120 ft", damageFormula: "2d6", damageType: "fire", classes: ["sorcerer", "wizard"], spellAttack: true, rayCount: 3, upcastRays: { base: 3, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "see-invisibility",
      type: "spell",
      name: "See Invisibility",
      summary: "Level 2 divination spell that lets the caster see Invisible creatures and into the Ethereal Plane.",
      data: { level: 2, school: "divination", action: "action", range: "self", classes: ["bard", "sorcerer", "wizard"], duration: "1 hour", effects: ["see creatures and objects that have the Invisible condition", "see into the Ethereal Plane"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "shatter",
      type: "spell",
      name: "Shatter",
      summary: "Level 2 evocation spell that erupts as thunder in a sphere and scales when upcast.",
      data: { level: 2, school: "evocation", action: "action", range: "60 ft", damageFormula: "3d8", upcastFormula: "1d8", damageType: "thunder", classes: ["bard", "sorcerer", "wizard"], area: "10-foot-radius sphere", save: { ability: "constitution", success: "half" }, constructSaveDisadvantage: true, damagesUnattendedObjects: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "silence",
      type: "spell",
      name: "Silence",
      summary: "Level 2 illusion ritual that creates a soundless sphere, deafening creatures inside and blocking verbal spellcasting.",
      data: { level: 2, school: "illusion", action: "action or ritual", range: "120 ft", classes: ["bard", "cleric", "ranger"], concentration: true, duration: "up to 10 minutes", ritual: true, area: "20-foot-radius sphere", condition: "Deafened", immunity: ["thunder"], blocksVerbalComponents: true, effects: ["no sound can be created within or pass through the area", "creatures entirely inside have the Deafened condition", "spellcasting with Verbal components is impossible there"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "stinking-cloud",
      type: "spell",
      name: "Stinking Cloud",
      summary: "Level 3 conjuration spell that creates a heavily obscured nauseating gas cloud that can poison creatures.",
      data: { level: 3, school: "conjuration", action: "action", range: "90 ft", classes: ["bard", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: "20-foot-radius sphere", save: { ability: "constitution" }, condition: "Poisoned", conditionDuration: "until the end of the current turn", obscurement: "Heavily Obscured", preventsActions: true, preventsBonusActions: true, dispersedByStrongWind: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "speak-with-animals",
      type: "spell",
      name: "Speak with Animals",
      summary: "Level 1 divination spell that lets the caster communicate with Beasts.",
      data: { level: 1, school: "divination", action: "action", range: "self", classes: ["bard", "druid", "ranger", "warlock"], duration: "10 minutes", ritual: true, effects: ["communicate with Beasts", "understand Beast responses"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "slow",
      type: "spell",
      name: "Slow",
      summary: "Level 3 transmutation spell that hinders up to six creatures in a large cube.",
      data: { level: 3, school: "transmutation", action: "action", range: "120 ft", classes: ["bard", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: "40-foot cube", targetCount: 6, save: { ability: "wisdom" }, speedMultiplier: 0.5, armorClassPenalty: 2, savingThrowPenalty: { ability: "dexterity", amount: 2 }, preventsReactions: true, actionOrBonusActionOnly: true, attackLimit: 1, somaticSpellFailureChancePercent: 25, endsWhen: ["successful Wisdom save at end of turn"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "thaumaturgy",
      type: "spell",
      name: "Thaumaturgy",
      summary: "Transmutation cantrip that creates a minor supernatural wonder.",
      data: { level: 0, school: "transmutation", action: "action", range: "30 ft", classes: ["cleric"], duration: "up to 1 minute", effects: ["Altered Eyes", "Booming Voice", "Fire Play", "Invisible Hand", "Phantom Sound", "Tremors"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "divine-smite",
      type: "spell",
      name: "Divine Smite",
      summary: "Level 1 Paladin evocation spell that adds radiant damage after a melee hit.",
      data: { level: 1, school: "evocation", action: "bonus", range: "self", damageFormula: "2d8", upcastFormula: "1d8", damageType: "radiant", trigger: "immediately after hitting a target with a Melee weapon or Unarmed Strike", creatureTypeBonus: { types: ["Fiend", "Undead"], formula: "1d8" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "hunters-mark",
      type: "spell",
      name: "Hunter's Mark",
      summary: "Level 1 Ranger divination spell that marks quarry and adds force damage on attack hits.",
      data: { level: 1, school: "divination", action: "bonus", range: "90 ft", damageFormula: "1d6", damageType: "force", concentration: true, duration: "up to 1 hour", trigger: "whenever you hit the marked target with an attack roll", upcastDuration: { level3: "up to 8 hours", level5: "up to 24 hours" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "spirit-guardians",
      type: "spell",
      name: "Spirit Guardians",
      summary: "Level 3 conjuration spell that surrounds the caster with damaging guardians that slow enemies.",
      data: { level: 3, school: "conjuration", action: "action", range: "self", damageFormula: "3d8", upcastFormula: "1d8", damageType: "radiant-or-necrotic", classes: ["cleric"], concentration: true, duration: "up to 10 minutes", area: "15-foot emanation", save: { ability: "wisdom", success: "half" }, speedMultiplier: 0.5, designateUnaffectedCreatures: true, oncePerTurnSave: true, trigger: "when the emanation enters a creature's space or a creature enters or ends its turn there", source: DND_5E_SRD_VERSION }
    },
    {
      id: "spiritual-weapon",
      type: "spell",
      name: "Spiritual Weapon",
      summary: "Level 2 evocation spell that creates a spectral weapon for repeated melee spell attacks.",
      data: { level: 2, school: "evocation", action: "bonus", range: "60 ft", damageFormula: "1d8+@spellcasting", upcastFormula: "1d8", damageType: "force", classes: ["cleric"], spellAttack: true, attackRange: "melee", concentration: true, duration: "up to 1 minute", summonedWeaponMoveFt: 20, source: DND_5E_SRD_VERSION }
    },
    {
      id: "suggestion",
      type: "spell",
      name: "Suggestion",
      summary: "Level 2 enchantment spell that charms one creature into following a reasonable suggested activity.",
      data: { level: 2, school: "enchantment", action: "action", range: "30 ft", classes: ["bard", "sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 8 hours", targetCount: 1, save: { ability: "wisdom" }, condition: "Charmed", targetMustHearAndUnderstand: true, suggestionLimit: "25 words", excludesObviouslyHarmfulSuggestion: true, endsWhen: ["caster or allies deal damage to target", "suggested activity completed"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "sorcerous-burst",
      type: "spell",
      name: "Sorcerous Burst",
      summary: "Sorcerer evocation cantrip that deals a selectable elemental damage type.",
      data: { level: 0, school: "evocation", action: "action", range: "120 ft", damageFormula: "1d8", damageType: "choice", damageTypes: ["acid", "cold", "fire", "lightning", "poison", "psychic", "thunder"], spellAttack: true, cantripScaling: structuredClone(DND_5E_SRD_CANTRIP_D8_SCALING), explodingDie: { die: "d8", maxExtraDice: "@spellcasting" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "eldritch-blast",
      type: "spell",
      name: "Eldritch Blast",
      summary: "Warlock evocation cantrip that deals force damage at long range.",
      data: { level: 0, school: "evocation", action: "action", range: "120 ft", damageFormula: "1d10", damageType: "force", classes: ["warlock"], spellAttack: true, cantripScaling: structuredClone(DND_5E_SRD_CANTRIP_D10_SCALING), beamCountScaling: { level1: 1, level5: 2, level11: 3, level17: 4 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "hex",
      type: "spell",
      name: "Hex",
      summary: "Level 1 Warlock enchantment spell that curses a target and adds necrotic damage on hits.",
      data: { level: 1, school: "enchantment", action: "bonus", range: "90 ft", damageFormula: "1d6", damageType: "necrotic", concentration: true, duration: "up to 1 hour", trigger: "whenever you hit the cursed target with an attack roll", upcastDuration: { level3: "up to 8 hours", level5: "up to 24 hours" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "dissonant-whispers",
      type: "spell",
      name: "Dissonant Whispers",
      summary: "Level 1 Bard enchantment spell that deals psychic damage and can force movement on a failed save.",
      data: { level: 1, school: "enchantment", action: "action", range: "60 ft", damageFormula: "3d6", upcastFormula: "1d6", damageType: "psychic", classes: ["bard"], save: { ability: "wisdom", success: "half" }, forcedMovement: "target must move away on a failed save", source: DND_5E_SRD_VERSION }
    },
    {
      id: "enhance-ability",
      type: "spell",
      name: "Enhance Ability",
      summary: "Level 2 transmutation spell that grants advantage on checks with a chosen ability and targets more creatures when upcast.",
      data: { level: 2, school: "transmutation", action: "action", range: "touch", classes: ["bard", "cleric", "druid", "ranger", "sorcerer", "wizard"], concentration: true, duration: "up to 1 hour", advantageAbilityChecks: ["strength", "dexterity", "intelligence", "wisdom", "charisma"], upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "enlarge-reduce",
      type: "spell",
      name: "Enlarge/Reduce",
      summary: "Level 2 transmutation spell that changes a creature or object's size and alters Strength tests and weapon damage.",
      data: { level: 2, school: "transmutation", action: "action", range: "30 ft", classes: ["bard", "druid", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "constitution" }, sizeChange: "increase or decrease one size category", advantageAbilityChecks: ["strength"], advantageSavingThrows: ["strength"], disadvantageAbilityChecks: ["strength"], disadvantageSavingThrows: ["strength"], damageBonusFormula: "1d4", damagePenaltyFormula: "1d4", effects: ["Enlarge gives advantage on Strength checks and saves", "Reduce gives disadvantage on Strength checks and saves", "weapon and unarmed strike damage changes by 1d4, minimum 1"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "enlargereduce",
      type: "spell",
      name: "Enlarge/Reduce",
      summary: "Level 2 transmutation spell that changes a creature or object's size and alters Strength tests and weapon damage.",
      data: { level: 2, school: "transmutation", action: "action", range: "30 ft", classes: ["bard", "druid", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "constitution" }, aliases: ["enlarge-reduce"], sizeChange: "increase or decrease one size category", advantageAbilityChecks: ["strength"], advantageSavingThrows: ["strength"], disadvantageAbilityChecks: ["strength"], disadvantageSavingThrows: ["strength"], damageBonusFormula: "1d4", damagePenaltyFormula: "1d4", effects: ["Enlarge gives advantage on Strength checks and saves", "Reduce gives disadvantage on Strength checks and saves", "weapon and unarmed strike damage changes by 1d4, minimum 1"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "dragons-breath",
      type: "spell",
      name: "Dragon's Breath",
      summary: "Level 2 transmutation spell that lets a touched creature exhale a chosen elemental cone.",
      data: { level: 2, school: "transmutation", action: "bonus", range: "touch", damageFormula: "3d6", upcastFormula: "1d6", damageType: "choice", damageTypes: ["acid", "cold", "fire", "lightning", "poison"], classes: ["sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", area: "15-foot cone", save: { ability: "dexterity", success: "half" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "mind-spike",
      type: "spell",
      name: "Mind Spike",
      summary: "Level 2 divination spell that deals psychic damage and tracks the target while concentration lasts.",
      data: { level: 2, school: "divination", action: "action", range: "120 ft", damageFormula: "3d8", upcastFormula: "1d8", damageType: "psychic", classes: ["sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 hour", save: { ability: "wisdom", success: "half" }, tracking: "reveals the target's location while concentration lasts", source: DND_5E_SRD_VERSION }
    },
    {
      id: "ensnaring-strike",
      type: "spell",
      name: "Ensnaring Strike",
      summary: "Level 1 Ranger conjuration spell that adds piercing damage and can restrain a weapon-hit target.",
      data: { level: 1, school: "conjuration", action: "bonus", range: "self", damageFormula: "1d6", upcastFormula: "1d6", damageType: "piercing", classes: ["ranger"], concentration: true, duration: "up to 1 minute", trigger: "after hitting a creature with a weapon", save: { ability: "strength" }, condition: "Restrained", source: DND_5E_SRD_VERSION }
    },
    {
      id: "starry-wisp",
      type: "spell",
      name: "Starry Wisp",
      summary: "Bard and Druid evocation cantrip that deals radiant damage and briefly lights the target.",
      data: { level: 0, school: "evocation", action: "action", range: "60 ft", damageFormula: "1d8", damageType: "radiant", classes: ["bard", "druid"], spellAttack: true, light: "dim light until the end of the target's next turn", cantripScaling: structuredClone(DND_5E_SRD_CANTRIP_D8_SCALING), source: DND_5E_SRD_VERSION }
    },
    {
      id: "guiding-bolt",
      type: "spell",
      name: "Guiding Bolt",
      summary: "Level 1 Cleric evocation spell that deals radiant damage and grants advantage on the next attack against the target.",
      data: { level: 1, school: "evocation", action: "action", range: "120 ft", damageFormula: "4d6", upcastFormula: "1d6", damageType: "radiant", classes: ["cleric"], spellAttack: true, duration: "1 round", nextAttackAdvantage: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "aura-of-life",
      type: "spell",
      name: "Aura of Life",
      summary: "Level 4 abjuration spell that protects nearby allies from necrotic harm and revives allies at 0 HP.",
      data: { level: 4, school: "abjuration", action: "action", range: "self", classes: ["cleric", "paladin"], concentration: true, duration: "up to 10 minutes", area: "30-foot emanation", resistance: ["necrotic"], preventsHitPointMaximumReduction: true, recurringHealingFormula: "1", recurringHealingTrigger: "ally with 0 HP starts its turn in the aura", source: DND_5E_SRD_VERSION }
    },
    {
      id: "haste",
      type: "spell",
      name: "Haste",
      summary: "Level 3 transmutation spell that speeds one willing creature and grants defensive and action benefits.",
      data: { level: 3, school: "transmutation", action: "action", range: "30 ft", classes: ["sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", speedMultiplier: 2, effectArmorClassBonus: 2, savingThrowAdvantage: ["dexterity"], additionalAction: { allowedActions: ["Attack (one attack only)", "Dash", "Disengage", "Hide", "Utilize"] }, endingPenalty: { condition: "Incapacitated", speedSetTo: 0, duration: "until the end of the target's next turn" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "hypnotic-pattern",
      type: "spell",
      name: "Hypnotic Pattern",
      summary: "Level 3 illusion spell that charms and incapacitates creatures in a cube until disturbed.",
      data: { level: 3, school: "illusion", action: "action", range: "120 ft", classes: ["bard", "sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 minute", area: "30-foot cube", save: { ability: "wisdom" }, condition: "Charmed", additionalConditions: ["Incapacitated"], speedSetTo: 0, endsWhen: ["affected creature takes damage", "another creature uses an action to shake the target out of its stupor"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "charm-monster",
      type: "spell",
      name: "Charm Monster",
      summary: "Level 4 enchantment spell that can charm a creature and scales by targeting more creatures.",
      data: { level: 4, school: "enchantment", action: "action", range: "30 ft", classes: ["bard", "druid", "sorcerer", "warlock", "wizard"], duration: "1 hour", save: { ability: "wisdom" }, condition: "Charmed", targetAttitude: "Friendly to caster", hostileTargetSaveAdvantage: true, endsWhenDamagedByCasterOrAllies: true, upcastTargets: { base: 1, perSlotAbove: 1 }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "elementalism",
      type: "spell",
      name: "Elementalism",
      summary: "Druid, Sorcerer, and Wizard transmutation cantrip for minor air, earth, fire, water, and shaping effects.",
      data: { level: 0, school: "transmutation", action: "action", range: "30 ft", classes: ["druid", "sorcerer", "wizard"], effects: ["Beckon Air", "Beckon Earth", "Beckon Fire", "Beckon Water", "Sculpt Element"], source: DND_5E_SRD_VERSION }
    },
    {
      id: "phantasmal-force",
      type: "spell",
      name: "Phantasmal Force",
      summary: "Level 2 illusion spell that creates a mind-bound phantasm that can deal psychic damage.",
      data: { level: 2, school: "illusion", action: "action", range: "60 ft", damageFormula: "2d8", damageType: "psychic", classes: ["bard", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "intelligence" }, area: "10-foot cube phantasm", inspectionCheck: { ability: "intelligence", skill: "investigation" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "magic-missile",
      type: "spell",
      name: "Magic Missile",
      summary: "Level 1 evocation spell that creates force darts and adds one dart per upcast slot level.",
      data: { level: 1, school: "evocation", action: "action", range: "120 ft", damageFormula: "3d4+3", upcastFormula: "1d4+1", damageType: "force", classes: ["sorcerer", "wizard"], dartCount: 3, upcastDarts: { base: 3, perSlotAbove: 1 }, automaticHit: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "mass-healing-word",
      type: "spell",
      name: "Mass Healing Word",
      summary: "Level 3 abjuration spell that heals several visible creatures at range.",
      data: { level: 3, school: "abjuration", action: "bonus", range: "60 ft", healingFormula: "2d4+@spellcasting", upcastFormula: "1d4", classes: ["bard", "cleric"], targetCount: 6, source: DND_5E_SRD_VERSION }
    },
    {
      id: "mass-cure-wounds",
      type: "spell",
      name: "Mass Cure Wounds",
      summary: "Level 5 abjuration spell that heals up to six creatures in a sphere at range.",
      data: { level: 5, school: "abjuration", action: "action", range: "60 ft", healingFormula: "5d8+@spellcasting", upcastFormula: "1d8", classes: ["bard", "cleric", "druid"], targetCount: 6, area: "30-foot-radius sphere", source: DND_5E_SRD_VERSION }
    },
    {
      id: "power-word-heal",
      type: "spell",
      name: "Power Word Heal",
      summary: "Level 9 enchantment spell that restores one creature to full HP and ends several debilitating conditions.",
      data: { level: 9, school: "enchantment", action: "action", range: "60 ft", classes: ["bard", "cleric"], healing: "all hit points", conditionsEnded: ["Charmed", "Frightened", "Paralyzed", "Poisoned", "Stunned"], proneReaction: "target can use its Reaction to stand if Prone", source: DND_5E_SRD_VERSION }
    },
    {
      id: "prayer-of-healing",
      type: "spell",
      name: "Prayer of Healing",
      summary: "Level 2 abjuration spell that grants Short Rest benefits and healing to several creatures.",
      data: { level: 2, school: "abjuration", action: "10 minutes", range: "30 ft", healingFormula: "2d8", upcastFormula: "1d8", classes: ["cleric", "paladin"], targetCount: 5, shortRestBenefit: true, repeatLimit: "once per creature per Long Rest", source: DND_5E_SRD_VERSION }
    },
    {
      id: "revivify",
      type: "spell",
      name: "Revivify",
      summary: "Level 3 necromancy spell that returns a recently dead creature to life with 1 HP.",
      data: { level: 3, school: "necromancy", action: "action", range: "touch", classes: ["cleric", "druid", "paladin", "ranger"], healing: "reviveWith1HitPoint", revivesDead: true, reviveWindow: "1 minute", reviveHitPoints: 1, consumedMaterialCostGp: 300, cannotReviveOldAge: true, doesNotRestoreMissingBodyParts: true, source: DND_5E_SRD_VERSION }
    },
    {
      id: "searing-smite",
      type: "spell",
      name: "Searing Smite",
      summary: "Level 1 Paladin evocation spell that adds fire damage after a melee hit and can keep burning the target.",
      data: { level: 1, school: "evocation", action: "bonus", range: "self", damageFormula: "1d6", upcastFormula: "1d6", damageType: "fire", classes: ["paladin"], duration: "1 minute", trigger: "immediately after hitting a target with a Melee weapon or Unarmed Strike", recurringDamageFormula: "1d6", recurringDamageType: "fire", recurringSave: { ability: "constitution", success: "ends" }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "summon-dragon",
      type: "spell",
      name: "Summon Dragon",
      summary: "Level 5 Wizard conjuration spell that summons a Draconic Spirit stat block scaling by slot level.",
      data: { level: 5, school: "conjuration", action: "action", range: "60 ft", classes: ["wizard"], concentration: true, duration: "up to 1 hour", summon: { statBlock: "Draconic Spirit", size: "Large", type: "Dragon", armorClassFormula: "14+@spellLevel", hitPointFormula: "50+10*(@spellLevel-5)", speeds: { walk: 30, fly: 60, swim: 30 }, resistances: ["acid", "cold", "fire", "lightning", "poison"], immunities: ["Charmed", "Frightened", "Poisoned"], rendFormula: "1d6+4+@spellLevel", breathWeaponFormula: "2d6", breathWeaponArea: "30-foot cone", breathWeaponSave: { ability: "dexterity", success: "half" }, multiattack: "half spell level rounded down Rend attacks plus Breath Weapon" }, controlledCreature: { profile: "dragon", kind: "summon", duration: { mode: "hours", amount: 1 }, concentration: true, initiative: { mode: "shared" }, command: { required: false, action: "none" }, actor: { name: "Draconic Spirit", type: "dragon", hp: { base: 50, perSlotAbove: 10, baseSlotLevel: 5 } } }, source: DND_5E_SRD_VERSION }
    },
    {
      id: "tsunami",
      type: "spell",
      name: "Tsunami",
      summary: "Level 8 Druid conjuration spell that creates a moving wall of water dealing bludgeoning damage.",
      data: { level: 8, school: "conjuration", action: "1 minute", range: "1 mile", damageFormula: "6d10", damageType: "bludgeoning", secondaryDamageFormula: "5d10", secondaryDamageType: "bludgeoning", classes: ["druid"], concentration: true, duration: "up to 6 rounds", area: "up to 300 feet long, 300 feet high, and 50 feet thick", save: { ability: "strength", success: "half" }, recurringDamageReduction: "secondary damage decreases by 1d10 on later rounds", source: DND_5E_SRD_VERSION }
    },
    {
      id: "thunderwave",
      type: "spell",
      name: "Thunderwave",
      summary: "Level 1 evocation spell that damages and pushes creatures in a cube originating from the caster.",
      data: { level: 1, school: "evocation", action: "action", range: "self", damageFormula: "2d8", upcastFormula: "1d8", damageType: "thunder", classes: ["bard", "druid", "sorcerer", "wizard"], area: "15-foot cube", save: { ability: "constitution", success: "half" }, pushFt: 10, audibleDistanceFt: 300, source: DND_5E_SRD_VERSION }
    },
    {
      id: "vitriolic-sphere",
      type: "spell",
      name: "Vitriolic Sphere",
      summary: "Level 4 evocation spell that bursts acid in an area and deals later acid damage after a failed save.",
      data: { level: 4, school: "evocation", action: "action", range: "150 ft", damageFormula: "10d4", upcastFormula: "2d4", damageType: "acid", secondaryDamageFormula: "5d4", secondaryDamageType: "acid", classes: ["sorcerer", "wizard"], area: "20-foot-radius sphere", save: { ability: "dexterity", success: "half initial damage only" }, delayedDamageTrigger: "end of target's next turn after failed save", source: DND_5E_SRD_VERSION }
    },
    {
      id: "web",
      type: "spell",
      name: "Web",
      summary: "Level 2 conjuration spell that fills a cube with sticky webs, restraining failed targets and burning when exposed to fire.",
      data: { level: 2, school: "conjuration", action: "action", range: "60 ft", classes: ["sorcerer", "wizard"], concentration: true, duration: "up to 1 hour", area: "20-foot cube", save: { ability: "dexterity" }, condition: "Restrained", terrain: "Difficult Terrain", obscurement: "Lightly Obscured", escapeCheck: { ability: "strength", skill: "athletics", dc: "spell save DC" }, secondaryDamageFormula: "2d4", secondaryDamageType: "fire", burningArea: "5-foot cube burns away in 1 round", source: DND_5E_SRD_VERSION }
    },
  ];
}
