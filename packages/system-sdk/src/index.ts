import type { Actor, ActorCalculationExplanation, CalculationSource, CalculationTerm, Combat, CompendiumCatalogEntry, CompendiumProvenance, Item, PermissionName, SystemCapability, SystemManifestData } from "@open-tabletop/api-contracts";
import type { Dnd5eSrdConcentrationCleanup, RulesResolutionActorUpdate } from "./dnd-resolution-types.js";
import { ownsConcentrationEffect } from "./dnd-concentration-effects.js";
import { buildDnd5eSrdIndex, DND_5E_SRD_COMPENDIUM_PROVENANCE } from "./dnd-compendium-catalog.js";
import { dnd5eSrdAdventuringGearCompendiumEntries, dnd5eSrdMagicItemCompendiumEntries, dnd5eSrdToolCompendiumEntries } from "./dnd-equipment-catalog.js";
import { dnd5eSrdEncounterThreat, dnd5eSrdEncounterThreats } from "./dnd-monster-catalog.js";
import { buildDnd5eSrdCalculationExplanation, type Dnd5eSrdCalculationFlagInput, type Dnd5eSrdRollCalculationInput, type Dnd5eSrdScalarCalculationInput } from "./dnd-calculation-explanations.js";
import {
  DND_5E_SRD_SUBCLASS_OPTIONS,
  dnd5eSrdFeatGrantAtClassLevel,
  dnd5eSrdSubclassFeatures,
  dnd5eSrdSubclassOption,
  dnd5eSrdCriticalDamageFormula,
  resolveDnd5eSrdDamageComponents,
  type Dnd5eSrdDamageComponent,
  type Dnd5eSrdDamageResolution,
  type Dnd5eSrdSubclassOption
} from "./dnd-rules-completion.js";
import { dnd5eSrdWizardRitualSpellAvailable } from "./dnd-spell-preparation.js";
import { applyDnd5eSrdDeathSaveRoll, dnd5eSrdDeathSaveChatSuffix, type Dnd5eSrdDeathSaveSummary } from "./dnd-combat-progression.js";
import { dnd5eSrdActorClassLevels, dnd5eSrdCharacterLevel, dnd5eSrdClassLevel, type Dnd5eSrdClassLevel } from "./dnd-class-levels.js";
import { dnd5eSrdExactMonsterInitiativeBonus, dnd5eSrdExactMonsterSaveBonus, dnd5eSrdExactMonsterSkillBonus } from "./dnd-monster-core-rolls.js";
import { applyDnd5eSrdStandardActionUse, consumeDnd5eSrdContinuation, dnd5eSrdActionKind, grantDnd5eSrdActionSurge, grantDnd5eSrdContinuations, type Dnd5eSrdTurnActionLedger } from "./dnd-action-economy.js";
import { dnd5eSrdAttackSourceContinuation, dnd5eSrdContinuationGrantForRoll, dnd5eSrdContinuationTrigger, dnd5eSrdGuardedContinuation, type Dnd5eSrdContinuationRollMetadata, type Dnd5eSrdRollEffectKind } from "./dnd-action-continuations.js";
import { resolveDnd5eSrdTacticalMind, type Dnd5eSrdTacticalMindCheck, type Dnd5eSrdTacticalMindOutcome } from "./dnd-tactical-mind.js";
import { dnd5eSrdD20AutomationFromSources, dnd5eSrdFeatureAdvantageRoll, dnd5eSrdFormulaD20Mode, type Dnd5eSrdD20Automation } from "./dnd-roll-mode.js";
import { DND_5E_SRD_ARMOR_CLASS_INTENT_KEY, DND_5E_SRD_ARMOR_CLASS_REVIEW_KEY, classifyDnd5eSrdStoredArmorClass, dnd5eSrdArmorClassOverrideIntent, dnd5eSrdArmorClassReview, dnd5eSrdArmorClassSheetData } from "./dnd-armor-class-intent.js";
import { dnd5eSrdActiveRageEffect, dnd5eSrdRageDamageBonus, dnd5eSrdRageDamageBonusForRoll, dnd5eSrdRageFeatureRolls, dnd5eSrdRagePreflight, endDnd5eSrdRage, resolveDnd5eSrdRageLifecycle } from "./dnd-rage-lifecycle.js";
import { dnd5eSrdActorHasWeaponMastery, dnd5eSrdNickExtraAttackRequested, dnd5eSrdWeaponMasteryChoiceCount, dnd5eSrdWeaponMasteryPreflight, dnd5eSrdWeaponMasteryRollModeSources, dnd5eSrdWeaponMasterySpeedPenalty, resolveDnd5eSrdWeaponMastery, type Dnd5eSrdWeaponMasteryResolution, type Dnd5eSrdWeaponMasteryUse } from "./dnd-weapon-mastery.js";
import { createDnd5eSrdDerivedStats } from "./dnd-derived-stats.js";
import { DND_5E_SRD_ABILITIES, DND_5E_SRD_STANDARD_ARRAY, dnd5eSrdValidateStandardArrayAssignment, previewDnd5eSrdStandardArrayAssignment, type Dnd5eSrdAbility } from "./dnd-standard-array.js";
import { dnd5eSrdSpellcastingClassProfile } from "./dnd-spell-grants.js";
import { normalizeDnd5eSrdCharacterImportFields } from "./dnd-character-import.js";
import { dnd5eSrdManagedEndTurnRepeatSaveSchedule } from "./dnd-advanced-mechanics.js";
import { dnd5eSrdActorIsDead, dnd5eSrdExhaustionDeathData, normalizeConditionRecords, type NormalizedConditionRecord } from "./dnd-condition-lifecycle.js";
import * as dndRollIds from "./dnd-roll-identifiers.js";
import * as dndStaticContent from "./dnd-static-content.js";
import { validateDeclarativeSystemManifest } from "./declarative-system.js";
export * from "./declarative-system.js";
export * from "./dnd-calculation-explanations.js";
export * from "./dnd-roll-identifiers.js";
export { DND_5E_SRD_SYSTEM_ID, DND_5E_SRD_VERSION, dnd5eSrdXpThresholds, dnd5eSrdMulticlassPrerequisites, dnd5eSrdAbilityScoreImprovementLevels } from "./dnd-static-content.js";
export * from "./dnd-validation-preview.js";
export * from "./dnd-effect-lifecycle.js";
export * from "./dnd-custom-content.js";
export * from "./dnd-monster-variants.js";
export * from "./dnd-inventory-commerce.js";
export * from "./dnd-controlled-creatures.js";
export * from "./dnd-advanced-mechanics.js";
export * from "./dnd-spell-preparation.js";
export * from "./dnd-rules-completion.js";
export * from "./dnd-combat-progression.js";
export * from "./dnd-downtime-and-situational.js";
export * from "./dnd-class-levels.js";
export * from "./dnd-monster-core-rolls.js";
export * from "./dnd-action-economy.js";
export * from "./dnd-action-continuations.js";
export * from "./dnd-tactical-mind.js";
export * from "./dnd-calculation-overrides.js";
export * from "./dnd-armor-class-intent.js";
export * from "./dnd-roll-mode.js";
export * from "./dnd-rage-lifecycle.js";
export * from "./dnd-weapon-mastery.js";
export * from "./dnd-derived-stats.js";
export * from "./dnd-standard-array.js";
export * from "./dnd-combat-vitals.js";
export * from "./dnd-spell-grants.js";
export * from "./dnd-legendary-actions.js";
export * from "./dnd-exploration-math.js";
export * from "./dnd-resolution-types.js";
export { migrateDnd5eSrdLegacyLegendaryActions } from "./dnd-monster-stat-blocks.js";
export { dnd5eSrdEncounterThreat, dnd5eSrdEncounterThreats, dnd5eSrdMonsterCatalog } from "./dnd-monster-catalog.js";
export { dnd5eSrdCompendiumProvenance } from "./dnd-compendium-catalog.js";
export type { Dnd5eSrdLegendaryActions, Dnd5eSrdMonsterAction, Dnd5eSrdMonsterStatBlock } from "./dnd-monster-stat-blocks.js";

const { DND_5E_SRD_DEATH_SAVE_ROLL_ID, DND_5E_SRD_CONCENTRATION_ROLL_ID, DND_5E_SRD_UNARMED_STRIKE_ROLL_ID, DND_5E_SRD_SECOND_WIND_ROLL_ID, DND_5E_SRD_ACTION_SURGE_ROLL_ID, DND_5E_SRD_TACTICAL_MIND_ROLL_ID, DND_5E_SRD_CHAMPION_CRITICAL_ROLL_ID, DND_5E_SRD_CHAMPION_REMARKABLE_ATHLETE_ROLL_ID, DND_5E_SRD_CHAMPION_HEROIC_WARRIOR_ROLL_ID, DND_5E_SRD_CHAMPION_SURVIVOR_ROLL_ID, DND_5E_SRD_RAGE_ROLL_ID, DND_5E_SRD_RAGE_DAMAGE_ROLL_ID, DND_5E_SRD_RECKLESS_ATTACK_ROLL_ID, DND_5E_SRD_BERSERKER_FRENZY_ROLL_ID, DND_5E_SRD_BERSERKER_MINDLESS_RAGE_ROLL_ID, DND_5E_SRD_BERSERKER_RETALIATION_ROLL_ID, DND_5E_SRD_BERSERKER_INTIMIDATING_PRESENCE_ROLL_ID, DND_5E_SRD_BARDIC_INSPIRATION_ROLL_ID, DND_5E_SRD_FONT_OF_INSPIRATION_ROLL_ID, DND_5E_SRD_LORE_CUTTING_WORDS_ROLL_ID, DND_5E_SRD_LORE_MAGICAL_DISCOVERIES_ROLL_ID, DND_5E_SRD_LORE_PEERLESS_SKILL_ROLL_ID, DND_5E_SRD_LAY_ON_HANDS_ROLL_ID, DND_5E_SRD_DIVINE_SMITE_ROLL_ID, DND_5E_SRD_FAITHFUL_STEED_ROLL_ID, DND_5E_SRD_DEVOTION_SACRED_WEAPON_ROLL_ID, DND_5E_SRD_DEVOTION_AURA_ROLL_ID, DND_5E_SRD_DEVOTION_SMITE_PROTECTION_ROLL_ID, DND_5E_SRD_DEVOTION_HOLY_NIMBUS_ROLL_ID, DND_5E_SRD_HUNTERS_MARK_DAMAGE_ROLL_ID, DND_5E_SRD_HUNTER_LORE_ROLL_ID, DND_5E_SRD_HUNTER_PREY_ROLL_ID, DND_5E_SRD_HUNTER_DEFENSIVE_TACTICS_ROLL_ID, DND_5E_SRD_HUNTER_SUPERIOR_PREY_ROLL_ID, DND_5E_SRD_HUNTER_SUPERIOR_DEFENSE_ROLL_ID, DND_5E_SRD_MARTIAL_ARTS_DAMAGE_ROLL_ID, DND_5E_SRD_FLURRY_OF_BLOWS_ROLL_ID, DND_5E_SRD_PATIENT_DEFENSE_ROLL_ID, DND_5E_SRD_STEP_OF_THE_WIND_ROLL_ID, DND_5E_SRD_UNCANNY_METABOLISM_ROLL_ID, DND_5E_SRD_DEFLECT_ATTACKS_DAMAGE_ROLL_ID, DND_5E_SRD_STUNNING_STRIKE_ROLL_ID, DND_5E_SRD_OPEN_HAND_TECHNIQUE_ROLL_ID, DND_5E_SRD_OPEN_HAND_WHOLENESS_ROLL_ID, DND_5E_SRD_OPEN_HAND_FLEET_STEP_ROLL_ID, DND_5E_SRD_OPEN_HAND_QUIVERING_PALM_ROLL_ID, DND_5E_SRD_INNATE_SORCERY_ROLL_ID, DND_5E_SRD_CONVERT_SPELL_SLOT_ROLL_ID, DND_5E_SRD_CREATE_SPELL_SLOT_ROLL_ID, DND_5E_SRD_METAMAGIC_EMPOWERED_ROLL_ID, DND_5E_SRD_METAMAGIC_QUICKENED_ROLL_ID, DND_5E_SRD_DRACONIC_RESILIENCE_ROLL_ID, DND_5E_SRD_DRACONIC_ELEMENTAL_AFFINITY_ROLL_ID, DND_5E_SRD_DRACONIC_WINGS_ROLL_ID, DND_5E_SRD_DRACONIC_COMPANION_ROLL_ID, DND_5E_SRD_EVOKER_POTENT_CANTRIP_ROLL_ID, DND_5E_SRD_EVOKER_SCULPT_SPELLS_ROLL_ID, DND_5E_SRD_EVOKER_EMPOWERED_EVOCATION_ROLL_ID, DND_5E_SRD_EVOKER_OVERCHANNEL_ROLL_ID, DND_5E_SRD_ELDRITCH_INVOCATIONS_ROLL_ID, DND_5E_SRD_MAGICAL_CUNNING_ROLL_ID, DND_5E_SRD_FIEND_DARK_BLESSING_ROLL_ID, DND_5E_SRD_FIEND_DARK_LUCK_ROLL_ID, DND_5E_SRD_FIEND_RESILIENCE_ROLL_ID, DND_5E_SRD_FIEND_HURL_THROUGH_HELL_ROLL_ID, DND_5E_SRD_WILD_SHAPE_ROLL_ID, DND_5E_SRD_WILD_COMPANION_ROLL_ID, DND_5E_SRD_WILD_RESURGENCE_WILD_SHAPE_ROLL_ID, DND_5E_SRD_WILD_RESURGENCE_SPELL_SLOT_ROLL_ID, DND_5E_SRD_MOON_CIRCLE_FORMS_ROLL_ID, DND_5E_SRD_MOON_IMPROVED_CIRCLE_FORMS_ROLL_ID, DND_5E_SRD_MOON_MOONLIGHT_STEP_ROLL_ID, DND_5E_SRD_MOON_LUNAR_FORM_ROLL_ID, DND_5E_SRD_DIVINE_SPARK_HEALING_ROLL_ID, DND_5E_SRD_DIVINE_SPARK_DAMAGE_ROLL_ID, DND_5E_SRD_TURN_UNDEAD_ROLL_ID, DND_5E_SRD_SEAR_UNDEAD_DAMAGE_ROLL_ID, DND_5E_SRD_LIFE_DISCIPLE_ROLL_ID, DND_5E_SRD_LIFE_PRESERVE_LIFE_ROLL_ID, DND_5E_SRD_LIFE_BLESSED_HEALER_ROLL_ID, DND_5E_SRD_LIFE_SUPREME_HEALING_ROLL_ID, DND_5E_SRD_SNEAK_ATTACK_DAMAGE_ROLL_ID, DND_5E_SRD_CUNNING_STRIKE_ROLL_ID, DND_5E_SRD_THIEF_FAST_HANDS_ROLL_ID, DND_5E_SRD_THIEF_SECOND_STORY_WORK_ROLL_ID, DND_5E_SRD_THIEF_SUPREME_SNEAK_ROLL_ID, DND_5E_SRD_THIEF_USE_MAGIC_DEVICE_ROLL_ID, DND_5E_SRD_THIEF_REFLEXES_ROLL_ID, DND_5E_SRD_DRAGONBORN_BREATH_WEAPON_ROLL_ID, DND_5E_SRD_DRACONIC_FLIGHT_ROLL_ID, DND_5E_SRD_DWARF_STONECUNNING_ROLL_ID, DND_5E_SRD_GOLIATH_GIANT_ANCESTRY_ROLL_ID, DND_5E_SRD_GOLIATH_LARGE_FORM_ROLL_ID, DND_5E_SRD_HUMAN_RESOURCEFUL_ROLL_ID, DND_5E_SRD_HUMAN_SKILLFUL_ROLL_ID, DND_5E_SRD_HUMAN_VERSATILE_ROLL_ID, DND_5E_SRD_ELF_ELVEN_LINEAGE_ROLL_ID, DND_5E_SRD_ELF_FEY_ANCESTRY_ROLL_ID, DND_5E_SRD_ELF_TRANCE_ROLL_ID, DND_5E_SRD_GNOME_GNOMISH_CUNNING_ROLL_ID, DND_5E_SRD_GNOME_LINEAGE_ROLL_ID, DND_5E_SRD_HALFLING_LUCK_ROLL_ID, DND_5E_SRD_HALFLING_BRAVE_ROLL_ID, DND_5E_SRD_HALFLING_NIMBLENESS_ROLL_ID, DND_5E_SRD_HALFLING_NATURALLY_STEALTHY_ROLL_ID, DND_5E_SRD_TIEFLING_FIENDISH_LEGACY_ROLL_ID, DND_5E_SRD_TIEFLING_OTHERWORLDLY_PRESENCE_ROLL_ID, DND_5E_SRD_ORC_ADRENALINE_RUSH_ROLL_ID, DND_5E_SRD_ORC_RELENTLESS_ENDURANCE_ROLL_ID } = dndRollIds;
const { DND_5E_SRD_RAGE_EXTEND_ROLL_ID, DND_5E_SRD_RAGE_END_ROLL_ID } = dndRollIds;
const { DND_5E_SRD_SYSTEM_ID, DND_5E_SRD_VERSION, DND_5E_SRD_CANTRIP_D6_SCALING, DND_5E_SRD_CANTRIP_D8_SCALING, DND_5E_SRD_CANTRIP_D10_SCALING, DND_5E_SRD_CANTRIP_D12_SCALING, dnd5eSrdXpThresholds, dnd5eSrdFullCasterClasses, dnd5eSrdHalfCasterClasses, dnd5eSrdMulticlassPrerequisites, dnd5eSrdMulticlassSlotTable, dnd5eSrdAbilityScoreImprovementLevels, DND_5E_SRD_CONDITION_ENTRIES, DND_5E_SRD_LEVEL_ONE_SPELL_CLASS_OVERRIDES, DND_5E_SRD_ENCOUNTER_XP_BUDGETS_BY_LEVEL, DND_5E_SRD_DAMAGE_TYPE_IDS, DND_5E_SRD_ATTUNEMENT_MODIFIER_KEYS } = dndStaticContent;

const {
  dnd5eSrdEquippedItemNumericBonus,
  dnd5eSrdCriticalHitsBecomeNormalHits,
  dnd5eSrdArmorClass,
  dnd5eSrdSpeed
} = createDnd5eSrdDerivedStats({
  classLevel: dnd5eSrdClassLevel,
  hasDraconicResilience: dnd5eSrdHasDraconicResilience,
  itemModifiersAreActive: dnd5eSrdItemModifiersAreActive,
  monkUnarmoredMovementBonus: dnd5eSrdMonkUnarmoredMovementBonus,
  conditionState: (actor) => {
    const conditions = normalizeConditionRecords(actor.data.conditions);
    return { effects: dnd5eSrdConditionEffects(conditions), exhaustionLevel: dnd5eSrdExhaustionLevel(conditions) };
  },
  weaponMasterySpeedPenalty: dnd5eSrdWeaponMasterySpeedPenalty
});
export { dnd5eSrdCriticalHitsBecomeNormalHits, dnd5eSrdArmorClass, dnd5eSrdSpeed };

export interface JsonSchema {
  $schema?: string;
  title?: string;
  type: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
}

export interface SystemManifest extends SystemManifestData {}
export const OPEN_TABLETOP_CORE_VERSION = "0.3.0";
const systemManifestPermissions = new Set<PermissionName>(["actor.read", "actor.updateOwned", "dice.roll", "chat.write"]);
const systemCapabilities = new Set<SystemCapability>([
  "data-model",
  "actor-sheet",
  "quick-rolls",
  "actions",
  "conditions",
  "advancement",
  "rest",
  "compendium",
  "character-templates",
  "character-import",
  "character-origins",
  "encounter-builder",
  "monster-builder"
]);
export class SystemManifestValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(issues.join("; "));
    this.name = "SystemManifestValidationError";
  }
}


export interface ActorSheetRegistration {
  systemId: string;
  actorType: string;
  componentId: string;
}

export interface DiceFormulaRegistration {
  systemId: string;
  id: string;
  label: string;
  formula: string;
}

export interface QuickRoll {
  id: string;
  label: string;
  formula: string;
  metadata?: Record<string, unknown> & {
    effectKind?: Dnd5eSrdRollEffectKind;
    continuation?: Dnd5eSrdContinuationRollMetadata;
  };
}

export interface CharacterTemplateItem {
  entryId: string;
  quantity?: number;
  data?: Record<string, unknown>;
}

export interface CharacterTemplate {
  id: string;
  systemId: string;
  name: string;
  summary: string;
  actorType: string;
  data: Record<string, unknown>;
  items: CharacterTemplateItem[];
}

export interface Dnd5eSrdCharacterBackground { id: string; name: string; abilityScores: string[]; feat: string; skillProficiencies: string[]; toolProficiencies: string[]; startingGp: number; source: typeof DND_5E_SRD_VERSION; }

export interface Dnd5eSrdCharacterSpecies { id: string; name: string; creatureType: "Humanoid"; size: string; speed: number; traits: string[]; senses?: string[]; source: typeof DND_5E_SRD_VERSION; }

export interface Dnd5eSrdDraconicAncestor { id: string; name: string; damageType: "acid" | "cold" | "fire" | "lightning" | "poison"; source: typeof DND_5E_SRD_VERSION; }

export interface Dnd5eSrdGiantAncestryChoice {
  id: string;
  name: string;
  giantType: string;
  activation: "bonus-action" | "on-hit" | "reaction";
  summary: string;
  teleportRangeFt?: number;
  damageFormula?: string;
  damageType?: "cold" | "fire" | "thunder";
  speedReductionFt?: number;
  condition?: "Prone";
  targetMaxSize?: "Large";
  damageReductionFormula?: string;
  damageReductionAbility?: "constitution";
  triggerRangeFt?: number;
  source: typeof DND_5E_SRD_VERSION;
}

export interface Dnd5eSrdClassSkillChoice { templateId: string; className: string; count: number; skillIds: string[]; source: typeof DND_5E_SRD_VERSION; }

export interface Dnd5eSrdLanguageOption { id: string; label: string; category: "standard" | "rare"; source: typeof DND_5E_SRD_VERSION; }

export interface Dnd5eSrdOriginLanguageChoice { count: number; fixedLanguageIds: string[]; languageIds: string[]; source: typeof DND_5E_SRD_VERSION; }

export interface Dnd5eSrdClassLanguageChoice { templateId: string; className: string; count: number; fixedLanguageIds: string[]; languageIds: string[]; source: typeof DND_5E_SRD_VERSION; }

export interface Dnd5eSrdEquipmentGrant { entryId: string; quantity?: number; data?: Record<string, unknown>; }

export interface Dnd5eSrdEquipmentChoice {
  id: string;
  label: string;
  count: 1;
  optionIds: string[];
  /** When present, the equipment must match an independently required proficiency choice. */
  matchSelection?: "class-tool-proficiency" | "background-tool-proficiency";
}

export interface Dnd5eSrdStartingEquipmentPackage { id: string; label: string; gp: number; grants: Dnd5eSrdEquipmentGrant[]; choices: Dnd5eSrdEquipmentChoice[]; }

export interface Dnd5eSrdToolProficiencyChoice { count: number; optionIds: string[]; }

export interface Dnd5eSrdClassStartingEquipment { templateId: string; className: string; packages: Dnd5eSrdStartingEquipmentPackage[]; toolProficiencyChoice: Dnd5eSrdToolProficiencyChoice; fixedToolProficiencyIds: string[]; source: typeof DND_5E_SRD_VERSION; sourcePage: number; sourcePdfPage: number; }

export interface Dnd5eSrdBackgroundStartingEquipment { backgroundId: string; backgroundName: string; packages: Dnd5eSrdStartingEquipmentPackage[]; toolProficiencyChoice: Dnd5eSrdToolProficiencyChoice; source: typeof DND_5E_SRD_VERSION; sourcePage: number; sourcePdfPage: number; }

export interface Dnd5eSrdWeaponMasteryOption { id: string; name: string; weaponCategory: "simple" | "martial"; weaponKind: "melee" | "ranged"; properties: string[]; mastery: string; source: typeof DND_5E_SRD_VERSION; sourcePage: 91; sourcePdfPage: 90; }

export interface Dnd5eSrdClassWeaponMasteryChoice { templateId: string; className: string; count: number; weaponIds: string[]; source: typeof DND_5E_SRD_VERSION; sourcePage: number; sourcePdfPage: number; }

export interface Dnd5eSrdSpellChoiceOption { id: string; name: string; level: 0 | 1; classes: string[]; ritual: boolean; source: typeof DND_5E_SRD_VERSION; }

export interface Dnd5eSrdClassSpellChoice { templateId: string; className: string; spellcastingAbility?: "intelligence" | "wisdom" | "charisma"; cantripCount: number; preparedSpellCount: number; spellbookSpellCount: number; cantripIds: string[]; levelOneSpellIds: string[]; alwaysPreparedSpellIds: string[]; slotPool: "none" | "spellcasting" | "pact-magic"; slotCount: number; slotRecovery: "none" | "long" | "short"; changeTiming: "none" | "long-rest" | "class-level"; source: typeof DND_5E_SRD_VERSION; sourcePage: number; sourcePdfPage: number; }

export interface Dnd5eSrdLevelOneClassFeatureChoice {
  templateId: string;
  field: "fightingStyle" | "divineOrder" | "primalOrder" | "rogueExpertiseChoices" | "eldritchInvocation";
  count: number;
  optionIds: string[];
  source: typeof DND_5E_SRD_VERSION;
  sourcePage: number;
  sourcePdfPage: number;
}

export interface Dnd5eSrdEldritchInvocationOption {
  id: string;
  name: string;
  minimumWarlockLevel: number;
  grantedSpellId?: string;
  pactTomeCantripCount?: number;
  pactTomeRitualCount?: number;
  summary: string;
  automation: "item" | "manual";
  source: typeof DND_5E_SRD_VERSION;
  sourcePage: number;
  sourcePdfPage: number;
}

export interface Dnd5eSrdOriginFeatOption {
  id: string;
  name: string;
  magicInitiateClass?: "cleric" | "druid" | "wizard";
  cantripCount?: 2;
  levelOneSpellCount?: 1;
  skilledProficiencyCount?: 3;
  source: typeof DND_5E_SRD_VERSION;
  sourcePage: 87;
  sourcePdfPage: 86;
}

export interface Dnd5eSrdSkilledProficiencyOption {
  id: string;
  label: string;
  category: "skill" | "tool";
  source: typeof DND_5E_SRD_VERSION;
}

export interface Dnd5eSrdCharacterOrigins {
  standardArray: { abilities: Dnd5eSrdAbility[]; values: number[] };
  backgrounds: Dnd5eSrdCharacterBackground[];
  species: Dnd5eSrdCharacterSpecies[];
  draconicAncestors: Dnd5eSrdDraconicAncestor[];
  giantAncestries: Dnd5eSrdGiantAncestryChoice[];
  classSkillChoices: Dnd5eSrdClassSkillChoice[];
  languages: Dnd5eSrdLanguageOption[];
  originLanguageChoice: Dnd5eSrdOriginLanguageChoice;
  classLanguageChoices: Dnd5eSrdClassLanguageChoice[];
  classStartingEquipment: Dnd5eSrdClassStartingEquipment[];
  backgroundStartingEquipment: Dnd5eSrdBackgroundStartingEquipment[];
  weaponMasteryOptions: Dnd5eSrdWeaponMasteryOption[];
  classWeaponMasteryChoices: Dnd5eSrdClassWeaponMasteryChoice[];
  spellOptions: Dnd5eSrdSpellChoiceOption[];
  classSpellChoices: Dnd5eSrdClassSpellChoice[];
  levelOneClassFeatureChoices: Dnd5eSrdLevelOneClassFeatureChoice[];
  fightingStyles: Array<{ id: string; name: string; summary: string; automation: "manual"; source: typeof DND_5E_SRD_VERSION; sourcePage: number; sourcePdfPage: number }>;
  divineOrders: Array<{ id: string; name: string; summary: string; automation: "manual"; source: typeof DND_5E_SRD_VERSION; sourcePage: 37; sourcePdfPage: 36 }>;
  primalOrders: Array<{ id: string; name: string; summary: string; automation: "manual"; source: typeof DND_5E_SRD_VERSION; sourcePage: 42; sourcePdfPage: 41 }>;
  eldritchInvocations: Dnd5eSrdEldritchInvocationOption[];
  originFeatOptions: Dnd5eSrdOriginFeatOption[];
  skilledProficiencyOptions: Dnd5eSrdSkilledProficiencyOption[];
  elfLineages: Array<{ id: string; name: string; cantrip: string; level3Spell: string; level5Spell: string }>;
  gnomeLineages: Array<{ id: string; name: string }>;
  tieflingLegacies: Array<{ id: string; name: string; resistance: string }>;
  highElfCantrips: string[];
  skills: Array<{ id: string; label: string; ability: string }>;
  originFeats: string[];
  spellcastingAbilities: string[];
}

export interface Dnd5eSrdCharacterOriginOptions {
  backgroundId?: string;
  speciesId?: string;
  /** Omitted only for legacy/template-default creation. */
  abilityScoreMethod?: "standard-array";
  /** Optional complete SRD standard-array assignment, before background increases. */
  standardArrayAssignment?: unknown;
  abilityScoreIncreases?: unknown;
  classSkillProficiencies?: string[];
  originLanguageChoices?: string[];
  classLanguageChoices?: string[];
  draconicAncestry?: string;
  giantAncestry?: string;
  skillProficiency?: string;
  originFeat?: string;
  elfLineage?: string;
  elfCantrip?: string;
  gnomeLineage?: string;
  tieflingLegacy?: string;
  speciesSpellcastingAbility?: string;
  classEquipmentPackageId?: string;
  backgroundEquipmentPackageId?: string;
  classEquipmentChoices?: Record<string, string>;
  backgroundEquipmentChoices?: Record<string, string>;
  classToolProficiencyChoices?: string[];
  backgroundToolProficiencyChoice?: string;
  weaponMasteryChoices?: string[];
  classCantripChoices?: string[];
  classPreparedSpellChoices?: string[];
  wizardSpellbookChoices?: string[];
  backgroundMagicInitiateCantrips?: string[];
  backgroundMagicInitiateSpell?: string;
  backgroundMagicInitiateAbility?: string;
  originFeatMagicInitiateCantrips?: string[];
  originFeatMagicInitiateSpell?: string;
  originFeatMagicInitiateAbility?: string;
  skilledProficiencyChoices?: string[];
  fightingStyle?: string;
  divineOrder?: string;
  primalOrder?: string;
  rogueExpertiseChoices?: string[];
  eldritchInvocation?: string;
  pactTomeCantripChoices?: string[];
  pactTomeRitualChoices?: string[];
}

export interface Dnd5eSrdCharacterOriginBuild {
  data: Record<string, unknown>;
  items: CharacterTemplateItem[];
  background: Dnd5eSrdCharacterBackground;
  species: Dnd5eSrdCharacterSpecies;
}

export interface Dnd5eSrdCharacterOriginPreview {
  ok: boolean;
  issues: Dnd5eSrdLevelOneCreationIssue[];
  proposedData?: Record<string, unknown>;
  proposedItems?: CharacterTemplateItem[];
  derived?: {
    abilityScores: Record<Dnd5eSrdAbility, number>;
    abilityModifiers: Record<Dnd5eSrdAbility, number>;
    savingThrows: Record<Dnd5eSrdAbility, number>;
    armorClass: number;
    hitPoints: { current: number; max: number };
    speed: number;
    proficiencyBonus: number;
  };
}

export const DND_5E_SRD_LEVEL_ONE_CREATION_MODE = "level-one-srd" as const;
export interface Dnd5eSrdLevelOneCreationIssue {
  code: string;
  field: keyof Dnd5eSrdCharacterOriginOptions | "templateId" | `standardArrayAssignment.${string}`;
  message: string;
}

export interface Dnd5eSrdLevelOneCreationValidation {
  ok: boolean;
  issues: Dnd5eSrdLevelOneCreationIssue[];
}

export interface CharacterImportInput {
  name?: unknown;
  data?: Record<string, unknown>;
  items?: unknown;
  conditions?: unknown;
}

export interface CharacterImportResult {
  systemId: string;
  actorType: string;
  name: string;
  data: Record<string, unknown>;
  items: CharacterTemplateItem[];
  warnings: string[];
}

export interface AdvancementOption {
  id: string;
  systemId: string;
  name: string;
  summary: string;
  nextValue: number;
}

export interface Dnd5eSrdAdvancementChoices {
  /** Optional rolled Hit Point Die result. Omit to use the class's fixed value. */
  hitPointRoll?: number;
  /** Required when the advanced class first reaches its subclass level. */
  subclassId?: string;
  /** Complete replacement selection when a class gains another Weapon Mastery choice. */
  weaponMasteryChoices?: string[];
}

export type SystemRestType = "short" | "long";

export interface Dnd5eSrdHitDieSpend {
  /** Required for multiclass characters so the correct pool is spent. */
  className?: string;
  /** The server-authoritative result of the selected Hit Point Die roll. */
  roll: number;
}

export type Dnd5eSrdHitDieSize = "d6" | "d8" | "d10" | "d12";

export interface SystemRestOptions {
  arcaneRecovery?: Record<string, number>;
  /** Explicit, ordered Hit Point Dice selected during a D&D Short Rest. */
  hitDice?: Dnd5eSrdHitDieSpend[];
}

export interface SystemRestResult {
  systemId: string;
  actorId: string;
  restType: SystemRestType;
  summary: string;
  recovered: Record<string, unknown>;
  removedConditions: AppliedCondition[];
  data: Record<string, unknown>;
}

export type SystemActionConsumptionType = "spellSlot" | "pactSlot" | "resource" | "strain" | "itemQuantity" | "composure";

export interface SystemActionConsumption {
  type: SystemActionConsumptionType;
  key: string;
  label: string;
  amount: number;
  remaining: number;
}
export interface SystemActionUseOptions {
  spellSlotLevel?: number;
  /** Spend the actor's independently tracked Pact Magic slot pool. */
  usePactSlot?: boolean;
  resourceAmount?: number;
  useFreeResource?: boolean;
  /** Cast an eligible Wizard spell from the spellbook using Ritual Adept. */
  ritualCast?: boolean;
  /** Marks a resolved damage roll as a critical hit, including the two failed Death Saves rider at 0 HP. */
  criticalHit?: boolean;
}

export interface SystemActionUseResult {
  systemId: string;
  actorId: string;
  rollId: string;
  slotLevel?: number;
  slotPool?: "spellSlots" | "pactSlots";
  ritualCast?: boolean;
  consumed: SystemActionConsumption[];
  data: Record<string, unknown>;
  items: Item[];
}

export type RulesResolutionCommitMode = "commit" | "preview";
export type RulesSaveOutcome = "success" | "failure";
export type RulesD20Mode = "normal" | "advantage" | "disadvantage";

export interface RulesResolutionTargetInput {
  actor: Actor;
  items?: Item[];
  saveOutcome?: RulesSaveOutcome;
  rollTotal?: number;
  naturalD20?: number;
  damageTaken?: number;
}

export interface RulesResolverOptions extends SystemActionUseOptions {
  consumeResources?: boolean;
  applyEffect?: boolean;
  commit?: boolean;
  /**
   * Synthetic external-effect previews may reuse the target as the resolution
   * actor even though that creature is not taking an action. In that narrow
   * case its Incapacitated/Unconscious action restrictions do not block damage.
   */
  ignoreSourceActionRestrictions?: boolean;
  effectChoice?: string;
  saveOutcomes?: Record<string, RulesSaveOutcome>;
  reactionUse?: boolean;
  sneakAttackEligible?: boolean;
  rechargeCheck?: number;
  /** Server-rolled outcome of the source actor's own targetless roll (commit path); drives the Death Saving Throw transition. */
  selfRollResult?: { total: number; naturalD20?: number };
  tacticalMindCheck?: Dnd5eSrdTacticalMindCheck;
  weaponMastery?: Dnd5eSrdWeaponMasteryUse;
  /** Exact server-issued predecessor ticket for a guarded damage continuation. */
  continuationId?: string;
}

export interface RulesResolutionRoll {
  rollId: string;
  label: string;
  baseFormula: string;
  formula: string;
  targetActorId?: string;
  d20Mode?: RulesD20Mode;
  advantageSources: string[];
  disadvantageSources: string[];
  saveOutcome?: RulesSaveOutcome;
}

export interface RulesResolutionConditionChange {
  actorId: string;
  operation: "apply" | "remove" | "startConcentration" | "replaceConcentration" | "breakConcentration" | "expire";
  conditionId?: string;
  conditionName?: string;
  duration?: string;
  durationRounds?: number;
  expiresAtRound?: number;
  repeatSave?: string;
  reason: string;
}

export interface RulesResolutionPendingSave {
  actorId: string;
  ability: string;
  dc?: number;
  reason: string;
  success?: unknown;
  requiredForCommit?: boolean;
  recurring?: boolean;
  timing?: string;
  conditionIds?: string[];
}

export interface RulesResolutionEffectResult {
  type: "damage" | "healing" | "condition" | "utility";
  targetActorId: string;
  targetActorName: string;
  pool?: string;
  amount?: number;
  before?: number | string[];
  after?: number | string[];
  max?: number;
  damageType?: string;
  damageTypes?: string[];
  effectChoice?: string;
  choiceKind?: RulesResolutionChoice["kind"];
  resistance?: string[];
  immunity?: string[];
  vulnerability?: string[];
  duration?: string;
  conditionId?: string;
  conditionName?: string;
  alreadyPresent?: boolean;
}

export interface RulesResolutionPendingReaction {
  actorId: string;
  reason: string;
  actionRollId?: string;
}

export interface RulesResolutionChoice {
  kind: "effect" | "damageType" | "resistance" | "manual";
  reason: string;
  options: string[];
}

export interface RulesResolutionBlocked {
  code: string;
  reason: string; supportStatus?: "automated" | "manual" | "unsupported";
}

export interface RulesResolutionAuditEvent {
  code: string;
  actorId: string;
  targetActorId?: string;
  rollId: string;
  message: string;
  data?: Record<string, unknown>;
}

export interface RulesActionResolutionResult {
  systemId: string;
  actorId: string;
  rollId: string;
  commitMode: RulesResolutionCommitMode;
  action: {
    label: string;
    kind: "action" | "bonusAction" | "reaction" | "free";
    metadata: Record<string, unknown>;
    ledger?: Dnd5eSrdTurnActionLedger;
  };
  rolls: RulesResolutionRoll[];
  resourceConsumption: SystemActionConsumption[];
  usage?: SystemActionUseResult;
  actorUpdates: RulesResolutionActorUpdate[];
  itemUpdates: Item[];
  effects: RulesResolutionEffectResult[];
  conditions: RulesResolutionConditionChange[];
  pendingSaves: RulesResolutionPendingSave[];
  pendingReactions: RulesResolutionPendingReaction[];
  warnings: string[];
  auditEvents: RulesResolutionAuditEvent[];
  blocked?: RulesResolutionBlocked;
  pendingChoice?: RulesResolutionChoice;
  manualResolutionRequired?: {
    reason: string; metadata: Record<string, unknown>;
    supportStatus?: "manual" | "unsupported";
  };
  attunement?: Dnd5eSrdAttunementState;
  concentrationCleanups?: Dnd5eSrdConcentrationCleanup[];
  /** Present when this resolution applied a Death Saving Throw state transition. */
  deathSave?: Dnd5eSrdDeathSaveSummary;
  tacticalMind?: Dnd5eSrdTacticalMindOutcome;
  weaponMastery?: Dnd5eSrdWeaponMasteryResolution;
}

export interface Dnd5eSrdActionResolutionInput {
  actor: Actor;
  items?: Item[];
  roll: QuickRoll;
  targets?: RulesResolutionTargetInput[];
  combat?: Combat;
  options?: RulesResolverOptions;
  now?: string;
}

export interface Dnd5eSrdConcentrationDamageResult {
  data: Record<string, unknown>;
  pendingSave?: RulesResolutionPendingSave;
  condition?: RulesResolutionConditionChange;
  auditEvent?: RulesResolutionAuditEvent;
  cleanup?: Dnd5eSrdConcentrationCleanup;
}

export interface Dnd5eSrdConcentrationCleanupResult {
  data: Record<string, unknown>;
  removedEffectIds: string[];
  removedConditionIds: string[];
}

export interface Dnd5eSrdAttunementState {
  limit: number;
  attunedItemIds: string[];
  activeAttunedItemIds: string[];
  inactiveAttunedItemIds: string[];
  overLimitBy: number;
  canAttuneMore: boolean;
  overrideReason?: string;
}

export interface Dnd5eSrdAttunementChangeOptions {
  /** Required to intentionally exceed the normal active-attunement limit. */
  overrideReason?: string;
  /** Records that Remove Curse or an equivalent table ruling broke a cursed attunement. */
  breakCurse?: boolean;
}

export interface Dnd5eSrdAttunementPrerequisiteResult {
  requirement?: string;
  supported: boolean;
  eligible: boolean;
  reason?: string;
}

export interface Dnd5eSrdEquipmentPurchaseResult {
  systemId: typeof DND_5E_SRD_SYSTEM_ID;
  actorId: string;
  entryId: string;
  quantity: number;
  unitCostGp: number;
  totalCostGp: number;
  currency: Record<string, number>;
  data: Record<string, unknown>;
  itemData: Record<string, unknown>;
}

export interface EncounterThreat {
  id: string;
  systemId: string;
  name: string;
  summary: string;
  role: string;
  budget: number;
  challengeRating?: string;
  data?: Record<string, unknown>;
}

export interface EncounterThreatSelection {
  id: string;
  count?: number;
}

export interface EncounterPlanThreat {
  id: string;
  name: string;
  role: string;
  count: number;
  budgetEach: number;
  budgetTotal: number;
  challengeRating?: string;
  data?: Record<string, unknown>;
}

export interface EncounterPlan {
  systemId: string;
  partyRating: number;
  threatBudget: number;
  difficulty: "trivial" | "easy" | "standard" | "hard" | "deadly";
  difficultyBudgets?: {
    easy: number;
    standard: number;
    hard: number;
  };
  summary: string;
  threats: EncounterPlanThreat[];
}

export type GenericFantasyCompendiumType = "item" | "spell" | "condition";
export type StellarFrontiersCompendiumType = "gear" | "talent" | "condition";
export type MysticNoirCompendiumType = "clue" | "ritual" | "condition";
export type RulesCompendiumType = GenericFantasyCompendiumType | StellarFrontiersCompendiumType | MysticNoirCompendiumType;

export interface RulesCompendiumEntry extends CompendiumCatalogEntry {
  type: RulesCompendiumType;
}

export interface GenericFantasyCompendiumEntry extends RulesCompendiumEntry {
  type: GenericFantasyCompendiumType;
}

export interface StellarFrontiersCompendiumEntry extends RulesCompendiumEntry {
  type: StellarFrontiersCompendiumType;
}

export interface MysticNoirCompendiumEntry extends RulesCompendiumEntry {
  type: MysticNoirCompendiumType;
}

function bundledExampleCompendiumProvenance(systemId: string, sourceName: string): CompendiumProvenance {
  return {
    sourceKind: "bundled",
    sourceName,
    sourceVersion: "0.1.0",
    contentVersion: "0.1.0",
    systemId,
    systemVersion: "0.1.0",
    rulesVersion: `${sourceName} 0.1.0`,
    license: {
      name: "MIT",
      usage: "open",
      attribution: "Open Tabletop Engine example system content."
    }
  };
}

const GENERIC_FANTASY_COMPENDIUM_PROVENANCE = bundledExampleCompendiumProvenance("generic-fantasy", "Generic Fantasy");
const STELLAR_FRONTIERS_COMPENDIUM_PROVENANCE = bundledExampleCompendiumProvenance("stellar-frontiers", "Stellar Frontiers");
const MYSTIC_NOIR_COMPENDIUM_PROVENANCE = bundledExampleCompendiumProvenance("mystic-noir", "Mystic Noir");

function withCompendiumProvenance<T extends RulesCompendiumEntry>(
  entries: Array<Omit<T, "provenance"> | T>,
  provenance: CompendiumProvenance
): T[] {
  return entries.map((entry) => ({
    ...entry,
    provenance: { ...provenance, license: { ...provenance.license } }
  } as T));
}

export interface AppliedCondition {
  id: string;
  name: string;
  summary: string;
  appliedAt?: string;
  level?: number;
}

export interface Dnd5eSrdConditionApplyOptions {
  level?: unknown;
  items?: Item[];
  /** Explicit table override for immunity; preserved by the caller's audit record. */
  overrideReason?: string;
}

export interface GenericFantasySheet {
  actorId: string;
  summary: string;
  data: Record<string, unknown>;
  quickRolls: QuickRoll[];
  conditions: AppliedCondition[];
  inventory: Item[];
  spells: Item[];
}

export interface StellarFrontiersSheet extends GenericFantasySheet {
  strain?: { current?: number; max?: number };
  talents: Item[];
}

export interface MysticNoirSheet extends GenericFantasySheet {
  composure?: { current?: number; max?: number };
  clues: Item[];
  rituals: Item[];
}

export interface SystemRegistry {
  manifests: SystemManifest[];
  actorSheets: ActorSheetRegistration[];
  diceFormulas: DiceFormulaRegistration[];
}

export function createSystemRegistry(): SystemRegistry {
  return { manifests: [], actorSheets: [], diceFormulas: [] };
}

export function registerSystem(registry: SystemRegistry, manifest: SystemManifest): SystemRegistry {
  validateSystemManifest(manifest);
  if (registry.manifests.some((item) => item.id === manifest.id)) throw new Error(`System id is already registered: ${manifest.id}`);
  if (registry.manifests.some((item) => item.name.toLocaleLowerCase() === manifest.name.toLocaleLowerCase())) throw new Error(`System name is already registered: ${manifest.name}`);
  return { ...registry, manifests: [...registry.manifests, manifest] };
}

export function registerActorSheet(registry: SystemRegistry, sheet: ActorSheetRegistration): SystemRegistry {
  return { ...registry, actorSheets: [...registry.actorSheets, sheet] };
}

export function registerDiceFormula(registry: SystemRegistry, formula: DiceFormulaRegistration): SystemRegistry {
  return { ...registry, diceFormulas: [...registry.diceFormulas, formula] };
}

export function validateSystemManifest(manifest: SystemManifest, options: { coreVersion?: string } = {}): void {
  const issues: string[] = [];
  if (!manifest || typeof manifest !== "object") {
    throw new SystemManifestValidationError(["System manifest must be an object"]);
  }
  const declarative = Object.prototype.hasOwnProperty.call(manifest, "definition");
  if (declarative) {
    const errors = validateDeclarativeSystemManifest(manifest);
    if (errors.length) throw new SystemManifestValidationError(errors.map((issue) => `${JSON.stringify(issue.path)}: ${issue.message}`));
  }
  const manifestKeys = new Set(["id", "name", "version", "compatibleCore", "entrypoints", "schemas", "permissions", "capabilities", "definition"]);
  const unknownManifestKeys = Object.keys(manifest).filter((key) => !manifestKeys.has(key));
  if (unknownManifestKeys.length) issues.push(`System manifest contains unknown fields: ${unknownManifestKeys.join(", ")}`);
  if (typeof manifest.id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.id) || manifest.id.length > 64) issues.push("System manifest id must be a lowercase kebab-case identifier of 64 characters or fewer");
  if (typeof manifest.name !== "string" || !manifest.name.trim() || manifest.name.trim().length > 120) issues.push("System manifest name must contain 1 to 120 characters");
  if (typeof manifest.version !== "string" || !parseSystemSemver(manifest.version)) issues.push("System manifest version must be a semantic version such as 1.0.0");
  if (typeof manifest.compatibleCore !== "string" || !manifest.compatibleCore.trim()) issues.push("System manifest requires a compatible core version range");
  else if (!systemCoreCompatibility(manifest.compatibleCore, options.coreVersion ?? OPEN_TABLETOP_CORE_VERSION).valid) issues.push("System manifest compatible core version range is invalid");
  else if (!systemCoreCompatibility(manifest.compatibleCore, options.coreVersion ?? OPEN_TABLETOP_CORE_VERSION).satisfied) issues.push(`System manifest is incompatible with OpenTabletop core ${options.coreVersion ?? OPEN_TABLETOP_CORE_VERSION}`);
  if (!manifest.entrypoints || typeof manifest.entrypoints !== "object" || Array.isArray(manifest.entrypoints)) {
    issues.push("System manifest requires entrypoints");
  } else {
    for (const [kind, path] of Object.entries(manifest.entrypoints)) {
      if (kind !== "client" && kind !== "server") issues.push(`Unknown system entrypoint: ${kind}`);
      if (path !== undefined && !safeSystemManifestPath(path)) issues.push(`System ${kind} entrypoint must be a safe relative package path`);
    }
  }
  if (!declarative) {
    if (!manifest.schemas || typeof manifest.schemas !== "object" || Array.isArray(manifest.schemas) || typeof manifest.schemas.actor !== "string" || !manifest.schemas.actor.trim() || typeof manifest.schemas.item !== "string" || !manifest.schemas.item.trim()) {
      issues.push("System manifest requires actor and item schemas");
    } else {
      const unknownSchemaKeys = Object.keys(manifest.schemas).filter((key) => key !== "actor" && key !== "item");
      if (unknownSchemaKeys.length) issues.push(`System manifest schemas contain unknown fields: ${unknownSchemaKeys.join(", ")}`);
      if (!safeSystemManifestPath(manifest.schemas.actor) || !safeSystemManifestPath(manifest.schemas.item)) issues.push("System actor and item schemas must use safe relative package paths");
    }
  }
  if (!Array.isArray(manifest.permissions) || manifest.permissions.some((permission) => typeof permission !== "string" || !permission)) {
    issues.push("System manifest permissions must be an array of permission names");
  } else {
    const invalidPermissions = manifest.permissions.filter((permission) => !systemManifestPermissions.has(permission));
    if (invalidPermissions.length) issues.push(`System manifest requests unsupported permissions: ${[...new Set(invalidPermissions)].join(", ")}`);
    if (new Set(manifest.permissions).size !== manifest.permissions.length) issues.push("System manifest permissions must not contain duplicates");
  }
  if (!Array.isArray(manifest.capabilities) || manifest.capabilities.length === 0) issues.push("System manifest capabilities must be a non-empty array");
  else {
    const invalidCapabilities = manifest.capabilities.filter((capability) => !systemCapabilities.has(capability));
    if (invalidCapabilities.length) issues.push(`System manifest declares unknown capabilities: ${[...new Set(invalidCapabilities)].join(", ")}`);
    if (new Set(manifest.capabilities).size !== manifest.capabilities.length) issues.push("System manifest capabilities must not contain duplicates");
  }
  if (issues.length) throw new SystemManifestValidationError(issues);
}

export function systemCoreCompatibility(range: string, coreVersion = OPEN_TABLETOP_CORE_VERSION): { valid: boolean; satisfied: boolean } {
  if (typeof range !== "string" || range.length > 512) return { valid: false, satisfied: false };
  const current = parseSystemSemver(coreVersion);
  if (!current || !range.trim() || range.includes("||")) return { valid: false, satisfied: false };
  const comparators = range.trim().split(/\s+/);
  let valid = true;
  const satisfied = comparators.map((comparator) => {
    if (comparator === "*" || comparator.toLowerCase() === "x") return true;
    const match = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(comparator);
    if (!match) {
      valid = false;
      return false;
    }
    const target = parseSystemSemver(match[2]!);
    if (!target) {
      valid = false;
      return false;
    }
    const operator = match[1] ?? "=";
    const comparison = compareSystemSemver(current, target);
    if (operator === ">=") return comparison >= 0;
    if (operator === "<=") return comparison <= 0;
    if (operator === ">") return comparison > 0;
    if (operator === "<") return comparison < 0;
    if (operator === "~") return comparison >= 0 && current.major === target.major && current.minor === target.minor;
    if (operator === "^") {
      if (target.major > 0n) return comparison >= 0 && current.major === target.major;
      if (target.minor > 0n) return comparison >= 0 && current.major === 0n && current.minor === target.minor;
      return comparison >= 0 && current.major === 0n && current.minor === 0n && current.patch === target.patch;
    }
    return comparison === 0;
  }).every(Boolean);
  return { valid, satisfied: valid && satisfied };
}

function safeSystemManifestPath(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim() || value.length > 512 || value.includes("\\")) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return false;
  const segments = value.split("/");
  return !segments.includes("..") && (value.startsWith("./") || value.startsWith("/systems/") || !value.startsWith("/"));
}

interface ParsedSystemSemver {
  major: bigint;
  minor: bigint;
  patch: bigint;
  prerelease: string[];
}

function parseSystemSemver(value: string): ParsedSystemSemver | undefined {
  if (value.length > 256) return undefined;
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(value.trim());
  if (!match) return undefined;
  const prerelease = match[4]?.split(".") ?? [];
  if (prerelease.some((identifier) => /^\d+$/.test(identifier) && identifier.length > 1 && identifier.startsWith("0"))) return undefined;
  return { major: BigInt(match[1]!), minor: BigInt(match[2]!), patch: BigInt(match[3]!), prerelease };
}

function compareSystemSemver(left: ParsedSystemSemver, right: ParsedSystemSemver): number {
  for (const key of ["major", "minor", "patch"] as const) {
    if (left[key] < right[key]) return -1;
    if (left[key] > right[key]) return 1;
  }
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0;
  if (left.prerelease.length === 0) return 1;
  if (right.prerelease.length === 0) return -1;
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const leftIdentifier = left.prerelease[index];
    const rightIdentifier = right.prerelease[index];
    if (leftIdentifier === undefined) return -1;
    if (rightIdentifier === undefined) return 1;
    const leftNumeric = /^\d+$/.test(leftIdentifier);
    const rightNumeric = /^\d+$/.test(rightIdentifier);
    if (leftNumeric && rightNumeric) {
      const leftNumber = BigInt(leftIdentifier);
      const rightNumber = BigInt(rightIdentifier);
      if (leftNumber < rightNumber) return -1;
      if (leftNumber > rightNumber) return 1;
      continue;
    }
    if (leftNumeric) return -1;
    if (rightNumeric) return 1;
    if (leftIdentifier < rightIdentifier) return -1;
    if (leftIdentifier > rightIdentifier) return 1;
  }
  return 0;
}

export function summarizeActor(actor: Actor): string {
  const hp = actor.data.hp as { current?: number; max?: number } | undefined;
  return `${actor.name}${hp ? ` (${hp.current ?? "?"}/${hp.max ?? "?"} HP)` : ""}`;
}

export function summarizeItem(item: Item): string {
  return `${item.name} [${item.type}]`;
}

export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

function formatSignedNumber(value: number): string {
  return value >= 0 ? `+${value}` : String(value);
}

function appendFormulaBonus(formula: string, bonus: number): string {
  return `${formula}${formatSignedNumber(bonus)}`;
}

function appendFormulaTerm(formula: string, term: string): string {
  return term.startsWith("-") ? `${formula}${term}` : `${formula}+${term}`;
}

function slugId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "action";
}

function itemBelongsToActor(actor: Actor, item: Item): boolean {
  return item.actorId === actor.id;
}

export function genericFantasyAbilityCheck(actor: Actor, ability: string): QuickRoll {
  const modifier = genericFantasyAttributeModifier(actor, ability);
  const label = `${ability.charAt(0).toUpperCase()}${ability.slice(1)} Check`;
  const conditions = genericFantasyActorConditions(actor);
  const d20 = conditions.some((condition) => condition.id === "poisoned") ? "2d20kl1" : "1d20";
  const bonus = conditions.some((condition) => condition.id === "blessed") ? "+1d4" : "";
  return {
    id: `ability-${ability}`,
    label,
    formula: `${d20}${formatSignedNumber(modifier)}${bonus}`
  };
}

function genericFantasyActionMetadata(data: Record<string, unknown>, actionType: string, ability?: string): Record<string, unknown> | undefined {
  const metadata: Record<string, unknown> = { actionType };
  if (ability) metadata.ability = ability;
  let hasActionMetadata = false;
  const resourceCost = recordValue(data.resourceCost);
  const resource = stringValue(resourceCost.resource);
  const amount = Math.floor(numericValue(resourceCost.amount, 0));
  if (resource && amount > 0) {
    metadata.resourceCost = { resource, amount };
    hasActionMetadata = true;
  }
  const clearsCondition = stringValue(data.clearsCondition);
  if (clearsCondition) {
    metadata.clearsCondition = clearsCondition;
    hasActionMetadata = true;
  }
  const appliesCondition = stringValue(data.appliesCondition);
  if (appliesCondition) {
    metadata.appliesCondition = appliesCondition;
    hasActionMetadata = true;
  }
  if (booleanValue(data.consumable)) {
    metadata.consumable = true;
    hasActionMetadata = true;
  }
  const tags = normalizeStringArray(data.tags);
  if (tags.length > 0) {
    metadata.tags = tags;
    hasActionMetadata = true;
  }
  return hasActionMetadata ? metadata : undefined;
}

export function genericFantasyActionRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  return items.filter((item) => itemBelongsToActor(actor, item)).flatMap((item) => {
    const data = recordValue(item.data);
    const rolls: QuickRoll[] = [];
    const prefix = item.type === "spell" ? "spell" : "item";
    const continuationFamily = `${prefix}:${item.id}`;
    const damage = stringValue(data.damage);
    const ability = stringValue(data.ability);
    if (damage && ability) {
      const damageBonus = numericValue(data.damageBonus, 0);
      const metadata = { ...genericFantasyActionMetadata(data, "damage", ability), effectKind: "damage" as const, sourceItemId: item.id, sourceItemType: item.type, continuation: { role: "primary" as const, family: continuationFamily } };
      rolls.push({
        id: `${prefix}-${item.id}-damage`,
        label: `${item.name} Damage`,
        formula: appendFormulaBonus(damage, genericFantasyAttributeModifier(actor, ability) + damageBonus),
        metadata
      });
    }
    const damageFormula = stringValue(data.damageFormula);
    if (damageFormula) {
      const metadata = { ...genericFantasyActionMetadata(data, "damage"), effectKind: "damage" as const, sourceItemId: item.id, sourceItemType: item.type, continuation: { role: "primary" as const, family: continuationFamily } };
      rolls.push({
        id: `${prefix}-${item.id}-damage`,
        label: `${item.name} Damage`,
        formula: genericFantasyDamageFormula(actor, data),
        metadata
      });
    }
    const secondaryDamageFormula = stringValue(data.secondaryDamageFormula);
    if (secondaryDamageFormula) {
      const metadata = { ...genericFantasyActionMetadata(data, "secondary-damage"), effectKind: "damage" as const, sourceItemId: item.id, sourceItemType: item.type, continuation: { role: "secondary" as const, family: continuationFamily } };
      rolls.push({
        id: `${prefix}-${item.id}-secondary-damage`,
        label: `${item.name} Secondary Damage`,
        formula: genericFantasyDamageFormula(actor, data, undefined, "secondaryDamageFormula", "secondaryUpcastFormula"),
        metadata
      });
    }
    const versatileDamage = stringValue(data.versatileDamage);
    if (versatileDamage && ability) {
      const damageBonus = numericValue(data.damageBonus, 0);
      const metadata = { ...genericFantasyActionMetadata(data, "versatile-damage", ability), effectKind: "damage" as const, sourceItemId: item.id, sourceItemType: item.type, continuation: { role: "versatile" as const, family: continuationFamily } };
      rolls.push({
        id: `${prefix}-${item.id}-versatile-damage`,
        label: `${item.name} Versatile Damage`,
        formula: appendFormulaBonus(versatileDamage, genericFantasyAttributeModifier(actor, ability) + damageBonus),
        metadata
      });
    }
    const healingFormula = stringValue(data.healingFormula);
    if (healingFormula) {
      const metadata = { ...genericFantasyActionMetadata(data, "healing"), effectKind: "healing" as const, sourceItemId: item.id, sourceItemType: item.type, continuation: { role: "primary" as const, family: continuationFamily } };
      rolls.push({
        id: `${prefix}-${item.id}-healing`,
        label: `${item.name} Healing`,
        formula: genericFantasyHealingFormula(actor, data),
        metadata
      });
    }
    const saveDcAbility = stringValue(data.saveDcAbility);
    const effectFormula = stringValue(data.effectFormula);
    if (saveDcAbility && effectFormula) {
      const metadata = genericFantasyActionMetadata(data, "effect", saveDcAbility);
      rolls.push({
        id: `${prefix}-${item.id}-effect`,
        label: `${item.name} Effect`,
        formula: appendFormulaBonus(effectFormula, genericFantasyAttributeModifier(actor, saveDcAbility)),
        ...(metadata ? { metadata } : {})
      });
    }
    return rolls;
  });
}

export function genericFantasyQuickRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  const attributes = actor.data.attributes as Record<string, number> | undefined;
  return [
    ...Object.keys(attributes ?? { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 }).map((ability) =>
      genericFantasyAbilityCheck(actor, ability)
    ),
    ...genericFantasyActionRolls(actor, items)
  ];
}

export function dnd5eSrdQuickRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  const abilities = dnd5eSrdAbilityKeys();
  return [
    ...abilities.map((ability) => dnd5eSrdAbilityCheck(actor, ability)),
    ...abilities.map((ability) => dnd5eSrdSavingThrow(actor, ability, items)),
    dnd5eSrdInitiativeRoll(actor),
    ...dnd5eSrdCoreCombatRolls(actor, items),
    ...dnd5eSrdSkills().map((skill) => dnd5eSrdSkillCheck(actor, skill.id)),
    ...dnd5eSrdToolProficiencies(actor, "toolProficiencies").map((toolId) => dnd5eSrdToolCheck(actor, toolId)),
    ...dnd5eSrdClassFeatureRolls(actor),
    ...dnd5eSrdSpeciesTraitRolls(actor),
    ...dnd5eSrdMonsterActionRolls(actor),
    ...dnd5eSrdActionRolls(actor, items)
  ];
}

function dnd5eSrdTypedFeatureContinuations(rolls: QuickRoll[], role: "feature" | "species"): QuickRoll[] {
  return rolls.map((roll) => {
    const metadata = recordValue(roll.metadata);
    const activation = stringValue(metadata.activation)?.toLowerCase();
    if (activation !== "on-hit" && activation !== "follow-up") return roll;
    const existing = recordValue(metadata.continuation);
    return {
      ...roll,
      metadata: {
        ...metadata,
        continuation: {
          ...existing,
          role,
          activation,
          ...(metadata.oncePerTurn === true ? { oncePerTurn: true } : {}),
          ...(metadata.requiresSneakAttackEligibility === true ? { requiresSneakAttackEligibility: true } : {})
        }
      }
    };
  });
}

export function dnd5eSrdClassFeatureRolls(actor: Actor): QuickRoll[] {
  const rolls: QuickRoll[] = [];
  if (dnd5eSrdHasSecondWind(actor)) {
    const metadata = { action: "Bonus Action", ...(dnd5eSrdHasTacticalShift(actor) ? { tacticalShift: { movementFt: dnd5eSrdTacticalShiftMovement(actor), opportunityAttacks: false } } : {}) };
    rolls.push(
      {
        id: DND_5E_SRD_SECOND_WIND_ROLL_ID,
        label: "Second Wind Healing",
        formula: dnd5eSrdSecondWindFormula(actor),
        metadata
      }
    );
  }
  if (dnd5eSrdHasActionSurge(actor)) {
    rolls.push(
      {
        id: DND_5E_SRD_ACTION_SURGE_ROLL_ID,
        label: "Action Surge",
        formula: "0"
      }
    );
  }
  if (dnd5eSrdHasTacticalMind(actor)) {
    rolls.push(
      {
        id: DND_5E_SRD_TACTICAL_MIND_ROLL_ID,
        label: "Tactical Mind Bonus",
        formula: "1d10",
        metadata: { activation: "free" }
      }
    );
  }
  if (dnd5eSrdHasChampionCritical(actor)) {
    rolls.push({
      id: DND_5E_SRD_CHAMPION_CRITICAL_ROLL_ID,
      label: dnd5eSrdChampionCriticalLabel(actor),
      formula: "0",
      metadata: dnd5eSrdChampionCriticalMetadata(actor)
    });
  }
  if (dnd5eSrdHasChampionRemarkableAthlete(actor)) {
    rolls.push({
      id: DND_5E_SRD_CHAMPION_REMARKABLE_ATHLETE_ROLL_ID,
      label: "Remarkable Athlete",
      formula: "0",
      metadata: dnd5eSrdChampionRemarkableAthleteMetadata(actor)
    });
  }
  if (dnd5eSrdHasChampionHeroicWarrior(actor)) {
    rolls.push({
      id: DND_5E_SRD_CHAMPION_HEROIC_WARRIOR_ROLL_ID,
      label: "Heroic Warrior",
      formula: "0",
      metadata: dnd5eSrdChampionHeroicWarriorMetadata()
    });
  }
  if (dnd5eSrdHasChampionSurvivor(actor)) {
    rolls.push({
      id: DND_5E_SRD_CHAMPION_SURVIVOR_ROLL_ID,
      label: "Survivor Rally",
      formula: dnd5eSrdChampionSurvivorFormula(actor),
      metadata: dnd5eSrdChampionSurvivorMetadata(actor)
    });
  }
  if (dnd5eSrdHasRage(actor)) {
    rolls.push(...dnd5eSrdRageFeatureRolls(actor));
  }
  if (dnd5eSrdHasRecklessAttack(actor)) {
    rolls.push({
      id: DND_5E_SRD_RECKLESS_ATTACK_ROLL_ID,
      label: "Reckless Attack",
      formula: "0",
      metadata: {
        trigger: "first attack roll on your turn",
        advantage: { attacksUsing: "Strength", until: "start of your next turn" },
        drawback: "attack rolls against you have Advantage during that time"
      }
    });
  }
  if (dnd5eSrdHasBerserkerFrenzy(actor)) {
    rolls.push({
      id: DND_5E_SRD_BERSERKER_FRENZY_ROLL_ID,
      label: "Berserker Frenzy Damage",
      formula: dnd5eSrdBerserkerFrenzyFormula(actor),
      metadata: dnd5eSrdBerserkerFrenzyMetadata(actor)
    });
  }
  if (dnd5eSrdHasBerserkerMindlessRage(actor)) {
    rolls.push({
      id: DND_5E_SRD_BERSERKER_MINDLESS_RAGE_ROLL_ID,
      label: "Mindless Rage",
      formula: "0",
      metadata: dnd5eSrdBerserkerMindlessRageMetadata()
    });
  }
  if (dnd5eSrdHasBerserkerRetaliation(actor)) {
    rolls.push({
      id: DND_5E_SRD_BERSERKER_RETALIATION_ROLL_ID,
      label: "Retaliation",
      formula: "0",
      metadata: dnd5eSrdBerserkerRetaliationMetadata()
    });
  }
  if (dnd5eSrdHasBerserkerIntimidatingPresence(actor)) {
    rolls.push({
      id: DND_5E_SRD_BERSERKER_INTIMIDATING_PRESENCE_ROLL_ID,
      label: "Intimidating Presence",
      formula: "0",
      metadata: dnd5eSrdBerserkerIntimidatingPresenceMetadata(actor)
    });
  }
  if (dnd5eSrdHasBardicInspiration(actor)) {
    rolls.push({
      id: DND_5E_SRD_BARDIC_INSPIRATION_ROLL_ID,
      label: "Bardic Inspiration",
      formula: dnd5eSrdBardicInspirationFormula(actor),
      metadata: dnd5eSrdBardicInspirationMetadata(actor)
    });
  }
  if (dnd5eSrdHasFontOfInspiration(actor)) {
    rolls.push({
      id: DND_5E_SRD_FONT_OF_INSPIRATION_ROLL_ID,
      label: "Font of Inspiration",
      formula: "0",
      metadata: { activation: "free", trigger: "expend a spell slot to regain one Bardic Inspiration use", resource: "bardicInspiration" }
    });
  }
  if (dnd5eSrdHasLoreCuttingWords(actor)) {
    rolls.push({
      id: DND_5E_SRD_LORE_CUTTING_WORDS_ROLL_ID,
      label: "Cutting Words",
      formula: dnd5eSrdBardicInspirationFormula(actor),
      metadata: dnd5eSrdLoreCuttingWordsMetadata(actor)
    });
  }
  if (dnd5eSrdHasLoreMagicalDiscoveries(actor)) {
    rolls.push({
      id: DND_5E_SRD_LORE_MAGICAL_DISCOVERIES_ROLL_ID,
      label: "Magical Discoveries",
      formula: "0",
      metadata: dnd5eSrdLoreMagicalDiscoveriesMetadata(actor)
    });
  }
  if (dnd5eSrdHasLorePeerlessSkill(actor)) {
    rolls.push({
      id: DND_5E_SRD_LORE_PEERLESS_SKILL_ROLL_ID,
      label: "Peerless Skill",
      formula: dnd5eSrdBardicInspirationFormula(actor),
      metadata: dnd5eSrdLorePeerlessSkillMetadata(actor)
    });
  }
  if (dnd5eSrdHasLayOnHands(actor)) {
    rolls.push({
      id: DND_5E_SRD_LAY_ON_HANDS_ROLL_ID,
      label: "Lay On Hands Healing",
      formula: dnd5eSrdLayOnHandsFormula(actor),
      metadata: dnd5eSrdLayOnHandsMetadata(actor)
    });
  }
  if (dnd5eSrdHasPaladinsSmite(actor)) {
    rolls.push({
      id: DND_5E_SRD_DIVINE_SMITE_ROLL_ID,
      label: "Divine Smite Damage",
      formula: dnd5eSrdDivineSmiteFormula(actor),
      metadata: dnd5eSrdDivineSmiteMetadata(actor)
    });
  }
  if (dnd5eSrdHasFaithfulSteed(actor)) {
    rolls.push({
      id: DND_5E_SRD_FAITHFUL_STEED_ROLL_ID,
      label: "Faithful Steed",
      formula: "0",
      metadata: { resource: "faithfulSteed", action: "Magic", spell: "Find Steed", freeCasting: true, recovery: "long", slotLevel: 2, controlledCreature: { kind: "persistent_companion", duration: { mode: "persistent" }, concentration: false, initiative: { mode: "shared" }, command: { required: false, action: "none" }, actor: { name: "Otherworldly Steed", type: "celestial", hp: { base: 5, perSlotAbove: 10, baseSlotLevel: 0 } } } }
    });
  }
  if (dnd5eSrdHasDevotionSacredWeapon(actor)) {
    rolls.push({
      id: DND_5E_SRD_DEVOTION_SACRED_WEAPON_ROLL_ID,
      label: "Sacred Weapon",
      formula: "0",
      metadata: dnd5eSrdDevotionSacredWeaponMetadata(actor)
    });
  }
  if (dnd5eSrdHasDevotionAura(actor)) {
    rolls.push({
      id: DND_5E_SRD_DEVOTION_AURA_ROLL_ID,
      label: "Aura of Devotion",
      formula: "0",
      metadata: dnd5eSrdDevotionAuraMetadata()
    });
  }
  if (dnd5eSrdHasDevotionSmiteProtection(actor)) {
    rolls.push({
      id: DND_5E_SRD_DEVOTION_SMITE_PROTECTION_ROLL_ID,
      label: "Smite of Protection",
      formula: "0",
      metadata: dnd5eSrdDevotionSmiteProtectionMetadata()
    });
  }
  if (dnd5eSrdHasDevotionHolyNimbus(actor)) {
    rolls.push({
      id: DND_5E_SRD_DEVOTION_HOLY_NIMBUS_ROLL_ID,
      label: "Holy Nimbus Radiant Damage",
      formula: dnd5eSrdDevotionHolyNimbusFormula(actor),
      metadata: dnd5eSrdDevotionHolyNimbusMetadata(actor)
    });
  }
  if (dnd5eSrdHasHuntersMark(actor)) {
    rolls.push({
      id: DND_5E_SRD_HUNTERS_MARK_DAMAGE_ROLL_ID,
      label: "Hunter's Mark Damage",
      formula: dnd5eSrdHuntersMarkFormula(actor),
      metadata: dnd5eSrdHuntersMarkMetadata(actor)
    });
  }
  if (dnd5eSrdHasHunterLore(actor)) {
    rolls.push({
      id: DND_5E_SRD_HUNTER_LORE_ROLL_ID,
      label: "Hunter's Lore",
      formula: "0",
      metadata: dnd5eSrdHunterLoreMetadata(actor)
    });
  }
  if (dnd5eSrdHasHunterPrey(actor)) {
    rolls.push({
      id: DND_5E_SRD_HUNTER_PREY_ROLL_ID,
      label: "Hunter's Prey",
      formula: "1d8",
      metadata: dnd5eSrdHunterPreyMetadata()
    });
  }
  if (dnd5eSrdHasHunterDefensiveTactics(actor)) {
    rolls.push({
      id: DND_5E_SRD_HUNTER_DEFENSIVE_TACTICS_ROLL_ID,
      label: "Defensive Tactics",
      formula: "0",
      metadata: dnd5eSrdHunterDefensiveTacticsMetadata()
    });
  }
  if (dnd5eSrdHasHunterSuperiorPrey(actor)) {
    rolls.push({
      id: DND_5E_SRD_HUNTER_SUPERIOR_PREY_ROLL_ID,
      label: "Superior Hunter's Prey",
      formula: dnd5eSrdHuntersMarkFormula(actor),
      metadata: dnd5eSrdHunterSuperiorPreyMetadata(actor)
    });
  }
  if (dnd5eSrdHasHunterSuperiorDefense(actor)) {
    rolls.push({
      id: DND_5E_SRD_HUNTER_SUPERIOR_DEFENSE_ROLL_ID,
      label: "Superior Hunter's Defense",
      formula: "0",
      metadata: dnd5eSrdHunterSuperiorDefenseMetadata()
    });
  }
  if (dnd5eSrdHasMartialArts(actor)) {
    rolls.push({
      id: DND_5E_SRD_MARTIAL_ARTS_DAMAGE_ROLL_ID,
      label: "Martial Arts Damage",
      formula: dnd5eSrdMartialArtsFormula(actor),
      metadata: dnd5eSrdMartialArtsMetadata(actor)
    });
  }
  if (dnd5eSrdHasMonkFocus(actor)) {
    rolls.push(
      {
        id: DND_5E_SRD_FLURRY_OF_BLOWS_ROLL_ID,
        label: "Flurry of Blows",
        formula: "0",
        metadata: dnd5eSrdFlurryOfBlowsMetadata(actor)
      },
      {
        id: DND_5E_SRD_PATIENT_DEFENSE_ROLL_ID,
        label: "Patient Defense",
        formula: "0",
        metadata: dnd5eSrdPatientDefenseMetadata(actor)
      },
      {
        id: DND_5E_SRD_STEP_OF_THE_WIND_ROLL_ID,
        label: "Step of the Wind",
        formula: "0",
        metadata: dnd5eSrdStepOfTheWindMetadata(actor)
      },
      {
        id: DND_5E_SRD_UNCANNY_METABOLISM_ROLL_ID,
        label: "Uncanny Metabolism Healing",
        formula: dnd5eSrdUncannyMetabolismFormula(actor),
        metadata: dnd5eSrdUncannyMetabolismMetadata(actor)
      }
    );
  }
  if (dnd5eSrdHasDeflectAttacks(actor)) {
    rolls.push({
      id: DND_5E_SRD_DEFLECT_ATTACKS_DAMAGE_ROLL_ID,
      label: "Deflect Attacks Damage",
      formula: dnd5eSrdDeflectAttacksDamageFormula(actor),
      metadata: dnd5eSrdDeflectAttacksMetadata(actor)
    });
  }
  if (dnd5eSrdHasStunningStrike(actor)) {
    rolls.push({
      id: DND_5E_SRD_STUNNING_STRIKE_ROLL_ID,
      label: "Stunning Strike",
      formula: "0",
      metadata: dnd5eSrdStunningStrikeMetadata(actor)
    });
  }
  if (dnd5eSrdHasOpenHandTechnique(actor)) {
    rolls.push({
      id: DND_5E_SRD_OPEN_HAND_TECHNIQUE_ROLL_ID,
      label: "Open Hand Technique",
      formula: "0",
      metadata: dnd5eSrdOpenHandTechniqueMetadata(actor)
    });
  }
  if (dnd5eSrdHasOpenHandWholeness(actor)) {
    rolls.push({
      id: DND_5E_SRD_OPEN_HAND_WHOLENESS_ROLL_ID,
      label: "Wholeness of Body",
      formula: dnd5eSrdOpenHandWholenessFormula(actor),
      metadata: dnd5eSrdOpenHandWholenessMetadata(actor)
    });
  }
  if (dnd5eSrdHasOpenHandFleetStep(actor)) {
    rolls.push({
      id: DND_5E_SRD_OPEN_HAND_FLEET_STEP_ROLL_ID,
      label: "Fleet Step",
      formula: "0",
      metadata: dnd5eSrdOpenHandFleetStepMetadata()
    });
  }
  if (dnd5eSrdHasOpenHandQuiveringPalm(actor)) {
    rolls.push({
      id: DND_5E_SRD_OPEN_HAND_QUIVERING_PALM_ROLL_ID,
      label: "Quivering Palm Damage",
      formula: "10d12",
      metadata: dnd5eSrdOpenHandQuiveringPalmMetadata(actor)
    });
  }
  if (dnd5eSrdHasInnateSorcery(actor)) {
    rolls.push({
      id: DND_5E_SRD_INNATE_SORCERY_ROLL_ID,
      label: "Innate Sorcery",
      formula: "0",
      metadata: dnd5eSrdInnateSorceryMetadata(actor)
    });
  }
  if (dnd5eSrdHasFontOfMagic(actor)) {
    rolls.push(
      {
        id: DND_5E_SRD_CONVERT_SPELL_SLOT_ROLL_ID,
        label: "Convert Spell Slot",
        formula: "0",
        metadata: dnd5eSrdConvertSpellSlotMetadata(actor)
      },
      {
        id: DND_5E_SRD_CREATE_SPELL_SLOT_ROLL_ID,
        label: "Create Spell Slot",
        formula: "0",
        metadata: dnd5eSrdCreateSpellSlotMetadata(actor)
      }
    );
  }
  if (dnd5eSrdHasMetamagic(actor)) {
    rolls.push(
      {
        id: DND_5E_SRD_METAMAGIC_EMPOWERED_ROLL_ID,
        label: "Metamagic: Empowered Spell",
        formula: "0",
        metadata: dnd5eSrdMetamagicEmpoweredMetadata(actor)
      },
      {
        id: DND_5E_SRD_METAMAGIC_QUICKENED_ROLL_ID,
        label: "Metamagic: Quickened Spell",
        formula: "0",
        metadata: dnd5eSrdMetamagicQuickenedMetadata(actor)
      }
    );
  }
  if (dnd5eSrdHasDraconicResilience(actor)) {
    rolls.push({
      id: DND_5E_SRD_DRACONIC_RESILIENCE_ROLL_ID,
      label: "Draconic Resilience",
      formula: "0",
      metadata: dnd5eSrdDraconicResilienceMetadata(actor)
    });
  }
  if (dnd5eSrdHasDraconicElementalAffinity(actor)) {
    rolls.push({
      id: DND_5E_SRD_DRACONIC_ELEMENTAL_AFFINITY_ROLL_ID,
      label: "Elemental Affinity",
      formula: String(genericFantasyAttributeModifier(actor, "charisma")),
      metadata: dnd5eSrdDraconicElementalAffinityMetadata(actor)
    });
  }
  if (dnd5eSrdHasDraconicWings(actor)) {
    rolls.push({
      id: DND_5E_SRD_DRACONIC_WINGS_ROLL_ID,
      label: "Dragon Wings",
      formula: "0",
      metadata: dnd5eSrdDraconicWingsMetadata(actor)
    });
  }
  if (dnd5eSrdHasDraconicCompanion(actor)) {
    rolls.push({
      id: DND_5E_SRD_DRACONIC_COMPANION_ROLL_ID,
      label: "Dragon Companion",
      formula: "0",
      metadata: dnd5eSrdDraconicCompanionMetadata()
    });
  }
  if (dnd5eSrdHasEvokerPotentCantrip(actor)) {
    rolls.push({
      id: DND_5E_SRD_EVOKER_POTENT_CANTRIP_ROLL_ID,
      label: "Potent Cantrip",
      formula: "0",
      metadata: dnd5eSrdEvokerPotentCantripMetadata(actor)
    });
  }
  if (dnd5eSrdHasEvokerSculptSpells(actor)) {
    rolls.push({
      id: DND_5E_SRD_EVOKER_SCULPT_SPELLS_ROLL_ID,
      label: "Sculpt Spells",
      formula: "0",
      metadata: dnd5eSrdEvokerSculptSpellsMetadata(actor)
    });
  }
  if (dnd5eSrdHasEvokerEmpoweredEvocation(actor)) {
    rolls.push({
      id: DND_5E_SRD_EVOKER_EMPOWERED_EVOCATION_ROLL_ID,
      label: "Empowered Evocation",
      formula: dnd5eSrdEvokerEmpoweredEvocationFormula(actor),
      metadata: dnd5eSrdEvokerEmpoweredEvocationMetadata(actor)
    });
  }
  if (dnd5eSrdHasEvokerOverchannel(actor)) {
    rolls.push({
      id: DND_5E_SRD_EVOKER_OVERCHANNEL_ROLL_ID,
      label: "Overchannel",
      formula: "0",
      metadata: dnd5eSrdEvokerOverchannelMetadata(actor)
    });
  }
  if (dnd5eSrdHasEldritchInvocations(actor)) {
    rolls.push({
      id: DND_5E_SRD_ELDRITCH_INVOCATIONS_ROLL_ID,
      label: "Eldritch Invocations",
      formula: "0",
      metadata: dnd5eSrdEldritchInvocationsMetadata(actor)
    });
  }
  if (dnd5eSrdHasMagicalCunning(actor)) {
    rolls.push({
      id: DND_5E_SRD_MAGICAL_CUNNING_ROLL_ID,
      label: "Magical Cunning",
      formula: "0",
      metadata: dnd5eSrdMagicalCunningMetadata(actor)
    });
  }
  if (dnd5eSrdHasFiendDarkBlessing(actor)) {
    rolls.push({
      id: DND_5E_SRD_FIEND_DARK_BLESSING_ROLL_ID,
      label: "Dark One's Blessing",
      formula: dnd5eSrdFiendDarkBlessingFormula(actor),
      metadata: dnd5eSrdFiendDarkBlessingMetadata(actor)
    });
  }
  if (dnd5eSrdHasFiendDarkLuck(actor)) {
    rolls.push({
      id: DND_5E_SRD_FIEND_DARK_LUCK_ROLL_ID,
      label: "Dark One's Own Luck",
      formula: "1d10",
      metadata: dnd5eSrdFiendDarkLuckMetadata(actor)
    });
  }
  if (dnd5eSrdHasFiendResilience(actor)) {
    rolls.push({
      id: DND_5E_SRD_FIEND_RESILIENCE_ROLL_ID,
      label: "Fiendish Resilience",
      formula: "0",
      metadata: dnd5eSrdFiendResilienceMetadata()
    });
  }
  if (dnd5eSrdHasFiendHurlThroughHell(actor)) {
    rolls.push({
      id: DND_5E_SRD_FIEND_HURL_THROUGH_HELL_ROLL_ID,
      label: "Hurl Through Hell Damage",
      formula: "8d10",
      metadata: dnd5eSrdFiendHurlThroughHellMetadata(actor)
    });
  }
  if (dnd5eSrdHasWildShape(actor)) {
    rolls.push({
      id: DND_5E_SRD_WILD_SHAPE_ROLL_ID,
      label: "Wild Shape",
      formula: "0",
      metadata: dnd5eSrdWildShapeMetadata(actor)
    });
  }
  if (dnd5eSrdHasWildCompanion(actor)) {
    rolls.push({
      id: DND_5E_SRD_WILD_COMPANION_ROLL_ID,
      label: "Wild Companion",
      formula: "0",
      metadata: { spell: "Find Familiar", action: "Magic", cost: ["spell slot", "Wild Shape"], resource: "wildShape", familiarType: "Fey", duration: "until Long Rest", materialComponents: false, controlledCreature: { kind: "summon", duration: { mode: "until_dismissed" }, concentration: false, initiative: { mode: "independent" }, command: { required: false, action: "none" }, actor: { name: "Familiar", type: "fey", hp: { current: 1, max: 1 } } } }
    });
  }
  if (dnd5eSrdHasWildResurgence(actor)) {
    rolls.push(
      {
        id: DND_5E_SRD_WILD_RESURGENCE_WILD_SHAPE_ROLL_ID,
        label: "Wild Resurgence: Wild Shape",
        formula: "0",
        metadata: { restores: "wildShape", cost: "spell slot", limit: "once on each of your turns when no Wild Shape uses remain" }
      },
      {
        id: DND_5E_SRD_WILD_RESURGENCE_SPELL_SLOT_ROLL_ID,
        label: "Wild Resurgence: Spell Slot",
        formula: "0",
        metadata: { resource: "wildResurgence", activation: "free", cost: "Wild Shape", restores: "level1 spell slot", recovery: "long" }
      }
    );
  }
  if (dnd5eSrdHasMoonCircleForms(actor)) {
    rolls.push({
      id: DND_5E_SRD_MOON_CIRCLE_FORMS_ROLL_ID,
      label: "Circle Forms",
      formula: "0",
      metadata: dnd5eSrdMoonCircleFormsMetadata(actor)
    });
  }
  if (dnd5eSrdHasMoonImprovedCircleForms(actor)) {
    rolls.push({
      id: DND_5E_SRD_MOON_IMPROVED_CIRCLE_FORMS_ROLL_ID,
      label: "Improved Circle Forms",
      formula: "0",
      metadata: dnd5eSrdMoonImprovedCircleFormsMetadata(actor)
    });
  }
  if (dnd5eSrdHasMoonlightStep(actor)) {
    rolls.push({
      id: DND_5E_SRD_MOON_MOONLIGHT_STEP_ROLL_ID,
      label: "Moonlight Step",
      formula: "0",
      metadata: dnd5eSrdMoonlightStepMetadata(actor)
    });
  }
  if (dnd5eSrdHasMoonLunarForm(actor)) {
    rolls.push({
      id: DND_5E_SRD_MOON_LUNAR_FORM_ROLL_ID,
      label: "Lunar Form Radiant Damage",
      formula: "2d10",
      metadata: dnd5eSrdMoonLunarFormMetadata()
    });
  }
  if (dnd5eSrdHasClericChannelDivinity(actor)) {
    const saveDc = dnd5eSrdSpellSaveDc(actor);
    const searUndead = dnd5eSrdHasSearUndead(actor) ? { formula: dnd5eSrdSearUndeadFormula(actor), damageType: "Radiant" } : undefined;
    rolls.push(
      {
        id: DND_5E_SRD_DIVINE_SPARK_HEALING_ROLL_ID,
        label: "Divine Spark Healing",
        formula: dnd5eSrdDivineSparkFormula(actor),
        metadata: { resource: "channelDivinity", action: "Magic", rangeFt: 30 }
      },
      {
        id: DND_5E_SRD_DIVINE_SPARK_DAMAGE_ROLL_ID,
        label: "Divine Spark Damage",
        formula: dnd5eSrdDivineSparkFormula(actor),
        metadata: { resource: "channelDivinity", action: "Magic", rangeFt: 30, damageTypes: ["Necrotic", "Radiant"], save: { ability: "constitution", dc: saveDc, success: "half" } }
      },
      {
        id: DND_5E_SRD_TURN_UNDEAD_ROLL_ID,
        label: "Turn Undead",
        formula: "0",
        metadata: { resource: "channelDivinity", action: "Magic", rangeFt: 30, target: "Undead", save: { ability: "wisdom", dc: saveDc }, conditions: ["Frightened", "Incapacitated"], duration: "1 minute", ...(searUndead ? { searUndead } : {}) }
      }
    );
  }
  if (dnd5eSrdHasSearUndead(actor)) {
    rolls.push({
      id: DND_5E_SRD_SEAR_UNDEAD_DAMAGE_ROLL_ID,
      label: "Sear Undead Damage",
      formula: dnd5eSrdSearUndeadFormula(actor),
      metadata: { effectKind: "damage", activation: "follow-up", continuation: { role: "feature", activation: "follow-up", ...dnd5eSrdContinuationTrigger("turn-undead") }, trigger: "Turn Undead failed save", target: "Undead", damageType: "Radiant" }
    });
  }
  if (dnd5eSrdHasLifeDisciple(actor)) {
    rolls.push({
      id: DND_5E_SRD_LIFE_DISCIPLE_ROLL_ID,
      label: "Disciple of Life",
      formula: dnd5eSrdLifeSlotBonusFormula(1),
      metadata: dnd5eSrdLifeDiscipleMetadata()
    });
  }
  if (dnd5eSrdHasLifePreserveLife(actor)) {
    rolls.push({
      id: DND_5E_SRD_LIFE_PRESERVE_LIFE_ROLL_ID,
      label: "Preserve Life",
      formula: dnd5eSrdPreserveLifeFormula(actor),
      metadata: dnd5eSrdPreserveLifeMetadata(actor)
    });
  }
  if (dnd5eSrdHasLifeBlessedHealer(actor)) {
    rolls.push({
      id: DND_5E_SRD_LIFE_BLESSED_HEALER_ROLL_ID,
      label: "Blessed Healer",
      formula: dnd5eSrdLifeSlotBonusFormula(1),
      metadata: dnd5eSrdLifeBlessedHealerMetadata()
    });
  }
  if (dnd5eSrdHasLifeSupremeHealing(actor)) {
    rolls.push({
      id: DND_5E_SRD_LIFE_SUPREME_HEALING_ROLL_ID,
      label: "Supreme Healing",
      formula: "0",
      metadata: dnd5eSrdLifeSupremeHealingMetadata()
    });
  }
  if (dnd5eSrdHasSneakAttack(actor)) {
    rolls.push({
      id: DND_5E_SRD_SNEAK_ATTACK_DAMAGE_ROLL_ID,
      label: "Sneak Attack Damage",
      formula: dnd5eSrdSneakAttackFormula(actor),
      metadata: dnd5eSrdSneakAttackMetadata(actor)
    });
  }
  if (dnd5eSrdHasCunningStrike(actor)) {
    rolls.push({
      id: DND_5E_SRD_CUNNING_STRIKE_ROLL_ID,
      label: "Cunning Strike",
      formula: "0",
      metadata: dnd5eSrdCunningStrikeMetadata(actor)
    });
  }
  if (dnd5eSrdHasThiefFastHands(actor)) {
    rolls.push({
      id: DND_5E_SRD_THIEF_FAST_HANDS_ROLL_ID,
      label: "Fast Hands",
      formula: "0",
      metadata: dnd5eSrdThiefFastHandsMetadata(actor)
    });
  }
  if (dnd5eSrdHasThiefSecondStoryWork(actor)) {
    rolls.push({
      id: DND_5E_SRD_THIEF_SECOND_STORY_WORK_ROLL_ID,
      label: "Second-Story Work",
      formula: "0",
      metadata: dnd5eSrdThiefSecondStoryWorkMetadata(actor)
    });
  }
  if (dnd5eSrdHasThiefSupremeSneak(actor)) {
    rolls.push({
      id: DND_5E_SRD_THIEF_SUPREME_SNEAK_ROLL_ID,
      label: "Supreme Sneak",
      formula: "0",
      metadata: dnd5eSrdThiefSupremeSneakMetadata(actor)
    });
  }
  if (dnd5eSrdHasThiefUseMagicDevice(actor)) {
    rolls.push({
      id: DND_5E_SRD_THIEF_USE_MAGIC_DEVICE_ROLL_ID,
      label: "Use Magic Device",
      formula: "1d6",
      metadata: dnd5eSrdThiefUseMagicDeviceMetadata(actor)
    });
  }
  if (dnd5eSrdHasThiefReflexes(actor)) {
    rolls.push({
      id: DND_5E_SRD_THIEF_REFLEXES_ROLL_ID,
      label: "Thief's Reflexes",
      formula: "0",
      metadata: dnd5eSrdThiefReflexesMetadata(actor)
    });
  }
  return dnd5eSrdTypedFeatureContinuations(rolls, "feature");
}

export function dnd5eSrdSpeciesTraitRolls(actor: Actor): QuickRoll[] {
  const rolls: QuickRoll[] = [];
  if (dnd5eSrdHasDragonbornBreathWeapon(actor)) {
    rolls.push({
      id: DND_5E_SRD_DRAGONBORN_BREATH_WEAPON_ROLL_ID,
      label: "Breath Weapon",
      formula: dnd5eSrdDragonbornBreathWeaponFormula(actor),
      metadata: dnd5eSrdDragonbornBreathWeaponMetadata(actor)
    });
  }
  if (dnd5eSrdHasDraconicFlight(actor)) {
    rolls.push({
      id: DND_5E_SRD_DRACONIC_FLIGHT_ROLL_ID,
      label: "Draconic Flight",
      formula: "0",
      metadata: dnd5eSrdDraconicFlightMetadata(actor)
    });
  }
  if (dnd5eSrdHasDwarfStonecunning(actor)) {
    rolls.push({
      id: DND_5E_SRD_DWARF_STONECUNNING_ROLL_ID,
      label: "Stonecunning",
      formula: "0",
      metadata: dnd5eSrdStonecunningMetadata(actor)
    });
  }
  if (dnd5eSrdHasGoliathGiantAncestry(actor)) {
    rolls.push({
      id: DND_5E_SRD_GOLIATH_GIANT_ANCESTRY_ROLL_ID,
      label: "Giant Ancestry",
      formula: dnd5eSrdGiantAncestryFormula(actor),
      metadata: dnd5eSrdGiantAncestryMetadata(actor)
    });
  }
  if (dnd5eSrdHasGoliathLargeForm(actor)) {
    rolls.push({
      id: DND_5E_SRD_GOLIATH_LARGE_FORM_ROLL_ID,
      label: "Large Form",
      formula: "0",
      metadata: dnd5eSrdLargeFormMetadata(actor)
    });
  }
  if (dnd5eSrdHasHumanResourceful(actor)) {
    rolls.push({
      id: DND_5E_SRD_HUMAN_RESOURCEFUL_ROLL_ID,
      label: "Resourceful",
      formula: "0",
      metadata: dnd5eSrdResourcefulMetadata()
    });
  }
  if (dnd5eSrdHasHumanSkillful(actor)) {
    rolls.push({
      id: DND_5E_SRD_HUMAN_SKILLFUL_ROLL_ID,
      label: "Skillful",
      formula: "0",
      metadata: dnd5eSrdSkillfulMetadata(actor)
    });
  }
  if (dnd5eSrdHasHumanVersatile(actor)) {
    rolls.push({
      id: DND_5E_SRD_HUMAN_VERSATILE_ROLL_ID,
      label: "Versatile",
      formula: "0",
      metadata: dnd5eSrdVersatileMetadata(actor)
    });
  }
  if (dnd5eSrdHasElfElvenLineage(actor)) {
    rolls.push({
      id: DND_5E_SRD_ELF_ELVEN_LINEAGE_ROLL_ID,
      label: "Elven Lineage",
      formula: "0",
      metadata: dnd5eSrdElvenLineageMetadata(actor)
    });
  }
  if (dnd5eSrdHasElfFeyAncestry(actor)) {
    rolls.push({
      id: DND_5E_SRD_ELF_FEY_ANCESTRY_ROLL_ID,
      label: "Fey Ancestry",
      formula: "0",
      metadata: dnd5eSrdFeyAncestryMetadata()
    });
  }
  if (dnd5eSrdHasElfTrance(actor)) {
    rolls.push({
      id: DND_5E_SRD_ELF_TRANCE_ROLL_ID,
      label: "Trance",
      formula: "0",
      metadata: dnd5eSrdTranceMetadata()
    });
  }
  if (dnd5eSrdHasGnomeGnomishCunning(actor)) {
    rolls.push({
      id: DND_5E_SRD_GNOME_GNOMISH_CUNNING_ROLL_ID,
      label: "Gnomish Cunning",
      formula: "0",
      metadata: dnd5eSrdGnomishCunningMetadata()
    });
  }
  if (dnd5eSrdHasGnomeLineage(actor)) {
    rolls.push({
      id: DND_5E_SRD_GNOME_LINEAGE_ROLL_ID,
      label: "Gnomish Lineage",
      formula: "0",
      metadata: dnd5eSrdGnomishLineageMetadata(actor)
    });
  }
  if (dnd5eSrdHasHalflingLuck(actor)) {
    rolls.push({
      id: DND_5E_SRD_HALFLING_LUCK_ROLL_ID,
      label: "Luck",
      formula: "0",
      metadata: dnd5eSrdHalflingLuckMetadata()
    });
  }
  if (dnd5eSrdHasHalflingBrave(actor)) {
    rolls.push({
      id: DND_5E_SRD_HALFLING_BRAVE_ROLL_ID,
      label: "Brave",
      formula: "0",
      metadata: dnd5eSrdHalflingBraveMetadata()
    });
  }
  if (dnd5eSrdHasHalflingNimbleness(actor)) {
    rolls.push({
      id: DND_5E_SRD_HALFLING_NIMBLENESS_ROLL_ID,
      label: "Halfling Nimbleness",
      formula: "0",
      metadata: dnd5eSrdHalflingNimblenessMetadata()
    });
  }
  if (dnd5eSrdHasHalflingNaturallyStealthy(actor)) {
    rolls.push({
      id: DND_5E_SRD_HALFLING_NATURALLY_STEALTHY_ROLL_ID,
      label: "Naturally Stealthy",
      formula: "0",
      metadata: dnd5eSrdHalflingNaturallyStealthyMetadata()
    });
  }
  if (dnd5eSrdHasTieflingFiendishLegacy(actor)) {
    rolls.push({
      id: DND_5E_SRD_TIEFLING_FIENDISH_LEGACY_ROLL_ID,
      label: "Fiendish Legacy",
      formula: "0",
      metadata: dnd5eSrdFiendishLegacyMetadata(actor)
    });
  }
  if (dnd5eSrdHasTieflingOtherworldlyPresence(actor)) {
    rolls.push({
      id: DND_5E_SRD_TIEFLING_OTHERWORLDLY_PRESENCE_ROLL_ID,
      label: "Otherworldly Presence",
      formula: "0",
      metadata: dnd5eSrdOtherworldlyPresenceMetadata(actor)
    });
  }
  if (dnd5eSrdHasOrcAdrenalineRush(actor)) {
    rolls.push({
      id: DND_5E_SRD_ORC_ADRENALINE_RUSH_ROLL_ID,
      label: "Adrenaline Rush",
      formula: dnd5eSrdAdrenalineRushFormula(actor),
      metadata: dnd5eSrdAdrenalineRushMetadata(actor)
    });
  }
  if (dnd5eSrdHasOrcRelentlessEndurance(actor)) {
    rolls.push({
      id: DND_5E_SRD_ORC_RELENTLESS_ENDURANCE_ROLL_ID,
      label: "Relentless Endurance",
      formula: "0",
      metadata: dnd5eSrdRelentlessEnduranceMetadata()
    });
  }
  return dnd5eSrdTypedFeatureContinuations(rolls, "species");
}

export function dnd5eSrdActionRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  const actionItems = dnd5eSrdActionAvailableItems(actor, items);
  const attacksPerAction = dnd5eSrdAttacksPerAction(actor);
  const attackRolls = dnd5eSrdAttackRolls(actor, actionItems, attacksPerAction);
  const effectRolls = dnd5eSrdEffectRolls(actor, actionItems);
  const damageAndEffectRolls = actionItems.flatMap((item) => {
    const sourceItems = [item];
    const weapon = attacksPerAction > 1 && dnd5eSrdIsWeaponData(recordValue(item.data));
    return genericFantasyActionRolls(actor, sourceItems).map((roll) => {
      const metadata = dnd5eSrdGenericActionRollMetadata(actor, item, roll);
      const rollWithMetadata = Object.keys(metadata).length > 0 ? { ...roll, metadata: { ...roll.metadata, ...metadata } } : roll;
      const martialArtsFormula = dnd5eSrdMonkWeaponDamageFormulaForRoll(actor, sourceItems, roll.id);
      const nextRoll = martialArtsFormula ? { ...rollWithMetadata, formula: martialArtsFormula, metadata: { ...rollWithMetadata.metadata, martialArts: { die: dnd5eSrdMartialArtsDie(actor), dexterousAttacks: true } } } : rollWithMetadata;
      const rageDamageBonus = dnd5eSrdRageDamageBonusForRoll(actor, sourceItems, roll.id);
      const rageRoll = rageDamageBonus > 0 ? { ...nextRoll, formula: appendFormulaBonus(nextRoll.formula, rageDamageBonus), metadata: { ...nextRoll.metadata, rageDamageBonus, rageSource: "Rage" } } : nextRoll;
      if (!weapon || (roll.id !== `item-${item.id}-damage` && roll.id !== `item-${item.id}-versatile-damage`)) return rageRoll;
      return { ...rageRoll, metadata: { ...rageRoll.metadata, attacksPerAction, feature: "Extra Attack" } };
    });
  });
  return [...attackRolls, ...effectRolls, ...damageAndEffectRolls];
}

function dnd5eSrdGenericActionRollMetadata(actor: Actor, item: Item, roll: QuickRoll): Record<string, unknown> {
  const rollMetadata = recordValue(roll.metadata);
  if (rollMetadata.sourceItemId !== item.id || rollMetadata.sourceItemType !== item.type) return {};
  const data = recordValue(item.data);
  const metadata: Record<string, unknown> = {};
  const continuation = recordValue(rollMetadata.continuation);
  const continuationRole = stringValue(continuation.role);
  const effectKind = stringValue(rollMetadata.effectKind);
  const isSecondaryDamage = continuationRole === "secondary";
  const isDamage = effectKind === "damage";
  const isHealing = effectKind === "healing";
  const pairedAttackDamage = isDamage
    && ((item.type !== "spell" && dnd5eSrdIsWeaponData(data) && Boolean(stringValue(data.damage))) || (item.type === "spell" && booleanValue(data.spellAttack)));
  let hasResolutionMetadata = false;
  if (isDamage) {
    if (isSecondaryDamage) {
      metadata.activation = "follow-up";
      metadata.continuation = { ...continuation, role: continuationRole || "secondary", activation: "follow-up" };
    } else if (pairedAttackDamage) {
      metadata.activation = "on-hit";
      metadata.continuation = { ...continuation, role: continuationRole || "primary", activation: "on-hit" };
    }
    const damageType = stringValue(isSecondaryDamage ? data.secondaryDamageType : data.damageType);
    const damageTypes = normalizeStringArray(data.damageTypes);
    const damageTypeOptions = normalizeStringArray(data.damageTypeOptions);
    const damageBreakdown = recordValue(data.damageBreakdown);
    if (!isSecondaryDamage && damageTypes.length > 0) {
      metadata.damageTypes = damageTypes;
      hasResolutionMetadata = true;
    }
    if (!isSecondaryDamage && damageTypeOptions.length > 0) {
      metadata.damageTypeOptions = damageTypeOptions;
      hasResolutionMetadata = true;
    }
    if (!isSecondaryDamage && Object.keys(damageBreakdown).length > 0) {
      metadata.damageBreakdown = cloneJsonRecord(damageBreakdown);
      hasResolutionMetadata = true;
    }
    const save = dnd5eSrdEffectSaveMetadata(actor, data, item.type === "spell");
    if (Object.keys(save).length > 0) {
      metadata.save = save;
      hasResolutionMetadata = true;
    }
    if (hasResolutionMetadata && damageType) metadata.damageType = damageType;
  }
  if (isHealing) {
    const healing = stringValue(data.healing);
    if (healing) metadata.healing = healing;
    if (data.temporaryHitPoints !== undefined) metadata.temporaryHitPoints = data.temporaryHitPoints;
    if (data.temporaryHitPointsFormula !== undefined) metadata.temporaryHitPointsFormula = data.temporaryHitPointsFormula;
    hasResolutionMetadata = Boolean(healing || data.temporaryHitPoints !== undefined || data.temporaryHitPointsFormula !== undefined);
  }
  if (isDamage || isHealing) {
    const action = stringValue(data.action);
    if (action) metadata.action = action;
  }
  if ((isDamage || isHealing) && hasResolutionMetadata) {
    const range = stringValue(data.range);
    const area = stringValue(data.area);
    const duration = stringValue(data.duration);
    if (range) metadata.range = range;
    if (area) metadata.area = area;
    if (duration) metadata.duration = duration;
    if (booleanValue(data.concentration)) metadata.concentration = true;
  }
  return metadata;
}
function dnd5eSrdActionAvailableItems(actor: Actor, items: Item[]): Item[] {
  const level = dnd5eSrdCharacterLevel(actor);
  const attunement = dnd5eSrdAttunementStateForData(actor.data);
  return items
    .filter((item) => {
      if (!itemBelongsToActor(actor, item) || item.campaignId !== actor.campaignId || item.systemId !== actor.systemId) return false;
      if (dnd5eSrdItemRequiresAttunement(item) && !attunement.activeAttunedItemIds.includes(item.id)) return false;
      if (item.type === "spell" && recordValue(item.data).prepared === false && !dnd5eSrdWizardRitualSpellAvailable(actor, item)) return false;
      const minimumCharacterLevel = numericValue(recordValue(item.data).minimumCharacterLevel, Number.NaN);
      return !Number.isFinite(minimumCharacterLevel) || level >= minimumCharacterLevel;
    })
    .map((item) => dnd5eSrdItemWithActiveModifiers(actor, item));
}

function dnd5eSrdAttackRolls(actor: Actor, items: Item[], attacksPerAction = dnd5eSrdAttacksPerAction(actor)): QuickRoll[] {
  let proficiencies: Set<string> | undefined;
  let spellAttackBonus: ReturnType<typeof dnd5eSrdEquippedItemNumericBonus> | undefined;
  const weaponProficiencies = () => (proficiencies ??= dnd5eSrdExplicitWeaponProficiencies(actor, items));
  return items.filter((item) => itemBelongsToActor(actor, item)).flatMap((item) => {
    const data = recordValue(item.data);
    if (item.type === "spell" && booleanValue(data.spellAttack)) {
      spellAttackBonus ??= dnd5eSrdEquippedItemNumericBonus(actor, items, "spellAttackBonus");
      return [dnd5eSrdSpellAttackRoll(actor, item, data, spellAttackBonus)];
    }
    if (item.type !== "spell" && dnd5eSrdIsWeaponData(data) && stringValue(data.damage)) return [dnd5eSrdWeaponAttackRoll(actor, item, data, attacksPerAction, weaponProficiencies)];
    return [];
  });
}

function dnd5eSrdWeaponAttackRoll(actor: Actor, item: Item, data: Record<string, unknown>, attacksPerAction: number, weaponProficiencies: () => Set<string>): QuickRoll {
  const ability = dnd5eSrdWeaponAttackAbility(actor, data);
  const conditionRoll = dnd5eSrdD20Automation(actor, "attack-roll", ability);
  const abilityBonus = genericFantasyAttributeModifier(actor, ability);
  const proficiencyMultiplier = dnd5eSrdWeaponProficiencyMultiplier(actor, weaponProficiencies, data);
  const proficiencyBonus = dnd5eSrdProficiencyBonus(actor) * proficiencyMultiplier;
  const itemBonus = numericValue(data.attackBonus, 0);
  const sourceTags = ["deals-damage", ...(dnd5eSrdHasMartialArts(actor) && dnd5eSrdIsMonkWeapon(data) ? ["monk-weapon"] : []), ...(ability === "strength" && dnd5eSrdActiveRageEffect(actor) ? ["rage-active"] : [])];
  const metadata: Record<string, unknown> = {
    ...conditionRoll.metadata,
    effectKind: "attack",
    continuation: dnd5eSrdAttackSourceContinuation(`item:${item.id}`, sourceTags),
    attackType: "weapon",
    ability,
    proficient: proficiencyMultiplier > 0,
    proficiencyBonus
  };
  const weaponKind = stringValue(data.weaponKind);
  const weaponCategory = stringValue(data.weaponCategory);
  const range = stringValue(data.range);
  const mastery = stringValue(data.mastery);
  if (weaponKind) metadata.weaponKind = weaponKind;
  if (weaponCategory) metadata.weaponCategory = weaponCategory;
  if (range) metadata.range = range;
  if (mastery && dnd5eSrdActorHasWeaponMastery(actor, item, data)) metadata.mastery = mastery;
  if (itemBonus !== 0) metadata.itemBonus = itemBonus;
  const championCritical = dnd5eSrdChampionCriticalMetadata(actor);
  if (championCritical.minimumD20 < 20) {
    metadata.criticalRange = championCritical;
    metadata.criticalHitOn = championCritical.range;
  }
  if (attacksPerAction > 1) {
    metadata.attacksPerAction = attacksPerAction;
    metadata.feature = "Extra Attack";
  }
  return {
    id: `item-${item.id}-attack`,
    label: `${item.name} Attack`,
    formula: `${conditionRoll.d20}${formatSignedNumber(abilityBonus + proficiencyBonus + itemBonus + conditionRoll.modifier)}`,
    metadata
  };
}

function dnd5eSrdSpellAttackRoll(actor: Actor, item: Item, data: Record<string, unknown>, equippedBonus: ReturnType<typeof dnd5eSrdEquippedItemNumericBonus>): QuickRoll {
  const className = stringValue(actor.data.class) || "Fighter";
  const ability = stringValue(data.spellcastingAbility) || dnd5eSrdPrimaryAbility(className);
  const conditionRoll = dnd5eSrdD20Automation(actor, "attack-roll", ability);
  const abilityBonus = genericFantasyAttributeModifier(actor, ability);
  const proficiencyBonus = dnd5eSrdProficiencyBonus(actor);
  const directBonus = numericValue(data.spellAttackBonus, 0);
  const itemBonus = equippedBonus.total + directBonus;
  const metadata: Record<string, unknown> = {
    ...conditionRoll.metadata,
    effectKind: "attack",
    continuation: dnd5eSrdAttackSourceContinuation(`spell:${item.id}`, stringValue(data.damage) || stringValue(data.damageFormula) ? ["deals-damage"] : []),
    attackType: "spell",
    ability,
    proficiencyBonus
  };
  const spellLevel = numericValue(data.level, Number.NaN);
  const action = stringValue(data.action);
  const range = stringValue(data.range);
  const damageType = stringValue(data.damageType);
  const speciesSpellResource = stringValue(data.speciesSpellResource);
  const freeCastResource = stringValue(data.freeCastResource) ?? speciesSpellResource;
  if (Number.isFinite(spellLevel)) metadata.spellLevel = spellLevel;
  if (action) metadata.action = action;
  if (range) metadata.range = range;
  if (damageType) metadata.damageType = damageType;
  if (itemBonus !== 0) metadata.itemBonus = itemBonus;
  if (equippedBonus.itemIds.length > 0) metadata.itemBonusItemIds = equippedBonus.itemIds;
  if (booleanValue(data.speciesSpell)) metadata.speciesSpell = true;
  if (freeCastResource) metadata.freeCastResource = freeCastResource;
  if (normalizeStringArray(data.freeCastResources).length > 0) metadata.freeCastResources = normalizeStringArray(data.freeCastResources);
  return {
    id: `spell-${item.id}-attack`,
    label: `${item.name} Attack`,
    formula: `${conditionRoll.d20}${formatSignedNumber(abilityBonus + proficiencyBonus + itemBonus + conditionRoll.modifier)}`,
    metadata
  };
}

function dnd5eSrdEffectRolls(actor: Actor, items: Item[]): QuickRoll[] {
  return items.filter((item) => itemBelongsToActor(actor, item)).flatMap((item) => {
    if (item.type !== "spell" && item.type !== "item") return [];
    const data = recordValue(item.data);
    if (!dnd5eSrdHasEffectRollData(data)) return [];
    return [dnd5eSrdEffectRoll(actor, item, data)];
  });
}

function dnd5eSrdHasEffectRollData(data: Record<string, unknown>): boolean {
  if (stringValue(data.damageFormula) || stringValue(data.healingFormula)) return false;
  return Boolean(
    Object.keys(recordValue(data.controlledCreature)).length > 0 ||
    booleanValue(data.concentration) ||
    stringValue(data.bonusFormula) ||
    stringValue(data.penaltyFormula) ||
    stringValue(data.recurringHealingFormula) ||
    stringValue(data.condition) ||
    stringValue(data.healing) ||
    normalizeStringArray(data.conditionsEnded).length > 0 ||
    normalizeStringArray(data.effects).length > 0 ||
    normalizeStringArray(data.advantageAbilityChecks).length > 0 ||
    normalizeStringArray(data.disadvantageAbilityChecks).length > 0 ||
    normalizeStringArray(data.advantageSavingThrows).length > 0 ||
    normalizeStringArray(data.disadvantageSavingThrows).length > 0 ||
    normalizeStringArray(data.blockedBy).length > 0 ||
    (booleanValue(data.consumable) && normalizeStringArray(data.resistance).length > 0) ||
    (booleanValue(data.consumable) && normalizeStringArray(data.resistanceChoice).length > 0) ||
    normalizeStringArray(data.resistanceChoices).length > 0 ||
    (Array.isArray(data.effectOptions) && data.effectOptions.length > 0) ||
    (booleanValue(data.consumable) && normalizeStringArray(data.skillAdvantage).length > 0) ||
    stringValue(data.damageBonusFormula) ||
    stringValue(data.damagePenaltyFormula) ||
    stringValue(data.endsCondition) ||
    (booleanValue(data.consumable) && Object.keys(recordValue(data.abilityScoreSet)).length > 0) ||
    Object.keys(recordValue(data.upcastTargets)).length > 0 ||
    Object.keys(recordValue(data.spellcastingAbilityCheck)).length > 0 ||
    Number.isFinite(numericValue(data.flySpeedFt, Number.NaN)) ||
    Number.isFinite(numericValue(data.baseArmorClass, Number.NaN)) ||
    Number.isFinite(numericValue(data.effectArmorClassBonus, Number.NaN)) ||
    Number.isFinite(numericValue(data.armorClassPenalty, Number.NaN)) ||
    Number.isFinite(numericValue(data.speedMultiplier, Number.NaN)) ||
    booleanValue(data.climbSpeedEqualsSpeed) ||
    booleanValue(data.flySpeedEqualsSpeed) ||
    booleanValue(data.waterBreathing) ||
    booleanValue(data.removesExhaustion) ||
    booleanValue(data.maximizeHitDiceHealing) ||
    booleanValue(data.noLethargyOnEnd) ||
    booleanValue(data.revivesDead) ||
    booleanValue(data.interruptsSpell) ||
    booleanValue(data.preventsReactions) ||
    Object.keys(recordValue(data.save)).length > 0
  );
}

function dnd5eSrdEffectRoll(actor: Actor, item: Item, data: Record<string, unknown>): QuickRoll {
  const prefix = item.type === "spell" ? "spell" : "item";
  const metadata = dnd5eSrdEffectMetadata(actor, data, item.type === "spell");
  const activation = stringValue(metadata.activation)?.toLowerCase();
  return {
    id: `${prefix}-${item.id}-effect`,
    label: `${item.name} Effect`,
    formula: dnd5eSrdEffectFormula(data),
    metadata: {
      ...metadata,
      effectKind: "effect",
      sourceItemId: item.id,
      sourceItemType: item.type,
      continuation: {
        role: "effect",
        family: `${prefix}:${item.id}`,
        ...(activation === "on-hit" || activation === "follow-up" ? { activation } : {})
      }
    }
  };
}

function dnd5eSrdEffectFormula(data: Record<string, unknown>): string {
  return stringValue(data.bonusFormula) || stringValue(data.penaltyFormula) || stringValue(data.recurringHealingFormula) || "0";
}

function dnd5eSrdEffectMetadata(actor: Actor, data: Record<string, unknown>, defaultSaveDcToSpellSaveDc: boolean): Record<string, unknown> {
  const metadata: Record<string, unknown> = { effectType: dnd5eSrdEffectType(data) };
  const controlledCreature = recordValue(data.controlledCreature);
  if (Object.keys(controlledCreature).length > 0) metadata.controlledCreature = cloneJsonRecord(controlledCreature);
  const spellLevel = numericValue(data.level, Number.NaN);
  const action = stringValue(data.action);
  const activation = stringValue(data.activation);
  const range = stringValue(data.range);
  const area = stringValue(data.area);
  const duration = stringValue(data.duration);
  const condition = stringValue(data.condition);
  const conditionDuration = stringValue(data.conditionDuration);
  const healing = stringValue(data.healing);
  const targetCount = numericValue(data.targetCount, Number.NaN);
  const save = dnd5eSrdEffectSaveMetadata(actor, data, defaultSaveDcToSpellSaveDc);
  const repeatSave = stringValue(data.repeatSave);
  const repeatSaveRecord = recordValue(data.repeatSave);
  const repeatSaveTiming = stringValue(data.repeatSaveTiming);
  const repeatSaveTimings = normalizeStringArray(data.repeatSaveTiming);
  const repeatSaveAbility = stringValue(data.repeatSaveAbility);
  const affectedRolls = normalizeStringArray(data.affectedRolls);
  const commandOptions = normalizeStringArray(data.commandOptions);
  const conditionsEnded = normalizeStringArray(data.conditionsEnded);
  const effects = normalizeStringArray(data.effects);
  const resistance = normalizeStringArray(data.resistance);
  const resistanceChoice = normalizeStringArray(data.resistanceChoice);
  const resistanceChoices = normalizeStringArray(data.resistanceChoices);
  const effectOptions = Array.isArray(data.effectOptions) ? data.effectOptions : [];
  const skillAdvantage = normalizeStringArray(data.skillAdvantage);
  const endsWhen = normalizeStringArray(data.endsWhen);
  const additionalConditions = normalizeStringArray(data.additionalConditions);
  const savingThrowAdvantage = normalizeStringArray(data.savingThrowAdvantage);
  const advantageAbilityChecks = normalizeStringArray(data.advantageAbilityChecks);
  const disadvantageAbilityChecks = normalizeStringArray(data.disadvantageAbilityChecks);
  const advantageSavingThrows = normalizeStringArray(data.advantageSavingThrows);
  const disadvantageSavingThrows = normalizeStringArray(data.disadvantageSavingThrows);
  const immunity = normalizeStringArray(data.immunity);
  const blocksDamageFrom = normalizeStringArray(data.blocksDamageFrom);
  const blockedBy = normalizeStringArray(data.blockedBy);
  const trigger = stringValue(data.trigger);
  if (Number.isFinite(spellLevel)) metadata.spellLevel = spellLevel;
  if (action) metadata.action = action;
  if (activation) metadata.activation = activation;
  if (range) metadata.range = range;
  if (area) metadata.area = area;
  if (duration) metadata.duration = duration;
  if (trigger) metadata.trigger = trigger;
  if (booleanValue(data.concentration)) metadata.concentration = true;
  if (booleanValue(data.ritual)) metadata.ritual = true;
  if (Number.isFinite(targetCount)) metadata.targetCount = targetCount;
  if (Object.keys(save).length > 0) metadata.save = save;
  if (repeatSave) metadata.repeatSave = repeatSave;
  if (Object.keys(repeatSaveRecord).length > 0) metadata.repeatSave = repeatSaveRecord;
  if (repeatSaveTiming) metadata.repeatSaveTiming = repeatSaveTiming;
  if (repeatSaveTimings.length > 0) metadata.repeatSaveTiming = repeatSaveTimings;
  if (repeatSaveAbility) metadata.repeatSaveAbility = repeatSaveAbility;
  if (condition) metadata.condition = condition;
  if (conditionDuration) metadata.conditionDuration = conditionDuration;
  if (affectedRolls.length > 0) metadata.affectedRolls = affectedRolls;
  if (commandOptions.length > 0) metadata.commandOptions = commandOptions;
  if (conditionsEnded.length > 0) metadata.conditionsEnded = conditionsEnded;
  if (effects.length > 0) metadata.effects = effects;
  if (resistance.length > 0) metadata.resistance = resistance;
  if (resistanceChoice.length > 0) metadata.resistanceChoice = resistanceChoice;
  if (resistanceChoices.length > 0) metadata.resistanceChoices = resistanceChoices;
  if (effectOptions.length > 0) metadata.effectOptions = cloneJsonRecord({ effectOptions }).effectOptions;
  if (skillAdvantage.length > 0) metadata.skillAdvantage = skillAdvantage;
  if (endsWhen.length > 0) metadata.endsWhen = endsWhen;
  if (additionalConditions.length > 0) metadata.additionalConditions = additionalConditions;
  if (savingThrowAdvantage.length > 0) metadata.savingThrowAdvantage = savingThrowAdvantage;
  if (advantageAbilityChecks.length > 0) metadata.advantageAbilityChecks = advantageAbilityChecks;
  if (disadvantageAbilityChecks.length > 0) metadata.disadvantageAbilityChecks = disadvantageAbilityChecks;
  if (advantageSavingThrows.length > 0) metadata.advantageSavingThrows = advantageSavingThrows;
  if (disadvantageSavingThrows.length > 0) metadata.disadvantageSavingThrows = disadvantageSavingThrows;
  if (immunity.length > 0) metadata.immunity = immunity;
  if (blocksDamageFrom.length > 0) metadata.blocksDamageFrom = blocksDamageFrom;
  if (blockedBy.length > 0) metadata.blockedBy = blockedBy;
  if (healing) metadata.healing = healing;
  const saveDc = numericValue(data.saveDc, Number.NaN);
  const escapeDc = numericValue(data.escapeDc, Number.NaN);
  const burstDc = numericValue(data.burstDc, Number.NaN);
  const pickDc = numericValue(data.pickDc, Number.NaN);
  const totalDurationHours = numericValue(data.totalDurationHours, Number.NaN);
  if (Number.isFinite(saveDc)) metadata.saveDc = saveDc;
  if (Number.isFinite(escapeDc)) metadata.escapeDc = escapeDc;
  if (Number.isFinite(burstDc)) metadata.burstDc = burstDc;
  if (Number.isFinite(pickDc)) metadata.pickDc = pickDc;
  if (Number.isFinite(totalDurationHours)) metadata.totalDurationHours = totalDurationHours;
  const upcastTargets = recordValue(data.upcastTargets);
  if (Object.keys(upcastTargets).length > 0) metadata.upcastTargets = upcastTargets;
  const abilityScoreSet = recordValue(data.abilityScoreSet);
  if (Object.keys(abilityScoreSet).length > 0) metadata.abilityScoreSet = abilityScoreSet;
  const spellcastingAbilityCheck = recordValue(data.spellcastingAbilityCheck);
  if (Object.keys(spellcastingAbilityCheck).length > 0) metadata.spellcastingAbilityCheck = spellcastingAbilityCheck;
  const additionalAction = recordValue(data.additionalAction);
  if (Object.keys(additionalAction).length > 0) metadata.additionalAction = additionalAction;
  const endingPenalty = recordValue(data.endingPenalty);
  if (Object.keys(endingPenalty).length > 0) metadata.endingPenalty = endingPenalty;
  const savingThrowPenalty = recordValue(data.savingThrowPenalty);
  if (Object.keys(savingThrowPenalty).length > 0) metadata.savingThrowPenalty = savingThrowPenalty;
  const flySpeedFt = numericValue(data.flySpeedFt, Number.NaN);
  const speedMultiplier = numericValue(data.speedMultiplier, Number.NaN);
  const baseArmorClass = numericValue(data.baseArmorClass, Number.NaN);
  const armorClassBonus = numericValue(data.effectArmorClassBonus, Number.NaN);
  const armorClassPenalty = numericValue(data.armorClassPenalty, Number.NaN);
  const dispelsSpellLevel = numericValue(data.dispelsSpellLevel, Number.NaN);
  const reviveHitPoints = numericValue(data.reviveHitPoints, Number.NaN);
  const consumedMaterialCostGp = numericValue(data.consumedMaterialCostGp, Number.NaN);
  const materialCostGp = numericValue(data.materialCostGp, Number.NaN);
  const somaticSpellFailureChancePercent = numericValue(data.somaticSpellFailureChancePercent, Number.NaN);
  const attackLimit = numericValue(data.attackLimit, Number.NaN);
  const teleportsFt = numericValue(data.teleportsFt, Number.NaN);
  const thoughtDetectionRangeFt = numericValue(data.thoughtDetectionRangeFt, Number.NaN);
  if (Number.isFinite(flySpeedFt)) metadata.flySpeedFt = flySpeedFt;
  if (booleanValue(data.canHover)) metadata.canHover = true;
  if (booleanValue(data.climbSpeedEqualsSpeed)) metadata.climbSpeedEqualsSpeed = true;
  if (booleanValue(data.flySpeedEqualsSpeed)) metadata.flySpeedEqualsSpeed = true;
  if (booleanValue(data.waterBreathing)) metadata.waterBreathing = true;
  if (booleanValue(data.fallWhenEndsUnlessCanStop)) metadata.fallWhenEndsUnlessCanStop = true;
  if (Number.isFinite(teleportsFt)) metadata.teleportsFt = teleportsFt;
  if (Number.isFinite(thoughtDetectionRangeFt)) metadata.thoughtDetectionRangeFt = thoughtDetectionRangeFt;
  if (Number.isFinite(speedMultiplier)) metadata.speedMultiplier = speedMultiplier;
  if (Number.isFinite(baseArmorClass)) metadata.baseArmorClass = baseArmorClass;
  const baseArmorClassAbility = stringValue(data.baseArmorClassAbility);
  if (baseArmorClassAbility) metadata.baseArmorClassAbility = baseArmorClassAbility;
  if (booleanValue(data.requiresNoArmor)) metadata.requiresNoArmor = true;
  if (Number.isFinite(armorClassBonus)) metadata.armorClassBonus = armorClassBonus;
  if (Number.isFinite(armorClassPenalty)) metadata.armorClassPenalty = armorClassPenalty;
  if (Number.isFinite(dispelsSpellLevel)) metadata.dispelsSpellLevel = dispelsSpellLevel;
  if (booleanValue(data.revivesDead)) metadata.revivesDead = true;
  const reviveWindow = stringValue(data.reviveWindow);
  if (reviveWindow) metadata.reviveWindow = reviveWindow;
  if (Number.isFinite(reviveHitPoints)) metadata.reviveHitPoints = reviveHitPoints;
  if (Number.isFinite(consumedMaterialCostGp)) metadata.consumedMaterialCostGp = consumedMaterialCostGp;
  if (Number.isFinite(materialCostGp)) metadata.materialCostGp = materialCostGp;
  if (booleanValue(data.cannotReviveOldAge)) metadata.cannotReviveOldAge = true;
  if (booleanValue(data.doesNotRestoreMissingBodyParts)) metadata.doesNotRestoreMissingBodyParts = true;
  if (booleanValue(data.upcastDispelLevelEqualsSlot)) metadata.upcastDispelLevelEqualsSlot = true;
  if (booleanValue(data.interruptsSpell)) metadata.interruptsSpell = true;
  if (booleanValue(data.wastedActionOnFailure)) metadata.wastedActionOnFailure = true;
  if (booleanValue(data.spellSlotNotExpendedOnFailure)) metadata.spellSlotNotExpendedOnFailure = true;
  if (booleanValue(data.includesTriggeringAttack)) metadata.includesTriggeringAttack = true;
  if (booleanValue(data.blocksVerbalComponents)) metadata.blocksVerbalComponents = true;
  if (booleanValue(data.preventsReactions)) metadata.preventsReactions = true;
  if (booleanValue(data.preventsActions)) metadata.preventsActions = true;
  if (booleanValue(data.preventsBonusActions)) metadata.preventsBonusActions = true;
  if (booleanValue(data.preventsAttacks)) metadata.preventsAttacks = true;
  if (booleanValue(data.preventsSpellcasting)) metadata.preventsSpellcasting = true;
  if (booleanValue(data.preventsSpeech)) metadata.preventsSpeech = true;
  if (booleanValue(data.preventsObjectInteraction)) metadata.preventsObjectInteraction = true;
  if (booleanValue(data.canPassThroughNarrowOpenings)) metadata.canPassThroughNarrowOpenings = true;
  if (booleanValue(data.liquidsTreatedAsSolid)) metadata.liquidsTreatedAsSolid = true;
  if (booleanValue(data.targetMustHearAndUnderstand)) metadata.targetMustHearAndUnderstand = true;
  if (booleanValue(data.excludesObviouslyHarmfulSuggestion)) metadata.excludesObviouslyHarmfulSuggestion = true;
  if (booleanValue(data.dispersedByStrongWind)) metadata.dispersedByStrongWind = true;
  if (booleanValue(data.actionOrBonusActionOnly)) metadata.actionOrBonusActionOnly = true;
  if (booleanValue(data.removesExhaustion)) metadata.removesExhaustion = true;
  if (booleanValue(data.maximizeHitDiceHealing)) metadata.maximizeHitDiceHealing = true;
  if (booleanValue(data.noLethargyOnEnd)) metadata.noLethargyOnEnd = true;
  if (Number.isFinite(somaticSpellFailureChancePercent)) metadata.somaticSpellFailureChancePercent = somaticSpellFailureChancePercent;
  if (Number.isFinite(attackLimit)) metadata.attackLimit = attackLimit;
  const spell = stringValue(data.spell);
  const spellEffect = stringValue(data.spellEffect);
  const endsCondition = stringValue(data.endsCondition);
  const giantType = stringValue(data.giantType);
  const giantTypes = normalizeStringArray(data.giantTypes);
  const targetAttitude = stringValue(data.targetAttitude);
  const targetCreatureType = stringValue(data.targetCreatureType);
  const sizeChange = stringValue(data.sizeChange);
  const damageBonusFormula = stringValue(data.damageBonusFormula);
  const damagePenaltyFormula = stringValue(data.damagePenaltyFormula);
  const sensor = stringValue(data.sensor);
  const senseOptions = normalizeStringArray(data.senseOptions);
  if (spell) metadata.spell = spell;
  if (spellEffect) metadata.spellEffect = spellEffect;
  if (endsCondition) metadata.endsCondition = endsCondition;
  if (giantType) metadata.giantType = giantType;
  if (giantTypes.length > 0) metadata.giantTypes = giantTypes;
  if (targetAttitude) metadata.targetAttitude = targetAttitude;
  if (targetCreatureType) metadata.targetCreatureType = targetCreatureType;
  if (sizeChange) metadata.sizeChange = sizeChange;
  if (damageBonusFormula) metadata.damageBonusFormula = damageBonusFormula;
  if (damagePenaltyFormula) metadata.damagePenaltyFormula = damagePenaltyFormula;
  if (sensor) metadata.sensor = sensor;
  if (senseOptions.length > 0) metadata.senseOptions = senseOptions;
  if (booleanValue(data.canSwitchSenseAsBonusAction)) metadata.canSwitchSenseAsBonusAction = true;
  const obscurement = stringValue(data.obscurement);
  const suggestionLimit = stringValue(data.suggestionLimit);
  if (obscurement) metadata.obscurement = obscurement;
  if (suggestionLimit) metadata.suggestionLimit = suggestionLimit;
  if (booleanValue(data.hostileTargetSaveAdvantage)) metadata.hostileTargetSaveAdvantage = true;
  if (booleanValue(data.endsWhenDamagedByCasterOrAllies)) metadata.endsWhenDamagedByCasterOrAllies = true;
  const recharge = stringValue(data.recharge);
  const summary = stringValue(data.summary);
  const speciesSpellResource = stringValue(data.speciesSpellResource);
  const freeCastResource = stringValue(data.freeCastResource) ?? speciesSpellResource;
  if (recharge) metadata.recharge = recharge;
  if (summary) metadata.summary = summary;
  if (booleanValue(data.speciesSpell)) metadata.speciesSpell = true;
  if (freeCastResource) metadata.freeCastResource = freeCastResource;
  if (normalizeStringArray(data.freeCastResources).length > 0) metadata.freeCastResources = normalizeStringArray(data.freeCastResources);
  return metadata;
}

function dnd5eSrdEffectType(data: Record<string, unknown>): string {
  if (stringValue(data.bonusFormula)) return "bonus";
  if (stringValue(data.penaltyFormula)) return "penalty";
  if (stringValue(data.recurringHealingFormula) || stringValue(data.healing)) return "healing";
  if (stringValue(data.condition)) return "condition";
  return "utility";
}

function dnd5eSrdEffectSaveMetadata(actor: Actor, data: Record<string, unknown>, defaultSaveDcToSpellSaveDc: boolean): Record<string, unknown> {
  const save = recordValue(data.save);
  const ability = stringValue(save.ability);
  if (!ability) return {};
  const dc = numericValue(save.dc, numericValue(data.saveDc, Number.NaN));
  const hasDc = Number.isFinite(dc);
  return {
    ...save,
    ability,
    ...(hasDc || defaultSaveDcToSpellSaveDc ? { dc: hasDc ? dc : dnd5eSrdSpellSaveDc(actor, stringValue(data.spellcastingAbility)) } : {})
  };
}

export function dnd5eSrdMonsterActionRolls(actor: Actor): QuickRoll[] {
  const statBlock = dnd5eSrdMonsterStatBlockFromActor(actor);
  if (!statBlock) return [];
  const actions = Array.isArray(statBlock.actions) ? statBlock.actions.flatMap((action) => [recordValue(action)]) : [];
  const conditionRoll = dnd5eSrdD20Automation(actor, "attack-roll");
  return actions.flatMap((action) => {
    const name = stringValue(action.name);
    if (!name) return [];
    const id = slugId(name);
    const rolls: QuickRoll[] = [];
    const attackBonus = numericValue(action.attackBonus, Number.NaN);
    const attackBound = Number.isFinite(attackBonus);
    const kind = stringValue(action.kind);
    if (Number.isFinite(attackBonus)) {
      const sourceTags = stringValue(action.damageFormula) ? ["deals-damage"] : [];
      const metadata = {
        ...conditionRoll.metadata,
        effectKind: "attack" as const,
        continuation: dnd5eSrdAttackSourceContinuation(`monster:${id}`, sourceTags),
        attackType: "monster",
        ...(kind && kind.toLowerCase() !== "action" ? { action: kind } : {})
      };
      rolls.push({
        id: `monster-${id}-attack`,
        label: `${name} Attack`,
        formula: `${conditionRoll.d20}${formatSignedNumber(attackBonus + conditionRoll.modifier)}`,
        ...(Object.keys(metadata).length > 0 ? { metadata } : {})
      });
    }
    const damageFormula = stringValue(action.damageFormula);
    if (damageFormula) {
      const metadata = dnd5eSrdMonsterActionDamageMetadata(action, attackBound);
      const activation = stringValue(metadata.activation)?.toLowerCase();
      rolls.push({
        id: `monster-${id}-damage`,
        label: `${name} Damage`,
        formula: damageFormula,
        metadata: {
          ...metadata,
          effectKind: "damage",
          continuation: {
            role: "primary",
            family: `monster:${id}`,
            ...(activation === "on-hit" || activation === "follow-up" ? { activation } : {})
          }
        }
      });
    }
    const effectData = dnd5eSrdMonsterActionEffectData(action, attackBound);
    if (dnd5eSrdHasEffectRollData(effectData)) {
      const metadata = dnd5eSrdEffectMetadata(actor, effectData, false);
      const activation = stringValue(metadata.activation)?.toLowerCase();
      rolls.push({
        id: `monster-${id}-effect`,
        label: `${name} Effect`,
        formula: dnd5eSrdEffectFormula(effectData),
        metadata: {
          ...metadata,
          effectKind: "effect",
          continuation: {
            role: "effect",
            family: `monster:${id}`,
            ...(activation === "on-hit" || activation === "follow-up" ? { activation } : {})
          }
        }
      });
    }
    return rolls;
  });
}

function dnd5eSrdMonsterActionEffectData(action: Record<string, unknown>, attackBound: boolean): Record<string, unknown> {
  const kind = stringValue(action.kind);
  return {
    ...action,
    ...(kind ? { action: kind } : {}),
    ...(attackBound ? { activation: "on-hit" } : {})
  };
}

function dnd5eSrdMonsterActionDamageMetadata(action: Record<string, unknown>, attackBound: boolean): Record<string, unknown> {
  const save = recordValue(action.save);
  const condition = stringValue(action.condition);
  const recharge = stringValue(action.recharge);
  const summary = stringValue(action.summary);
  const kind = stringValue(action.kind);
  const includeSummary = booleanValue(action.summaryMetadata);
  const hasResolutionMetadata = Object.keys(save).length > 0 || Boolean(condition || recharge || (summary && includeSummary));
  if (!hasResolutionMetadata) return attackBound ? { activation: "on-hit" } : kind ? { action: kind } : {};
  const metadata: Record<string, unknown> = {};
  const range = stringValue(action.range);
  const damageType = stringValue(action.damageType);
  if (kind) metadata.action = kind;
  if (attackBound) metadata.activation = "on-hit";
  if (range) metadata.range = range;
  if (damageType) metadata.damageType = damageType;
  if (Object.keys(save).length > 0) metadata.save = save;
  if (condition) metadata.condition = condition;
  if (recharge) metadata.recharge = recharge;
  if (summary) metadata.summary = summary;
  return metadata;
}
function dnd5eSrdMonsterStatBlockFromActor(actor: Actor): Record<string, unknown> | undefined {
  const monster = recordValue(actor.data.monster);
  const statBlock = recordValue(monster.statBlock);
  return Array.isArray(statBlock.actions) ? statBlock : undefined;
}

type Dnd5eSrdD20Context = "ability-check" | "skill-check" | "tool-check" | "saving-throw" | "attack-roll" | "initiative";

interface Dnd5eSrdConditionEffect {
  id: string;
  sourceId: string;
  data: Record<string, unknown>;
}

function dnd5eSrdD20SourceLabel(sourceId: string): string {
  return dnd5eSrdCompendiumEntry(sourceId)?.name ?? titleCaseWords(sourceId);
}

function dnd5eSrdD20Automation(actor: Actor, context: Dnd5eSrdD20Context, ability?: string, featureAdvantageSources: string[] = []): Dnd5eSrdD20Automation {
  const conditions = normalizeConditionRecords(actor.data.conditions);
  const effects = dnd5eSrdConditionEffects(conditions);
  const conditionAdvantageSources = dnd5eSrdD20RollModeSources(effects, context, ability, "advantage");
  const conditionDisadvantageSources = dnd5eSrdD20RollModeSources(effects, context, ability, "disadvantage");
  const automaticFailureSources =
    context === "saving-throw" && ability
      ? effects.filter((effect) => normalizeStringArray(effect.data.savingThrowsFail).includes(ability)).map((effect) => effect.sourceId)
      : [];
  const exhaustionLevel = dnd5eSrdExhaustionLevel(conditions);
  return dnd5eSrdD20AutomationFromSources({
    conditionAdvantageSourceIds: conditionAdvantageSources,
    conditionDisadvantageSourceIds: conditionDisadvantageSources,
    conditionAdvantageSources: conditionAdvantageSources.map(dnd5eSrdD20SourceLabel),
    conditionDisadvantageSources: conditionDisadvantageSources.map(dnd5eSrdD20SourceLabel),
    featureAdvantageSources,
    automaticFailureSources,
    exhaustionLevel
  });
}

function dnd5eSrdD20RollModeSources(effects: Dnd5eSrdConditionEffect[], context: Dnd5eSrdD20Context, ability: string | undefined, mode: "advantage" | "disadvantage"): string[] {
  return uniqueStrings(
    effects
      .filter((effect) => {
        if (context === "attack-roll") return effect.data.attackRolls === mode;
        if (context === "ability-check") return effect.data.abilityChecks === mode;
        if (context === "skill-check") return effect.data.skillChecks === mode || effect.data.abilityChecks === mode;
        if (context === "tool-check") return effect.data.toolChecks === mode || effect.data.abilityChecks === mode;
        if (context === "initiative") return effect.data.initiative === mode;
        if (context === "saving-throw" && ability) {
          const key = mode === "advantage" ? "savingThrowsAdvantage" : "savingThrowsDisadvantage";
          return normalizeStringArray(effect.data[key]).includes(ability);
        }
        return false;
      })
      .map((effect) => effect.sourceId)
  );
}

function dnd5eSrdConditionEffects(conditions: NormalizedConditionRecord[]): Dnd5eSrdConditionEffect[] {
  const effects: Dnd5eSrdConditionEffect[] = [];
  const visited = new Set<string>();
  const visit = (id: string, sourceId: string) => {
    const key = `${sourceId}:${id}`;
    if (visited.has(key)) return;
    visited.add(key);
    const entry = dnd5eSrdCompendiumEntry(id);
    if (!entry || entry.type !== "condition") return;
    const data = recordValue(entry.data);
    effects.push({ id, sourceId, data });
    for (const included of normalizeStringArray(data.includes)) visit(included, sourceId);
  };
  for (const condition of conditions) visit(condition.id, condition.id);
  return effects;
}

function dnd5eSrdExhaustionLevel(conditions: NormalizedConditionRecord[]): number {
  const exhaustion = conditions.find((condition) => condition.id === "exhaustion");
  return exhaustion ? clampInteger(exhaustion.level, 1, 6, 1) : 0;
}

export function dnd5eSrdAbilityCheck(actor: Actor, ability: string): QuickRoll {
  const modifier = genericFantasyAttributeModifier(actor, ability);
  const label = `${ability.charAt(0).toUpperCase()}${ability.slice(1)} Check`;
  const conditionRoll = dnd5eSrdD20Automation(actor, "ability-check", ability, ability === "strength" && dnd5eSrdActiveRageEffect(actor) ? ["Rage"] : []);
  return {
    id: `ability-${ability}`,
    label,
    formula: `${conditionRoll.d20}${formatSignedNumber(modifier + conditionRoll.modifier)}`,
    ...(conditionRoll.metadata ? { metadata: conditionRoll.metadata } : {})
  };
}

export function dnd5eSrdInitiativeRoll(actor: Actor): QuickRoll {
  const conditionRoll = dnd5eSrdD20Automation(actor, "initiative", "dexterity");
  const remarkableAthlete = dnd5eSrdHasChampionRemarkableAthlete(actor) ? dnd5eSrdFeatureAdvantageRoll(conditionRoll, "Remarkable Athlete") : conditionRoll;
  const statBlockBonus = dnd5eSrdExactMonsterInitiativeBonus(actor);
  const baseBonus = statBlockBonus ?? genericFantasyAttributeModifier(actor, "dexterity");
  const metadata = remarkableAthlete.metadata || statBlockBonus !== undefined
    ? { ...remarkableAthlete.metadata, ...(statBlockBonus !== undefined ? { statBlockBonus, bonusSource: "monsterStatBlock" } : {}) }
    : undefined;
  return {
    id: "initiative",
    label: "Initiative",
    formula: `${remarkableAthlete.d20}${formatSignedNumber(baseBonus + remarkableAthlete.modifier)}`,
    ...(metadata ? { metadata } : {})
  };
}

function dnd5eSrdSaveFeatureAdvantageSources(actor: Actor, ability: string): string[] {
  const dangerSense = ability === "dexterity" && dnd5eSrdHasDangerSense(actor) && !dnd5eSrdConditionEffects(normalizeConditionRecords(actor.data.conditions)).some((effect) => effect.id === "incapacitated");
  const gnomishCunning = ["intelligence", "wisdom", "charisma"].includes(ability) && dnd5eSrdHasGnomeGnomishCunning(actor);
  const rage = ability === "strength" && Boolean(dnd5eSrdActiveRageEffect(actor));
  return [...(dangerSense ? ["Danger Sense"] : []), ...(gnomishCunning ? ["Gnomish Cunning"] : []), ...(rage ? ["Rage"] : [])];
}

export function dnd5eSrdSavingThrow(actor: Actor, ability: string, items: Item[] = []): QuickRoll {
  const modifier = genericFantasyAttributeModifier(actor, ability);
  const proficiencyBonus = dnd5eSrdSaveProficiencies(actor).includes(ability) ? dnd5eSrdProficiencyBonus(actor) : 0;
  const statBlockBonus = dnd5eSrdExactMonsterSaveBonus(actor, ability);
  const baseBonus = statBlockBonus ?? modifier + proficiencyBonus;
  const itemBonus = dnd5eSrdEquippedItemNumericBonus(actor, items, "savingThrowBonus").total;
  const bonus = dnd5eSrdActorConditions(actor).some((condition) => condition.id === "blessed") ? "+1d4" : "";
  const label = `${ability.charAt(0).toUpperCase()}${ability.slice(1)} Save`;
  const conditionRoll = dnd5eSrdD20Automation(actor, "saving-throw", ability, dnd5eSrdSaveFeatureAdvantageSources(actor, ability));
  const dangerSense = conditionRoll.advantageSources.includes("Danger Sense");
  const gnomishCunning = conditionRoll.advantageSources.includes("Gnomish Cunning");
  const metadata = conditionRoll.metadata || itemBonus !== 0 || statBlockBonus !== undefined
    ? { ...conditionRoll.metadata, ...(dangerSense ? { exceptConditions: ["Incapacitated"] } : {}), ...(gnomishCunning ? { savingThrows: ["intelligence", "wisdom", "charisma"] } : {}), ...(itemBonus !== 0 ? { itemBonus } : {}), ...(statBlockBonus !== undefined ? { statBlockBonus, bonusSource: "monsterStatBlock" } : {}) }
    : undefined;
  return {
    id: `save-${ability}`,
    label,
    formula: conditionRoll.automaticFailure ? "0" : `${conditionRoll.d20}${formatSignedNumber(baseBonus + itemBonus + conditionRoll.modifier)}${bonus}`,
    ...(metadata ? { metadata } : {})
  };
}

export function dnd5eSrdSkillCheck(actor: Actor, skillId: string): QuickRoll {
  const skill = dnd5eSrdSkillDefinition(skillId);
  const modifier = genericFantasyAttributeModifier(actor, skill.ability);
  const proficiencyMultiplier = dnd5eSrdSkillProficiencyMultiplier(actor, skill.id);
  const statBlockBonus = dnd5eSrdExactMonsterSkillBonus(actor, skill.id);
  const jackOfAllTradesBonus = statBlockBonus === undefined && proficiencyMultiplier === 0 && dnd5eSrdHasJackOfAllTrades(actor) ? Math.floor(dnd5eSrdProficiencyBonus(actor) / 2) : 0;
  const baseBonus = statBlockBonus ?? modifier + proficiencyMultiplier * dnd5eSrdProficiencyBonus(actor) + jackOfAllTradesBonus;
  const conditionRoll = dnd5eSrdD20Automation(actor, "skill-check", skill.ability, skill.ability === "strength" && dnd5eSrdActiveRageEffect(actor) ? ["Rage"] : []);
  const skillRoll = skill.id === "athletics" && dnd5eSrdHasChampionRemarkableAthlete(actor) ? dnd5eSrdFeatureAdvantageRoll(conditionRoll, "Remarkable Athlete") : conditionRoll;
  const metadata = skillRoll.metadata || jackOfAllTradesBonus > 0 || statBlockBonus !== undefined
    ? { ...skillRoll.metadata, ...(jackOfAllTradesBonus > 0 ? { feature: "Jack of All Trades", bonus: jackOfAllTradesBonus } : {}), ...(statBlockBonus !== undefined ? { statBlockBonus, bonusSource: "monsterStatBlock" } : {}) }
    : undefined;
  return {
    id: `skill-${skill.id}`,
    label: `${skill.label} Check`,
    formula: `${skillRoll.d20}${formatSignedNumber(baseBonus + skillRoll.modifier)}`,
    ...(metadata ? { metadata } : {})
  };
}

export function dnd5eSrdToolCheck(actor: Actor, toolId: string): QuickRoll {
  const tool = dnd5eSrdToolDefinition(toolId);
  const modifier = genericFantasyAttributeModifier(actor, tool.ability);
  const proficiencyMultiplier = dnd5eSrdToolProficiencyMultiplier(actor, tool.id);
  const conditionRoll = dnd5eSrdD20Automation(actor, "tool-check", tool.ability, tool.ability === "strength" && dnd5eSrdActiveRageEffect(actor) ? ["Rage"] : []);
  return {
    id: `tool-${tool.id}`,
    label: `${tool.label} Check`,
    formula: `${conditionRoll.d20}${formatSignedNumber(modifier + proficiencyMultiplier * dnd5eSrdProficiencyBonus(actor) + conditionRoll.modifier)}`,
    ...(conditionRoll.metadata ? { metadata: conditionRoll.metadata } : {})
  };
}

export function dnd5eSrdDeathSavingThrow(actor: Actor): QuickRoll {
  const conditionRoll = dnd5eSrdD20Automation(actor, "saving-throw");
  const blessed = dnd5eSrdActorConditions(actor).some((condition) => condition.id === "blessed") ? "+1d4" : "";
  return {
    id: DND_5E_SRD_DEATH_SAVE_ROLL_ID,
    label: "Death Saving Throw",
    formula: `${conditionRoll.d20}${conditionRoll.modifier !== 0 ? formatSignedNumber(conditionRoll.modifier) : ""}${blessed}`,
    metadata: {
      ...conditionRoll.metadata,
      save: { dc: 10, success: "one success", failure: "one failure" },
      criticalSuccess: "regain 1 hit point",
      criticalFailure: "two failures",
      successesToStabilize: 3,
      failuresToDie: 3
    }
  };
}

export function dnd5eSrdConcentrationDc(damageTaken?: number): number {
  if (damageTaken === undefined || !Number.isFinite(damageTaken)) return 10;
  return Math.min(30, Math.max(10, Math.floor(Math.max(0, damageTaken) / 2)));
}

export function dnd5eSrdConcentrationCheck(actor: Actor, damageTaken?: number, items: Item[] = []): QuickRoll {
  const save = dnd5eSrdSavingThrow(actor, "constitution", items);
  const dc = dnd5eSrdConcentrationDc(damageTaken);
  return {
    ...save,
    id: DND_5E_SRD_CONCENTRATION_ROLL_ID,
    label: "Concentration Check",
    metadata: {
      ...save.metadata,
      concentration: true,
      save: { ability: "constitution", dc, rule: "DC 10 or half the damage taken, whichever is higher (max 30)" },
      ...(damageTaken !== undefined ? { triggerDamage: damageTaken } : {})
    }
  };
}

export function dnd5eSrdUnarmedStrike(actor: Actor): QuickRoll {
  const strengthModifier = genericFantasyAttributeModifier(actor, "strength");
  const dc = 8 + strengthModifier + dnd5eSrdProficiencyBonus(actor);
  const rageDamageBonus = dnd5eSrdRageDamageBonusForRoll(actor, [], DND_5E_SRD_UNARMED_STRIKE_ROLL_ID);
  return {
    id: DND_5E_SRD_UNARMED_STRIKE_ROLL_ID,
    label: "Unarmed Strike Damage",
    formula: String(Math.max(0, 1 + strengthModifier) + rageDamageBonus),
    metadata: {
      effectKind: "damage",
      attackType: "unarmed",
      continuation: dnd5eSrdAttackSourceContinuation(undefined, ["deals-damage", ...(dnd5eSrdActiveRageEffect(actor) ? ["rage-active"] : [])], true),
      damageType: "bludgeoning",
      ability: "strength",
      ...(rageDamageBonus > 0 ? { rageDamageBonus, rageSource: "Rage" } : {}),
      grapple: { save: { ability: "strength or dexterity", dc }, targetSizeLimit: "no more than one size larger", escape: "repeat the save at the end of each of its turns" },
      shove: { save: { ability: "strength or dexterity", dc }, effect: "push 5 feet away or knock Prone", targetSizeLimit: "no more than one size larger" }
    }
  };
}

export function dnd5eSrdCoreCombatRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  return [dnd5eSrdDeathSavingThrow(actor), dnd5eSrdConcentrationCheck(actor, undefined, items), dnd5eSrdUnarmedStrike(actor)];
}

export interface Dnd5eSrdHitDicePool {
  className: string;
  size: string;
  current: number;
  max: number;
}

function dnd5eSrdHitDieFaces(size: string): number {
  const match = /^d(\d+)$/i.exec(size.trim());
  return match ? Number(match[1]) : 0;
}

function dnd5eSrdPrimaryClassForHitDice(actor: Actor, classes: Dnd5eSrdClassLevel[]): string {
  const actorClass = stringValue(actor.data.class);
  if (actorClass && classes.some((entry) => entry.className === actorClass)) return actorClass;
  return [...classes].sort((left, right) => right.level - left.level)[0]?.className ?? "Fighter";
}

function dnd5eSrdAggregateHitDiceFromPools(actor: Actor, pools: Dnd5eSrdHitDicePool[], primaryClassName: string): { current: number; max: number; size: string } {
  return {
    current: pools.reduce((sum, pool) => sum + pool.current, 0),
    max: pools.reduce((sum, pool) => sum + pool.max, 0),
    size: dnd5eSrdClassHitDieSize(primaryClassName, actor)
  };
}

function dnd5eSrdApplyHitDicePoolDelta(pools: Dnd5eSrdHitDicePool[], delta: number): Dnd5eSrdHitDicePool[] {
  if (delta === 0) return pools.map((pool) => ({ ...pool }));
  const next = pools.map((pool) => ({ ...pool }));
  const indexes = next
    .map((pool, index) => ({ index, faces: dnd5eSrdHitDieFaces(pool.size) }))
    .sort((left, right) => right.faces - left.faces || left.index - right.index)
    .map((entry) => entry.index);
  let remaining = Math.abs(delta);
  for (const index of indexes) {
    if (remaining <= 0) break;
    const pool = next[index]!;
    const room = delta > 0 ? pool.max - pool.current : pool.current;
    const amount = Math.min(room, remaining);
    if (amount <= 0) continue;
    pool.current += delta > 0 ? amount : -amount;
    remaining -= amount;
  }
  return next;
}

function dnd5eSrdLegacyHitDicePools(actor: Actor, classes: Dnd5eSrdClassLevel[]): Dnd5eSrdHitDicePool[] {
  const totalMax = classes.reduce((sum, entry) => sum + entry.level, 0);
  const hitDice = recordValue(actor.data.hitDice);
  const aggregateCurrent = Math.max(0, Math.min(totalMax, numericValue(hitDice.current, totalMax)));
  const primaryClassName = dnd5eSrdPrimaryClassForHitDice(actor, classes);
  const pools = classes.map((entry) => ({ className: entry.className, size: dnd5eSrdClassHitDieSize(entry.className, actor), current: entry.level, max: entry.level }));
  let deficit = Math.max(0, totalMax - aggregateCurrent);
  const ordered = [primaryClassName, ...classes.map((entry) => entry.className).filter((className) => className !== primaryClassName)];
  for (const className of ordered) {
    if (deficit <= 0) break;
    const pool = pools.find((entry) => entry.className === className);
    if (!pool) continue;
    const spent = Math.min(pool.current, deficit);
    pool.current -= spent;
    deficit -= spent;
  }
  return pools;
}

function dnd5eSrdStoredHitDicePools(actor: Actor, classes: Dnd5eSrdClassLevel[]): Dnd5eSrdHitDicePool[] | undefined {
  if (!Array.isArray(actor.data.hitDicePools)) return undefined;
  const stored = actor.data.hitDicePools.flatMap((entry) => {
    const record = recordValue(entry);
    const className = stringValue(record.className);
    if (!className) return [];
    return [{ className, current: numericValue(record.current, 0) }];
  });
  if (stored.length === 0) return undefined;
  const pools = classes.map((entry) => {
    const current = Math.max(0, Math.min(entry.level, numericValue(stored.find((pool) => pool.className === entry.className)?.current, entry.level)));
    return { className: entry.className, size: dnd5eSrdClassHitDieSize(entry.className, actor), current, max: entry.level };
  });
  const aggregate = recordValue(actor.data.hitDice);
  const max = pools.reduce((sum, pool) => sum + pool.max, 0);
  const desiredCurrent = Math.max(0, Math.min(max, numericValue(aggregate.current, pools.reduce((sum, pool) => sum + pool.current, 0))));
  const current = pools.reduce((sum, pool) => sum + pool.current, 0);
  return dnd5eSrdApplyHitDicePoolDelta(pools, desiredCurrent - current);
}

function dnd5eSrdHitDicePoolsForClasses(actor: Actor, classes: Dnd5eSrdClassLevel[]): Dnd5eSrdHitDicePool[] {
  if (classes.length <= 1) return [];
  return dnd5eSrdStoredHitDicePools(actor, classes) ?? dnd5eSrdLegacyHitDicePools(actor, classes);
}

export function dnd5eSrdHitDicePools(actor: Actor): Dnd5eSrdHitDicePool[] {
  return dnd5eSrdHitDicePoolsForClasses(actor, dnd5eSrdActorClassLevels(actor));
}


export interface Dnd5eSrdClassAdvancementProfile {
  id: string;
  name: string;
  custom: boolean;
  hitDie: Dnd5eSrdHitDieSize;
  featLevels: number[];
  subclassSelectionLevel: number;
  spellcastingProgression: "none" | "full" | "half" | "third" | "pact";
  features: Array<{ level: number; name: string; description?: string }>;
  primaryAbilities: string[];
  multiclassPrerequisiteMode: "all" | "any";
  multiclassPrerequisites: Array<{ ability: string; minimum: number }>;
}

const dnd5eSrdStandardClassNames = Object.keys(dnd5eSrdMulticlassPrerequisites);

function dnd5eSrdCustomCatalogEntries(actor: Actor, key: "dnd5eCustomClasses" | "dnd5eCustomSubclasses", kind: "class" | "subclass"): Record<string, unknown>[] {
  const entries = actor.data[key];
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry) => {
    const value = recordValue(entry);
    const data = recordValue(value.data);
    const provenance = recordValue(value.provenance);
    return value.type === kind
      && data.customContentKind === kind
      && data.builderSchemaVersion === "1.0.0"
      && provenance.sourceKind === "user"
      && provenance.systemId === DND_5E_SRD_SYSTEM_ID
      ? [value]
      : [];
  });
}

function dnd5eSrdCustomClassProfile(actor: Actor, selection: string): Dnd5eSrdClassAdvancementProfile | undefined {
  const normalized = selection.trim().toLowerCase();
  for (const entry of dnd5eSrdCustomCatalogEntries(actor, "dnd5eCustomClasses", "class")) {
    const id = stringValue(entry.id);
    const name = stringValue(entry.name);
    if (!id || !name || (id.toLowerCase() !== normalized && name.toLowerCase() !== normalized)) continue;
    const data = recordValue(entry.data);
    const hitDie = stringValue(data.hitDie);
    if (hitDie !== "d6" && hitDie !== "d8" && hitDie !== "d10" && hitDie !== "d12") continue;
    const progression = stringValue(data.spellcastingProgression);
    const spellcastingProgression = progression === "full" || progression === "half" || progression === "third" || progression === "pact" ? progression : "none";
    const features = Array.isArray(data.features) ? data.features.flatMap((raw) => {
      const feature = recordValue(raw);
      const level = Math.floor(numericValue(feature.level, 0));
      const featureName = stringValue(feature.name);
      const description = stringValue(feature.description);
      return level >= 1 && level <= 20 && featureName ? [{ level, name: featureName, ...(description ? { description } : {}) }] : [];
    }) : [];
    const featLevels = Array.isArray(data.featLevels)
      ? [...new Set(data.featLevels.filter((level): level is number => Number.isInteger(level) && level >= 1 && level <= 20))].sort((left, right) => left - right)
      : [4, 8, 12, 16, 19];
    const multiclassPrerequisites = Array.isArray(data.multiclassPrerequisites) ? data.multiclassPrerequisites.flatMap((raw) => {
      const requirement = recordValue(raw);
      const ability = stringValue(requirement.ability)?.toLowerCase();
      const minimum = Math.floor(numericValue(requirement.minimum, 0));
      return ability && dnd5eSrdAbilityNames.includes(ability) && minimum >= 1 && minimum <= 30 ? [{ ability, minimum }] : [];
    }) : [];
    return {
      id,
      name,
      custom: true,
      hitDie,
      featLevels,
      subclassSelectionLevel: Math.max(1, Math.min(20, Math.floor(numericValue(data.subclassSelectionLevel, 3)))),
      spellcastingProgression,
      features,
      primaryAbilities: normalizeStringArray(data.primaryAbilities).map((ability) => ability.toLowerCase()).filter((ability) => dnd5eSrdAbilityNames.includes(ability)),
      multiclassPrerequisiteMode: data.multiclassPrerequisiteMode === "any" ? "any" : "all",
      multiclassPrerequisites,
    };
  }
  return undefined;
}

/** Versioned class progression used by advancement; custom entries must be explicitly attached to the actor. */
export function dnd5eSrdClassAdvancementProfile(actor: Actor, className: string): Dnd5eSrdClassAdvancementProfile | undefined {
  const standard = dnd5eSrdStandardClassNames.find((name) => name.toLowerCase() === className.trim().toLowerCase());
  if (standard) {
    return {
      id: standard.toLowerCase(),
      name: standard,
      custom: false,
      hitDie: dnd5eSrdHitDieSize(standard),
      featLevels: [4, 8, 12, 16, 19, ...(standard === "Fighter" ? [6, 14] : []), ...(standard === "Rogue" ? [10] : [])].sort((left, right) => left - right),
      subclassSelectionLevel: 3,
      spellcastingProgression: dnd5eSrdFullCasterClasses.includes(standard) ? "full" : dnd5eSrdHalfCasterClasses.includes(standard) ? "half" : standard === "Warlock" ? "pact" : "none",
      features: [],
      primaryAbilities: [dnd5eSrdPrimaryAbility(standard)],
      multiclassPrerequisiteMode: dnd5eSrdMulticlassPrerequisites[standard]?.any ? "any" : "all",
      multiclassPrerequisites: structuredClone(dnd5eSrdMulticlassPrerequisites[standard]?.any ?? dnd5eSrdMulticlassPrerequisites[standard]?.all ?? []),
    };
  }
  return dnd5eSrdCustomClassProfile(actor, className);
}

/** Standard and actor-attached user-authored subclass options for one class. */
export function dnd5eSrdSubclassOptionsForActor(actor: Actor, className: string): Dnd5eSrdSubclassOption[] {
  const standard = DND_5E_SRD_SUBCLASS_OPTIONS.filter((option) => option.className.toLowerCase() === className.toLowerCase());
  const custom = dnd5eSrdCustomCatalogEntries(actor, "dnd5eCustomSubclasses", "subclass").flatMap((entry) => {
    const id = stringValue(entry.id);
    const name = stringValue(entry.name);
    const data = recordValue(entry.data);
    const parentClass = stringValue(data.parentClass);
    const selectionLevel = Math.floor(numericValue(data.selectionLevel, 0));
    if (!id || !name || !parentClass || parentClass.toLowerCase() !== className.toLowerCase() || selectionLevel < 1 || selectionLevel > 20 || !Array.isArray(data.features)) return [];
    const grouped = new Map<number, string[]>();
    for (const raw of data.features) {
      const feature = recordValue(raw);
      const level = Math.floor(numericValue(feature.level, 0));
      const featureName = stringValue(feature.name);
      if (level < 1 || level > 20 || !featureName) continue;
      grouped.set(level, [...new Set([...(grouped.get(level) ?? []), featureName])]);
    }
    const summary = stringValue(data.summary);
    const alwaysPreparedSpells = normalizeStringArray(data.alwaysPreparedSpells);
    return [{
      id,
      name,
      className,
      selectionLevel,
      ...(summary ? { summary } : {}),
      ...(alwaysPreparedSpells.length > 0 ? { alwaysPreparedSpells } : {}),
      features: [...grouped.entries()].sort(([left], [right]) => left - right).map(([level, names]) => ({ level, names }))
    }];
  });
  return [...standard, ...custom].sort((left, right) => left.name.localeCompare(right.name));
}

function dnd5eSrdSubclassOptionForActor(actor: Actor, className: string, selection: string): Dnd5eSrdSubclassOption | undefined {
  const normalized = selection.trim().toLowerCase();
  return dnd5eSrdSubclassOptionsForActor(actor, className).find((option) => option.id.toLowerCase() === normalized || option.name.toLowerCase() === normalized);
}

/** Class advanced by the SDK's plain `level-up` path, including multiclass tie-breaking. */
export function dnd5eSrdAdvancementClassName(actor: Actor): string {
  return [...dnd5eSrdActorClassLevels(actor)].sort((left, right) => right.level - left.level)[0]?.className
    ?? stringValue(actor.data.class)
    ?? "Fighter";
}

/** Hit Point Die used by a class for advancement and Short Rest recovery. */
export function dnd5eSrdClassHitDieSize(className: string, actor?: Actor): Dnd5eSrdHitDieSize {
  return actor ? dnd5eSrdClassAdvancementProfile(actor, className)?.hitDie ?? dnd5eSrdHitDieSize(className) : dnd5eSrdHitDieSize(className);
}

export function dnd5eSrdMeetsMulticlassPrerequisite(actor: Actor, className: string): { eligible: boolean; requirement: string; missing: string[] } {
  const standardName = Object.keys(dnd5eSrdMulticlassPrerequisites).find((name) => name.toLowerCase() === className.toLowerCase());
  const standard = standardName ? dnd5eSrdMulticlassPrerequisites[standardName] : undefined;
  const custom = standard ? undefined : dnd5eSrdCustomClassProfile(actor, className);
  const customChecks = custom?.multiclassPrerequisites ?? [];
  if (!standard && (!custom || customChecks.length === 0)) return { eligible: false, requirement: custom ? "Authored multiclass prerequisites" : "Unknown class", missing: [className] };
  const prerequisite = standard ?? (custom?.multiclassPrerequisiteMode === "any" ? { any: customChecks } : { all: customChecks });
  const attributes = recordValue(actor.data.attributes);
  const scoreOf = (ability: string) => numericValue(attributes[ability], 10);
  const describe = (checks: Array<{ ability: string; minimum: number }>, joiner: string) => checks.map((check) => `${titleCaseWords(check.ability)} ${check.minimum}`).join(joiner);
  if (prerequisite.any) {
    const eligible = prerequisite.any.some((check) => scoreOf(check.ability) >= check.minimum);
    return {
      eligible,
      requirement: describe(prerequisite.any, " or "),
      missing: eligible ? [] : prerequisite.any.map((check) => titleCaseWords(check.ability))
    };
  }
  const checks = prerequisite.all ?? [];
  const missing = checks.filter((check) => scoreOf(check.ability) < check.minimum).map((check) => titleCaseWords(check.ability));
  return { eligible: missing.length === 0, requirement: describe(checks, " and "), missing };
}

export function dnd5eSrdCanMulticlassInto(actor: Actor, targetClassName: string): { eligible: boolean; reasons: string[] } {
  const reasons: string[] = [];
  for (const entry of dnd5eSrdActorClassLevels(actor)) {
    const current = dnd5eSrdMeetsMulticlassPrerequisite(actor, entry.className);
    if (!current.eligible) reasons.push(`Current class ${entry.className} requires ${current.requirement}`);
  }
  const target = dnd5eSrdMeetsMulticlassPrerequisite(actor, targetClassName);
  if (!target.eligible) reasons.push(`${targetClassName} requires ${target.requirement}`);
  return { eligible: reasons.length === 0, reasons };
}

export function dnd5eSrdMulticlassCasterLevel(classes: Dnd5eSrdClassLevel[], actor?: Actor): number {
  return classes.reduce((total, entry) => {
    const level = Math.max(0, Math.floor(entry.level));
    if (dnd5eSrdFullCasterClasses.includes(entry.className)) return total + level;
    // SRD 5.2.1 multiclass spellcasting adds HALF of Paladin/Ranger levels, rounded up.
    if (dnd5eSrdHalfCasterClasses.includes(entry.className)) return total + Math.ceil(level / 2);
    const progression = actor ? dnd5eSrdCustomClassProfile(actor, entry.className)?.spellcastingProgression : undefined;
    if (progression === "full") return total + level;
    if (progression === "half") return total + Math.ceil(level / 2);
    if (progression === "third") return total + Math.ceil(level / 3);
    return total;
  }, 0);
}


export function dnd5eSrdMulticlassSpellSlots(classes: Dnd5eSrdClassLevel[], actor?: Actor): Record<string, { current: number; max: number; recovery: "long" }> {
  const casterLevel = Math.min(20, dnd5eSrdMulticlassCasterLevel(classes, actor));
  if (casterLevel < 1) return {};
  const row = dnd5eSrdMulticlassSlotTable[casterLevel - 1] ?? [];
  return Object.fromEntries(row.map((max, index) => [`level${index + 1}`, { current: max, max, recovery: "long" as const }]));
}

export function dnd5eSrdMulticlassSpellcasting(actor: Actor): {
  classes: Dnd5eSrdClassLevel[];
  casterLevel: number;
  slots: Record<string, { current: number; max: number; recovery: "long" }>;
  warlockLevels: number;
  pactSlots: Record<string, Record<string, unknown> & { current: number; max: number }>;
} {
  const classes = dnd5eSrdActorClassLevels(actor);
  const warlockLevels = classes.filter((entry) => entry.className === "Warlock").reduce((total, entry) => total + entry.level, 0);
  return {
    classes,
    casterLevel: dnd5eSrdMulticlassCasterLevel(classes, actor),
    slots: dnd5eSrdMulticlassSpellSlots(classes, actor),
    warlockLevels,
    pactSlots: warlockLevels > 0
      ? normalizeExactResourcePools(actor.data.pactSlots, defaultDnd5eSrdWarlockPactMagicSlots(warlockLevels), { raiseMaxToDefault: true })
      : {}
  };
}


/** Class-aware replacement for the legacy shared ASI-level list. */
export function dnd5eSrdAdvancementFeatGrant(className: string, classLevel: number, actor?: Actor): "general" | "epic-boon" | undefined {
  const custom = actor ? dnd5eSrdCustomClassProfile(actor, className) : undefined;
  if (custom) return custom.featLevels.includes(classLevel) ? (classLevel === 19 ? "epic-boon" : "general") : undefined;
  return dnd5eSrdFeatGrantAtClassLevel(className, classLevel);
}

export interface Dnd5eSrdFeat {
  id: string;
  name: string;
  category: "general" | "fighting-style" | "epic-boon";
  summary: string;
  data: Record<string, unknown>;
}

export interface Dnd5eSrdAdvancementFeatContext {
  /** The class level granted by the advancement being evaluated. */
  nextClassLevel: number;
  /** The character's total level after the advancement is applied. */
  nextCharacterLevel: number;
}

export interface Dnd5eSrdFeatEligibility {
  featId: string;
  eligible: boolean;
  reasons: string[];
}

export function dnd5eSrdGeneralFeats(): Dnd5eSrdFeat[] {
  return [
    { id: "ability-score-improvement", name: "Ability Score Improvement", category: "general", summary: "Increase one ability score by 2, or two ability scores by 1 each (maximum 20).", data: { abilityPoints: 2, maximumScore: 20, repeatable: true } },
    { id: "grappler", name: "Grappler", category: "general", summary: "+1 Strength or Dexterity; advantage on attacks against creatures you grapple; move grappled creatures at full speed.", data: { prerequisite: { minimumLevel: 4, anyAbility: ["strength", "dexterity"], minimumScore: 13 }, abilityChoices: ["strength", "dexterity"], abilityIncrease: 1, attacksAgainstGrappled: "advantage", fullSpeedGrappleDrag: true } },
    { id: "fighting-style-archery", name: "Fighting Style: Archery", category: "fighting-style", summary: "+2 bonus to attack rolls with ranged weapons.", data: { rangedAttackBonus: 2 } },
    { id: "fighting-style-blind-fighting", name: "Fighting Style: Blind Fighting", category: "fighting-style", summary: "Blindsight with a range of 10 feet.", data: { blindsightFt: 10 } },
    { id: "fighting-style-defense", name: "Fighting Style: Defense", category: "fighting-style", summary: "+1 bonus to AC while wearing armor.", data: { armoredAcBonus: 1 } },
    { id: "fighting-style-dueling", name: "Fighting Style: Dueling", category: "fighting-style", summary: "+2 damage with a melee weapon held in one hand and no other weapons.", data: { oneHandedMeleeDamageBonus: 2 } },
    { id: "fighting-style-great-weapon-fighting", name: "Fighting Style: Great Weapon Fighting", category: "fighting-style", summary: "Treat 1s and 2s on damage dice as 3s with two-handed melee weapons.", data: { minimumDamageDieResult: 3, requires: "two-handed or versatile melee weapon" } },
    { id: "fighting-style-interception", name: "Fighting Style: Interception", category: "fighting-style", summary: "Reaction to reduce damage to a nearby creature by 1d10 + proficiency bonus.", data: { reaction: true, reductionFormula: "1d10+@proficiencyBonus", rangeFt: 5 } },
    { id: "fighting-style-protection", name: "Fighting Style: Protection", category: "fighting-style", summary: "Reaction with a shield to impose disadvantage on an attack against a nearby creature.", data: { reaction: true, requiresShield: true, rangeFt: 5, imposes: "disadvantage" } },
    { id: "fighting-style-thrown-weapon-fighting", name: "Fighting Style: Thrown Weapon Fighting", category: "fighting-style", summary: "+2 damage with thrown weapon attacks.", data: { thrownDamageBonus: 2 } },
    { id: "fighting-style-two-weapon-fighting", name: "Fighting Style: Two-Weapon Fighting", category: "fighting-style", summary: "Add your ability modifier to the damage of the extra attack of two-weapon fighting.", data: { offhandDamageAddsAbilityModifier: true } },
    { id: "fighting-style-unarmed-fighting", name: "Fighting Style: Unarmed Fighting", category: "fighting-style", summary: "Unarmed strikes deal 1d6 (1d8 with both hands free); 1d4 damage to grappled creatures at the start of your turn.", data: { unarmedDamageFormula: "1d6", bothHandsFreeFormula: "1d8", grappleDamageFormula: "1d4" } },
    { id: "boon-of-combat-prowess", name: "Boon of Combat Prowess", category: "epic-boon", summary: "+1 to an ability score (max 30); once per turn, turn a missed melee attack into a hit.", data: { abilityIncrease: 1, maximumScore: 30, missToHitPerTurn: 1 } },
    { id: "boon-of-dimensional-travel", name: "Boon of Dimensional Travel", category: "epic-boon", summary: "+1 to an ability score (max 30); teleport 30 feet after the Attack or Magic action.", data: { abilityIncrease: 1, maximumScore: 30, teleportFt: 30 } },
    { id: "boon-of-energy-resistance", name: "Boon of Energy Resistance", category: "epic-boon", summary: "+1 to an ability score (max 30); resistance to two damage types of your choice.", data: { abilityIncrease: 1, maximumScore: 30, resistanceChoices: 2 } },
    { id: "boon-of-fate", name: "Boon of Fate", category: "epic-boon", summary: "+1 to an ability score (max 30); add or subtract 2d4 from a nearby d20 test after seeing the roll.", data: { abilityIncrease: 1, maximumScore: 30, fateFormula: "2d4", rangeFt: 60, recovery: "short" } },
    { id: "boon-of-fortitude", name: "Boon of Fortitude", category: "epic-boon", summary: "+1 to an ability score (max 30); hit point maximum increases by 40; regain extra hit points when healed.", data: { abilityIncrease: 1, maximumScore: 30, hpMaximumBonus: 40 } },
    { id: "boon-of-irresistible-offense", name: "Boon of Irresistible Offense", category: "epic-boon", summary: "+1 to Strength or Dexterity (max 30); your weapon damage bypasses resistance.", data: { abilityChoices: ["strength", "dexterity"], abilityIncrease: 1, maximumScore: 30, bypassesResistance: true } },
    { id: "boon-of-recovery", name: "Boon of Recovery", category: "epic-boon", summary: "+1 to an ability score (max 30); drop to 1 HP instead of 0 once per long rest; regain hit dice.", data: { abilityIncrease: 1, maximumScore: 30, deathWard: true, recovery: "long" } },
    { id: "boon-of-skill", name: "Boon of Skill", category: "epic-boon", summary: "+1 to an ability score (max 30); gain proficiency in all skills.", data: { abilityIncrease: 1, maximumScore: 30, allSkillProficiency: true } },
    { id: "boon-of-speed", name: "Boon of Speed", category: "epic-boon", summary: "+1 to an ability score (max 30); speed increases by 30 feet; Disengage as a bonus action.", data: { abilityIncrease: 1, maximumScore: 30, speedBonusFt: 30 } },
    { id: "boon-of-spell-recall", name: "Boon of Spell Recall", category: "epic-boon", summary: "+1 to an ability score (max 30); casting a level 1-4 spell can avoid expending the slot.", data: { abilityIncrease: 1, maximumScore: 30, freeSlotChance: "d4 matching slot level", slotLevels: [1, 2, 3, 4] } },
    { id: "boon-of-the-night-spirit", name: "Boon of the Night Spirit", category: "epic-boon", summary: "+1 to an ability score (max 30); merge with shadows for resistance to all but psychic and radiant damage.", data: { abilityIncrease: 1, maximumScore: 30, requiresDimLightOrDarkness: true } },
    { id: "boon-of-truesight", name: "Boon of Truesight", category: "epic-boon", summary: "+1 to an ability score (max 30); truesight with a range of 60 feet.", data: { abilityIncrease: 1, maximumScore: 30, truesightFt: 60 } }
  ];
}

export function dnd5eSrdFeatEntry(featId: string): Dnd5eSrdFeat | undefined {
  return dnd5eSrdGeneralFeats().find((feat) => feat.id === featId);
}

const dnd5eSrdAbilityNames = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];

function dnd5eSrdFeatEligibilityReasons(actor: Actor, feat: Dnd5eSrdFeat, characterLevel: number): string[] {
  const reasons: string[] = [];
  const feats = normalizeStringArray(actor.data.feats);
  const features = normalizeStringArray(actor.data.features);
  if ((feats.includes(feat.id) || features.includes(feat.name)) && feat.data.repeatable !== true) {
    reasons.push(`${feat.name} is not repeatable and has already been selected`);
  }
  const categoryMinimumLevel = feat.category === "epic-boon" ? 19 : feat.category === "general" ? 4 : 1;
  const prerequisite = recordValue(feat.data.prerequisite);
  const minimumLevel = Math.max(categoryMinimumLevel, Math.floor(numericValue(prerequisite.minimumLevel, categoryMinimumLevel)));
  if (characterLevel < minimumLevel) reasons.push(`${feat.name} requires character level ${minimumLevel}`);
  if (feat.category === "fighting-style" && !features.some((feature) => feature.toLowerCase().includes("fighting style"))) {
    reasons.push(`${feat.name} requires the Fighting Style feature`);
  }
  const anyAbility = normalizeStringArray(prerequisite.anyAbility);
  const minimumScore = Math.max(1, Math.floor(numericValue(prerequisite.minimumScore, 1)));
  if (anyAbility.length > 0) {
    const attributes = recordValue(actor.data.attributes);
    const qualifies = anyAbility.some((ability) => numericValue(attributes[ability], 0) >= minimumScore);
    if (!qualifies) reasons.push(`${feat.name} requires ${anyAbility.map(titleCaseWords).join(" or ")} ${minimumScore}`);
  }
  return reasons;
}

export function dnd5eSrdAdvancementFeatEligibility(
  actor: Actor,
  featId: string,
  context: Dnd5eSrdAdvancementFeatContext
): Dnd5eSrdFeatEligibility {
  const feat = dnd5eSrdFeatEntry(featId);
  if (!feat) return { featId, eligible: false, reasons: [`Unknown feat: ${featId}`] };
  const reasons = dnd5eSrdFeatEligibilityReasons(actor, feat, context.nextCharacterLevel);
  if (feat.category === "fighting-style") reasons.push(`${feat.name} cannot be selected through Ability Score Improvement advancement`);
  if (feat.category === "epic-boon" && context.nextClassLevel < 19) reasons.push(`${feat.name} requires an Epic Boon advancement at class level 19 or higher`);
  return { featId, eligible: reasons.length === 0, reasons: [...new Set(reasons)] };
}

export function dnd5eSrdAdvancementEligibleFeats(actor: Actor, context: Dnd5eSrdAdvancementFeatContext): Dnd5eSrdFeat[] {
  return dnd5eSrdGeneralFeats().filter((feat) => dnd5eSrdAdvancementFeatEligibility(actor, feat.id, context).eligible);
}

export function applyDnd5eSrdFeat(
  actor: Actor,
  featId: string,
  choices: { abilities?: Record<string, number>; advancement?: Dnd5eSrdAdvancementFeatContext } = {}
): Record<string, unknown> {
  const feat = dnd5eSrdFeatEntry(featId);
  if (!feat) throw new Error(`Unknown feat: ${featId}`);
  const reasons = choices.advancement
    ? dnd5eSrdAdvancementFeatEligibility(actor, featId, choices.advancement).reasons
    : dnd5eSrdFeatEligibilityReasons(actor, feat, Math.max(1, Math.floor(numericValue(actor.data.level, 1))));
  if (reasons.length > 0) throw new Error(reasons.join("; "));
  const attributes = { ...((actor.data.attributes as Record<string, number> | undefined) ?? {}) };
  const constitutionModifierBefore = Math.floor((numericValue(attributes.constitution, 10) - 10) / 2);
  const maximumScore = numericValue(feat.data.maximumScore, 20);
  const abilityBudget = numericValue(feat.data.abilityPoints, numericValue(feat.data.abilityIncrease, 0));
  const featAbilityOptions = normalizeStringArray(feat.data.abilityChoices);
  const allowedAbilities = featAbilityOptions.length > 0 ? featAbilityOptions : dnd5eSrdAbilityNames;
  const abilityChoices = choices.abilities ?? {};
  let abilityPointsSpent = 0;
  for (const [ability, amount] of Object.entries(abilityChoices)) {
    if (!allowedAbilities.includes(ability)) throw new Error(`${feat.name} cannot increase ${titleCaseWords(ability)}`);
    if (!Number.isInteger(amount) || amount <= 0) throw new Error(`${feat.name} ability increases must be positive whole numbers`);
    abilityPointsSpent += amount;
    if (abilityPointsSpent > abilityBudget) throw new Error(`${feat.name} grants only ${abilityBudget} ability point${abilityBudget === 1 ? "" : "s"}`);
    const current = numericValue(attributes[ability], 10);
    if (current + amount > maximumScore) throw new Error(`${feat.name} cannot increase ${titleCaseWords(ability)} above ${maximumScore}`);
    attributes[ability] = current + amount;
  }
  if (abilityPointsSpent !== abilityBudget) {
    throw new Error(`${feat.name} requires explicit ability choices totaling ${abilityBudget} point${abilityBudget === 1 ? "" : "s"}`);
  }
  const feats = normalizeStringArray(actor.data.feats);
  if (!feats.includes(feat.id)) feats.push(feat.id);
  const features = normalizeStringArray(actor.data.features);
  if (!features.includes(feat.name)) features.push(feat.name);
  const data: Record<string, unknown> = { ...actor.data, attributes, feats, features };
  const constitutionModifierAfter = Math.floor((numericValue(attributes.constitution, 10) - 10) / 2);
  const constitutionModifierDelta = constitutionModifierAfter - constitutionModifierBefore;
  if (constitutionModifierDelta !== 0) {
    const characterLevel = Math.max(1, dnd5eSrdActorClassLevels(actor).reduce((sum, entry) => sum + entry.level, 0) || Math.floor(numericValue(actor.data.level, 1)));
    const hp = normalizePool(actor.data.hp, 1);
    const retroactiveHitPoints = constitutionModifierDelta * characterLevel;
    data.hp = {
      ...recordValue(actor.data.hp),
      current: Math.max(0, hp.current + retroactiveHitPoints),
      max: Math.max(1, hp.max + retroactiveHitPoints)
    };
  }
  const hpMaximumBonus = numericValue(feat.data.hpMaximumBonus, 0);
  if (hpMaximumBonus > 0) {
    const hp = normalizePool(data.hp, 1);
    data.hp = { ...recordValue(data.hp), current: hp.current + hpMaximumBonus, max: hp.max + hpMaximumBonus };
  }
  return data;
}

function dnd5eSrdStoredSubclassId(actor: Actor, className: string): string | undefined {
  const subclasses = recordValue(actor.data.subclasses);
  const stored = Object.entries(subclasses).find(([key]) => key.toLowerCase() === className.toLowerCase())?.[1];
  if (typeof stored === "string") return dnd5eSrdSubclassOptionForActor(actor, className, stored)?.id;
  const primaryClass = stringValue(actor.data.class);
  const legacy = primaryClass?.toLowerCase() === className.toLowerCase() ? stringValue(actor.data.subclass) : undefined;
  return legacy ? dnd5eSrdSubclassOptionForActor(actor, className, legacy)?.id : undefined;
}

function dnd5eSrdResolveAdvancementSubclasses(
  actor: Actor,
  classes: Dnd5eSrdClassLevel[],
  leveledClassName: string,
  choices: Dnd5eSrdAdvancementChoices
): Record<string, string> {
  const subclasses = Object.fromEntries(classes.flatMap((entry) => {
    const stored = dnd5eSrdStoredSubclassId(actor, entry.className);
    return stored ? [[entry.className, stored]] : [];
  }));
  const leveledClass = classes.find((entry) => entry.className.toLowerCase() === leveledClassName.toLowerCase());
  if (!leveledClass) throw new Error(`No class level exists for ${leveledClassName}`);
  const requested = choices.subclassId ? dnd5eSrdSubclassOptionForActor(actor, leveledClass.className, choices.subclassId) : undefined;
  if (choices.subclassId && !requested) throw new Error(`${choices.subclassId} is not an available subclass for ${leveledClass.className}`);
  if (requested && leveledClass.level < requested.selectionLevel) throw new Error(`${requested.name} cannot be selected before ${leveledClass.className} level ${requested.selectionLevel}`);
  const existing = subclasses[leveledClass.className];
  if (requested && existing && existing !== requested.id) throw new Error(`${leveledClass.className} already selected ${dnd5eSrdSubclassOptionForActor(actor, leveledClass.className, existing)?.name ?? existing}`);
  if (requested) subclasses[leveledClass.className] = requested.id;
  for (const entry of classes) {
    const profile = dnd5eSrdClassAdvancementProfile(actor, entry.className);
    if (!profile) throw new Error(`${entry.className} has no reviewed advancement progression attached to this actor`);
    if (entry.level >= profile.subclassSelectionLevel && !subclasses[entry.className]) throw new Error(`${entry.className} level ${entry.level} requires an explicit subclass choice`);
  }
  return subclasses;
}

const DND_5E_SRD_SUBCLASS_FEATURE_NAMES = new Set([
  "Circle of the Moon",
  "Circle Forms",
  "Circle of the Moon Spells",
  "Improved Circle Forms",
  "Moonlight Step",
  "Lunar Form",
  ...DND_5E_SRD_SUBCLASS_OPTIONS.flatMap((option) => [option.name, ...option.features.flatMap((entry) => entry.names)])
]);

/** Union of every class's base and explicitly selected subclass features at its own level. */
function dnd5eSrdCombinedClassFeatures(actor: Actor, baseFeatures: string[], classes: Dnd5eSrdClassLevel[], subclasses: Record<string, string>): string[] {
  let features = normalizeStringArray(baseFeatures).filter((feature) => !DND_5E_SRD_SUBCLASS_FEATURE_NAMES.has(feature));
  for (const entry of classes) {
    const profile = dnd5eSrdClassAdvancementProfile(actor, entry.className);
    if (!profile) throw new Error(`${entry.className} has no reviewed advancement progression attached to this actor`);
    if (profile.custom) {
      features.push(...profile.features.filter((feature) => feature.level <= entry.level).map((feature) => feature.name));
      if (profile.featLevels.some((level) => level <= entry.level && level !== 19)) features.push("Ability Score Improvement");
      if (profile.featLevels.some((level) => level <= entry.level && level === 19)) features.push("Epic Boon");
    } else {
      features = dnd5eSrdApplyClassFeatures(features, entry.className, entry.level);
    }
    const selected = subclasses[entry.className];
    const option = selected ? dnd5eSrdSubclassOptionForActor(actor, entry.className, selected) : undefined;
    if (option) features.push(...dnd5eSrdSubclassFeatures(option, entry.level));
  }
  return [...new Set(features)];
}

/** Extra Attack and movement riders do not stack across classes; take the best of each. */
function dnd5eSrdCombinedClassCombat(baseCombat: Record<string, unknown>, classes: Dnd5eSrdClassLevel[], speed: unknown): Record<string, unknown> {
  const combat: Record<string, unknown> = { ...baseCombat };
  let attacksPerAction = 1;
  for (const entry of classes) {
    const applied = dnd5eSrdApplyClassCombat({}, entry.className, entry.level, speed);
    attacksPerAction = Math.max(attacksPerAction, numericValue(applied.attacksPerAction, 1));
    for (const [key, value] of Object.entries(applied)) {
      if (key !== "attacksPerAction") combat[key] = value;
    }
  }
  combat.attacksPerAction = attacksPerAction;
  return combat;
}

/** Class resources are the union across classes (each at its own level) plus species resources. */
function dnd5eSrdCombinedClassResources(value: unknown, classes: Dnd5eSrdClassLevel[], data: Record<string, unknown>, totalLevel: number, options: { raiseMaxToDefault?: boolean } = {}): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const defaults: Record<string, Record<string, unknown>> = { ...defaultDnd5eSrdSpeciesResourcesForData(data, totalLevel) };
  for (const entry of classes) Object.assign(defaults, defaultDnd5eSrdClassResources(entry.className, entry.level, data));
  const pools = normalizeResourcePools(value, defaults, options);
  for (const [key, defaultPool] of Object.entries(defaults)) {
    const recovery = stringValue(defaultPool.recovery);
    if (recovery && pools[key]) pools[key] = { ...pools[key], recovery };
  }
  return pools;
}

/**
 * Recomputes an SRD character from an explicit per-class level breakdown so
 * multiclass sheets get each class's features, the best Extra Attack, combined
 * resources, and the shared multiclass spell-slot table — instead of treating
 * the whole character as a single class of the summed level.
 */
function dnd5eSrdAdvancementHitPointGain(actor: Actor, className: string, choices: Dnd5eSrdAdvancementChoices): number {
  const profile = dnd5eSrdClassAdvancementProfile(actor, className);
  if (!profile) throw new Error(`${className} has no reviewed advancement progression attached to this actor`);
  const hitDieSize = profile.hitDie;
  const hitDieFaces = dnd5eSrdHitDieFaces(hitDieSize);
  const rolledHitPoints = choices.hitPointRoll;
  if (rolledHitPoints !== undefined && (!Number.isInteger(rolledHitPoints) || rolledHitPoints < 1 || rolledHitPoints > hitDieFaces)) {
    throw new Error(`${className} Hit Point Die result must be a whole number from 1 to ${hitDieFaces}`);
  }
  return Math.max(1, (rolledHitPoints ?? averageHitDie(hitDieSize)) + genericFantasyAttributeModifier(actor, "constitution"));
}

function dnd5eSrdAdvancementSpellSlots(
  actor: Actor,
  classes: Dnd5eSrdClassLevel[],
  className: string,
  classLevel: number,
): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const profile = dnd5eSrdClassAdvancementProfile(actor, className);
  if (!profile?.custom) return normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, classLevel, { raiseMaxToDefault: true });
  if (profile.spellcastingProgression === "full" || profile.spellcastingProgression === "half" || profile.spellcastingProgression === "third") {
    return normalizeResourcePools(actor.data.spellSlots, dnd5eSrdMulticlassSpellSlots(classes, actor), { raiseMaxToDefault: true });
  }
  // Pact/custom slot tables are exception-heavy; preserve explicitly authored
  // pools rather than silently applying Warlock or full-caster assumptions.
  return normalizeResourcePools(actor.data.spellSlots);
}

function dnd5eSrdApplyClassLevels(
  actor: Actor,
  classes: Dnd5eSrdClassLevel[],
  leveledClassName: string,
  choices: Dnd5eSrdAdvancementChoices = {}
): Record<string, unknown> {
  const totalLevel = classes.reduce((sum, entry) => sum + entry.level, 0);
  const primary = [...classes].sort((left, right) => right.level - left.level)[0]!.className;
  const subclasses = dnd5eSrdResolveAdvancementSubclasses(actor, classes, leveledClassName, choices);
  const primarySubclass = subclasses[primary] ? dnd5eSrdSubclassOptionForActor(actor, primary, subclasses[primary]!) : undefined;
  const hpGain = dnd5eSrdAdvancementHitPointGain(actor, leveledClassName, choices);
  const hp = normalizePool(actor.data.hp, 1);
  const previousClasses = dnd5eSrdActorClassLevels(actor);
  const previousPools = previousClasses.length === 1 ? dnd5eSrdLegacyHitDicePools(actor, previousClasses) : dnd5eSrdHitDicePoolsForClasses(actor, previousClasses);
  const previousLevels = new Map(previousClasses.map((entry) => [entry.className, entry.level]));
  const previousPoolByClass = new Map(previousPools.map((pool) => [pool.className, pool]));
  const hitDicePools = classes.length > 1
    ? classes.map((entry) => {
        const previousLevel = previousLevels.get(entry.className) ?? 0;
        const gainedLevels = Math.max(0, entry.level - previousLevel);
        const previousPool = previousPoolByClass.get(entry.className);
        const current = Math.min(entry.level, numericValue(previousPool?.current, 0) + gainedLevels);
        const profile = dnd5eSrdClassAdvancementProfile(actor, entry.className);
        if (!profile) throw new Error(`${entry.className} has no reviewed advancement progression attached to this actor`);
        return { className: entry.className, size: profile.hitDie, current, max: entry.level };
      })
    : [];
  const combinedFeatures = dnd5eSrdCombinedClassFeatures(actor, normalizeStringArray(actor.data.features), classes, subclasses);
  const nextData = { ...actor.data, classes, level: totalLevel, class: primary, subclasses, features: combinedFeatures, ...(primarySubclass ? { subclass: primarySubclass.name } : {}) };
  const warlockLevel = classes.find((entry) => entry.className === "Warlock")?.level ?? 0;
  const previousClassesWereSingleWarlock = previousClasses.length === 1 && previousClasses[0]?.className === "Warlock";
  const priorPactSlots = Object.keys(recordValue(actor.data.pactSlots)).length > 0
    ? actor.data.pactSlots
    : previousClassesWereSingleWarlock
      ? actor.data.spellSlots
      : {};
  const sharedSlotDefaults = dnd5eSrdMulticlassSpellSlots(classes, actor);
  const sharedSpellSlots = normalizeExactResourcePools(
    previousClassesWereSingleWarlock ? {} : actor.data.spellSlots,
    sharedSlotDefaults,
    { raiseMaxToDefault: true }
  );
  const pactSlots = warlockLevel > 0
    ? normalizeExactResourcePools(priorPactSlots, defaultDnd5eSrdWarlockPactMagicSlots(warlockLevel), { raiseMaxToDefault: true })
    : undefined;
  const advanced: Record<string, unknown> = {
    ...actor.data,
    class: primary,
    classes,
    subclasses,
    ...(primarySubclass ? { subclass: primarySubclass.name } : {}),
    level: totalLevel,
    hp: { current: hp.current + hpGain, max: hp.max + hpGain },
    hitDice: hitDicePools.length > 0
      ? dnd5eSrdAggregateHitDiceFromPools(actor, hitDicePools, primary)
      : {
          current: numericValue(recordValue(actor.data.hitDice).current, totalLevel - 1) + 1,
          max: numericValue(recordValue(actor.data.hitDice).max, totalLevel - 1) + 1,
          size: stringValue(recordValue(actor.data.hitDice).size) ?? dnd5eSrdClassHitDieSize(primary, actor)
        },
    ...(hitDicePools.length > 0 ? { hitDicePools } : {}),
    proficiencyBonus: Math.max(2, 2 + Math.floor((totalLevel - 1) / 4)),
    features: combinedFeatures,
    combat: dnd5eSrdCombinedClassCombat(recordValue(actor.data.combat), classes, actor.data.speed),
    resources: dnd5eSrdCombinedClassResources(actor.data.resources, classes, nextData, totalLevel, { raiseMaxToDefault: true }),
    spellSlots: sharedSpellSlots,
    ...(pactSlots ? { pactSlots } : {}),
    ruleset: DND_5E_SRD_VERSION
  };
  if (choices.weaponMasteryChoices !== undefined || "weaponMasteries" in actor.data || "weaponMasteriesByClass" in actor.data) {
    const leveledClassLevel = classes.find((entry) => entry.className.toLowerCase() === leveledClassName.toLowerCase())?.level ?? 0;
    return applyDnd5eSrdWeaponMasteryAdvancement({ ...actor, data: advanced }, leveledClassName, leveledClassLevel, choices.weaponMasteryChoices);
  }
  return advanced;
}

export function applyDnd5eSrdMulticlassLevel(actor: Actor, className: string, choices: Dnd5eSrdAdvancementChoices = {}): Record<string, unknown> {
  const eligibility = dnd5eSrdCanMulticlassInto(actor, className);
  const existing = dnd5eSrdActorClassLevels(actor);
  const totalLevel = existing.reduce((total, entry) => total + entry.level, 0);
  if (totalLevel >= 20) throw new Error("Cannot advance beyond total level 20");
  const alreadyIn = existing.some((entry) => entry.className === className);
  if (!eligibility.eligible) {
    throw new Error(eligibility.reasons[0] ?? `Cannot multiclass into ${className}`);
  }
  const classes = alreadyIn
    ? existing.map((entry) => (entry.className === className ? { ...entry, level: entry.level + 1 } : entry))
    : [...existing, { className, level: 1 }];
  return dnd5eSrdApplyClassLevels(actor, classes, className, choices);
}

export function dnd5eSrdImprovisedWeapon(actor: Actor): QuickRoll {
  const strengthModifier = genericFantasyAttributeModifier(actor, "strength");
  return {
    id: "improvised-weapon",
    label: "Improvised Weapon Damage",
    formula: strengthModifier !== 0 ? appendFormulaBonus("1d4", strengthModifier) : "1d4",
    metadata: {
      damageType: "bludgeoning",
      thrownRange: "20/60 ft",
      rule: "An improvised weapon deals 1d4 damage; treat objects that resemble a weapon as that weapon."
    }
  };
}

export function genericFantasyCompendium(): GenericFantasyCompendiumEntry[] {
  return withCompendiumProvenance<GenericFantasyCompendiumEntry>([
    {
      id: "longsword",
      type: "item",
      name: "Longsword",
      summary: "Versatile martial melee weapon.",
      data: { category: "weapon", damage: "1d8", versatileDamage: "1d10", ability: "strength", equipped: true }
    },
    {
      id: "healing-word",
      type: "spell",
      name: "Healing Word",
      summary: "Restores a small amount of hit points at range.",
      data: { level: 1, school: "evocation", action: "bonus", range: "60 ft", healingFormula: "1d4+@attributes.charisma", upcastFormula: "1d4" }
    },
    {
      id: "fire-bolt",
      type: "spell",
      name: "Fire Bolt",
      summary: "Ranged spell attack that deals fire damage.",
      data: { level: 0, school: "evocation", action: "action", range: "120 ft", damage: "1d10", ability: "intelligence" }
    },
    {
      id: "cure-wounds",
      type: "spell",
      name: "Cure Wounds",
      summary: "Touch-range healing spell that scales with the caster's magic.",
      data: { level: 1, school: "evocation", action: "action", range: "touch", healingFormula: "1d8+@attributes.wisdom", upcastFormula: "1d8" }
    },
    {
      id: "shield",
      type: "spell",
      name: "Shield",
      summary: "Reaction spell that reinforces defense until the next turn.",
      data: { level: 1, school: "abjuration", action: "reaction", range: "self", effectFormula: "5", saveDcAbility: "intelligence" }
    },
    {
      id: "field-prayer",
      type: "spell",
      name: "Field Prayer",
      summary: "Mender prayer that restores an ally and clears poison.",
      data: { level: 0, school: "restoration", action: "action", range: "30 ft", healingFormula: "1d6+@attributes.wisdom", resourceCost: { resource: "fieldPrayer", label: "Field Prayer", amount: 1 }, clearsCondition: "poisoned", tags: ["support", "mender"] }
    },
    {
      id: "guardian-rally",
      type: "item",
      name: "Guardian Rally",
      summary: "Guardian rally that spends Second Wind to restore resolve.",
      data: { category: "technique", healingFormula: "1d6+@attributes.constitution", resourceCost: { resource: "secondWind", label: "Second Wind", amount: 1 }, appliesCondition: "blessed", tags: ["support", "guardian"] }
    },
    {
      id: "blessed",
      type: "condition",
      name: "Blessed",
      summary: "Adds 1d4 to ability checks in the Generic Fantasy runtime.",
      data: { rollBonusFormula: "1d4" }
    },
    {
      id: "poisoned",
      type: "condition",
      name: "Poisoned",
      summary: "Rolls ability checks with disadvantage in the Generic Fantasy runtime.",
      data: { rollMode: "disadvantage", longRestClears: true }
    },
    {
      id: "restrained",
      type: "condition",
      name: "Restrained",
      summary: "Marks the actor as unable to freely move.",
      data: { speedMultiplier: 0, shortRestClears: true }
    }
  ], GENERIC_FANTASY_COMPENDIUM_PROVENANCE);
}

export function genericFantasyCompendiumEntry(entryId: string): GenericFantasyCompendiumEntry | undefined {
  return genericFantasyCompendium().find((entry) => entry.id === entryId);
}

export function dnd5eSrdCompendium(): GenericFantasyCompendiumEntry[] {
  const conditions = structuredClone(DND_5E_SRD_CONDITION_ENTRIES);
  return withCompendiumProvenance<GenericFantasyCompendiumEntry>([
    ...genericFantasyCompendium().map((entry) => {
      const dndConditionOverride = conditions.find((condition) => condition.id === entry.id);
      const dndDataOverrides =
        entry.id === "healing-word"
          ? { healingFormula: "1d4+@spellcasting", upcastFormula: "2d4" }
          : entry.id === "cure-wounds"
            ? { healingFormula: "2d8+@spellcasting", upcastFormula: "2d8" }
            : entry.id === "fire-bolt"
              ? { damage: undefined, ability: undefined, damageFormula: "1d10", damageType: "fire", classes: ["sorcerer", "wizard"], spellAttack: true, cantripScaling: structuredClone(DND_5E_SRD_CANTRIP_D10_SCALING) }
              : entry.id === "blessed"
                ? { affectedRolls: ["attack", "save"], bonusFormula: "1d4" }
                : entry.id === "shield"
                  ? { level: 1, school: "abjuration", action: "reaction", range: "self", classes: ["sorcerer", "wizard"], duration: "1 round", effectFormula: undefined, effectArmorClassBonus: 5, trigger: "when hit by an attack roll or targeted by Magic Missile", blocksDamageFrom: ["magic-missile"], includesTriggeringAttack: true }
                : entry.id === "longsword"
                  ? { costGp: 15, weightLb: 3, damageType: "slashing", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", properties: ["versatile"], versatileDamage: "1d10", mastery: "sap" }
                  : {};
      const dndSummaryOverride =
        dndConditionOverride?.summary ??
        (entry.id === "blessed"
          ? "Adds 1d4 to SRD attack rolls and saving throws."
          : entry.id === "shield"
            ? "Level 1 abjuration reaction that grants a temporary AC bonus and blocks Magic Missile."
          : undefined);
      return {
        ...entry,
        summary: dndSummaryOverride ?? entry.summary.replace("Generic Fantasy runtime", "D&D 5.5e SRD runtime"),
        data: { ...entry.data, ...dndDataOverrides, ...(dndConditionOverride?.data ?? {}), source: DND_5E_SRD_VERSION }
      };
    }),
    ...conditions.filter((entry) => entry.id !== "poisoned" && entry.id !== "restrained"),
    {
      id: "magic-initiate",
      type: "condition",
      name: "Magic Initiate",
      summary: "Tracks the SRD-origin feat choice on a character sheet.",
      data: { source: DND_5E_SRD_VERSION }
    },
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
      data: { level: 0, school: "evocation", action: "action", range: "60 ft", classes: ["sorcerer", "wizard"], duration: "instantaneous", attackType: "ranged spell", damageFormula: "1d8", cantripScaling: { 5: "2d8", 11: "3d8", 17: "4d8" }, damageType: "cold", speedReductionFt: 10, speedReductionDuration: "until the start of your next turn", source: DND_5E_SRD_VERSION }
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
      data: { level: 0, school: "evocation", action: "action", range: "touch", classes: ["sorcerer", "wizard"], duration: "instantaneous", attackType: "melee spell", damageFormula: "1d8", cantripScaling: { 5: "2d8", 11: "3d8", 17: "4d8" }, damageType: "lightning", blocksOpportunityAttacksUntil: "start of target's next turn", source: DND_5E_SRD_VERSION }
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
      summary: "Evocation cantrip that creates up to four magical lights while concentration lasts.",
      data: { level: 0, school: "evocation", action: "action", range: "120 ft", classes: ["bard", "sorcerer", "wizard"], concentration: true, duration: "up to 1 minute", effects: ["create up to four torch-sized lights", "combine into one glowing Medium or smaller form", "move the lights up to 60 feet as a Bonus Action"], source: DND_5E_SRD_VERSION }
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
      summary: "Level 2 necromancy spell that weakens a creature after a Constitution save.",
      data: { level: 2, school: "necromancy", action: "action", range: "60 ft", classes: ["sorcerer", "warlock", "wizard"], concentration: true, duration: "up to 1 minute", save: { ability: "constitution" }, effects: ["disadvantage on Strength-based D20 Tests on a failed save", "subtracts 1d8 from damage rolls on a failed save", "disadvantage on next attack roll until start of your next turn on a successful save"], endsWhen: ["successful Constitution save at end of turn"], source: DND_5E_SRD_VERSION }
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
      data: { level: 5, school: "conjuration", action: "action", range: "60 ft", classes: ["wizard"], concentration: true, duration: "up to 1 hour", summon: { statBlock: "Draconic Spirit", size: "Large", type: "Dragon", armorClassFormula: "14+@spellLevel", hitPointFormula: "50+10*(@spellLevel-5)", speeds: { walk: 30, fly: 60, swim: 30 }, resistances: ["acid", "cold", "fire", "lightning", "poison"], immunities: ["Charmed", "Frightened", "Poisoned"], rendFormula: "1d6+4+@spellLevel", breathWeaponFormula: "2d6", breathWeaponArea: "30-foot cone", breathWeaponSave: { ability: "dexterity", success: "half" }, multiattack: "half spell level rounded down Rend attacks plus Breath Weapon" }, controlledCreature: { kind: "summon", duration: { mode: "hours", amount: 1 }, concentration: true, initiative: { mode: "shared" }, command: { required: false, action: "none" }, actor: { name: "Draconic Spirit", type: "dragon", hp: { base: 50, perSlotAbove: 10, baseSlotLevel: 5 } } }, source: DND_5E_SRD_VERSION }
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
    {
      id: "alert",
      type: "condition",
      name: "Alert",
      summary: "Tracks the SRD-origin feat choice on a character sheet.",
      data: { source: DND_5E_SRD_VERSION }
    },
    {
      id: "savage-attacker",
      type: "condition",
      name: "Savage Attacker",
      summary: "Tracks the SRD-origin feat choice on a character sheet.",
      data: { source: DND_5E_SRD_VERSION }
    },
    {
      id: "shield-armor",
      type: "item",
      name: "Shield",
      summary: "Defensive gear that improves armor class while wielded.",
      data: { category: "armor", equipmentCategory: "armor", armorKind: "shield", armorBonus: 2, donDoffAction: "utilize", costGp: 10, weightLb: 6, source: DND_5E_SRD_VERSION }
    },
    {
      id: "padded-armor",
      type: "item",
      name: "Padded Armor",
      summary: "Light armor that sets base Armor Class and imposes Stealth disadvantage.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "light", armorBase: 11, stealthDisadvantage: true, costGp: 5, weightLb: 8, source: DND_5E_SRD_VERSION }
    },
    {
      id: "leather-armor",
      type: "item",
      name: "Leather Armor",
      summary: "Light armor that sets base Armor Class while allowing Dexterity defense.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "light", armorBase: 11, costGp: 10, weightLb: 10, source: DND_5E_SRD_VERSION }
    },
    {
      id: "studded-leather-armor",
      type: "item",
      name: "Studded Leather Armor",
      summary: "Light armor with reinforced protection while preserving Dexterity defense.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "light", armorBase: 12, costGp: 45, weightLb: 13, source: DND_5E_SRD_VERSION }
    },
    {
      id: "hide-armor",
      type: "item",
      name: "Hide Armor",
      summary: "Medium armor with limited Dexterity contribution.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "medium", armorBase: 12, dexCap: 2, costGp: 10, weightLb: 12, source: DND_5E_SRD_VERSION }
    },
    {
      id: "chain-shirt",
      type: "item",
      name: "Chain Shirt",
      summary: "Medium armor with a higher base Armor Class and limited Dexterity contribution.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "medium", armorBase: 13, dexCap: 2, costGp: 50, weightLb: 20, source: DND_5E_SRD_VERSION }
    },
    {
      id: "scale-mail",
      type: "item",
      name: "Scale Mail",
      summary: "Medium armor with limited Dexterity contribution and Stealth disadvantage.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "medium", armorBase: 14, dexCap: 2, stealthDisadvantage: true, costGp: 50, weightLb: 45, source: DND_5E_SRD_VERSION }
    },
    {
      id: "breastplate",
      type: "item",
      name: "Breastplate",
      summary: "Medium armor with strong protection and limited Dexterity contribution.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "medium", armorBase: 14, dexCap: 2, costGp: 400, weightLb: 20, source: DND_5E_SRD_VERSION }
    },
    {
      id: "half-plate-armor",
      type: "item",
      name: "Half Plate Armor",
      summary: "Medium armor with high base Armor Class, limited Dexterity contribution, and Stealth disadvantage.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "medium", armorBase: 15, dexCap: 2, stealthDisadvantage: true, costGp: 750, weightLb: 40, source: DND_5E_SRD_VERSION }
    },
    {
      id: "ring-mail",
      type: "item",
      name: "Ring Mail",
      summary: "Heavy armor with fixed Armor Class and Stealth disadvantage.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "heavy", armorBase: 14, dexBonus: false, stealthDisadvantage: true, costGp: 30, weightLb: 40, source: DND_5E_SRD_VERSION }
    },
    {
      id: "chain-mail",
      type: "item",
      name: "Chain Mail",
      summary: "Heavy armor with a fixed Armor Class, Strength requirement, and noisy profile.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "heavy", armorBase: 16, dexBonus: false, strengthRequirement: 13, stealthDisadvantage: true, costGp: 75, weightLb: 55, source: DND_5E_SRD_VERSION }
    },
    {
      id: "splint-armor",
      type: "item",
      name: "Splint Armor",
      summary: "Heavy armor with strong fixed Armor Class, Strength requirement, and Stealth disadvantage.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "heavy", armorBase: 17, dexBonus: false, strengthRequirement: 15, stealthDisadvantage: true, costGp: 200, weightLb: 60, source: DND_5E_SRD_VERSION }
    },
    {
      id: "plate-armor",
      type: "item",
      name: "Plate Armor",
      summary: "Heavy armor with the highest mundane fixed Armor Class, Strength requirement, and Stealth disadvantage.",
      data: { category: "armor", equipmentCategory: "armor", armorType: "heavy", armorBase: 18, dexBonus: false, strengthRequirement: 15, stealthDisadvantage: true, costGp: 1500, weightLb: 65, source: DND_5E_SRD_VERSION }
    },
    {
      id: "club",
      type: "item",
      name: "Club",
      summary: "Simple light melee weapon with the Slow mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "melee", damage: "1d4", damageType: "bludgeoning", ability: "strength", properties: ["light"], mastery: "slow", costGp: 0.1, weightLb: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "dagger",
      type: "item",
      name: "Dagger",
      summary: "Simple finesse weapon with light and thrown properties.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "melee", damage: "1d4", damageType: "piercing", ability: "dexterity", properties: ["finesse", "light", "thrown"], range: "20/60", mastery: "nick", costGp: 2, weightLb: 1, source: DND_5E_SRD_VERSION }
    },
    {
      id: "greatclub",
      type: "item",
      name: "Greatclub",
      summary: "Simple two-handed melee weapon with the Push mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "melee", damage: "1d8", damageType: "bludgeoning", ability: "strength", properties: ["two-handed"], mastery: "push", costGp: 0.2, weightLb: 10, source: DND_5E_SRD_VERSION }
    },
    {
      id: "handaxe",
      type: "item",
      name: "Handaxe",
      summary: "Simple light thrown melee weapon with the Vex mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "melee", damage: "1d6", damageType: "slashing", ability: "strength", properties: ["light", "thrown"], range: "20/60", mastery: "vex", costGp: 5, weightLb: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "javelin",
      type: "item",
      name: "Javelin",
      summary: "Simple thrown melee weapon with the Slow mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "melee", damage: "1d6", damageType: "piercing", ability: "strength", properties: ["thrown"], range: "30/120", mastery: "slow", costGp: 0.5, weightLb: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "light-hammer",
      type: "item",
      name: "Light Hammer",
      summary: "Simple light thrown melee weapon with the Nick mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "melee", damage: "1d4", damageType: "bludgeoning", ability: "strength", properties: ["light", "thrown"], range: "20/60", mastery: "nick", costGp: 2, weightLb: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "mace",
      type: "item",
      name: "Mace",
      summary: "Simple melee weapon with the Sap mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "melee", damage: "1d6", damageType: "bludgeoning", ability: "strength", properties: [], mastery: "sap", costGp: 5, weightLb: 4, source: DND_5E_SRD_VERSION }
    },
    {
      id: "sickle",
      type: "item",
      name: "Sickle",
      summary: "Simple light melee weapon with a curved slashing blade.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "melee", damage: "1d4", damageType: "slashing", ability: "strength", properties: ["light"], mastery: "nick", costGp: 1, weightLb: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "quarterstaff",
      type: "item",
      name: "Quarterstaff",
      summary: "Simple versatile melee weapon.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "melee", damage: "1d6", versatileDamage: "1d8", damageType: "bludgeoning", ability: "strength", properties: ["versatile"], mastery: "topple", costGp: 0.2, weightLb: 4, source: DND_5E_SRD_VERSION }
    },
    {
      id: "dart",
      type: "item",
      name: "Dart",
      summary: "Simple finesse thrown ranged weapon with the Vex mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "ranged", damage: "1d4", damageType: "piercing", ability: "dexterity", properties: ["finesse", "thrown"], range: "20/60", mastery: "vex", costGp: 0.05, weightLb: 0.25, source: DND_5E_SRD_VERSION }
    },
    {
      id: "light-crossbow",
      type: "item",
      name: "Light Crossbow",
      summary: "Simple ranged weapon with loading and two-handed properties.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "ranged", damage: "1d8", damageType: "piercing", ability: "dexterity", properties: ["ammunition", "loading", "two-handed"], range: "80/320", ammunition: "bolt", mastery: "slow", costGp: 25, weightLb: 5, source: DND_5E_SRD_VERSION }
    },
    {
      id: "shortbow",
      type: "item",
      name: "Shortbow",
      summary: "Simple ranged weapon for short-range archery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "ranged", damage: "1d6", damageType: "piercing", ability: "dexterity", properties: ["ammunition", "two-handed"], range: "80/320", ammunition: "arrow", mastery: "vex", costGp: 25, weightLb: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "sling",
      type: "item",
      name: "Sling",
      summary: "Simple ranged weapon for hurling bullets.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "ranged", damage: "1d4", damageType: "bludgeoning", ability: "dexterity", properties: ["ammunition"], range: "30/120", ammunition: "bullet", mastery: "slow", costGp: 0.1, weightLb: 0, source: DND_5E_SRD_VERSION }
    },
    {
      id: "battleaxe",
      type: "item",
      name: "Battleaxe",
      summary: "Martial versatile melee weapon with the Topple mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d8", versatileDamage: "1d10", damageType: "slashing", ability: "strength", properties: ["versatile"], mastery: "topple", costGp: 10, weightLb: 4, source: DND_5E_SRD_VERSION }
    },
    {
      id: "flail",
      type: "item",
      name: "Flail",
      summary: "Martial melee weapon with the Sap mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d8", damageType: "bludgeoning", ability: "strength", properties: [], mastery: "sap", costGp: 10, weightLb: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "glaive",
      type: "item",
      name: "Glaive",
      summary: "Martial heavy reach melee weapon with the Graze mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d10", damageType: "slashing", ability: "strength", properties: ["heavy", "reach", "two-handed"], mastery: "graze", costGp: 20, weightLb: 6, source: DND_5E_SRD_VERSION }
    },
    {
      id: "greataxe",
      type: "item",
      name: "Greataxe",
      summary: "Martial heavy two-handed melee weapon with the Cleave mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d12", damageType: "slashing", ability: "strength", properties: ["heavy", "two-handed"], mastery: "cleave", costGp: 30, weightLb: 7, source: DND_5E_SRD_VERSION }
    },
    {
      id: "greatsword",
      type: "item",
      name: "Greatsword",
      summary: "Martial heavy two-handed melee weapon with the Graze mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "2d6", damageType: "slashing", ability: "strength", properties: ["heavy", "two-handed"], mastery: "graze", costGp: 50, weightLb: 6, source: DND_5E_SRD_VERSION }
    },
    {
      id: "halberd",
      type: "item",
      name: "Halberd",
      summary: "Martial heavy reach melee weapon with the Cleave mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d10", damageType: "slashing", ability: "strength", properties: ["heavy", "reach", "two-handed"], mastery: "cleave", costGp: 20, weightLb: 6, source: DND_5E_SRD_VERSION }
    },
    {
      id: "lance",
      type: "item",
      name: "Lance",
      summary: "Martial heavy reach melee weapon with special mounted handling.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d10", damageType: "piercing", ability: "strength", properties: ["heavy", "reach", "two-handed"], special: "two-handed unless mounted", mastery: "topple", costGp: 10, weightLb: 6, source: DND_5E_SRD_VERSION }
    },
    {
      id: "longbow",
      type: "item",
      name: "Longbow",
      summary: "Martial ranged weapon for long-range archery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "ranged", damage: "1d8", damageType: "piercing", ability: "dexterity", properties: ["ammunition", "heavy", "two-handed"], range: "150/600", ammunition: "arrow", mastery: "slow", costGp: 50, weightLb: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "maul",
      type: "item",
      name: "Maul",
      summary: "Martial heavy two-handed melee weapon with the Topple mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "2d6", damageType: "bludgeoning", ability: "strength", properties: ["heavy", "two-handed"], mastery: "topple", costGp: 10, weightLb: 10, source: DND_5E_SRD_VERSION }
    },
    {
      id: "morningstar",
      type: "item",
      name: "Morningstar",
      summary: "Martial melee weapon with the Sap mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d8", damageType: "piercing", ability: "strength", properties: [], mastery: "sap", costGp: 15, weightLb: 4, source: DND_5E_SRD_VERSION }
    },
    {
      id: "pike",
      type: "item",
      name: "Pike",
      summary: "Martial heavy reach melee weapon with the Push mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d10", damageType: "piercing", ability: "strength", properties: ["heavy", "reach", "two-handed"], mastery: "push", costGp: 5, weightLb: 18, source: DND_5E_SRD_VERSION }
    },
    {
      id: "rapier",
      type: "item",
      name: "Rapier",
      summary: "Martial finesse melee weapon with the Vex mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d8", damageType: "piercing", ability: "dexterity", properties: ["finesse"], mastery: "vex", costGp: 25, weightLb: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "scimitar",
      type: "item",
      name: "Scimitar",
      summary: "Martial finesse weapon with a light slashing blade.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d6", damageType: "slashing", ability: "dexterity", properties: ["finesse", "light"], mastery: "nick", costGp: 25, weightLb: 3, source: DND_5E_SRD_VERSION }
    },
    {
      id: "shortsword",
      type: "item",
      name: "Shortsword",
      summary: "Martial finesse weapon for quick piercing attacks.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d6", damageType: "piercing", ability: "dexterity", properties: ["finesse", "light"], mastery: "vex", costGp: 10, weightLb: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "spear",
      type: "item",
      name: "Spear",
      summary: "Simple thrown melee weapon with versatile handling.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "simple", weaponKind: "melee", damage: "1d6", versatileDamage: "1d8", damageType: "piercing", ability: "strength", properties: ["thrown", "versatile"], range: "20/60", mastery: "sap", costGp: 1, weightLb: 3, source: DND_5E_SRD_VERSION }
    },
    {
      id: "trident",
      type: "item",
      name: "Trident",
      summary: "Martial thrown versatile melee weapon with the Topple mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d8", versatileDamage: "1d10", damageType: "piercing", ability: "strength", properties: ["thrown", "versatile"], range: "20/60", mastery: "topple", costGp: 5, weightLb: 4, source: DND_5E_SRD_VERSION }
    },
    {
      id: "warhammer",
      type: "item",
      name: "Warhammer",
      summary: "Martial versatile melee weapon with the Push mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d8", versatileDamage: "1d10", damageType: "bludgeoning", ability: "strength", properties: ["versatile"], mastery: "push", costGp: 15, weightLb: 5, source: DND_5E_SRD_VERSION }
    },
    {
      id: "war-pick",
      type: "item",
      name: "War Pick",
      summary: "Martial versatile melee weapon with the Sap mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d8", versatileDamage: "1d10", damageType: "piercing", ability: "strength", properties: ["versatile"], mastery: "sap", costGp: 5, weightLb: 2, source: DND_5E_SRD_VERSION }
    },
    {
      id: "whip",
      type: "item",
      name: "Whip",
      summary: "Martial finesse reach melee weapon with the Slow mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "melee", damage: "1d4", damageType: "slashing", ability: "dexterity", properties: ["finesse", "reach"], mastery: "slow", costGp: 2, weightLb: 3, source: DND_5E_SRD_VERSION }
    },
    {
      id: "blowgun",
      type: "item",
      name: "Blowgun",
      summary: "Martial loading ranged weapon with the Vex mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "ranged", damage: "1", damageType: "piercing", ability: "dexterity", properties: ["ammunition", "loading"], range: "25/100", ammunition: "needle", mastery: "vex", costGp: 10, weightLb: 1, source: DND_5E_SRD_VERSION }
    },
    {
      id: "hand-crossbow",
      type: "item",
      name: "Hand Crossbow",
      summary: "Martial light loading ranged weapon with the Vex mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "ranged", damage: "1d6", damageType: "piercing", ability: "dexterity", properties: ["ammunition", "light", "loading"], range: "30/120", ammunition: "bolt", mastery: "vex", costGp: 75, weightLb: 3, source: DND_5E_SRD_VERSION }
    },
    {
      id: "heavy-crossbow",
      type: "item",
      name: "Heavy Crossbow",
      summary: "Martial heavy loading ranged weapon with the Push mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "ranged", damage: "1d10", damageType: "piercing", ability: "dexterity", properties: ["ammunition", "heavy", "loading", "two-handed"], range: "100/400", ammunition: "bolt", mastery: "push", costGp: 50, weightLb: 18, source: DND_5E_SRD_VERSION }
    },
    {
      id: "musket",
      type: "item",
      name: "Musket",
      summary: "Martial loading ranged firearm with the Slow mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "ranged", damage: "1d12", damageType: "piercing", ability: "dexterity", properties: ["ammunition", "loading", "two-handed"], range: "40/120", ammunition: "bullet", mastery: "slow", costGp: 500, weightLb: 10, source: DND_5E_SRD_VERSION }
    },
    {
      id: "pistol",
      type: "item",
      name: "Pistol",
      summary: "Martial loading ranged firearm with the Vex mastery.",
      data: { category: "weapon", equipmentCategory: "weapon", weaponCategory: "martial", weaponKind: "ranged", damage: "1d10", damageType: "piercing", ability: "dexterity", properties: ["ammunition", "loading"], range: "30/90", ammunition: "bullet", mastery: "vex", costGp: 250, weightLb: 3, source: DND_5E_SRD_VERSION }
    },
    {
      id: "musical-instrument",
      type: "item",
      name: "Musical Instrument",
      summary: "A chosen musical instrument proficiency for SRD character origins and class equipment.",
      data: { category: "tool", equipmentCategory: "tool", toolId: "musical-instrument", ability: "charisma", costGp: 2, weightLb: 3, source: DND_5E_SRD_VERSION }
    },
    {
      id: "arcane-focus",
      type: "item",
      name: "Arcane Focus",
      summary: "A crystal or similar focus for arcane spellcasting.",
      data: { category: "adventuring-gear", equipmentCategory: "gear", focusType: "arcane", costGp: 10, weightLb: 1, source: DND_5E_SRD_VERSION }
    },
    {
      id: "calligraphers-supplies",
      type: "item",
      name: "Calligrapher's Supplies",
      summary: "A tool kit for careful lettering, copying, and scribing.",
      data: { category: "tool", equipmentCategory: "tool", toolId: "calligraphers-supplies", ability: "dexterity", costGp: 10, weightLb: 5, source: DND_5E_SRD_VERSION }
    },
    {
      id: "thieves-tools",
      type: "item",
      name: "Thieves' Tools",
      summary: "A kit for lock work, trap disarming, and other delicate criminal tasks.",
      data: { category: "tool", equipmentCategory: "tool", toolId: "thieves-tools", ability: "dexterity", costGp: 25, weightLb: 1, source: DND_5E_SRD_VERSION }
    },
    ...dnd5eSrdToolCompendiumEntries(),
    ...dnd5eSrdAdventuringGearCompendiumEntries(),
    ...dnd5eSrdMagicItemCompendiumEntries()
  ], DND_5E_SRD_COMPENDIUM_PROVENANCE).map((entry) => {
    const classes = DND_5E_SRD_LEVEL_ONE_SPELL_CLASS_OVERRIDES[entry.id];
    return classes ? { ...entry, data: { ...entry.data, classes: [...classes] } } : entry;
  });
}

let builtInSrdIndex: ReturnType<typeof buildDnd5eSrdIndex> | undefined;
function srdIndex() {
  return builtInSrdIndex ??= buildDnd5eSrdIndex(dnd5eSrdCompendium());
}

export function dnd5eSrdCompendiumEntry(entryId: string): GenericFantasyCompendiumEntry | undefined {
  const entry = srdIndex().byId.get(entryId);
  return entry && structuredClone(entry);
}

/** Levelled SRD spell choices, sorted for class advancement and safe to edit. */
export function dnd5eSrdAdvancementSpells(className: string, maxSpellLevel: number) {
  const spells = srdIndex().spellsByClass.get(className.toLowerCase()) ?? [];
  return spells
    .filter((spell) => spell.level <= maxSpellLevel)
    .map((spell) => ({ ...spell, classes: [...spell.classes] }));
}

const DND_5E_SRD_BACKGROUNDS: Dnd5eSrdCharacterBackground[] = [
  {
    id: "acolyte",
    name: "Acolyte",
    abilityScores: ["intelligence", "wisdom", "charisma"],
    feat: "Magic Initiate (Cleric)",
    skillProficiencies: ["insight", "religion"],
    toolProficiencies: ["calligraphers-supplies"],
    startingGp: 50,
    source: DND_5E_SRD_VERSION
  },
  {
    id: "criminal",
    name: "Criminal",
    abilityScores: ["dexterity", "constitution", "intelligence"],
    feat: "Alert",
    skillProficiencies: ["sleight-of-hand", "stealth"],
    toolProficiencies: ["thieves-tools"],
    startingGp: 50,
    source: DND_5E_SRD_VERSION
  },
  {
    id: "sage",
    name: "Sage",
    abilityScores: ["constitution", "intelligence", "wisdom"],
    feat: "Magic Initiate (Wizard)",
    skillProficiencies: ["arcana", "history"],
    toolProficiencies: ["calligraphers-supplies"],
    startingGp: 50,
    source: DND_5E_SRD_VERSION
  },
  {
    id: "soldier",
    name: "Soldier",
    abilityScores: ["strength", "dexterity", "constitution"],
    feat: "Savage Attacker",
    skillProficiencies: ["athletics", "intimidation"],
    toolProficiencies: ["gaming-set"],
    startingGp: 50,
    source: DND_5E_SRD_VERSION
  }
];

const DND_5E_SRD_SPECIES: Dnd5eSrdCharacterSpecies[] = [
  { id: "dragonborn", name: "Dragonborn", creatureType: "Humanoid", size: "Medium", speed: 30, traits: ["Draconic Ancestry", "Breath Weapon", "Damage Resistance", "Darkvision", "Draconic Flight"], senses: ["Darkvision 60 ft."], source: DND_5E_SRD_VERSION },
  { id: "dwarf", name: "Dwarf", creatureType: "Humanoid", size: "Medium", speed: 30, traits: ["Darkvision", "Dwarven Resilience", "Dwarven Toughness", "Stonecunning"], senses: ["Darkvision 120 ft."], source: DND_5E_SRD_VERSION },
  { id: "elf", name: "Elf", creatureType: "Humanoid", size: "Medium", speed: 30, traits: ["Darkvision", "Elven Lineage", "Fey Ancestry", "Keen Senses", "Trance"], senses: ["Darkvision 60 ft."], source: DND_5E_SRD_VERSION },
  { id: "gnome", name: "Gnome", creatureType: "Humanoid", size: "Small", speed: 30, traits: ["Darkvision", "Gnomish Cunning", "Gnomish Lineage"], senses: ["Darkvision 60 ft."], source: DND_5E_SRD_VERSION },
  { id: "goliath", name: "Goliath", creatureType: "Humanoid", size: "Medium", speed: 35, traits: ["Giant Ancestry", "Large Form", "Powerful Build"], source: DND_5E_SRD_VERSION },
  { id: "halfling", name: "Halfling", creatureType: "Humanoid", size: "Small", speed: 30, traits: ["Brave", "Halfling Nimbleness", "Luck", "Naturally Stealthy"], source: DND_5E_SRD_VERSION },
  { id: "human", name: "Human", creatureType: "Humanoid", size: "Medium or Small", speed: 30, traits: ["Resourceful", "Skillful", "Versatile"], source: DND_5E_SRD_VERSION },
  { id: "orc", name: "Orc", creatureType: "Humanoid", size: "Medium", speed: 30, traits: ["Adrenaline Rush", "Darkvision", "Relentless Endurance"], senses: ["Darkvision 120 ft."], source: DND_5E_SRD_VERSION },
  { id: "tiefling", name: "Tiefling", creatureType: "Humanoid", size: "Medium or Small", speed: 30, traits: ["Darkvision", "Fiendish Legacy", "Otherworldly Presence"], senses: ["Darkvision 60 ft."], source: DND_5E_SRD_VERSION }
];

const DND_5E_SRD_DRACONIC_ANCESTORS: Dnd5eSrdDraconicAncestor[] = [
  { id: "black", name: "Black Dragon", damageType: "acid", source: DND_5E_SRD_VERSION },
  { id: "blue", name: "Blue Dragon", damageType: "lightning", source: DND_5E_SRD_VERSION },
  { id: "brass", name: "Brass Dragon", damageType: "fire", source: DND_5E_SRD_VERSION },
  { id: "bronze", name: "Bronze Dragon", damageType: "lightning", source: DND_5E_SRD_VERSION },
  { id: "copper", name: "Copper Dragon", damageType: "acid", source: DND_5E_SRD_VERSION },
  { id: "gold", name: "Gold Dragon", damageType: "fire", source: DND_5E_SRD_VERSION },
  { id: "green", name: "Green Dragon", damageType: "poison", source: DND_5E_SRD_VERSION },
  { id: "red", name: "Red Dragon", damageType: "fire", source: DND_5E_SRD_VERSION },
  { id: "silver", name: "Silver Dragon", damageType: "cold", source: DND_5E_SRD_VERSION },
  { id: "white", name: "White Dragon", damageType: "cold", source: DND_5E_SRD_VERSION }
];

const DND_5E_SRD_GIANT_ANCESTRIES: Dnd5eSrdGiantAncestryChoice[] = [
  {
    id: "cloud",
    name: "Cloud's Jaunt",
    giantType: "Cloud Giant",
    activation: "bonus-action",
    summary: "Teleport up to 30 feet to an unoccupied space you can see.",
    teleportRangeFt: 30,
    source: DND_5E_SRD_VERSION
  },
  {
    id: "fire",
    name: "Fire's Burn",
    giantType: "Fire Giant",
    activation: "on-hit",
    summary: "After an attack roll hits and deals damage, deal 1d10 additional Fire damage to that target.",
    damageFormula: "1d10",
    damageType: "fire",
    source: DND_5E_SRD_VERSION
  },
  {
    id: "frost",
    name: "Frost's Chill",
    giantType: "Frost Giant",
    activation: "on-hit",
    summary: "After an attack roll hits and deals damage, deal 1d6 additional Cold damage and reduce that target's Speed by 10 feet until your next turn starts.",
    damageFormula: "1d6",
    damageType: "cold",
    speedReductionFt: 10,
    source: DND_5E_SRD_VERSION
  },
  {
    id: "hill",
    name: "Hill's Tumble",
    giantType: "Hill Giant",
    activation: "on-hit",
    summary: "After an attack roll hits and deals damage, give a Large or smaller target the Prone condition.",
    condition: "Prone",
    targetMaxSize: "Large",
    source: DND_5E_SRD_VERSION
  },
  {
    id: "stone",
    name: "Stone's Endurance",
    giantType: "Stone Giant",
    activation: "reaction",
    summary: "When you take damage, roll 1d12 and add your Constitution modifier to reduce that damage by the total.",
    damageReductionFormula: "1d12",
    damageReductionAbility: "constitution",
    source: DND_5E_SRD_VERSION
  },
  {
    id: "storm",
    name: "Storm's Thunder",
    giantType: "Storm Giant",
    activation: "reaction",
    summary: "When a creature within 60 feet damages you, deal 1d8 Thunder damage to it.",
    damageFormula: "1d8",
    damageType: "thunder",
    triggerRangeFt: 60,
    source: DND_5E_SRD_VERSION
  }
];

type Dnd5eSrdElfLineageId = "drow" | "high-elf" | "wood-elf";
type Dnd5eSrdGnomeLineageId = "forest-gnome" | "rock-gnome";
type Dnd5eSrdTieflingLegacyId = "abyssal" | "chthonic" | "infernal";

interface Dnd5eSrdElfLineage {
  id: Dnd5eSrdElfLineageId;
  name: string;
  cantrip: string;
  level3Spell: string;
  level5Spell: string;
  senses?: string[];
  speed?: number;
}

interface Dnd5eSrdGnomeLineage {
  id: Dnd5eSrdGnomeLineageId;
  name: string;
  cantrips: string[];
  spell?: string;
  clockworkDevice?: boolean;
}

interface Dnd5eSrdTieflingLegacy {
  id: Dnd5eSrdTieflingLegacyId;
  name: string;
  resistance: string;
  cantrip: string;
  level3Spell: string;
  level5Spell: string;
}

const DND_5E_SRD_SPECIES_SPELLCASTING_ABILITIES = ["intelligence", "wisdom", "charisma"];
const DND_5E_SRD_HIGH_ELF_WIZARD_CANTRIPS = ["chill-touch", "dancing-lights", "elementalism", "fire-bolt", "mending", "minor-illusion", "poison-spray", "prestidigitation"];

const DND_5E_SRD_ELF_LINEAGES: Record<Dnd5eSrdElfLineageId, Dnd5eSrdElfLineage> = {
  drow: { id: "drow", name: "Drow", cantrip: "dancing-lights", level3Spell: "faerie-fire", level5Spell: "darkness", senses: ["Darkvision 120 ft."] },
  "high-elf": { id: "high-elf", name: "High Elf", cantrip: "prestidigitation", level3Spell: "detect-magic", level5Spell: "misty-step" },
  "wood-elf": { id: "wood-elf", name: "Wood Elf", cantrip: "druidcraft", level3Spell: "longstrider", level5Spell: "pass-without-trace", speed: 35 }
};

const DND_5E_SRD_GNOME_LINEAGES: Record<Dnd5eSrdGnomeLineageId, Dnd5eSrdGnomeLineage> = {
  "forest-gnome": { id: "forest-gnome", name: "Forest Gnome", cantrips: ["minor-illusion"], spell: "speak-with-animals" },
  "rock-gnome": { id: "rock-gnome", name: "Rock Gnome", cantrips: ["mending", "prestidigitation"], clockworkDevice: true }
};

const DND_5E_SRD_TIEFLING_LEGACIES: Record<Dnd5eSrdTieflingLegacyId, Dnd5eSrdTieflingLegacy> = {
  abyssal: { id: "abyssal", name: "Abyssal", resistance: "poison", cantrip: "poison-spray", level3Spell: "ray-of-sickness", level5Spell: "hold-person" },
  chthonic: { id: "chthonic", name: "Chthonic", resistance: "necrotic", cantrip: "chill-touch", level3Spell: "false-life", level5Spell: "ray-of-enfeeblement" },
  infernal: { id: "infernal", name: "Infernal", resistance: "fire", cantrip: "fire-bolt", level3Spell: "hellish-rebuke", level5Spell: "darkness" }
};

const DND_5E_SRD_CLASS_SKILL_CHOICES: Dnd5eSrdClassSkillChoice[] = [
  { templateId: "barbarian", className: "Barbarian", count: 2, skillIds: ["animal-handling", "athletics", "intimidation", "nature", "perception", "survival"], source: DND_5E_SRD_VERSION },
  { templateId: "bard", className: "Bard", count: 3, skillIds: ["acrobatics", "animal-handling", "arcana", "athletics", "deception", "history", "insight", "intimidation", "investigation", "medicine", "nature", "perception", "performance", "persuasion", "religion", "sleight-of-hand", "stealth", "survival"], source: DND_5E_SRD_VERSION },
  { templateId: "cleric", className: "Cleric", count: 2, skillIds: ["history", "insight", "medicine", "persuasion", "religion"], source: DND_5E_SRD_VERSION },
  { templateId: "druid", className: "Druid", count: 2, skillIds: ["animal-handling", "arcana", "insight", "medicine", "nature", "perception", "religion", "survival"], source: DND_5E_SRD_VERSION },
  { templateId: "fighter", className: "Fighter", count: 2, skillIds: ["acrobatics", "animal-handling", "athletics", "history", "insight", "intimidation", "persuasion", "perception", "survival"], source: DND_5E_SRD_VERSION },
  { templateId: "monk", className: "Monk", count: 2, skillIds: ["acrobatics", "athletics", "history", "insight", "religion", "stealth"], source: DND_5E_SRD_VERSION },
  { templateId: "paladin", className: "Paladin", count: 2, skillIds: ["athletics", "insight", "intimidation", "medicine", "persuasion", "religion"], source: DND_5E_SRD_VERSION },
  { templateId: "ranger", className: "Ranger", count: 3, skillIds: ["animal-handling", "athletics", "insight", "investigation", "nature", "perception", "stealth", "survival"], source: DND_5E_SRD_VERSION },
  { templateId: "rogue", className: "Rogue", count: 4, skillIds: ["acrobatics", "athletics", "deception", "insight", "intimidation", "investigation", "perception", "persuasion", "sleight-of-hand", "stealth"], source: DND_5E_SRD_VERSION },
  { templateId: "sorcerer", className: "Sorcerer", count: 2, skillIds: ["arcana", "deception", "insight", "intimidation", "persuasion", "religion"], source: DND_5E_SRD_VERSION },
  { templateId: "warlock", className: "Warlock", count: 2, skillIds: ["arcana", "deception", "history", "intimidation", "investigation", "nature", "religion"], source: DND_5E_SRD_VERSION },
  { templateId: "wizard", className: "Wizard", count: 2, skillIds: ["arcana", "history", "insight", "investigation", "medicine", "nature", "religion"], source: DND_5E_SRD_VERSION }
];

const DND_5E_SRD_LANGUAGE_OPTIONS: Dnd5eSrdLanguageOption[] = [
  { id: "common", label: "Common", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "common-sign-language", label: "Common Sign Language", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "draconic", label: "Draconic", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "dwarvish", label: "Dwarvish", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "elvish", label: "Elvish", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "giant", label: "Giant", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "gnomish", label: "Gnomish", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "goblin", label: "Goblin", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "halfling", label: "Halfling", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "orc", label: "Orc", category: "standard", source: DND_5E_SRD_VERSION },
  { id: "abyssal", label: "Abyssal", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "celestial", label: "Celestial", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "deep-speech", label: "Deep Speech", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "druidic", label: "Druidic", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "infernal", label: "Infernal", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "primordial", label: "Primordial", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "sylvan", label: "Sylvan", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "thieves-cant", label: "Thieves' Cant", category: "rare", source: DND_5E_SRD_VERSION },
  { id: "undercommon", label: "Undercommon", category: "rare", source: DND_5E_SRD_VERSION }
];

const DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE: Dnd5eSrdOriginLanguageChoice = {
  count: 2,
  fixedLanguageIds: ["common"],
  languageIds: DND_5E_SRD_LANGUAGE_OPTIONS.filter((language) => language.category === "standard" && language.id !== "common").map((language) => language.id),
  source: DND_5E_SRD_VERSION
};

const DND_5E_SRD_CLASS_LANGUAGE_CHOICES: Dnd5eSrdClassLanguageChoice[] = DND_5E_SRD_CLASS_SKILL_CHOICES.map(({ templateId, className }) => ({
  templateId,
  className,
  count: templateId === "rogue" ? 1 : 0,
  fixedLanguageIds: templateId === "druid" ? ["druidic"] : templateId === "rogue" ? ["thieves-cant"] : [],
  languageIds: templateId === "rogue" ? DND_5E_SRD_LANGUAGE_OPTIONS.filter((language) => language.id !== "thieves-cant").map((language) => language.id) : [],
  source: DND_5E_SRD_VERSION
}));

const DND_5E_SRD_ARTISAN_TOOL_IDS = [
  "alchemists-supplies", "brewers-supplies", "calligraphers-supplies", "carpenters-tools", "cartographers-tools",
  "cobblers-tools", "cooks-utensils", "glassblowers-tools", "jewelers-tools", "leatherworkers-tools", "masons-tools",
  "painters-supplies", "potters-tools", "smiths-tools", "tinkers-tools", "weavers-tools", "woodcarvers-tools"
];
const DND_5E_SRD_GAMING_SET_IDS = ["dice-set", "dragonchess-set", "playing-cards", "three-dragon-ante-set"];
const DND_5E_SRD_MUSICAL_INSTRUMENT_IDS = ["bagpipes", "drum", "dulcimer", "flute", "horn", "lute", "lyre", "pan-flute", "shawm", "viol"];
const DND_5E_SRD_HOLY_SYMBOL_IDS = ["holy-symbol-amulet", "holy-symbol-emblem", "holy-symbol-reliquary"];

const equipmentGrant = (entryId: string, quantity?: number, data?: Record<string, unknown>): Dnd5eSrdEquipmentGrant => ({
  entryId,
  ...(quantity === undefined ? {} : { quantity }),
  ...(data ? { data } : {})
});
const equipmentChoice = (
  id: string,
  label: string,
  optionIds: string[],
  matchSelection?: Dnd5eSrdEquipmentChoice["matchSelection"]
): Dnd5eSrdEquipmentChoice => ({ id, label, count: 1, optionIds, ...(matchSelection ? { matchSelection } : {}) });
const equipmentPackage = (
  id: string,
  label: string,
  gp: number,
  grants: Dnd5eSrdEquipmentGrant[] = [],
  choices: Dnd5eSrdEquipmentChoice[] = []
): Dnd5eSrdStartingEquipmentPackage => ({ id, label, gp, grants, choices });

const DND_5E_SRD_CLASS_STARTING_EQUIPMENT: Dnd5eSrdClassStartingEquipment[] = [
  {
    templateId: "barbarian", className: "Barbarian", source: DND_5E_SRD_VERSION, sourcePage: 28, sourcePdfPage: 27,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Greataxe, four Handaxes, Explorer's Pack, and 15 GP", 15, [equipmentGrant("greataxe"), equipmentGrant("handaxe", 4), equipmentGrant("explorers-pack")]),
      equipmentPackage("gold", "75 GP", 75)
    ]
  },
  {
    templateId: "bard", className: "Bard", source: DND_5E_SRD_VERSION, sourcePage: 31, sourcePdfPage: 30,
    toolProficiencyChoice: { count: 3, optionIds: DND_5E_SRD_MUSICAL_INSTRUMENT_IDS }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Leather Armor, two Daggers, a Musical Instrument, Entertainer's Pack, and 19 GP", 19, [equipmentGrant("leather-armor"), equipmentGrant("dagger", 2), equipmentGrant("entertainers-pack")], [equipmentChoice("instrument", "Musical Instrument", DND_5E_SRD_MUSICAL_INSTRUMENT_IDS)]),
      equipmentPackage("gold", "90 GP", 90)
    ]
  },
  {
    templateId: "cleric", className: "Cleric", source: DND_5E_SRD_VERSION, sourcePage: 36, sourcePdfPage: 35,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Chain Shirt, Shield, Mace, Holy Symbol, Priest's Pack, and 7 GP", 7, [equipmentGrant("chain-shirt"), equipmentGrant("shield-armor"), equipmentGrant("mace"), equipmentGrant("priests-pack")], [equipmentChoice("holy-symbol", "Holy Symbol", DND_5E_SRD_HOLY_SYMBOL_IDS)]),
      equipmentPackage("gold", "110 GP", 110)
    ]
  },
  {
    templateId: "druid", className: "Druid", source: DND_5E_SRD_VERSION, sourcePage: 41, sourcePdfPage: 40,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: ["herbalism-kit"],
    packages: [
      equipmentPackage("equipment-a", "Leather Armor, Shield, Sickle, Druidic Focus (Quarterstaff), Explorer's Pack, Herbalism Kit, and 9 GP", 9, [equipmentGrant("leather-armor"), equipmentGrant("shield-armor"), equipmentGrant("sickle"), equipmentGrant("druidic-focus-wooden-staff"), equipmentGrant("explorers-pack"), equipmentGrant("herbalism-kit")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    templateId: "fighter", className: "Fighter", source: DND_5E_SRD_VERSION, sourcePage: 47, sourcePdfPage: 46,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Chain Mail, Greatsword, Flail, eight Javelins, Dungeoneer's Pack, and 4 GP", 4, [equipmentGrant("chain-mail"), equipmentGrant("greatsword"), equipmentGrant("flail"), equipmentGrant("javelin", 8), equipmentGrant("dungeoneers-pack")]),
      equipmentPackage("equipment-b", "Studded Leather Armor, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Dungeoneer's Pack, and 11 GP", 11, [equipmentGrant("studded-leather-armor"), equipmentGrant("scimitar"), equipmentGrant("shortsword"), equipmentGrant("longbow"), equipmentGrant("arrows"), equipmentGrant("quiver"), equipmentGrant("dungeoneers-pack")]),
      equipmentPackage("gold", "155 GP", 155)
    ]
  },
  {
    templateId: "monk", className: "Monk", source: DND_5E_SRD_VERSION, sourcePage: 49, sourcePdfPage: 48,
    toolProficiencyChoice: { count: 1, optionIds: [...DND_5E_SRD_ARTISAN_TOOL_IDS, ...DND_5E_SRD_MUSICAL_INSTRUMENT_IDS] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Spear, five Daggers, the chosen Artisan's Tools or Musical Instrument, Explorer's Pack, and 11 GP", 11, [equipmentGrant("spear"), equipmentGrant("dagger", 5), equipmentGrant("explorers-pack")], [equipmentChoice("chosen-tool", "Chosen Tool Proficiency", [...DND_5E_SRD_ARTISAN_TOOL_IDS, ...DND_5E_SRD_MUSICAL_INSTRUMENT_IDS], "class-tool-proficiency")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    templateId: "paladin", className: "Paladin", source: DND_5E_SRD_VERSION, sourcePage: 53, sourcePdfPage: 52,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Chain Mail, Shield, Longsword, six Javelins, Holy Symbol, Priest's Pack, and 9 GP", 9, [equipmentGrant("chain-mail"), equipmentGrant("shield-armor"), equipmentGrant("longsword"), equipmentGrant("javelin", 6), equipmentGrant("priests-pack")], [equipmentChoice("holy-symbol", "Holy Symbol", DND_5E_SRD_HOLY_SYMBOL_IDS)]),
      equipmentPackage("gold", "150 GP", 150)
    ]
  },
  {
    templateId: "ranger", className: "Ranger", source: DND_5E_SRD_VERSION, sourcePage: 57, sourcePdfPage: 56,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Studded Leather Armor, Scimitar, Shortsword, Longbow, 20 Arrows, Quiver, Druidic Focus (sprig of mistletoe), Explorer's Pack, and 7 GP", 7, [equipmentGrant("studded-leather-armor"), equipmentGrant("scimitar"), equipmentGrant("shortsword"), equipmentGrant("longbow"), equipmentGrant("arrows"), equipmentGrant("quiver"), equipmentGrant("druidic-focus-sprig-of-mistletoe"), equipmentGrant("explorers-pack")]),
      equipmentPackage("gold", "150 GP", 150)
    ]
  },
  {
    templateId: "rogue", className: "Rogue", source: DND_5E_SRD_VERSION, sourcePage: 61, sourcePdfPage: 60,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: ["thieves-tools"],
    packages: [
      equipmentPackage("equipment-a", "Leather Armor, two Daggers, Shortsword, Shortbow, 20 Arrows, Quiver, Thieves' Tools, Burglar's Pack, and 8 GP", 8, [equipmentGrant("leather-armor"), equipmentGrant("dagger", 2), equipmentGrant("shortsword"), equipmentGrant("shortbow"), equipmentGrant("arrows"), equipmentGrant("quiver"), equipmentGrant("thieves-tools"), equipmentGrant("burglars-pack")]),
      equipmentPackage("gold", "100 GP", 100)
    ]
  },
  {
    templateId: "sorcerer", className: "Sorcerer", source: DND_5E_SRD_VERSION, sourcePage: 64, sourcePdfPage: 63,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Spear, two Daggers, Arcane Focus (crystal), Dungeoneer's Pack, and 28 GP", 28, [equipmentGrant("spear"), equipmentGrant("dagger", 2), equipmentGrant("arcane-focus-crystal"), equipmentGrant("dungeoneers-pack")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    templateId: "warlock", className: "Warlock", source: DND_5E_SRD_VERSION, sourcePage: 70, sourcePdfPage: 69,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Leather Armor, Sickle, two Daggers, Arcane Focus (orb), Book (occult lore), Scholar's Pack, and 15 GP", 15, [equipmentGrant("leather-armor"), equipmentGrant("sickle"), equipmentGrant("dagger", 2), equipmentGrant("arcane-focus-orb"), equipmentGrant("book", undefined, { subject: "occult lore" }), equipmentGrant("scholars-pack")]),
      equipmentPackage("gold", "100 GP", 100)
    ]
  },
  {
    templateId: "wizard", className: "Wizard", source: DND_5E_SRD_VERSION, sourcePage: 77, sourcePdfPage: 76,
    toolProficiencyChoice: { count: 0, optionIds: [] }, fixedToolProficiencyIds: [],
    packages: [
      equipmentPackage("equipment-a", "Two Daggers, Arcane Focus (Quarterstaff), Robe, Spellbook, Scholar's Pack, and 5 GP", 5, [equipmentGrant("dagger", 2), equipmentGrant("arcane-focus-staff"), equipmentGrant("robe"), equipmentGrant("spellbook"), equipmentGrant("scholars-pack")]),
      equipmentPackage("gold", "55 GP", 55)
    ]
  }
];

const DND_5E_SRD_BACKGROUND_STARTING_EQUIPMENT: Dnd5eSrdBackgroundStartingEquipment[] = [
  {
    backgroundId: "acolyte", backgroundName: "Acolyte", source: DND_5E_SRD_VERSION, sourcePage: 83, sourcePdfPage: 82,
    toolProficiencyChoice: { count: 0, optionIds: [] },
    packages: [
      equipmentPackage("equipment-a", "Calligrapher's Supplies, Book (prayers), Holy Symbol, ten Parchment sheets, Robe, and 8 GP", 8, [equipmentGrant("calligraphers-supplies"), equipmentGrant("book", undefined, { subject: "prayers" }), equipmentGrant("parchment", 10), equipmentGrant("robe")], [equipmentChoice("holy-symbol", "Holy Symbol", DND_5E_SRD_HOLY_SYMBOL_IDS)]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    backgroundId: "criminal", backgroundName: "Criminal", source: DND_5E_SRD_VERSION, sourcePage: 83, sourcePdfPage: 82,
    toolProficiencyChoice: { count: 0, optionIds: [] },
    packages: [
      equipmentPackage("equipment-a", "Two Daggers, Thieves' Tools, Crowbar, two Pouches, Traveler's Clothes, and 16 GP", 16, [equipmentGrant("dagger", 2), equipmentGrant("thieves-tools"), equipmentGrant("crowbar"), equipmentGrant("pouch", 2), equipmentGrant("travelers-clothes")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    backgroundId: "sage", backgroundName: "Sage", source: DND_5E_SRD_VERSION, sourcePage: 83, sourcePdfPage: 82,
    toolProficiencyChoice: { count: 0, optionIds: [] },
    packages: [
      equipmentPackage("equipment-a", "Quarterstaff, Calligrapher's Supplies, Book (history), eight Parchment sheets, Robe, and 8 GP", 8, [equipmentGrant("quarterstaff"), equipmentGrant("calligraphers-supplies"), equipmentGrant("book", undefined, { subject: "history" }), equipmentGrant("parchment", 8), equipmentGrant("robe")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  },
  {
    backgroundId: "soldier", backgroundName: "Soldier", source: DND_5E_SRD_VERSION, sourcePage: 83, sourcePdfPage: 82,
    toolProficiencyChoice: { count: 1, optionIds: DND_5E_SRD_GAMING_SET_IDS },
    packages: [
      equipmentPackage("equipment-a", "Spear, Shortbow, 20 Arrows, chosen Gaming Set, Healer's Kit, Quiver, Traveler's Clothes, and 14 GP", 14, [equipmentGrant("spear"), equipmentGrant("shortbow"), equipmentGrant("arrows"), equipmentGrant("healers-kit"), equipmentGrant("quiver"), equipmentGrant("travelers-clothes")], [equipmentChoice("chosen-gaming-set", "Chosen Gaming Set Proficiency", DND_5E_SRD_GAMING_SET_IDS, "background-tool-proficiency")]),
      equipmentPackage("gold", "50 GP", 50)
    ]
  }
];

const DND_5E_SRD_WEAPON_IDS = [
  "club", "dagger", "greatclub", "handaxe", "javelin", "light-hammer", "mace", "quarterstaff", "sickle", "spear",
  "dart", "light-crossbow", "shortbow", "sling", "battleaxe", "flail", "glaive", "greataxe", "greatsword", "halberd",
  "lance", "longsword", "maul", "morningstar", "pike", "rapier", "scimitar", "shortsword", "trident", "warhammer",
  "war-pick", "whip", "blowgun", "hand-crossbow", "heavy-crossbow", "longbow", "musket", "pistol"
];

function dnd5eSrdWeaponMasteryOptions(): Dnd5eSrdWeaponMasteryOption[] {
  const compendium = srdIndex().byId;
  return DND_5E_SRD_WEAPON_IDS.flatMap((id) => {
    const entry = compendium.get(id);
    const weaponCategory = stringValue(entry?.data.weaponCategory);
    const weaponKind = stringValue(entry?.data.weaponKind);
    const mastery = stringValue(entry?.data.mastery);
    if (!entry || (weaponCategory !== "simple" && weaponCategory !== "martial") || (weaponKind !== "melee" && weaponKind !== "ranged") || !mastery) return [];
    return [{
      id,
      name: entry.name,
      weaponCategory,
      weaponKind,
      properties: normalizeStringArray(entry.data.properties),
      mastery,
      source: DND_5E_SRD_VERSION,
      sourcePage: 91 as const,
      sourcePdfPage: 90 as const
    }];
  });
}

function dnd5eSrdClassWeaponIds(templateId: string): string[] {
  if (!["barbarian", "fighter", "paladin", "ranger", "rogue"].includes(templateId)) return [];
  const options = dnd5eSrdWeaponMasteryOptions();
  if (templateId === "barbarian") return options.filter((weapon) => weapon.weaponKind === "melee").map((weapon) => weapon.id);
  if (["fighter", "paladin", "ranger"].includes(templateId)) return options.map((weapon) => weapon.id);
  if (templateId === "rogue") {
    return options.filter((weapon) => weapon.weaponCategory === "simple" || weapon.properties.includes("finesse") || weapon.properties.includes("light")).map((weapon) => weapon.id);
  }
  return [];
}

/** Compendium weapon ids eligible for this class's Weapon Mastery selections. */
export function dnd5eSrdWeaponMasteryEligibleWeaponIds(className: string): string[] {
  return [...dnd5eSrdClassWeaponIds(className.trim().toLowerCase())];
}

function dnd5eSrdWeaponMasteryRecord(
  weaponId: string,
  className: string,
  selectedAtLevel: number
): Record<string, unknown> {
  const weapon = dnd5eSrdWeaponMasteryOptions().find((option) => option.id === weaponId);
  if (!weapon) throw new Error(`Unknown Weapon Mastery weapon: ${weaponId}`);
  return {
    weaponId,
    weaponName: weapon.name,
    weaponCategory: weapon.weaponCategory,
    weaponKind: weapon.weaponKind,
    mastery: weapon.mastery,
    className,
    source: DND_5E_SRD_VERSION,
    selectedAtLevel,
    swapTiming: "manual-long-rest"
  };
}

function dnd5eSrdStoredWeaponMasteriesByClass(actor: Actor): Record<string, Record<string, unknown>[]> {
  const result: Record<string, Record<string, unknown>[]> = {};
  const storedByClass = recordValue(actor.data.weaponMasteriesByClass);
  for (const [className, raw] of Object.entries(storedByClass)) {
    if (!Array.isArray(raw)) continue;
    result[className] = raw.map((entry) => cloneJsonRecord(recordValue(entry))).filter((entry) => stringValue(entry.weaponId));
  }
  const primaryClass = stringValue(actor.data.class);
  const flat = Array.isArray(actor.data.weaponMasteries) ? actor.data.weaponMasteries : [];
  for (const raw of flat) {
    const entry = cloneJsonRecord(recordValue(raw));
    const weaponId = stringValue(entry.weaponId);
    const className = stringValue(entry.className) ?? primaryClass;
    if (!weaponId || !className) continue;
    const key = Object.keys(result).find((candidate) => candidate.toLowerCase() === className.toLowerCase()) ?? className;
    result[key] ??= [];
    if (!result[key]!.some((candidate) => stringValue(candidate.weaponId) === weaponId)) result[key]!.push({ ...entry, className: key });
  }
  return result;
}

/**
 * Applies a complete replacement mastery selection for the advanced class.
 * Existing complete selections are preserved; missing or newly increased
 * selections are never filled silently.
 */
export function applyDnd5eSrdWeaponMasteryAdvancement(
  actor: Actor,
  className: string,
  classLevel: number,
  weaponMasteryChoices?: string[]
): Record<string, unknown> {
  const canonicalClassName = Object.keys(dnd5eSrdMulticlassPrerequisites).find((candidate) => candidate.toLowerCase() === className.toLowerCase()) ?? className;
  const requiredCount = dnd5eSrdWeaponMasteryChoiceCount(canonicalClassName, classLevel);
  const byClass = dnd5eSrdStoredWeaponMasteriesByClass(actor);
  const storedKey = Object.keys(byClass).find((candidate) => candidate.toLowerCase() === canonicalClassName.toLowerCase());
  const existing = storedKey ? byClass[storedKey]! : [];
  if (storedKey && storedKey !== canonicalClassName) {
    delete byClass[storedKey];
    byClass[canonicalClassName] = existing;
  }

  if (weaponMasteryChoices !== undefined) {
    const normalized = weaponMasteryChoices.map((choice) => normalizeDnd5eSrdOriginId(choice));
    if (requiredCount === 0 && normalized.length > 0) throw new Error(`${canonicalClassName} has no Weapon Mastery selections at level ${classLevel}`);
    if (normalized.length !== requiredCount) throw new Error(`${canonicalClassName} level ${classLevel} requires exactly ${requiredCount} Weapon Mastery weapons`);
    if (new Set(normalized).size !== normalized.length) throw new Error("Weapon Mastery choices cannot repeat a weapon");
    const eligible = new Set(dnd5eSrdWeaponMasteryEligibleWeaponIds(canonicalClassName));
    const invalid = normalized.find((weaponId) => !eligible.has(weaponId));
    if (invalid) throw new Error(`${invalid} is not eligible for ${canonicalClassName} Weapon Mastery`);
    if (requiredCount > 0) byClass[canonicalClassName] = normalized.map((weaponId) => dnd5eSrdWeaponMasteryRecord(weaponId, canonicalClassName, classLevel));
    else delete byClass[canonicalClassName];
  } else if (existing.length !== requiredCount) {
    throw new Error(`${canonicalClassName} level ${classLevel} requires an explicit complete selection of ${requiredCount} Weapon Mastery weapons`);
  }

  const flattened: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const entries of Object.values(byClass)) {
    for (const entry of entries) {
      const weaponId = stringValue(entry.weaponId);
      if (!weaponId || seen.has(weaponId)) continue;
      seen.add(weaponId);
      flattened.push(cloneJsonRecord(entry));
    }
  }
  return { ...actor.data, weaponMasteriesByClass: byClass, weaponMasteries: flattened };
}

const DND_5E_SRD_CLASS_WEAPON_MASTERY_CHOICES: Dnd5eSrdClassWeaponMasteryChoice[] = DND_5E_SRD_CLASS_SKILL_CHOICES.map(({ templateId, className }) => {
  const pageByClass: Record<string, [number, number]> = {
    barbarian: [29, 28], fighter: [48, 47], paladin: [54, 53], ranger: [58, 57], rogue: [62, 61]
  };
  const [sourcePage, sourcePdfPage] = pageByClass[templateId] ?? [0, 0];
  return {
    templateId,
    className,
    count: templateId === "fighter" ? 3 : ["barbarian", "paladin", "ranger", "rogue"].includes(templateId) ? 2 : 0,
    weaponIds: dnd5eSrdClassWeaponIds(templateId),
    source: DND_5E_SRD_VERSION,
    sourcePage,
    sourcePdfPage
  };
});

function dnd5eSrdSpellChoiceOptions(): Dnd5eSrdSpellChoiceOption[] {
  return srdIndex().entries
    .filter((entry) => entry.type === "spell" && (entry.data.level === 0 || entry.data.level === 1) && normalizeStringArray(entry.data.classes).length > 0)
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      level: entry.data.level as 0 | 1,
      classes: [...normalizeStringArray(entry.data.classes)],
      ritual: booleanValue(entry.data.ritual),
      source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION
    }))
    .sort((left, right) => left.level - right.level || left.name.localeCompare(right.name));
}

const DND_5E_SRD_CLASS_SPELL_CHOICE_SEEDS: Array<Omit<Dnd5eSrdClassSpellChoice, "cantripIds" | "levelOneSpellIds" | "source">> = [
  { templateId: "barbarian", className: "Barbarian", cantripCount: 0, preparedSpellCount: 0, spellbookSpellCount: 0, alwaysPreparedSpellIds: [], slotPool: "none", slotCount: 0, slotRecovery: "none", changeTiming: "none", sourcePage: 28, sourcePdfPage: 27 },
  { templateId: "bard", className: "Bard", spellcastingAbility: "charisma", cantripCount: 2, preparedSpellCount: 4, spellbookSpellCount: 0, alwaysPreparedSpellIds: [], slotPool: "spellcasting", slotCount: 2, slotRecovery: "long", changeTiming: "class-level", sourcePage: 31, sourcePdfPage: 30 },
  { templateId: "cleric", className: "Cleric", spellcastingAbility: "wisdom", cantripCount: 3, preparedSpellCount: 4, spellbookSpellCount: 0, alwaysPreparedSpellIds: [], slotPool: "spellcasting", slotCount: 2, slotRecovery: "long", changeTiming: "long-rest", sourcePage: 36, sourcePdfPage: 35 },
  { templateId: "druid", className: "Druid", spellcastingAbility: "wisdom", cantripCount: 2, preparedSpellCount: 4, spellbookSpellCount: 0, alwaysPreparedSpellIds: ["speak-with-animals"], slotPool: "spellcasting", slotCount: 2, slotRecovery: "long", changeTiming: "long-rest", sourcePage: 41, sourcePdfPage: 40 },
  { templateId: "fighter", className: "Fighter", cantripCount: 0, preparedSpellCount: 0, spellbookSpellCount: 0, alwaysPreparedSpellIds: [], slotPool: "none", slotCount: 0, slotRecovery: "none", changeTiming: "none", sourcePage: 47, sourcePdfPage: 46 },
  { templateId: "monk", className: "Monk", cantripCount: 0, preparedSpellCount: 0, spellbookSpellCount: 0, alwaysPreparedSpellIds: [], slotPool: "none", slotCount: 0, slotRecovery: "none", changeTiming: "none", sourcePage: 49, sourcePdfPage: 48 },
  { templateId: "paladin", className: "Paladin", spellcastingAbility: "charisma", cantripCount: 0, preparedSpellCount: 2, spellbookSpellCount: 0, alwaysPreparedSpellIds: [], slotPool: "spellcasting", slotCount: 2, slotRecovery: "long", changeTiming: "long-rest", sourcePage: 53, sourcePdfPage: 52 },
  { templateId: "ranger", className: "Ranger", spellcastingAbility: "wisdom", cantripCount: 0, preparedSpellCount: 2, spellbookSpellCount: 0, alwaysPreparedSpellIds: ["hunters-mark"], slotPool: "spellcasting", slotCount: 2, slotRecovery: "long", changeTiming: "class-level", sourcePage: 57, sourcePdfPage: 56 },
  { templateId: "rogue", className: "Rogue", cantripCount: 0, preparedSpellCount: 0, spellbookSpellCount: 0, alwaysPreparedSpellIds: [], slotPool: "none", slotCount: 0, slotRecovery: "none", changeTiming: "none", sourcePage: 61, sourcePdfPage: 60 },
  { templateId: "sorcerer", className: "Sorcerer", spellcastingAbility: "charisma", cantripCount: 4, preparedSpellCount: 2, spellbookSpellCount: 0, alwaysPreparedSpellIds: [], slotPool: "spellcasting", slotCount: 2, slotRecovery: "long", changeTiming: "class-level", sourcePage: 64, sourcePdfPage: 63 },
  { templateId: "warlock", className: "Warlock", spellcastingAbility: "charisma", cantripCount: 2, preparedSpellCount: 2, spellbookSpellCount: 0, alwaysPreparedSpellIds: [], slotPool: "pact-magic", slotCount: 1, slotRecovery: "short", changeTiming: "class-level", sourcePage: 70, sourcePdfPage: 69 },
  { templateId: "wizard", className: "Wizard", spellcastingAbility: "intelligence", cantripCount: 3, preparedSpellCount: 4, spellbookSpellCount: 6, alwaysPreparedSpellIds: [], slotPool: "spellcasting", slotCount: 2, slotRecovery: "long", changeTiming: "long-rest", sourcePage: 77, sourcePdfPage: 76 }
];

function dnd5eSrdClassSpellChoices(): Dnd5eSrdClassSpellChoice[] {
  const spells = dnd5eSrdSpellChoiceOptions();
  return DND_5E_SRD_CLASS_SPELL_CHOICE_SEEDS.map((seed) => ({
    ...seed,
    cantripIds: spells.filter((spell) => spell.level === 0 && spell.classes.includes(seed.templateId)).map((spell) => spell.id),
    levelOneSpellIds: spells.filter((spell) => spell.level === 1 && spell.classes.includes(seed.templateId)).map((spell) => spell.id),
    alwaysPreparedSpellIds: [...seed.alwaysPreparedSpellIds],
    source: DND_5E_SRD_VERSION
  }));
}

const DND_5E_SRD_FIGHTING_STYLES = [
  { id: "archery", name: "Archery", summary: "+2 to attack rolls made with Ranged weapons.", automation: "manual" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION, sourcePage: 87 as const, sourcePdfPage: 86 as const },
  { id: "defense", name: "Defense", summary: "+1 Armor Class while wearing Light, Medium, or Heavy armor.", automation: "manual" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION, sourcePage: 88 as const, sourcePdfPage: 87 as const },
  { id: "great-weapon-fighting", name: "Great Weapon Fighting", summary: "Treat a 1 or 2 on a two-handed or versatile melee weapon damage die as a 3.", automation: "manual" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION, sourcePage: 88 as const, sourcePdfPage: 87 as const },
  { id: "two-weapon-fighting", name: "Two-Weapon Fighting", summary: "Add the attack ability modifier to the extra attack damage granted by the Light property.", automation: "manual" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION, sourcePage: 88 as const, sourcePdfPage: 87 as const }
];

const DND_5E_SRD_DIVINE_ORDERS = [
  { id: "protector", name: "Protector", summary: "Gain Martial weapon proficiency and Heavy armor training.", automation: "manual" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION, sourcePage: 37 as const, sourcePdfPage: 36 as const },
  { id: "thaumaturge", name: "Thaumaturge", summary: "Learn one extra Cleric cantrip and add Wisdom modifier (minimum +1) to Intelligence (Arcana or Religion) checks.", automation: "manual" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION, sourcePage: 37 as const, sourcePdfPage: 36 as const }
];

const DND_5E_SRD_PRIMAL_ORDERS = [
  { id: "magician", name: "Magician", summary: "Learn one extra Druid cantrip and add Wisdom modifier (minimum +1) to Intelligence (Arcana or Nature) checks.", automation: "manual" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION, sourcePage: 42 as const, sourcePdfPage: 41 as const },
  { id: "warden", name: "Warden", summary: "Gain Martial weapon proficiency and Medium armor training.", automation: "manual" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION, sourcePage: 42 as const, sourcePdfPage: 41 as const }
];

const DND_5E_SRD_LEVEL_ONE_ELDRITCH_INVOCATIONS: Dnd5eSrdEldritchInvocationOption[] = [
  { id: "armor-of-shadows", name: "Armor of Shadows", minimumWarlockLevel: 1, grantedSpellId: "mage-armor", summary: "Cast Mage Armor on yourself without expending a spell slot.", automation: "item", source: DND_5E_SRD_VERSION, sourcePage: 72, sourcePdfPage: 71 },
  { id: "eldritch-mind", name: "Eldritch Mind", minimumWarlockLevel: 1, summary: "Advantage on Constitution saving throws made to maintain Concentration.", automation: "manual", source: DND_5E_SRD_VERSION, sourcePage: 72, sourcePdfPage: 71 },
  { id: "pact-of-the-blade", name: "Pact of the Blade", minimumWarlockLevel: 1, summary: "Conjure or bond a pact weapon; weapon selection and active bond remain manual runtime choices.", automation: "manual", source: DND_5E_SRD_VERSION, sourcePage: 74, sourcePdfPage: 73 },
  { id: "pact-of-the-chain", name: "Pact of the Chain", minimumWarlockLevel: 1, grantedSpellId: "find-familiar", summary: "Learn Find Familiar and cast it as a Magic action without expending a spell slot.", automation: "item", source: DND_5E_SRD_VERSION, sourcePage: 74, sourcePdfPage: 73 },
  { id: "pact-of-the-tome", name: "Pact of the Tome", minimumWarlockLevel: 1, pactTomeCantripCount: 3, pactTomeRitualCount: 2, summary: "Choose three cantrips and two level 1 ritual spells from any class list; the book keeps them prepared as Warlock spells.", automation: "item", source: DND_5E_SRD_VERSION, sourcePage: 74, sourcePdfPage: 73 }
];

const DND_5E_SRD_ORIGIN_FEAT_OPTIONS: Dnd5eSrdOriginFeatOption[] = [
  { id: "Alert", name: "Alert", source: DND_5E_SRD_VERSION, sourcePage: 87, sourcePdfPage: 86 },
  { id: "Magic Initiate (Cleric)", name: "Magic Initiate (Cleric)", magicInitiateClass: "cleric", cantripCount: 2, levelOneSpellCount: 1, source: DND_5E_SRD_VERSION, sourcePage: 87, sourcePdfPage: 86 },
  { id: "Magic Initiate (Druid)", name: "Magic Initiate (Druid)", magicInitiateClass: "druid", cantripCount: 2, levelOneSpellCount: 1, source: DND_5E_SRD_VERSION, sourcePage: 87, sourcePdfPage: 86 },
  { id: "Magic Initiate (Wizard)", name: "Magic Initiate (Wizard)", magicInitiateClass: "wizard", cantripCount: 2, levelOneSpellCount: 1, source: DND_5E_SRD_VERSION, sourcePage: 87, sourcePdfPage: 86 },
  { id: "Savage Attacker", name: "Savage Attacker", source: DND_5E_SRD_VERSION, sourcePage: 87, sourcePdfPage: 86 },
  { id: "Skilled", name: "Skilled", skilledProficiencyCount: 3, source: DND_5E_SRD_VERSION, sourcePage: 87, sourcePdfPage: 86 }
];

const DND_5E_SRD_LEVEL_ONE_CLASS_FEATURE_CHOICES: Dnd5eSrdLevelOneClassFeatureChoice[] = [
  { templateId: "fighter", field: "fightingStyle", count: 1, optionIds: DND_5E_SRD_FIGHTING_STYLES.map((option) => option.id), source: DND_5E_SRD_VERSION, sourcePage: 47, sourcePdfPage: 46 },
  { templateId: "cleric", field: "divineOrder", count: 1, optionIds: DND_5E_SRD_DIVINE_ORDERS.map((option) => option.id), source: DND_5E_SRD_VERSION, sourcePage: 37, sourcePdfPage: 36 },
  { templateId: "druid", field: "primalOrder", count: 1, optionIds: DND_5E_SRD_PRIMAL_ORDERS.map((option) => option.id), source: DND_5E_SRD_VERSION, sourcePage: 42, sourcePdfPage: 41 },
  { templateId: "rogue", field: "rogueExpertiseChoices", count: 2, optionIds: [], source: DND_5E_SRD_VERSION, sourcePage: 61, sourcePdfPage: 60 },
  { templateId: "warlock", field: "eldritchInvocation", count: 1, optionIds: DND_5E_SRD_LEVEL_ONE_ELDRITCH_INVOCATIONS.map((option) => option.id), source: DND_5E_SRD_VERSION, sourcePage: 70, sourcePdfPage: 69 }
];

export function dnd5eSrdCharacterOrigins(): Dnd5eSrdCharacterOrigins {
  return {
    standardArray: { abilities: [...DND_5E_SRD_ABILITIES], values: [...DND_5E_SRD_STANDARD_ARRAY] },
    backgrounds: DND_5E_SRD_BACKGROUNDS.map((background) => ({ ...background, abilityScores: [...background.abilityScores], skillProficiencies: [...background.skillProficiencies], toolProficiencies: [...background.toolProficiencies] })),
    species: DND_5E_SRD_SPECIES.map((species) => ({ ...species, traits: [...species.traits], senses: species.senses ? [...species.senses] : undefined })),
    draconicAncestors: DND_5E_SRD_DRACONIC_ANCESTORS.map((ancestor) => ({ ...ancestor })),
    giantAncestries: DND_5E_SRD_GIANT_ANCESTRIES.map((ancestry) => ({ ...ancestry })),
    classSkillChoices: DND_5E_SRD_CLASS_SKILL_CHOICES.map((choice) => ({ ...choice, skillIds: [...choice.skillIds] })),
    languages: DND_5E_SRD_LANGUAGE_OPTIONS.map((language) => ({ ...language })),
    originLanguageChoice: {
      ...DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE,
      fixedLanguageIds: [...DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE.fixedLanguageIds],
      languageIds: [...DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE.languageIds]
    },
    classLanguageChoices: DND_5E_SRD_CLASS_LANGUAGE_CHOICES.map((choice) => ({
      ...choice,
      fixedLanguageIds: [...choice.fixedLanguageIds],
      languageIds: [...choice.languageIds]
    })),
    classStartingEquipment: DND_5E_SRD_CLASS_STARTING_EQUIPMENT.map((entry) => ({
      ...entry,
      fixedToolProficiencyIds: [...entry.fixedToolProficiencyIds],
      toolProficiencyChoice: { ...entry.toolProficiencyChoice, optionIds: [...entry.toolProficiencyChoice.optionIds] },
      packages: entry.packages.map((pkg) => ({
        ...pkg,
        grants: pkg.grants.map((grant) => ({ ...grant, ...(grant.data ? { data: cloneJsonRecord(grant.data) } : {}) })),
        choices: pkg.choices.map((choice) => ({ ...choice, optionIds: [...choice.optionIds] }))
      }))
    })),
    backgroundStartingEquipment: DND_5E_SRD_BACKGROUND_STARTING_EQUIPMENT.map((entry) => ({
      ...entry,
      toolProficiencyChoice: { ...entry.toolProficiencyChoice, optionIds: [...entry.toolProficiencyChoice.optionIds] },
      packages: entry.packages.map((pkg) => ({
        ...pkg,
        grants: pkg.grants.map((grant) => ({ ...grant, ...(grant.data ? { data: cloneJsonRecord(grant.data) } : {}) })),
        choices: pkg.choices.map((choice) => ({ ...choice, optionIds: [...choice.optionIds] }))
      }))
    })),
    weaponMasteryOptions: dnd5eSrdWeaponMasteryOptions().map((option) => ({ ...option, properties: [...option.properties] })),
    classWeaponMasteryChoices: DND_5E_SRD_CLASS_WEAPON_MASTERY_CHOICES.map((choice) => ({ ...choice, weaponIds: [...choice.weaponIds] })),
    spellOptions: dnd5eSrdSpellChoiceOptions().map((option) => ({ ...option, classes: [...option.classes] })),
    classSpellChoices: dnd5eSrdClassSpellChoices().map((choice) => ({ ...choice, cantripIds: [...choice.cantripIds], levelOneSpellIds: [...choice.levelOneSpellIds], alwaysPreparedSpellIds: [...choice.alwaysPreparedSpellIds] })),
    levelOneClassFeatureChoices: DND_5E_SRD_LEVEL_ONE_CLASS_FEATURE_CHOICES.map((choice) => ({ ...choice, optionIds: [...choice.optionIds] })),
    fightingStyles: DND_5E_SRD_FIGHTING_STYLES.map((option) => ({ ...option })),
    divineOrders: DND_5E_SRD_DIVINE_ORDERS.map((option) => ({ ...option })),
    primalOrders: DND_5E_SRD_PRIMAL_ORDERS.map((option) => ({ ...option })),
    eldritchInvocations: DND_5E_SRD_LEVEL_ONE_ELDRITCH_INVOCATIONS.map((option) => ({ ...option })),
    originFeatOptions: DND_5E_SRD_ORIGIN_FEAT_OPTIONS.map((option) => ({ ...option })),
    skilledProficiencyOptions: [
      ...dnd5eSrdSkills().map((skill) => ({ id: skill.id, label: skill.label, category: "skill" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION })),
      ...dnd5eSrdTools().map((tool) => ({ id: tool.id, label: tool.label, category: "tool" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION }))
    ],
    elfLineages: Object.values(DND_5E_SRD_ELF_LINEAGES).map((lineage) => ({ id: lineage.id, name: lineage.name, cantrip: lineage.cantrip, level3Spell: lineage.level3Spell, level5Spell: lineage.level5Spell })),
    gnomeLineages: Object.values(DND_5E_SRD_GNOME_LINEAGES).map((lineage) => ({ id: lineage.id, name: lineage.name })),
    tieflingLegacies: Object.values(DND_5E_SRD_TIEFLING_LEGACIES).map((legacy) => ({ id: legacy.id, name: legacy.name, resistance: legacy.resistance })),
    highElfCantrips: [...DND_5E_SRD_HIGH_ELF_WIZARD_CANTRIPS],
    skills: dnd5eSrdSkills(),
    originFeats: DND_5E_SRD_ORIGIN_FEAT_OPTIONS.map((feat) => feat.id),
    spellcastingAbilities: [...DND_5E_SRD_SPECIES_SPELLCASTING_ABILITIES]
  };
}

function dnd5eSrdClassSkillChoiceForTemplate(templateId: string): Dnd5eSrdClassSkillChoice | undefined {
  return DND_5E_SRD_CLASS_SKILL_CHOICES.find((choice) => choice.templateId === templateId);
}

function dnd5eSrdClassLanguageChoiceForTemplate(templateId: string): Dnd5eSrdClassLanguageChoice | undefined {
  return DND_5E_SRD_CLASS_LANGUAGE_CHOICES.find((choice) => choice.templateId === templateId);
}

function dnd5eSrdDraconicAncestorById(value: string): Dnd5eSrdDraconicAncestor | undefined {
  const id = normalizeDnd5eSrdOriginId(value).replace(/-dragon$/, "");
  return DND_5E_SRD_DRACONIC_ANCESTORS.find((ancestor) => ancestor.id === id);
}

function dnd5eSrdGiantAncestryById(value: string): Dnd5eSrdGiantAncestryChoice | undefined {
  const id = normalizeDnd5eSrdOriginId(value).replace(/-giant$/, "");
  return DND_5E_SRD_GIANT_ANCESTRIES.find((ancestry) => ancestry.id === id);
}

function dnd5eSrdAssertClassSkillSelection(
  template: CharacterTemplate,
  background: Dnd5eSrdCharacterBackground,
  value: unknown
): string[] {
  const choice = dnd5eSrdClassSkillChoiceForTemplate(template.id);
  if (!choice) throw new Error("D&D SRD class skill choices are unavailable for this class template");
  if (!Array.isArray(value) || value.some((skill) => typeof skill !== "string" || !skill.trim())) {
    throw new Error(`D&D SRD ${choice.className} skill proficiencies must be a list of ${choice.count} skills`);
  }
  const skills = value.map((skill) => normalizeDnd5eSrdSkillId(skill));
  if (skills.length !== choice.count) throw new Error(`D&D SRD ${choice.className} requires exactly ${choice.count} class skill proficiencies`);
  if (new Set(skills).size !== skills.length) throw new Error("D&D SRD class skill proficiencies cannot repeat a skill");
  const allowed = new Set(choice.skillIds);
  if (skills.some((skill) => !allowed.has(skill))) throw new Error(`D&D SRD class skill proficiencies must come from the ${choice.className} skill list`);
  const duplicateBackgroundSkill = skills.find((skill) => background.skillProficiencies.includes(skill));
  if (duplicateBackgroundSkill) {
    const label = dnd5eSrdSkills().find((skill) => skill.id === duplicateBackgroundSkill)?.label ?? duplicateBackgroundSkill;
    throw new Error(`D&D SRD ${choice.className} class skills cannot repeat ${label} from ${background.name}`);
  }
  return skills;
}

interface Dnd5eSrdLanguageSelectionBuild {
  originLanguageChoices: string[];
  classLanguageChoices: string[];
  classFeatureLanguages: string[];
}

interface Dnd5eSrdStartingSelectionBuild {
  items: CharacterTemplateItem[];
  gp: number;
  classToolProficiencyIds: string[];
  backgroundToolProficiencyIds: string[];
  weaponMasteries: Array<{
    weaponId: string;
    weaponName: string;
    weaponCategory: "simple" | "martial";
    weaponKind: "melee" | "ranged";
    mastery: string;
    source: typeof DND_5E_SRD_VERSION;
    selectedAtLevel: 1;
    swapTiming: "manual-long-rest";
  }>;
  origin: Record<string, unknown>;
}

interface Dnd5eSrdLevelOneRuleSelectionBuild {
  items: CharacterTemplateItem[];
  resources: Record<string, Record<string, unknown> & { current: number; max: number }>;
  skillProficiencyIds: string[];
  toolProficiencyIds: string[];
  features: string[];
  data: Record<string, unknown>;
  origin: Record<string, unknown>;
}

type Dnd5eSrdCreationIssueAdder = (
  field: Dnd5eSrdLevelOneCreationIssue["field"],
  code: string,
  message: string
) => void;

function dnd5eSrdNormalizeStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string" || !entry.trim())) return undefined;
  return value.map((entry) => normalizeDnd5eSrdOriginId(entry as string));
}

function dnd5eSrdNormalizeEquipmentChoiceRecord(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.some(([, choice]) => typeof choice !== "string" || !choice.trim())) return undefined;
  return Object.fromEntries(entries.map(([key, choice]) => [normalizeDnd5eSrdOriginId(key), normalizeDnd5eSrdOriginId(choice as string)]));
}

function dnd5eSrdResolveStartingSelections(
  template: CharacterTemplate,
  background: Dnd5eSrdCharacterBackground | undefined,
  options: Dnd5eSrdCharacterOriginOptions,
  addIssue: Dnd5eSrdCreationIssueAdder
): Dnd5eSrdStartingSelectionBuild | undefined {
  let invalid = false;
  const issue: Dnd5eSrdCreationIssueAdder = (field, code, message) => {
    invalid = true;
    addIssue(field, code, message);
  };
  const classEquipment = DND_5E_SRD_CLASS_STARTING_EQUIPMENT.find((entry) => entry.templateId === template.id);
  const backgroundEquipment = background
    ? DND_5E_SRD_BACKGROUND_STARTING_EQUIPMENT.find((entry) => entry.backgroundId === background.id)
    : undefined;
  if (!classEquipment) issue("classEquipmentPackageId", "unsupported_class", "Starting equipment is unavailable for this D&D SRD class template");
  if (background && !backgroundEquipment) issue("backgroundEquipmentPackageId", "unsupported_background", "Starting equipment is unavailable for this D&D SRD background");

  const classPackageId = stringValue(options.classEquipmentPackageId);
  const backgroundPackageId = stringValue(options.backgroundEquipmentPackageId);
  const classPackage = classEquipment?.packages.find((pkg) => pkg.id === classPackageId);
  const backgroundPackage = backgroundEquipment?.packages.find((pkg) => pkg.id === backgroundPackageId);
  if (!classPackageId) issue("classEquipmentPackageId", "required", `Choose a ${classEquipment?.className ?? "class"} starting-equipment package`);
  else if (classEquipment && !classPackage) issue("classEquipmentPackageId", "invalid_choice", `Choose a starting-equipment package published for ${classEquipment.className}`);
  if (!backgroundPackageId) issue("backgroundEquipmentPackageId", "required", `Choose a ${backgroundEquipment?.backgroundName ?? "background"} starting-equipment package`);
  else if (backgroundEquipment && !backgroundPackage) issue("backgroundEquipmentPackageId", "invalid_choice", `Choose a starting-equipment package published for ${backgroundEquipment.backgroundName}`);

  let classToolChoices: string[] = [];
  if (classEquipment) {
    const raw = options.classToolProficiencyChoices;
    if (raw === undefined && classEquipment.toolProficiencyChoice.count > 0) {
      issue("classToolProficiencyChoices", "required", `Choose exactly ${classEquipment.toolProficiencyChoice.count} ${classEquipment.className} tool ${classEquipment.toolProficiencyChoice.count === 1 ? "proficiency" : "proficiencies"}`);
    } else if (raw !== undefined) {
      const normalized = dnd5eSrdNormalizeStringList(raw);
      if (!normalized) issue("classToolProficiencyChoices", "invalid_type", "Class tool proficiency choices must be a list of tool identifiers");
      else {
        classToolChoices = normalized;
        if (classEquipment.toolProficiencyChoice.count === 0 && normalized.length > 0) issue("classToolProficiencyChoices", "not_available", `${classEquipment.className} has no selectable level-one tool proficiency`);
        else if (normalized.length !== classEquipment.toolProficiencyChoice.count) issue("classToolProficiencyChoices", "invalid_count", `Choose exactly ${classEquipment.toolProficiencyChoice.count} ${classEquipment.className} tool ${classEquipment.toolProficiencyChoice.count === 1 ? "proficiency" : "proficiencies"}`);
        if (new Set(normalized).size !== normalized.length) issue("classToolProficiencyChoices", "duplicate_tool", "Class tool proficiency choices cannot repeat a tool");
        const allowed = new Set(classEquipment.toolProficiencyChoice.optionIds);
        if (normalized.some((id) => !allowed.has(id))) issue("classToolProficiencyChoices", "outside_class_list", `Choose ${classEquipment.className} tools from its published tool list`);
      }
    }
  }

  let backgroundToolChoices: string[] = [];
  if (backgroundEquipment) {
    const raw = options.backgroundToolProficiencyChoice;
    if (!raw && backgroundEquipment.toolProficiencyChoice.count > 0) {
      issue("backgroundToolProficiencyChoice", "required", `Choose the ${backgroundEquipment.backgroundName} tool proficiency`);
    } else if (raw) {
      const normalized = normalizeDnd5eSrdOriginId(raw);
      backgroundToolChoices = [normalized];
      if (backgroundEquipment.toolProficiencyChoice.count === 0) issue("backgroundToolProficiencyChoice", "not_available", `${backgroundEquipment.backgroundName} has no selectable tool proficiency`);
      else if (!backgroundEquipment.toolProficiencyChoice.optionIds.includes(normalized)) issue("backgroundToolProficiencyChoice", "outside_background_list", `Choose the ${backgroundEquipment.backgroundName} tool from its published tool list`);
    }
  }

  const resolveChoices = (
    field: "classEquipmentChoices" | "backgroundEquipmentChoices",
    raw: unknown,
    pkg: Dnd5eSrdStartingEquipmentPackage | undefined,
    sourceLabel: string
  ): Record<string, string> => {
    const explicitChoices = pkg?.choices.filter((choice) => !choice.matchSelection) ?? [];
    if (raw === undefined) {
      if (explicitChoices.length > 0) issue(field, "required", `Complete the ${sourceLabel} equipment choices`);
      return {};
    }
    const record = dnd5eSrdNormalizeEquipmentChoiceRecord(raw);
    if (!record) {
      issue(field, "invalid_type", `${sourceLabel} equipment choices must map choice identifiers to option identifiers`);
      return {};
    }
    const expected = new Set(explicitChoices.map((choice) => choice.id));
    const provided = Object.keys(record);
    if (provided.some((id) => !expected.has(id))) issue(field, "unexpected_choice", `${sourceLabel} equipment choices include a choice not published for the selected package`);
    for (const choice of explicitChoices) {
      const selected = record[choice.id];
      if (!selected) issue(field, "required_choice", `Choose ${choice.label} for the ${sourceLabel} equipment package`);
      else if (!choice.optionIds.includes(selected)) issue(field, "invalid_choice", `Choose ${choice.label} from the published equipment options`);
    }
    return record;
  };
  const classEquipmentChoices = resolveChoices("classEquipmentChoices", options.classEquipmentChoices, classPackage, "class");
  const backgroundEquipmentChoices = resolveChoices("backgroundEquipmentChoices", options.backgroundEquipmentChoices, backgroundPackage, "background");

  const masteryChoice = DND_5E_SRD_CLASS_WEAPON_MASTERY_CHOICES.find((entry) => entry.templateId === template.id);
  let selectedMasteryIds: string[] = [];
  const rawMasteries = options.weaponMasteryChoices;
  if (!masteryChoice) {
    issue("weaponMasteryChoices", "unsupported_class", "Weapon Mastery choices are unavailable for this D&D SRD class template");
  } else if (rawMasteries === undefined && masteryChoice.count > 0) {
    issue("weaponMasteryChoices", "required", `Choose exactly ${masteryChoice.count} ${masteryChoice.className} Weapon Mastery weapons`);
  } else if (rawMasteries !== undefined) {
    const normalized = dnd5eSrdNormalizeStringList(rawMasteries);
    if (!normalized) issue("weaponMasteryChoices", "invalid_type", "Weapon Mastery choices must be a list of weapon identifiers");
    else {
      selectedMasteryIds = normalized;
      if (masteryChoice.count === 0 && normalized.length > 0) issue("weaponMasteryChoices", "not_available", `${masteryChoice.className} has no level-one Weapon Mastery choices`);
      else if (normalized.length !== masteryChoice.count) issue("weaponMasteryChoices", "invalid_count", `Choose exactly ${masteryChoice.count} ${masteryChoice.className} Weapon Mastery weapons`);
      if (new Set(normalized).size !== normalized.length) issue("weaponMasteryChoices", "duplicate_weapon", "Weapon Mastery choices cannot repeat a weapon kind");
      if (normalized.some((id) => !masteryChoice.weaponIds.includes(id))) issue("weaponMasteryChoices", "outside_proficiency", `Choose weapons eligible for ${masteryChoice.className} Weapon Mastery`);
    }
  }

  if (invalid || !classEquipment || !backgroundEquipment || !classPackage || !backgroundPackage || !masteryChoice) return undefined;

  const grants = (
    kind: "class" | "background",
    sourceId: string,
    pkg: Dnd5eSrdStartingEquipmentPackage,
    selectedChoices: Record<string, string>,
    linkedClassTools: string[],
    linkedBackgroundTools: string[]
  ): CharacterTemplateItem[] => {
    const provenance: Record<string, unknown> = { source: DND_5E_SRD_VERSION, kind, sourceId, packageId: pkg.id };
    const items = pkg.grants.map((grant) => ({
      entryId: grant.entryId,
      ...(grant.quantity === undefined ? {} : { quantity: grant.quantity }),
      data: { ...(grant.data ? cloneJsonRecord(grant.data) : {}), startingEquipment: provenance }
    }));
    for (const choice of pkg.choices) {
      const selected = choice.matchSelection === "class-tool-proficiency"
        ? linkedClassTools[0]
        : choice.matchSelection === "background-tool-proficiency"
          ? linkedBackgroundTools[0]
          : selectedChoices[choice.id];
      if (selected) items.push({ entryId: selected, data: { startingEquipment: { ...provenance, choiceId: choice.id } } });
    }
    return items;
  };
  const classToolProficiencyIds = uniqueStrings([...classEquipment.fixedToolProficiencyIds, ...classToolChoices]);
  const backgroundToolProficiencyIds = background!.id === "soldier" ? backgroundToolChoices : [...background!.toolProficiencies];
  const masteryOptions = new Map(dnd5eSrdWeaponMasteryOptions().map((option) => [option.id, option]));
  const weaponMasteries = selectedMasteryIds.map((weaponId) => {
    const weapon = masteryOptions.get(weaponId)!;
    return {
      weaponId,
      weaponName: weapon.name,
      weaponCategory: weapon.weaponCategory,
      weaponKind: weapon.weaponKind,
      mastery: weapon.mastery,
      className: masteryChoice.className,
      source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION,
      selectedAtLevel: 1 as const,
      swapTiming: "manual-long-rest" as const
    };
  });
  return {
    items: [
      ...grants("class", classEquipment.templateId, classPackage, classEquipmentChoices, classToolChoices, backgroundToolChoices),
      ...grants("background", backgroundEquipment.backgroundId, backgroundPackage, backgroundEquipmentChoices, classToolChoices, backgroundToolChoices)
    ],
    gp: classPackage.gp + backgroundPackage.gp,
    classToolProficiencyIds,
    backgroundToolProficiencyIds,
    weaponMasteries,
    origin: {
      startingEquipment: {
        source: DND_5E_SRD_VERSION,
        class: { templateId: classEquipment.templateId, packageId: classPackage.id, choices: classEquipmentChoices, gp: classPackage.gp },
        background: { backgroundId: backgroundEquipment.backgroundId, packageId: backgroundPackage.id, choices: backgroundEquipmentChoices, gp: backgroundPackage.gp },
        totalGp: classPackage.gp + backgroundPackage.gp
      },
      toolProficiencyChoices: {
        class: [...classToolChoices],
        background: [...backgroundToolChoices]
      },
      weaponMasteryChoices: selectedMasteryIds
    }
  };
}

function dnd5eSrdResolveLevelOneRuleSelections(
  template: CharacterTemplate,
  background: Dnd5eSrdCharacterBackground | undefined,
  species: Dnd5eSrdCharacterSpecies | undefined,
  classSkillProficiencies: string[],
  options: Dnd5eSrdCharacterOriginOptions,
  addIssue: Dnd5eSrdCreationIssueAdder
): Dnd5eSrdLevelOneRuleSelectionBuild | undefined {
  let invalid = false;
  const issue: Dnd5eSrdCreationIssueAdder = (field, code, message) => {
    invalid = true;
    addIssue(field, code, message);
  };
  const spellChoice = dnd5eSrdClassSpellChoices().find((choice) => choice.templateId === template.id);
  if (!spellChoice) {
    issue("classCantripChoices", "unsupported_class", "Spell choices are unavailable for this D&D SRD class template");
    return undefined;
  }

  const normalizeList = (
    field: keyof Dnd5eSrdCharacterOriginOptions,
    raw: unknown,
    count: number,
    allowedIds: string[],
    label: string,
    required = count > 0
  ): string[] => {
    if (raw === undefined) {
      if (required) issue(field, "required", `Choose exactly ${count} ${label}`);
      return [];
    }
    const normalized = dnd5eSrdNormalizeStringList(raw);
    if (!normalized) {
      issue(field, "invalid_type", `${label} must be a list of spell or proficiency identifiers`);
      return [];
    }
    if (normalized.length !== count) issue(field, "invalid_count", `Choose exactly ${count} ${label}`);
    if (new Set(normalized).size !== normalized.length) issue(field, "duplicate_choice", `${label} cannot repeat a choice`);
    const allowed = new Set(allowedIds);
    if (normalized.some((id) => !allowed.has(id))) issue(field, "outside_list", `Choose ${label} from the published SRD options`);
    return normalized;
  };

  const normalizeSingle = (
    field: keyof Dnd5eSrdCharacterOriginOptions,
    raw: unknown,
    allowedIds: string[],
    label: string,
    required: boolean
  ): string | undefined => {
    if (raw === undefined) {
      if (required) issue(field, "required", `Choose ${label}`);
      return undefined;
    }
    if (typeof raw !== "string" || !raw.trim()) {
      issue(field, "invalid_type", `${label} must be a supported identifier`);
      return undefined;
    }
    const normalized = normalizeDnd5eSrdOriginId(raw);
    if (!allowedIds.includes(normalized)) issue(field, "invalid_choice", `Choose ${label} from the published SRD options`);
    return normalized;
  };

  const fightingStyle = normalizeSingle("fightingStyle", options.fightingStyle, DND_5E_SRD_FIGHTING_STYLES.map((choice) => choice.id), "a Fighter Fighting Style", template.id === "fighter");
  const divineOrder = normalizeSingle("divineOrder", options.divineOrder, DND_5E_SRD_DIVINE_ORDERS.map((choice) => choice.id), "a Cleric Divine Order", template.id === "cleric");
  const primalOrder = normalizeSingle("primalOrder", options.primalOrder, DND_5E_SRD_PRIMAL_ORDERS.map((choice) => choice.id), "a Druid Primal Order", template.id === "druid");
  const eldritchInvocation = normalizeSingle("eldritchInvocation", options.eldritchInvocation, DND_5E_SRD_LEVEL_ONE_ELDRITCH_INVOCATIONS.map((choice) => choice.id), "a level-one Eldritch Invocation", template.id === "warlock");
  if (template.id !== "fighter" && options.fightingStyle !== undefined) issue("fightingStyle", "not_available", "Fighting Style is only a level-one choice for Fighters");
  if (template.id !== "cleric" && options.divineOrder !== undefined) issue("divineOrder", "not_available", "Divine Order is only available to Clerics");
  if (template.id !== "druid" && options.primalOrder !== undefined) issue("primalOrder", "not_available", "Primal Order is only available to Druids");
  if (template.id !== "warlock" && options.eldritchInvocation !== undefined) issue("eldritchInvocation", "not_available", "Eldritch Invocations are only available to Warlocks");

  const expectedCantripCount = spellChoice.cantripCount
    + (template.id === "cleric" && divineOrder === "thaumaturge" ? 1 : 0)
    + (template.id === "druid" && primalOrder === "magician" ? 1 : 0);
  const classCantrips = normalizeList("classCantripChoices", options.classCantripChoices, expectedCantripCount, spellChoice.cantripIds, `${spellChoice.className} cantrips`, expectedCantripCount > 0);
  const classPrepared = normalizeList("classPreparedSpellChoices", options.classPreparedSpellChoices, spellChoice.preparedSpellCount, spellChoice.levelOneSpellIds, `${spellChoice.className} level 1 prepared spells`, spellChoice.preparedSpellCount > 0);
  const wizardSpellbook = normalizeList("wizardSpellbookChoices", options.wizardSpellbookChoices, spellChoice.spellbookSpellCount, spellChoice.levelOneSpellIds, "Wizard spellbook level 1 spells", spellChoice.spellbookSpellCount > 0);
  if (expectedCantripCount === 0 && classCantrips.length > 0) issue("classCantripChoices", "not_available", `${spellChoice.className} has no level-one class cantrip choices`);
  if (spellChoice.preparedSpellCount === 0 && classPrepared.length > 0) issue("classPreparedSpellChoices", "not_available", `${spellChoice.className} has no level-one class spell choices`);
  if (template.id !== "wizard" && wizardSpellbook.length > 0) issue("wizardSpellbookChoices", "not_available", "A level-one spellbook selection is only available to Wizards");
  if (template.id === "wizard" && classPrepared.some((id) => !wizardSpellbook.includes(id))) issue("classPreparedSpellChoices", "outside_spellbook", "Wizard prepared spells must be selected from the six spells in the Wizard's spellbook");
  if (classPrepared.some((id) => spellChoice.alwaysPreparedSpellIds.includes(id))) issue("classPreparedSpellChoices", "duplicate_always_prepared", "Always-prepared class spells do not count toward the normal prepared-spell choices");

  const backgroundFeat = background?.feat;
  const humanOriginFeat = species?.id === "human" ? stringValue(options.originFeat) : undefined;
  const originFeatOption = DND_5E_SRD_ORIGIN_FEAT_OPTIONS.find((feat) => feat.id === humanOriginFeat);
  const magicInitiateClassForFeat = (feat: string | undefined): "cleric" | "druid" | "wizard" | undefined =>
    DND_5E_SRD_ORIGIN_FEAT_OPTIONS.find((option) => option.id === feat)?.magicInitiateClass;
  const backgroundMagicInitiateClass = magicInitiateClassForFeat(backgroundFeat);
  const originMagicInitiateClass = originFeatOption?.magicInitiateClass;
  const spellOptions = dnd5eSrdSpellChoiceOptions();
  const magicInitiateAbilities = ["intelligence", "wisdom", "charisma"];

  interface MagicInitiateSelection {
    feat: string;
    spellClass: "cleric" | "druid" | "wizard";
    cantrips: string[];
    spell: string;
    ability: string;
    resourceId: string;
    sourceKind: "background" | "human-origin-feat";
  }
  const resolveMagicInitiate = (
    spellClass: "cleric" | "druid" | "wizard" | undefined,
    feat: string | undefined,
    cantripField: "backgroundMagicInitiateCantrips" | "originFeatMagicInitiateCantrips",
    spellField: "backgroundMagicInitiateSpell" | "originFeatMagicInitiateSpell",
    abilityField: "backgroundMagicInitiateAbility" | "originFeatMagicInitiateAbility",
    resourceId: string,
    sourceKind: "background" | "human-origin-feat"
  ): MagicInitiateSelection | undefined => {
    const hasAny = options[cantripField] !== undefined || options[spellField] !== undefined || options[abilityField] !== undefined;
    if (!spellClass) {
      if (hasAny) issue(cantripField, "not_available", `${sourceKind === "background" ? "The selected background" : "The Human origin feat"} does not grant Magic Initiate choices`);
      return undefined;
    }
    const cantripIds = spellOptions.filter((spell) => spell.level === 0 && spell.classes.includes(spellClass)).map((spell) => spell.id);
    const spellIds = spellOptions.filter((spell) => spell.level === 1 && spell.classes.includes(spellClass)).map((spell) => spell.id);
    const cantrips = normalizeList(cantripField, options[cantripField], 2, cantripIds, `${feat} cantrips`, true);
    const spell = normalizeSingle(spellField, options[spellField], spellIds, `a ${feat} level 1 spell`, true);
    const ability = normalizeSingle(abilityField, options[abilityField], magicInitiateAbilities, `an Intelligence, Wisdom, or Charisma ability for ${feat}`, true);
    if (!spell || !ability || !feat) return undefined;
    return { feat, spellClass, cantrips, spell, ability, resourceId, sourceKind };
  };
  const backgroundMagicInitiate = resolveMagicInitiate(backgroundMagicInitiateClass, backgroundFeat, "backgroundMagicInitiateCantrips", "backgroundMagicInitiateSpell", "backgroundMagicInitiateAbility", "backgroundMagicInitiate", "background");
  const originMagicInitiate = resolveMagicInitiate(originMagicInitiateClass, humanOriginFeat, "originFeatMagicInitiateCantrips", "originFeatMagicInitiateSpell", "originFeatMagicInitiateAbility", "humanMagicInitiate", "human-origin-feat");

  const classEquipment = DND_5E_SRD_CLASS_STARTING_EQUIPMENT.find((entry) => entry.templateId === template.id);
  const backgroundEquipment = background ? DND_5E_SRD_BACKGROUND_STARTING_EQUIPMENT.find((entry) => entry.backgroundId === background.id) : undefined;
  const selectedClassTools = dnd5eSrdNormalizeStringList(options.classToolProficiencyChoices) ?? [];
  const selectedBackgroundTools = stringValue(options.backgroundToolProficiencyChoice) ? [normalizeDnd5eSrdOriginId(options.backgroundToolProficiencyChoice!)] : [];
  const knownSkills = uniqueStrings([
    ...(background?.skillProficiencies ?? []),
    ...classSkillProficiencies,
    ...(species?.id === "human" && stringValue(options.skillProficiency) ? [normalizeDnd5eSrdSkillId(options.skillProficiency!)] : [])
  ]);
  const knownTools = uniqueStrings([
    ...(background?.id === "soldier" ? selectedBackgroundTools : background?.toolProficiencies ?? []),
    ...(classEquipment?.fixedToolProficiencyIds ?? []),
    ...selectedClassTools,
    ...(backgroundEquipment?.toolProficiencyChoice.count && background?.id !== "soldier" ? selectedBackgroundTools : [])
  ]);
  const skilledActive = species?.id === "human" && humanOriginFeat === "Skilled";
  const skilledAllowed: Dnd5eSrdSkilledProficiencyOption[] = [
    ...dnd5eSrdSkills().map((skill) => ({ id: skill.id, label: skill.label, category: "skill" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION })),
    ...dnd5eSrdTools().map((tool) => ({ id: tool.id, label: tool.label, category: "tool" as const, source: DND_5E_SRD_VERSION as typeof DND_5E_SRD_VERSION }))
  ];
  const skilled = normalizeList("skilledProficiencyChoices", options.skilledProficiencyChoices, skilledActive ? 3 : 0, skilledAllowed.map((option) => option.id), "Skilled skill or tool proficiencies", skilledActive);
  if (!skilledActive && skilled.length > 0) issue("skilledProficiencyChoices", "not_available", "Skilled proficiency choices require the Human Versatile Skilled feat");
  for (const id of skilled) {
    const option = skilledAllowed.find((candidate) => candidate.id === id);
    if (option?.category === "skill" && knownSkills.includes(id)) issue("skilledProficiencyChoices", "duplicate_proficiency", `Skilled cannot repeat the existing ${option.label} skill proficiency`);
    if (option?.category === "tool" && knownTools.includes(id)) issue("skilledProficiencyChoices", "duplicate_proficiency", `Skilled cannot repeat the existing ${option.label} tool proficiency`);
  }
  const skilledSkills = skilled.filter((id) => skilledAllowed.find((option) => option.id === id)?.category === "skill");
  const skilledTools = skilled.filter((id) => skilledAllowed.find((option) => option.id === id)?.category === "tool");

  const finalSkillProficiencies = uniqueStrings([...knownSkills, ...skilledSkills]);
  const rogueExpertise = normalizeList("rogueExpertiseChoices", options.rogueExpertiseChoices, template.id === "rogue" ? 2 : 0, finalSkillProficiencies, "Rogue Expertise skills", template.id === "rogue");
  if (template.id !== "rogue" && rogueExpertise.length > 0) issue("rogueExpertiseChoices", "not_available", "Level-one Expertise choices are only available to Rogues");

  const invocation = DND_5E_SRD_LEVEL_ONE_ELDRITCH_INVOCATIONS.find((choice) => choice.id === eldritchInvocation);
  const allCantripIds = spellOptions.filter((spell) => spell.level === 0).map((spell) => spell.id);
  const allRitualIds = spellOptions.filter((spell) => spell.level === 1 && spell.ritual).map((spell) => spell.id);
  const pactTomeActive = invocation?.id === "pact-of-the-tome";
  const pactTomeCantrips = normalizeList("pactTomeCantripChoices", options.pactTomeCantripChoices, pactTomeActive ? 3 : 0, allCantripIds, "Pact of the Tome cantrips", pactTomeActive);
  const pactTomeRituals = normalizeList("pactTomeRitualChoices", options.pactTomeRitualChoices, pactTomeActive ? 2 : 0, allRitualIds, "Pact of the Tome level 1 ritual spells", pactTomeActive);
  if (!pactTomeActive && (pactTomeCantrips.length > 0 || pactTomeRituals.length > 0)) issue("pactTomeCantripChoices", "not_available", "Pact Tome spell choices require the Pact of the Tome invocation");

  const classGrantIds = uniqueStrings([
    ...classCantrips,
    ...(template.id === "wizard" ? wizardSpellbook : classPrepared),
    ...spellChoice.alwaysPreparedSpellIds
  ]);
  const duplicateSources: Array<{ field: keyof Dnd5eSrdCharacterOriginOptions; label: string; ids: string[] }> = [
    { field: "classPreparedSpellChoices", label: "class spell choices", ids: classGrantIds },
    ...(backgroundMagicInitiate ? [{ field: "backgroundMagicInitiateCantrips" as const, label: "background Magic Initiate", ids: [...backgroundMagicInitiate.cantrips, backgroundMagicInitiate.spell] }] : []),
    ...(originMagicInitiate ? [{ field: "originFeatMagicInitiateCantrips" as const, label: "Human Magic Initiate", ids: [...originMagicInitiate.cantrips, originMagicInitiate.spell] }] : []),
    ...(pactTomeActive ? [{ field: "pactTomeCantripChoices" as const, label: "Pact of the Tome", ids: [...pactTomeCantrips, ...pactTomeRituals] }] : [])
  ];
  const seenSpells = new Set<string>();
  for (const source of duplicateSources) {
    if (source.ids.some((id) => seenSpells.has(id))) issue(source.field, "duplicate_spell", `${source.label} cannot duplicate a spell granted by another level-one choice`);
    source.ids.forEach((id) => seenSpells.add(id));
  }

  if (invalid) return undefined;

  const spellItem = (entryId: string, data: Record<string, unknown>): CharacterTemplateItem => ({
    entryId,
    data: { compendiumId: entryId, ...data, source: DND_5E_SRD_VERSION }
  });
  const classSpellData = (kind: "cantrip" | "prepared" | "spellbook" | "always-prepared"): Record<string, unknown> => {
    const profile = dnd5eSrdSpellcastingClassProfile(spellChoice.className, 1);
    const acquisitionMode = kind === "spellbook" ? "spellbook" : spellChoice.changeTiming === "long-rest" ? "prepared-long-rest" : "prepared-class-level";
    return {
      classSpell: true,
      spellcastingClass: spellChoice.className,
      preparedForClass: spellChoice.className,
      spellcastingAbility: spellChoice.spellcastingAbility,
      acquisitionMode,
      prepared: kind !== "spellbook",
      ...(kind === "cantrip" ? { cantrip: true, known: true, alwaysPrepared: true, preparationMode: "known" } : {}),
      ...(kind === "prepared" ? { preparationMode: "prepared" } : {}),
      ...(kind === "spellbook" ? { inSpellbook: true, preparationMode: "spellbook" } : {}),
      ...(kind === "always-prepared" ? { alwaysPrepared: true, preparationMode: "always-prepared" } : {}),
      spellSources: [{ kind: "class", className: spellChoice.className, selection: kind, selectedAtLevel: 1, spellcastingAbility: spellChoice.spellcastingAbility, acquisitionMode: profile?.acquisitionMode ?? acquisitionMode }]
    };
  };
  const items: CharacterTemplateItem[] = [];
  for (const id of classCantrips) items.push(spellItem(id, classSpellData("cantrip")));
  if (template.id === "wizard") {
    for (const id of wizardSpellbook) items.push(spellItem(id, { ...classSpellData("spellbook"), inSpellbook: true, prepared: classPrepared.includes(id) }));
  } else {
    for (const id of classPrepared) items.push(spellItem(id, classSpellData("prepared")));
  }
  for (const id of spellChoice.alwaysPreparedSpellIds) {
    items.push(spellItem(id, {
      ...classSpellData("always-prepared"),
      ...(id === "hunters-mark" ? { freeCastResource: "favoredEnemy", freeCastResourceLabel: "Favored Enemy" } : {})
    }));
  }
  const resources: Dnd5eSrdLevelOneRuleSelectionBuild["resources"] = {};
  const magicInitiateItems = (selection: MagicInitiateSelection): CharacterTemplateItem[] => {
    resources[selection.resourceId] = { current: 1, max: 1, recovery: "long" };
    const base = {
      originFeatSpell: true,
      originFeat: selection.feat,
      originFeatSource: selection.sourceKind,
      spellcastingAbility: selection.ability,
      prepared: true,
      alwaysPrepared: true,
      spellSources: [{ kind: "origin-feat", feat: selection.feat, sourceKind: selection.sourceKind, selectedAtLevel: 1 }]
    };
    return [
      ...selection.cantrips.map((id) => spellItem(id, { ...base, cantrip: true, known: true, preparationMode: "known" })),
      spellItem(selection.spell, { ...base, preparationMode: "always-prepared", freeCastResource: selection.resourceId, freeCastResourceLabel: selection.feat })
    ];
  };
  if (backgroundMagicInitiate) items.push(...magicInitiateItems(backgroundMagicInitiate));
  if (originMagicInitiate) items.push(...magicInitiateItems(originMagicInitiate));
  if (invocation?.grantedSpellId) items.push(spellItem(invocation.grantedSpellId, {
    invocationSpell: true,
    eldritchInvocation: invocation.id,
    spellcastingAbility: "charisma",
    prepared: true,
    alwaysPrepared: true,
    known: true,
    atWill: true,
    noSpellSlotRequired: true,
    spellSources: [{ kind: "eldritch-invocation", invocationId: invocation.id, selectedAtLevel: 1 }]
  }));
  if (pactTomeActive) {
    const tomeData = {
      pactTomeSpell: true,
      eldritchInvocation: "pact-of-the-tome",
      spellcastingAbility: "charisma",
      prepared: true,
      alwaysPrepared: true,
      preparationMode: "pact-tome",
      inPactTome: true,
      countsAsClass: "warlock",
      spellSources: [{ kind: "eldritch-invocation", invocationId: "pact-of-the-tome", selectedAtLevel: 1 }]
    };
    for (const id of [...pactTomeCantrips, ...pactTomeRituals]) items.push(spellItem(id, tomeData));
  }

  const fightingStyleOption = DND_5E_SRD_FIGHTING_STYLES.find((choice) => choice.id === fightingStyle);
  const divineOrderOption = DND_5E_SRD_DIVINE_ORDERS.find((choice) => choice.id === divineOrder);
  const primalOrderOption = DND_5E_SRD_PRIMAL_ORDERS.find((choice) => choice.id === primalOrder);
  const levelOneChoices: Record<string, unknown> = {
    source: DND_5E_SRD_VERSION,
    ...(fightingStyleOption ? { fightingStyle: { ...fightingStyleOption, selectedAtLevel: 1 } } : {}),
    ...(divineOrderOption ? { divineOrder: { ...divineOrderOption, selectedAtLevel: 1 } } : {}),
    ...(primalOrderOption ? { primalOrder: { ...primalOrderOption, selectedAtLevel: 1 } } : {}),
    ...(rogueExpertise.length ? { rogueExpertise: [...rogueExpertise] } : {}),
    ...(invocation ? { eldritchInvocation: { ...invocation, selectedAtLevel: 1, ...(pactTomeActive ? { cantrips: [...pactTomeCantrips], rituals: [...pactTomeRituals] } : {}) } } : {}),
    ...(skilled.length ? { skilledProficiencies: [...skilled] } : {})
  };
  const armorTraining = divineOrder === "protector" ? ["heavy"] : primalOrder === "warden" ? ["medium"] : [];
  const weaponProficiencies = divineOrder === "protector" || primalOrder === "warden" ? ["martial"] : [];
  const orderSkillCheckBonus = divineOrder === "thaumaturge"
    ? { abilityModifier: "wisdom", minimumBonus: 1, checks: ["intelligence-arcana", "intelligence-religion"], automation: "manual" }
    : primalOrder === "magician"
      ? { abilityModifier: "wisdom", minimumBonus: 1, checks: ["intelligence-arcana", "intelligence-nature"], automation: "manual" }
      : undefined;
  return {
    items,
    resources,
    skillProficiencyIds: skilledSkills,
    toolProficiencyIds: skilledTools,
    features: [fightingStyleOption?.name, divineOrderOption?.name, primalOrderOption?.name, invocation?.name].filter((value): value is string => Boolean(value)),
    data: {
      levelOneChoices,
      spellcasting: {
        source: DND_5E_SRD_VERSION,
        className: spellChoice.className,
        ability: spellChoice.spellcastingAbility,
        cantrips: [...classCantrips],
        preparedSpells: [...classPrepared],
        preparedSpellCapacity: spellChoice.preparedSpellCount,
        preparedSpellCapacityLevel: 1,
        ...(template.id === "wizard" ? { spellbookSpells: [...wizardSpellbook] } : {}),
        alwaysPreparedSpells: [...spellChoice.alwaysPreparedSpellIds],
        slotPool: spellChoice.slotPool,
        changeTiming: spellChoice.changeTiming
      },
      spellSlots: spellChoice.slotPool === "none" ? {} : { level1: { current: spellChoice.slotCount, max: spellChoice.slotCount, recovery: spellChoice.slotRecovery } },
      ...(rogueExpertise.length ? { skillExpertise: [...rogueExpertise] } : {}),
      ...(invocation ? { eldritchInvocations: [{ id: invocation.id, name: invocation.name, selectedAtLevel: 1, source: DND_5E_SRD_VERSION }] } : {}),
      ...(armorTraining.length ? { armorTraining } : {}),
      ...(weaponProficiencies.length ? { weaponProficiencies } : {}),
      ...(orderSkillCheckBonus ? { orderSkillCheckBonus } : {})
    },
    origin: {
      levelOneChoices,
      ...(backgroundMagicInitiate ? { backgroundMagicInitiate: { feat: backgroundMagicInitiate.feat, cantrips: [...backgroundMagicInitiate.cantrips], spell: backgroundMagicInitiate.spell, ability: backgroundMagicInitiate.ability, freeCastResource: backgroundMagicInitiate.resourceId } } : {}),
      ...(originMagicInitiate ? { humanMagicInitiate: { feat: originMagicInitiate.feat, cantrips: [...originMagicInitiate.cantrips], spell: originMagicInitiate.spell, ability: originMagicInitiate.ability, freeCastResource: originMagicInitiate.resourceId } } : {})
    }
  };
}

function dnd5eSrdMergeLevelOneSpellGrants(items: CharacterTemplateItem[]): CharacterTemplateItem[] {
  const merged: CharacterTemplateItem[] = [];
  const spellIndexByEntryId = new Map<string, number>();
  for (const item of items) {
    const isSpell = dnd5eSrdCompendiumEntry(item.entryId)?.type === "spell";
    const existingIndex = isSpell ? spellIndexByEntryId.get(item.entryId) : undefined;
    if (existingIndex === undefined) {
      const clone = { ...item, ...(item.data ? { data: cloneJsonRecord(item.data) } : {}) };
      merged.push(clone);
      if (isSpell) spellIndexByEntryId.set(item.entryId, merged.length - 1);
      continue;
    }
    const existing = merged[existingIndex]!;
    const existingData = cloneJsonRecord(existing.data ?? {});
    const nextData = cloneJsonRecord(item.data ?? {});
    const spellSources = [...(Array.isArray(existingData.spellSources) ? existingData.spellSources : []), ...(Array.isArray(nextData.spellSources) ? nextData.spellSources : [])];
    const abilities = uniqueStrings([
      ...normalizeStringArray(existingData.spellcastingAbilities),
      ...normalizeStringArray(nextData.spellcastingAbilities),
      ...(stringValue(existingData.spellcastingAbility) ? [stringValue(existingData.spellcastingAbility)!] : []),
      ...(stringValue(nextData.spellcastingAbility) ? [stringValue(nextData.spellcastingAbility)!] : [])
    ]);
    const freeCastResources = uniqueStrings([
      ...normalizeStringArray(existingData.freeCastResources),
      ...normalizeStringArray(nextData.freeCastResources),
      ...(stringValue(existingData.freeCastResource) ? [stringValue(existingData.freeCastResource)!] : []),
      ...(stringValue(nextData.freeCastResource) ? [stringValue(nextData.freeCastResource)!] : []),
      ...(stringValue(existingData.speciesSpellResource) ? [stringValue(existingData.speciesSpellResource)!] : []),
      ...(stringValue(nextData.speciesSpellResource) ? [stringValue(nextData.speciesSpellResource)!] : [])
    ]);
    const data = { ...nextData, ...existingData };
    for (const flag of ["prepared", "alwaysPrepared", "known", "inSpellbook", "classSpell", "originFeatSpell", "speciesSpell", "pactTomeSpell", "invocationSpell"] as const) {
      if (booleanValue(existingData[flag]) || booleanValue(nextData[flag])) data[flag] = true;
    }
    if (spellSources.length > 0) data.spellSources = spellSources.filter((source, index) => spellSources.findIndex((candidate) => JSON.stringify(candidate) === JSON.stringify(source)) === index);
    if (abilities.length > 0) data.spellcastingAbilities = abilities;
    if (freeCastResources.length > 0) {
      data.freeCastResources = freeCastResources;
      data.freeCastResource = stringValue(existingData.freeCastResource) ?? stringValue(nextData.freeCastResource) ?? freeCastResources[0];
    }
    existing.data = data;
  }
  return merged;
}

function dnd5eSrdAssertLanguageSelections(
  template: CharacterTemplate,
  originValue: unknown,
  classValue: unknown
): Dnd5eSrdLanguageSelectionBuild {
  if (!Array.isArray(originValue) || originValue.some((language) => typeof language !== "string" || !language.trim())) {
    throw new Error(`D&D SRD origin languages must be a list of ${DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE.count} languages`);
  }
  const originLanguageChoices = originValue.map((language) => normalizeDnd5eSrdOriginId(language));
  if (originLanguageChoices.length !== DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE.count) {
    throw new Error(`D&D SRD origins require exactly ${DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE.count} language choices`);
  }
  if (new Set(originLanguageChoices).size !== originLanguageChoices.length) {
    throw new Error("D&D SRD origin language choices cannot repeat a language");
  }
  const standardChoices = new Set(DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE.languageIds);
  if (originLanguageChoices.some((language) => !standardChoices.has(language))) {
    throw new Error("D&D SRD origin languages must come from the selectable Standard Languages list");
  }

  const classChoice = dnd5eSrdClassLanguageChoiceForTemplate(template.id);
  if (!classChoice) throw new Error("D&D SRD class language choices are unavailable for this class template");
  if (classValue === undefined && classChoice.count > 0) {
    throw new Error(`D&D SRD ${classChoice.className} requires exactly ${classChoice.count} class language choice`);
  }
  if (classValue !== undefined && (!Array.isArray(classValue) || classValue.some((language) => typeof language !== "string" || !language.trim()))) {
    throw new Error("D&D SRD class language choices must be a list of language identifiers");
  }
  const classLanguageChoices = Array.isArray(classValue)
    ? classValue.map((language) => normalizeDnd5eSrdOriginId(language as string))
    : [];
  if (classChoice.count === 0 && classLanguageChoices.length > 0) {
    throw new Error(`D&D SRD ${classChoice.className} has no selectable level-one class language`);
  }
  if (classLanguageChoices.length !== classChoice.count) {
    throw new Error(`D&D SRD ${classChoice.className} requires exactly ${classChoice.count} class language ${classChoice.count === 1 ? "choice" : "choices"}`);
  }
  if (new Set(classLanguageChoices).size !== classLanguageChoices.length) {
    throw new Error("D&D SRD class language choices cannot repeat a language");
  }
  const allowedClassLanguages = new Set(classChoice.languageIds);
  if (classLanguageChoices.some((language) => !allowedClassLanguages.has(language))) {
    throw new Error(`D&D SRD ${classChoice.className} language choices must come from its allowed language tables`);
  }
  const alreadyKnown = new Set(["common", ...originLanguageChoices, ...classChoice.fixedLanguageIds]);
  if (classLanguageChoices.some((language) => alreadyKnown.has(language))) {
    throw new Error(`D&D SRD ${classChoice.className} class language choices cannot repeat a language the character already knows`);
  }
  return {
    originLanguageChoices,
    classLanguageChoices,
    classFeatureLanguages: [...classChoice.fixedLanguageIds, ...classLanguageChoices]
  };
}

/**
 * Validates the complete, guided level-one path exposed by the bundled SRD
 * creator. Template-only creation remains available for integrations that
 * intentionally rely on the template defaults.
 */
export function dnd5eSrdValidateLevelOneCharacterCreation(
  template: CharacterTemplate,
  options: Dnd5eSrdCharacterOriginOptions
): Dnd5eSrdLevelOneCreationValidation {
  const issues: Dnd5eSrdLevelOneCreationIssue[] = [];
  const addIssue = (field: Dnd5eSrdLevelOneCreationIssue["field"], code: string, message: string): void => {
    if (!issues.some((issue) => issue.field === field && issue.code === code)) issues.push({ field, code, message });
  };

  if (template.systemId !== DND_5E_SRD_SYSTEM_ID || template.actorType !== "character" || numericValue(template.data.level, 0) !== 1) {
    addIssue("templateId", "unsupported_template", "Choose a supported level-one D&D SRD class template");
  }

  if (options.abilityScoreMethod !== undefined && options.abilityScoreMethod !== "standard-array") {
    addIssue("abilityScoreMethod", "unsupported", "Only the standard-array ability-score method is supported.");
  }
  if (options.abilityScoreMethod === "standard-array" && options.standardArrayAssignment === undefined) {
    addIssue("standardArrayAssignment", "required", "Assign every standard-array score to one ability.");
  }
  if (options.standardArrayAssignment !== undefined) {
    for (const issue of dnd5eSrdValidateStandardArrayAssignment(options.standardArrayAssignment).issues) {
      addIssue(issue.ability ? `standardArrayAssignment.${issue.ability}` : "standardArrayAssignment", issue.code, issue.message);
    }
  }

  const backgroundId = stringValue(options.backgroundId);
  const background = backgroundId ? dnd5eSrdBackgroundById(backgroundId) : undefined;
  if (!backgroundId) addIssue("backgroundId", "required", "Choose a background");
  else if (!background) addIssue("backgroundId", "unknown", "Choose a background from the supported D&D SRD list");

  const classSkillChoice = dnd5eSrdClassSkillChoiceForTemplate(template.id);
  const rawClassSkills: unknown = options.classSkillProficiencies;
  let classSkillProficiencies: string[] = [];
  if (!classSkillChoice) {
    addIssue("classSkillProficiencies", "unsupported_class", "Class skill choices are unavailable for this D&D SRD class template");
  } else if (rawClassSkills === undefined) {
    addIssue("classSkillProficiencies", "required", `Choose ${classSkillChoice.count} ${classSkillChoice.className} class skills`);
  } else if (!Array.isArray(rawClassSkills)) {
    addIssue("classSkillProficiencies", "invalid_type", "Class skill proficiencies must be a list of skill identifiers");
  } else {
    const malformed = rawClassSkills.some((skill) => typeof skill !== "string" || !skill.trim());
    if (malformed) addIssue("classSkillProficiencies", "invalid_choice", "Class skill proficiencies must be non-empty skill identifiers");
    classSkillProficiencies = rawClassSkills
      .filter((skill): skill is string => typeof skill === "string" && Boolean(skill.trim()))
      .map(normalizeDnd5eSrdSkillId);
    if (classSkillProficiencies.length !== classSkillChoice.count) {
      addIssue("classSkillProficiencies", "invalid_count", `Choose exactly ${classSkillChoice.count} ${classSkillChoice.className} class skills`);
    }
    if (new Set(classSkillProficiencies).size !== classSkillProficiencies.length) {
      addIssue("classSkillProficiencies", "duplicate_skill", "Class skill proficiencies cannot repeat a skill");
    }
    const allowed = new Set(classSkillChoice.skillIds);
    if (classSkillProficiencies.some((skill) => !allowed.has(skill))) {
      addIssue("classSkillProficiencies", "outside_class_list", `Choose class skills from the ${classSkillChoice.className} skill list`);
    }
    if (background && classSkillProficiencies.some((skill) => background.skillProficiencies.includes(skill))) {
      addIssue("classSkillProficiencies", "duplicate_background_skill", `Choose ${classSkillChoice.className} class skills not already granted by ${background.name}`);
    }
  }

  const rawOriginLanguages: unknown = options.originLanguageChoices;
  let originLanguageChoices: string[] = [];
  if (rawOriginLanguages === undefined) {
    addIssue("originLanguageChoices", "required", `Choose ${DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE.count} origin languages`);
  } else if (!Array.isArray(rawOriginLanguages)) {
    addIssue("originLanguageChoices", "invalid_type", "Origin language choices must be a list of language identifiers");
  } else {
    const malformed = rawOriginLanguages.some((language) => typeof language !== "string" || !language.trim());
    if (malformed) addIssue("originLanguageChoices", "invalid_choice", "Origin language choices must be non-empty language identifiers");
    originLanguageChoices = rawOriginLanguages
      .filter((language): language is string => typeof language === "string" && Boolean(language.trim()))
      .map(normalizeDnd5eSrdOriginId);
    if (originLanguageChoices.length !== DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE.count) {
      addIssue("originLanguageChoices", "invalid_count", `Choose exactly ${DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE.count} origin languages`);
    }
    if (new Set(originLanguageChoices).size !== originLanguageChoices.length) {
      addIssue("originLanguageChoices", "duplicate_language", "Origin language choices cannot repeat a language");
    }
    const allowed = new Set(DND_5E_SRD_ORIGIN_LANGUAGE_CHOICE.languageIds);
    if (originLanguageChoices.some((language) => !allowed.has(language))) {
      addIssue("originLanguageChoices", "outside_standard_list", "Choose origin languages from the selectable Standard Languages list");
    }
  }

  const classLanguageChoice = dnd5eSrdClassLanguageChoiceForTemplate(template.id);
  const rawClassLanguages: unknown = options.classLanguageChoices;
  let classLanguageChoices: string[] = [];
  if (!classLanguageChoice) {
    addIssue("classLanguageChoices", "unsupported_class", "Class language choices are unavailable for this D&D SRD class template");
  } else if (rawClassLanguages === undefined) {
    if (classLanguageChoice.count > 0) {
      addIssue("classLanguageChoices", "required", `Choose ${classLanguageChoice.count} ${classLanguageChoice.className} class language`);
    }
  } else if (!Array.isArray(rawClassLanguages)) {
    addIssue("classLanguageChoices", "invalid_type", "Class language choices must be a list of language identifiers");
  } else {
    const malformed = rawClassLanguages.some((language) => typeof language !== "string" || !language.trim());
    if (malformed) addIssue("classLanguageChoices", "invalid_choice", "Class language choices must be non-empty language identifiers");
    classLanguageChoices = rawClassLanguages
      .filter((language): language is string => typeof language === "string" && Boolean(language.trim()))
      .map(normalizeDnd5eSrdOriginId);
    if (classLanguageChoice.count === 0 && classLanguageChoices.length > 0) {
      addIssue("classLanguageChoices", "not_available", `${classLanguageChoice.className} has no selectable level-one class language`);
    } else if (classLanguageChoices.length !== classLanguageChoice.count) {
      addIssue("classLanguageChoices", "invalid_count", `Choose exactly ${classLanguageChoice.count} ${classLanguageChoice.className} class language ${classLanguageChoice.count === 1 ? "choice" : "choices"}`);
    }
    if (new Set(classLanguageChoices).size !== classLanguageChoices.length) {
      addIssue("classLanguageChoices", "duplicate_language", "Class language choices cannot repeat a language");
    }
    const allowed = new Set(classLanguageChoice.languageIds);
    if (classLanguageChoice.count > 0 && classLanguageChoices.some((language) => !allowed.has(language))) {
      addIssue("classLanguageChoices", "outside_class_list", `Choose ${classLanguageChoice.className} class languages from its allowed language tables`);
    }
    const alreadyKnown = new Set(["common", ...originLanguageChoices, ...classLanguageChoice.fixedLanguageIds]);
    if (classLanguageChoices.some((language) => alreadyKnown.has(language))) {
      addIssue("classLanguageChoices", "duplicate_known_language", "Choose a class language the character does not already know");
    }
  }

  const speciesId = stringValue(options.speciesId);
  const species = speciesId ? dnd5eSrdSpeciesById(speciesId) : undefined;
  if (!speciesId) addIssue("speciesId", "required", "Choose a species");
  else if (!species) addIssue("speciesId", "unknown", "Choose a species from the supported D&D SRD list");

  const rawDraconicAncestry: unknown = options.draconicAncestry;
  if (species?.id === "dragonborn") {
    if (rawDraconicAncestry === undefined) addIssue("draconicAncestry", "required", "Choose a Dragonborn Draconic Ancestry");
    else if (typeof rawDraconicAncestry !== "string" || !rawDraconicAncestry.trim()) addIssue("draconicAncestry", "invalid_type", "Draconic Ancestry must be a supported dragon identifier");
    else if (!dnd5eSrdDraconicAncestorById(rawDraconicAncestry)) addIssue("draconicAncestry", "invalid_choice", "Choose a Draconic Ancestry from the supported SRD list");
  } else if (rawDraconicAncestry !== undefined) {
    addIssue("draconicAncestry", "not_available", "Draconic Ancestry is only available to Dragonborn characters");
  }

  const rawGiantAncestry: unknown = options.giantAncestry;
  if (species?.id === "goliath") {
    if (rawGiantAncestry === undefined) addIssue("giantAncestry", "required", "Choose a Goliath Giant Ancestry benefit");
    else if (typeof rawGiantAncestry !== "string" || !rawGiantAncestry.trim()) addIssue("giantAncestry", "invalid_type", "Giant Ancestry must be a supported giant identifier");
    else if (!dnd5eSrdGiantAncestryById(rawGiantAncestry)) addIssue("giantAncestry", "invalid_choice", "Choose a Giant Ancestry benefit from the supported SRD list");
  } else if (rawGiantAncestry !== undefined) {
    addIssue("giantAncestry", "not_available", "Giant Ancestry is only available to Goliath characters");
  }

  if (!options.abilityScoreIncreases || typeof options.abilityScoreIncreases !== "object" || Array.isArray(options.abilityScoreIncreases)) {
    addIssue("abilityScoreIncreases", "required", "Choose either a +2/+1 or +1/+1/+1 background ability spread");
  } else if (background) {
    const rawEntries = Object.entries(options.abilityScoreIncreases as Record<string, unknown>);
    const normalizedEntries = rawEntries.map(([ability, value]) => [normalizeDnd5eSrdOriginId(ability), value] as const);
    const normalizedAbilities = normalizedEntries.map(([ability]) => ability);
    const allowedAbilities = new Set(background.abilityScores);
    if (normalizedEntries.some(([ability, value]) => !allowedAbilities.has(ability) || typeof value !== "number" || !Number.isInteger(value) || (value !== 1 && value !== 2))) {
      addIssue(
        "abilityScoreIncreases",
        "invalid_choice",
        `${background.name} ability increases must use ${background.abilityScores.join(", ")} with values of 1 or 2`
      );
    }
    if (new Set(normalizedAbilities).size !== normalizedAbilities.length) {
      addIssue("abilityScoreIncreases", "duplicate_ability", "Ability score increases cannot repeat an ability");
    }
    const values = normalizedEntries.map(([, value]) => value).filter((value): value is number => typeof value === "number").sort((a, b) => b - a);
    const validTwoOne = values.length === 2 && values[0] === 2 && values[1] === 1;
    const validThreeOnes = values.length === 3 && values.every((value) => value === 1);
    if (!validTwoOne && !validThreeOnes) {
      addIssue("abilityScoreIncreases", "invalid_spread", "Ability score increases must be exactly +2/+1 or +1/+1/+1");
    }
  }

  const skillProficiency = stringValue(options.skillProficiency);
  const originFeat = stringValue(options.originFeat);
  if (species?.id === "human") {
    if (!skillProficiency) addIssue("skillProficiency", "required", "Choose the Human Skillful proficiency");
    else {
      const skillId = normalizeDnd5eSrdSkillId(skillProficiency);
      const skill = dnd5eSrdSkills().find((candidate) => candidate.id === skillId);
      if (!skill) addIssue("skillProficiency", "unknown", "Choose a valid skill for Human Skillful");
      else if (background?.skillProficiencies.includes(skill.id)) {
        addIssue("skillProficiency", "duplicate_background_skill", `Choose a Human Skillful proficiency not already granted by ${background.name}`);
      } else if (classSkillProficiencies.includes(skill.id)) {
        addIssue("skillProficiency", "duplicate_class_skill", `Choose a Human Skillful proficiency not already granted by the ${classSkillChoice?.className ?? "class"}`);
      }
    }
    if (!originFeat) addIssue("originFeat", "required", "Choose the Human Versatile origin feat");
    else if (!dnd5eSrdCharacterOrigins().originFeats.includes(originFeat)) {
      addIssue("originFeat", "unknown", "Choose a supported origin feat for Human Versatile");
    } else if (background?.feat === originFeat) {
      addIssue("originFeat", "duplicate_background_feat", `Choose a Human Versatile feat other than ${background.feat}, which ${background.name} already grants`);
    }
  }

  const spellcastingAbility = stringValue(options.speciesSpellcastingAbility);
  if (species && ["elf", "gnome", "tiefling"].includes(species.id)) {
    if (!spellcastingAbility) addIssue("speciesSpellcastingAbility", "required", `Choose the ${species.name} spellcasting ability`);
    else if (!DND_5E_SRD_SPECIES_SPELLCASTING_ABILITIES.includes(normalizeDnd5eSrdOriginId(spellcastingAbility))) {
      addIssue("speciesSpellcastingAbility", "invalid_choice", "Species spellcasting ability must be Intelligence, Wisdom, or Charisma");
    }
  }

  if (species?.id === "elf") {
    const lineageChoice = stringValue(options.elfLineage);
    const lineageId = lineageChoice ? normalizeDnd5eSrdElfLineageId(lineageChoice) : undefined;
    const lineage = lineageId ? DND_5E_SRD_ELF_LINEAGES[lineageId] : undefined;
    if (!lineageChoice) addIssue("elfLineage", "required", "Choose an Elven Lineage");
    else if (!lineage) addIssue("elfLineage", "invalid_choice", "Elven Lineage must be Drow, High Elf, or Wood Elf");
    const cantripChoice = stringValue(options.elfCantrip);
    if (lineage?.id === "high-elf") {
      if (!cantripChoice) addIssue("elfCantrip", "required", "Choose the High Elf Wizard cantrip");
      else if (!DND_5E_SRD_HIGH_ELF_WIZARD_CANTRIPS.includes(normalizeDnd5eSrdOriginId(cantripChoice))) {
        addIssue("elfCantrip", "invalid_choice", "Choose a supported High Elf Wizard cantrip");
      }
    } else if (lineage && cantripChoice) {
      addIssue("elfCantrip", "not_available", "Only a High Elf can choose a replacement Wizard cantrip");
    }
  }

  if (species?.id === "gnome") {
    const lineageChoice = stringValue(options.gnomeLineage);
    const lineageId = lineageChoice ? normalizeDnd5eSrdGnomeLineageId(lineageChoice) : undefined;
    if (!lineageChoice) addIssue("gnomeLineage", "required", "Choose a Gnomish Lineage");
    else if (!lineageId || !DND_5E_SRD_GNOME_LINEAGES[lineageId]) addIssue("gnomeLineage", "invalid_choice", "Gnomish Lineage must be Forest Gnome or Rock Gnome");
  }

  if (species?.id === "tiefling") {
    const legacyChoice = stringValue(options.tieflingLegacy);
    const legacyId = legacyChoice ? normalizeDnd5eSrdOriginId(legacyChoice) as Dnd5eSrdTieflingLegacyId : undefined;
    if (!legacyChoice) addIssue("tieflingLegacy", "required", "Choose a Tiefling Fiendish Legacy");
    else if (!legacyId || !DND_5E_SRD_TIEFLING_LEGACIES[legacyId]) addIssue("tieflingLegacy", "invalid_choice", "Fiendish Legacy must be Abyssal, Chthonic, or Infernal");
  }

  dnd5eSrdResolveLevelOneRuleSelections(template, background, species, classSkillProficiencies, options, addIssue);
  dnd5eSrdResolveStartingSelections(template, background, options, addIssue);

  if (species && issues.length === 0) {
    try {
      dnd5eSrdApplyCharacterOrigins(template, options);
    } catch (error) {
      addIssue("speciesId", "inconsistent_choices", error instanceof Error ? error.message : "Origin choices are inconsistent");
    }
  }

  return { ok: issues.length === 0, issues };
}

export function dnd5eSrdApplyCharacterOrigins(template: CharacterTemplate, options: Dnd5eSrdCharacterOriginOptions = {}): Dnd5eSrdCharacterOriginBuild {
  if (template.systemId !== DND_5E_SRD_SYSTEM_ID) throw new Error("D&D SRD character origins can only be applied to D&D SRD templates");
  const background = dnd5eSrdBackgroundById(options.backgroundId ?? stringValue(template.data.background) ?? "soldier");
  if (!background) throw new Error("Unknown D&D SRD background");
  const species = dnd5eSrdSpeciesById(options.speciesId ?? stringValue(template.data.species) ?? "human");
  if (!species) throw new Error("Unknown D&D SRD species");
  const data = cloneJsonRecord(template.data);
  const templateConstitution = numericValue(recordValue(template.data.attributes).constitution, 10);
  const templateConstitutionModifier = Math.floor((templateConstitution - 10) / 2);
  if (options.abilityScoreMethod === "standard-array" && options.standardArrayAssignment === undefined) {
    throw new Error("Assign every standard-array score to one ability");
  }
  if (options.standardArrayAssignment !== undefined) {
    const standardArray = dnd5eSrdValidateStandardArrayAssignment(options.standardArrayAssignment);
    if (!standardArray.ok || !standardArray.assignment) throw new Error(standardArray.issues.map((issue) => issue.message).join(" "));
    data.attributes = { ...standardArray.assignment };
    data.origin = {
      ...recordValue(data.origin),
      abilityScoreMethod: "standard-array",
      standardArrayAssignment: { ...standardArray.assignment }
    };
  }
  const proficiencyBonus = dnd5eSrdProficiencyBonusForLevel(numericValue(data.level, 1), data.proficiencyBonus);
  const features = new Set([...normalizeStringArray(data.features), ...species.traits]);
  const className = stringValue(data.class) || "Fighter";
  const level = numericValue(data.level, 1);
  const hasStartingSelections = options.classEquipmentPackageId !== undefined
    || options.backgroundEquipmentPackageId !== undefined
    || options.classEquipmentChoices !== undefined
    || options.backgroundEquipmentChoices !== undefined
    || options.classToolProficiencyChoices !== undefined
    || options.backgroundToolProficiencyChoice !== undefined
    || options.weaponMasteryChoices !== undefined;
  const startingSelectionIssues: Dnd5eSrdLevelOneCreationIssue[] = [];
  const startingSelections = hasStartingSelections
    ? dnd5eSrdResolveStartingSelections(template, background, options, (field, code, message) => startingSelectionIssues.push({ field, code, message }))
    : undefined;
  if (hasStartingSelections && !startingSelections) {
    throw new Error(startingSelectionIssues.map((issue) => issue.message).join("; ") || "Invalid D&D SRD starting-equipment choices");
  }
  const hasClassSkillSelection = options.classSkillProficiencies !== undefined;
  const classSkillProficiencies = hasClassSkillSelection
    ? dnd5eSrdAssertClassSkillSelection(template, background, options.classSkillProficiencies)
    : [];
  const hasRuleSelections = options.classCantripChoices !== undefined
    || options.classPreparedSpellChoices !== undefined
    || options.wizardSpellbookChoices !== undefined
    || options.backgroundMagicInitiateCantrips !== undefined
    || options.backgroundMagicInitiateSpell !== undefined
    || options.backgroundMagicInitiateAbility !== undefined
    || options.originFeatMagicInitiateCantrips !== undefined
    || options.originFeatMagicInitiateSpell !== undefined
    || options.originFeatMagicInitiateAbility !== undefined
    || options.skilledProficiencyChoices !== undefined
    || options.fightingStyle !== undefined
    || options.divineOrder !== undefined
    || options.primalOrder !== undefined
    || options.rogueExpertiseChoices !== undefined
    || options.eldritchInvocation !== undefined
    || options.pactTomeCantripChoices !== undefined
    || options.pactTomeRitualChoices !== undefined;
  const ruleSelectionIssues: Dnd5eSrdLevelOneCreationIssue[] = [];
  const ruleSelections = hasRuleSelections
    ? dnd5eSrdResolveLevelOneRuleSelections(template, background, species, classSkillProficiencies, options, (field, code, message) => ruleSelectionIssues.push({ field, code, message }))
    : undefined;
  if (hasRuleSelections && !ruleSelections) {
    throw new Error(ruleSelectionIssues.map((issue) => issue.message).join("; ") || "Invalid D&D SRD level-one class or spell choices");
  }
  const hasLanguageSelection = options.originLanguageChoices !== undefined || options.classLanguageChoices !== undefined;
  const languageSelection = hasLanguageSelection
    ? dnd5eSrdAssertLanguageSelections(template, options.originLanguageChoices, options.classLanguageChoices)
    : undefined;
  dnd5eSrdAssertSpeciesSpellcastingAbilityAvailable(species, options);
  const dragonbornChoices = dnd5eSrdDragonbornAncestryChoices(species, options);
  const goliathChoices = dnd5eSrdGoliathAncestryChoices(species, options);
  const humanChoices = dnd5eSrdHumanOriginChoices(species, options, background, classSkillProficiencies);
  const elfChoices = dnd5eSrdElfOriginChoices(species, options);
  const gnomeChoices = dnd5eSrdGnomeOriginChoices(species, options);
  const tieflingChoices = dnd5eSrdTieflingOriginChoices(species, options);
  const origin = {
    ...recordValue(data.origin),
    source: DND_5E_SRD_VERSION,
    backgroundId: background.id,
    speciesId: species.id,
    ...(hasClassSkillSelection ? { classSkillProficiencies: [...classSkillProficiencies] } : {}),
    ...(languageSelection ? {
      originLanguageChoices: [...languageSelection.originLanguageChoices],
      classLanguageChoices: [...languageSelection.classLanguageChoices]
    } : {}),
    ...dragonbornChoices.origin,
    ...goliathChoices.origin,
    ...humanChoices.origin,
    ...elfChoices.origin,
    ...gnomeChoices.origin,
    ...tieflingChoices.origin,
    ...(startingSelections?.origin ?? {}),
    ...(ruleSelections?.origin ?? {})
  };
  const resourceData = { ...data, origin };
  const resources = normalizeDnd5eSrdResources(data.resources, className, level, resourceData);
  for (const [resourceId, resource] of Object.entries(dnd5eSrdSpeciesResources(species, proficiencyBonus, level, resourceData))) {
    resources[resourceId] = resource;
  }
  for (const [resourceId, resource] of Object.entries(ruleSelections?.resources ?? {})) resources[resourceId] = { ...resource };
  data.ruleset = DND_5E_SRD_VERSION;
  data.background = background.name;
  data.species = species.name;
  data.creatureType = species.creatureType;
  data.size = species.size;
  data.speed = elfChoices.speed ?? species.speed;
  data.origin = origin;
  data.proficiencyBonus = proficiencyBonus;
  data.skillProficiencies = uniqueStrings([...background.skillProficiencies, ...classSkillProficiencies, ...humanChoices.skillProficiencies, ...(ruleSelections?.skillProficiencyIds ?? [])]);
  data.toolProficiencies = startingSelections
    ? uniqueStrings([...startingSelections.backgroundToolProficiencyIds, ...startingSelections.classToolProficiencyIds, ...(ruleSelections?.toolProficiencyIds ?? [])])
    : uniqueStrings([...background.toolProficiencies, ...(ruleSelections?.toolProficiencyIds ?? [])]);
  if (languageSelection) {
    data.languages = uniqueStrings(["common", ...languageSelection.originLanguageChoices, ...languageSelection.classFeatureLanguages]);
    data.languageProficiencies = {
      source: DND_5E_SRD_VERSION,
      common: ["common"],
      origin: [...languageSelection.originLanguageChoices],
      classFeature: [...languageSelection.classFeatureLanguages]
    };
  }
  data.feats = uniqueStrings([background.feat, ...humanChoices.feats]);
  if (dragonbornChoices.resistances.length > 0 || tieflingChoices.resistances.length > 0) {
    data.resistances = uniqueStrings([...normalizeStringArray(data.resistances), ...dragonbornChoices.resistances, ...tieflingChoices.resistances]);
  }
  data.currency = dnd5eSrdCurrency({ gp: startingSelections?.gp ?? background.startingGp });
  if (startingSelections) {
    const masteries = startingSelections.weaponMasteries.map((mastery) => ({ ...mastery }));
    data.weaponMasteries = masteries;
    data.weaponMasteriesByClass = masteries.length > 0 ? { [className]: masteries.map((mastery) => ({ ...mastery })) } : {};
  }
  if (ruleSelections) Object.assign(data, cloneJsonRecord(ruleSelections.data));
  data.resources = resources;
  for (const feature of ruleSelections?.features ?? []) features.add(feature);
  data.features = [...features];
  if (elfChoices.senses?.length) data.senses = [...elfChoices.senses];
  else if (species.senses?.length) data.senses = [...species.senses];
  if (species.id === "dwarf") dnd5eSrdApplyDwarvenToughness(data, level);
  dnd5eSrdApplyAbilityScoreIncreases(data, background, options.abilityScoreIncreases);
  if (options.standardArrayAssignment !== undefined) {
    const constitution = numericValue(recordValue(data.attributes).constitution, 10);
    const constitutionModifier = Math.floor((constitution - 10) / 2);
    const hitPointDelta = (constitutionModifier - templateConstitutionModifier) * Math.max(1, level);
    if (hitPointDelta !== 0) {
      const hp = normalizePool(data.hp, 1);
      data.hp = {
        ...recordValue(data.hp),
        current: Math.max(1, hp.current + hitPointDelta),
        max: Math.max(1, hp.max + hitPointDelta)
      };
    }
  }
  const originResources = normalizeDnd5eSrdResources(data.resources, className, level, data, { raiseMaxToDefault: true });
  const bardicInspiration = originResources.bardicInspiration;
  if (bardicInspiration && numericValue(recordValue(resources.bardicInspiration).current, 0) === numericValue(recordValue(resources.bardicInspiration).max, 0)) {
    originResources.bardicInspiration = { ...bardicInspiration, current: bardicInspiration.max };
  }
  data.resources = originResources;
  return {
    data,
    items: dnd5eSrdMergeLevelOneSpellGrants([
      ...(startingSelections
        ? (ruleSelections ? [] : template.items.filter((item) => dnd5eSrdCompendiumEntry(item.entryId)?.type === "spell"))
        : (ruleSelections ? template.items.filter((item) => dnd5eSrdCompendiumEntry(item.entryId)?.type !== "spell") : template.items)),
      ...(startingSelections?.items ?? []),
      ...(ruleSelections?.items ?? []),
      ...elfChoices.items,
      ...gnomeChoices.items,
      ...tieflingChoices.items
    ]),
    background: { ...background },
    species: { ...species, traits: [...species.traits], senses: species.senses ? [...species.senses] : undefined }
  };
}

/** Full, side-effect-free creator preview produced by the same rules path used at commit. */
export function previewDnd5eSrdCharacterOrigins(
  template: CharacterTemplate,
  options: Dnd5eSrdCharacterOriginOptions
): Dnd5eSrdCharacterOriginPreview {
  const validation = dnd5eSrdValidateLevelOneCharacterCreation(template, options);
  let build: Dnd5eSrdCharacterOriginBuild;
  try {
    build = dnd5eSrdApplyCharacterOrigins(template, options);
  } catch (error) {
    return {
      ok: false,
      issues: validation.issues.length > 0
        ? validation.issues
        : [{ field: "abilityScoreIncreases", code: "preview_rejected", message: error instanceof Error ? error.message : "Character preview could not be calculated." }]
    };
  }
  const now = "1970-01-01T00:00:00.000Z";
  const actor: Actor = {
    id: "preview-character",
    campaignId: "preview-campaign",
    systemId: template.systemId,
    ownerUserId: "preview-user",
    type: template.actorType as Actor["type"],
    name: template.name,
    data: cloneJsonRecord(build.data),
    permissions: {},
    createdAt: now,
    updatedAt: now
  };
  const items: Item[] = build.items.flatMap((templateItem, index) => {
    const entry = dnd5eSrdCompendiumEntry(templateItem.entryId);
    if (!entry || entry.type === "condition") return [];
    return [{
      id: `preview-item-${index}`,
      campaignId: actor.campaignId,
      actorId: actor.id,
      systemId: actor.systemId,
      type: entry.type,
      name: entry.name,
      data: { ...cloneJsonRecord(entry.data), ...(templateItem.data ? cloneJsonRecord(templateItem.data) : {}), compendiumId: entry.id, quantity: templateItem.quantity ?? 1 },
      createdAt: now,
      updatedAt: now
    }];
  });
  const attributes = recordValue(build.data.attributes);
  const abilityScores = Object.fromEntries(DND_5E_SRD_ABILITIES.map((ability) => [ability, numericValue(attributes[ability], 10)])) as Record<Dnd5eSrdAbility, number>;
  const abilityModifiers = Object.fromEntries(DND_5E_SRD_ABILITIES.map((ability) => [ability, Math.floor((abilityScores[ability] - 10) / 2)])) as Record<Dnd5eSrdAbility, number>;
  const proficiencyBonus = dnd5eSrdProficiencyBonus(actor);
  const savingThrowProficiencies = new Set(dnd5eSrdSaveProficiencies(actor));
  const savingThrows = Object.fromEntries(DND_5E_SRD_ABILITIES.map((ability) => [ability, abilityModifiers[ability] + (savingThrowProficiencies.has(ability) ? proficiencyBonus : 0)])) as Record<Dnd5eSrdAbility, number>;
  const hp = recordValue(build.data.hp);
  return {
    ok: validation.ok,
    issues: validation.issues.map((issue) => ({ ...issue })),
    proposedData: cloneJsonRecord(build.data),
    proposedItems: build.items.map((item) => ({ ...item, ...(item.data ? { data: cloneJsonRecord(item.data) } : {}) })),
    derived: {
      abilityScores,
      abilityModifiers,
      savingThrows,
      armorClass: dnd5eSrdArmorClass(actor, items).value,
      hitPoints: { current: numericValue(hp.current, 0), max: numericValue(hp.max, 0) },
      speed: dnd5eSrdSpeed(actor, items).value,
      proficiencyBonus
    }
  };
}

export function genericFantasyCharacterTemplates(): CharacterTemplate[] {
  return [
    {
      id: "guardian",
      systemId: "generic-fantasy",
      name: "Guardian",
      summary: "Front-line defender with strong melee fundamentals.",
      actorType: "character",
      data: {
        level: 1,
        class: "Guardian",
        hp: { current: 12, max: 12 },
        attributes: { strength: 16, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 10, charisma: 12 },
        hitDice: { current: 1, max: 1, size: "d10" },
        resources: { secondWind: { current: 1, max: 1, recovery: "short" } },
        spellSlots: {},
        conditions: [],
        features: ["Shield Wall"]
      },
      items: [{ entryId: "longsword" }]
    },
    {
      id: "mender",
      systemId: "generic-fantasy",
      name: "Mender",
      summary: "Support caster with healing magic and social utility.",
      actorType: "character",
      data: {
        level: 1,
        class: "Mender",
        hp: { current: 9, max: 9 },
        attributes: { strength: 8, dexterity: 12, constitution: 12, intelligence: 13, wisdom: 15, charisma: 14 },
        hitDice: { current: 1, max: 1, size: "d8" },
        resources: { fieldPrayer: { current: 1, max: 1, recovery: "long" } },
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        features: ["Field Prayer"]
      },
      items: [{ entryId: "healing-word" }, { entryId: "cure-wounds" }]
    }
  ];
}

export function dnd5eSrdCharacterTemplates(): CharacterTemplate[] {
  return [
    {
      id: "fighter",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Fighter",
      summary: "SRD 5.2.1 martial character using Strength, armor, and weapon attacks.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Fighter",
        species: "Human",
        background: "Soldier",
        proficiencyBonus: 2,
        hp: { current: 12, max: 12 },
        attributes: { strength: 16, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 10, charisma: 12 },
        hitDice: { current: 1, max: 1, size: "d10" },
        saveProficiencies: ["strength", "constitution"],
        skillProficiencies: ["athletics", "intimidation"],
        toolProficiencies: ["gaming-set"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: { secondWind: { current: 2, max: 2, recovery: "short" } },
        spellSlots: {},
        conditions: [],
        features: ["Fighting Style", "Second Wind", "Weapon Mastery"],
        feats: ["Savage Attacker"]
      },
      items: [{ entryId: "longsword" }]
    },
    {
      id: "barbarian",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Barbarian",
      summary: "SRD 5.2.1 frontline warrior with Rage and Strength-based weapon attacks.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Barbarian",
        species: "Human",
        background: "Soldier",
        proficiencyBonus: 2,
        hp: { current: 14, max: 14 },
        attributes: { strength: 16, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 10, charisma: 10 },
        hitDice: { current: 1, max: 1, size: "d12" },
        saveProficiencies: ["strength", "constitution"],
        skillProficiencies: ["athletics", "intimidation"],
        toolProficiencies: ["gaming-set"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: { rage: { current: 2, max: 2, recovery: "short" } },
        spellSlots: {},
        conditions: [],
        features: ["Rage", "Unarmored Defense", "Weapon Mastery"],
        feats: ["Savage Attacker"]
      },
      items: [{ entryId: "spear" }]
    },
    {
      id: "bard",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Bard",
      summary: "SRD 5.2.1 support spellcaster with Bardic Inspiration and skill flexibility.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Bard",
        species: "Human",
        background: "Sage",
        proficiencyBonus: 2,
        hp: { current: 10, max: 10 },
        attributes: { strength: 8, dexterity: 14, constitution: 14, intelligence: 12, wisdom: 10, charisma: 16 },
        hitDice: { current: 1, max: 1, size: "d8" },
        saveProficiencies: ["dexterity", "charisma"],
        skillProficiencies: ["performance", "persuasion", "perception"],
        toolProficiencies: ["gaming-set"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: { bardicInspiration: { current: 3, max: 3, recovery: "long" } },
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        features: ["Bardic Inspiration", "Spellcasting"],
        feats: []
      },
      items: [{ entryId: "healing-word" }, { entryId: "dagger" }]
    },
    {
      id: "cleric",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Cleric",
      summary: "SRD 5.2.1 divine spellcaster with prepared healing magic.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Cleric",
        species: "Human",
        background: "Sage",
        proficiencyBonus: 2,
        hp: { current: 9, max: 9 },
        attributes: { strength: 10, dexterity: 12, constitution: 12, intelligence: 13, wisdom: 16, charisma: 10 },
        hitDice: { current: 1, max: 1, size: "d8" },
        saveProficiencies: ["wisdom", "charisma"],
        skillProficiencies: ["medicine", "religion"],
        toolProficiencies: ["calligraphers-supplies"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: {},
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        features: ["Spellcasting", "Divine Order"],
        feats: ["Magic Initiate"]
      },
      items: [{ entryId: "healing-word" }, { entryId: "cure-wounds" }]
    },
    {
      id: "paladin",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Paladin",
      summary: "SRD 5.2.1 holy warrior with Lay On Hands, spellcasting, and Divine Smite.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Paladin",
        species: "Human",
        background: "Soldier",
        proficiencyBonus: 2,
        hp: { current: 12, max: 12 },
        attributes: { strength: 16, dexterity: 10, constitution: 14, intelligence: 10, wisdom: 12, charisma: 14 },
        hitDice: { current: 1, max: 1, size: "d10" },
        saveProficiencies: ["wisdom", "charisma"],
        skillProficiencies: ["athletics", "persuasion"],
        toolProficiencies: ["gaming-set"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: { layOnHands: { current: 5, max: 5, recovery: "long" } },
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        features: ["Lay On Hands", "Spellcasting", "Weapon Mastery"],
        feats: ["Savage Attacker"]
      },
      items: [{ entryId: "longsword" }, { entryId: "cure-wounds" }]
    },
    {
      id: "druid",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Druid",
      summary: "SRD 5.2.1 primal spellcaster with Wild Shape and nature magic.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Druid",
        species: "Human",
        background: "Sage",
        proficiencyBonus: 2,
        hp: { current: 10, max: 10 },
        attributes: { strength: 8, dexterity: 14, constitution: 14, intelligence: 12, wisdom: 16, charisma: 10 },
        hitDice: { current: 1, max: 1, size: "d8" },
        saveProficiencies: ["intelligence", "wisdom"],
        skillProficiencies: ["nature", "survival"],
        toolProficiencies: ["calligraphers-supplies"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: {},
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        features: ["Spellcasting", "Druidic", "Primal Order"],
        feats: ["Magic Initiate"]
      },
      items: [{ entryId: "cure-wounds" }, { entryId: "quarterstaff" }]
    },
    {
      id: "ranger",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Ranger",
      summary: "SRD 5.2.1 wilderness warrior with Favored Enemy, Hunter's Mark, and Wisdom spellcasting.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Ranger",
        species: "Human",
        background: "Soldier",
        proficiencyBonus: 2,
        hp: { current: 12, max: 12 },
        attributes: { strength: 10, dexterity: 16, constitution: 14, intelligence: 10, wisdom: 14, charisma: 10 },
        hitDice: { current: 1, max: 1, size: "d10" },
        saveProficiencies: ["strength", "dexterity"],
        skillProficiencies: ["nature", "perception", "survival"],
        toolProficiencies: ["gaming-set"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: { favoredEnemy: { current: 2, max: 2, recovery: "long" } },
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        features: ["Spellcasting", "Favored Enemy", "Weapon Mastery"],
        feats: ["Savage Attacker"]
      },
      items: [{ entryId: "hunters-mark" }, { entryId: "cure-wounds" }, { entryId: "longbow" }, { entryId: "scimitar" }, { entryId: "shortsword" }, { entryId: "studded-leather-armor" }]
    },
    {
      id: "monk",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Monk",
      summary: "SRD 5.2.1 unarmored martial artist with Martial Arts and Focus-powered combat techniques.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Monk",
        species: "Human",
        background: "Sage",
        proficiencyBonus: 2,
        hp: { current: 10, max: 10 },
        attributes: { strength: 10, dexterity: 16, constitution: 14, intelligence: 10, wisdom: 14, charisma: 10 },
        hitDice: { current: 1, max: 1, size: "d8" },
        saveProficiencies: ["strength", "dexterity"],
        skillProficiencies: ["acrobatics", "stealth"],
        toolProficiencies: ["musical-instrument"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: {},
        spellSlots: {},
        conditions: [],
        features: ["Martial Arts", "Unarmored Defense"],
        feats: ["Magic Initiate"]
      },
      items: [{ entryId: "spear" }, { entryId: "dagger", quantity: 5 }, { entryId: "musical-instrument" }]
    },
    {
      id: "sorcerer",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Sorcerer",
      summary: "SRD 5.2.1 Charisma spellcaster with Innate Sorcery and Sorcery Point flexibility.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Sorcerer",
        species: "Human",
        background: "Sage",
        proficiencyBonus: 2,
        hp: { current: 8, max: 8 },
        attributes: { strength: 8, dexterity: 14, constitution: 14, intelligence: 10, wisdom: 10, charisma: 16 },
        hitDice: { current: 1, max: 1, size: "d6" },
        saveProficiencies: ["constitution", "charisma"],
        skillProficiencies: ["arcana", "persuasion"],
        toolProficiencies: ["calligraphers-supplies"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: { innateSorcery: { current: 2, max: 2, recovery: "long" } },
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        features: ["Spellcasting", "Innate Sorcery"],
        feats: []
      },
      items: [{ entryId: "sorcerous-burst" }, { entryId: "chromatic-orb" }, { entryId: "shield" }, { entryId: "spear" }, { entryId: "dagger", quantity: 2 }, { entryId: "arcane-focus" }]
    },
    {
      id: "warlock",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Warlock",
      summary: "SRD 5.2.1 Charisma pact caster with Eldritch Invocations and Short Rest Pact Magic.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Warlock",
        species: "Human",
        background: "Sage",
        proficiencyBonus: 2,
        hp: { current: 10, max: 10 },
        attributes: { strength: 8, dexterity: 14, constitution: 14, intelligence: 12, wisdom: 10, charisma: 16 },
        hitDice: { current: 1, max: 1, size: "d8" },
        saveProficiencies: ["wisdom", "charisma"],
        skillProficiencies: ["arcana", "intimidation"],
        toolProficiencies: ["calligraphers-supplies"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: {},
        spellSlots: { level1: { current: 1, max: 1, recovery: "short" } },
        conditions: [],
        features: ["Eldritch Invocations", "Pact Magic"],
        feats: []
      },
      items: [{ entryId: "eldritch-blast" }, { entryId: "hex" }, { entryId: "leather-armor" }, { entryId: "sickle" }, { entryId: "dagger", quantity: 2 }, { entryId: "arcane-focus" }]
    },
    {
      id: "wizard",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Wizard",
      summary: "SRD 5.2.1 arcane spellcaster with cantrip damage and defensive magic.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Wizard",
        species: "Human",
        background: "Sage",
        proficiencyBonus: 2,
        hp: { current: 8, max: 8 },
        attributes: { strength: 8, dexterity: 14, constitution: 14, intelligence: 16, wisdom: 12, charisma: 10 },
        hitDice: { current: 1, max: 1, size: "d6" },
        saveProficiencies: ["intelligence", "wisdom"],
        skillProficiencies: ["arcana", "history"],
        toolProficiencies: ["calligraphers-supplies"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: { arcaneRecovery: { current: 1, max: 1, recovery: "long" } },
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        features: ["Spellcasting", "Ritual Adept", "Arcane Recovery"],
        feats: []
      },
      items: [{ entryId: "fire-bolt" }, { entryId: "shield" }]
    },
    {
      id: "rogue",
      systemId: DND_5E_SRD_SYSTEM_ID,
      name: "Rogue",
      summary: "SRD 5.2.1 skill expert with Sneak Attack and mobile weapon damage.",
      actorType: "character",
      data: {
        ruleset: DND_5E_SRD_VERSION,
        level: 1,
        class: "Rogue",
        species: "Human",
        background: "Criminal",
        proficiencyBonus: 2,
        hp: { current: 10, max: 10 },
        attributes: { strength: 10, dexterity: 16, constitution: 14, intelligence: 12, wisdom: 12, charisma: 10 },
        hitDice: { current: 1, max: 1, size: "d8" },
        saveProficiencies: ["dexterity", "intelligence"],
        skillProficiencies: ["acrobatics", "sleight-of-hand", "stealth", "perception"],
        skillExpertise: ["stealth", "sleight-of-hand"],
        toolProficiencies: ["thieves-tools"],
        currency: { gp: 50, sp: 0, cp: 0 },
        resources: {},
        spellSlots: {},
        conditions: [],
        features: ["Expertise", "Sneak Attack", "Thieves' Cant", "Weapon Mastery"],
        feats: ["Alert"]
      },
      items: [{ entryId: "dagger" }, { entryId: "shortbow" }]
    }
  ];
}

export function genericFantasyCharacterTemplate(templateId: string): CharacterTemplate | undefined {
  return genericFantasyCharacterTemplates().find((template) => template.id === templateId);
}

export function dnd5eSrdCharacterTemplate(templateId: string): CharacterTemplate | undefined {
  return dnd5eSrdCharacterTemplates().find((template) => template.id === templateId);
}

export function genericFantasyCharacterImport(input: CharacterImportInput): CharacterImportResult {
  const source = importSource(input);
  const level = clampInteger(source.level, 1, 20, 1);
  const className = stringValue(source.class) || "Adventurer";
  const attributes = normalizeNumberRecord(
    { ...recordValue(source.abilities), ...recordValue(source.attributes) },
    { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 }
  );
  const conModifier = abilityModifier(attributes.constitution ?? 10);
  const defaultMaxHp = Math.max(1, 8 + conModifier + (level - 1) * 5);
  const hp = normalizePool(source.hp, defaultMaxHp);
  const defaultHitDieSize = className === "Mender" ? "d8" : "d10";
  const sourceHitDice = recordValue(source.hitDice);
  const warnings: string[] = [];
  const conditions = normalizeImportConditions(source.conditions ?? input.conditions, genericFantasyCompendiumEntry, warnings);
  const items = normalizeImportItems(source.items ?? input.items, genericFantasyCompendiumEntry, warnings, conditions);
  return {
    systemId: "generic-fantasy",
    actorType: "character",
    name: stringValue(input.name) || stringValue(source.name) || "Imported Adventurer",
    data: {
      level,
      class: className,
      hp,
      attributes,
      hitDice: { ...sourceHitDice, ...normalizePool(source.hitDice, level), size: stringValue(sourceHitDice.size) ?? defaultHitDieSize },
      resources: normalizeResourcePools(source.resources, defaultGenericFantasyResources(className)),
      spellSlots: normalizeResourcePools(source.spellSlots, defaultGenericFantasySpellSlots(className, level)),
      conditions: conditions.map((id) => ({ id })),
      features: normalizeStringArray(source.features)
    },
    items,
    warnings
  };
}

export function dnd5eSrdCharacterImport(input: CharacterImportInput): CharacterImportResult {
  const source = importSource(input);
  const imported = genericFantasyCharacterImport(input);
  const warnings: string[] = [];
  const conditions = normalizeImportConditions(source.conditions ?? input.conditions, dnd5eSrdCompendiumEntry, warnings);
  const level = numericValue(imported.data.level, 1);
  const className = stringValue(source.class) || "Fighter";
  const importCompatibility = normalizeDnd5eSrdCharacterImportFields({
    source,
    className,
    level,
    ruleset: DND_5E_SRD_VERSION,
    compendium: srdIndex().entries,
    warnings
  });
  const items = dnd5eSrdMergeLevelOneSpellGrants([
    ...normalizeImportItems(source.items ?? input.items, dnd5eSrdCompendiumEntry, warnings, conditions),
    ...importCompatibility.importedItems
  ]);
  const sourceHitDice = recordValue(source.hitDice);
  if (importCompatibility.normalizedAbilityAliases.length > 0) warnings.push(`Normalized abilities to attributes: ${importCompatibility.normalizedAbilityAliases.join(", ")}.`);
  const storedArmorClass = typeof source.armorClass === "number" && Number.isFinite(source.armorClass) ? Math.floor(source.armorClass) : undefined;
  const armorClassIntent = dnd5eSrdArmorClassOverrideIntent(source);
  const armorClassReview = dnd5eSrdArmorClassReview(source);
  if (storedArmorClass !== undefined && !armorClassIntent) {
    warnings.push(`Imported Armor Class ${storedArmorClass} will be compared with the derived equipment and ability value; a differing legacy value requires GM review.`);
  }
  return {
    ...imported,
    systemId: DND_5E_SRD_SYSTEM_ID,
    name: stringValue(input.name) || stringValue(source.name) || "Imported SRD Character",
    data: {
      ...imported.data,
      ruleset: DND_5E_SRD_VERSION,
      class: className,
      species: stringValue(source.species) || "Human",
      background: stringValue(source.background) || "Soldier",
      proficiencyBonus: dnd5eSrdProficiencyBonusForLevel(level, source.proficiencyBonus),
      hitDice: { ...recordValue(imported.data.hitDice), size: stringValue(sourceHitDice.size) ?? dnd5eSrdHitDieSize(className) },
      saveProficiencies: dnd5eSrdSaveProficienciesForClass(className, source.saveProficiencies),
      skillProficiencies: dnd5eSrdSkillProficienciesForClass(className, source.skillProficiencies),
      skillExpertise: dnd5eSrdSkillProficienciesFromExplicit(source.skillExpertise),
      toolProficiencies: dnd5eSrdToolProficienciesForBackground(stringValue(source.background) || "Soldier", source.toolProficiencies),
      toolExpertise: dnd5eSrdToolProficienciesFromExplicit(source.toolExpertise),
      currency: dnd5eSrdCurrency(source.currency),
      resources: normalizeDnd5eSrdResources(source.resources, className, level, imported.data),
      spellSlots: normalizeDnd5eSrdSpellSlots(importCompatibility.spellSlots, className, level),
      ...(importCompatibility.spellcasting ? { spellcasting: importCompatibility.spellcasting } : {}),
      conditions: conditions.map((id) => ({ id })),
      features: dnd5eSrdApplyClassFeatures(normalizeStringArray(source.features), className, level),
      ...(storedArmorClass !== undefined ? { armorClass: storedArmorClass } : {}),
      ...(armorClassIntent ? { [DND_5E_SRD_ARMOR_CLASS_INTENT_KEY]: cloneJsonRecord(armorClassIntent as unknown as Record<string, unknown>) } : {}),
      ...(armorClassReview ? { [DND_5E_SRD_ARMOR_CLASS_REVIEW_KEY]: cloneJsonRecord(armorClassReview as unknown as Record<string, unknown>) } : {})
    },
    items,
    warnings
  };
}

export function genericFantasyEncounterThreats(): EncounterThreat[] {
  return [
    {
      id: "goblin-cutpurse",
      systemId: "generic-fantasy",
      name: "Goblin Cutpurse",
      summary: "Skirmisher that pressures fragile characters.",
      role: "skirmisher",
      budget: 50
    },
    {
      id: "skeletal-guard",
      systemId: "generic-fantasy",
      name: "Skeletal Guard",
      summary: "Durable front-line blocker for crypt or vault scenes.",
      role: "brute",
      budget: 75
    },
    {
      id: "ogre-brute",
      systemId: "generic-fantasy",
      name: "Ogre Brute",
      summary: "Heavy striker that makes a small party spend resources.",
      role: "elite",
      budget: 200
    }
  ];
}



export function dnd5eSrdMonsterActorData(threatId: string): Record<string, unknown> | undefined {
  const threat = dnd5eSrdEncounterThreat(threatId);
  if (!threat) return undefined;
  const statBlock = recordValue(threat.data);
  return {
    ruleset: DND_5E_SRD_VERSION,
    level: numericValue(threat.challengeRating, 1),
    monster: {
      threatId: threat.id,
      role: threat.role,
      summary: threat.summary,
      statBlock
    },
    hp: { current: numericValue(statBlock.hitPoints, 1), max: numericValue(statBlock.hitPoints, 1) },
    armorClass: numericValue(statBlock.armorClass, 10),
    initiative: numericValue(statBlock.initiative, 0),
    challengeRating: stringValue(statBlock.challengeRating) ?? threat.challengeRating,
    xp: numericValue(statBlock.xp, threat.budget),
    proficiencyBonus: numericValue(statBlock.proficiencyBonus, 2),
    attributes: recordValue(statBlock.abilities),
    saveProficiencies: [],
    skillProficiencies: Object.keys(recordValue(statBlock.skills)),
    toolProficiencies: [],
    conditions: []
  };
}

export function genericFantasyEncounterPlan(party: Actor[], selections: EncounterThreatSelection[]): EncounterPlan {
  return buildEncounterPlan({
    systemId: "generic-fantasy",
    partyRating: party.reduce((total, actor) => total + numericValue(actor.data.level, 1) * 100, 0) || 100,
    threats: genericFantasyEncounterThreats(),
    selections
  });
}

export function dnd5eSrdEncounterPlan(party: Actor[], selections: EncounterThreatSelection[]): EncounterPlan {
  const difficultyBudgets = dnd5eSrdEncounterXpBudgets(party);
  return buildEncounterPlan({
    systemId: DND_5E_SRD_SYSTEM_ID,
    partyRating: difficultyBudgets.hard || 100,
    threats: dnd5eSrdEncounterThreats(),
    selections,
    difficultyBudgets,
    difficultyForBudget: (budget) => dnd5eSrdEncounterDifficulty(budget, difficultyBudgets),
    budgetLabel: "XP"
  });
}


export function dnd5eSrdEncounterXpBudgets(party: Actor[]): { easy: number; standard: number; hard: number } {
  const levels = party.length > 0 ? party.map((actor) => numericValue(actor.data.level, 1)) : [1];
  return levels.reduce(
    (total, levelValue) => {
      const level = Math.min(20, Math.max(1, Math.floor(levelValue)));
      const budget = DND_5E_SRD_ENCOUNTER_XP_BUDGETS_BY_LEVEL[level] ?? DND_5E_SRD_ENCOUNTER_XP_BUDGETS_BY_LEVEL[1]!;
      return {
        easy: total.easy + budget.easy,
        standard: total.standard + budget.standard,
        hard: total.hard + budget.hard
      };
    },
    { easy: 0, standard: 0, hard: 0 }
  );
}

function dnd5eSrdEncounterDifficulty(threatBudget: number, budgets: { easy: number; standard: number; hard: number }): EncounterPlan["difficulty"] {
  if (threatBudget <= 0 || threatBudget < budgets.easy) return "trivial";
  if (threatBudget < budgets.standard) return "easy";
  if (threatBudget < budgets.hard) return "standard";
  if (threatBudget <= budgets.hard) return "hard";
  return "deadly";
}

export function genericFantasyAdvancementOptions(actor: Actor): AdvancementOption[] {
  const level = Math.max(1, Math.floor(numericValue(actor.data.level, 1)));
  if (level >= 20) return [];
  return [
    {
      id: "level-up",
      systemId: "generic-fantasy",
      name: `Level ${level + 1}`,
      summary: "Increase level, hit point maximum, proficiency, and the character's primary ability.",
      nextValue: level + 1
    }
  ];
}

export function dnd5eSrdAdvancementOptions(actor: Actor): AdvancementOption[] {
  const classes = dnd5eSrdActorClassLevels(actor);
  const effectiveActor = classes.length > 1
    ? { ...actor, data: { ...actor.data, level: classes.reduce((total, entry) => total + entry.level, 0) } }
    : actor;
  const advancementClassName = dnd5eSrdAdvancementClassName(actor);
  const nextClassLevel = (classes.find((entry) => entry.className.toLowerCase() === advancementClassName.toLowerCase())?.level ?? 0) + 1;
  const featGrant = dnd5eSrdAdvancementFeatGrant(advancementClassName, nextClassLevel, actor);
  return genericFantasyAdvancementOptions(effectiveActor).map((option) => ({
    ...option,
    systemId: DND_5E_SRD_SYSTEM_ID,
    summary: featGrant
      ? `Reach ${advancementClassName} level ${nextClassLevel}: increase hit points and choose ${featGrant === "epic-boon" ? "an Epic Boon" : "an Ability Score Improvement or a feat"}.`
      : "Increase level, hit point maximum, proficiency bonus, and class features for SRD 5.2.1 play."
  }));
}

export function applyGenericFantasyAdvancement(actor: Actor, optionId: string): Record<string, unknown> {
  const option = genericFantasyAdvancementOptions(actor).find((item) => item.id === optionId);
  if (!option) throw new Error(`Unknown advancement: ${optionId}`);
  const hp = actor.data.hp as { current?: number; max?: number } | undefined;
  const attributes = { ...((actor.data.attributes as Record<string, number> | undefined) ?? {}) };
  const className = typeof actor.data.class === "string" ? actor.data.class : "";
  const primaryAbility = className === "Mender" ? "wisdom" : "strength";
  attributes[primaryAbility] = numericValue(attributes[primaryAbility], 10) + 1;
  const features = normalizeStringArray(actor.data.features);
  const featureName = `${className || "Character"} Level ${option.nextValue}`;
  if (!features.includes(featureName)) features.push(featureName);
  const hitDice = actor.data.hitDice as { current?: number; max?: number; size?: string } | undefined;
  const spellSlots = normalizeResourcePools(actor.data.spellSlots, defaultGenericFantasySpellSlots(className, option.nextValue), { raiseMaxToDefault: true });
  const resources = normalizeResourcePools(actor.data.resources, defaultGenericFantasyResources(className));
  return {
    ...actor.data,
    level: option.nextValue,
    hp: {
      current: numericValue(hp?.current, numericValue(hp?.max, 10)) + 5,
      max: numericValue(hp?.max, 10) + 5
    },
    hitDice: {
      current: numericValue(hitDice?.current, numericValue(hitDice?.max, 1)) + 1,
      max: numericValue(hitDice?.max, 1) + 1,
      size: stringValue(hitDice?.size) ?? (className === "Mender" ? "d8" : "d10")
    },
    resources,
    spellSlots,
    attributes,
    proficiencyBonus: Math.max(2, 2 + Math.floor((option.nextValue - 1) / 4)),
    features
  };
}

export function applyDnd5eSrdAdvancement(actor: Actor, optionId: string, choices: Dnd5eSrdAdvancementChoices = {}): Record<string, unknown> {
  const option = dnd5eSrdAdvancementOptions(actor).find((item) => item.id === optionId);
  if (!option) throw new Error(`Unknown advancement: ${optionId}`);
  // A multiclass character's plain level-up advances its primary class through
  // the class-array recompute so features/resources stay per-class correct.
  const existingClasses = dnd5eSrdActorClassLevels(actor);
  if (existingClasses.length > 1) {
    const primary = dnd5eSrdAdvancementClassName(actor);
    const leveled = existingClasses.map((entry) => (entry.className === primary ? { ...entry, level: entry.level + 1 } : entry));
    return dnd5eSrdApplyClassLevels(actor, leveled, primary, choices);
  }
  const className = typeof actor.data.class === "string" ? actor.data.class : "Fighter";
  const level = option.nextValue;
  const classes = [{ className, level }];
  const subclasses = dnd5eSrdResolveAdvancementSubclasses(actor, classes, className, choices);
  const selectedSubclass = subclasses[className] ? dnd5eSrdSubclassOptionForActor(actor, className, subclasses[className]!) : undefined;
  const hitDieSize = dnd5eSrdClassHitDieSize(className, actor);
  const hpGain = dnd5eSrdAdvancementHitPointGain(actor, className, choices);
  const hp = normalizePool(actor.data.hp, 1);
  const hitDice = recordValue(actor.data.hitDice);
  const nextHitDice = {
    current: numericValue(hitDice.current, numericValue(hitDice.max, Math.max(1, level - 1))) + 1,
    max: numericValue(hitDice.max, Math.max(1, level - 1)) + 1,
    size: stringValue(hitDice.size) ?? hitDieSize
  };
  const attributes = { ...((actor.data.attributes as Record<string, number> | undefined) ?? {}) };
  const combinedFeatures = dnd5eSrdCombinedClassFeatures(actor, normalizeStringArray(actor.data.features), classes, subclasses);
  const baseData = {
    ...actor.data,
    level,
    classes,
    subclasses,
    ...(selectedSubclass ? { subclass: selectedSubclass.name } : {}),
    hp: { current: hp.current + hpGain, max: hp.max + hpGain },
    hitDice: nextHitDice,
    attributes,
    proficiencyBonus: Math.max(2, 2 + Math.floor((level - 1) / 4)),
    features: combinedFeatures
  };
  const advanced: Record<string, unknown> = {
    ...baseData,
    ruleset: DND_5E_SRD_VERSION,
    features: combinedFeatures,
    combat: dnd5eSrdApplyClassCombat(recordValue(actor.data.combat), className, level, actor.data.speed),
    resources: dnd5eSrdClassAdvancementProfile(actor, className)?.custom
      ? normalizeResourcePools(actor.data.resources)
      : normalizeDnd5eSrdResources(actor.data.resources, className, level, baseData, { raiseMaxToDefault: true }),
    spellSlots: dnd5eSrdAdvancementSpellSlots(actor, classes, className, level)
  };
  if (dnd5eSrdHasDwarvenToughnessData(actor.data)) dnd5eSrdApplyDwarvenToughness(advanced, 1);
  if (choices.weaponMasteryChoices !== undefined || "weaponMasteries" in actor.data || "weaponMasteriesByClass" in actor.data) {
    return applyDnd5eSrdWeaponMasteryAdvancement({ ...actor, data: advanced }, className, level, choices.weaponMasteryChoices);
  }
  return advanced;
}

export function applyGenericFantasyRest(actor: Actor, restType: SystemRestType): SystemRestResult {
  const hp = normalizePool(actor.data.hp, 1);
  const hitDiceRecord = recordValue(actor.data.hitDice);
  const hitDice = normalizePool(actor.data.hitDice, numericValue(actor.data.level, 1));
  const hitDieSize = stringValue(hitDiceRecord.size) ?? "d8";
  const resources = recoverResourcePools(actor.data.resources, restType);
  const spellSlots = restType === "long" ? recoverResourcePools(actor.data.spellSlots, "long") : { value: normalizeResourcePools(actor.data.spellSlots), recovered: {} };
  const recovered: Record<string, unknown> = {};
  let nextHp = hp;
  let nextHitDice = { ...hitDice, size: hitDieSize };
  if (restType === "short" && hp.current < hp.max && hitDice.current > 0) {
    const healAmount = Math.min(hp.max - hp.current, Math.max(1, averageHitDie(hitDieSize) + genericFantasyAttributeModifier(actor, "constitution")));
    nextHp = { ...hp, current: hp.current + healAmount };
    nextHitDice = { ...nextHitDice, current: hitDice.current - 1 };
    recovered.hp = healAmount;
    recovered.hitDiceSpent = 1;
  }
  if (restType === "long") {
    nextHp = { ...hp, current: hp.max };
    nextHitDice = { ...nextHitDice, current: Math.min(hitDice.max, hitDice.current + Math.max(1, Math.ceil(hitDice.max / 2))) };
    recovered.hp = Math.max(0, nextHp.current - hp.current);
    recovered.hitDiceRecovered = nextHitDice.current - hitDice.current;
  }
  const conditionUpdate = conditionsAfterRest(actor, genericFantasyCompendiumEntry, restType);
  const data = {
    ...actor.data,
    hp: nextHp,
    hitDice: nextHitDice,
    resources: resources.value,
    spellSlots: spellSlots.value,
    conditions: conditionUpdate.conditions
  };
  return {
    systemId: "generic-fantasy",
    actorId: actor.id,
    restType,
    summary: `${actor.name} completed a ${restType} rest`,
    recovered: { ...recovered, resources: resources.recovered, spellSlots: spellSlots.recovered },
    removedConditions: conditionUpdate.removed,
    data
  };
}

function dnd5eSrdApplyRestHitDice(
  actor: Actor,
  data: Record<string, unknown>,
  restType: SystemRestType,
  options: SystemRestOptions
): { data: Record<string, unknown>; recovered: Record<string, unknown> } {
  const classes = dnd5eSrdActorClassLevels(actor);
  const primaryClassName = dnd5eSrdPrimaryClassForHitDice(actor, classes);
  const aggregate = normalizePool(actor.data.hitDice, Math.max(1, numericValue(actor.data.level, 1)));
  const aggregateRecord = recordValue(actor.data.hitDice);
  const pools = classes.length > 1
    ? dnd5eSrdHitDicePoolsForClasses(actor, classes).map((pool) => ({ ...pool }))
    : [{
        className: primaryClassName,
        size: stringValue(aggregateRecord.size) ?? dnd5eSrdClassHitDieSize(primaryClassName, actor),
        current: aggregate.current,
        max: aggregate.max
      }];
  const hp = normalizePool(actor.data.hp, 1);
  let currentHp = restType === "long" ? hp.max : hp.current;
  const recovered: Record<string, unknown> = {};

  if (restType === "short") {
    const constitutionModifier = genericFantasyAttributeModifier(actor, "constitution");
    const spent: Array<{ className: string; size: string; roll: number; modifier: number; healed: number }> = [];
    for (const selection of options.hitDice ?? []) {
      if (currentHp >= hp.max) break;
      const selectedClassName = selection.className ?? (classes.length <= 1 ? primaryClassName : undefined);
      if (!selectedClassName) throw new Error("A className is required when spending a multiclass Hit Point Die");
      const pool = pools.find((candidate) => candidate.className.toLowerCase() === selectedClassName.toLowerCase());
      if (!pool) throw new Error(`No Hit Point Dice pool exists for ${selectedClassName}`);
      if (pool.current <= 0) throw new Error(`${pool.className} has no Hit Point Dice remaining`);
      const faces = dnd5eSrdHitDieFaces(pool.size);
      if (!Number.isInteger(selection.roll) || selection.roll < 1 || selection.roll > faces) {
        throw new Error(`${pool.className} ${pool.size} result must be a whole number from 1 to ${faces}`);
      }
      pool.current -= 1;
      const healed = Math.min(hp.max - currentHp, Math.max(0, selection.roll + constitutionModifier));
      currentHp += healed;
      spent.push({ className: pool.className, size: pool.size, roll: selection.roll, modifier: constitutionModifier, healed });
    }
    if (spent.length > 0) {
      recovered.hp = currentHp - hp.current;
      recovered.hitDiceSpent = spent.length;
      recovered.hitDice = spent;
    }
  } else {
    const beforeCurrent = pools.reduce((sum, pool) => sum + pool.current, 0);
    for (const pool of pools) pool.current = pool.max;
    recovered.hp = Math.max(0, currentHp - hp.current);
    recovered.hitDiceRecovered = pools.reduce((sum, pool) => sum + pool.current, 0) - beforeCurrent;
  }

  const nextHitDice = classes.length > 1
    ? dnd5eSrdAggregateHitDiceFromPools(actor, pools, primaryClassName)
    : { current: pools[0]!.current, max: pools[0]!.max, size: pools[0]!.size };
  return {
    data: {
      ...data,
      hp: { ...recordValue(actor.data.hp), current: currentHp, max: hp.max },
      hitDice: { ...aggregateRecord, ...nextHitDice },
      ...(classes.length > 1 ? { hitDicePools: pools } : {})
    },
    recovered
  };
}

function dnd5eSrdApplyLongRestStateRecovery(actor: Actor, dataInput: Record<string, unknown>): {
  data: Record<string, unknown>;
  recovered: Record<string, unknown>;
  removedConditions: AppliedCondition[];
} {
  let data = cloneJsonRecord(dataInput);
  const recovered: Record<string, unknown> = {};
  const removedConditions: AppliedCondition[] = [];
  const temporaryHitPoints = dnd5eSrdTemporaryHitPoints(data);
  if (temporaryHitPoints.current > 0) {
    data[temporaryHitPoints.key] = temporaryHitPoints.record ? { ...temporaryHitPoints.record, current: 0 } : 0;
    recovered.temporaryHitPointsCleared = temporaryHitPoints.current;
  }

  const conditions = normalizeConditionRecords(data.conditions);
  const exhaustion = conditions.find((condition) => condition.id === "exhaustion");
  if (exhaustion) {
    const before = clampInteger(exhaustion.level, 1, 6, 1);
    if (before <= 1) {
      data.conditions = conditions.filter((condition) => condition !== exhaustion);
      removedConditions.push({ id: "exhaustion", name: "Exhaustion", summary: dnd5eSrdCompendiumEntry("exhaustion")?.summary ?? "", appliedAt: exhaustion.appliedAt, level: before });
    } else {
      exhaustion.level = before - 1;
      data.conditions = conditions;
    }
    recovered.exhaustionReducedBy = 1;
  }

  const hp = recordValue(data.hp);
  const hpMaxReduction = Math.max(0, Math.floor(numericValue(hp.maxReduction, numericValue(data.hitPointMaximumReduction, 0))));
  const unreducedMax = numericValue(hp.unreducedMax, numericValue(hp.baseMax, Number.NaN));
  if (hpMaxReduction > 0 || Number.isFinite(unreducedMax)) {
    const currentMax = Math.max(1, Math.floor(numericValue(hp.max, 1)));
    const restoredMax = Number.isFinite(unreducedMax) ? Math.max(currentMax, Math.floor(unreducedMax)) : currentMax + hpMaxReduction;
    // A Long Rest restores the reduced maximum before completing its full-HP
    // recovery. Filling only to the temporary maximum leaves the creature
    // incorrectly wounded after that maximum is restored.
    data.hp = { ...hp, max: restoredMax, current: restoredMax, maxReduction: 0 };
    delete data.hitPointMaximumReduction;
    recovered.hitPointMaximumRestored = Math.max(0, restoredMax - currentMax);
  }

  const abilityReductions = recordValue(data.abilityScoreReductions);
  if (Object.keys(abilityReductions).length > 0) {
    const attributes = { ...recordValue(data.attributes) };
    const restored: Record<string, number> = {};
    for (const ability of dnd5eSrdAbilityNames) {
      const reduction = Math.max(0, Math.floor(numericValue(abilityReductions[ability], 0)));
      if (reduction <= 0) continue;
      attributes[ability] = Math.min(30, numericValue(attributes[ability], 10) + reduction);
      restored[ability] = reduction;
    }
    if (Object.keys(restored).length > 0) {
      data.attributes = attributes;
      data.abilityScoreReductions = {};
      recovered.abilityScoresRestored = restored;
    }
  }

  const rules = dnd5eSrdRulesEngineState(data);
  const activeEffects = Array.isArray(rules.activeEffects) ? rules.activeEffects.map((effect) => cloneJsonRecord(recordValue(effect))) : [];
  const remainingEffects = activeEffects.filter((effect) => effect.endsOnLongRest !== true && stringValue(effect.recovery)?.toLowerCase() !== "long rest");
  if (remainingEffects.length !== activeEffects.length) {
    rules.activeEffects = remainingEffects;
    data = dnd5eSrdDataWithRulesEngineState(data, rules);
    recovered.effectsEnded = activeEffects.length - remainingEffects.length;
  }

  return { data, recovered, removedConditions };
}

export function applyDnd5eSrdRest(actor: Actor, restType: SystemRestType, options: SystemRestOptions = {}): SystemRestResult {
  if (dnd5eSrdActorIsDead(actor)) throw new Error("A dead creature cannot start or finish a Short or Long Rest");
  const hpBeforeRest = normalizePool(actor.data.hp, 1);
  if (hpBeforeRest.current <= 0) throw new Error("A creature at 0 Hit Points cannot start or finish a Short or Long Rest");
  const rest = applyGenericFantasyRest(actor, restType);
  const restHitDice = dnd5eSrdApplyRestHitDice(actor, rest.data, restType, options);
  const { hp: _genericHp, hitDiceSpent: _genericHitDiceSpent, hitDiceRecovered: _genericHitDiceRecovered, ...restRecovered } = rest.recovered;
  const className = stringValue(actor.data.class) || "";
  const level = numericValue(actor.data.level, 1);
  const classes = dnd5eSrdActorClassLevels(actor);
  const multiclass = classes.length > 1;
  const warlockLevel = classes.find((entry) => entry.className === "Warlock")?.level ?? 0;
  const dataWithDefaults = {
    ...restHitDice.data,
    resources: multiclass
      ? dnd5eSrdCombinedClassResources(restHitDice.data.resources, classes, restHitDice.data, Math.floor(level), { raiseMaxToDefault: true })
      : normalizeDnd5eSrdResources(restHitDice.data.resources, className, level, actor.data, { raiseMaxToDefault: true }),
    spellSlots: multiclass
      ? normalizeExactResourcePools(restHitDice.data.spellSlots, dnd5eSrdMulticlassSpellSlots(classes, actor), { raiseMaxToDefault: true })
      : normalizeDnd5eSrdSpellSlots(restHitDice.data.spellSlots, className, level, { raiseMaxToDefault: true }),
    ...(multiclass && warlockLevel > 0
      ? { pactSlots: normalizeExactResourcePools(restHitDice.data.pactSlots, defaultDnd5eSrdWarlockPactMagicSlots(warlockLevel), { raiseMaxToDefault: true }) }
      : {})
  };
  const dataAfterRestLimits = restType === "short" ? dnd5eSrdApplyShortRestResourceLimits(actor, dataWithDefaults) : dnd5eSrdApplyLongRestResourceLimits(actor, dataWithDefaults);
  const pactMagic = dnd5eSrdApplyPactMagicRecovery(actor, dataAfterRestLimits, restType);
  const arcaneRecovery = dnd5eSrdApplyArcaneRecovery(actor, pactMagic.data, restType, options);
  const sorcerousRestoration = dnd5eSrdApplySorcerousRestoration(actor, arcaneRecovery.data, restType);
  const humanResourceful = dnd5eSrdApplyHumanResourceful(actor, sorcerousRestoration.data, restType);
  const longRestState = restType === "long"
    ? dnd5eSrdApplyLongRestStateRecovery(actor, humanResourceful.data)
    : { data: humanResourceful.data, recovered: {}, removedConditions: [] as AppliedCondition[] };
  const rechargeRecovery = dnd5eSrdRecoverRechargeState(longRestState.data, restType);
  const rageEnd = endDnd5eSrdRage(rechargeRecovery.data, "rest");
  const finalData = rageEnd.data;
  const recovered = dnd5eSrdRestRecovered(
    actor,
    finalData,
    {
      ...restRecovered,
      ...restHitDice.recovered,
      ...(pactMagic.recovered ?? {}),
      ...(arcaneRecovery.recovered ?? {}),
      ...(sorcerousRestoration.recovered ?? {}),
      ...(humanResourceful.recovered ?? {}),
      ...longRestState.recovered,
      ...(rageEnd.ended ? { rageEnded: true } : {}),
      ...(rechargeRecovery.recoveredActionIds.length > 0 ? { rechargedActions: rechargeRecovery.recoveredActionIds } : {})
    }
  );
  return {
    ...rest,
    systemId: DND_5E_SRD_SYSTEM_ID,
    summary: `${actor.name} completed a ${restType} rest using ${DND_5E_SRD_VERSION}`,
    recovered,
    removedConditions: [...rest.removedConditions, ...longRestState.removedConditions],
    data: finalData
  };
}

function fantasySheet(actor: Actor, items: Item[], fields: Pick<GenericFantasySheet, "data" | "quickRolls" | "conditions">): GenericFantasySheet {
  const inventory: Item[] = [];
  const spells: Item[] = [];
  for (const item of items) {
    if (item.actorId !== actor.id) continue;
    if (item.type === "spell") spells.push(item);
    else inventory.push(item);
  }
  return { actorId: actor.id, summary: summarizeActor(actor), ...fields, inventory, spells };
}

export function genericFantasySheet(actor: Actor, items: Item[] = []): GenericFantasySheet {
  return fantasySheet(actor, items, {
    data: actor.data,
    quickRolls: genericFantasyQuickRolls(actor, items),
    conditions: genericFantasyActorConditions(actor)
  });
}

export function dnd5eSrdSheet(actor: Actor, items: Item[] = []): GenericFantasySheet {
  const armorClassDetails = dnd5eSrdArmorClass(actor, items);
  const armorClassData = dnd5eSrdArmorClassSheetData(actor, armorClassDetails);
  const speedDetails = dnd5eSrdSpeed(actor, items);
  const hitDicePools = dnd5eSrdHitDicePools(actor);
  const hitDicePoolSummary = hitDicePools.length > 0 ? hitDicePools.map((pool) => `${pool.max}${pool.size}`).join(" + ") : undefined;
  return fantasySheet(actor, items, {
    data: { ...actor.data, ...armorClassData, effectiveSpeed: speedDetails.value, speedDetails, ...(hitDicePoolSummary ? { hitDicePoolSummary } : {}) },
    quickRolls: dnd5eSrdQuickRolls(actor, items),
    conditions: dnd5eSrdActorConditions(actor)
  });
}

export function dnd5eSrdCalculationExplanation(actor: Actor, items: Item[] = []): ActorCalculationExplanation {
  const actorItems = items
    .filter((item) => itemBelongsToActor(actor, item) && item.campaignId === actor.campaignId && item.systemId === actor.systemId)
    .sort((left, right) => left.id.localeCompare(right.id));
  const itemById = new Map(actorItems.map((item) => [item.id, item]));
  const actorSource: CalculationSource = { kind: "actor", id: actor.id, name: actor.name };
  const monsterStatBlock = recordValue(recordValue(actor.data.monster).statBlock);
  const monsterStatBlockVersion = stringValue(monsterStatBlock.source) ?? stringValue(actor.data.ruleset);
  const monsterStatBlockSource: CalculationSource = {
    kind: "actor",
    id: actor.id,
    name: `${actor.name} stat block`,
    ...(monsterStatBlockVersion ? { version: monsterStatBlockVersion } : {})
  };
  const systemSource: CalculationSource = {
    kind: "system",
    id: DND_5E_SRD_SYSTEM_ID,
    name: "D&D 5.5e SRD",
    version: DND_5E_SRD_COMPENDIUM_PROVENANCE.systemVersion,
    url: DND_5E_SRD_COMPENDIUM_PROVENANCE.license.url
  };
  const className = stringValue(actor.data.class);
  const classSource: CalculationSource = className
    ? { kind: "class", id: slugId(className), name: className, version: DND_5E_SRD_VERSION }
    : systemSource;
  const itemSource = (itemId: string): CalculationSource => {
    const item = itemById.get(itemId);
    if (!item) return systemSource;
    const provenance = recordValue(item.data.compendiumProvenance);
    const license = recordValue(provenance.license);
    return {
      kind: "item",
      id: item.id,
      name: item.name,
      ...(stringValue(provenance.contentVersion) ? { version: stringValue(provenance.contentVersion) } : {}),
      ...(stringValue(license.url) ? { url: stringValue(license.url) } : {})
    };
  };
  const featureSource = (name: string): CalculationSource => ({ kind: "feature", id: slugId(name), name, version: DND_5E_SRD_VERSION });
  const conditionSource = (conditionId: string): CalculationSource => ({
    kind: "condition",
    id: conditionId,
    name: dnd5eSrdCompendiumEntry(conditionId)?.name ?? titleCaseWords(conditionId),
    version: DND_5E_SRD_VERSION
  });
  const rollModeSource = (automation: Dnd5eSrdD20Automation): CalculationSource => {
    const metadata = recordValue(automation.metadata);
    const feature = stringValue(metadata.feature);
    if (feature) return featureSource(feature);
    const conditionId = normalizeStringArray(metadata.conditionSources)[0];
    return conditionId ? conditionSource(conditionId) : systemSource;
  };
  const d20Term = (automation: Dnd5eSrdD20Automation): CalculationTerm => ({
    label: "d20 roll mode",
    formula: automation.d20,
    source: rollModeSource(automation)
  });
  const adjustmentTerm = (automation: Dnd5eSrdD20Automation): CalculationTerm[] => automation.modifier === 0
    ? []
    : [{ label: "Condition adjustment", signedValue: automation.modifier, source: conditionSource("exhaustion") }];
  const activeNumericItemTerms = (itemIds: string[], key: string, label: string): CalculationTerm[] => itemIds.flatMap((itemId) => {
    const item = itemById.get(itemId);
    const value = numericValue(recordValue(item?.data)[key], Number.NaN);
    return Number.isFinite(value) ? [{ label: `${label}: ${item?.name ?? itemId}`, signedValue: value, source: itemSource(itemId) }] : [];
  });

  const attributes = recordValue(actor.data.attributes);
  const abilities = dnd5eSrdAbilityKeys().map((ability) => ({
    id: ability,
    label: titleCaseWords(ability),
    score: numericValue(attributes[ability], 10),
    modifier: genericFantasyAttributeModifier(actor, ability),
    actorSource,
    systemSource
  }));

  const level = dnd5eSrdCharacterLevel(actor);
  const defaultProficiency = 2 + Math.floor((level - 1) / 4);
  const proficiency = dnd5eSrdProficiencyBonus(actor);
  const explicitProficiency = typeof actor.data.proficiencyBonus === "number" && Number.isFinite(actor.data.proficiencyBonus);
  const storedProficiency = explicitProficiency ? actor.data.proficiencyBonus as number : undefined;
  const proficiencyFlags: Dnd5eSrdCalculationFlagInput = explicitProficiency
    ? {
        override: true,
        reasons: [storedProficiency === proficiency
          ? `Stored proficiency bonus ${storedProficiency} overrides the level-${level} SRD value of ${defaultProficiency}.`
          : `Stored proficiency bonus ${storedProficiency} is normalized by the authoritative helper to ${proficiency}; the level-${level} SRD value is ${defaultProficiency}.`]
      }
    : {};
  const proficiencyInput: Dnd5eSrdScalarCalculationInput = {
    id: "proficiency-bonus",
    label: "Proficiency bonus",
    result: proficiency,
    terms: explicitProficiency
      ? [{ label: "Stored proficiency bonus (normalized)", signedValue: proficiency, source: { kind: "override", id: actor.id, name: actor.name } }]
      : [
          { label: "Base proficiency", signedValue: 2, source: systemSource },
          { label: `Level ${level} scaling`, signedValue: proficiency - 2, source: classSource }
        ],
    flags: proficiencyFlags
  };

  const armor = dnd5eSrdArmorClass(actor, actorItems);
  const storedArmorClass = classifyDnd5eSrdStoredArmorClass(actor, armor.value);
  const armorClassReview = dnd5eSrdArmorClassReview(actor.data);
  const exactMonsterArmorClass = storedArmorClass.kind === "monster-exact" ? storedArmorClass.storedValue : undefined;
  const armorResult = exactMonsterArmorClass ?? armor.value;
  const armorBonus = numericValue(armor.armorClassBonus, 0);
  const armorSource = armor.armorItemId
    ? itemSource(armor.armorItemId)
    : armor.armorName === "Unarmored Defense"
      ? classSource
      : armor.armorName === "Draconic Resilience"
        ? featureSource(armor.armorName)
        : systemSource;
  const shieldIds = [...armor.shieldItemIds].sort((left, right) => left.localeCompare(right));
  const extraArmorContribution = armor.value - armor.base - armor.dexModifier - armor.shieldBonus - armorBonus;
  const armorTerms: CalculationTerm[] = exactMonsterArmorClass !== undefined
    ? [{ label: "Monster stat-block Armor Class", signedValue: armorResult, source: monsterStatBlockSource }]
    : [
        { label: armor.armorName, signedValue: armor.base, source: armorSource },
        { label: "Dexterity modifier", signedValue: armor.dexModifier, source: actorSource },
        ...(extraArmorContribution !== 0 ? [{ label: `${armor.armorName} ability contribution`, signedValue: extraArmorContribution, source: armorSource }] : []),
        ...(armor.shieldBonus !== 0 ? [{ label: `Shield: ${itemById.get(shieldIds[0] ?? "")?.name ?? "equipped shield"}`, signedValue: armor.shieldBonus, source: shieldIds[0] ? itemSource(shieldIds[0]) : systemSource }] : []),
        ...activeNumericItemTerms(armor.armorClassBonusItemIds ?? [], "armorClassBonus", "Armor class bonus")
      ];
  const legacyReviewReason = storedArmorClass.kind === "requires-review"
    ? storedArmorClass.reason
    : armorClassReview
      ? armorClassReview.reason
      : undefined;
  const armorFlags: Dnd5eSrdCalculationFlagInput = legacyReviewReason
    ? { ambiguous: true, manual: true, reasons: [legacyReviewReason] }
    : shieldIds.length > 1
      ? { ambiguous: true, reasons: ["Multiple equipped shields provide the same highest bonus; only one shield bonus is applied."] }
      : {};
  const armorInput: Dnd5eSrdScalarCalculationInput = {
    id: "armor-class",
    label: "Armor class",
    result: armorResult,
    terms: armorTerms,
    flags: armorFlags
  };

  const hp = recordValue(actor.data.hp);
  const hpValue = (key: "max" | "current"): Dnd5eSrdScalarCalculationInput => {
    const value = typeof hp[key] === "number" && Number.isFinite(hp[key]) ? Math.floor(hp[key] as number) : undefined;
    return {
      id: `hit-points-${key === "max" ? "maximum" : "current"}`,
      label: key === "max" ? "Maximum hit points" : "Current hit points",
      result: value ?? "Unavailable",
      terms: value === undefined
        ? [{ label: "Stored hit point value", formula: "not recorded", source: actorSource }]
        : [{ label: "Stored hit point value", signedValue: value, source: actorSource }],
      flags: value === undefined
        ? { manual: true, unsupported: true, reasons: [`Actor data does not contain a finite hp.${key} value.`] }
        : {}
    };
  };
  const temporaryHp = dnd5eSrdTemporaryHitPoints(actor.data);
  const temporaryHpInput: Dnd5eSrdScalarCalculationInput = {
    id: "hit-points-temporary",
    label: "Temporary hit points",
    result: temporaryHp.current,
    terms: [{ label: `Stored ${temporaryHp.key}`, signedValue: temporaryHp.current, source: actorSource }]
  };

  const initiativeAutomation = dnd5eSrdD20Automation(actor, "initiative", "dexterity");
  const initiativeRoll = dnd5eSrdInitiativeRoll(actor);
  const statBlockInitiative = dnd5eSrdExactMonsterInitiativeBonus(actor);
  const remarkableInitiative = dnd5eSrdHasChampionRemarkableAthlete(actor)
    ? dnd5eSrdFeatureAdvantageRoll(initiativeAutomation, "Remarkable Athlete")
    : initiativeAutomation;
  const initiativeTerms: CalculationTerm[] = [
    d20Term(remarkableInitiative),
    statBlockInitiative !== undefined
      ? { label: "Monster stat-block initiative bonus", signedValue: statBlockInitiative, source: monsterStatBlockSource }
      : { label: "Dexterity modifier", signedValue: genericFantasyAttributeModifier(actor, "dexterity"), source: actorSource },
    ...adjustmentTerm(remarkableInitiative)
  ];
  const storedInitiative = typeof actor.data.initiative === "number" && Number.isFinite(actor.data.initiative) ? actor.data.initiative : undefined;
  const initiativeFlags: Dnd5eSrdCalculationFlagInput = statBlockInitiative !== undefined
    ? storedInitiative !== undefined && storedInitiative !== statBlockInitiative
      ? { ambiguous: true, reasons: [`Stored initiative ${storedInitiative} differs from the authoritative stat-block bonus ${statBlockInitiative}; the stat-block value is used.`] }
      : {}
    : storedInitiative !== undefined
      ? { unsupported: true, ambiguous: true, reasons: [`Stored initiative ${storedInitiative} is preserved, but session rolls use the authoritative formula shown here.`] }
      : {};
  const initiativeInput: Dnd5eSrdRollCalculationInput = {
    id: "initiative",
    label: "Initiative",
    result: initiativeRoll.formula,
    formula: initiativeRoll.formula,
    terms: initiativeTerms,
    flags: initiativeFlags
  };

  const savingThrows: Dnd5eSrdRollCalculationInput[] = dnd5eSrdAbilityKeys().map((ability) => {
    const automation = dnd5eSrdD20Automation(actor, "saving-throw", ability, dnd5eSrdSaveFeatureAdvantageSources(actor, ability));
    const roll = dnd5eSrdSavingThrow(actor, ability, actorItems);
    const abilityBonus = genericFantasyAttributeModifier(actor, ability);
    const saveProficiency = dnd5eSrdSaveProficiencies(actor).includes(ability) ? proficiency : 0;
    const statBlockBonus = dnd5eSrdExactMonsterSaveBonus(actor, ability);
    const itemBonus = dnd5eSrdEquippedItemNumericBonus(actor, actorItems, "savingThrowBonus");
    const blessed = dnd5eSrdActorConditions(actor).some((condition) => condition.id === "blessed");
    const terms: CalculationTerm[] = automation.automaticFailure
      ? [{ label: "Automatic failure", formula: "0", source: rollModeSource(automation) }]
      : [
          d20Term(automation),
          ...(statBlockBonus !== undefined
            ? [{ label: `${titleCaseWords(ability)} stat-block save bonus`, signedValue: statBlockBonus, source: monsterStatBlockSource }]
            : [
                { label: `${titleCaseWords(ability)} modifier`, signedValue: abilityBonus, source: actorSource },
                ...(saveProficiency ? [{ label: "Save proficiency", signedValue: saveProficiency, source: classSource }] : [])
              ]),
          ...activeNumericItemTerms(itemBonus.itemIds, "savingThrowBonus", "Saving throw bonus"),
          ...adjustmentTerm(automation),
          ...(blessed ? [{ label: "Blessed", formula: "+1d4", source: conditionSource("blessed") }] : [])
        ];
    return {
      id: `saving-throw.${ability}`,
      label: `${titleCaseWords(ability)} saving throw`,
      result: roll.formula,
      formula: roll.formula,
      terms
    };
  });

  const skillCalculations = dnd5eSrdSkills().map((skill) => {
    const baseAutomation = dnd5eSrdD20Automation(actor, "skill-check", skill.ability);
    const automation = skill.id === "athletics" && dnd5eSrdHasChampionRemarkableAthlete(actor)
      ? dnd5eSrdFeatureAdvantageRoll(baseAutomation, "Remarkable Athlete")
      : baseAutomation;
    const abilityBonus = genericFantasyAttributeModifier(actor, skill.ability);
    const proficiencyMultiplier = dnd5eSrdSkillProficiencyMultiplier(actor, skill.id);
    const proficiencyContribution = proficiencyMultiplier * proficiency;
    const statBlockBonus = dnd5eSrdExactMonsterSkillBonus(actor, skill.id);
    const jackOfAllTrades = statBlockBonus === undefined && proficiencyMultiplier === 0 && dnd5eSrdHasJackOfAllTrades(actor) ? Math.floor(proficiency / 2) : 0;
    const numericModifier = (statBlockBonus ?? abilityBonus + proficiencyContribution + jackOfAllTrades) + automation.modifier;
    const roll = dnd5eSrdSkillCheck(actor, skill.id);
    const terms: CalculationTerm[] = [
      d20Term(automation),
      ...(statBlockBonus !== undefined
        ? [{ label: `${skill.label} stat-block skill bonus`, signedValue: statBlockBonus, source: monsterStatBlockSource }]
        : [
            { label: `${titleCaseWords(skill.ability)} modifier`, signedValue: abilityBonus, source: actorSource },
            ...(proficiencyContribution ? [{ label: proficiencyMultiplier === 2 ? "Expertise" : "Skill proficiency", signedValue: proficiencyContribution, source: classSource }] : []),
            ...(jackOfAllTrades ? [{ label: "Jack of All Trades", signedValue: jackOfAllTrades, source: featureSource("Jack of All Trades") }] : [])
          ]),
      ...adjustmentTerm(automation)
    ];
    return {
      skill,
      automation,
      numericModifier,
      input: {
        id: `skill.${skill.id}`,
        label: skill.label,
        result: roll.formula,
        formula: roll.formula,
        terms
      } satisfies Dnd5eSrdRollCalculationInput
    };
  });
  const perception = skillCalculations.find((entry) => entry.skill.id === "perception")!;
  const perceptionMode = stringValue(recordValue(perception.automation.metadata).conditionRollMode);
  const passivePerceptionInput: Dnd5eSrdScalarCalculationInput = {
    id: "passive-perception",
    label: "Passive Perception",
    result: 10 + perception.numericModifier,
    terms: [
      { label: "Passive base", signedValue: 10, source: systemSource },
      ...perception.input.terms.filter((term) => term.label !== "d20 roll mode")
    ],
    flags: perceptionMode
      ? { ambiguous: true, reasons: [`Active Perception rolls currently use ${perceptionMode}; this passive score does not guess an additional roll-mode adjustment.`] }
      : {}
  };

  const speed = dnd5eSrdSpeed(actor, actorItems);
  const speedTerms: CalculationTerm[] = [
    { label: "Base speed", signedValue: speed.base, source: actorSource },
    ...(speed.classBonus ? [{ label: "Class movement", signedValue: speed.classBonus, source: featureSource(speed.classSources.join(" + ")) }] : []),
    ...(speed.armorPenalty ? [{ label: "Armor strength penalty", signedValue: speed.armorPenalty, source: armor.armorItemId ? itemSource(armor.armorItemId) : systemSource }] : []),
    ...(speed.conditionPenalty ? [{ label: "Exhaustion penalty", signedValue: speed.conditionPenalty, source: conditionSource("exhaustion") }] : []),
    ...(speed.weaponMasteryPenalty ? [{ label: "Slow Weapon Mastery", signedValue: speed.weaponMasteryPenalty, source: featureSource("Weapon Mastery: Slow") }] : []),
    ...(speed.conditionMultiplier !== 1 ? [{ label: "Condition multiplier", formula: `× ${speed.conditionMultiplier}`, source: conditionSource(speed.conditionSources[0] ?? "condition") }] : []),
    ...(speed.conditionSetTo !== undefined ? [{ label: "Condition maximum", formula: `min(result, ${speed.conditionSetTo} ft)`, source: conditionSource(speed.conditionSources[0] ?? "condition") }] : [])
  ];
  const speedInput: Dnd5eSrdScalarCalculationInput = {
    id: "speed",
    label: "Speed",
    result: speed.value,
    unit: "ft",
    terms: speedTerms
  };

  const classIsSpellcaster = typeof className === "string" && DND_5E_SRD_SPELLCASTER_CLASSES.has(className.toLowerCase());
  const spellcastingApplicable = classIsSpellcaster || actorItems.some((item) => item.type === "spell") || Object.keys(recordValue(actor.data.spellSlots)).length > 0 || Object.keys(recordValue(actor.data.spellcasting)).length > 0;
  const spellcastingAbility = dnd5eSrdPrimaryAbility(className ?? "");
  const spellAbilityBonus = genericFantasyAttributeModifier(actor, spellcastingAbility);
  const spellAttackItems = dnd5eSrdEquippedItemNumericBonus(actor, actorItems, "spellAttackBonus");
  const spellSaveUnsupportedItems = actorItems.filter((item) => dnd5eSrdItemModifiersAreActive(actor, item) && Number.isFinite(numericValue(recordValue(item.data).spellSaveDcBonus, Number.NaN)));
  const storedSpellSaveDc = typeof actor.data.spellSaveDc === "number" && Number.isFinite(actor.data.spellSaveDc) ? actor.data.spellSaveDc : undefined;
  const spellSaveFlags: Dnd5eSrdCalculationFlagInput = spellSaveUnsupportedItems.length > 0 || storedSpellSaveDc !== undefined
    ? {
        unsupported: true,
        ambiguous: true,
        reasons: [
          ...(storedSpellSaveDc !== undefined ? [`Stored spell save DC ${storedSpellSaveDc} is preserved but is not used by the current class-based action path.`] : []),
          ...(spellSaveUnsupportedItems.length > 0 ? [`Active item spell-save bonuses are preserved but are not applied by the current action path: ${spellSaveUnsupportedItems.map((item) => item.name).join(", ")}.`] : [])
        ]
      }
    : {};
  const spellcasting = spellcastingApplicable
    ? {
        saveDc: {
          id: "spell-save-dc",
          label: "Spell save DC",
          result: dnd5eSrdSpellSaveDc(actor, spellcastingAbility),
          terms: [
            { label: "SRD base", signedValue: 8, source: systemSource },
            { label: "Proficiency bonus", signedValue: proficiency, source: explicitProficiency ? actorSource : classSource },
            { label: `${titleCaseWords(spellcastingAbility)} modifier`, signedValue: spellAbilityBonus, source: actorSource }
          ],
          flags: spellSaveFlags
        } satisfies Dnd5eSrdScalarCalculationInput,
        attackBonus: {
          id: "spell-attack-bonus",
          label: "Spell attack bonus",
          result: proficiency + spellAbilityBonus + spellAttackItems.total,
          terms: [
            { label: "Proficiency bonus", signedValue: proficiency, source: explicitProficiency ? actorSource : classSource },
            { label: `${titleCaseWords(spellcastingAbility)} modifier`, signedValue: spellAbilityBonus, source: actorSource },
            ...activeNumericItemTerms(spellAttackItems.itemIds, "spellAttackBonus", "Spell attack bonus")
          ]
        } satisfies Dnd5eSrdScalarCalculationInput
      }
    : undefined;

  const coreRollIds = new Set([
    "initiative",
    ...dnd5eSrdAbilityKeys().flatMap((ability) => [`ability-${ability}`, `save-${ability}`]),
    ...dnd5eSrdSkills().map((skill) => `skill-${skill.id}`)
  ]);
  const actionRolls: Dnd5eSrdRollCalculationInput[] = dnd5eSrdQuickRolls(actor, actorItems)
    .filter((roll) => !coreRollIds.has(roll.id))
    .map((roll) => {
      const item = actorItems.find((candidate) => roll.id.startsWith(`item-${candidate.id}-`) || roll.id.startsWith(`spell-${candidate.id}-`));
      const source = item ? itemSource(item.id) : roll.id.startsWith("monster-") ? actorSource : featureSource(roll.label.replace(/ (Attack|Damage|Healing|Check|Effect)$/, ""));
      const manual = roll.formula === "0";
      return {
        id: `roll.${roll.id}`,
        label: roll.label,
        result: roll.formula,
        formula: roll.formula,
        terms: [{ label: "Authoritative action formula", formula: roll.formula, source }],
        flags: manual ? { manual: true, reasons: ["This action has no numeric roll formula and requires its feature/effect instructions to resolve."] } : {}
      };
    });

  return buildDnd5eSrdCalculationExplanation({
    actorId: actor.id,
    systemId: DND_5E_SRD_SYSTEM_ID,
    systemVersion: DND_5E_SRD_COMPENDIUM_PROVENANCE.systemVersion,
    rulesVersion: DND_5E_SRD_VERSION,
    sourceName: DND_5E_SRD_COMPENDIUM_PROVENANCE.sourceName,
    sourceVersion: DND_5E_SRD_COMPENDIUM_PROVENANCE.sourceVersion,
    license: DND_5E_SRD_COMPENDIUM_PROVENANCE.license,
    abilities,
    proficiency: proficiencyInput,
    armorClass: armorInput,
    hitPoints: { maximum: hpValue("max"), current: hpValue("current"), temporary: temporaryHpInput },
    initiative: initiativeInput,
    savingThrows,
    skills: skillCalculations.map((entry) => entry.input),
    passivePerception: passivePerceptionInput,
    speed: speedInput,
    ...(spellcasting ? { spellcasting } : {}),
    actionRolls
  });
}

export function genericFantasyActionFormula(actor: Actor, items: Item[] = [], rollId: string, options: SystemActionUseOptions = {}): string | undefined {
  const item = actionItemForRoll(actor, items, rollId, ["spell", "item"]);
  if (!item) return undefined;
  const data = recordValue(item.data);
  const prefix = item.type === "spell" ? "spell" : "item";
  if (rollId === `${prefix}-${item.id}-damage` && stringValue(data.damageFormula)) {
    return genericFantasyDamageFormula(actor, data, options.spellSlotLevel);
  }
  if (rollId === `${prefix}-${item.id}-secondary-damage` && stringValue(data.secondaryDamageFormula)) {
    return genericFantasyDamageFormula(actor, data, options.spellSlotLevel, "secondaryDamageFormula", "secondaryUpcastFormula");
  }
  if (rollId === `${prefix}-${item.id}-healing` && stringValue(data.healingFormula)) {
    return genericFantasyHealingFormula(actor, data, options.spellSlotLevel);
  }
  return genericFantasyActionRolls(actor, items).find((roll) => roll.id === rollId)?.formula;
}

export function dnd5eSrdActionFormula(actor: Actor, items: Item[] = [], rollId: string, options: SystemActionUseOptions = {}): string | undefined {
  const monkWeaponFormula = dnd5eSrdMonkWeaponDamageFormulaForRoll(actor, items, rollId);
  if (monkWeaponFormula) {
    const rageDamageBonus = dnd5eSrdRageDamageBonusForRoll(actor, items, rollId);
    return rageDamageBonus > 0 ? appendFormulaBonus(monkWeaponFormula, rageDamageBonus) : monkWeaponFormula;
  }
  if (rollId === DND_5E_SRD_UNARMED_STRIKE_ROLL_ID) return appendFormulaBonus(dnd5eSrdUnarmedStrike(actor).formula, dnd5eSrdRageDamageBonusForRoll(actor, items, rollId));
  if (rollId === DND_5E_SRD_SECOND_WIND_ROLL_ID) return dnd5eSrdSecondWindFormula(actor);
  if (rollId === DND_5E_SRD_ACTION_SURGE_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_TACTICAL_MIND_ROLL_ID) return "1d10";
  if (rollId === DND_5E_SRD_CHAMPION_CRITICAL_ROLL_ID || rollId === DND_5E_SRD_CHAMPION_REMARKABLE_ATHLETE_ROLL_ID || rollId === DND_5E_SRD_CHAMPION_HEROIC_WARRIOR_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_CHAMPION_SURVIVOR_ROLL_ID) return dnd5eSrdChampionSurvivorFormula(actor);
  if (rollId === DND_5E_SRD_RAGE_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_RAGE_DAMAGE_ROLL_ID) return String(dnd5eSrdRageDamageBonus(actor));
  if (rollId === DND_5E_SRD_RAGE_EXTEND_ROLL_ID || rollId === DND_5E_SRD_RAGE_END_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_RECKLESS_ATTACK_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_BERSERKER_FRENZY_ROLL_ID) return dnd5eSrdBerserkerFrenzyFormula(actor);
  if (
    rollId === DND_5E_SRD_BERSERKER_MINDLESS_RAGE_ROLL_ID ||
    rollId === DND_5E_SRD_BERSERKER_RETALIATION_ROLL_ID ||
    rollId === DND_5E_SRD_BERSERKER_INTIMIDATING_PRESENCE_ROLL_ID
  ) return "0";
  if (rollId === DND_5E_SRD_BARDIC_INSPIRATION_ROLL_ID) return dnd5eSrdBardicInspirationFormula(actor);
  if (rollId === DND_5E_SRD_FONT_OF_INSPIRATION_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_LORE_CUTTING_WORDS_ROLL_ID || rollId === DND_5E_SRD_LORE_PEERLESS_SKILL_ROLL_ID) return dnd5eSrdBardicInspirationFormula(actor);
  if (rollId === DND_5E_SRD_LORE_MAGICAL_DISCOVERIES_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_LAY_ON_HANDS_ROLL_ID) return dnd5eSrdLayOnHandsFormula(actor, options.resourceAmount);
  if (rollId === DND_5E_SRD_DIVINE_SMITE_ROLL_ID) return dnd5eSrdDivineSmiteFormula(actor, options.useFreeResource ? 1 : options.spellSlotLevel);
  if (rollId === DND_5E_SRD_FAITHFUL_STEED_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_DEVOTION_HOLY_NIMBUS_ROLL_ID) return dnd5eSrdDevotionHolyNimbusFormula(actor);
  if (rollId === DND_5E_SRD_DEVOTION_SACRED_WEAPON_ROLL_ID || rollId === DND_5E_SRD_DEVOTION_AURA_ROLL_ID || rollId === DND_5E_SRD_DEVOTION_SMITE_PROTECTION_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_HUNTERS_MARK_DAMAGE_ROLL_ID) return dnd5eSrdHuntersMarkFormula(actor);
  if (rollId === DND_5E_SRD_HUNTER_PREY_ROLL_ID) return "1d8";
  if (rollId === DND_5E_SRD_HUNTER_SUPERIOR_PREY_ROLL_ID) return dnd5eSrdHuntersMarkFormula(actor);
  if (rollId === DND_5E_SRD_HUNTER_LORE_ROLL_ID || rollId === DND_5E_SRD_HUNTER_DEFENSIVE_TACTICS_ROLL_ID || rollId === DND_5E_SRD_HUNTER_SUPERIOR_DEFENSE_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_MARTIAL_ARTS_DAMAGE_ROLL_ID) return dnd5eSrdMartialArtsFormula(actor);
  if (rollId === DND_5E_SRD_FLURRY_OF_BLOWS_ROLL_ID || rollId === DND_5E_SRD_PATIENT_DEFENSE_ROLL_ID || rollId === DND_5E_SRD_STEP_OF_THE_WIND_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_UNCANNY_METABOLISM_ROLL_ID) return dnd5eSrdUncannyMetabolismFormula(actor);
  if (rollId === DND_5E_SRD_DEFLECT_ATTACKS_DAMAGE_ROLL_ID) return dnd5eSrdDeflectAttacksDamageFormula(actor);
  if (rollId === DND_5E_SRD_STUNNING_STRIKE_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_OPEN_HAND_TECHNIQUE_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_OPEN_HAND_WHOLENESS_ROLL_ID) return dnd5eSrdOpenHandWholenessFormula(actor);
  if (rollId === DND_5E_SRD_OPEN_HAND_FLEET_STEP_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_OPEN_HAND_QUIVERING_PALM_ROLL_ID) return "10d12";
  if (
    rollId === DND_5E_SRD_INNATE_SORCERY_ROLL_ID ||
    rollId === DND_5E_SRD_CONVERT_SPELL_SLOT_ROLL_ID ||
    rollId === DND_5E_SRD_CREATE_SPELL_SLOT_ROLL_ID ||
    rollId === DND_5E_SRD_METAMAGIC_EMPOWERED_ROLL_ID ||
    rollId === DND_5E_SRD_METAMAGIC_QUICKENED_ROLL_ID
  )
    return "0";
  if (rollId === DND_5E_SRD_DRACONIC_RESILIENCE_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_DRACONIC_ELEMENTAL_AFFINITY_ROLL_ID) return String(genericFantasyAttributeModifier(actor, "charisma"));
  if (rollId === DND_5E_SRD_DRACONIC_WINGS_ROLL_ID || rollId === DND_5E_SRD_DRACONIC_COMPANION_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_EVOKER_EMPOWERED_EVOCATION_ROLL_ID) return dnd5eSrdEvokerEmpoweredEvocationFormula(actor);
  if (rollId === DND_5E_SRD_EVOKER_POTENT_CANTRIP_ROLL_ID || rollId === DND_5E_SRD_EVOKER_SCULPT_SPELLS_ROLL_ID || rollId === DND_5E_SRD_EVOKER_OVERCHANNEL_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_ELDRITCH_INVOCATIONS_ROLL_ID || rollId === DND_5E_SRD_MAGICAL_CUNNING_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_FIEND_DARK_BLESSING_ROLL_ID) return dnd5eSrdFiendDarkBlessingFormula(actor);
  if (rollId === DND_5E_SRD_FIEND_DARK_LUCK_ROLL_ID) return "1d10";
  if (rollId === DND_5E_SRD_FIEND_RESILIENCE_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_FIEND_HURL_THROUGH_HELL_ROLL_ID) return "8d10";
  if (
    rollId === DND_5E_SRD_WILD_SHAPE_ROLL_ID ||
    rollId === DND_5E_SRD_WILD_COMPANION_ROLL_ID ||
    rollId === DND_5E_SRD_WILD_RESURGENCE_WILD_SHAPE_ROLL_ID ||
    rollId === DND_5E_SRD_WILD_RESURGENCE_SPELL_SLOT_ROLL_ID
  ) return "0";
  if (rollId === DND_5E_SRD_MOON_LUNAR_FORM_ROLL_ID) return "2d10";
  if (rollId === DND_5E_SRD_MOON_CIRCLE_FORMS_ROLL_ID || rollId === DND_5E_SRD_MOON_IMPROVED_CIRCLE_FORMS_ROLL_ID || rollId === DND_5E_SRD_MOON_MOONLIGHT_STEP_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_DIVINE_SPARK_HEALING_ROLL_ID || rollId === DND_5E_SRD_DIVINE_SPARK_DAMAGE_ROLL_ID) return dnd5eSrdDivineSparkFormula(actor);
  if (rollId === DND_5E_SRD_TURN_UNDEAD_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_SEAR_UNDEAD_DAMAGE_ROLL_ID) return dnd5eSrdSearUndeadFormula(actor);
  if (rollId === DND_5E_SRD_LIFE_DISCIPLE_ROLL_ID || rollId === DND_5E_SRD_LIFE_BLESSED_HEALER_ROLL_ID) return dnd5eSrdLifeSlotBonusFormula(spellActionSlotLevel(1, options.spellSlotLevel));
  if (rollId === DND_5E_SRD_LIFE_PRESERVE_LIFE_ROLL_ID) return dnd5eSrdPreserveLifeFormula(actor);
  if (rollId === DND_5E_SRD_LIFE_SUPREME_HEALING_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_SNEAK_ATTACK_DAMAGE_ROLL_ID) return dnd5eSrdSneakAttackFormula(actor);
  if (rollId === DND_5E_SRD_CUNNING_STRIKE_ROLL_ID) return "0";
  if (
    rollId === DND_5E_SRD_THIEF_FAST_HANDS_ROLL_ID ||
    rollId === DND_5E_SRD_THIEF_SECOND_STORY_WORK_ROLL_ID ||
    rollId === DND_5E_SRD_THIEF_SUPREME_SNEAK_ROLL_ID ||
    rollId === DND_5E_SRD_THIEF_REFLEXES_ROLL_ID
  ) return "0";
  if (rollId === DND_5E_SRD_THIEF_USE_MAGIC_DEVICE_ROLL_ID) return "1d6";
  if (rollId === DND_5E_SRD_DRAGONBORN_BREATH_WEAPON_ROLL_ID) return dnd5eSrdDragonbornBreathWeaponFormula(actor);
  if (rollId === DND_5E_SRD_GOLIATH_GIANT_ANCESTRY_ROLL_ID) return dnd5eSrdGiantAncestryFormula(actor);
  if (
    rollId === DND_5E_SRD_HUMAN_RESOURCEFUL_ROLL_ID ||
    rollId === DND_5E_SRD_HUMAN_SKILLFUL_ROLL_ID ||
    rollId === DND_5E_SRD_HUMAN_VERSATILE_ROLL_ID
  ) return "0";
  if (
    rollId === DND_5E_SRD_ELF_ELVEN_LINEAGE_ROLL_ID ||
    rollId === DND_5E_SRD_ELF_FEY_ANCESTRY_ROLL_ID ||
    rollId === DND_5E_SRD_ELF_TRANCE_ROLL_ID ||
    rollId === DND_5E_SRD_GNOME_GNOMISH_CUNNING_ROLL_ID ||
    rollId === DND_5E_SRD_GNOME_LINEAGE_ROLL_ID ||
    rollId === DND_5E_SRD_HALFLING_LUCK_ROLL_ID ||
    rollId === DND_5E_SRD_HALFLING_BRAVE_ROLL_ID ||
    rollId === DND_5E_SRD_HALFLING_NIMBLENESS_ROLL_ID ||
    rollId === DND_5E_SRD_HALFLING_NATURALLY_STEALTHY_ROLL_ID
  ) return "0";
  if (rollId === DND_5E_SRD_TIEFLING_FIENDISH_LEGACY_ROLL_ID || rollId === DND_5E_SRD_TIEFLING_OTHERWORLDLY_PRESENCE_ROLL_ID) return "0";
  if (rollId === DND_5E_SRD_ORC_ADRENALINE_RUSH_ROLL_ID) return dnd5eSrdAdrenalineRushFormula(actor);
  if (dnd5eSrdSpeciesResourceAction(rollId)) return "0";
  if (rollId.startsWith("monster-")) return dnd5eSrdMonsterActionRolls(actor).find((roll) => roll.id === rollId)?.formula;
  const actionItems = dnd5eSrdActionAvailableItems(actor, items);
  if (rollId.endsWith("-attack") || rollId.endsWith("-effect")) return dnd5eSrdActionRolls(actor, actionItems).find((roll) => roll.id === rollId)?.formula;
  const slotLevel = dnd5eSrdSpellActionSlotLevel(actor, actionItems, rollId, options);
  const formula = genericFantasyActionFormula(actor, actionItems, rollId, slotLevel ? { ...options, spellSlotLevel: slotLevel } : options);
  const rageDamageBonus = dnd5eSrdRageDamageBonusForRoll(actor, actionItems, rollId);
  return formula && rageDamageBonus > 0 ? appendFormulaBonus(formula, rageDamageBonus) : formula;
}
export function resolveDnd5eSrdAction(input: Dnd5eSrdActionResolutionInput): RulesActionResolutionResult {
  const items = input.items ?? [];
  const targets = input.targets ?? [];
  const options = { ...(input.options ?? {}) };
  const now = input.now ?? new Date().toISOString();
  const commitMode: RulesResolutionCommitMode = options.commit === false ? "preview" : "commit";
  const metadata = cloneJsonRecord(recordValue(input.roll.metadata));
  const actionKind = dnd5eSrdActionKind(input.roll);
  const warnings: string[] = [];
  const conditions: RulesResolutionConditionChange[] = [];
  const pendingSaves: RulesResolutionPendingSave[] = [];
  const pendingReactions: RulesResolutionPendingReaction[] = [];
  const auditEvents: RulesResolutionAuditEvent[] = [];
  const concentrationCleanups: Dnd5eSrdConcentrationCleanup[] = [];
  const effects: RulesResolutionEffectResult[] = [];
  const actorUpdates = new Map<string, RulesResolutionActorUpdate>();
  const itemUpdates = new Map<string, Item>();
  const targetDataByActorId = new Map<string, Record<string, unknown>>();
  let actorData = cloneJsonRecord(input.actor.data);
  let usage: SystemActionUseResult | undefined;
  let actionLedger: Dnd5eSrdTurnActionLedger | undefined;
  let weaponMastery: Dnd5eSrdWeaponMasteryResolution | undefined;
  let tacticalMind: Dnd5eSrdTacticalMindOutcome | undefined;
  let authoritativeCriticalHitTargetActorIds: string[] | undefined;
  const calculationOverride = recordValue(metadata.calculationOverride);
  if (stringValue(calculationOverride.id)) auditEvents.push({ code: "calculation.override.applied", actorId: input.actor.id, rollId: input.roll.id, message: `Applied calculation override to ${input.roll.label}`, data: { ...cloneJsonRecord(calculationOverride), overrideId: stringValue(calculationOverride.id) } });
  const requestedItem = actionItemForRoll(input.actor, items, input.roll.id, ["spell", "item"]);
  if (
    requestedItem &&
    dnd5eSrdRollEffectType(input.roll) === "damage" &&
    !stringValue(metadata.damageType) &&
    normalizeStringArray(metadata.damageTypes).length === 0 &&
    normalizeStringArray(metadata.damageTypeOptions).length === 0 &&
    Object.keys(recordValue(metadata.damageBreakdown)).length === 0
  ) {
    const itemData = recordValue(requestedItem.data);
    const storedDamageType = stringValue(input.roll.id.endsWith("-secondary-damage") ? itemData.secondaryDamageType : itemData.damageType);
    // Basic weapon/item damage rolls historically omitted redundant metadata.
    // Recover the authoritative stored type at resolution so defenses and
    // temporary Hit Points are never bypassed by that presentation shortcut.
    if (storedDamageType) metadata.damageType = storedDamageType;
  }
  const ritualAvailable = requestedItem?.type === "spell" && dnd5eSrdWizardRitualSpellAvailable(input.actor, requestedItem);
  let blocked = options.ritualCast && requestedItem?.type === "spell" && !ritualAvailable
    ? { code: "ritual_cast_unavailable", reason: `${requestedItem.name} is not an eligible Wizard ritual in this actor's stored spellbook.` }
    : requestedItem?.type === "spell" && recordValue(requestedItem.data).prepared === false && !(options.ritualCast && ritualAvailable)
    ? { code: "spell_not_prepared", reason: `${requestedItem.name} must be prepared or explicitly cast as an eligible Wizard ritual before its actions can be used.` }
    : requestedItem && dnd5eSrdItemRequiresAttunement(requestedItem) && !dnd5eSrdItemModifiersAreActive(input.actor, requestedItem)
    ? { code: "attunement_required", reason: `${requestedItem.name} requires active attunement before its actions can be used.` }
    : options.ignoreSourceActionRestrictions
    ? undefined
    : dnd5eSrdResolutionBlock(input.actor, actionKind);
  if (!blocked) blocked = dnd5eSrdRagePreflight({ actor: input.actor, items, ...(requestedItem ? { requestedItem } : {}), roll: { id: input.roll.id, metadata }, consumeResources: Boolean(options.consumeResources) });
  const targetInputs = targets.length > 0 ? targets : [];
  if (!blocked && dnd5eSrdGuardedContinuation(input.roll, Boolean(input.combat))) {
    const requestedSlotLevel = requestedItem?.type === "spell"
      ? dnd5eSrdSpellActionSlotLevel(input.actor, items, input.roll.id, options)
        ?? spellActionSlotLevel(Math.floor(numericValue(recordValue(requestedItem.data).level, 0)), options.spellSlotLevel)
      : undefined;
    const continuation = consumeDnd5eSrdContinuation(actorData, input.actor.id, input.roll.id, targetInputs.map((target) => target.actor.id), input.combat, requestedSlotLevel, options.continuationId);
    actorData = continuation.data;
    auditEvents.push(...continuation.auditEvents);
    if (continuation.blocked) blocked = continuation.blocked;
    if (!blocked) {
      authoritativeCriticalHitTargetActorIds = continuation.criticalHitTargetActorIds ?? [];
      metadata.criticalHitAuthoritative = true;
      metadata.criticalHitTargetActorIds = [...authoritativeCriticalHitTargetActorIds];
      if (continuation.continuationId) metadata.continuationId = continuation.continuationId;
      if (continuation.criticalOutcomes) metadata.criticalOutcomes = continuation.criticalOutcomes.map((outcome) => ({ ...outcome }));
      // A client-supplied flag cannot forge a critical result for a guarded
      // continuation; the committed predecessor is the only authority.
      options.criticalHit = false;
    }
    if (!blocked && input.roll.id === DND_5E_SRD_SNEAK_ATTACK_DAMAGE_ROLL_ID && continuation.sourceDamageType) {
      const requestedDamageType = stringValue(options.effectChoice)?.toLowerCase();
      if (requestedDamageType && requestedDamageType !== continuation.sourceDamageType) blocked = { code: "continuation_damage_type_mismatch", reason: `Sneak Attack must use the triggering weapon's ${continuation.sourceDamageType} damage type.` };
      else { metadata.damageType = continuation.sourceDamageType; metadata.damageTypeOptions = [continuation.sourceDamageType]; options.effectChoice = continuation.sourceDamageType; }
    }
  }
  if (!blocked) blocked = dnd5eSrdWeaponMasteryPreflight({ actor: input.actor, data: actorData, ...(requestedItem ? { item: requestedItem } : {}), roll: { id: input.roll.id, metadata }, targets: targetInputs.map((target) => ({ ...target, armorClass: dnd5eSrdArmorClassSheetData(target.actor, dnd5eSrdArmorClass(target.actor, target.items ?? [])).armorClass, proneImmune: dnd5eSrdConditionImmunities(target.actor, target.items).includes("prone") })), combat: input.combat, options: options.weaponMastery });
  const resolutionRoll = { ...input.roll, metadata };
  const rolls = dnd5eSrdResolutionRolls(input.actor, targetInputs, resolutionRoll, options);
  const targetActorForResolution = (target: RulesResolutionTargetInput): Actor => ({
    ...target.actor,
    data: target.actor.id === input.actor.id ? actorData : targetDataByActorId.get(target.actor.id) ?? target.actor.data
  });
  const setResolvedTargetData = (target: RulesResolutionTargetInput, data: Record<string, unknown>, reason: string) => {
    if (target.actor.id === input.actor.id) {
      actorData = data;
      return;
    }
    targetDataByActorId.set(target.actor.id, data);
    actorUpdates.set(target.actor.id, {
      actorId: target.actor.id,
      before: cloneJsonRecord(target.actor.data),
      after: data,
      reason
    });
  };
  if ((options.reactionUse || actionKind === "reaction") && !blocked) {
    const reactionResult = dnd5eSrdApplyReactionUse(actorData, input.actor.id, input.roll.id, input.combat, now);
    actorData = reactionResult.data;
    auditEvents.push(...reactionResult.auditEvents);
    if (reactionResult.blocked) blocked = reactionResult.blocked;
  }
  if (actionKind === "bonusAction" && !blocked) {
    const bonusActionResult = dnd5eSrdApplyBonusActionUse(actorData, input.actor.id, input.roll.id, input.combat, now);
    actorData = bonusActionResult.data;
    auditEvents.push(...bonusActionResult.auditEvents);
    if (bonusActionResult.blocked) blocked = bonusActionResult.blocked;
  }

  if (actionKind === "action" && !blocked && !dnd5eSrdNickExtraAttackRequested(metadata, options.weaponMastery)) {
    const actionResult = applyDnd5eSrdStandardActionUse(actorData, input.actor.id, input.roll.id, input.combat, now);
    actorData = actionResult.data; actionLedger = actionResult.ledger;
    auditEvents.push(...actionResult.auditEvents);
    if (actionResult.blocked) blocked = actionResult.blocked;
  }
  const itemContinuation = Boolean(requestedItem) && ["on-hit", "follow-up"].includes(stringValue(metadata.activation)?.toLowerCase() ?? "");
  if (input.roll.id === DND_5E_SRD_TACTICAL_MIND_ROLL_ID && !blocked) {
    const result = resolveDnd5eSrdTacticalMind({ actor: { ...input.actor, data: actorData }, rollId: input.roll.id, consumeResources: Boolean(options.consumeResources), check: options.tacticalMindCheck, ...(commitMode === "commit" && options.selfRollResult ? { bonus: options.selfRollResult.total } : {}) });
    actorData = result.data; auditEvents.push(...result.auditEvents);
    if (result.blocked) blocked = result.blocked;
    if (result.outcome) { tacticalMind = result.outcome; usage = { systemId: DND_5E_SRD_SYSTEM_ID, actorId: input.actor.id, rollId: input.roll.id, consumed: result.consumed, data: result.data, items: [] }; }
  }
  if (options.consumeResources && !blocked && !itemContinuation && input.roll.id !== DND_5E_SRD_TACTICAL_MIND_ROLL_ID) {
    try {
      usage = useDnd5eSrdAction({ ...input.actor, data: actorData }, items, input.roll.id, options);
      actorData = cloneJsonRecord(usage.data);
      for (const updatedItem of usage.items) itemUpdates.set(updatedItem.id, updatedItem);
    } catch (error) {
      blocked = {
        code: "resource_unavailable",
        reason: error instanceof Error ? error.message : "System action resources are unavailable"
      };
    }
  }
  if (input.roll.id === DND_5E_SRD_ACTION_SURGE_ROLL_ID && usage && !blocked) {
    const actionSurge = grantDnd5eSrdActionSurge(actorData, input.actor.id, input.roll.id, input.combat, now);
    actorData = actionSurge.data; actionLedger = actionSurge.ledger;
    auditEvents.push(...actionSurge.auditEvents);
    if (actionSurge.blocked) blocked = actionSurge.blocked;
  }
  if (!blocked) {
    const rage = resolveDnd5eSrdRageLifecycle({ actor: { ...input.actor, data: actorData }, items, roll: { id: input.roll.id, metadata }, targetActorIds: targetInputs.map((target) => target.actor.id), combat: input.combat, now });
    actorData = rage.data;
    effects.push(...rage.effects); conditions.push(...rage.conditions); warnings.push(...rage.warnings); auditEvents.push(...rage.auditEvents); concentrationCleanups.push(...rage.concentrationCleanups);
    if (rage.blocked) blocked = rage.blocked;
  }
  if (!blocked) {
    const masteryTargets = targetInputs.map((target) => { const actor = targetActorForResolution(target); return { ...target, actor, armorClass: dnd5eSrdArmorClassSheetData(actor, dnd5eSrdArmorClass(actor, target.items ?? [])).armorClass, proneImmune: dnd5eSrdConditionImmunities(actor, target.items).includes("prone") }; });
    const mastery = resolveDnd5eSrdWeaponMastery({ actor: { ...input.actor, data: actorData }, data: actorData, ...(requestedItem ? { item: requestedItem } : {}), roll: { id: input.roll.id, label: input.roll.label, metadata }, targets: masteryTargets, combat: input.combat, now, abilityModifier: genericFantasyAttributeModifier(input.actor, stringValue(metadata.ability) ?? "strength"), proficiencyBonus: dnd5eSrdProficiencyBonus(input.actor), options: options.weaponMastery, applyGrazeDamage: (target, amount, damageType) => dnd5eSrdApplyRollTotalEffectResolution(target.actor, target.items ?? [], { id: `${input.roll.id}-graze-damage`, label: `${input.roll.label} Graze Damage`, formula: String(amount), metadata: { effectType: "damage", damageType } }, { damageType }, amount, undefined, { ...options, applyEffect: true }, now) });
    actorData = mastery.data; weaponMastery = mastery.resolution;
    if (mastery.actionLedger) actionLedger = mastery.actionLedger;
    effects.push(...mastery.effects); conditions.push(...mastery.conditions); pendingSaves.push(...mastery.pendingSaves); warnings.push(...mastery.warnings); auditEvents.push(...mastery.auditEvents); concentrationCleanups.push(...mastery.concentrationCleanups);
    for (const update of mastery.targetData) { const target = targetInputs.find((candidate) => candidate.actor.id === update.actorId); if (target) setResolvedTargetData(target, update.data, `weapon-mastery:${weaponMastery?.property ?? "effect"}`); }
    if (mastery.blocked) blocked = mastery.blocked;
  }
  const recharge = stringValue(metadata.recharge);
  if (recharge && !blocked) {
    const rechargeResult = dnd5eSrdApplyRechargeResolution(actorData, input.roll, recharge, options, now);
    actorData = rechargeResult.data;
    warnings.push(...rechargeResult.warnings);
    auditEvents.push(...rechargeResult.auditEvents);
    if (rechargeResult.blocked) blocked = rechargeResult.blocked;
  }

  if (metadata.concentration === true && !blocked) {
    const concentrationResult = dnd5eSrdStartConcentration(actorData, input.actor, input.roll, targetInputs.map((target) => target.actor.id), input.combat, now);
    actorData = concentrationResult.data;
    conditions.push(...concentrationResult.conditions);
    warnings.push(...concentrationResult.warnings);
    auditEvents.push(...concentrationResult.auditEvents);
    if (concentrationResult.cleanup) concentrationCleanups.push(concentrationResult.cleanup);
  }

  // Blocked before dice for ineligible actors; mutates only on the post-roll
  // commit pass that carries the authoritative rolled result.
  let deathSave: Dnd5eSrdDeathSaveSummary | undefined;
  if (input.roll.id === DND_5E_SRD_DEATH_SAVE_ROLL_ID && !blocked) {
    const applied = applyDnd5eSrdDeathSaveRoll({ ...input.actor, data: actorData }, commitMode === "commit" ? options.selfRollResult : undefined);
    if (applied.blocked) blocked = applied.blocked;
    if (applied.resolved) {
      actorData = applied.resolved.data;
      deathSave = applied.resolved.deathSave;
      auditEvents.push({ code: "death-save", actorId: input.actor.id, rollId: input.roll.id, message: `${input.actor.name} Death Saving Throw: ${dnd5eSrdDeathSaveChatSuffix(deathSave)}`, data: { ...deathSave } });
      if (deathSave.hitPointsRestored) effects.push({ type: "healing", targetActorId: input.actor.id, targetActorName: input.actor.name, pool: "hp", amount: deathSave.hitPointsRestored, before: 0, after: deathSave.hitPointsRestored });
    }
  }

  for (const target of targetInputs) {
    const damageTaken = Math.floor(numericValue(target.damageTaken, Number.NaN));
    if (!Number.isFinite(damageTaken) || damageTaken <= 0) continue;
    const resolvedTarget = targetActorForResolution(target);
    const concentrationDamage = resolveDnd5eSrdConcentrationDamage(resolvedTarget, damageTaken, dnd5eSrdTargetSaveOutcome(target.actor.id, target, options), now, input.roll.id);
    if (concentrationDamage.pendingSave) pendingSaves.push(concentrationDamage.pendingSave);
    if (concentrationDamage.condition) conditions.push(concentrationDamage.condition);
    if (concentrationDamage.auditEvent) auditEvents.push(concentrationDamage.auditEvent);
    if (concentrationDamage.cleanup) concentrationCleanups.push(concentrationDamage.cleanup);
    if (JSON.stringify(concentrationDamage.data) !== JSON.stringify(resolvedTarget.data)) {
      setResolvedTargetData(target, concentrationDamage.data, "concentration-damage");
    }
  }

  const save = recordValue(metadata.save);
  const saveAbility = stringValue(save.ability);
  if (saveAbility) {
    for (const target of targetInputs) {
      const outcome = dnd5eSrdTargetSaveOutcome(target.actor.id, target, options);
      if (outcome) continue;
      pendingSaves.push({
        actorId: target.actor.id,
        ability: saveAbility,
        dc: Number.isFinite(numericValue(save.dc, Number.NaN)) ? numericValue(save.dc, Number.NaN) : undefined,
        reason: `${input.roll.label} requires a ${titleCaseWords(saveAbility)} save`,
        success: save.success,
        requiredForCommit: Boolean(options.applyEffect)
      });
    }
  }

  if (options.applyEffect && !blocked) {
    for (const target of targetInputs) {
      const resolvedTarget = targetActorForResolution(target);
      const criticalHit = authoritativeCriticalHitTargetActorIds === undefined ? options.criticalHit === true : authoritativeCriticalHitTargetActorIds.includes(target.actor.id);
      const targetOptions = { ...options, criticalHit };
      const effectResult = dnd5eSrdApplyTargetEffectResolution(resolvedTarget, target.items ?? [], input.actor.id, resolutionRoll, metadata, target.rollTotal, dnd5eSrdTargetSaveOutcome(target.actor.id, target, targetOptions), targetOptions, input.combat, now);
      if (!effectResult) continue;
      effects.push(...effectResult.effects);
      conditions.push(...effectResult.conditions);
      pendingSaves.push(...effectResult.pendingSaves);
      auditEvents.push(...effectResult.auditEvents);
      concentrationCleanups.push(...effectResult.concentrationCleanups);
      if (JSON.stringify(effectResult.data) !== JSON.stringify(resolvedTarget.data)) {
        setResolvedTargetData(target, effectResult.data, "target-effect");
      }
    }
  }

  if (!blocked) {
    const continuationSlotLevel = requestedItem?.type === "spell"
      ? dnd5eSrdSpellActionSlotLevel(input.actor, items, input.roll.id, options)
        ?? spellActionSlotLevel(Math.floor(numericValue(recordValue(requestedItem.data).level, 0)), options.spellSlotLevel)
      : undefined;
    const grant = dnd5eSrdContinuationGrantForRoll({
      roll: resolutionRoll,
      available: dnd5eSrdQuickRolls(input.actor, items),
      ...(requestedItem ? { requestedItem } : {}),
      targets: targetInputs.map((target) => ({
        actorId: target.actor.id,
        rollTotal: target.rollTotal,
        naturalD20: target.naturalD20,
        armorClass: dnd5eSrdArmorClassSheetData(target.actor, dnd5eSrdArmorClass(target.actor, target.items ?? [])).armorClass,
        criticalHitsBecomeNormalHits: dnd5eSrdCriticalHitsBecomeNormalHits(target.actor, target.items ?? [])
      })),
      ...(continuationSlotLevel !== undefined ? { spellSlotLevel: continuationSlotLevel } : {}),
      sneakAttackEligible: options.sneakAttackEligible
    });
    if (grant) {
      const continuation = grantDnd5eSrdContinuations(actorData, input.actor.id, grant, input.combat, now);
      actorData = continuation.data;
      auditEvents.push(...continuation.auditEvents);
      if (continuation.continuationId) metadata.continuationId = continuation.continuationId;
      if (continuation.criticalOutcomes) metadata.criticalOutcomes = continuation.criticalOutcomes.map((outcome) => ({ ...outcome }));
      metadata.criticalHitTargetActorIds = [...(grant.criticalHitTargetActorIds ?? [])];
    }
  }

  const reactionPrompt = dnd5eSrdPendingReaction(input.actor, input.roll, metadata);
  if (reactionPrompt) pendingReactions.push(reactionPrompt);

  const pendingChoice = dnd5eSrdPendingChoice(metadata, options);
  const manualResolutionRequired = dnd5eSrdManualResolution(input.roll, metadata, pendingChoice, options);
  if (manualResolutionRequired) warnings.push(manualResolutionRequired.reason);

  const attunement = dnd5eSrdAttunementStateForData(actorData);
  if (attunement.overLimitBy > 0) {
    warnings.push(attunement.overrideReason
      ? `Attunement limit exceeded by ${attunement.overLimitBy} under override: ${attunement.overrideReason}.`
      : `Attunement limit exceeded by ${attunement.overLimitBy}; ${attunement.inactiveAttunedItemIds.length} over-limit item effect${attunement.inactiveAttunedItemIds.length === 1 ? " is" : "s are"} inactive.`);
  }

  if (JSON.stringify(actorData) !== JSON.stringify(input.actor.data)) {
    actorUpdates.set(input.actor.id, {
      actorId: input.actor.id,
      before: cloneJsonRecord(input.actor.data),
      after: actorData,
      reason: "action-resolution"
    });
  }

  return {
    systemId: DND_5E_SRD_SYSTEM_ID,
    actorId: input.actor.id,
    rollId: input.roll.id,
    commitMode,
    action: {
      label: input.roll.label,
      kind: actionKind,
      metadata,
      ...(actionLedger ? { ledger: actionLedger } : {})
    },
    rolls,
    resourceConsumption: usage?.consumed ?? [],
    ...(usage ? { usage } : {}),
    actorUpdates: [...actorUpdates.values()],
    itemUpdates: [...itemUpdates.values()],
    effects,
    conditions,
    pendingSaves,
    pendingReactions,
    warnings,
    auditEvents,
    ...(blocked ? { blocked } : {}),
    ...(pendingChoice ? { pendingChoice } : {}),
    ...(manualResolutionRequired ? { manualResolutionRequired } : {}),
    attunement,
    ...(concentrationCleanups.length > 0 ? { concentrationCleanups: [...new Map(concentrationCleanups.map((cleanup) => [`${cleanup.sourceActorId}:${cleanup.rollId}:${cleanup.startedAt ?? "legacy"}:${cleanup.reason}`, cleanup])).values()] } : {}),
    ...(deathSave ? { deathSave } : {}),
    ...(tacticalMind ? { tacticalMind } : {}),
    ...(weaponMastery ? { weaponMastery } : {})
  };
}

function dnd5eSrdConcentrationCleanupDescriptor(
  fallbackSourceActorId: string,
  concentration: Record<string, unknown>,
  reason: Dnd5eSrdConcentrationCleanup["reason"]
): Dnd5eSrdConcentrationCleanup | undefined {
  const rollId = stringValue(concentration.rollId);
  if (!rollId) return undefined;
  return {
    sourceActorId: stringValue(concentration.sourceActorId) ?? fallbackSourceActorId,
    rollId,
    ...(stringValue(concentration.startedAt) ? { startedAt: stringValue(concentration.startedAt) } : {}),
    targetActorIds: uniqueStrings(normalizeStringArray(concentration.targetActorIds)),
    reason
  };
}

export function resolveDnd5eSrdConcentrationDamage(
  actor: Actor,
  damageTaken: number,
  saveOutcome?: RulesSaveOutcome,
  now = new Date().toISOString(),
  sourceRollId = "damage"
): Dnd5eSrdConcentrationDamageResult {
  const data = cloneJsonRecord(actor.data);
  const rules = dnd5eSrdRulesEngineState(data);
  const concentration = recordValue(rules.concentration);
  const rollId = stringValue(concentration.rollId) ?? "concentration";
  if (!Object.keys(concentration).length) return { data };
  const dc = dnd5eSrdConcentrationDc(damageTaken);
  const concentrationBreakingCondition = dnd5eSrdConditionIds(data.conditions).some((conditionId) => ["incapacitated", "paralyzed", "petrified", "stunned", "unconscious", "dead"].includes(conditionId));
  const resolvedOutcome = concentrationBreakingCondition ? "failure" : saveOutcome;
  if (!resolvedOutcome) {
    return {
      data,
      pendingSave: {
        actorId: actor.id,
        ability: "constitution",
        dc,
        reason: `Concentration save for ${damageTaken} damage`,
        success: "concentration maintained"
      }
    };
  }
  if (resolvedOutcome === "success") return { data };
  const cleanup = dnd5eSrdConcentrationCleanupDescriptor(actor.id, concentration, "broken");
  delete rules.concentration;
  if (Array.isArray(rules.activeEffects)) {
    rules.activeEffects = rules.activeEffects.filter((effect) => !ownsConcentrationEffect(actor.id, concentration, recordValue(effect)));
  }
  const nextData = dnd5eSrdDataWithRulesEngineState(data, rules);
  return {
    data: nextData,
    condition: {
      actorId: actor.id,
      operation: "breakConcentration",
      conditionId: "concentration",
      conditionName: "Concentration",
      reason: concentrationBreakingCondition ? "An incapacitating condition ended concentration" : `Failed DC ${dc} Constitution save after ${damageTaken} damage`
    },
    auditEvent: {
      code: "concentration.broken",
      actorId: actor.id,
      rollId: sourceRollId,
      message: `${actor.name} lost concentration on ${stringValue(concentration.label) ?? rollId}`,
      data: { damageTaken, dc, concentration: cloneJsonRecord(concentration) }
    },
    ...(cleanup ? { cleanup } : {})
  };
}

function dnd5eSrdConditionValueId(value: unknown): string | undefined {
  if (typeof value === "string") return dnd5eSrdConditionId(value);
  return stringValue(recordValue(value).id);
}

export function applyDnd5eSrdConcentrationCleanup(target: Actor, cleanup: Dnd5eSrdConcentrationCleanup): Dnd5eSrdConcentrationCleanupResult {
  const data = cloneJsonRecord(target.data);
  if (!cleanup.targetActorIds.includes(target.id)) return { data, removedEffectIds: [], removedConditionIds: [] };
  const rules = dnd5eSrdRulesEngineState(data);
  const activeEffects = Array.isArray(rules.activeEffects) ? rules.activeEffects.map((effect) => cloneJsonRecord(recordValue(effect))) : [];
  const removedEffects = activeEffects.filter((effect) =>
    stringValue(effect.sourceActorId) === cleanup.sourceActorId &&
    stringValue(effect.rollId) === cleanup.rollId &&
    (!cleanup.startedAt || stringValue(effect.startedAt) === cleanup.startedAt)
  );
  if (removedEffects.length === 0) return { data, removedEffectIds: [], removedConditionIds: [] };
  const remainingEffects = activeEffects.filter((effect) => !removedEffects.includes(effect));
  rules.activeEffects = remainingEffects;
  const removedOwnedConditionIds = uniqueStrings(removedEffects.flatMap((effect) => normalizeStringArray(effect.ownedConditionIds)));
  const remainingOwnedConditionIds = new Set(remainingEffects.flatMap((effect) => normalizeStringArray(effect.ownedConditionIds)));
  const removedConditionIds = removedOwnedConditionIds.filter((conditionId) => !remainingOwnedConditionIds.has(conditionId));
  const nextData: Record<string, unknown> = dnd5eSrdDataWithRulesEngineState(data, rules);
  if (removedConditionIds.length > 0 && Array.isArray(data.conditions)) {
    nextData.conditions = data.conditions.filter((condition) => {
      const conditionId = dnd5eSrdConditionValueId(condition);
      return !conditionId || !removedConditionIds.includes(conditionId);
    });
  }
  return {
    data: nextData,
    removedEffectIds: removedEffects.map((effect) => stringValue(effect.id)).filter((effectId): effectId is string => Boolean(effectId)),
    removedConditionIds
  };
}

export function dnd5eSrdConcentrationCleanupActorUpdates(
  actors: Actor[],
  cleanups: Dnd5eSrdConcentrationCleanup[]
): RulesResolutionActorUpdate[] {
  const updates: RulesResolutionActorUpdate[] = [];
  for (const actor of actors) {
    const before = cloneJsonRecord(actor.data);
    let data = before;
    const applied: string[] = [];
    for (const cleanup of cleanups) {
      const result = applyDnd5eSrdConcentrationCleanup({ ...actor, data }, cleanup);
      data = result.data;
      if (result.removedEffectIds.length > 0) applied.push(`${cleanup.sourceActorId}:${cleanup.rollId}`);
    }
    if (JSON.stringify(data) !== JSON.stringify(before)) {
      updates.push({ actorId: actor.id, before, after: data, reason: `concentration-cleanup:${applied.join(",")}` });
    }
  }
  return updates;
}

export function dnd5eSrdAttunementLimit(actor: Actor): number {
  const features = normalizeStringArray(actor.data.features).map((feature) => feature.toLowerCase());
  const thiefUseMagicDevice = dnd5eSrdHasSelectedSubclassLevel(actor, "Rogue", 13, "thief")
    || (dnd5eSrdClassLevel(actor, "Rogue") >= 13 && features.some((feature) => feature.includes("use magic device") || feature.includes("thief")));
  return thiefUseMagicDevice ? 4 : 3;
}

export function dnd5eSrdAttunementState(actor: Actor): Dnd5eSrdAttunementState {
  return dnd5eSrdAttunementStateForData(actor.data);
}

function dnd5eSrdResolutionBlock(actor: Actor, actionKind: RulesActionResolutionResult["action"]["kind"]): RulesResolutionBlocked | undefined {
  const effects = dnd5eSrdConditionEffects(normalizeConditionRecords(actor.data.conditions));
  const blockingSources = effects.filter((effect) => {
    if (actionKind === "reaction") return effect.data.reactions === false;
    if (actionKind === "bonusAction") return effect.data.bonusActions === false || effect.data.actions === false;
    if (actionKind === "action") return effect.data.actions === false;
    return false;
  });
  if (blockingSources.length === 0) return undefined;
  const names = blockingSources.map((effect) => dnd5eSrdCompendiumEntry(effect.sourceId)?.name ?? titleCaseWords(effect.sourceId));
  const label = actionKind === "bonusAction" ? "bonus action" : actionKind;
  return {
    code: `${actionKind}_blocked`,
    reason: `${names.join(", ")} prevents this ${label}.`
  };
}

function dnd5eSrdResolutionRolls(actor: Actor, targets: RulesResolutionTargetInput[], roll: QuickRoll, options: RulesResolverOptions): RulesResolutionRoll[] {
  const metadata = recordValue(roll.metadata);
  const targetSpecificCriticals = metadata.criticalHitAuthoritative === true && targets.length > 0;
  const rollTargets = (dnd5eSrdIsAttackRoll(roll) || targetSpecificCriticals) && targets.length > 0
    ? targets
    : [targets[0]].filter((target): target is RulesResolutionTargetInput => Boolean(target));
  if (rollTargets.length === 0) return [dnd5eSrdResolutionRollForTarget(actor, undefined, roll, options)];
  return rollTargets.map((target) => dnd5eSrdResolutionRollForTarget(actor, target, roll, options));
}

function dnd5eSrdResolutionRollForTarget(actor: Actor, target: RulesResolutionTargetInput | undefined, roll: QuickRoll, options: RulesResolverOptions): RulesResolutionRoll {
  const metadata = recordValue(roll.metadata);
  const criticalTargets = normalizeStringArray(metadata.criticalHitTargetActorIds);
  const criticalHit = metadata.criticalHitAuthoritative === true
    ? Boolean(target && criticalTargets.includes(target.actor.id))
    : options.criticalHit === true;
  const effectiveRoll = criticalHit && dnd5eSrdRollEffectType(roll) === "damage"
    ? { ...roll, formula: dnd5eSrdCriticalDamageFormula(roll.formula), metadata: { ...metadata, criticalHit: true } }
    : roll;
  const targetAware = dnd5eSrdTargetAwareRoll(actor, target?.actor, effectiveRoll);
  return {
    rollId: roll.id,
    label: roll.label,
    baseFormula: stringValue(recordValue(metadata.calculationOverride).baseFormula) ?? roll.formula,
    formula: targetAware.formula,
    ...(target ? { targetActorId: target.actor.id } : {}),
    ...(targetAware.d20Mode ? { d20Mode: targetAware.d20Mode } : {}),
    advantageSources: targetAware.advantageSources,
    disadvantageSources: targetAware.disadvantageSources,
    ...(target ? { saveOutcome: dnd5eSrdTargetSaveOutcome(target.actor.id, target, options) } : {})
  };
}

function dnd5eSrdIsAttackRoll(roll: QuickRoll): boolean {
  const metadata = recordValue(roll.metadata);
  return roll.id.endsWith("-attack") || stringValue(metadata.attackType) !== undefined;
}

function dnd5eSrdTargetAwareRoll(actor: Actor, target: Actor | undefined, roll: QuickRoll): { formula: string; d20Mode?: RulesD20Mode; advantageSources: string[]; disadvantageSources: string[] } {
  if (!dnd5eSrdIsAttackRoll(roll)) {
    const metadata = recordValue(roll.metadata);
    const declaredMode = stringValue(metadata.d20Mode);
    const formulaMode = dnd5eSrdFormulaD20Mode(roll.formula);
    const d20Mode = declaredMode && formulaMode ? formulaMode : undefined;
    return {
      formula: roll.formula,
      ...(d20Mode ? { d20Mode } : {}),
      advantageSources: d20Mode ? normalizeStringArray(metadata.advantageSources) : [],
      disadvantageSources: d20Mode ? normalizeStringArray(metadata.disadvantageSources) : [],
    };
  }
  const advantageSources: string[] = [];
  const disadvantageSources: string[] = [];
  const masterySources = dnd5eSrdWeaponMasteryRollModeSources(actor, target);
  advantageSources.push(...masterySources.advantageSources);
  disadvantageSources.push(...masterySources.disadvantageSources);
  for (const effect of dnd5eSrdConditionEffects(normalizeConditionRecords(actor.data.conditions))) {
    const source = dnd5eSrdCompendiumEntry(effect.sourceId)?.name ?? titleCaseWords(effect.sourceId);
    if (stringValue(effect.data.attackRolls) === "advantage" || stringValue(effect.data.attackRollsWhileSourceVisible) === "advantage") advantageSources.push(source);
    if (stringValue(effect.data.attackRolls) === "disadvantage" || stringValue(effect.data.attackRollsWhileSourceVisible) === "disadvantage") disadvantageSources.push(source);
  }
  if (target) {
    for (const effect of dnd5eSrdConditionEffects(normalizeConditionRecords(target.data.conditions))) {
      const source = dnd5eSrdCompendiumEntry(effect.sourceId)?.name ?? titleCaseWords(effect.sourceId);
      if (stringValue(effect.data.attacksAgainst) === "advantage") advantageSources.push(`${target.name}: ${source}`);
      if (stringValue(effect.data.attacksAgainst) === "disadvantage") disadvantageSources.push(`${target.name}: ${source}`);
    }
  }
  const d20Mode: RulesD20Mode = advantageSources.length > 0 && disadvantageSources.length === 0 ? "advantage" : disadvantageSources.length > 0 && advantageSources.length === 0 ? "disadvantage" : "normal";
  const d20 = d20Mode === "advantage" ? "2d20kh1" : d20Mode === "disadvantage" ? "2d20kl1" : "1d20";
  return {
    formula: roll.formula.replace(/^(?:1d20|2d20k[hl]1)/, d20),
    d20Mode,
    advantageSources: uniqueStrings(advantageSources),
    disadvantageSources: uniqueStrings(disadvantageSources)
  };
}

function dnd5eSrdTargetSaveOutcome(actorId: string, target: RulesResolutionTargetInput | undefined, options: RulesResolverOptions): RulesSaveOutcome | undefined {
  return target?.saveOutcome ?? options.saveOutcomes?.[actorId];
}

function dnd5eSrdStartConcentration(
  data: Record<string, unknown>,
  actor: Actor,
  roll: QuickRoll,
  targetActorIds: string[],
  combat: Combat | undefined,
  now: string
): { data: Record<string, unknown>; conditions: RulesResolutionConditionChange[]; warnings: string[]; auditEvents: RulesResolutionAuditEvent[]; cleanup?: Dnd5eSrdConcentrationCleanup } {
  const rules = dnd5eSrdRulesEngineState(data);
  const previous = recordValue(rules.concentration);
  const previousRollId = stringValue(previous.rollId);
  const cleanup = Object.keys(previous).length > 0 ? dnd5eSrdConcentrationCleanupDescriptor(actor.id, previous, "replaced") : undefined;
  const metadata = recordValue(roll.metadata);
  const duration = stringValue(metadata.duration);
  const durationRounds = dnd5eSrdDurationRounds(duration);
  const expiresAtRound = durationRounds && combat ? combat.round + durationRounds : undefined;
  const concentration = {
    rollId: roll.id,
    label: roll.label,
    startedAt: now,
    targetActorIds,
    duration,
    sourceActorId: actor.id,
    ...(combat ? { startedAtRound: combat.round } : {}),
    ...(durationRounds ? { durationRounds } : {}),
    ...(expiresAtRound ? { expiresAtRound } : {})
  };
  rules.concentration = concentration;
  const activeEffects = Array.isArray(rules.activeEffects)
    ? rules.activeEffects.filter((effect) => !ownsConcentrationEffect(actor.id, previous, recordValue(effect))) : [];
  rules.activeEffects = [
    ...activeEffects,
    {
      id: `${roll.id}:${now}`,
      rollId: roll.id,
      label: roll.label,
      startedAt: now,
      targetActorIds,
      sourceActorId: actor.id,
      concentration: true,
      duration,
      ...(combat ? { startedAtRound: combat.round } : {}),
      ...(durationRounds ? { durationRounds } : {}),
      ...(expiresAtRound ? { expiresAtRound } : {})
    }
  ];
  const replaced = Object.keys(previous).length > 0;
  return {
    data: dnd5eSrdDataWithRulesEngineState(data, rules),
    conditions: [
      {
        actorId: actor.id,
        operation: replaced ? "replaceConcentration" : "startConcentration",
        conditionId: "concentration",
        conditionName: "Concentration",
        reason: replaced ? `Replaced concentration on ${stringValue(previous.label) ?? previousRollId}` : `Started concentration on ${roll.label}`
      }
    ],
    warnings: replaced ? [`Starting ${roll.label} replaces concentration on ${stringValue(previous.label) ?? previousRollId}.`] : [],
    auditEvents: [
      {
        code: replaced ? "concentration.replaced" : "concentration.started",
        actorId: actor.id,
        rollId: roll.id,
        message: replaced ? `${actor.name} replaced concentration with ${roll.label}` : `${actor.name} started concentration on ${roll.label}`,
        data: { previous: previousRollId ? cloneJsonRecord(previous) : undefined, concentration }
      }
    ],
    ...(cleanup ? { cleanup } : {})
  };
}

function dnd5eSrdApplyReactionUse(
  data: Record<string, unknown>,
  actorId: string,
  rollId: string,
  combat: Combat | undefined,
  now: string
): { data: Record<string, unknown>; blocked?: RulesResolutionBlocked; auditEvents: RulesResolutionAuditEvent[] } {
  // Outside initiative there is no persistent reaction interval to consume.
  if (!combat) return { data, auditEvents: [] };
  const rules = dnd5eSrdRulesEngineState(data);
  const combatId = combat.id;
  const round = combat.round;
  const reactions = recordValue(rules.reactions);
  const used = recordValue(reactions[combatId]);
  if (stringValue(used.rollId)) {
    return {
      data,
      blocked: { code: "reaction_already_used", reason: "Reaction already used since the start of this actor's last turn." },
      auditEvents: []
    };
  }
  reactions[combatId] = { round, turnIndex: combat.turnIndex, actorId, rollId, usedAt: now };
  rules.reactions = reactions;
  return {
    data: dnd5eSrdDataWithRulesEngineState(data, rules),
    auditEvents: [
      {
        code: "reaction.used",
        actorId,
        rollId,
        message: "Reaction marked as used for this combat round",
        data: { combatId, round }
      }
    ]
  };
}

function dnd5eSrdApplyBonusActionUse(
  data: Record<string, unknown>,
  actorId: string,
  rollId: string,
  combat: Combat | undefined,
  now: string
): { data: Record<string, unknown>; blocked?: RulesResolutionBlocked; auditEvents: RulesResolutionAuditEvent[] } {
  if (!combat) return { data, auditEvents: [] };
  if (combat.combatants[combat.turnIndex]?.actorId !== actorId) {
    return {
      data,
      blocked: { code: "bonus_action_out_of_turn", reason: "A Bonus Action can be taken only on this actor's turn." },
      auditEvents: []
    };
  }
  const rules = dnd5eSrdRulesEngineState(data);
  const actionEconomy = recordValue(rules.actionEconomy);
  const bonusActions = recordValue(actionEconomy.bonusActions);
  const used = recordValue(bonusActions[combat.id]);
  if (numericValue(used.round, Number.NaN) === combat.round && stringValue(used.rollId)) {
    return {
      data,
      blocked: { code: "bonus_action_already_used", reason: "Bonus Action already used on this turn." },
      auditEvents: []
    };
  }
  bonusActions[combat.id] = { round: combat.round, turnIndex: combat.turnIndex, actorId, rollId, usedAt: now };
  actionEconomy.bonusActions = bonusActions;
  rules.actionEconomy = actionEconomy;
  return {
    data: dnd5eSrdDataWithRulesEngineState(data, rules),
    auditEvents: [{ code: "bonus_action.used", actorId, rollId, message: "Bonus Action used", data: { combatId: combat.id, round: combat.round, turnIndex: combat.turnIndex } }]
  };
}

export interface Dnd5eSrdRechargeProfile {
  kind: "roll" | "uses";
  label: string;
  minimumRoll?: number;
  maximumRoll?: number;
  maxUses?: number;
  recovery?: "short" | "long";
}

/** Parses every recharge form shipped by the SRD catalog. Unknown forms fail closed. */
export function dnd5eSrdRechargeProfile(recharge: string): Dnd5eSrdRechargeProfile | undefined {
  const normalized = recharge.trim().toLowerCase().replace(/\s+/g, " ");
  const range = /^(\d+)\s*-\s*(\d+)$/.exec(normalized);
  if (range) {
    const minimumRoll = Number(range[1]);
    const maximumRoll = Number(range[2]);
    return minimumRoll >= 1 && maximumRoll <= 6 && minimumRoll <= maximumRoll
      ? { kind: "roll", label: recharge, minimumRoll, maximumRoll }
      : undefined;
  }
  const single = /^(\d+)$/.exec(normalized);
  if (single) {
    const minimumRoll = Number(single[1]);
    return minimumRoll >= 1 && minimumRoll <= 6 ? { kind: "roll", label: recharge, minimumRoll, maximumRoll: 6 } : undefined;
  }
  const daily = /^(\d+)\s*\/\s*day$/.exec(normalized);
  if (daily) {
    const maxUses = Number(daily[1]);
    return maxUses > 0 ? { kind: "uses", label: recharge, maxUses, recovery: "long" } : undefined;
  }
  if (["short/long rest", "short or long rest", "short rest"].includes(normalized)) {
    return { kind: "uses", label: recharge, maxUses: 1, recovery: "short" };
  }
  if (normalized === "long rest") return { kind: "uses", label: recharge, maxUses: 1, recovery: "long" };
  return undefined;
}

export function dnd5eSrdRecoverRechargeState(
  data: Record<string, unknown>,
  restType: SystemRestType
): { data: Record<string, unknown>; recoveredActionIds: string[] } {
  const rules = dnd5eSrdRulesEngineState(data);
  const rechargeState = recordValue(rules.recharge);
  const recoveredActionIds: string[] = [];
  const nextState: Record<string, unknown> = { ...rechargeState };
  for (const [rollId, raw] of Object.entries(rechargeState)) {
    const current = recordValue(raw);
    const recharge = stringValue(current.recharge);
    const profile = recharge ? dnd5eSrdRechargeProfile(recharge) : undefined;
    if (!profile || profile.kind !== "uses" || !profile.recovery) continue;
    const recovers = profile.recovery === "short" || restType === "long";
    if (!recovers) continue;
    const maxUses = profile.maxUses ?? 1;
    if (numericValue(current.remaining, maxUses) >= maxUses && current.available !== false) continue;
    nextState[rollId] = { ...current, available: true, remaining: maxUses, recoveredBy: restType };
    recoveredActionIds.push(rollId);
  }
  if (recoveredActionIds.length === 0) return { data, recoveredActionIds };
  return {
    data: dnd5eSrdDataWithRulesEngineState(data, { ...rules, recharge: nextState }),
    recoveredActionIds: recoveredActionIds.sort()
  };
}

function dnd5eSrdApplyRechargeResolution(
  data: Record<string, unknown>,
  roll: QuickRoll,
  recharge: string,
  options: RulesResolverOptions,
  now: string
): { data: Record<string, unknown>; blocked?: RulesResolutionBlocked; warnings: string[]; auditEvents: RulesResolutionAuditEvent[] } {
  const rules = dnd5eSrdRulesEngineState(data);
  const rechargeState = recordValue(rules.recharge);
  const current = recordValue(rechargeState[roll.id]);
  const profile = dnd5eSrdRechargeProfile(recharge);
  const warnings: string[] = [];
  const auditEvents: RulesResolutionAuditEvent[] = [];
  if (!profile) {
    return {
      data,
      blocked: { code: "recharge_unsupported", reason: `${roll.label} uses an unsupported recharge form (${recharge}); resolve it manually.`, supportStatus: "unsupported" },
      warnings,
      auditEvents
    };
  }
  let remaining = profile.kind === "uses" ? Math.max(0, Math.min(profile.maxUses ?? 1, Math.floor(numericValue(current.remaining, profile.maxUses ?? 1)))) : undefined;
  let available = profile.kind === "uses" ? (remaining ?? 0) > 0 : current.available !== false;
  if (profile.kind === "roll" && Number.isFinite(numericValue(options.rechargeCheck, Number.NaN))) {
    const check = Math.floor(numericValue(options.rechargeCheck, 0));
    if (check < 1 || check > 6) {
      return { data, blocked: { code: "recharge_check_invalid", reason: "Recharge checks must be whole-number d6 results from 1 to 6." }, warnings, auditEvents };
    }
    available = check >= (profile.minimumRoll ?? 7) && check <= (profile.maximumRoll ?? 6);
    rechargeState[roll.id] = { ...current, recharge, available, lastCheck: check, checkedAt: now };
    auditEvents.push({
      code: available ? "recharge.available" : "recharge.unavailable",
      actorId: "",
      rollId: roll.id,
      message: `${roll.label} recharge check ${check} ${available ? "succeeded" : "failed"}`,
      data: { recharge, check }
    });
  }
  if (!available) {
    return {
      data: dnd5eSrdDataWithRulesEngineState(data, { ...rules, recharge: rechargeState }),
      blocked: { code: "recharge_unavailable", reason: `${roll.label} is not recharged (${recharge}).` },
      warnings,
      auditEvents
    };
  }
  if (profile.kind === "uses") {
    remaining = Math.max(0, (remaining ?? profile.maxUses ?? 1) - 1);
    rechargeState[roll.id] = { ...current, recharge, remaining, maxUses: profile.maxUses, available: remaining > 0, spentAt: now };
  } else {
    rechargeState[roll.id] = { ...current, recharge, available: false, spentAt: now };
  }
  rules.recharge = rechargeState;
  if (profile.kind === "roll" || remaining === 0) warnings.push(`${roll.label} will need recharge ${recharge} before it can be used again.`);
  return { data: dnd5eSrdDataWithRulesEngineState(data, rules), warnings, auditEvents };
}

function dnd5eSrdPendingReaction(actor: Actor, roll: QuickRoll, metadata: Record<string, unknown>): RulesResolutionPendingReaction | undefined {
  const reaction = stringValue(metadata.reaction) ?? (roll.id.includes("hellish-rebuke") ? "Hellish Rebuke reaction trigger" : undefined);
  if (!reaction) return undefined;
  return { actorId: actor.id, actionRollId: roll.id, reason: reaction };
}

function dnd5eSrdPendingChoice(metadata: Record<string, unknown>, options: RulesResolverOptions): RulesResolutionChoice | undefined {
  const found = dnd5eSrdChoiceGroups(metadata).find((choice) => choice.options.length > 0);
  if (!found) return undefined;
  const selected = dnd5eSrdResolvedChoice(metadata, options);
  if (selected?.kind === found.kind) return undefined;
  return { kind: found.kind, options: found.options, reason: "Choose one option before this action can be fully automated." };
}

function dnd5eSrdChoiceGroups(metadata: Record<string, unknown>): Array<{ kind: RulesResolutionChoice["kind"]; options: string[] }> {
  const damageTypeOptions = uniqueStrings([
    ...dnd5eSrdChoiceOptions(metadata.damageTypeOptions),
    ...(stringValue(metadata.damageType)?.toLowerCase() === "choice" ? dnd5eSrdChoiceOptions(metadata.damageTypes) : []),
    ...dnd5eSrdChoiceOptions(metadata.damageTypeChoices)
  ]);
  return [
    { kind: "effect", options: dnd5eSrdChoiceOptions(metadata.effectOptions) },
    { kind: "damageType", options: damageTypeOptions },
    { kind: "resistance", options: uniqueStrings([...dnd5eSrdChoiceOptions(metadata.resistanceChoice), ...dnd5eSrdChoiceOptions(metadata.resistanceChoices)]) }
  ];
}

function dnd5eSrdChoiceOptions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return uniqueStrings(value.map(dnd5eSrdChoiceOptionLabel).filter((option): option is string => Boolean(option)));
}

function dnd5eSrdChoiceOptionLabel(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  const record = recordValue(value);
  return stringValue(record.name) ?? stringValue(record.label) ?? stringValue(record.id) ?? stringValue(record.condition);
}

function dnd5eSrdResolvedChoice(metadata: Record<string, unknown>, options: RulesResolverOptions): { kind: RulesResolutionChoice["kind"]; value: string; options: string[] } | undefined {
  const selected = stringValue(options.effectChoice);
  if (!selected) return undefined;
  const normalizedSelected = selected.toLowerCase();
  for (const choice of dnd5eSrdChoiceGroups(metadata)) {
    const matched = choice.options.find((option) => option.toLowerCase() === normalizedSelected);
    if (matched) return { kind: choice.kind, value: matched, options: choice.options };
  }
  return undefined;
}

function dnd5eSrdSelectedEffectOption(metadata: Record<string, unknown>, options: RulesResolverOptions): Record<string, unknown> | undefined {
  const selected = dnd5eSrdResolvedChoice(metadata, options);
  if (selected?.kind !== "effect" || !Array.isArray(metadata.effectOptions)) return undefined;
  return metadata.effectOptions.map(recordValue).find((option) => dnd5eSrdChoiceOptionLabel(option)?.toLowerCase() === selected.value.toLowerCase());
}

function dnd5eSrdManualResolution(roll: QuickRoll, metadata: Record<string, unknown>, pendingChoice: RulesResolutionChoice | undefined, options: RulesResolverOptions): RulesActionResolutionResult["manualResolutionRequired"] | undefined {
  if (pendingChoice) return { reason: pendingChoice.reason, metadata, supportStatus: "manual" };
  if (metadata.requiresManualResolution === true) {
    return { reason: `${roll.label} has a selected SRD benefit that still needs GM/manual resolution.`, metadata, supportStatus: "manual" };
  }
  const damageTypes = dnd5eSrdRollEffectType(roll) === "damage"
    ? uniqueStrings([...dnd5eSrdDamageBreakdownTypes(metadata), ...dnd5eSrdDamageTypes(metadata, options)])
    : [];
  const unsupportedDamageTypes = damageTypes.filter((damageType) => !DND_5E_SRD_DAMAGE_TYPE_IDS.some((supported) => supported === damageType.toLowerCase()));
  if (unsupportedDamageTypes.length > 0) {
    return { reason: `${roll.label} uses unsupported damage type${unsupportedDamageTypes.length === 1 ? "" : "s"} ${unsupportedDamageTypes.join(", ")}; resolve it manually.`, metadata, supportStatus: "unsupported" };
  }
  if (damageTypes.length > 1) {
    const resolvedComponents = dnd5eSrdDamageBreakdownComponents(metadata);
    if (resolvedComponents.length !== damageTypes.length) return { reason: `${roll.label} has multiple typed damage components without an authoritative total for each component.`, metadata, supportStatus: "manual" };
  }
  const complexKeys = ["summon", "behaviorTable", "commandOptions", "spellcastingAbilityCheck", "blockedBy", "counteredBy", "rayRollFormula"];
  const hasComplexMetadata = complexKeys.some((key) => key in metadata);
  const effectType = stringValue(metadata.effectType);
  if (effectType === "utility" && dnd5eSrdUtilityTraits(metadata, options).hasTraits) return undefined;
  if (hasComplexMetadata || (roll.formula === "0" && effectType === "utility" && Object.keys(metadata).length > 0)) {
    return { reason: `${roll.label} has SRD metadata but still needs GM/manual resolution.`, metadata, supportStatus: "manual" };
  }
  return undefined;
}

function dnd5eSrdApplyTargetEffectResolution(
  target: Actor,
  targetItems: Item[],
  sourceActorId: string,
  roll: QuickRoll,
  metadata: Record<string, unknown>,
  rollTotal: number | undefined,
  saveOutcome: RulesSaveOutcome | undefined,
  options: RulesResolverOptions,
  combat: Combat | undefined,
  now: string
): { data: Record<string, unknown>; effects: RulesResolutionEffectResult[]; conditions: RulesResolutionConditionChange[]; pendingSaves: RulesResolutionPendingSave[]; auditEvents: RulesResolutionAuditEvent[]; concentrationCleanups: Dnd5eSrdConcentrationCleanup[] } | undefined {
  let data = cloneJsonRecord(target.data);
  const effects: RulesResolutionEffectResult[] = [];
  const conditions: RulesResolutionConditionChange[] = [];
  const pendingSaves: RulesResolutionPendingSave[] = [];
  const auditEvents: RulesResolutionAuditEvent[] = [];
  const concentrationCleanups: Dnd5eSrdConcentrationCleanup[] = [];

  const poolEffect = dnd5eSrdApplyRollTotalEffectResolution({ ...target, data }, targetItems, roll, metadata, rollTotal, saveOutcome, options, now);
  if (poolEffect) {
    data = poolEffect.data;
    effects.push(poolEffect.effect);
    if (poolEffect.condition) conditions.push(poolEffect.condition);
    if (poolEffect.pendingSave) pendingSaves.push(poolEffect.pendingSave);
    if (poolEffect.auditEvent) auditEvents.push(poolEffect.auditEvent);
    if (poolEffect.cleanup) concentrationCleanups.push(poolEffect.cleanup);
  }

  const conditionBefore = dnd5eSrdConditionIds(data.conditions);
  const conditionResult = dnd5eSrdApplyTargetConditionResolution({ ...target, data }, targetItems, sourceActorId, roll, metadata, saveOutcome, options, combat, now);
  if (conditionResult) {
    data = conditionResult.data;
    const conditionAfter = dnd5eSrdConditionIds(data.conditions);
    const resolvedChoice = dnd5eSrdResolvedChoice(metadata, options);
    for (const condition of conditionResult.conditions) {
      if (condition.operation !== "apply" || !condition.conditionId || !condition.conditionName) continue;
      effects.push({
        type: "condition",
        targetActorId: target.id,
        targetActorName: target.name,
        conditionId: condition.conditionId,
        conditionName: condition.conditionName,
        before: conditionBefore,
        after: conditionAfter,
        alreadyPresent: conditionBefore.includes(condition.conditionId),
        ...(resolvedChoice ? { effectChoice: resolvedChoice.value, choiceKind: resolvedChoice.kind } : {})
      });
    }
    conditions.push(...conditionResult.conditions);
    pendingSaves.push(...conditionResult.pendingSaves);
    auditEvents.push(...conditionResult.auditEvents);
  }

  const utilityResult = dnd5eSrdApplyUtilityEffectResolution({ ...target, data }, sourceActorId, roll, metadata, options, now);
  if (utilityResult) {
    data = utilityResult.data;
    effects.push(utilityResult.effect);
    auditEvents.push(utilityResult.auditEvent);
  }

  if (effects.length === 0 && conditions.length === 0 && pendingSaves.length === 0 && auditEvents.length === 0) return undefined;
  return { data, effects, conditions, pendingSaves, auditEvents, concentrationCleanups };
}

function dnd5eSrdUtilityTraits(metadata: Record<string, unknown>, options: RulesResolverOptions): { resistance: string[]; immunity: string[]; vulnerability: string[]; hasTraits: boolean } {
  const selected = dnd5eSrdResolvedChoice(metadata, options);
  const selectedEffectOption = dnd5eSrdSelectedEffectOption(metadata, options);
  const traitSource = selected?.kind === "effect" && Array.isArray(metadata.effectOptions) ? selectedEffectOption ?? {} : metadata;
  const resistance = uniqueStrings([
    ...normalizeStringArray(traitSource.resistance).map((value) => value.toLowerCase()),
    ...(selected?.kind === "resistance" ? [selected.value.toLowerCase()] : [])
  ]);
  const immunity = uniqueStrings([...normalizeStringArray(traitSource.immunity), ...normalizeStringArray(traitSource.immunities)].map((value) => value.toLowerCase()));
  const vulnerability = uniqueStrings([...normalizeStringArray(traitSource.vulnerability), ...normalizeStringArray(traitSource.vulnerabilities)].map((value) => value.toLowerCase()));
  return { resistance, immunity, vulnerability, hasTraits: resistance.length > 0 || immunity.length > 0 || vulnerability.length > 0 };
}

function dnd5eSrdApplyUtilityEffectResolution(
  target: Actor,
  sourceActorId: string,
  roll: QuickRoll,
  metadata: Record<string, unknown>,
  options: RulesResolverOptions,
  now: string
): { data: Record<string, unknown>; effect: RulesResolutionEffectResult; auditEvent: RulesResolutionAuditEvent } | undefined {
  const traits = dnd5eSrdUtilityTraits(metadata, options);
  if (!traits.hasTraits) return undefined;
  const resolvedChoice = dnd5eSrdResolvedChoice(metadata, options);
  const duration = stringValue(metadata.duration);
  const rules = dnd5eSrdRulesEngineState(target.data);
  const activeEffects = Array.isArray(rules.activeEffects) ? rules.activeEffects.map((effect) => cloneJsonRecord(recordValue(effect))) : [];
  const nextEffect = {
    id: `${roll.id}:${target.id}:${now}`,
    rollId: roll.id,
    label: roll.label,
    sourceActorId,
    targetActorId: target.id,
    startedAt: now,
    ...(metadata.concentration === true ? { concentration: true } : {}),
    ...(duration ? { duration } : {}),
    ...(traits.resistance.length > 0 ? { resistance: traits.resistance } : {}),
    ...(traits.immunity.length > 0 ? { immunity: traits.immunity } : {}),
    ...(traits.vulnerability.length > 0 ? { vulnerability: traits.vulnerability } : {}),
    ...(resolvedChoice ? { effectChoice: resolvedChoice.value, choiceKind: resolvedChoice.kind } : {})
  };
  rules.activeEffects = [...activeEffects.filter((effect) => stringValue(effect.id) !== nextEffect.id), nextEffect];
  return {
    data: dnd5eSrdDataWithRulesEngineState(target.data, rules),
    effect: {
      type: "utility",
      targetActorId: target.id,
      targetActorName: target.name,
      ...(duration ? { duration } : {}),
      ...(traits.resistance.length > 0 ? { resistance: traits.resistance } : {}),
      ...(traits.immunity.length > 0 ? { immunity: traits.immunity } : {}),
      ...(traits.vulnerability.length > 0 ? { vulnerability: traits.vulnerability } : {}),
      ...(resolvedChoice ? { effectChoice: resolvedChoice.value, choiceKind: resolvedChoice.kind } : {})
    },
    auditEvent: {
      code: "utility.applied",
      actorId: sourceActorId,
      targetActorId: target.id,
      rollId: roll.id,
      message: `${roll.label} applied utility traits to ${target.name}`,
      data: nextEffect
    }
  };
}


function dnd5eSrdDamageDefenseValues(data: Record<string, unknown>, keys: string[]): string[] {
  return uniqueStrings(keys.flatMap((key) => {
    const value = data[key];
    if (typeof value === "string") return dnd5eSrdSplitDamageTypes(value);
    return normalizeStringArray(value).flatMap(dnd5eSrdSplitDamageTypes);
  }).map((value) => value.toLowerCase()));
}

function dnd5eSrdMonsterTraitDamageDefenses(actor: Actor): { resistance: string[]; immunity: string[]; vulnerability: string[] } {
  const statBlock = recordValue(recordValue(actor.data.monster).statBlock);
  const traits = Array.isArray(statBlock.traits) ? statBlock.traits.map((trait) => recordValue(trait)) : [];
  const result = { resistance: [] as string[], immunity: [] as string[], vulnerability: [] as string[] };
  for (const trait of traits) {
    const text = `${stringValue(trait.name) ?? ""}. ${stringValue(trait.summary) ?? ""}`.toLowerCase();
    for (const damageType of DND_5E_SRD_DAMAGE_TYPE_IDS) {
      const escapedType = damageType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp(`(?:${escapedType} immunity|immune to [^.]*\\b${escapedType}\\b[^.]* damage)`).test(text)) result.immunity.push(damageType);
      if (new RegExp(`(?:${escapedType} resistance|resistant to [^.]*\\b${escapedType}\\b[^.]* damage)`).test(text)) result.resistance.push(damageType);
      if (new RegExp(`(?:${escapedType} vulnerability|vulnerable to [^.]*\\b${escapedType}\\b[^.]* damage)`).test(text)) result.vulnerability.push(damageType);
    }
  }
  return {
    resistance: uniqueStrings(result.resistance),
    immunity: uniqueStrings(result.immunity),
    vulnerability: uniqueStrings(result.vulnerability)
  };
}

function dnd5eSrdActorDamageDefenses(actor: Actor, items: Item[] = []): { resistance: string[]; immunity: string[]; vulnerability: string[] } {
  const rules = dnd5eSrdRulesEngineState(actor.data);
  const activeEffects = Array.isArray(rules.activeEffects) ? rules.activeEffects.map((effect) => recordValue(effect)) : [];
  const activeItems = items
    .filter((item) => itemBelongsToActor(actor, item))
    .filter((item) => itemQuantity(recordValue(item.data)) > 0)
    .filter((item) => recordValue(item.data).equipped !== false)
    .filter((item) => dnd5eSrdItemModifiersAreActive(actor, item))
    .map((item) => recordValue(item.data));
  const monster = dnd5eSrdMonsterTraitDamageDefenses(actor);
  return {
    resistance: uniqueStrings([
      ...dnd5eSrdDamageDefenseValues(actor.data, ["resistance", "resistances", "damageResistance", "damageResistances"]),
      ...activeEffects.flatMap((effect) => dnd5eSrdDamageDefenseValues(effect, ["resistance", "resistances"])),
      ...activeItems.flatMap((item) => dnd5eSrdDamageDefenseValues(item, ["resistance", "resistances", "damageResistance", "damageResistances"])),
      ...monster.resistance
    ]),
    immunity: uniqueStrings([
      ...dnd5eSrdDamageDefenseValues(actor.data, ["immunity", "immunities", "damageImmunity", "damageImmunities"]),
      ...activeEffects.flatMap((effect) => dnd5eSrdDamageDefenseValues(effect, ["immunity", "immunities"])),
      ...activeItems.flatMap((item) => dnd5eSrdDamageDefenseValues(item, ["immunity", "immunities", "damageImmunity", "damageImmunities"])),
      ...monster.immunity
    ]),
    vulnerability: uniqueStrings([
      ...dnd5eSrdDamageDefenseValues(actor.data, ["vulnerability", "vulnerabilities", "damageVulnerability", "damageVulnerabilities"]),
      ...activeEffects.flatMap((effect) => dnd5eSrdDamageDefenseValues(effect, ["vulnerability", "vulnerabilities"])),
      ...activeItems.flatMap((item) => dnd5eSrdDamageDefenseValues(item, ["vulnerability", "vulnerabilities", "damageVulnerability", "damageVulnerabilities"])),
      ...monster.vulnerability
    ])
  };
}

function dnd5eSrdAdjustedTypedDamage(actor: Actor, items: Item[], amount: number, damageTypes: string[]): { amount: number; resistance: string[]; immunity: string[]; vulnerability: string[] } {
  const result = { amount, resistance: [] as string[], immunity: [] as string[], vulnerability: [] as string[] };
  // A single combined total with multiple damage types cannot be partitioned
  // safely. Keep it unmodified so the existing GM/manual path remains usable.
  if (damageTypes.length !== 1) return result;
  const damageType = damageTypes[0]!.toLowerCase();
  const defenses = dnd5eSrdActorDamageDefenses(actor, items);
  if (defenses.immunity.includes(damageType)) {
    result.immunity = [damageType];
    result.amount = 0;
    return result;
  }
  if (defenses.resistance.includes(damageType)) {
    result.resistance = [damageType];
    result.amount = Math.floor(result.amount / 2);
  }
  if (defenses.vulnerability.includes(damageType)) {
    result.vulnerability = [damageType];
    result.amount *= 2;
  }
  return result;
}

function dnd5eSrdTemporaryHitPoints(data: Record<string, unknown>): { key: "temporaryHitPoints" | "temporaryHp" | "tempHp"; current: number; record?: Record<string, unknown> } {
  for (const key of ["temporaryHitPoints", "temporaryHp", "tempHp"] as const) {
    if (!(key in data)) continue;
    const value = data[key];
    const record = recordValue(value);
    const current = typeof value === "number" ? value : numericValue(record.current, 0);
    return { key, current: Math.max(0, Math.floor(current)), ...(typeof value === "object" && value !== null ? { record } : {}) };
  }
  return { key: "temporaryHitPoints", current: 0 };
}

export function dnd5eSrdResolveDamageComponents(
  actor: Actor,
  items: Item[],
  components: readonly Dnd5eSrdDamageComponent[],
  options: { criticalHit?: boolean } = {}
): Dnd5eSrdDamageResolution {
  const hp = recordValue(actor.data.hp);
  const current = numericValue(hp.current, Number.NaN);
  const max = numericValue(hp.max, Number.NaN);
  if (!Number.isFinite(current) || !Number.isFinite(max)) throw new Error("Damage resolution requires finite current and maximum Hit Points");
  const temporaryHitPoints = dnd5eSrdTemporaryHitPoints(actor.data);
  const defenses = dnd5eSrdActorDamageDefenses(actor, items);
  const deathSaves = recordValue(actor.data.deathSaves);
  return resolveDnd5eSrdDamageComponents({
    actor,
    hitPoints: { current, max },
    temporaryHitPoints: temporaryHitPoints.current,
    components,
    defenses,
    deathSaves: { successes: numericValue(deathSaves.successes, 0), failures: numericValue(deathSaves.failures, 0) },
    criticalHit: options.criticalHit
  });
}

function dnd5eSrdApplyRollTotalEffectResolution(
  target: Actor,
  targetItems: Item[],
  roll: QuickRoll,
  metadata: Record<string, unknown>,
  rollTotal: number | undefined,
  saveOutcome: RulesSaveOutcome | undefined,
  options: RulesResolverOptions,
  now: string
): { data: Record<string, unknown>; effect: RulesResolutionEffectResult; pendingSave?: RulesResolutionPendingSave; condition?: RulesResolutionConditionChange; auditEvent?: RulesResolutionAuditEvent; cleanup?: Dnd5eSrdConcentrationCleanup } | undefined {
  const type = dnd5eSrdRollEffectType(roll);
  if (!type || !Number.isFinite(numericValue(rollTotal, Number.NaN))) return undefined;
  const damageTypes = type === "damage" ? uniqueStrings([...dnd5eSrdDamageBreakdownTypes(metadata), ...dnd5eSrdDamageTypes(metadata, options)]) : [];
  if (damageTypes.some((damageType) => !DND_5E_SRD_DAMAGE_TYPE_IDS.some((supported) => supported === damageType.toLowerCase()))) return undefined;
  const damageComponents = type === "damage" ? dnd5eSrdDamageBreakdownComponents(metadata) : [];
  if (damageTypes.length > 1 && damageComponents.length !== damageTypes.length) return undefined;
  const saveAbility = stringValue(recordValue(metadata.save).ability);
  if (saveAbility && !saveOutcome) return undefined;
  const adjustedTotal = dnd5eSrdRollEffectTotalForSave(type, metadata, numericValue(rollTotal, 0), saveOutcome);
  if (adjustedTotal === undefined) return undefined;
  const temporaryHitPointHealing = type === "healing" && (
    stringValue(metadata.healing)?.toLowerCase() === "temporaryhitpoints" ||
    metadata.temporaryHitPoints !== undefined ||
    metadata.temporaryHitPointsFormula !== undefined
  );
  if (temporaryHitPointHealing) {
    const temporaryHitPoints = dnd5eSrdTemporaryHitPoints(target.data);
    const amount = Math.max(0, Math.floor(adjustedTotal));
    const after = Math.max(temporaryHitPoints.current, amount);
    const data = {
      ...target.data,
      [temporaryHitPoints.key]: temporaryHitPoints.record ? { ...temporaryHitPoints.record, current: after } : after
    };
    return {
      data,
      effect: {
        type: "healing",
        targetActorId: target.id,
        targetActorName: target.name,
        pool: temporaryHitPoints.key,
        amount,
        before: temporaryHitPoints.current,
        after,
        max: after
      }
    };
  }
  const pool = dnd5eSrdEffectPool(target);
  if (!pool) return undefined;
  const poolValue = recordValue(target.data[pool]);
  const current = numericValue(poolValue.current, Number.NaN);
  const max = numericValue(poolValue.max, Number.NaN);
  if (!Number.isFinite(current) || !Number.isFinite(max)) return undefined;
  const damageResolution = type === "damage"
    ? dnd5eSrdResolveDamageComponents(
        target,
        targetItems,
        damageComponents.length > 0
          ? damageComponents.map((component) => ({ ...component, amount: dnd5eSrdRollEffectTotalForSave("damage", metadata, component.amount, saveOutcome) ?? 0 }))
          : [{ amount: Math.max(0, Math.floor(adjustedTotal)), damageType: damageTypes[0] ?? "untyped" }],
        { criticalHit: options.criticalHit === true || metadata.criticalHit === true }
      )
    : undefined;
  const typedDamage = damageResolution
    ? {
        amount: damageResolution.totalDamage,
        resistance: damageResolution.components.filter((component) => component.defense === "resistance" || component.defense === "resistance-and-vulnerability").map((component) => component.damageType),
        immunity: damageResolution.components.filter((component) => component.defense === "immunity").map((component) => component.damageType),
        vulnerability: damageResolution.components.filter((component) => component.defense === "vulnerability" || component.defense === "resistance-and-vulnerability").map((component) => component.damageType)
      }
    : { amount: Math.max(0, Math.floor(adjustedTotal)), resistance: [] as string[], immunity: [] as string[], vulnerability: [] as string[] };
  const targetIsDead = ["dead", "defeated"].includes(stringValue(target.data.lifeState)?.trim().toLowerCase() ?? "") || normalizeConditionRecords(target.data.conditions).some((entry) => entry.id === "dead");
  const revivesDead = type === "healing" && metadata.revivesDead === true;
  const reviveHitPoints = revivesDead ? Math.max(0, Math.floor(numericValue(metadata.reviveHitPoints, 0))) : 0;
  const amount = type === "healing" && targetIsDead ? revivesDead ? Math.max(typedDamage.amount, reviveHitPoints) : 0 : typedDamage.amount;
  const temporaryHitPoints = dnd5eSrdTemporaryHitPoints(target.data);
  const absorbedByTemporaryHitPoints = damageResolution?.absorbedByTemporaryHitPoints ?? 0;
  const after = type === "healing" ? Math.min(max, current + amount) : damageResolution?.hitPointsAfter ?? current;
  let data: Record<string, unknown> = {
    ...target.data,
    [pool]: {
      ...poolValue,
      current: after
    }
  };
  if (type === "damage" && damageResolution && temporaryHitPoints.current !== damageResolution.temporaryHitPointsAfter) {
    const remaining = damageResolution.temporaryHitPointsAfter;
    data = {
      ...data,
      [temporaryHitPoints.key]: temporaryHitPoints.record ? { ...temporaryHitPoints.record, current: remaining } : remaining
    };
  }
  let pendingSave: RulesResolutionPendingSave | undefined;
  let condition: RulesResolutionConditionChange | undefined;
  let auditEvent: RulesResolutionAuditEvent | undefined;
  let cleanup: Dnd5eSrdConcentrationCleanup | undefined;
  if (type === "damage" && damageResolution && damageResolution.totalDamage > 0) {
    const transient = new Set(["unconscious", "stable", "dead"]);
    const nextConditions = normalizeConditionRecords(data.conditions).filter((entry) => !transient.has(entry.id));
    for (const conditionId of damageResolution.lifecycle.conditionIds) nextConditions.push({ id: conditionId, appliedAt: now });
    data = {
      ...data,
      conditions: nextConditions,
      deathSaves: {
        successes: damageResolution.lifecycle.deathSaveSuccesses,
        failures: damageResolution.lifecycle.deathSaveFailures
      },
      lifeState: damageResolution.lifecycle.state,
      ...(damageResolution.lifecycle.state === "defeated" || damageResolution.lifecycle.state === "dead" ? { defeated: true } : {})
    };
    const conditionId = damageResolution.lifecycle.conditionIds[0];
    if (conditionId) {
      condition = {
        actorId: target.id,
        operation: "apply",
        conditionId,
        conditionName: titleCaseWords(conditionId),
        reason: damageResolution.lifecycle.massiveDamage ? "Massive damage caused instant death" : `Damage reduced ${target.name} to 0 Hit Points`
      };
    }
  } else if (type === "healing" && after > 0 && (current === 0 || (targetIsDead && revivesDead))) {
    const transient = new Set(["unconscious", "stable", ...(targetIsDead && revivesDead ? ["dead"] : [])]);
    data = {
      ...data,
      conditions: normalizeConditionRecords(data.conditions).filter((entry) => !transient.has(entry.id)),
      deathSaves: { successes: 0, failures: 0 },
      lifeState: "conscious",
      defeated: false
    };
  }
  if (type === "damage" && amount > 0) {
    const concentration = resolveDnd5eSrdConcentrationDamage({ ...target, data }, amount, options.saveOutcomes?.[`${target.id}:concentration`], now, roll.id);
    data = concentration.data;
    pendingSave = concentration.pendingSave;
    condition = concentration.condition ?? condition;
    auditEvent = concentration.auditEvent;
    cleanup = concentration.cleanup;
  }
  const resolvedChoice = dnd5eSrdResolvedChoice(metadata, options);
  return {
    data,
    effect: {
      type,
      targetActorId: target.id,
      targetActorName: target.name,
      pool,
      amount,
      before: current,
      after,
      max,
      ...(damageTypes.length === 1 ? { damageType: damageTypes[0] } : {}),
      ...(damageTypes.length > 1 ? { damageTypes } : {}),
      ...(typedDamage.resistance.length > 0 ? { resistance: typedDamage.resistance } : {}),
      ...(typedDamage.immunity.length > 0 ? { immunity: typedDamage.immunity } : {}),
      ...(typedDamage.vulnerability.length > 0 ? { vulnerability: typedDamage.vulnerability } : {}),
      ...(resolvedChoice ? { effectChoice: resolvedChoice.value, choiceKind: resolvedChoice.kind } : {})
    },
    ...(pendingSave ? { pendingSave } : {}),
    ...(condition ? { condition } : {}),
    ...(auditEvent ? { auditEvent } : {}),
    ...(cleanup ? { cleanup } : {})
  };
}

function dnd5eSrdRollEffectType(roll: QuickRoll): "damage" | "healing" | undefined {
  const id = roll.id.toLowerCase();
  const label = roll.label.toLowerCase();
  if (id.endsWith("-healing") || /\bhealing\b/.test(label)) return "healing";
  if (id.endsWith("-damage") || /\bdamage\b/.test(label)) return "damage";
  return undefined;
}

function dnd5eSrdRollEffectTotalForSave(type: "damage" | "healing", metadata: Record<string, unknown>, total: number, saveOutcome?: RulesSaveOutcome): number | undefined {
  if (saveOutcome !== "success") return total;
  const success = stringValue(recordValue(metadata.save).success)?.toLowerCase() ?? "";
  if (success.includes("half")) return Math.floor(total / 2);
  if (type === "damage") return 0;
  return undefined;
}

function dnd5eSrdDamageTypes(metadata: Record<string, unknown>, options: RulesResolverOptions): string[] {
  const selected = dnd5eSrdResolvedChoice(metadata, options);
  if (selected?.kind === "damageType") return [selected.value.toLowerCase()];
  const damageType = stringValue(metadata.damageType);
  if (damageType && damageType.toLowerCase() !== "choice") return dnd5eSrdSplitDamageTypes(damageType);
  const singleOption = dnd5eSrdChoiceOptions(metadata.damageTypes);
  return singleOption.length === 1 ? [singleOption[0]!.toLowerCase()] : [];
}

function dnd5eSrdDamageBreakdownTypes(metadata: Record<string, unknown>): string[] {
  return Object.keys(recordValue(metadata.damageBreakdown)).map((damageType) => damageType.toLowerCase());
}

function dnd5eSrdDamageBreakdownComponents(metadata: Record<string, unknown>): Dnd5eSrdDamageComponent[] {
  return Object.entries(recordValue(metadata.damageBreakdown)).flatMap(([damageType, rawAmount]) => {
    const amount = numericValue(rawAmount, Number.NaN);
    return Number.isInteger(amount) && amount >= 0 ? [{ damageType: damageType.toLowerCase(), amount }] : [];
  });
}

function dnd5eSrdSplitDamageTypes(value: string): string[] {
  return uniqueStrings(
    value
      .split(/[\/,]/)
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  );
}

function dnd5eSrdEffectPool(actor: Actor): "hp" | undefined {
  const hp = recordValue(actor.data.hp);
  return Number.isFinite(numericValue(hp.current, Number.NaN)) && Number.isFinite(numericValue(hp.max, Number.NaN)) ? "hp" : undefined;
}

function dnd5eSrdConditionIds(value: unknown): string[] {
  return normalizeConditionRecords(value).map((condition) => condition.id);
}

function dnd5eSrdApplyTargetConditionResolution(
  target: Actor,
  targetItems: Item[],
  sourceActorId: string,
  roll: QuickRoll,
  metadata: Record<string, unknown>,
  saveOutcome: RulesSaveOutcome | undefined,
  options: RulesResolverOptions,
  combat: Combat | undefined,
  now: string
): { data: Record<string, unknown>; conditions: RulesResolutionConditionChange[]; pendingSaves: RulesResolutionPendingSave[]; auditEvents: RulesResolutionAuditEvent[] } | undefined {
  const conditionNames = dnd5eSrdConditionNamesFromMetadata(metadata, options);
  if (conditionNames.length === 0) return undefined;
  const save = recordValue(metadata.save);
  const saveAbility = stringValue(save.ability) ?? stringValue(metadata.repeatSaveAbility);
  const saveDc = Number.isFinite(numericValue(save.dc, Number.NaN)) ? numericValue(save.dc, Number.NaN) : undefined;
  if (saveAbility && saveOutcome !== "failure") return undefined;
  const requestedConditionIds = conditionNames.map(dnd5eSrdConditionId);
  const immunities = new Set(dnd5eSrdConditionImmunities(target, targetItems));
  const conditionIds = requestedConditionIds.filter((conditionId) => !immunities.has(conditionId));
  const appliedConditionNames = conditionNames.filter((_conditionName, index) => conditionIds.includes(requestedConditionIds[index]!));
  const immunityAuditEvents: RulesResolutionAuditEvent[] = requestedConditionIds.flatMap((conditionId, index) => immunities.has(conditionId) ? [{
    code: "condition.immune",
    actorId: sourceActorId,
    targetActorId: target.id,
    rollId: roll.id,
    message: `${target.name} is immune to ${conditionNames[index] ?? titleCaseWords(conditionId)}`,
    data: { conditionId }
  }] : []);
  if (conditionIds.length === 0) return { data: target.data, conditions: [], pendingSaves: [], auditEvents: immunityAuditEvents };
  const duration = stringValue(metadata.conditionDuration) ?? stringValue(metadata.duration);
  const durationRounds = dnd5eSrdDurationRounds(duration);
  const repeatSave = dnd5eSrdRepeatSaveTiming(metadata);
  const expiresAtRound = durationRounds && combat ? combat.round + durationRounds : undefined;
  const managedSchedule = dnd5eSrdManagedEndTurnRepeatSaveSchedule({
    targetActorId: target.id,
    repeatSave,
    saveAbility,
    ...(saveDc !== undefined ? { saveDc } : {}),
    ...(durationRounds !== undefined ? { durationRounds } : {}),
    ...(combat ? { combat } : {})
  });
  const resolvedChoice = dnd5eSrdResolvedChoice(metadata, options);
  const rules = dnd5eSrdRulesEngineState(target.data);
  const activeEffects = Array.isArray(rules.activeEffects) ? rules.activeEffects.map((effect) => cloneJsonRecord(recordValue(effect))) : [];
  const existingConditionIds = dnd5eSrdConditionIds(target.data.conditions);
  const ownedConditionIds = conditionIds.filter((conditionId) => !existingConditionIds.includes(conditionId));
  const nextEffect = {
    id: `${roll.id}:${target.id}:${now}`,
    rollId: roll.id,
    label: roll.label,
    sourceActorId,
    targetActorId: target.id,
    conditionIds,
    conditionNames: appliedConditionNames,
    ownedConditionIds,
    startedAt: now,
    ...(metadata.concentration === true ? { concentration: true } : {}),
    ...(duration ? { duration } : {}),
    ...(durationRounds ? { durationRounds } : {}),
    ...(expiresAtRound ? { expiresAtRound } : {}),
    ...(repeatSave ? { repeatSave } : {}),
    ...(managedSchedule ? { schedule: managedSchedule, managedLifecycle: "end-turn-repeat-save-v1" } : {}),
    ...(saveAbility ? { saveAbility } : {}),
    ...(saveDc !== undefined ? { saveDc } : {}),
    ...(resolvedChoice ? { effectChoice: resolvedChoice.value, choiceKind: resolvedChoice.kind } : {})
  };
  rules.activeEffects = [...activeEffects.filter((effect) => stringValue(effect.id) !== nextEffect.id), nextEffect];
  let data = dnd5eSrdDataWithRulesEngineState(target.data, rules);
  for (const conditionId of conditionIds) {
    data = applyDnd5eSrdCondition({ ...target, data }, conditionId, now);
  }
  const pendingSaves: RulesResolutionPendingSave[] = repeatSave && saveAbility
    ? [
        {
          actorId: target.id,
          ability: saveAbility,
          ...(saveDc !== undefined ? { dc: saveDc } : {}),
          reason: `${roll.label} grants a repeat save (${repeatSave})`,
          success: "ends effect",
          recurring: true,
          timing: repeatSave,
          conditionIds
        }
      ]
    : [];
  const reasonParts = [duration ? `duration ${duration}` : undefined, repeatSave ? `repeat save ${repeatSave}` : undefined].filter((part): part is string => Boolean(part));
  return {
    data,
    conditions: appliedConditionNames.map((conditionName, index) => ({
      actorId: target.id,
      operation: "apply",
      conditionId: conditionIds[index],
      conditionName,
      ...(duration ? { duration } : {}),
      ...(durationRounds ? { durationRounds } : {}),
      ...(expiresAtRound ? { expiresAtRound } : {}),
      ...(repeatSave ? { repeatSave } : {}),
      reason: reasonParts.length > 0 ? `${roll.label} applies ${conditionName} (${reasonParts.join(", ")})` : `${roll.label} applies ${conditionName}`
    })),
    pendingSaves,
    auditEvents: [...immunityAuditEvents,
      {
        code: "condition.applied",
        actorId: sourceActorId,
        targetActorId: target.id,
        rollId: roll.id,
        message: `${roll.label} applied ${appliedConditionNames.join(", ")} to ${target.name}`,
        data: nextEffect
      }
    ]
  };
}

function dnd5eSrdConditionNamesFromMetadata(metadata: Record<string, unknown>, options: RulesResolverOptions): string[] {
  const failure = recordValue(metadata.failure);
  const selectedEffectOption = dnd5eSrdSelectedEffectOption(metadata, options);
  return uniqueStrings([
    ...dnd5eSrdSplitConditionNames(stringValue(metadata.condition)),
    ...dnd5eSrdSplitConditionNames(stringValue(failure.condition)),
    ...dnd5eSrdSplitConditionNames(stringValue(selectedEffectOption?.condition)),
    ...normalizeStringArray(metadata.conditions).flatMap(dnd5eSrdSplitConditionNames),
    ...normalizeStringArray(metadata.additionalConditions).flatMap(dnd5eSrdSplitConditionNames),
    ...normalizeStringArray(selectedEffectOption?.conditions).flatMap(dnd5eSrdSplitConditionNames),
    ...normalizeStringArray(selectedEffectOption?.additionalConditions).flatMap(dnd5eSrdSplitConditionNames)
  ]);
}

function dnd5eSrdSplitConditionNames(value: string | undefined): string[] {
  return value
    ? value
        .split(/[\/,]/)
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
}

function dnd5eSrdConditionId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function dnd5eSrdDurationRounds(duration: string | undefined): number | undefined {
  if (!duration) return undefined;
  const normalized = duration.toLowerCase().replace(/^up to\s+/, "").trim();
  if (normalized.includes("current turn") || normalized.includes("next turn")) return 1;
  const match = normalized.match(/(\d+)\s*(round|minute|hour|day)s?/);
  if (!match) return undefined;
  const amount = Math.max(1, Math.floor(Number(match[1])));
  const unit = match[2];
  if (unit === "round") return amount;
  if (unit === "minute") return amount * 10;
  if (unit === "hour") return amount * 600;
  return amount * 14_400;
}

function dnd5eSrdRepeatSaveTiming(metadata: Record<string, unknown>): string | undefined {
  const repeatSave = metadata.repeatSave;
  if (typeof repeatSave === "string" && repeatSave.trim()) return repeatSave.trim();
  const repeatSaveRecord = recordValue(repeatSave);
  const repeatSaveTiming = stringValue(repeatSaveRecord.timing);
  if (repeatSaveTiming) return repeatSaveTiming;
  const timing = metadata.repeatSaveTiming;
  if (typeof timing === "string" && timing.trim()) return timing.trim();
  const timingValues = normalizeStringArray(timing);
  return timingValues.length > 0 ? timingValues.join(", ") : undefined;
}

function dnd5eSrdRulesEngineState(data: Record<string, unknown>): Record<string, unknown> {
  return cloneJsonRecord(recordValue(data.rulesEngine));
}

function dnd5eSrdDataWithRulesEngineState(data: Record<string, unknown>, rules: Record<string, unknown>): Record<string, unknown> {
  return { ...data, rulesEngine: rules };
}

function dnd5eSrdAttunementStateForData(data: Record<string, unknown>): Dnd5eSrdAttunementState {
  const rules = dnd5eSrdRulesEngineState(data);
  const source = normalizeStringArray(data.attunedItemIds).length > 0 ? data.attunedItemIds : rules.attunedItemIds;
  const attunedItemIds = uniqueStrings(normalizeStringArray(source));
  const pseudoActor = { data } as Actor;
  const limit = dnd5eSrdAttunementLimit(pseudoActor);
  const overLimitBy = Math.max(0, attunedItemIds.length - limit);
  const overrideReason = stringValue(recordValue(rules.attunementOverride).reason);
  const activeAttunedItemIds = overrideReason ? [...attunedItemIds] : attunedItemIds.slice(0, limit);
  const inactiveAttunedItemIds = attunedItemIds.filter((itemId) => !activeAttunedItemIds.includes(itemId));
  return {
    limit,
    attunedItemIds,
    activeAttunedItemIds,
    inactiveAttunedItemIds,
    overLimitBy,
    canAttuneMore: attunedItemIds.length < limit,
    ...(overrideReason ? { overrideReason } : {})
  };
}

export function applyDnd5eSrdAttunement(
  actor: Actor,
  item: Item,
  attuned: boolean,
  options: Dnd5eSrdAttunementChangeOptions = {}
): Record<string, unknown> {
  const normalizedItemId = item.id.trim();
  if (!normalizedItemId) throw new Error("An item is required to change attunement");
  if (!itemBelongsToActor(actor, item) || item.campaignId !== actor.campaignId || item.systemId !== actor.systemId) {
    throw new Error(`${item.name || normalizedItemId} does not belong to ${actor.name}`);
  }
  if (!dnd5eSrdItemRequiresAttunement(item)) throw new Error(`${item.name || normalizedItemId} does not require attunement`);
  if (attuned) {
    const prerequisite = dnd5eSrdAttunementPrerequisite(actor, item);
    if (!prerequisite.eligible && !stringValue(options.overrideReason)) throw new Error(prerequisite.reason ?? `${actor.name} does not meet the attunement prerequisite for ${item.name}`);
  } else {
    const itemData = recordValue(item.data);
    if ((booleanValue(itemData.cursed) || booleanValue(itemData.cursePersistsAfterRemovingShield) || booleanValue(itemData.cannotUnattune)) && !options.breakCurse) {
      throw new Error(`${item.name || normalizedItemId} is cursed and cannot be unattuned until the curse is broken`);
    }
  }
  const state = dnd5eSrdAttunementStateForData(actor.data);
  const isAdding = attuned && !state.attunedItemIds.includes(normalizedItemId);
  const nextIds = state.attunedItemIds.filter((candidate) => candidate !== normalizedItemId);
  if (isAdding) nextIds.push(normalizedItemId);
  const overrideReason = stringValue(options.overrideReason)?.trim() || state.overrideReason;
  if (isAdding && nextIds.length > state.limit && !overrideReason) {
    throw new Error(`Attuning ${normalizedItemId} would exceed the attunement limit of ${state.limit}; an override reason is required`);
  }
  const rules = dnd5eSrdRulesEngineState(actor.data);
  rules.attunedItemIds = nextIds;
  if (nextIds.length > state.limit && overrideReason) rules.attunementOverride = { reason: overrideReason };
  else delete rules.attunementOverride;
  const data: Record<string, unknown> = { ...actor.data, rulesEngine: rules };
  if (normalizeStringArray(actor.data.attunedItemIds).length > 0) data.attunedItemIds = nextIds;
  return data;
}

const DND_5E_SRD_SPELLCASTER_CLASSES = new Set(["bard", "cleric", "druid", "paladin", "ranger", "sorcerer", "warlock", "wizard"]);
const DND_5E_SRD_CLASS_NAMES = [...Object.keys(dnd5eSrdMulticlassPrerequisites)];

/**
 * Evaluates prerequisites that the bundled SRD data can represent without
 * guessing. Unknown/homebrew requirement prose is preserved and reported as
 * unsupported so callers can leave it to the GM instead of rejecting it on a
 * brittle text interpretation.
 */
export function dnd5eSrdAttunementPrerequisite(actor: Actor, item: Item): Dnd5eSrdAttunementPrerequisiteResult {
  const requirement = stringValue(recordValue(item.data).attunementRequirement)?.trim();
  if (!requirement) return { supported: true, eligible: true };
  const normalized = requirement.toLowerCase();
  const actorClasses = new Set(dnd5eSrdActorClassLevels(actor).map((entry) => entry.className.toLowerCase()));
  if (normalized === "spellcaster") {
    const spellSlots = recordValue(actor.data.spellSlots);
    const eligible = [...actorClasses].some((className) => DND_5E_SRD_SPELLCASTER_CLASSES.has(className)) || Object.keys(spellSlots).length > 0 || Object.keys(recordValue(actor.data.spellcasting)).length > 0;
    return {
      requirement,
      supported: true,
      eligible,
      ...(eligible ? {} : { reason: `${item.name} requires attunement by a spellcaster` })
    };
  }
  const requiredClasses = DND_5E_SRD_CLASS_NAMES.filter((className) => new RegExp(`\\b${className}\\b`, "i").test(requirement));
  const remainder = requiredClasses.reduce((value, className) => value.replace(new RegExp(`\\b${className}\\b`, "gi"), ""), requirement)
    .replace(/\bor\b/gi, "")
    .replace(/[,&/\s]+/g, "");
  if (requiredClasses.length > 0 && remainder.length === 0) {
    const eligible = requiredClasses.some((className) => actorClasses.has(className.toLowerCase()));
    return {
      requirement,
      supported: true,
      eligible,
      ...(eligible ? {} : { reason: `${item.name} requires attunement by ${requirement}` })
    };
  }
  const species = stringValue(actor.data.species) ?? stringValue(recordValue(actor.data.origin).species);
  if (species && normalized === species.toLowerCase()) return { requirement, supported: true, eligible: true };
  const knownSpecies = ["dragonborn", "dwarf", "elf", "gnome", "goliath", "halfling", "human", "orc", "tiefling"];
  if (knownSpecies.includes(normalized)) {
    return {
      requirement,
      supported: true,
      eligible: false,
      reason: `${item.name} requires attunement by a ${requirement}`
    };
  }
  return { requirement, supported: false, eligible: false, reason: `${item.name} has an unsupported attunement prerequisite (${requirement}); a reviewed override is required` };
}

function dnd5eSrdItemRequiresAttunement(item: Item): boolean {
  const data = recordValue(item.data);
  return booleanValue(data.requiresAttunement) || Boolean(stringValue(data.attunementRequirement));
}

function dnd5eSrdItemModifiersAreActive(actor: Actor, item: Item): boolean {
  if (!dnd5eSrdItemRequiresAttunement(item)) return true;
  return dnd5eSrdAttunementStateForData(actor.data).activeAttunedItemIds.includes(item.id);
}


function dnd5eSrdItemWithActiveModifiers(actor: Actor, item: Item): Item {
  if (dnd5eSrdItemModifiersAreActive(actor, item)) return item;
  const data = { ...recordValue(item.data) };
  for (const key of DND_5E_SRD_ATTUNEMENT_MODIFIER_KEYS) delete data[key];
  return { ...item, data };
}

export function useGenericFantasyAction(actor: Actor, items: Item[] = [], rollId: string, options: SystemActionUseOptions = {}): SystemActionUseResult {
  const item = actionItemForRoll(actor, items, rollId, ["spell", "item"]);
  const consumed: SystemActionConsumption[] = [];
  let data = { ...actor.data };
  let slotLevel: number | undefined;
  let slotPool: SystemActionUseResult["slotPool"];
  const updatedItems: Item[] = [];
  if (item?.type === "spell" && rollId.startsWith(`spell-${item.id}-`)) {
    const level = Math.floor(numericValue(recordValue(item.data).level, 0));
    if (level > 0) {
      slotLevel = spellActionSlotLevel(level, options.spellSlotLevel);
      const result = consumeResourcePool(data.spellSlots, `level${slotLevel}`, 1, `Level ${slotLevel} Spell Slot`, "spellSlot");
      data = { ...data, spellSlots: result.pools };
      consumed.push(result.consumed);
      slotPool = "spellSlots";
    }
  } else if (item?.type === "item" && rollId.startsWith(`item-${item.id}-`) && booleanValue(recordValue(item.data).consumable)) {
    const itemData = recordValue(item.data);
    const quantity = Math.floor(itemQuantity(itemData));
    if (quantity < 1) throw new Error(`${item.name} has no remaining uses`);
    const remaining = quantity - 1;
    updatedItems.push({ ...item, data: { ...itemData, quantity: remaining } });
    consumed.push({ type: "itemQuantity", key: item.id, label: item.name, amount: 1, remaining });
  }
  if (item) {
    const itemData = recordValue(item.data);
    const resourceCost = recordValue(itemData.resourceCost);
    const resource = stringValue(resourceCost.resource);
    const amount = Math.floor(numericValue(resourceCost.amount, 0));
    if (resource && amount > 0) {
      const label = stringValue(resourceCost.label) || titleCaseWords(resource);
      const result = consumeResourcePool(data.resources, resource, amount, label, "resource");
      data = { ...data, resources: result.pools };
      consumed.push(result.consumed);
    }
    data = applyGenericFantasyActionSideEffects(data, itemData);
  }
  return { systemId: "generic-fantasy", actorId: actor.id, rollId, slotLevel, ...(slotPool ? { slotPool } : {}), consumed, data, items: updatedItems };
}

function applyGenericFantasyActionSideEffects(data: Record<string, unknown>, itemData: Record<string, unknown>): Record<string, unknown> {
  const conditions = normalizeConditionRecords(data.conditions);
  const clearsCondition = stringValue(itemData.clearsCondition);
  const keptConditions = clearsCondition ? conditions.filter((condition) => condition.id !== clearsCondition) : conditions;
  const appliesCondition = stringValue(itemData.appliesCondition);
  if (appliesCondition) {
    const entry = genericFantasyCompendiumEntry(appliesCondition);
    if (!entry || entry.type !== "condition") throw new Error(`Unknown Generic Fantasy condition: ${appliesCondition}`);
    if (!keptConditions.some((condition) => condition.id === appliesCondition)) keptConditions.push({ id: appliesCondition });
  }
  return { ...data, conditions: keptConditions };
}

export function useDnd5eSrdAction(actor: Actor, items: Item[] = [], rollId: string, options: SystemActionUseOptions = {}): SystemActionUseResult {
  const requestedItem = actionItemForRoll(actor, items, rollId, ["spell", "item"]);
  if (dnd5eSrdActiveRageEffect(actor) && (requestedItem?.type === "spell" || rollId.startsWith("spell-"))) {
    throw new Error("Rage is active, so this actor cannot cast spells. End Rage before using this spell action");
  }
  if (dnd5eSrdActiveRageEffect(actor) && rollId === DND_5E_SRD_CONCENTRATION_ROLL_ID) {
    throw new Error("Rage is active, so this actor cannot maintain Concentration. End Rage before using this concentration action");
  }
  const ritualAvailable = requestedItem?.type === "spell" && dnd5eSrdWizardRitualSpellAvailable(actor, requestedItem);
  if (options.ritualCast && requestedItem?.type === "spell" && !ritualAvailable) {
    throw new Error(`${requestedItem.name} is not an eligible Wizard ritual in this actor's stored spellbook`);
  }
  if (requestedItem?.type === "spell" && recordValue(requestedItem.data).prepared === false && !(options.ritualCast && ritualAvailable)) {
    throw new Error(`${requestedItem.name} must be prepared or explicitly cast as an eligible Wizard ritual before its actions can be used`);
  }
  if (requestedItem && dnd5eSrdItemRequiresAttunement(requestedItem) && !dnd5eSrdItemModifiersAreActive(actor, requestedItem)) {
    throw new Error(`${requestedItem.name} requires active attunement before its actions can be used`);
  }
  if (rollId === DND_5E_SRD_SECOND_WIND_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Fighter";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data);
    const result = consumeResourcePool(resources, "secondWind", 1, "Second Wind", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_ACTION_SURGE_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Fighter";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data);
    const result = consumeResourcePool(resources, "actionSurge", 1, "Action Surge", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_TACTICAL_MIND_ROLL_ID) {
    throw new Error("Tactical Mind requires a server-owned failed ability check and must be resolved through resolveDnd5eSrdAction");
  }
  if (rollId === DND_5E_SRD_RAGE_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Barbarian";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data);
    const result = consumeResourcePool(resources, "rage", 1, "Rage", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (
    rollId === DND_5E_SRD_RAGE_DAMAGE_ROLL_ID ||
    rollId === DND_5E_SRD_RAGE_EXTEND_ROLL_ID ||
    rollId === DND_5E_SRD_RAGE_END_ROLL_ID ||
    rollId === DND_5E_SRD_RECKLESS_ATTACK_ROLL_ID ||
    rollId === DND_5E_SRD_BERSERKER_FRENZY_ROLL_ID ||
    rollId === DND_5E_SRD_BERSERKER_MINDLESS_RAGE_ROLL_ID ||
    rollId === DND_5E_SRD_BERSERKER_RETALIATION_ROLL_ID ||
    rollId === DND_5E_SRD_BERSERKER_INTIMIDATING_PRESENCE_ROLL_ID
  ) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_BARDIC_INSPIRATION_ROLL_ID || rollId === DND_5E_SRD_LORE_CUTTING_WORDS_ROLL_ID || rollId === DND_5E_SRD_LORE_PEERLESS_SKILL_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Bard";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data);
    const result = consumeResourcePool(resources, "bardicInspiration", 1, "Bardic Inspiration", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_LORE_MAGICAL_DISCOVERIES_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_FONT_OF_INSPIRATION_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Bard";
    const level = numericValue(actor.data.level, 1);
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const bardicInspiration = resources.bardicInspiration;
    if (!bardicInspiration || bardicInspiration.current >= bardicInspiration.max) throw new Error("Bardic Inspiration is already full");
    const slotLevel = spellActionSlotLevel(1, options.spellSlotLevel);
    const spellSlots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
    const result = consumeResourcePool(spellSlots, `level${slotLevel}`, 1, `Level ${slotLevel} Spell Slot`, "spellSlot");
    resources.bardicInspiration = { ...bardicInspiration, current: Math.min(bardicInspiration.max, bardicInspiration.current + 1) };
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      slotLevel,
      consumed: [result.consumed],
      data: { ...actor.data, resources, spellSlots: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_LAY_ON_HANDS_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Paladin";
    const level = numericValue(actor.data.level, 1);
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const amount = dnd5eSrdResourceActionAmount(options.resourceAmount, dnd5eSrdDefaultLayOnHandsAmount(actor));
    const result = consumeResourcePool(resources, "layOnHands", amount, "Lay On Hands", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_DIVINE_SMITE_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Paladin";
    const level = numericValue(actor.data.level, 1);
    const slotLevel = options.useFreeResource ? 1 : spellActionSlotLevel(1, options.spellSlotLevel);
    if (options.useFreeResource) {
      const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
      const result = consumeResourcePool(resources, "paladinsSmite", 1, "Paladin's Smite", "resource");
      return {
        systemId: DND_5E_SRD_SYSTEM_ID,
        actorId: actor.id,
        rollId,
        slotLevel,
        consumed: [result.consumed],
        data: { ...actor.data, resources: result.pools },
        items: []
      };
    }
    const spellSlots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
    const result = consumeResourcePool(spellSlots, `level${slotLevel}`, 1, `Level ${slotLevel} Spell Slot`, "spellSlot");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      slotLevel,
      consumed: [result.consumed],
      data: { ...actor.data, spellSlots: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_FAITHFUL_STEED_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Paladin";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "faithfulSteed", 1, "Faithful Steed", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_DEVOTION_SACRED_WEAPON_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Paladin";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "channelDivinity", 1, "Channel Divinity", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_DEVOTION_HOLY_NIMBUS_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Paladin";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "holyNimbus", 1, "Holy Nimbus", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_DEVOTION_AURA_ROLL_ID || rollId === DND_5E_SRD_DEVOTION_SMITE_PROTECTION_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_HUNTERS_MARK_DAMAGE_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Ranger";
    const level = numericValue(actor.data.level, 1);
    const slotLevel = spellActionSlotLevel(1, options.spellSlotLevel);
    if (options.useFreeResource) {
      const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
      const result = consumeResourcePool(resources, "favoredEnemy", 1, "Favored Enemy", "resource");
      return {
        systemId: DND_5E_SRD_SYSTEM_ID,
        actorId: actor.id,
        rollId,
        slotLevel: 1,
        consumed: [result.consumed],
        data: { ...actor.data, resources: result.pools },
        items: []
      };
    }
    const spellSlots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
    const result = consumeResourcePool(spellSlots, `level${slotLevel}`, 1, `Level ${slotLevel} Spell Slot`, "spellSlot");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      slotLevel,
      consumed: [result.consumed],
      data: { ...actor.data, spellSlots: result.pools },
      items: []
    };
  }
  if (
    rollId === DND_5E_SRD_HUNTER_LORE_ROLL_ID ||
    rollId === DND_5E_SRD_HUNTER_PREY_ROLL_ID ||
    rollId === DND_5E_SRD_HUNTER_DEFENSIVE_TACTICS_ROLL_ID ||
    rollId === DND_5E_SRD_HUNTER_SUPERIOR_PREY_ROLL_ID ||
    rollId === DND_5E_SRD_HUNTER_SUPERIOR_DEFENSE_ROLL_ID
  ) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_MARTIAL_ARTS_DAMAGE_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_FLURRY_OF_BLOWS_ROLL_ID || rollId === DND_5E_SRD_PATIENT_DEFENSE_ROLL_ID || rollId === DND_5E_SRD_STEP_OF_THE_WIND_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Monk";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "focus", 1, "Focus Point", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_UNCANNY_METABOLISM_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Monk";
    const level = numericValue(actor.data.level, 1);
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "uncannyMetabolism", 1, "Uncanny Metabolism", "resource");
    const focus = result.pools.focus;
    if (focus) result.pools.focus = { ...focus, current: focus.max };
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_DEFLECT_ATTACKS_DAMAGE_ROLL_ID || rollId === DND_5E_SRD_STUNNING_STRIKE_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Monk";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "focus", 1, "Focus Point", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_OPEN_HAND_TECHNIQUE_ROLL_ID || rollId === DND_5E_SRD_OPEN_HAND_FLEET_STEP_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_OPEN_HAND_WHOLENESS_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Monk";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "wholenessOfBody", 1, "Wholeness of Body", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_OPEN_HAND_QUIVERING_PALM_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Monk";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "focus", 4, "Focus Point", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_INNATE_SORCERY_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Sorcerer";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "innateSorcery", 1, "Innate Sorcery", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_CONVERT_SPELL_SLOT_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Sorcerer";
    const level = numericValue(actor.data.level, 1);
    const slotLevel = spellActionSlotLevel(1, options.spellSlotLevel);
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const sorceryPoints = resources.sorceryPoints;
    if (!sorceryPoints) throw new Error("Sorcery Points are unavailable");
    if (sorceryPoints.current >= sorceryPoints.max) throw new Error("Sorcery Points are already full");
    const spellSlots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
    const result = consumeResourcePool(spellSlots, `level${slotLevel}`, 1, `Level ${slotLevel} Spell Slot`, "spellSlot");
    resources.sorceryPoints = { ...sorceryPoints, current: Math.min(sorceryPoints.max, sorceryPoints.current + slotLevel) };
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      slotLevel,
      consumed: [result.consumed],
      data: { ...actor.data, resources, spellSlots: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_CREATE_SPELL_SLOT_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Sorcerer";
    const level = numericValue(actor.data.level, 1);
    const slotLevel = spellActionSlotLevel(1, options.spellSlotLevel);
    const cost = dnd5eSrdCreateSpellSlotCost(slotLevel, level);
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const spellSlots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
    const slotKey = `level${slotLevel}`;
    const slot = spellSlots[slotKey];
    if (!slot) throw new Error(`No ${formatOrdinal(slotLevel)}-level spell slot pool is available`);
    if (slot.current >= slot.max) throw new Error(`Level ${slotLevel} Spell Slot is already full`);
    const result = consumeResourcePool(resources, "sorceryPoints", cost, "Sorcery Points", "resource");
    spellSlots[slotKey] = { ...slot, current: Math.min(slot.max, slot.current + 1) };
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      slotLevel,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools, spellSlots },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_METAMAGIC_EMPOWERED_ROLL_ID || rollId === DND_5E_SRD_METAMAGIC_QUICKENED_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Sorcerer";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const cost = rollId === DND_5E_SRD_METAMAGIC_QUICKENED_ROLL_ID ? 2 : 1;
    const result = consumeResourcePool(resources, "sorceryPoints", cost, "Sorcery Points", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_DRACONIC_RESILIENCE_ROLL_ID || rollId === DND_5E_SRD_DRACONIC_ELEMENTAL_AFFINITY_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_DRACONIC_WINGS_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Sorcerer";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    if (options.resourceAmount === 3) {
      const result = consumeResourcePool(resources, "sorceryPoints", 3, "Sorcery Points", "resource");
      const dragonWings = result.pools.dragonWings;
      if (dragonWings) result.pools.dragonWings = { ...dragonWings, current: Math.min(dragonWings.max, dragonWings.current + 1) };
      return {
        systemId: DND_5E_SRD_SYSTEM_ID,
        actorId: actor.id,
        rollId,
        consumed: [result.consumed],
        data: { ...actor.data, resources: result.pools },
        items: []
      };
    }
    const result = consumeResourcePool(resources, "dragonWings", 1, "Dragon Wings", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_DRACONIC_COMPANION_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Sorcerer";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "dragonCompanion", 1, "Dragon Companion", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (
    rollId === DND_5E_SRD_EVOKER_POTENT_CANTRIP_ROLL_ID ||
    rollId === DND_5E_SRD_EVOKER_SCULPT_SPELLS_ROLL_ID ||
    rollId === DND_5E_SRD_EVOKER_EMPOWERED_EVOCATION_ROLL_ID
  ) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_EVOKER_OVERCHANNEL_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Wizard";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "overchannel", 1, "Overchannel", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_ELDRITCH_INVOCATIONS_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_MAGICAL_CUNNING_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Warlock";
    const level = numericValue(actor.data.level, 1);
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const spellSlots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
    const recoverableEntries = Object.entries(spellSlots)
      .filter(([, slot]) => stringValue(slot.recovery) === "short")
      .sort(([left], [right]) => Number(right.replace("level", "")) - Number(left.replace("level", "")));
    const expended = recoverableEntries.reduce((total, [, slot]) => total + Math.max(0, slot.max - slot.current), 0);
    if (expended <= 0) throw new Error("Pact Magic spell slots are already full");
    const cunningResult = consumeResourcePool(resources, "magicalCunning", 1, "Magical Cunning", "resource");
    let remainingRecovery = dnd5eSrdMagicalCunningLimit(level);
    for (const [key, slot] of recoverableEntries) {
      if (remainingRecovery <= 0) break;
      const recovered = Math.min(remainingRecovery, Math.max(0, slot.max - slot.current));
      if (recovered <= 0) continue;
      spellSlots[key] = { ...slot, current: Math.min(slot.max, slot.current + recovered) };
      remainingRecovery -= recovered;
    }
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [cunningResult.consumed],
      data: { ...actor.data, resources: cunningResult.pools, spellSlots },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_WILD_SHAPE_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Druid";
    const level = numericValue(actor.data.level, 1);
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "wildShape", 1, "Wild Shape", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_WILD_COMPANION_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Druid";
    const level = numericValue(actor.data.level, 1);
    if (options.useFreeResource) {
      const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
      const result = consumeResourcePool(resources, "wildShape", 1, "Wild Shape", "resource");
      return {
        systemId: DND_5E_SRD_SYSTEM_ID,
        actorId: actor.id,
        rollId,
        consumed: [result.consumed],
        data: { ...actor.data, resources: result.pools },
        items: []
      };
    }
    const slotLevel = spellActionSlotLevel(1, options.spellSlotLevel);
    const spellSlots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
    const result = consumeResourcePool(spellSlots, `level${slotLevel}`, 1, `Level ${slotLevel} Spell Slot`, "spellSlot");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      slotLevel,
      consumed: [result.consumed],
      data: { ...actor.data, spellSlots: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_FIEND_DARK_BLESSING_ROLL_ID || rollId === DND_5E_SRD_FIEND_RESILIENCE_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_FIEND_DARK_LUCK_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Warlock";
    const level = numericValue(actor.data.level, 1);
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "fiendLuck", 1, "Dark One's Own Luck", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_FIEND_HURL_THROUGH_HELL_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Warlock";
    const level = numericValue(actor.data.level, 1);
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    if (typeof options.spellSlotLevel === "number") {
      const slotLevel = spellActionSlotLevel(1, options.spellSlotLevel);
      const spellSlots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
      const result = consumeResourcePool(spellSlots, `level${slotLevel}`, 1, `Level ${slotLevel} Spell Slot`, "spellSlot");
      const hurl = resources.hurlThroughHell;
      if (hurl) resources.hurlThroughHell = { ...hurl, current: Math.min(hurl.max, hurl.current + 1) };
      return {
        systemId: DND_5E_SRD_SYSTEM_ID,
        actorId: actor.id,
        rollId,
        slotLevel,
        consumed: [result.consumed],
        data: { ...actor.data, resources, spellSlots: result.pools },
        items: []
      };
    }
    const result = consumeResourcePool(resources, "hurlThroughHell", 1, "Hurl Through Hell", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_WILD_RESURGENCE_WILD_SHAPE_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Druid";
    const level = numericValue(actor.data.level, 1);
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const wildShape = resources.wildShape;
    if (!wildShape || wildShape.max <= 0) throw new Error("Wild Shape is unavailable");
    if (wildShape.current > 0) throw new Error("Wild Shape uses remain");
    const slotLevel = spellActionSlotLevel(1, options.spellSlotLevel);
    const spellSlots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
    const result = consumeResourcePool(spellSlots, `level${slotLevel}`, 1, `Level ${slotLevel} Spell Slot`, "spellSlot");
    resources.wildShape = { ...wildShape, current: Math.min(wildShape.max, wildShape.current + 1) };
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      slotLevel,
      consumed: [result.consumed],
      data: { ...actor.data, resources, spellSlots: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_WILD_RESURGENCE_SPELL_SLOT_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Druid";
    const level = numericValue(actor.data.level, 1);
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const spellSlots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
    const levelOne = spellSlots.level1;
    if (!levelOne) throw new Error("Level 1 Spell Slot is unavailable");
    if (levelOne.current >= levelOne.max) throw new Error("Level 1 Spell Slot is already full");
    const wildShapeResult = consumeResourcePool(resources, "wildShape", 1, "Wild Shape", "resource");
    const resurgenceResult = consumeResourcePool(wildShapeResult.pools, "wildResurgence", 1, "Wild Resurgence", "resource");
    spellSlots.level1 = { ...levelOne, current: Math.min(levelOne.max, levelOne.current + 1) };
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      slotLevel: 1,
      consumed: [wildShapeResult.consumed, resurgenceResult.consumed],
      data: { ...actor.data, resources: resurgenceResult.pools, spellSlots },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_MOON_CIRCLE_FORMS_ROLL_ID || rollId === DND_5E_SRD_MOON_IMPROVED_CIRCLE_FORMS_ROLL_ID || rollId === DND_5E_SRD_MOON_LUNAR_FORM_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_MOON_MOONLIGHT_STEP_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Druid";
    const level = numericValue(actor.data.level, 1);
    if (typeof options.spellSlotLevel === "number") {
      const slotLevel = spellActionSlotLevel(2, options.spellSlotLevel);
      if (slotLevel < 2) throw new Error("Moonlight Step restoration requires a level 2 or higher spell slot");
      const spellSlots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
      const result = consumeResourcePool(spellSlots, `level${slotLevel}`, 1, `Level ${slotLevel} Spell Slot`, "spellSlot");
      const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
      const moonlightStep = resources.moonlightStep;
      if (moonlightStep) resources.moonlightStep = { ...moonlightStep, current: Math.min(moonlightStep.max, moonlightStep.current + 1) };
      return {
        systemId: DND_5E_SRD_SYSTEM_ID,
        actorId: actor.id,
        rollId,
        slotLevel,
        consumed: [result.consumed],
        data: { ...actor.data, resources, spellSlots: result.pools },
        items: []
      };
    }
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, "moonlightStep", 1, "Moonlight Step", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_DIVINE_SPARK_HEALING_ROLL_ID || rollId === DND_5E_SRD_DIVINE_SPARK_DAMAGE_ROLL_ID || rollId === DND_5E_SRD_TURN_UNDEAD_ROLL_ID || rollId === DND_5E_SRD_LIFE_PRESERVE_LIFE_ROLL_ID) {
    const className = stringValue(actor.data.class) || "Cleric";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data);
    const result = consumeResourcePool(resources, "channelDivinity", 1, "Channel Divinity", "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (rollId === DND_5E_SRD_SEAR_UNDEAD_DAMAGE_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_LIFE_DISCIPLE_ROLL_ID || rollId === DND_5E_SRD_LIFE_BLESSED_HEALER_ROLL_ID || rollId === DND_5E_SRD_LIFE_SUPREME_HEALING_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_SNEAK_ATTACK_DAMAGE_ROLL_ID || rollId === DND_5E_SRD_CUNNING_STRIKE_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (
    rollId === DND_5E_SRD_THIEF_FAST_HANDS_ROLL_ID ||
    rollId === DND_5E_SRD_THIEF_SECOND_STORY_WORK_ROLL_ID ||
    rollId === DND_5E_SRD_THIEF_SUPREME_SNEAK_ROLL_ID ||
    rollId === DND_5E_SRD_THIEF_USE_MAGIC_DEVICE_ROLL_ID ||
    rollId === DND_5E_SRD_THIEF_REFLEXES_ROLL_ID
  ) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (
    rollId === DND_5E_SRD_HUMAN_RESOURCEFUL_ROLL_ID ||
    rollId === DND_5E_SRD_HUMAN_SKILLFUL_ROLL_ID ||
    rollId === DND_5E_SRD_HUMAN_VERSATILE_ROLL_ID
  ) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (
    rollId === DND_5E_SRD_ELF_ELVEN_LINEAGE_ROLL_ID ||
    rollId === DND_5E_SRD_ELF_FEY_ANCESTRY_ROLL_ID ||
    rollId === DND_5E_SRD_ELF_TRANCE_ROLL_ID ||
    rollId === DND_5E_SRD_GNOME_GNOMISH_CUNNING_ROLL_ID ||
    rollId === DND_5E_SRD_GNOME_LINEAGE_ROLL_ID ||
    rollId === DND_5E_SRD_HALFLING_LUCK_ROLL_ID ||
    rollId === DND_5E_SRD_HALFLING_BRAVE_ROLL_ID ||
    rollId === DND_5E_SRD_HALFLING_NIMBLENESS_ROLL_ID ||
    rollId === DND_5E_SRD_HALFLING_NATURALLY_STEALTHY_ROLL_ID
  ) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (
    rollId === DND_5E_SRD_CHAMPION_CRITICAL_ROLL_ID ||
    rollId === DND_5E_SRD_CHAMPION_REMARKABLE_ATHLETE_ROLL_ID ||
    rollId === DND_5E_SRD_CHAMPION_HEROIC_WARRIOR_ROLL_ID ||
    rollId === DND_5E_SRD_CHAMPION_SURVIVOR_ROLL_ID
  ) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  if (rollId === DND_5E_SRD_TIEFLING_FIENDISH_LEGACY_ROLL_ID || rollId === DND_5E_SRD_TIEFLING_OTHERWORLDLY_PRESENCE_ROLL_ID) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  }
  const speciesAction = dnd5eSrdSpeciesResourceAction(rollId);
  if (speciesAction) {
    const className = stringValue(actor.data.class) || "Fighter";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, numericValue(actor.data.level, 1), actor.data, { raiseMaxToDefault: true });
    const result = consumeResourcePool(resources, speciesAction.key, 1, speciesAction.label, "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  const actionItems = dnd5eSrdActionAvailableItems(actor, items);
  const spellAction = useDnd5eSrdSpellAction(actor, actionItems, rollId, options);
  if (spellAction) return spellAction;
  return { ...useGenericFantasyAction(actor, actionItems, rollId, options), systemId: DND_5E_SRD_SYSTEM_ID };
}

export function dnd5eSrdEquipmentPurchase(actor: Actor, entry: GenericFantasyCompendiumEntry, quantity = 1): Dnd5eSrdEquipmentPurchaseResult {
  if (entry.type === "condition") throw new Error(`Compendium entry is not purchasable: ${entry.id}`);
  const unitCostGp = numericValue(entry.data.costGp, Number.NaN);
  if (!Number.isFinite(unitCostGp) || unitCostGp < 0) throw new Error(`Compendium entry has no SRD equipment cost: ${entry.id}`);
  const purchaseQuantity = clampInteger(quantity, 1, 99, 1);
  const unitCostCopper = Math.round(unitCostGp * 100);
  const totalCostCopper = unitCostCopper * purchaseQuantity;
  const availableCopper = dnd5eSrdCurrencyToCopper(actor.data.currency);
  if (availableCopper < totalCostCopper) throw new Error(`Insufficient currency: requires ${dnd5eSrdFormatGp(totalCostCopper)}, available ${dnd5eSrdFormatGp(availableCopper)}`);
  const currency = dnd5eSrdCurrencyFromCopper(availableCopper - totalCostCopper);
  const totalCostGp = totalCostCopper / 100;
  return {
    systemId: DND_5E_SRD_SYSTEM_ID,
    actorId: actor.id,
    entryId: entry.id,
    quantity: purchaseQuantity,
    unitCostGp,
    totalCostGp,
    currency,
    data: { ...actor.data, currency },
    itemData: { ...entry.data, compendiumId: entry.id, quantity: purchaseQuantity, purchasedForGp: totalCostGp }
  };
}

export function genericFantasyActorConditions(actor: Actor): AppliedCondition[] {
  const rawConditions = normalizeConditionRecords(actor.data.conditions);
  return rawConditions.map((condition) => {
    const entry = genericFantasyCompendiumEntry(condition.id);
    return {
      id: condition.id,
      name: entry?.name ?? condition.id,
      summary: entry?.summary ?? "",
      appliedAt: condition.appliedAt,
      ...(condition.level ? { level: condition.level } : {})
    };
  });
}

export function dnd5eSrdActorConditions(actor: Actor): AppliedCondition[] {
  const rawConditions = normalizeConditionRecords(actor.data.conditions);
  return rawConditions.map((condition) => {
    const entry = dnd5eSrdCompendiumEntry(condition.id);
    return {
      id: condition.id,
      name: entry?.name ?? condition.id,
      summary: entry?.summary ?? "",
      appliedAt: condition.appliedAt,
      ...(condition.level ? { level: condition.level } : {})
    };
  });
}

export function dnd5eSrdConditionImmunities(actor: Actor, items: Item[] = []): string[] {
  const { conditionIds } = srdIndex();
  const collect = (data: Record<string, unknown>): string[] => uniqueStrings([
    ...normalizeStringArray(data.conditionImmunity),
    ...normalizeStringArray(data.conditionImmunities),
    ...normalizeStringArray(data.immunity),
    ...normalizeStringArray(data.immunities)
  ].map((value) => dnd5eSrdConditionId(value)).filter((value) => conditionIds.has(value)));
  const rules = dnd5eSrdRulesEngineState(actor.data);
  const activeEffects = Array.isArray(rules.activeEffects) ? rules.activeEffects.map((effect) => recordValue(effect)) : [];
  const activeItems = items
    .filter((item) => itemBelongsToActor(actor, item) && itemQuantity(recordValue(item.data)) > 0 && recordValue(item.data).equipped !== false)
    .filter((item) => dnd5eSrdItemModifiersAreActive(actor, item));
  const statBlock = recordValue(recordValue(actor.data.monster).statBlock);
  return uniqueStrings([
    ...collect(actor.data),
    ...collect(statBlock),
    ...activeEffects.flatMap(collect),
    ...activeItems.flatMap((item) => collect(recordValue(item.data)))
  ]);
}

export function applyGenericFantasyCondition(actor: Actor, conditionId: string, appliedAt?: string): Record<string, unknown> {
  const entry = genericFantasyCompendiumEntry(conditionId);
  if (!entry || entry.type !== "condition") throw new Error(`Unknown condition: ${conditionId}`);
  const conditions = normalizeConditionRecords(actor.data.conditions);
  if (!conditions.some((condition) => condition.id === conditionId)) conditions.push({ id: conditionId, appliedAt });
  return { ...actor.data, conditions };
}

export function applyDnd5eSrdCondition(actor: Actor, conditionId: string, appliedAt?: string, options: Dnd5eSrdConditionApplyOptions = {}): Record<string, unknown> {
  const entry = dnd5eSrdCompendiumEntry(conditionId);
  if (!entry || entry.type !== "condition") throw new Error(`Unknown condition: ${conditionId}`);
  const normalizedConditionId = dnd5eSrdConditionId(conditionId);
  if (dnd5eSrdConditionImmunities(actor, options.items).includes(normalizedConditionId) && !stringValue(options.overrideReason)) {
    throw new Error(`${actor.name} is immune to ${entry.name}`);
  }
  const conditions = normalizeConditionRecords(actor.data.conditions);
  if (conditionId === "exhaustion") {
    const existing = conditions.find((condition) => condition.id === conditionId);
    const currentLevel = existing ? clampInteger(existing.level, 1, 6, 1) : 0;
    const nextLevel = clampInteger(options.level, 1, 6, currentLevel + 1);
    if (existing) {
      existing.level = nextLevel;
      existing.appliedAt = appliedAt ?? existing.appliedAt;
    } else {
      conditions.push({ id: conditionId, appliedAt, level: nextLevel });
    }
    if (nextLevel === 6) return dnd5eSrdExhaustionDeathData(actor.data, conditions, appliedAt);
  } else if (!conditions.some((condition) => condition.id === conditionId)) {
    conditions.push({ id: conditionId, appliedAt });
  }
  return { ...actor.data, conditions };
}

export function removeGenericFantasyCondition(actor: Actor, conditionId: string): Record<string, unknown> {
  const conditions = normalizeConditionRecords(actor.data.conditions).filter((condition) => condition.id !== conditionId);
  return { ...actor.data, conditions };
}

export function removeDnd5eSrdCondition(actor: Actor, conditionId: string): Record<string, unknown> {
  return removeGenericFantasyCondition(actor, conditionId);
}

export function stellarFrontiersAptitudeCheck(actor: Actor, aptitude: string): QuickRoll {
  const modifier = stellarFrontiersAptitudeModifier(actor, aptitude);
  const label = `${aptitude.charAt(0).toUpperCase()}${aptitude.slice(1)} Check`;
  const conditions = stellarFrontiersActorConditions(actor);
  const d20 = conditions.some((condition) => condition.id === "jammed") ? "2d20kl1" : "1d20";
  const bonus = conditions.some((condition) => condition.id === "locked-in") ? "+1d6" : "";
  return {
    id: `aptitude-${aptitude}`,
    label,
    formula: `${d20}${formatSignedNumber(modifier)}${bonus}`
  };
}

function stellarFrontiersActionMetadata(data: Record<string, unknown>, actionType: string, aptitude?: string): Record<string, unknown> {
  const metadata: Record<string, unknown> = { actionType };
  if (aptitude) metadata.aptitude = aptitude;
  const strainCost = Math.floor(numericValue(data.strainCost, 0));
  if (strainCost > 0) metadata.strainCost = strainCost;
  const resourceCost = recordValue(data.resourceCost);
  const resource = stringValue(resourceCost.resource);
  const amount = Math.floor(numericValue(resourceCost.amount, 0));
  if (resource && amount > 0) metadata.resourceCost = { resource, amount };
  const clearsCondition = stringValue(data.clearsCondition);
  if (clearsCondition) metadata.clearsCondition = clearsCondition;
  const appliesCondition = stringValue(data.appliesCondition);
  if (appliesCondition) metadata.appliesCondition = appliesCondition;
  if (stringValue(data.category) === "consumable") metadata.consumable = true;
  const tags = normalizeStringArray(data.tags);
  if (tags.length > 0) metadata.tags = tags;
  return metadata;
}

export function stellarFrontiersActionRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  return items.filter((item) => itemBelongsToActor(actor, item)).flatMap((item) => {
    const data = recordValue(item.data);
    const rolls: QuickRoll[] = [];
    const prefix = item.type === "talent" ? "talent" : "gear";
    const aptitude = stringValue(data.aptitude);
    const damage = stringValue(data.damage);
    if (damage) {
      rolls.push({
        id: `${prefix}-${item.id}-damage`,
        label: `${item.name} Damage`,
        formula: aptitude ? appendFormulaBonus(damage, stellarFrontiersAptitudeModifier(actor, aptitude)) : damage,
        metadata: stellarFrontiersActionMetadata(data, "damage", aptitude)
      });
    }
    const healingFormula = stringValue(data.healingFormula);
    if (healingFormula) {
      rolls.push({
        id: `${prefix}-${item.id}-healing`,
        label: `${item.name} Healing`,
        formula: aptitude ? appendFormulaBonus(healingFormula, stellarFrontiersAptitudeModifier(actor, aptitude)) : healingFormula,
        metadata: stellarFrontiersActionMetadata(data, "healing", aptitude)
      });
    }
    const bonusFormula = stringValue(data.bonusFormula);
    if (bonusFormula) {
      rolls.push({
        id: `${prefix}-${item.id}-boost`,
        label: `${item.name} Boost`,
        formula: aptitude ? appendFormulaBonus(bonusFormula, stellarFrontiersAptitudeModifier(actor, aptitude)) : bonusFormula,
        metadata: stellarFrontiersActionMetadata(data, "boost", aptitude)
      });
    }
    return rolls;
  });
}

export function stellarFrontiersQuickRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  const aptitudes = actor.data.aptitudes as Record<string, number> | undefined;
  return [
    ...Object.keys(aptitudes ?? { combat: 2, tech: 2, pilot: 1, science: 1, charm: 0 }).map((aptitude) => stellarFrontiersAptitudeCheck(actor, aptitude)),
    ...stellarFrontiersActionRolls(actor, items)
  ];
}

export function stellarFrontiersCompendium(): StellarFrontiersCompendiumEntry[] {
  return withCompendiumProvenance<StellarFrontiersCompendiumEntry>([
    {
      id: "laser-carbine",
      type: "gear",
      name: "Laser Carbine",
      summary: "Reliable medium-range energy weapon.",
      data: { category: "weapon", damage: "1d8", aptitude: "combat", tags: ["energy", "rifle"] }
    },
    {
      id: "med-patch",
      type: "gear",
      name: "Med Patch",
      summary: "Single-use field treatment that restores minor harm.",
      data: { category: "consumable", healingFormula: "1d6+2", quantity: 1 }
    },
    {
      id: "overclock",
      type: "talent",
      name: "Overclock",
      summary: "Spend strain to add speed to a tech action.",
      data: { strainCost: 1, bonusFormula: "1d6", aptitude: "tech" }
    },
    {
      id: "evasive-burst",
      type: "talent",
      name: "Evasive Burst",
      summary: "Spend a short-rest maneuver charge to shake off a systems jam.",
      data: { resourceCost: { resource: "evasiveBurst", label: "Evasive Burst", amount: 1 }, bonusFormula: "1d8", aptitude: "pilot", clearsCondition: "jammed", tags: ["maneuver", "pilot"] }
    },
    {
      id: "hull-sealant",
      type: "gear",
      name: "Hull Sealant",
      summary: "Single-use emergency sealant that stabilizes a vacuum breach.",
      data: { category: "consumable", healingFormula: "1d4+1", quantity: 1, clearsCondition: "vacuum-exposed", tags: ["repair", "breach"] }
    },
    {
      id: "field-repair",
      type: "talent",
      name: "Field Repair",
      summary: "Spend a field-repair charge to patch critical strain during a mission.",
      data: { resourceCost: { resource: "fieldRepair", label: "Field Repair", amount: 1 }, healingFormula: "1d6", aptitude: "tech", clearsCondition: "jammed", tags: ["repair", "tech"] }
    },
    {
      id: "locked-in",
      type: "condition",
      name: "Locked In",
      summary: "Adds 1d6 to Stellar Frontiers aptitude checks.",
      data: { rollBonusFormula: "1d6", shortRestClears: true }
    },
    {
      id: "jammed",
      type: "condition",
      name: "Jammed",
      summary: "Rolls Stellar Frontiers aptitude checks with disadvantage.",
      data: { rollMode: "disadvantage", shortRestClears: true }
    },
    {
      id: "vacuum-exposed",
      type: "condition",
      name: "Vacuum Exposed",
      summary: "Marks a character exposed to hard vacuum or suit breach.",
      data: { hazard: "vacuum", longRestClears: true }
    }
  ], STELLAR_FRONTIERS_COMPENDIUM_PROVENANCE);
}

export function stellarFrontiersCompendiumEntry(entryId: string): StellarFrontiersCompendiumEntry | undefined {
  return stellarFrontiersCompendium().find((entry) => entry.id === entryId);
}

export function stellarFrontiersCharacterTemplates(): CharacterTemplate[] {
  return [
    {
      id: "freighter-pilot",
      systemId: "stellar-frontiers",
      name: "Freighter Pilot",
      summary: "Fast ship handler with practical tech instincts.",
      actorType: "character",
      data: {
        rank: 1,
        background: "Freighter Pilot",
        aptitudes: { combat: 1, tech: 2, pilot: 3, science: 1, charm: 1 },
        strain: { current: 2, max: 5 },
        resources: { evasiveBurst: { current: 1, max: 1, recovery: "short" } },
        conditions: [],
        milestones: ["Dockside Veteran"]
      },
      items: [{ entryId: "laser-carbine" }]
    },
    {
      id: "ship-tech",
      systemId: "stellar-frontiers",
      name: "Ship Tech",
      summary: "Engineer with overclocked repairs and field hardware.",
      actorType: "character",
      data: {
        rank: 1,
        background: "Ship Tech",
        aptitudes: { combat: 1, tech: 3, pilot: 1, science: 2, charm: 0 },
        strain: { current: 3, max: 6 },
        resources: { fieldRepair: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        milestones: ["Patch Cable Genius"]
      },
      items: [{ entryId: "med-patch" }, { entryId: "overclock" }, { entryId: "field-repair" }]
    }
  ];
}

export function stellarFrontiersCharacterTemplate(templateId: string): CharacterTemplate | undefined {
  return stellarFrontiersCharacterTemplates().find((template) => template.id === templateId);
}

export function stellarFrontiersCharacterImport(input: CharacterImportInput): CharacterImportResult {
  const source = importSource(input);
  const rank = clampInteger(source.rank, 1, 10, 1);
  const aptitudes = normalizeNumberRecord(source.aptitudes, { combat: 1, tech: 1, pilot: 1, science: 1, charm: 0 });
  const strain = normalizePool(source.strain, 4 + rank);
  const warnings: string[] = [];
  const conditions = normalizeImportConditions(source.conditions ?? input.conditions, stellarFrontiersCompendiumEntry, warnings);
  const items = normalizeImportItems(source.items ?? input.items, stellarFrontiersCompendiumEntry, warnings, conditions);
  return {
    systemId: "stellar-frontiers",
    actorType: "character",
    name: stringValue(input.name) || stringValue(source.name) || "Imported Spacer",
    data: {
      rank,
      background: stringValue(source.background) || "Independent Operator",
      aptitudes,
      strain,
      resources: normalizeResourcePools(source.resources, {}),
      conditions: conditions.map((id) => ({ id })),
      milestones: normalizeStringArray(source.milestones)
    },
    items,
    warnings
  };
}

export function stellarFrontiersEncounterThreats(): EncounterThreat[] {
  return [
    {
      id: "boarding-drone",
      systemId: "stellar-frontiers",
      name: "Boarding Drone",
      summary: "Automated pressure unit with short-range suppression.",
      role: "skirmisher",
      budget: 45
    },
    {
      id: "void-raider",
      systemId: "stellar-frontiers",
      name: "Void Raider",
      summary: "Armed raider suited for corridors and cargo holds.",
      role: "soldier",
      budget: 70
    },
    {
      id: "corsair-ace",
      systemId: "stellar-frontiers",
      name: "Corsair Ace",
      summary: "Elite rival pilot or boarding captain.",
      role: "elite",
      budget: 180
    }
  ];
}

export function stellarFrontiersEncounterPlan(party: Actor[], selections: EncounterThreatSelection[]): EncounterPlan {
  return buildEncounterPlan({
    systemId: "stellar-frontiers",
    partyRating: party.reduce((total, actor) => total + numericValue(actor.data.rank, 1) * 90, 0) || 90,
    threats: stellarFrontiersEncounterThreats(),
    selections
  });
}

export function stellarFrontiersAdvancementOptions(actor: Actor): AdvancementOption[] {
  const rank = numericValue(actor.data.rank, 1);
  if (rank >= 10) return [];
  return [
    {
      id: "rank-up",
      systemId: "stellar-frontiers",
      name: `Rank ${rank + 1}`,
      summary: "Increase rank, strain capacity, and a core aptitude.",
      nextValue: rank + 1
    }
  ];
}

export function applyStellarFrontiersAdvancement(actor: Actor, optionId: string): Record<string, unknown> {
  const option = stellarFrontiersAdvancementOptions(actor).find((item) => item.id === optionId);
  if (!option) throw new Error(`Unknown advancement: ${optionId}`);
  const aptitudes = { ...((actor.data.aptitudes as Record<string, number> | undefined) ?? {}) };
  const background = typeof actor.data.background === "string" ? actor.data.background : "";
  const primaryAptitude = background === "Freighter Pilot" ? "pilot" : "tech";
  aptitudes[primaryAptitude] = numericValue(aptitudes[primaryAptitude], 0) + 1;
  const strain = actor.data.strain as { current?: number; max?: number } | undefined;
  const milestones = normalizeStringArray(actor.data.milestones);
  const milestone = `Rank ${option.nextValue} Field Promotion`;
  if (!milestones.includes(milestone)) milestones.push(milestone);
  const resources = normalizeResourcePools(actor.data.resources);
  return {
    ...actor.data,
    rank: option.nextValue,
    aptitudes,
    strain: {
      current: numericValue(strain?.current, numericValue(strain?.max, 5)) + 1,
      max: numericValue(strain?.max, 5) + 1
    },
    resources,
    milestones
  };
}

export function applyStellarFrontiersRest(actor: Actor, restType: SystemRestType): SystemRestResult {
  const strain = normalizePool(actor.data.strain, 5);
  const recoverAmount = restType === "long" ? strain.max - strain.current : Math.min(2, strain.max - strain.current);
  const nextStrain = { ...strain, current: strain.current + Math.max(0, recoverAmount) };
  const resources = recoverResourcePools(actor.data.resources, restType);
  const conditionUpdate = conditionsAfterRest(actor, stellarFrontiersCompendiumEntry, restType);
  const data = {
    ...actor.data,
    strain: nextStrain,
    resources: resources.value,
    conditions: conditionUpdate.conditions
  };
  return {
    systemId: "stellar-frontiers",
    actorId: actor.id,
    restType,
    summary: `${actor.name} completed ${restType === "long" ? "downtime" : "a breather"}`,
    recovered: { strain: Math.max(0, recoverAmount), resources: resources.recovered },
    removedConditions: conditionUpdate.removed,
    data
  };
}

export function stellarFrontiersSheet(actor: Actor, items: Item[] = []): StellarFrontiersSheet {
  const strain = actor.data.strain as { current?: number; max?: number } | undefined;
  return {
    actorId: actor.id,
    summary: `${actor.name}${strain ? ` (${strain.current ?? "?"}/${strain.max ?? "?"} strain)` : ""}`,
    data: actor.data,
    quickRolls: stellarFrontiersQuickRolls(actor, items),
    conditions: stellarFrontiersActorConditions(actor),
    inventory: items.filter((item) => item.actorId === actor.id && item.type !== "talent" && item.type !== "spell"),
    spells: [],
    talents: items.filter((item) => item.actorId === actor.id && item.type === "talent")
  };
}

export function useStellarFrontiersAction(actor: Actor, items: Item[] = [], rollId: string): SystemActionUseResult {
  const item = actionItemForRoll(actor, items, rollId, ["gear", "talent"]);
  const consumed: SystemActionConsumption[] = [];
  let data = { ...actor.data };
  const updatedItems: Item[] = [];
  if (item) {
    const itemData = recordValue(item.data);
    const strainCost = Math.floor(numericValue(itemData.strainCost, 0));
    if (strainCost > 0) {
      const strain = normalizePool(data.strain, 5);
      if (strain.current < strainCost) throw new Error(`Insufficient strain for ${item.name}`);
      const remaining = strain.current - strainCost;
      data = { ...data, strain: { ...strain, current: remaining } };
      consumed.push({ type: "strain", key: "strain", label: "Strain", amount: strainCost, remaining });
    }
    const resourceCost = recordValue(itemData.resourceCost);
    const resource = stringValue(resourceCost.resource);
    const amount = Math.floor(numericValue(resourceCost.amount, 0));
    if (resource && amount > 0) {
      const label = stringValue(resourceCost.label) || titleCaseWords(resource);
      const result = consumeResourcePool(data.resources, resource, amount, label, "resource");
      data = { ...data, resources: result.pools };
      consumed.push(result.consumed);
    }
    if (stringValue(itemData.category) === "consumable") {
      const quantity = Math.floor(numericValue(itemData.quantity, 1));
      if (quantity < 1) throw new Error(`${item.name} has no remaining uses`);
      const remaining = quantity - 1;
      updatedItems.push({ ...item, data: { ...itemData, quantity: remaining } });
      consumed.push({ type: "itemQuantity", key: item.id, label: item.name, amount: 1, remaining });
    }
    data = applyStellarFrontiersActionSideEffects(data, itemData);
  }
  return { systemId: "stellar-frontiers", actorId: actor.id, rollId, consumed, data, items: updatedItems };
}

function applyStellarFrontiersActionSideEffects(data: Record<string, unknown>, itemData: Record<string, unknown>): Record<string, unknown> {
  const conditions = normalizeConditionRecords(data.conditions);
  const clearsCondition = stringValue(itemData.clearsCondition);
  const keptConditions = clearsCondition ? conditions.filter((condition) => condition.id !== clearsCondition) : conditions;
  const appliesCondition = stringValue(itemData.appliesCondition);
  if (appliesCondition) {
    const entry = stellarFrontiersCompendiumEntry(appliesCondition);
    if (!entry || entry.type !== "condition") throw new Error(`Unknown Stellar Frontiers condition: ${appliesCondition}`);
    if (!keptConditions.some((condition) => condition.id === appliesCondition)) keptConditions.push({ id: appliesCondition });
  }
  return { ...data, conditions: keptConditions };
}

export function stellarFrontiersActorConditions(actor: Actor): AppliedCondition[] {
  const rawConditions = normalizeConditionRecords(actor.data.conditions);
  return rawConditions.map((condition) => {
    const entry = stellarFrontiersCompendiumEntry(condition.id);
    return {
      id: condition.id,
      name: entry?.name ?? condition.id,
      summary: entry?.summary ?? "",
      appliedAt: condition.appliedAt
    };
  });
}

export function applyStellarFrontiersCondition(actor: Actor, conditionId: string, appliedAt?: string): Record<string, unknown> {
  const entry = stellarFrontiersCompendiumEntry(conditionId);
  if (!entry || entry.type !== "condition") throw new Error(`Unknown condition: ${conditionId}`);
  const conditions = normalizeConditionRecords(actor.data.conditions);
  if (!conditions.some((condition) => condition.id === conditionId)) conditions.push({ id: conditionId, appliedAt });
  return { ...actor.data, conditions };
}

export function removeStellarFrontiersCondition(actor: Actor, conditionId: string): Record<string, unknown> {
  const conditions = normalizeConditionRecords(actor.data.conditions).filter((condition) => condition.id !== conditionId);
  return { ...actor.data, conditions };
}

function mysticNoirConditionRollEffects(actor: Actor, skill: string): { d20: string; bonus: string; metadata?: Record<string, unknown> } {
  const conditions = mysticNoirActorConditions(actor);
  const disadvantageSources: string[] = [];
  const bonuses: string[] = [];
  const bonusSources: string[] = [];
  for (const condition of conditions) {
    const entry = mysticNoirCompendiumEntry(condition.id);
    const data = recordValue(entry?.data);
    const affectedSkills = normalizeStringArray(data.affectedSkills);
    const appliesToSkill = affectedSkills.length === 0 || affectedSkills.includes(skill);
    if (!appliesToSkill) continue;
    if (stringValue(data.rollMode) === "disadvantage") disadvantageSources.push(condition.id);
    const rollBonusFormula = stringValue(data.rollBonusFormula);
    if (rollBonusFormula) {
      bonuses.push(`+${rollBonusFormula}`);
      bonusSources.push(condition.id);
    }
  }
  const metadata: Record<string, unknown> = {};
  if (disadvantageSources.length > 0) metadata.conditionRollMode = "disadvantage";
  const conditionSources = uniqueStrings([...disadvantageSources, ...bonusSources]);
  if (conditionSources.length > 0) metadata.conditionSources = conditionSources;
  if (bonusSources.length > 0) metadata.conditionBonusSources = bonusSources;
  return {
    d20: disadvantageSources.length > 0 ? "2d20kl1" : "1d20",
    bonus: bonuses.join(""),
    ...(Object.keys(metadata).length > 0 ? { metadata } : {})
  };
}

function mysticNoirActionMetadata(data: Record<string, unknown>, actionType: string, skill?: string): Record<string, unknown> {
  const metadata: Record<string, unknown> = { actionType };
  if (skill) metadata.skill = skill;
  const resourceCost = recordValue(data.resourceCost);
  const resource = stringValue(resourceCost.resource);
  const amount = Math.floor(numericValue(resourceCost.amount, 0));
  if (resource && amount > 0) metadata.resourceCost = { resource, amount };
  const pressureCondition = stringValue(data.pressureCondition);
  if (pressureCondition) metadata.pressureCondition = pressureCondition;
  const clearsCondition = stringValue(data.clearsCondition);
  if (clearsCondition) metadata.clearsCondition = clearsCondition;
  const composureCost = Math.floor(numericValue(data.composureCost, 0));
  if (composureCost > 0) metadata.composureCost = composureCost;
  const composureHeal = Math.floor(numericValue(data.composureHeal, 0));
  if (composureHeal > 0) metadata.composureHeal = composureHeal;
  const tags = normalizeStringArray(data.tags);
  if (tags.length > 0) metadata.tags = tags;
  return metadata;
}

export function mysticNoirSkillCheck(actor: Actor, skill: string): QuickRoll {
  const modifier = mysticNoirSkillModifier(actor, skill);
  const label = `${skill.charAt(0).toUpperCase()}${skill.slice(1)} Check`;
  const rollEffects = mysticNoirConditionRollEffects(actor, skill);
  return {
    id: `skill-${skill}`,
    label,
    formula: `${rollEffects.d20}${formatSignedNumber(modifier)}${rollEffects.bonus}`,
    ...(rollEffects.metadata ? { metadata: rollEffects.metadata } : {})
  };
}

export function mysticNoirActionRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  return items.filter((item) => itemBelongsToActor(actor, item)).flatMap((item) => {
    const data = recordValue(item.data);
    const rolls: QuickRoll[] = [];
    const prefix = item.type === "ritual" ? "ritual" : "clue";
    const skill = stringValue(data.skill);
    const bonusFormula = stringValue(data.bonusFormula);
    if (bonusFormula) {
      rolls.push({
        id: `${prefix}-${item.id}-insight`,
        label: `${item.name} Insight`,
        formula: skill ? appendFormulaBonus(bonusFormula, mysticNoirSkillModifier(actor, skill)) : bonusFormula,
        metadata: mysticNoirActionMetadata(data, "insight", skill)
      });
    }
    const protectionFormula = stringValue(data.protectionFormula);
    if (protectionFormula) {
      rolls.push({
        id: `${prefix}-${item.id}-ward`,
        label: `${item.name} Ward`,
        formula: skill ? appendFormulaBonus(protectionFormula, mysticNoirSkillModifier(actor, skill)) : protectionFormula,
        metadata: mysticNoirActionMetadata(data, "ward", skill)
      });
    }
    const pressureFormula = stringValue(data.pressureFormula);
    if (pressureFormula) {
      rolls.push({
        id: `${prefix}-${item.id}-pressure`,
        label: `${item.name} Pressure`,
        formula: skill ? appendFormulaBonus(pressureFormula, mysticNoirSkillModifier(actor, skill)) : pressureFormula,
        metadata: mysticNoirActionMetadata(data, "pressure", skill)
      });
    }
    return rolls;
  });
}

export function mysticNoirQuickRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  const skills = actor.data.skills as Record<string, number> | undefined;
  return [
    ...Object.keys(skills ?? { investigation: 1, resolve: 1, influence: 1, stealth: 1, occult: 1 }).map((skill) => mysticNoirSkillCheck(actor, skill)),
    ...mysticNoirActionRolls(actor, items)
  ];
}

export function mysticNoirCompendium(): MysticNoirCompendiumEntry[] {
  return withCompendiumProvenance<MysticNoirCompendiumEntry>([
    {
      id: "case-notebook",
      type: "clue",
      name: "Case Notebook",
      summary: "Organized leads that sharpen an investigation roll.",
      data: { category: "casework", bonusFormula: "1d4", skill: "investigation", resourceCost: { resource: "lead", amount: 1 }, tags: ["notes", "lead"] }
    },
    {
      id: "warding-rite",
      type: "ritual",
      name: "Warding Rite",
      summary: "A protective ritual that reinforces resolve under pressure.",
      data: { category: "protection", protectionFormula: "1d6", skill: "resolve", resourceCost: { resource: "ward", amount: 1 }, tags: ["ward", "ritual"] }
    },
    {
      id: "informant-network",
      type: "clue",
      name: "Informant Network",
      summary: "Street contacts that surface leverage at the cost of faction attention.",
      data: { category: "contacts", bonusFormula: "1d6", skill: "influence", resourceCost: { resource: "lead", amount: 1 }, pressureCondition: "marked", tags: ["contact", "leverage"] }
    },
    {
      id: "banishing-sigil",
      type: "ritual",
      name: "Banishing Sigil",
      summary: "A prepared sign that forces supernatural pressure back into the dark.",
      data: { category: "banishment", pressureFormula: "2d6", skill: "occult", resourceCost: { resource: "ward", amount: 1 }, clearsCondition: "exposed", tags: ["sigil", "ritual"] }
    },
    {
      id: "midnight-stakeout",
      type: "clue",
      name: "Midnight Stakeout",
      summary: "Patient surveillance that creates leverage but risks personal exposure.",
      data: { category: "surveillance", bonusFormula: "1d4", skill: "stealth", resourceCost: { resource: "lead", amount: 1 }, composureCost: 1, pressureCondition: "exposed", tags: ["surveillance", "risk"] }
    },
    {
      id: "grounding-mantra",
      type: "ritual",
      name: "Grounding Mantra",
      summary: "A stabilizing rite that restores composure and clears Shaken.",
      data: { category: "stabilization", protectionFormula: "1d4", skill: "resolve", resourceCost: { resource: "ward", amount: 1 }, composureHeal: 2, clearsCondition: "shaken", tags: ["recovery", "ritual"] }
    },
    {
      id: "focused",
      type: "condition",
      name: "Focused",
      summary: "Adds 1d4 to Mystic Noir skill checks.",
      data: { rollBonusFormula: "1d4", shortRestClears: true }
    },
    {
      id: "shaken",
      type: "condition",
      name: "Shaken",
      summary: "Rolls Mystic Noir skill checks with disadvantage.",
      data: { rollMode: "disadvantage", shortRestClears: true }
    },
    {
      id: "marked",
      type: "condition",
      name: "Marked",
      summary: "Marks a character as watched by a rival faction.",
      data: { factionPressure: true, longRestClears: true }
    },
    {
      id: "exposed",
      type: "condition",
      name: "Exposed",
      summary: "Rolls Influence and Stealth checks with disadvantage until a short rest.",
      data: { rollMode: "disadvantage", affectedSkills: ["influence", "stealth"], shortRestClears: true }
    },
    {
      id: "bolstered",
      type: "condition",
      name: "Bolstered",
      summary: "Adds 1d6 to Resolve and Occult checks until a short rest.",
      data: { rollBonusFormula: "1d6", affectedSkills: ["resolve", "occult"], shortRestClears: true }
    }
  ], MYSTIC_NOIR_COMPENDIUM_PROVENANCE);
}

export function mysticNoirCompendiumEntry(entryId: string): MysticNoirCompendiumEntry | undefined {
  return mysticNoirCompendium().find((entry) => entry.id === entryId);
}

export function mysticNoirCharacterTemplates(): CharacterTemplate[] {
  return [
    {
      id: "field-investigator",
      systemId: "mystic-noir",
      name: "Field Investigator",
      summary: "Case-first operator with strong leads and steady instincts.",
      actorType: "character",
      data: {
        rank: 1,
        archetype: "Field Investigator",
        skills: { investigation: 3, resolve: 2, influence: 1, stealth: 2, occult: 1 },
        composure: { current: 4, max: 6 },
        resources: { lead: { current: 2, max: 2, recovery: "long" } },
        conditions: [],
        breakthroughs: ["First Lead"]
      },
      items: [{ entryId: "case-notebook" }]
    },
    {
      id: "occult-scholar",
      systemId: "mystic-noir",
      name: "Occult Scholar",
      summary: "Ritual specialist with careful research and defensive wards.",
      actorType: "character",
      data: {
        rank: 1,
        archetype: "Occult Scholar",
        skills: { investigation: 2, resolve: 2, influence: 1, stealth: 1, occult: 3 },
        composure: { current: 3, max: 5 },
        resources: { ward: { current: 1, max: 1, recovery: "short" } },
        conditions: [],
        breakthroughs: ["Catalogued Omen"]
      },
      items: [{ entryId: "warding-rite" }]
    }
  ];
}

export function mysticNoirCharacterTemplate(templateId: string): CharacterTemplate | undefined {
  return mysticNoirCharacterTemplates().find((template) => template.id === templateId);
}

export function mysticNoirCharacterImport(input: CharacterImportInput): CharacterImportResult {
  const source = importSource(input);
  const rank = clampInteger(source.rank, 1, 12, 1);
  const skills = normalizeNumberRecord(source.skills, { investigation: 1, resolve: 1, influence: 1, stealth: 1, occult: 1 });
  const composure = normalizePool(source.composure, 5 + rank);
  const warnings: string[] = [];
  const conditions = normalizeImportConditions(source.conditions ?? input.conditions, mysticNoirCompendiumEntry, warnings);
  const items = normalizeImportItems(source.items ?? input.items, mysticNoirCompendiumEntry, warnings, conditions);
  return {
    systemId: "mystic-noir",
    actorType: "character",
    name: stringValue(input.name) || stringValue(source.name) || "Imported Investigator",
    data: {
      rank,
      archetype: stringValue(source.archetype) || "Independent Investigator",
      skills,
      composure,
      resources: normalizeResourcePools(source.resources, {}),
      conditions: conditions.map((id) => ({ id })),
      breakthroughs: normalizeStringArray(source.breakthroughs)
    },
    items,
    warnings
  };
}

export function mysticNoirEncounterThreats(): EncounterThreat[] {
  return [
    {
      id: "arcane-ward",
      systemId: "mystic-noir",
      name: "Arcane Ward",
      summary: "Static pressure that complicates movement and investigation.",
      role: "hazard",
      budget: 40
    },
    {
      id: "masked-agent",
      systemId: "mystic-noir",
      name: "Masked Agent",
      summary: "Skilled rival who pushes the crew into costly choices.",
      role: "rival",
      budget: 60
    },
    {
      id: "rift-echo",
      systemId: "mystic-noir",
      name: "Rift Echo",
      summary: "Major supernatural pressure for a climactic case scene.",
      role: "elite",
      budget: 150
    }
  ];
}

export function mysticNoirEncounterPlan(party: Actor[], selections: EncounterThreatSelection[]): EncounterPlan {
  return buildEncounterPlan({
    systemId: "mystic-noir",
    partyRating: party.reduce((total, actor) => total + numericValue(actor.data.rank, 1) * 80, 0) || 80,
    threats: mysticNoirEncounterThreats(),
    selections
  });
}

export function mysticNoirAdvancementOptions(actor: Actor): AdvancementOption[] {
  const rank = numericValue(actor.data.rank, 1);
  if (rank >= 12) return [];
  return [
    {
      id: "case-breakthrough",
      systemId: "mystic-noir",
      name: `Case Breakthrough ${rank + 1}`,
      summary: "Increase rank, composure capacity, and the character's core investigative skill.",
      nextValue: rank + 1
    }
  ];
}

export function applyMysticNoirAdvancement(actor: Actor, optionId: string): Record<string, unknown> {
  const option = mysticNoirAdvancementOptions(actor).find((item) => item.id === optionId);
  if (!option) throw new Error(`Unknown advancement: ${optionId}`);
  const skills = { ...((actor.data.skills as Record<string, number> | undefined) ?? {}) };
  const archetype = typeof actor.data.archetype === "string" ? actor.data.archetype : "";
  const primarySkill = archetype === "Occult Scholar" ? "occult" : "investigation";
  skills[primarySkill] = numericValue(skills[primarySkill], 1) + 1;
  const composure = actor.data.composure as { current?: number; max?: number } | undefined;
  const breakthroughs = normalizeStringArray(actor.data.breakthroughs);
  const breakthrough = `Case ${option.nextValue} Breakthrough`;
  if (!breakthroughs.includes(breakthrough)) breakthroughs.push(breakthrough);
  const resources = normalizeResourcePools(actor.data.resources);
  return {
    ...actor.data,
    rank: option.nextValue,
    skills,
    composure: {
      current: numericValue(composure?.current, numericValue(composure?.max, 5)) + 1,
      max: numericValue(composure?.max, 5) + 1
    },
    resources,
    breakthroughs
  };
}

export function applyMysticNoirRest(actor: Actor, restType: SystemRestType): SystemRestResult {
  const composure = normalizePool(actor.data.composure, 5);
  const recoverAmount = restType === "long" ? composure.max - composure.current : Math.min(2, composure.max - composure.current);
  const nextComposure = { ...composure, current: composure.current + Math.max(0, recoverAmount) };
  const resources = recoverResourcePools(actor.data.resources, restType);
  const conditionUpdate = conditionsAfterRest(actor, mysticNoirCompendiumEntry, restType);
  const data = {
    ...actor.data,
    composure: nextComposure,
    resources: resources.value,
    conditions: conditionUpdate.conditions
  };
  return {
    systemId: "mystic-noir",
    actorId: actor.id,
    restType,
    summary: `${actor.name} completed ${restType === "long" ? "downtime" : "a breather"}`,
    recovered: { composure: Math.max(0, recoverAmount), resources: resources.recovered },
    removedConditions: conditionUpdate.removed,
    data
  };
}

export function mysticNoirSheet(actor: Actor, items: Item[] = []): MysticNoirSheet {
  const composure = actor.data.composure as { current?: number; max?: number } | undefined;
  return {
    actorId: actor.id,
    summary: `${actor.name}${composure ? ` (${composure.current ?? "?"}/${composure.max ?? "?"} composure)` : ""}`,
    data: actor.data,
    quickRolls: mysticNoirQuickRolls(actor, items),
    conditions: mysticNoirActorConditions(actor),
    inventory: items.filter((item) => item.actorId === actor.id && item.type !== "clue" && item.type !== "ritual" && item.type !== "spell" && item.type !== "talent"),
    spells: [],
    clues: items.filter((item) => item.actorId === actor.id && item.type === "clue"),
    rituals: items.filter((item) => item.actorId === actor.id && item.type === "ritual")
  };
}

export function useMysticNoirAction(actor: Actor, items: Item[] = [], rollId: string): SystemActionUseResult {
  const item = actionItemForRoll(actor, items, rollId, ["clue", "ritual"]);
  const consumed: SystemActionConsumption[] = [];
  let data = { ...actor.data };
  if (item) {
    const itemData = recordValue(item.data);
    const cost = recordValue(itemData.resourceCost);
    const resource = stringValue(cost.resource);
    const amount = Math.floor(numericValue(cost.amount, 0));
    if (resource && amount > 0) {
      const result = consumeResourcePool(data.resources, resource, amount, titleCaseWords(resource), "resource");
      data = { ...data, resources: result.pools };
      consumed.push(result.consumed);
    }
    const composureCost = Math.floor(numericValue(itemData.composureCost, 0));
    if (composureCost > 0) {
      const result = consumeComposure(data.composure, composureCost);
      data = { ...data, composure: result.composure };
      consumed.push(result.consumed);
    }
    data = applyMysticNoirActionSideEffects(data, itemData);
  }
  return { systemId: "mystic-noir", actorId: actor.id, rollId, consumed, data, items: [] };
}

function applyMysticNoirActionSideEffects(data: Record<string, unknown>, itemData: Record<string, unknown>): Record<string, unknown> {
  const conditions = normalizeConditionRecords(data.conditions);
  const clearsCondition = stringValue(itemData.clearsCondition);
  const keptConditions = clearsCondition ? conditions.filter((condition) => condition.id !== clearsCondition) : conditions;
  const pressureCondition = stringValue(itemData.pressureCondition);
  if (pressureCondition) {
    const entry = mysticNoirCompendiumEntry(pressureCondition);
    if (!entry || entry.type !== "condition") throw new Error(`Unknown Mystic Noir pressure condition: ${pressureCondition}`);
    if (!keptConditions.some((condition) => condition.id === pressureCondition)) keptConditions.push({ id: pressureCondition });
  }
  const composureHeal = Math.floor(numericValue(itemData.composureHeal, 0));
  if (composureHeal > 0) {
    const composure = normalizePool(data.composure, 5);
    return {
      ...data,
      composure: { ...composure, current: Math.min(composure.max, composure.current + composureHeal) },
      conditions: keptConditions
    };
  }
  return { ...data, conditions: keptConditions };
}

export function mysticNoirActorConditions(actor: Actor): AppliedCondition[] {
  const rawConditions = normalizeConditionRecords(actor.data.conditions);
  return rawConditions.map((condition) => {
    const entry = mysticNoirCompendiumEntry(condition.id);
    return {
      id: condition.id,
      name: entry?.name ?? condition.id,
      summary: entry?.summary ?? "",
      appliedAt: condition.appliedAt
    };
  });
}

export function applyMysticNoirCondition(actor: Actor, conditionId: string, appliedAt?: string): Record<string, unknown> {
  const entry = mysticNoirCompendiumEntry(conditionId);
  if (!entry || entry.type !== "condition") throw new Error(`Unknown condition: ${conditionId}`);
  const conditions = normalizeConditionRecords(actor.data.conditions);
  if (!conditions.some((condition) => condition.id === conditionId)) conditions.push({ id: conditionId, appliedAt });
  return { ...actor.data, conditions };
}

export function removeMysticNoirCondition(actor: Actor, conditionId: string): Record<string, unknown> {
  const conditions = normalizeConditionRecords(actor.data.conditions).filter((condition) => condition.id !== conditionId);
  return { ...actor.data, conditions };
}

function genericFantasyAttributeModifier(actor: Actor, ability: string): number {
  const attributes = actor.data.attributes as Record<string, number> | undefined;
  return abilityModifier(numericValue(attributes?.[ability], 10));
}

function dnd5eSrdAbilityKeys(): string[] {
  return Object.keys(defaultDnd5eSrdAttributes());
}

function dnd5eSrdSkills(): Array<{ id: string; label: string; ability: string }> {
  return [
    { id: "acrobatics", label: "Acrobatics", ability: "dexterity" },
    { id: "animal-handling", label: "Animal Handling", ability: "wisdom" },
    { id: "arcana", label: "Arcana", ability: "intelligence" },
    { id: "athletics", label: "Athletics", ability: "strength" },
    { id: "deception", label: "Deception", ability: "charisma" },
    { id: "history", label: "History", ability: "intelligence" },
    { id: "insight", label: "Insight", ability: "wisdom" },
    { id: "intimidation", label: "Intimidation", ability: "charisma" },
    { id: "investigation", label: "Investigation", ability: "intelligence" },
    { id: "medicine", label: "Medicine", ability: "wisdom" },
    { id: "nature", label: "Nature", ability: "intelligence" },
    { id: "perception", label: "Perception", ability: "wisdom" },
    { id: "performance", label: "Performance", ability: "charisma" },
    { id: "persuasion", label: "Persuasion", ability: "charisma" },
    { id: "religion", label: "Religion", ability: "intelligence" },
    { id: "sleight-of-hand", label: "Sleight of Hand", ability: "dexterity" },
    { id: "stealth", label: "Stealth", ability: "dexterity" },
    { id: "survival", label: "Survival", ability: "wisdom" }
  ];
}

function dnd5eSrdSkillDefinition(skillId: string): { id: string; label: string; ability: string } {
  return dnd5eSrdSkills().find((skill) => skill.id === normalizeDnd5eSrdSkillId(skillId)) ?? { id: "perception", label: "Perception", ability: "wisdom" };
}

function dnd5eSrdTools(): Array<{ id: string; label: string; ability: string }> {
  return [
    { id: "alchemists-supplies", label: "Alchemist's Supplies", ability: "intelligence" },
    { id: "brewers-supplies", label: "Brewer's Supplies", ability: "intelligence" },
    { id: "calligraphers-supplies", label: "Calligrapher's Supplies", ability: "dexterity" },
    { id: "carpenters-tools", label: "Carpenter's Tools", ability: "strength" },
    { id: "cartographers-tools", label: "Cartographer's Tools", ability: "wisdom" },
    { id: "cobblers-tools", label: "Cobbler's Tools", ability: "dexterity" },
    { id: "cooks-utensils", label: "Cook's Utensils", ability: "wisdom" },
    { id: "glassblowers-tools", label: "Glassblower's Tools", ability: "intelligence" },
    { id: "jewelers-tools", label: "Jeweler's Tools", ability: "intelligence" },
    { id: "leatherworkers-tools", label: "Leatherworker's Tools", ability: "dexterity" },
    { id: "masons-tools", label: "Mason's Tools", ability: "strength" },
    { id: "painters-supplies", label: "Painter's Supplies", ability: "wisdom" },
    { id: "potters-tools", label: "Potter's Tools", ability: "intelligence" },
    { id: "smiths-tools", label: "Smith's Tools", ability: "strength" },
    { id: "tinkers-tools", label: "Tinker's Tools", ability: "dexterity" },
    { id: "weavers-tools", label: "Weaver's Tools", ability: "dexterity" },
    { id: "woodcarvers-tools", label: "Woodcarver's Tools", ability: "dexterity" },
    { id: "disguise-kit", label: "Disguise Kit", ability: "charisma" },
    { id: "forgery-kit", label: "Forgery Kit", ability: "dexterity" },
    { id: "gaming-set", label: "Gaming Set", ability: "wisdom" },
    { id: "dice-set", label: "Dice Set", ability: "wisdom" },
    { id: "dragonchess-set", label: "Dragonchess Set", ability: "wisdom" },
    { id: "playing-cards", label: "Playing Cards", ability: "wisdom" },
    { id: "three-dragon-ante-set", label: "Three-Dragon Ante Set", ability: "wisdom" },
    { id: "herbalism-kit", label: "Herbalism Kit", ability: "intelligence" },
    { id: "musical-instrument", label: "Musical Instrument", ability: "charisma" },
    { id: "bagpipes", label: "Bagpipes", ability: "charisma" },
    { id: "drum", label: "Drum", ability: "charisma" },
    { id: "dulcimer", label: "Dulcimer", ability: "charisma" },
    { id: "flute", label: "Flute", ability: "charisma" },
    { id: "horn", label: "Horn", ability: "charisma" },
    { id: "lute", label: "Lute", ability: "charisma" },
    { id: "lyre", label: "Lyre", ability: "charisma" },
    { id: "pan-flute", label: "Pan Flute", ability: "charisma" },
    { id: "shawm", label: "Shawm", ability: "charisma" },
    { id: "viol", label: "Viol", ability: "charisma" },
    { id: "navigators-tools", label: "Navigator's Tools", ability: "wisdom" },
    { id: "poisoners-kit", label: "Poisoner's Kit", ability: "intelligence" },
    { id: "thieves-tools", label: "Thieves' Tools", ability: "dexterity" }
  ];
}

function dnd5eSrdToolDefinition(toolId: string): { id: string; label: string; ability: string } {
  return dnd5eSrdTools().find((tool) => tool.id === normalizeDnd5eSrdToolId(toolId)) ?? { id: "gaming-set", label: "Gaming Set", ability: "wisdom" };
}

function defaultDnd5eSrdAttributes(): Record<string, number> {
  return { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 };
}

function dnd5eSrdProficiencyBonus(actor: Actor): number {
  return dnd5eSrdProficiencyBonusForLevel(numericValue(actor.data.level, 1), actor.data.proficiencyBonus);
}

function dnd5eSrdProficiencyBonusForLevel(level: number, explicit: unknown): number {
  return Math.max(2, Math.floor(numericValue(explicit, 2 + Math.floor((Math.max(1, level) - 1) / 4))));
}

function dnd5eSrdSaveProficiencies(actor: Actor): string[] {
  return dnd5eSrdSaveProficienciesForClass(stringValue(actor.data.class), actor.data.saveProficiencies);
}

function dnd5eSrdSaveProficienciesForClass(className: string | undefined, explicit: unknown): string[] {
  const defaultAttributes = defaultDnd5eSrdAttributes();
  const explicitProficiencies = normalizeStringArray(explicit).map((ability) => ability.toLowerCase()).filter((ability) => ability in defaultAttributes);
  if (Array.isArray(explicit)) return explicitProficiencies;
  if (!className) return [];
  const normalizedClass = className.toLowerCase();
  if (normalizedClass === "barbarian" || normalizedClass === "fighter") return ["strength", "constitution"];
  if (normalizedClass === "bard") return ["dexterity", "charisma"];
  if (normalizedClass === "cleric") return ["wisdom", "charisma"];
  if (normalizedClass === "druid") return ["intelligence", "wisdom"];
  if (normalizedClass === "paladin") return ["wisdom", "charisma"];
  if (normalizedClass === "ranger") return ["strength", "dexterity"];
  if (normalizedClass === "monk") return ["strength", "dexterity"];
  if (normalizedClass === "sorcerer") return ["constitution", "charisma"];
  if (normalizedClass === "warlock") return ["wisdom", "charisma"];
  if (normalizedClass === "wizard") return ["intelligence", "wisdom"];
  if (normalizedClass === "rogue") return ["dexterity", "intelligence"];
  return [];
}

function dnd5eSrdSkillProficiencyMultiplier(actor: Actor, skillId: string): number {
  const normalizedSkillId = normalizeDnd5eSrdSkillId(skillId);
  if (dnd5eSrdSkillProficiencies(actor, "skillExpertise").includes(normalizedSkillId)) return 2;
  return dnd5eSrdSkillProficiencies(actor, "skillProficiencies").includes(normalizedSkillId) ? 1 : 0;
}

function dnd5eSrdSkillProficiencies(actor: Actor, field: "skillProficiencies" | "skillExpertise"): string[] {
  if (field === "skillExpertise") return dnd5eSrdSkillProficienciesFromExplicit(actor.data.skillExpertise);
  return dnd5eSrdSkillProficienciesForClass(stringValue(actor.data.class), actor.data.skillProficiencies);
}

function dnd5eSrdSkillProficienciesForClass(className: string | undefined, explicit: unknown): string[] {
  const explicitProficiencies = dnd5eSrdSkillProficienciesFromExplicit(explicit);
  if (Array.isArray(explicit)) return explicitProficiencies;
  if (!className) return [];
  const normalizedClass = className.toLowerCase();
  if (normalizedClass === "bard") return ["performance", "persuasion", "perception"];
  if (normalizedClass === "cleric") return ["medicine", "religion"];
  if (normalizedClass === "paladin") return ["athletics", "persuasion"];
  if (normalizedClass === "ranger") return ["nature", "perception", "survival"];
  if (normalizedClass === "monk") return ["acrobatics", "stealth"];
  if (normalizedClass === "sorcerer") return ["arcana", "persuasion"];
  if (normalizedClass === "warlock") return ["arcana", "intimidation"];
  if (normalizedClass === "wizard") return ["arcana", "history"];
  if (normalizedClass === "rogue") return ["stealth", "sleight-of-hand"];
  if (normalizedClass === "fighter" || normalizedClass === "barbarian") return ["athletics", "intimidation"];
  return [];
}

function dnd5eSrdSkillProficienciesFromExplicit(explicit: unknown): string[] {
  const skillIds = new Set(dnd5eSrdSkills().map((skill) => skill.id));
  return Array.from(
    new Set(
      normalizeStringArray(explicit)
        .map((skill) => normalizeDnd5eSrdSkillId(skill))
        .filter((skill) => skillIds.has(skill))
    )
  );
}

function normalizeDnd5eSrdSkillId(skill: string): string {
  return skill.trim().replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function dnd5eSrdToolProficiencyMultiplier(actor: Actor, toolId: string): number {
  const normalizedToolId = normalizeDnd5eSrdToolId(toolId);
  if (dnd5eSrdToolProficiencies(actor, "toolExpertise").includes(normalizedToolId)) return 2;
  return dnd5eSrdToolProficiencies(actor, "toolProficiencies").includes(normalizedToolId) ? 1 : 0;
}

function dnd5eSrdToolProficiencies(actor: Actor, field: "toolProficiencies" | "toolExpertise"): string[] {
  if (field === "toolExpertise") return dnd5eSrdToolProficienciesFromExplicit(actor.data.toolExpertise);
  return dnd5eSrdToolProficienciesForBackground(stringValue(actor.data.background) || "Soldier", actor.data.toolProficiencies);
}

function dnd5eSrdToolProficienciesForBackground(background: string, explicit: unknown): string[] {
  const explicitProficiencies = dnd5eSrdToolProficienciesFromExplicit(explicit);
  if (explicitProficiencies.length > 0) return explicitProficiencies;
  const normalizedBackground = background.toLowerCase();
  if (normalizedBackground === "acolyte" || normalizedBackground === "sage") return ["calligraphers-supplies"];
  if (normalizedBackground === "criminal") return ["thieves-tools"];
  if (normalizedBackground === "soldier") return ["gaming-set"];
  return [];
}

function dnd5eSrdToolProficienciesFromExplicit(explicit: unknown): string[] {
  const toolIds = new Set(dnd5eSrdTools().map((tool) => tool.id));
  return Array.from(
    new Set(
      normalizeStringArray(explicit)
        .map((tool) => normalizeDnd5eSrdToolId(tool))
        .filter((tool) => toolIds.has(tool))
    )
  );
}

function normalizeDnd5eSrdToolId(tool: string): string {
  return tool.trim().replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function dnd5eSrdBackgroundById(value: string): Dnd5eSrdCharacterBackground | undefined {
  const id = normalizeDnd5eSrdOriginId(value);
  return DND_5E_SRD_BACKGROUNDS.find((background) => background.id === id);
}

function dnd5eSrdSpeciesById(value: string): Dnd5eSrdCharacterSpecies | undefined {
  const id = normalizeDnd5eSrdOriginId(value);
  return DND_5E_SRD_SPECIES.find((species) => species.id === id);
}

function normalizeDnd5eSrdOriginId(value: string): string {
  return value.trim().replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function dnd5eSrdSpeciesResources(species: Dnd5eSrdCharacterSpecies, proficiencyBonus: number, level = 1, data: Record<string, unknown> = {}): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const normalizedLevel = Math.max(1, Math.floor(level));
  const origin = recordValue(data.origin);
  if (species.id === "dragonborn") {
    const resources: Record<string, Record<string, unknown> & { current: number; max: number }> = {
      breathWeapon: { current: proficiencyBonus, max: proficiencyBonus, recovery: "long" }
    };
    if (normalizedLevel >= 5) resources.draconicFlight = { current: 1, max: 1, recovery: "long" };
    return resources;
  }
  if (species.id === "dwarf") {
    return { stonecunning: { current: proficiencyBonus, max: proficiencyBonus, recovery: "long" } };
  }
  if (species.id === "elf") {
    const resources: Record<string, Record<string, unknown> & { current: number; max: number }> = {};
    if (normalizedLevel >= 3) resources.elfLineageLevel3 = { current: 1, max: 1, recovery: "long" };
    if (normalizedLevel >= 5) resources.elfLineageLevel5 = { current: 1, max: 1, recovery: "long" };
    return resources;
  }
  if (species.id === "gnome") {
    const lineage = dnd5eSrdGnomeLineageById(stringValue(origin.gnomeLineage) ?? "forest-gnome");
    if (lineage?.id === "forest-gnome") return { gnomeSpeakWithAnimals: { current: proficiencyBonus, max: proficiencyBonus, recovery: "long" } };
    return {};
  }
  if (species.id === "orc") {
    return {
      adrenalineRush: { current: proficiencyBonus, max: proficiencyBonus, recovery: "short" },
      relentlessEndurance: { current: 1, max: 1, recovery: "long" }
    };
  }
  if (species.id === "goliath") {
    const resources: Record<string, Record<string, unknown> & { current: number; max: number }> = {
      giantAncestry: { current: proficiencyBonus, max: proficiencyBonus, recovery: "long" }
    };
    if (normalizedLevel >= 5) resources.largeForm = { current: 1, max: 1, recovery: "long" };
    return resources;
  }
  if (species.id === "tiefling") {
    const resources: Record<string, Record<string, unknown> & { current: number; max: number }> = {};
    if (normalizedLevel >= 3) resources.tieflingLegacyLevel3 = { current: 1, max: 1, recovery: "long" };
    if (normalizedLevel >= 5) resources.tieflingLegacyLevel5 = { current: 1, max: 1, recovery: "long" };
    return resources;
  }
  return {};
}

function defaultDnd5eSrdSpeciesResourcesForData(data: Record<string, unknown>, level: number): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const origin = recordValue(data.origin);
  const speciesId = stringValue(origin.speciesId) ?? stringValue(data.species);
  if (!speciesId) return {};
  const species = dnd5eSrdSpeciesById(speciesId);
  if (!species) return {};
  return dnd5eSrdSpeciesResources(species, dnd5eSrdProficiencyBonusForLevel(level, data.proficiencyBonus), level, data);
}

function dnd5eSrdApplyDwarvenToughness(data: Record<string, unknown>, levels: number): void {
  const hp = normalizePool(data.hp, 1);
  const bonus = Math.max(1, Math.floor(levels));
  data.hp = {
    current: hp.current + bonus,
    max: hp.max + bonus
  };
}

function dnd5eSrdDragonbornAncestryChoices(
  species: Dnd5eSrdCharacterSpecies,
  options: Dnd5eSrdCharacterOriginOptions
): { origin: Record<string, unknown>; resistances: string[] } {
  const value: unknown = options.draconicAncestry;
  if (species.id !== "dragonborn") {
    if (value !== undefined) throw new Error("D&D SRD Draconic Ancestry is only available to Dragonborn characters");
    return { origin: {}, resistances: [] };
  }
  if (value === undefined) return { origin: {}, resistances: [] };
  if (typeof value !== "string" || !value.trim()) throw new Error("D&D SRD Draconic Ancestry must be a supported dragon identifier");
  const ancestor = dnd5eSrdDraconicAncestorById(value);
  if (!ancestor) throw new Error("Unknown D&D SRD Draconic Ancestry");
  return {
    origin: {
      draconicAncestry: ancestor.id,
      draconicAncestryName: ancestor.name,
      draconicAncestryDamageType: ancestor.damageType
    },
    resistances: [ancestor.damageType]
  };
}

function dnd5eSrdGoliathAncestryChoices(
  species: Dnd5eSrdCharacterSpecies,
  options: Dnd5eSrdCharacterOriginOptions
): { origin: Record<string, unknown> } {
  const value: unknown = options.giantAncestry;
  if (species.id !== "goliath") {
    if (value !== undefined) throw new Error("D&D SRD Giant Ancestry is only available to Goliath characters");
    return { origin: {} };
  }
  if (value === undefined) return { origin: {} };
  if (typeof value !== "string" || !value.trim()) throw new Error("D&D SRD Giant Ancestry must be a supported giant identifier");
  const ancestry = dnd5eSrdGiantAncestryById(value);
  if (!ancestry) throw new Error("Unknown D&D SRD Giant Ancestry");
  return {
    origin: {
      giantAncestry: ancestry.id,
      giantAncestryBenefit: ancestry.name,
      giantAncestryType: ancestry.giantType
    }
  };
}

function dnd5eSrdHumanOriginChoices(
  species: Dnd5eSrdCharacterSpecies,
  options: Dnd5eSrdCharacterOriginOptions,
  background: Dnd5eSrdCharacterBackground,
  classSkillProficiencies: string[] = []
): { origin: Record<string, unknown>; skillProficiencies: string[]; feats: string[] } {
  const skillProficiency = stringValue(options.skillProficiency);
  const originFeat = stringValue(options.originFeat);
  if (species.id !== "human") {
    if (skillProficiency) throw new Error("D&D SRD Skillful skill choice is only available to Human characters");
    if (originFeat) throw new Error("D&D SRD Versatile origin feat choice is only available to Human characters");
    return { origin: {}, skillProficiencies: [], feats: [] };
  }
  const origin: Record<string, unknown> = { resourceful: true };
  const skillProficiencies: string[] = [];
  if (skillProficiency) {
    const skillId = normalizeDnd5eSrdSkillId(skillProficiency);
    const skill = dnd5eSrdSkills().find((candidate) => candidate.id === skillId);
    if (!skill) throw new Error("D&D SRD Human Skillful requires a valid skill proficiency");
    if (background.skillProficiencies.includes(skill.id)) throw new Error(`D&D SRD Human Skillful already has ${skill.label} from ${background.name}`);
    if (classSkillProficiencies.includes(skill.id)) throw new Error(`D&D SRD Human Skillful already has ${skill.label} from the character's class`);
    origin.humanSkillProficiency = skill.id;
    skillProficiencies.push(skill.id);
  }
  const feat = originFeat ?? "Skilled";
  origin.humanOriginFeat = feat;
  return { origin, skillProficiencies, feats: [feat] };
}

function dnd5eSrdAssertSpeciesSpellcastingAbilityAvailable(species: Dnd5eSrdCharacterSpecies, options: Dnd5eSrdCharacterOriginOptions): void {
  if (!stringValue(options.speciesSpellcastingAbility)) return;
  if (species.id !== "elf" && species.id !== "gnome" && species.id !== "tiefling") throw new Error("D&D SRD species spellcasting ability choice is only available to Elf, Gnome, or Tiefling characters");
}

function dnd5eSrdElfOriginChoices(
  species: Dnd5eSrdCharacterSpecies,
  options: Dnd5eSrdCharacterOriginOptions
): { origin: Record<string, unknown>; items: CharacterTemplateItem[]; senses?: string[]; speed?: number } {
  const lineageChoice = stringValue(options.elfLineage);
  const cantripChoice = stringValue(options.elfCantrip);
  if (species.id !== "elf") {
    if (lineageChoice) throw new Error("D&D SRD Elven Lineage choice is only available to Elf characters");
    if (cantripChoice) throw new Error("D&D SRD High Elf cantrip choice is only available to Elf characters");
    return { origin: {}, items: [] };
  }
  const lineageId = normalizeDnd5eSrdElfLineageId(lineageChoice ?? "high-elf");
  const lineage = DND_5E_SRD_ELF_LINEAGES[lineageId];
  if (!lineage) throw new Error("D&D SRD Elf Elven Lineage must be Drow, High Elf, or Wood Elf");
  if (cantripChoice && lineage.id !== "high-elf") throw new Error("D&D SRD Elf cantrip replacement is only available to High Elf characters");
  const cantrip = lineage.id === "high-elf" ? dnd5eSrdHighElfCantrip(cantripChoice ?? lineage.cantrip) : lineage.cantrip;
  const spellcastingAbility = dnd5eSrdSpeciesSpellcastingAbility(stringValue(options.speciesSpellcastingAbility) ?? "intelligence");
  const baseSpellData = {
    speciesSpell: true,
    originSpell: "elf",
    elfLineage: lineage.id,
    spellcastingAbility,
    prepared: true,
    alwaysPrepared: true,
    spellSources: [{ kind: "species", speciesId: "elf", lineageId: lineage.id, selectedAtLevel: 1 }]
  };
  return {
    origin: {
      elfLineage: lineage.id,
      elfLineageName: lineage.name,
      speciesSpellcastingAbility: spellcastingAbility,
      elfCantrip: cantrip,
      elfLevel3Spell: lineage.level3Spell,
      elfLevel5Spell: lineage.level5Spell
    },
    items: [
      { entryId: cantrip, data: { ...baseSpellData, trait: "Elven Lineage" } },
      { entryId: lineage.level3Spell, data: { ...baseSpellData, trait: "Elven Lineage", minimumCharacterLevel: 3, speciesSpellResource: "elfLineageLevel3", speciesSpellResourceLabel: "Elf Level 3 Lineage Spell" } },
      { entryId: lineage.level5Spell, data: { ...baseSpellData, trait: "Elven Lineage", minimumCharacterLevel: 5, speciesSpellResource: "elfLineageLevel5", speciesSpellResourceLabel: "Elf Level 5 Lineage Spell" } }
    ],
    senses: lineage.senses,
    speed: lineage.speed
  };
}

function dnd5eSrdGnomeOriginChoices(
  species: Dnd5eSrdCharacterSpecies,
  options: Dnd5eSrdCharacterOriginOptions
): { origin: Record<string, unknown>; items: CharacterTemplateItem[] } {
  const lineageChoice = stringValue(options.gnomeLineage);
  if (species.id !== "gnome") {
    if (lineageChoice) throw new Error("D&D SRD Gnomish Lineage choice is only available to Gnome characters");
    return { origin: {}, items: [] };
  }
  const lineageId = normalizeDnd5eSrdGnomeLineageId(lineageChoice ?? "forest-gnome");
  const lineage = DND_5E_SRD_GNOME_LINEAGES[lineageId];
  if (!lineage) throw new Error("D&D SRD Gnome Gnomish Lineage must be Forest Gnome or Rock Gnome");
  const spellcastingAbility = dnd5eSrdSpeciesSpellcastingAbility(stringValue(options.speciesSpellcastingAbility) ?? "intelligence");
  const baseSpellData = {
    speciesSpell: true,
    originSpell: "gnome",
    gnomeLineage: lineage.id,
    spellcastingAbility,
    prepared: true,
    alwaysPrepared: true,
    spellSources: [{ kind: "species", speciesId: "gnome", lineageId: lineage.id, selectedAtLevel: 1 }]
  };
  const items: CharacterTemplateItem[] = lineage.cantrips.map((entryId) => ({ entryId, data: { ...baseSpellData, trait: "Gnomish Lineage" } }));
  if (lineage.spell) {
    items.push({ entryId: lineage.spell, data: { ...baseSpellData, trait: "Gnomish Lineage", speciesSpellResource: "gnomeSpeakWithAnimals", speciesSpellResourceLabel: "Gnome Speak with Animals" } });
  }
  return {
    origin: {
      gnomeLineage: lineage.id,
      gnomeLineageName: lineage.name,
      speciesSpellcastingAbility: spellcastingAbility,
      gnomeCantrips: [...lineage.cantrips],
      ...(lineage.spell ? { gnomeSpell: lineage.spell } : {}),
      ...(lineage.clockworkDevice ? { gnomeClockworkDevice: true } : {})
    },
    items
  };
}

function dnd5eSrdTieflingOriginChoices(
  species: Dnd5eSrdCharacterSpecies,
  options: Dnd5eSrdCharacterOriginOptions
): { origin: Record<string, unknown>; resistances: string[]; items: CharacterTemplateItem[] } {
  const legacyChoice = stringValue(options.tieflingLegacy);
  const abilityChoice = stringValue(options.speciesSpellcastingAbility);
  if (species.id !== "tiefling") {
    if (legacyChoice) throw new Error("D&D SRD Fiendish Legacy choice is only available to Tiefling characters");
    return { origin: {}, resistances: [], items: [] };
  }
  const legacyId = normalizeDnd5eSrdOriginId(legacyChoice ?? "infernal") as Dnd5eSrdTieflingLegacyId;
  const legacy = DND_5E_SRD_TIEFLING_LEGACIES[legacyId];
  if (!legacy) throw new Error("D&D SRD Tiefling Fiendish Legacy must be Abyssal, Chthonic, or Infernal");
  const spellcastingAbility = dnd5eSrdSpeciesSpellcastingAbility(abilityChoice ?? "charisma");
  const baseSpellData = {
    speciesSpell: true,
    originSpell: "tiefling",
    tieflingLegacy: legacy.id,
    spellcastingAbility,
    prepared: true,
    alwaysPrepared: true,
    spellSources: [{ kind: "species", speciesId: "tiefling", legacyId: legacy.id, selectedAtLevel: 1 }]
  };
  const origin = {
    tieflingLegacy: legacy.id,
    tieflingLegacyName: legacy.name,
    speciesSpellcastingAbility: spellcastingAbility,
    tieflingResistance: legacy.resistance,
    tieflingCantrip: legacy.cantrip,
    tieflingLevel3Spell: legacy.level3Spell,
    tieflingLevel5Spell: legacy.level5Spell
  };
  return {
    origin,
    resistances: [legacy.resistance],
    items: [
      { entryId: "thaumaturgy", data: { ...baseSpellData, trait: "Otherworldly Presence" } },
      { entryId: legacy.cantrip, data: { ...baseSpellData, trait: "Fiendish Legacy" } },
      { entryId: legacy.level3Spell, data: { ...baseSpellData, trait: "Fiendish Legacy", minimumCharacterLevel: 3, speciesSpellResource: "tieflingLegacyLevel3", speciesSpellResourceLabel: "Tiefling Level 3 Legacy Spell" } },
      { entryId: legacy.level5Spell, data: { ...baseSpellData, trait: "Fiendish Legacy", minimumCharacterLevel: 5, speciesSpellResource: "tieflingLegacyLevel5", speciesSpellResourceLabel: "Tiefling Level 5 Legacy Spell" } }
    ]
  };
}

function dnd5eSrdSpeciesSpellcastingAbility(value: string): string {
  const ability = normalizeDnd5eSrdOriginId(value);
  if (!DND_5E_SRD_SPECIES_SPELLCASTING_ABILITIES.includes(ability)) throw new Error("D&D SRD species spellcasting ability must be Intelligence, Wisdom, or Charisma");
  return ability;
}

function normalizeDnd5eSrdElfLineageId(value: string): Dnd5eSrdElfLineageId {
  const id = normalizeDnd5eSrdOriginId(value);
  if (id === "high") return "high-elf";
  if (id === "wood") return "wood-elf";
  return id as Dnd5eSrdElfLineageId;
}

function normalizeDnd5eSrdGnomeLineageId(value: string): Dnd5eSrdGnomeLineageId {
  const id = normalizeDnd5eSrdOriginId(value);
  if (id === "forest") return "forest-gnome";
  if (id === "rock") return "rock-gnome";
  return id as Dnd5eSrdGnomeLineageId;
}

function dnd5eSrdGnomeLineageById(value: string): Dnd5eSrdGnomeLineage | undefined {
  return DND_5E_SRD_GNOME_LINEAGES[normalizeDnd5eSrdGnomeLineageId(value)];
}

function dnd5eSrdHighElfCantrip(value: string): string {
  const cantrip = normalizeDnd5eSrdOriginId(value);
  if (!DND_5E_SRD_HIGH_ELF_WIZARD_CANTRIPS.includes(cantrip)) throw new Error("D&D SRD High Elf cantrip must be a compendium-backed Wizard cantrip");
  return cantrip;
}

function dnd5eSrdApplyAbilityScoreIncreases(data: Record<string, unknown>, background: Dnd5eSrdCharacterBackground, increases: unknown): void {
  const source = recordValue(increases);
  const entries = Object.entries(source)
    .map(([ability, value]) => [normalizeDnd5eSrdOriginId(ability), Math.floor(numericValue(value, Number.NaN))] as const)
    .filter(([, value]) => Number.isFinite(value) && value > 0);
  if (entries.length === 0) return;
  const defaultAttributes = defaultDnd5eSrdAttributes();
  const allowedAbilities = new Set(background.abilityScores);
  const seen = new Set<string>();
  for (const [ability, value] of entries) {
    if (!(ability in defaultAttributes)) throw new Error("D&D SRD ability score increases must use a valid ability");
    if (!allowedAbilities.has(ability)) throw new Error(`D&D SRD ${background.name} ability increases can only use ${background.abilityScores.join(", ")}`);
    if (seen.has(ability)) throw new Error("D&D SRD ability score increases cannot repeat an ability");
    if (value !== 1 && value !== 2) throw new Error("D&D SRD ability score increases must be 1 or 2");
    seen.add(ability);
  }
  const values = entries.map(([, value]) => value).sort((a, b) => b - a);
  const validSpread = values.length === 2 && values[0] === 2 && values[1] === 1;
  const validThreeOnes = values.length === 3 && values.every((value) => value === 1);
  if (!validSpread && !validThreeOnes) throw new Error("D&D SRD ability score increases must be +2/+1 or +1/+1/+1");
  const attributes = normalizeNumberRecord(data.attributes, defaultAttributes);
  const applied: Record<string, number> = {};
  for (const [ability, value] of entries) {
    const nextScore = Math.min(20, numericValue(attributes[ability], 10) + value);
    attributes[ability] = nextScore;
    applied[ability] = value;
  }
  data.attributes = attributes;
  data.origin = { ...recordValue(data.origin), abilityScoreIncreases: applied };
}

function dnd5eSrdCurrency(value: unknown): Record<string, number> {
  if (typeof value === "number" && Number.isFinite(value)) return dnd5eSrdCurrencyFromCopper(Math.max(0, Math.floor(value * 100)));
  return dnd5eSrdCurrencyFromCopper(dnd5eSrdCurrencyToCopper(value));
}

function dnd5eSrdCurrencyToCopper(value: unknown): number {
  const source = recordValue(value);
  const cp = Math.max(0, Math.floor(numericValue(source.cp, 0)));
  const sp = Math.max(0, Math.floor(numericValue(source.sp, 0)));
  const ep = Math.max(0, Math.floor(numericValue(source.ep, 0)));
  const gp = Math.max(0, Math.floor(numericValue(source.gp, 0)));
  const pp = Math.max(0, Math.floor(numericValue(source.pp, 0)));
  return cp + sp * 10 + ep * 50 + gp * 100 + pp * 1000;
}

function dnd5eSrdCurrencyFromCopper(copper: number): Record<string, number> {
  const safeCopper = Math.max(0, Math.floor(copper));
  const gp = Math.floor(safeCopper / 100);
  const sp = Math.floor((safeCopper % 100) / 10);
  const cp = safeCopper % 10;
  return { gp, sp, cp };
}

function dnd5eSrdFormatGp(copper: number): string {
  const currency = dnd5eSrdCurrencyFromCopper(copper) as { gp: number; sp: number; cp: number };
  return `${currency.gp + currency.sp / 10 + currency.cp / 100} GP`;
}

function stellarFrontiersAptitudeModifier(actor: Actor, aptitude: string): number {
  const aptitudes = actor.data.aptitudes as Record<string, number> | undefined;
  return numericValue(aptitudes?.[aptitude], 0);
}

function mysticNoirSkillModifier(actor: Actor, skill: string): number {
  const skills = actor.data.skills as Record<string, number> | undefined;
  return numericValue(skills?.[skill], 1);
}

function resolveGenericFantasyFormulaTokens(formula: string, actor: Actor): string {
  return formula
    .replace(/([+-]?)@spellcasting\b/g, (_match, operator: string) => {
      const className = stringValue(actor.data.class) || "";
      const ability = actor.systemId === DND_5E_SRD_SYSTEM_ID ? dnd5eSrdPrimaryAbility(className) : className === "Mender" ? "wisdom" : "charisma";
      const modifier = genericFantasyAttributeModifier(actor, ability);
      const signedModifier = operator === "-" ? -modifier : modifier;
      return operator ? formatSignedNumber(signedModifier) : String(signedModifier);
    })
    .replace(/([+-]?)@attributes\.([A-Za-z0-9_-]+)/g, (_match, operator: string, ability: string) => {
      const modifier = genericFantasyAttributeModifier(actor, ability);
      const signedModifier = operator === "-" ? -modifier : modifier;
      return operator ? formatSignedNumber(signedModifier) : String(signedModifier);
    });
}

function genericFantasyHealingFormula(actor: Actor, data: Record<string, unknown>, spellSlotLevel?: number): string {
  const baseFormula = resolveGenericFantasyFormulaTokens(stringValue(data.healingFormula) ?? "0", actor);
  const spellLevel = Math.floor(numericValue(data.level, 0));
  const slotLevel = spellActionSlotLevel(spellLevel, spellSlotLevel);
  const upcastFormula = stringValue(data.upcastFormula);
  let formula = spellLevel <= 0 || slotLevel <= spellLevel || !upcastFormula ? baseFormula : appendFormulaTerm(baseFormula, scaleDiceFormula(resolveGenericFantasyFormulaTokens(upcastFormula, actor), slotLevel - spellLevel));
  if (actor.systemId === DND_5E_SRD_SYSTEM_ID && spellLevel > 0 && dnd5eSrdHasLifeDisciple(actor)) {
    formula = appendFormulaTerm(formula, dnd5eSrdLifeSlotBonusFormula(slotLevel));
  }
  if (actor.systemId === DND_5E_SRD_SYSTEM_ID && dnd5eSrdHasLifeSupremeHealing(actor)) {
    formula = maximizeDiceTerms(formula);
  }
  return formula;
}

function maximizeDiceTerms(formula: string): string {
  return formula.replace(/\b(\d*)d(\d+)\b/gi, (_match, count: string, sides: string) => String(numericValue(count ? Number(count) : 1, 1) * numericValue(Number(sides), 0)));
}

function genericFantasyDamageFormula(actor: Actor, data: Record<string, unknown>, spellSlotLevel?: number, formulaKey = "damageFormula", upcastKey = "upcastFormula"): string {
  const baseFormula = resolveGenericFantasyFormulaTokens(stringValue(data[formulaKey]) ?? "0", actor);
  const spellLevel = Math.floor(numericValue(data.level, 0));
  const scaledBaseFormula = formulaKey === "damageFormula" && spellLevel <= 0 ? genericFantasyCantripDamageFormula(actor, data, baseFormula) : baseFormula;
  const slotLevel = spellActionSlotLevel(spellLevel, spellSlotLevel);
  const upcastFormula = stringValue(data[upcastKey]);
  let formula = spellLevel <= 0 || slotLevel <= spellLevel || !upcastFormula ? scaledBaseFormula : appendFormulaTerm(scaledBaseFormula, scaleDiceFormula(resolveGenericFantasyFormulaTokens(upcastFormula, actor), slotLevel - spellLevel));
  if (dnd5eSrdAppliesEmpoweredEvocation(actor, data, formulaKey)) {
    formula = appendFormulaTerm(formula, dnd5eSrdEvokerEmpoweredEvocationFormula(actor));
  }
  return formula;
}

function dnd5eSrdAppliesEmpoweredEvocation(actor: Actor, data: Record<string, unknown>, formulaKey: string): boolean {
  if (actor.systemId !== DND_5E_SRD_SYSTEM_ID || formulaKey !== "damageFormula") return false;
  if (!dnd5eSrdHasEvokerEmpoweredEvocation(actor)) return false;
  if ((stringValue(data.school) ?? "").toLowerCase() !== "evocation") return false;
  return Boolean(stringValue(data.damageFormula));
}

function genericFantasyCantripDamageFormula(actor: Actor, data: Record<string, unknown>, baseFormula: string): string {
  const scaling = recordValue(data.cantripScaling);
  const actorLevel = dnd5eSrdCharacterLevel(actor);
  for (const level of [17, 11, 5]) {
    if (actorLevel < level) continue;
    const formula = stringValue(scaling[`level${level}`]);
    if (formula) return resolveGenericFantasyFormulaTokens(formula, actor);
  }
  return baseFormula;
}

function dnd5eSrdSpeciesResourceAction(rollId: string): { key: string; label: string } | undefined {
  if (rollId === DND_5E_SRD_DRAGONBORN_BREATH_WEAPON_ROLL_ID) return { key: "breathWeapon", label: "Breath Weapon" };
  if (rollId === DND_5E_SRD_DRACONIC_FLIGHT_ROLL_ID) return { key: "draconicFlight", label: "Draconic Flight" };
  if (rollId === DND_5E_SRD_DWARF_STONECUNNING_ROLL_ID) return { key: "stonecunning", label: "Stonecunning" };
  if (rollId === DND_5E_SRD_GOLIATH_GIANT_ANCESTRY_ROLL_ID) return { key: "giantAncestry", label: "Giant Ancestry" };
  if (rollId === DND_5E_SRD_GOLIATH_LARGE_FORM_ROLL_ID) return { key: "largeForm", label: "Large Form" };
  if (rollId === DND_5E_SRD_ORC_ADRENALINE_RUSH_ROLL_ID) return { key: "adrenalineRush", label: "Adrenaline Rush" };
  if (rollId === DND_5E_SRD_ORC_RELENTLESS_ENDURANCE_ROLL_ID) return { key: "relentlessEndurance", label: "Relentless Endurance" };
  return undefined;
}

function dnd5eSrdHasSpeciesFeature(actor: Actor, featureName: string, resourceKey?: string): boolean {
  const features = normalizeStringArray(actor.data.features);
  const resources = recordValue(actor.data.resources);
  return features.includes(featureName) || Boolean(resourceKey && resourceKey in resources);
}

function dnd5eSrdHasDwarvenToughnessData(data: Record<string, unknown>): boolean {
  return stringValue(data.species) === "Dwarf" || normalizeStringArray(data.features).includes("Dwarven Toughness");
}

function dnd5eSrdHasDragonbornBreathWeapon(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Dragonborn" || dnd5eSrdHasSpeciesFeature(actor, "Breath Weapon", "breathWeapon");
}

function dnd5eSrdHasDraconicFlight(actor: Actor): boolean {
  return numericValue(actor.data.level, 1) >= 5 && (stringValue(actor.data.species) === "Dragonborn" || dnd5eSrdHasSpeciesFeature(actor, "Draconic Flight", "draconicFlight"));
}

function dnd5eSrdHasDwarfStonecunning(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Dwarf" || dnd5eSrdHasSpeciesFeature(actor, "Stonecunning", "stonecunning");
}

function dnd5eSrdHasGoliathGiantAncestry(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Goliath" || dnd5eSrdHasSpeciesFeature(actor, "Giant Ancestry", "giantAncestry");
}

function dnd5eSrdHasGoliathLargeForm(actor: Actor): boolean {
  return numericValue(actor.data.level, 1) >= 5 && (stringValue(actor.data.species) === "Goliath" || dnd5eSrdHasSpeciesFeature(actor, "Large Form", "largeForm"));
}

function dnd5eSrdHasHumanResourceful(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Human" || dnd5eSrdHasSpeciesFeature(actor, "Resourceful");
}

function dnd5eSrdHasHumanSkillful(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Human" || dnd5eSrdHasSpeciesFeature(actor, "Skillful");
}

function dnd5eSrdHasHumanVersatile(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Human" || dnd5eSrdHasSpeciesFeature(actor, "Versatile");
}

function dnd5eSrdHasElfElvenLineage(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Elf" || dnd5eSrdHasSpeciesFeature(actor, "Elven Lineage");
}

function dnd5eSrdHasElfFeyAncestry(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Elf" || dnd5eSrdHasSpeciesFeature(actor, "Fey Ancestry");
}

function dnd5eSrdHasElfTrance(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Elf" || dnd5eSrdHasSpeciesFeature(actor, "Trance");
}

function dnd5eSrdHasGnomeGnomishCunning(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Gnome" || dnd5eSrdHasSpeciesFeature(actor, "Gnomish Cunning");
}

function dnd5eSrdHasGnomeLineage(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Gnome" || dnd5eSrdHasSpeciesFeature(actor, "Gnomish Lineage");
}

function dnd5eSrdHasHalflingLuck(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Halfling" || dnd5eSrdHasSpeciesFeature(actor, "Luck");
}

function dnd5eSrdHasHalflingBrave(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Halfling" || dnd5eSrdHasSpeciesFeature(actor, "Brave");
}

function dnd5eSrdHasHalflingNimbleness(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Halfling" || dnd5eSrdHasSpeciesFeature(actor, "Halfling Nimbleness");
}

function dnd5eSrdHasHalflingNaturallyStealthy(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Halfling" || dnd5eSrdHasSpeciesFeature(actor, "Naturally Stealthy");
}

function dnd5eSrdHasTieflingFiendishLegacy(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Tiefling" || dnd5eSrdHasSpeciesFeature(actor, "Fiendish Legacy");
}

function dnd5eSrdHasTieflingOtherworldlyPresence(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Tiefling" || dnd5eSrdHasSpeciesFeature(actor, "Otherworldly Presence");
}

function dnd5eSrdHasOrcAdrenalineRush(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Orc" || dnd5eSrdHasSpeciesFeature(actor, "Adrenaline Rush", "adrenalineRush");
}

function dnd5eSrdHasOrcRelentlessEndurance(actor: Actor): boolean {
  return stringValue(actor.data.species) === "Orc" || dnd5eSrdHasSpeciesFeature(actor, "Relentless Endurance", "relentlessEndurance");
}

function dnd5eSrdHasSecondWind(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Fighter") >= 1) return true;
  if (normalizeStringArray(actor.data.features).includes("Second Wind")) return true;
  return "secondWind" in recordValue(actor.data.resources);
}

function dnd5eSrdHasActionSurge(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Fighter") >= 2) return true;
  if (normalizeStringArray(actor.data.features).includes("Action Surge")) return true;
  return "actionSurge" in recordValue(actor.data.resources);
}

function dnd5eSrdHasTacticalMind(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Fighter") >= 2) return true;
  return normalizeStringArray(actor.data.features).includes("Tactical Mind");
}

function dnd5eSrdHasTacticalShift(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Fighter") >= 5) return true;
  return normalizeStringArray(actor.data.features).includes("Tactical Shift");
}

function dnd5eSrdHasChampionCritical(actor: Actor): boolean {
  return dnd5eSrdHasChampionImprovedCritical(actor) || dnd5eSrdHasChampionSuperiorCritical(actor);
}

function dnd5eSrdSelectedSubclass(actor: Actor, className: string): string | undefined {
  const subclasses = recordValue(actor.data.subclasses);
  const stored = Object.entries(subclasses).find(([key]) => key.toLowerCase() === className.toLowerCase())?.[1];
  const legacy = stringValue(actor.data.class)?.toLowerCase() === className.toLowerCase() ? actor.data.subclass : undefined;
  return stringValue(stored) ?? stringValue(legacy);
}

function dnd5eSrdHasSelectedSubclassLevel(actor: Actor, className: string, minimumLevel: number, ...selections: string[]): boolean {
  const classLevel = dnd5eSrdClassLevel(actor, className);
  if (classLevel < minimumLevel) return false;
  const selected = dnd5eSrdSelectedSubclass(actor, className);
  return Boolean(selected && selections.some((selection) => selection.toLowerCase() === selected.toLowerCase()));
}

function dnd5eSrdLegacySubclassStateAllowed(actor: Actor, className: string): boolean {
  return dnd5eSrdSelectedSubclass(actor, className) === undefined;
}

function dnd5eSrdHasChampionImprovedCritical(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Fighter", 3, "champion")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Fighter") && normalizeStringArray(actor.data.features).includes("Improved Critical");
}

function dnd5eSrdHasChampionRemarkableAthlete(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Fighter", 3, "champion")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Fighter") && normalizeStringArray(actor.data.features).includes("Remarkable Athlete");
}

function dnd5eSrdHasChampionHeroicWarrior(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Fighter", 10, "champion")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Fighter") && normalizeStringArray(actor.data.features).includes("Heroic Warrior");
}

function dnd5eSrdHasChampionSuperiorCritical(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Fighter", 15, "champion")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Fighter") && normalizeStringArray(actor.data.features).includes("Superior Critical");
}

function dnd5eSrdHasChampionSurvivor(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Fighter", 18, "champion")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Fighter") && normalizeStringArray(actor.data.features).includes("Survivor");
}

function dnd5eSrdHasChannelDivinity(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Cleric") >= 2) return true;
  if (normalizeStringArray(actor.data.features).includes("Channel Divinity")) return true;
  return "channelDivinity" in recordValue(actor.data.resources);
}

function dnd5eSrdHasClericChannelDivinity(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdClassLevel(actor, "Cleric") >= 2) return true;
  return features.includes("Divine Spark") || features.includes("Turn Undead") || features.includes("Sear Undead");
}

function dnd5eSrdHasSearUndead(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Cleric") >= 5) return true;
  return normalizeStringArray(actor.data.features).includes("Sear Undead");
}

function dnd5eSrdHasLifeDisciple(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Cleric", 3, "life-domain", "Life Domain")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Cleric") && normalizeStringArray(actor.data.features).includes("Disciple of Life");
}

function dnd5eSrdHasLifePreserveLife(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Cleric", 3, "life-domain", "Life Domain")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Cleric") && normalizeStringArray(actor.data.features).includes("Preserve Life");
}

function dnd5eSrdHasLifeBlessedHealer(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Cleric", 6, "life-domain", "Life Domain")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Cleric") && normalizeStringArray(actor.data.features).includes("Blessed Healer");
}

function dnd5eSrdHasLifeSupremeHealing(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Cleric", 17, "life-domain", "Life Domain")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Cleric") && normalizeStringArray(actor.data.features).includes("Supreme Healing");
}

function dnd5eSrdHasBardicInspiration(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Bard") >= 1) return true;
  return normalizeStringArray(actor.data.features).includes("Bardic Inspiration") || "bardicInspiration" in recordValue(actor.data.resources);
}

function dnd5eSrdHasJackOfAllTrades(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Bard") >= 2) return true;
  return normalizeStringArray(actor.data.features).includes("Jack of All Trades");
}

function dnd5eSrdHasFontOfInspiration(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Bard") >= 5) return true;
  return normalizeStringArray(actor.data.features).includes("Font of Inspiration");
}

function dnd5eSrdHasLoreCuttingWords(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Bard", 3, "college-of-lore", "College of Lore")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Bard") && (features.includes("College of Lore") || features.includes("Cutting Words"));
}

function dnd5eSrdHasLoreMagicalDiscoveries(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Bard", 6, "college-of-lore", "College of Lore")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Bard") && features.includes("Magical Discoveries");
}

function dnd5eSrdHasLorePeerlessSkill(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Bard", 14, "college-of-lore", "College of Lore")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Bard") && features.includes("Peerless Skill");
}

function dnd5eSrdHasLayOnHands(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Paladin") >= 1) return true;
  return normalizeStringArray(actor.data.features).includes("Lay On Hands") || "layOnHands" in recordValue(actor.data.resources);
}

function dnd5eSrdHasPaladinsSmite(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Paladin") >= 2) return true;
  return normalizeStringArray(actor.data.features).includes("Paladin's Smite") || "paladinsSmite" in recordValue(actor.data.resources);
}

function dnd5eSrdHasFaithfulSteed(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Paladin") >= 5) return true;
  return normalizeStringArray(actor.data.features).includes("Faithful Steed") || "faithfulSteed" in recordValue(actor.data.resources);
}

function dnd5eSrdHasDevotionSacredWeapon(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Paladin", 3, "oath-of-devotion", "Oath of Devotion")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Paladin") && (features.includes("Oath of Devotion") || features.includes("Sacred Weapon"));
}

function dnd5eSrdHasDevotionAura(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Paladin", 7, "oath-of-devotion", "Oath of Devotion")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Paladin") && features.includes("Aura of Devotion");
}

function dnd5eSrdHasDevotionSmiteProtection(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Paladin", 15, "oath-of-devotion", "Oath of Devotion")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Paladin") && features.includes("Smite of Protection");
}

function dnd5eSrdHasDevotionHolyNimbus(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Paladin", 20, "oath-of-devotion", "Oath of Devotion")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Paladin") && (features.includes("Holy Nimbus") || "holyNimbus" in recordValue(actor.data.resources));
}

function dnd5eSrdHasHuntersMark(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Ranger") >= 1) return true;
  return normalizeStringArray(actor.data.features).includes("Favored Enemy") || normalizeStringArray(actor.data.features).includes("Hunter's Mark") || "favoredEnemy" in recordValue(actor.data.resources);
}

function dnd5eSrdHasHunterLore(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Ranger", 3, "hunter")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Ranger") && (features.includes("Hunter") || features.includes("Hunter's Lore"));
}

function dnd5eSrdHasHunterPrey(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Ranger", 3, "hunter")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Ranger") && features.includes("Hunter's Prey");
}

function dnd5eSrdHasHunterDefensiveTactics(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Ranger", 7, "hunter")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Ranger") && features.includes("Defensive Tactics");
}

function dnd5eSrdHasHunterSuperiorPrey(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Ranger", 11, "hunter")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Ranger") && features.includes("Superior Hunter's Prey");
}

function dnd5eSrdHasHunterSuperiorDefense(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Ranger", 15, "hunter")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Ranger") && features.includes("Superior Hunter's Defense");
}

function dnd5eSrdHasMartialArts(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Monk") >= 1) return true;
  return normalizeStringArray(actor.data.features).includes("Martial Arts");
}

function dnd5eSrdHasMonkFocus(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Monk") >= 2) return true;
  return normalizeStringArray(actor.data.features).includes("Monk's Focus") || "focus" in recordValue(actor.data.resources);
}

function dnd5eSrdHasDeflectAttacks(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Monk") >= 3) return true;
  return normalizeStringArray(actor.data.features).includes("Deflect Attacks");
}

function dnd5eSrdHasStunningStrike(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Monk") >= 5) return true;
  return normalizeStringArray(actor.data.features).includes("Stunning Strike");
}

function dnd5eSrdHasOpenHandTechnique(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Monk", 3, "warrior-of-the-open-hand", "Warrior of the Open Hand")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Monk") && (features.includes("Warrior of the Open Hand") || features.includes("Open Hand Technique"));
}

function dnd5eSrdHasOpenHandWholeness(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Monk", 6, "warrior-of-the-open-hand", "Warrior of the Open Hand")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Monk") && (features.includes("Wholeness of Body") || "wholenessOfBody" in recordValue(actor.data.resources));
}

function dnd5eSrdHasOpenHandFleetStep(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Monk", 11, "warrior-of-the-open-hand", "Warrior of the Open Hand")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Monk") && features.includes("Fleet Step");
}

function dnd5eSrdHasOpenHandQuiveringPalm(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Monk", 17, "warrior-of-the-open-hand", "Warrior of the Open Hand")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Monk") && features.includes("Quivering Palm");
}

function dnd5eSrdHasInnateSorcery(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Sorcerer") >= 1) return true;
  return normalizeStringArray(actor.data.features).includes("Innate Sorcery") || "innateSorcery" in recordValue(actor.data.resources);
}

function dnd5eSrdHasFontOfMagic(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Sorcerer") >= 2) return true;
  return normalizeStringArray(actor.data.features).includes("Font of Magic") || "sorceryPoints" in recordValue(actor.data.resources);
}

function dnd5eSrdHasMetamagic(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Sorcerer") >= 2) return true;
  return normalizeStringArray(actor.data.features).includes("Metamagic");
}

function dnd5eSrdHasDraconicResilience(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Sorcerer", 3, "draconic-sorcery", "Draconic Sorcery")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Sorcerer") && (features.includes("Draconic Sorcery") || features.includes("Draconic Resilience"));
}

function dnd5eSrdHasDraconicElementalAffinity(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Sorcerer", 6, "draconic-sorcery", "Draconic Sorcery")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Sorcerer") && features.includes("Elemental Affinity");
}

function dnd5eSrdHasDraconicWings(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Sorcerer", 14, "draconic-sorcery", "Draconic Sorcery")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Sorcerer") && (features.includes("Dragon Wings") || "dragonWings" in recordValue(actor.data.resources));
}

function dnd5eSrdHasDraconicCompanion(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Sorcerer", 18, "draconic-sorcery", "Draconic Sorcery")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Sorcerer") && (features.includes("Dragon Companion") || "dragonCompanion" in recordValue(actor.data.resources));
}

function dnd5eSrdHasEvokerPotentCantrip(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Wizard", 3, "evoker")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Wizard") && (features.includes("Evoker") || features.includes("Potent Cantrip"));
}

function dnd5eSrdHasEvokerSculptSpells(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Wizard", 6, "evoker")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Wizard") && features.includes("Sculpt Spells");
}

function dnd5eSrdHasEvokerEmpoweredEvocation(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Wizard", 10, "evoker")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Wizard") && features.includes("Empowered Evocation");
}

function dnd5eSrdHasEvokerOverchannel(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Wizard", 14, "evoker")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Wizard") && (features.includes("Overchannel") || "overchannel" in recordValue(actor.data.resources));
}

function dnd5eSrdHasSorcerousRestoration(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Sorcerer") >= 5) return true;
  return normalizeStringArray(actor.data.features).includes("Sorcerous Restoration") || "sorcerousRestoration" in recordValue(actor.data.resources);
}

function dnd5eSrdHasEldritchInvocations(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Warlock") >= 1) return true;
  return normalizeStringArray(actor.data.features).includes("Eldritch Invocations");
}

function dnd5eSrdHasMagicalCunning(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Warlock") >= 2) return true;
  return normalizeStringArray(actor.data.features).includes("Magical Cunning") || "magicalCunning" in recordValue(actor.data.resources);
}

function dnd5eSrdHasFiendDarkBlessing(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Warlock", 3, "fiend-patron", "Fiend Patron")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Warlock") && (features.includes("Fiend Patron") || features.includes("Dark One's Blessing"));
}

function dnd5eSrdHasFiendDarkLuck(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Warlock", 6, "fiend-patron", "Fiend Patron")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Warlock") && (features.includes("Dark One's Own Luck") || "fiendLuck" in recordValue(actor.data.resources));
}

function dnd5eSrdHasFiendResilience(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Warlock", 10, "fiend-patron", "Fiend Patron")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Warlock") && features.includes("Fiendish Resilience");
}

function dnd5eSrdHasFiendHurlThroughHell(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Warlock", 14, "fiend-patron", "Fiend Patron")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Warlock") && (features.includes("Hurl Through Hell") || "hurlThroughHell" in recordValue(actor.data.resources));
}

function dnd5eSrdHasWildShape(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Druid") >= 2) return true;
  return normalizeStringArray(actor.data.features).includes("Wild Shape") || "wildShape" in recordValue(actor.data.resources);
}

function dnd5eSrdHasWildCompanion(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Druid") >= 2) return true;
  return normalizeStringArray(actor.data.features).includes("Wild Companion");
}

function dnd5eSrdHasWildResurgence(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Druid") >= 5) return true;
  return normalizeStringArray(actor.data.features).includes("Wild Resurgence") || "wildResurgence" in recordValue(actor.data.resources);
}

function dnd5eSrdHasMoonCircleForms(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Druid", 3, "circle-of-the-moon", "Circle of the Moon")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Druid") && (features.includes("Circle of the Moon") || features.includes("Circle Forms"));
}

function dnd5eSrdHasMoonImprovedCircleForms(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Druid", 6, "circle-of-the-moon", "Circle of the Moon")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Druid") && features.includes("Improved Circle Forms");
}

function dnd5eSrdHasMoonlightStep(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Druid", 10, "circle-of-the-moon", "Circle of the Moon")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Druid") && (features.includes("Moonlight Step") || "moonlightStep" in recordValue(actor.data.resources));
}

function dnd5eSrdHasMoonLunarForm(actor: Actor): boolean {
  const features = normalizeStringArray(actor.data.features);
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Druid", 14, "circle-of-the-moon", "Circle of the Moon")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Druid") && features.includes("Lunar Form");
}

function dnd5eSrdHasSneakAttack(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Rogue") >= 1) return true;
  return normalizeStringArray(actor.data.features).includes("Sneak Attack");
}

function dnd5eSrdHasCunningStrike(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Rogue") >= 5) return true;
  return normalizeStringArray(actor.data.features).includes("Cunning Strike");
}

function dnd5eSrdHasThiefFastHands(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Rogue", 3, "thief")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Rogue") && normalizeStringArray(actor.data.features).includes("Fast Hands");
}

function dnd5eSrdHasThiefSecondStoryWork(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Rogue", 3, "thief")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Rogue") && normalizeStringArray(actor.data.features).includes("Second-Story Work");
}

function dnd5eSrdHasThiefSupremeSneak(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Rogue", 9, "thief")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Rogue") && normalizeStringArray(actor.data.features).includes("Supreme Sneak");
}

function dnd5eSrdHasThiefUseMagicDevice(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Rogue", 13, "thief")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Rogue") && normalizeStringArray(actor.data.features).includes("Use Magic Device");
}

function dnd5eSrdHasThiefReflexes(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Rogue", 17, "thief")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Rogue") && normalizeStringArray(actor.data.features).includes("Thief's Reflexes");
}

function dnd5eSrdHasRage(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Barbarian") >= 1) return true;
  return normalizeStringArray(actor.data.features).includes("Rage") || "rage" in recordValue(actor.data.resources);
}

function dnd5eSrdHasDangerSense(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Barbarian") >= 2) return true;
  return normalizeStringArray(actor.data.features).includes("Danger Sense");
}

function dnd5eSrdHasRecklessAttack(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Barbarian") >= 2) return true;
  return normalizeStringArray(actor.data.features).includes("Reckless Attack");
}

function dnd5eSrdHasBerserkerFrenzy(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Barbarian", 3, "path-of-the-berserker", "Path of the Berserker")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Barbarian") && normalizeStringArray(actor.data.features).includes("Frenzy");
}

function dnd5eSrdHasBerserkerMindlessRage(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Barbarian", 6, "path-of-the-berserker", "Path of the Berserker")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Barbarian") && normalizeStringArray(actor.data.features).includes("Mindless Rage");
}

function dnd5eSrdHasBerserkerRetaliation(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Barbarian", 10, "path-of-the-berserker", "Path of the Berserker")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Barbarian") && normalizeStringArray(actor.data.features).includes("Retaliation");
}

function dnd5eSrdHasBerserkerIntimidatingPresence(actor: Actor): boolean {
  if (dnd5eSrdHasSelectedSubclassLevel(actor, "Barbarian", 14, "path-of-the-berserker", "Path of the Berserker")) return true;
  return dnd5eSrdLegacySubclassStateAllowed(actor, "Barbarian") && normalizeStringArray(actor.data.features).includes("Intimidating Presence");
}

/** Complete cumulative base-class schedule at this class level. */
export function dnd5eSrdClassFeaturesForLevel(className: string, level: number): string[] {
  const canonicalClassName = Object.keys(dnd5eSrdMulticlassPrerequisites).find((candidate) => candidate.toLowerCase() === className.toLowerCase()) ?? className;
  const classFeatures = canonicalClassName === "Fighter" ? dnd5eSrdFighterFeaturesForLevel(level)
    : canonicalClassName === "Barbarian" ? dnd5eSrdBarbarianFeaturesForLevel(level)
    : canonicalClassName === "Bard" ? dnd5eSrdBardFeaturesForLevel(level)
    : canonicalClassName === "Cleric" ? dnd5eSrdClericFeaturesForLevel(level)
    : canonicalClassName === "Paladin" ? dnd5eSrdPaladinFeaturesForLevel(level)
    : canonicalClassName === "Druid" ? dnd5eSrdDruidFeaturesForLevel(level)
    : canonicalClassName === "Ranger" ? dnd5eSrdRangerFeaturesForLevel(level)
    : canonicalClassName === "Monk" ? dnd5eSrdMonkFeaturesForLevel(level)
    : canonicalClassName === "Sorcerer" ? dnd5eSrdSorcererFeaturesForLevel(level)
    : canonicalClassName === "Warlock" ? dnd5eSrdWarlockFeaturesForLevel(level)
    : canonicalClassName === "Wizard" ? dnd5eSrdWizardFeaturesForLevel(level)
    : canonicalClassName === "Rogue" ? dnd5eSrdRogueFeaturesForLevel(level)
    : [];
  if (Array.from({ length: level }, (_, index) => dnd5eSrdFeatGrantAtClassLevel(canonicalClassName, index + 1)).includes("general")) classFeatures.push("Ability Score Improvement");
  if (Array.from({ length: level }, (_, index) => dnd5eSrdFeatGrantAtClassLevel(canonicalClassName, index + 1)).includes("epic-boon")) classFeatures.push("Epic Boon");
  return [...new Set(classFeatures)];
}

function dnd5eSrdApplyClassFeatures(features: string[], className: string, level: number): string[] {
  return [...new Set([...features, ...dnd5eSrdClassFeaturesForLevel(className, level)])];
}

function dnd5eSrdApplyClassCombat(combat: Record<string, unknown>, className: string, level: number, speed: unknown): Record<string, unknown> {
  if (className !== "Fighter" && className !== "Barbarian" && className !== "Paladin" && className !== "Ranger" && className !== "Monk") return combat;
  const attacksPerAction =
    className === "Fighter"
      ? dnd5eSrdFighterAttacksPerAction(level)
      : className === "Barbarian"
        ? dnd5eSrdBarbarianAttacksPerAction(level)
        : className === "Paladin"
          ? dnd5eSrdPaladinAttacksPerAction(level)
          : className === "Ranger"
            ? dnd5eSrdRangerAttacksPerAction(level)
            : dnd5eSrdMonkAttacksPerAction(level);
  return {
    ...combat,
    attacksPerAction,
    ...(className === "Fighter" && level >= 5 ? { tacticalShift: { movementFt: dnd5eSrdTacticalShiftMovementFromSpeed(speed), opportunityAttacks: false } } : {}),
    ...(className === "Barbarian" && level >= 5 ? { fastMovement: { bonusFt: 10, armorRestriction: "not wearing Heavy armor" } } : {}),
    ...(className === "Monk" && dnd5eSrdMonkUnarmoredMovementBonus(level) > 0 ? { unarmoredMovement: { bonusFt: dnd5eSrdMonkUnarmoredMovementBonus(level), armorRestriction: "not wearing armor or wielding a Shield" } } : {})
  };
}

function dnd5eSrdFighterFeaturesForLevel(level: number): string[] {
  const features = ["Fighting Style", "Second Wind", "Weapon Mastery"];
  if (level >= 2) features.push("Action Surge", "Tactical Mind");
  if (level >= 3) features.push("Fighter Subclass");
  if (level >= 5) features.push("Extra Attack", "Tactical Shift");
  if (level >= 9) features.push("Indomitable", "Tactical Master");
  if (level >= 11) features.push("Two Extra Attacks");
  if (level >= 13) features.push("Studied Attacks");
  if (level >= 20) features.push("Three Extra Attacks");
  return features;
}

function dnd5eSrdBarbarianFeaturesForLevel(level: number): string[] {
  const features = ["Rage", "Unarmored Defense", "Weapon Mastery"];
  if (level >= 2) features.push("Danger Sense", "Reckless Attack");
  if (level >= 3) features.push("Barbarian Subclass", "Primal Knowledge");
  if (level >= 5) features.push("Extra Attack", "Fast Movement");
  if (level >= 7) features.push("Feral Instinct", "Instinctive Pounce");
  if (level >= 9) features.push("Brutal Strike");
  if (level >= 11) features.push("Relentless Rage");
  if (level >= 13) features.push("Improved Brutal Strike");
  if (level >= 15) features.push("Persistent Rage");
  if (level >= 18) features.push("Indomitable Might");
  if (level >= 20) features.push("Primal Champion");
  return features;
}

function dnd5eSrdBardFeaturesForLevel(level: number): string[] {
  const features = ["Bardic Inspiration", "Spellcasting"];
  if (level >= 2) features.push("Expertise", "Jack of All Trades");
  if (level >= 3) features.push("Bard Subclass");
  if (level >= 5) features.push("Font of Inspiration");
  if (level >= 7) features.push("Countercharm");
  if (level >= 9) features.push("Expertise");
  if (level >= 10) features.push("Magical Secrets");
  if (level >= 18) features.push("Superior Inspiration");
  if (level >= 20) features.push("Words of Creation");
  return features;
}

function dnd5eSrdClericFeaturesForLevel(level: number): string[] {
  const features = ["Spellcasting", "Divine Order"];
  if (level >= 2) features.push("Channel Divinity", "Divine Spark", "Turn Undead");
  if (level >= 3) features.push("Cleric Subclass");
  if (level >= 5) features.push("Sear Undead");
  if (level >= 7) features.push("Blessed Strikes");
  if (level >= 10) features.push("Divine Intervention");
  if (level >= 14) features.push("Improved Blessed Strikes");
  if (level >= 20) features.push("Greater Divine Intervention");
  return features;
}

function dnd5eSrdPaladinFeaturesForLevel(level: number): string[] {
  const features = ["Lay On Hands", "Spellcasting", "Weapon Mastery"];
  if (level >= 2) features.push("Fighting Style", "Paladin's Smite");
  if (level >= 3) features.push("Channel Divinity", "Paladin Subclass");
  if (level >= 5) features.push("Extra Attack", "Faithful Steed");
  if (level >= 6) features.push("Aura of Protection");
  if (level >= 9) features.push("Abjure Foes");
  if (level >= 10) features.push("Aura of Courage");
  if (level >= 11) features.push("Radiant Strikes");
  if (level >= 14) features.push("Restoring Touch");
  if (level >= 18) features.push("Aura Expansion");
  return features;
}

function dnd5eSrdDruidFeaturesForLevel(level: number): string[] {
  const features = ["Spellcasting", "Druidic", "Primal Order"];
  if (level >= 2) features.push("Wild Shape", "Wild Companion");
  if (level >= 3) features.push("Druid Subclass");
  if (level >= 5) features.push("Wild Resurgence");
  if (level >= 7) features.push("Elemental Fury");
  if (level >= 15) features.push("Improved Elemental Fury");
  if (level >= 18) features.push("Beast Spells");
  if (level >= 20) features.push("Archdruid");
  return features;
}

function dnd5eSrdRangerFeaturesForLevel(level: number): string[] {
  const features = ["Spellcasting", "Favored Enemy", "Weapon Mastery"];
  if (level >= 2) features.push("Deft Explorer", "Fighting Style");
  if (level >= 3) features.push("Ranger Subclass");
  if (level >= 5) features.push("Extra Attack");
  if (level >= 6) features.push("Roving");
  if (level >= 9) features.push("Expertise");
  if (level >= 10) features.push("Tireless");
  if (level >= 13) features.push("Relentless Hunter");
  if (level >= 14) features.push("Nature's Veil");
  if (level >= 17) features.push("Precise Hunter");
  if (level >= 18) features.push("Feral Senses");
  if (level >= 20) features.push("Foe Slayer");
  return features;
}

function dnd5eSrdMonkFeaturesForLevel(level: number): string[] {
  const features = ["Martial Arts", "Unarmored Defense"];
  if (level >= 2) features.push("Monk's Focus", "Flurry of Blows", "Patient Defense", "Step of the Wind", "Unarmored Movement", "Uncanny Metabolism");
  if (level >= 3) features.push("Deflect Attacks", "Monk Subclass");
  if (level >= 4) features.push("Slow Fall");
  if (level >= 5) features.push("Extra Attack", "Stunning Strike");
  if (level >= 6) features.push("Empowered Strikes");
  if (level >= 7) features.push("Evasion");
  if (level >= 9) features.push("Acrobatic Movement");
  if (level >= 10) features.push("Heightened Focus", "Self-Restoration");
  if (level >= 13) features.push("Deflect Energy");
  if (level >= 14) features.push("Disciplined Survivor");
  if (level >= 15) features.push("Perfect Focus");
  if (level >= 18) features.push("Superior Defense");
  if (level >= 20) features.push("Body and Mind");
  return features;
}

function dnd5eSrdSorcererFeaturesForLevel(level: number): string[] {
  const features = ["Spellcasting", "Innate Sorcery"];
  if (level >= 2) features.push("Font of Magic", "Metamagic");
  if (level >= 3) features.push("Sorcerer Subclass");
  if (level >= 5) features.push("Sorcerous Restoration");
  if (level >= 7) features.push("Sorcery Incarnate");
  if (level >= 20) features.push("Arcane Apotheosis");
  return features;
}

function dnd5eSrdWarlockFeaturesForLevel(level: number): string[] {
  const features = ["Eldritch Invocations", "Pact Magic"];
  if (level >= 2) features.push("Magical Cunning");
  if (level >= 3) features.push("Warlock Subclass");
  if (level >= 9) features.push("Contact Patron");
  if (level >= 11) features.push("Mystic Arcanum (Level 6 Spell)");
  if (level >= 13) features.push("Mystic Arcanum (Level 7 Spell)");
  if (level >= 15) features.push("Mystic Arcanum (Level 8 Spell)");
  if (level >= 17) features.push("Mystic Arcanum (Level 9 Spell)");
  if (level >= 20) features.push("Eldritch Master");
  return features;
}

function dnd5eSrdWizardFeaturesForLevel(level: number): string[] {
  const features = ["Spellcasting", "Ritual Adept", "Arcane Recovery"];
  if (level >= 2) features.push("Scholar");
  if (level >= 3) features.push("Wizard Subclass");
  if (level >= 5) features.push("Memorize Spell");
  if (level >= 18) features.push("Spell Mastery");
  if (level >= 20) features.push("Signature Spells");
  return features;
}

function dnd5eSrdRogueFeaturesForLevel(level: number): string[] {
  const features = ["Expertise", "Sneak Attack", "Thieves' Cant", "Weapon Mastery"];
  if (level >= 2) features.push("Cunning Action");
  if (level >= 3) features.push("Rogue Subclass", "Steady Aim");
  if (level >= 5) features.push("Cunning Strike", "Uncanny Dodge");
  if (level >= 6) features.push("Expertise");
  if (level >= 7) features.push("Evasion", "Reliable Talent");
  if (level >= 11) features.push("Improved Cunning Strike");
  if (level >= 14) features.push("Devious Strikes");
  if (level >= 15) features.push("Slippery Mind");
  if (level >= 18) features.push("Elusive");
  if (level >= 20) features.push("Stroke of Luck");
  return features;
}

function dnd5eSrdSecondWindFormula(actor: Actor): string {
  const fighterLevel = Math.max(1, dnd5eSrdClassLevel(actor, "Fighter"));
  return appendFormulaTerm("1d10", String(fighterLevel));
}

function dnd5eSrdDivineSparkFormula(actor: Actor): string {
  return appendFormulaBonus(`${dnd5eSrdDivineSparkDice(actor)}d8`, genericFantasyAttributeModifier(actor, "wisdom"));
}

function dnd5eSrdDivineSparkDice(actor: Actor): number {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Cleric"));
  if (level >= 18) return 4;
  if (level >= 13) return 3;
  if (level >= 7) return 2;
  return 1;
}

function dnd5eSrdSearUndeadFormula(actor: Actor): string {
  const wisdomModifier = clampInteger(genericFantasyAttributeModifier(actor, "wisdom"), 1, 10, 1);
  return `${wisdomModifier}d8`;
}

function dnd5eSrdLifeSlotBonusFormula(slotLevel: number): string {
  return String(2 + Math.max(1, Math.floor(slotLevel)));
}

function dnd5eSrdPreserveLifeFormula(actor: Actor): string {
  return String(Math.max(1, dnd5eSrdClassLevel(actor, "Cleric")) * 5);
}

function dnd5eSrdLifeDiscipleMetadata(): Record<string, unknown> {
  return {
    healingBonus: "2 + spell slot level", activation: "follow-up",
    appliesTo: "spells cast with a spell slot that restore Hit Points",
    timing: "same turn as the spell"
  };
}

function dnd5eSrdPreserveLifeMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "channelDivinity",
    action: "Magic",
    rangeFt: 30,
    target: "Bloodied creatures",
    totalHealing: dnd5eSrdPreserveLifeFormula(actor),
    maximumPerTarget: "half Hit Point maximum"
  };
}

function dnd5eSrdLifeBlessedHealerMetadata(): Record<string, unknown> {
  return {
    selfHealing: "2 + spell slot level", activation: "follow-up",
    trigger: "after casting a spell with a spell slot that restores Hit Points to another creature"
  };
}

function dnd5eSrdLifeSupremeHealingMetadata(): Record<string, unknown> {
  return {
    maximizeHealingDice: true,
    appliesTo: ["spell healing", "Channel Divinity healing"]
  };
}

function dnd5eSrdBerserkerFrenzyFormula(actor: Actor): string {
  return `${dnd5eSrdRageDamageBonus(actor)}d6`;
}

function dnd5eSrdBerserkerFrenzyMetadata(actor: Actor): Record<string, unknown> {
  return {
    effectKind: "damage", oncePerTurn: true,
    trigger: "first target you hit on your turn with a Strength-based attack after using Reckless Attack while Rage is active", activation: "on-hit",
    continuation: dnd5eSrdContinuationTrigger("strength-rage-hit"),
    damageType: "same as weapon or Unarmed Strike",
    diceEqualToRageDamageBonus: dnd5eSrdRageDamageBonus(actor),
    requires: ["Rage active", "Reckless Attack"],
    limit: "first target hit on your turn"
  };
}

function dnd5eSrdBerserkerMindlessRageMetadata(): Record<string, unknown> {
  return {
    whileRaging: true,
    immunity: ["Charmed", "Frightened"],
    conditionEnd: ["Charmed", "Frightened"]
  };
}

function dnd5eSrdBerserkerRetaliationMetadata(): Record<string, unknown> {
  return {
    actionEconomy: "Reaction",
    trigger: "take damage from a creature within 5 ft.",
    rangeFt: 5,
    attack: "one melee attack using a weapon or Unarmed Strike"
  };
}

function dnd5eSrdBerserkerIntimidatingPresenceMetadata(actor: Actor): Record<string, unknown> {
  return {
    actionEconomy: "Bonus Action",
    area: { type: "Emanation", rangeFt: 30 },
    target: "creatures of your choice",
    save: { ability: "wisdom", dc: 8 + dnd5eSrdProficiencyBonus(actor) + genericFantasyAttributeModifier(actor, "strength") },
    condition: "Frightened",
    duration: "1 minute",
    repeatSave: "end of each Frightened creature's turns",
    recovery: "long",
    restoreUse: { resource: "rage", actionRequired: false }
  };
}

function dnd5eSrdBardicInspirationFormula(actor: Actor): string {
  return `1${dnd5eSrdBardicInspirationDie(actor)}`;
}

function dnd5eSrdBardicInspirationDie(actor: Actor): string {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Bard"));
  if (level >= 15) return "d12";
  if (level >= 10) return "d10";
  if (level >= 5) return "d8";
  return "d6";
}

function dnd5eSrdBardicInspirationMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "bardicInspiration", action: "Bonus Action",
    die: dnd5eSrdBardicInspirationDie(actor),
    duration: "1 hour",
    trigger: "after seeing or hearing the D20 Test but before knowing whether it succeeds",
    target: "one creature other than yourself within 60 ft.",
    maxUses: dnd5eSrdBardicInspirationMax(actor.data),
    recovery: dnd5eSrdHasFontOfInspiration(actor) ? "short" : "long"
  };
}

function dnd5eSrdLoreCuttingWordsMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "bardicInspiration",
    die: dnd5eSrdBardicInspirationDie(actor),
    action: "Reaction",
    range: 60,
    target: "one creature you can see within 60 ft.",
    trigger: "after the creature makes a damage roll or succeeds on an ability check or attack roll",
    effect: "subtract the Bardic Inspiration die from the triggering roll"
  };
}

function dnd5eSrdLoreMagicalDiscoveriesMetadata(actor: Actor): Record<string, unknown> {
  const spellSlotLevels = dnd5eSrdAvailableSpellSlotLevels(actor);
  return {
    spellCount: 2,
    sources: ["Cleric", "Druid", "Wizard"],
    maxSpellLevel: spellSlotLevels.at(-1) ?? 0,
    prepared: true,
    replaceOnBardLevel: true
  };
}

function dnd5eSrdLorePeerlessSkillMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "bardicInspiration", activation: "free",
    die: dnd5eSrdBardicInspirationDie(actor),
    trigger: "after you fail an ability check or attack roll",
    effect: "add the Bardic Inspiration die to the d20",
    conditionalExpenditure: "Bardic Inspiration is not expended if the roll still fails"
  };
}

function dnd5eSrdLayOnHandsFormula(actor: Actor, requestedAmount?: number): string {
  return String(dnd5eSrdResourceActionAmount(requestedAmount, dnd5eSrdDefaultLayOnHandsAmount(actor)));
}

function dnd5eSrdDefaultLayOnHandsAmount(actor: Actor): number {
  const paladinLevel = Math.max(1, dnd5eSrdClassLevel(actor, "Paladin"));
  const resources = normalizeDnd5eSrdResources(actor.data.resources, "Paladin", paladinLevel, actor.data, { raiseMaxToDefault: true });
  const layOnHands = resources.layOnHands;
  return Math.max(1, Math.min(5, layOnHands?.current ?? dnd5eSrdLayOnHandsMax(paladinLevel)));
}

function dnd5eSrdLayOnHandsMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "layOnHands", action: "Bonus Action",
    pool: dnd5eSrdLayOnHandsMax(Math.max(1, dnd5eSrdClassLevel(actor, "Paladin"))),
    defaultAmount: dnd5eSrdDefaultLayOnHandsAmount(actor),
    chooseAmount: true,
    recovery: "long",
    target: "one creature within touch range"
  };
}

function dnd5eSrdDivineSmiteFormula(_actor: Actor, spellSlotLevel?: number): string {
  const slotLevel = spellActionSlotLevel(1, spellSlotLevel);
  return `${slotLevel + 1}d8`;
}

function dnd5eSrdDivineSmiteMetadata(actor: Actor): Record<string, unknown> {
  return {
    effectKind: "damage", continuation: { role: "feature", activation: "on-hit", ...dnd5eSrdContinuationTrigger("melee-weapon-or-unarmed-hit") },
    trigger: "immediately after hitting with a Melee weapon or Unarmed Strike", action: "Bonus Action",
    damageType: "Radiant",
    spellSlotLevel: 1,
    upcast: "+1d8 per spell slot level above 1",
    creatureTypeBonus: { types: ["Fiend", "Undead"], formula: "1d8" },
    freeCastResource: dnd5eSrdHasPaladinsSmite(actor) ? "paladinsSmite" : undefined,
    ...(dnd5eSrdHasDevotionSmiteProtection(actor) ? { smiteOfProtection: dnd5eSrdDevotionSmiteProtectionMetadata() } : {}),
    recovery: "long"
  };
}

function dnd5eSrdDevotionSacredWeaponMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "channelDivinity",
    action: "part of the Attack action",
    target: "one Melee weapon you are holding",
    duration: "10 minutes",
    attackBonus: Math.max(1, genericFantasyAttributeModifier(actor, "charisma")),
    damageTypeChoice: ["normal", "Radiant"],
    light: { bright: 20, dim: 20 },
    endConditions: ["use Sacred Weapon again", "end the effect early", "stop carrying the weapon"],
    recovery: "short"
  };
}

function dnd5eSrdDevotionAuraMetadata(): Record<string, unknown> {
  return {
    aura: "Aura of Protection",
    conditionImmunity: "Charmed",
    affects: "you and allies in the aura",
    suppressesExistingCondition: true
  };
}

function dnd5eSrdDevotionSmiteProtectionMetadata(): Record<string, unknown> {
  return {
    trigger: "whenever you cast Divine Smite", activation: "follow-up",
    aura: "Aura of Protection",
    benefit: "Half Cover",
    affects: "you and allies in the aura",
    duration: "until the start of your next turn"
  };
}

function dnd5eSrdDevotionHolyNimbusFormula(actor: Actor): string {
  return String(Math.max(0, genericFantasyAttributeModifier(actor, "charisma")) + dnd5eSrdProficiencyBonus(actor));
}

function dnd5eSrdDevotionHolyNimbusMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "holyNimbus",
    action: "Bonus Action",
    aura: "Aura of Protection",
    duration: "10 minutes",
    damageType: "Radiant",
    damageTiming: "enemy starts its turn in the aura",
    holyWard: { advantageOnSavesForcedBy: ["Fiend", "Undead"] },
    sunlight: true,
    restoreUse: { spellSlotLevel: 5, actionRequired: false },
    recovery: "long",
    damageFormula: dnd5eSrdDevotionHolyNimbusFormula(actor)
  };
}

function dnd5eSrdHuntersMarkFormula(actor: Actor): string {
  return dnd5eSrdClassLevel(actor, "Ranger") >= 20 ? "1d10" : "1d6";
}

function dnd5eSrdHuntersMarkMetadata(actor: Actor): Record<string, unknown> {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Ranger"));
  return {
    effectKind: "damage", continuation: { role: "feature", activation: "on-hit", ...dnd5eSrdContinuationTrigger("any-attack-hit") },
    resource: "favoredEnemy", action: "Bonus Action",
    spell: "Hunter's Mark",
    damageType: "Force",
    trigger: "hit the marked target with an attack roll",
    concentration: true,
    duration: "up to 1 hour",
    trackingAdvantage: ["Wisdom (Perception)", "Wisdom (Survival)"],
    freeCastResource: "favoredEnemy",
    freeUses: dnd5eSrdFavoredEnemyMax(level),
    upcastDuration: { level3: "up to 8 hours", level5: "up to 24 hours" },
    ...(level >= 20 ? { foeSlayer: true } : {})
  };
}

function dnd5eSrdHunterLoreMetadata(actor: Actor): Record<string, unknown> {
  return {
    requires: "Hunter's Mark target",
    reveals: ["Immunities", "Resistances", "Vulnerabilities"],
    spell: "Hunter's Mark",
    freeCastResource: "favoredEnemy",
    freeUses: dnd5eSrdFavoredEnemyMax(Math.max(1, dnd5eSrdClassLevel(actor, "Ranger")))
  };
}

function dnd5eSrdHunterPreyMetadata(): Record<string, unknown> {
  return {
    activation: "on-hit", continuation: dnd5eSrdContinuationTrigger("weapon-damage-hit"), choices: [
      { id: "colossus-slayer", damageFormula: "1d8", trigger: "hit a creature with a weapon while it is missing any Hit Points", limit: "once per turn" },
      { id: "horde-breaker", extraAttack: true, trigger: "weapon attack against a different creature within 5 feet of the original target", limit: "once on each of your turns" }
    ],
    swapsOnRest: ["short", "long"]
  };
}

function dnd5eSrdHunterDefensiveTacticsMetadata(): Record<string, unknown> {
  return {
    choices: [
      { id: "escape-the-horde", opportunityAttacksAgainstYou: "Disadvantage" },
      { id: "multiattack-defense", trigger: "a creature hits you with an attack roll", effect: "that creature has Disadvantage on other attack rolls against you this turn" }
    ],
    swapsOnRest: ["short", "long"]
  };
}

function dnd5eSrdHunterSuperiorPreyMetadata(actor: Actor): Record<string, unknown> {
  return {
    spell: "Hunter's Mark", activation: "on-hit", continuation: dnd5eSrdContinuationTrigger("attack-damage-hit"),
    damageFormula: dnd5eSrdHuntersMarkFormula(actor),
    trigger: "once per turn when you deal damage to a Hunter's Mark target",
    secondaryTarget: { rangeFt: 30, requiresSight: true },
    damageType: "Force"
  };
}

function dnd5eSrdHunterSuperiorDefenseMetadata(): Record<string, unknown> {
  return {
    actionEconomy: "Reaction",
    trigger: "when you take damage",
    grantsResistance: "that damage and other damage of the same type until the end of the current turn"
  };
}

function dnd5eSrdMartialArtsFormula(actor: Actor): string {
  return appendFormulaBonus(`1${dnd5eSrdMartialArtsDie(actor)}`, genericFantasyAttributeModifier(actor, "dexterity"));
}

function dnd5eSrdMartialArtsDie(actor: Actor): string {
  return dnd5eSrdMartialArtsDieForLevel(Math.max(1, dnd5eSrdClassLevel(actor, "Monk")));
}

function dnd5eSrdMartialArtsDieForLevel(level: number): string {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 17) return "d12";
  if (normalized >= 11) return "d10";
  if (normalized >= 5) return "d8";
  return "d6";
}

function dnd5eSrdMartialArtsMetadata(actor: Actor): Record<string, unknown> {
  return {
    damageType: dnd5eSrdHasEmpoweredStrikes(actor) ? ["Bludgeoning", "Force"] : "Bludgeoning", action: "Bonus Action",
    martialArtsDie: dnd5eSrdMartialArtsDie(actor),
    bonusUnarmedStrike: true,
    dexterousAttacks: true,
    eligibleWeapons: ["Unarmed Strike", "Simple Melee weapons", "Martial Melee weapons with the Light property"],
    armorRestriction: "not wearing armor or wielding a Shield"
  };
}

function dnd5eSrdFlurryOfBlowsMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "focus",
    cost: 1,
    action: "Bonus Action",
    unarmedStrikes: dnd5eSrdClassLevel(actor, "Monk") >= 10 ? 3 : 2,
    martialArtsDie: dnd5eSrdMartialArtsDie(actor),
    heightenedFocus: dnd5eSrdClassLevel(actor, "Monk") >= 10
  };
}

function dnd5eSrdPatientDefenseMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "focus",
    cost: 1,
    action: "Bonus Action",
    freeAction: "Disengage",
    focusedAction: ["Disengage", "Dodge"],
    temporaryHitPointsFormula: dnd5eSrdClassLevel(actor, "Monk") >= 10 ? `2${dnd5eSrdMartialArtsDie(actor)}` : undefined
  };
}

function dnd5eSrdStepOfTheWindMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "focus",
    cost: 1,
    action: "Bonus Action",
    freeAction: "Dash",
    focusedAction: ["Disengage", "Dash"],
    jumpDistance: "doubled for the turn",
    heightenedFocus: dnd5eSrdClassLevel(actor, "Monk") >= 10
  };
}

function dnd5eSrdUncannyMetabolismFormula(actor: Actor): string {
  return appendFormulaTerm(`1${dnd5eSrdMartialArtsDie(actor)}`, String(Math.max(1, dnd5eSrdClassLevel(actor, "Monk"))));
}

function dnd5eSrdUncannyMetabolismMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "uncannyMetabolism", activation: "free",
    recovery: "long",
    trigger: "when rolling Initiative",
    restores: "all expended Focus Points",
    healing: "Monk level plus one Martial Arts die",
    focusRestoredTo: dnd5eSrdMonkFocusMax(Math.max(1, dnd5eSrdClassLevel(actor, "Monk")))
  };
}

function dnd5eSrdDeflectAttacksReductionFormula(actor: Actor): string {
  return appendFormulaTerm(appendFormulaBonus("1d10", genericFantasyAttributeModifier(actor, "dexterity")), String(Math.max(1, dnd5eSrdClassLevel(actor, "Monk"))));
}

function dnd5eSrdDeflectAttacksDamageFormula(actor: Actor): string {
  return appendFormulaBonus(`2${dnd5eSrdMartialArtsDie(actor)}`, genericFantasyAttributeModifier(actor, "dexterity"));
}

function dnd5eSrdDeflectAttacksMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "focus",
    cost: 1,
    reaction: true,
    reductionFormula: dnd5eSrdDeflectAttacksReductionFormula(actor),
    trigger: "when an attack roll hits you",
    redirectTrigger: "after reducing the attack damage to 0",
    damageType: dnd5eSrdHasDeflectEnergy(actor) ? "Original attack damage type" : ["Bludgeoning", "Piercing", "Slashing"],
    range: { meleeAttack: "5 ft.", rangedAttack: "60 ft." },
    save: { ability: "dexterity", dc: dnd5eSrdMonkSaveDc(actor) }
  };
}

function dnd5eSrdStunningStrikeMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "focus", activation: "on-hit",
    continuation: dnd5eSrdContinuationTrigger("monk-weapon-or-unarmed-hit"),
    cost: 1,
    trigger: "once per turn when you hit with a Monk weapon or Unarmed Strike",
    save: { ability: "constitution", dc: dnd5eSrdMonkSaveDc(actor) },
    failure: { condition: "Stunned", duration: "until the start of your next turn" },
    success: { speed: "halved until the start of your next turn", nextAttackAgainstTarget: "Advantage" }
  };
}

function dnd5eSrdOpenHandTechniqueMetadata(actor: Actor): Record<string, unknown> {
  return {
    trigger: "whenever you hit a creature with an attack granted by Flurry of Blows", activation: "on-hit",
    continuation: dnd5eSrdContinuationTrigger("flurry-of-blows-hit"),
    flurryOfBlowsRollId: DND_5E_SRD_FLURRY_OF_BLOWS_ROLL_ID,
    options: [
      { name: "Addle", effect: "target can't make Opportunity Attacks until the start of its next turn" },
      { name: "Push", save: { ability: "strength", dc: dnd5eSrdMonkSaveDc(actor) }, distanceFt: 15, effect: "push target away from you on a failed save" },
      { name: "Topple", save: { ability: "dexterity", dc: dnd5eSrdMonkSaveDc(actor) }, condition: "Prone" }
    ]
  };
}

function dnd5eSrdOpenHandWholenessFormula(actor: Actor): string {
  return appendFormulaBonus(`1${dnd5eSrdMartialArtsDie(actor)}`, genericFantasyAttributeModifier(actor, "wisdom"));
}

function dnd5eSrdOpenHandWholenessMax(actor: Actor): number {
  return dnd5eSrdOpenHandWholenessMaxFromData(actor.data);
}

function dnd5eSrdOpenHandWholenessMaxFromData(data: Record<string, unknown>): number {
  const attributes = recordValue(data.attributes);
  return Math.max(1, abilityModifier(numericValue(attributes.wisdom, 10)));
}

function dnd5eSrdOpenHandWholenessMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "wholenessOfBody",
    action: "Bonus Action",
    recovery: "long",
    maxUses: dnd5eSrdOpenHandWholenessMax(actor),
    healing: "one Martial Arts die plus Wisdom modifier, minimum 1 Hit Point"
  };
}

function dnd5eSrdOpenHandFleetStepMetadata(): Record<string, unknown> {
  return {
    trigger: "after taking a Bonus Action other than Step of the Wind", activation: "follow-up",
    followupAction: "Step of the Wind",
    timing: "immediately after that Bonus Action"
  };
}

function dnd5eSrdOpenHandQuiveringPalmMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "focus", action: "Action",
    cost: 4,
    trigger: "when you hit a creature with an Unarmed Strike",
    setupDurationDays: Math.max(1, dnd5eSrdClassLevel(actor, "Monk")),
    endVibrations: ["Action", "forgo one attack when taking the Attack action"],
    samePlaneRequired: true,
    save: { ability: "constitution", dc: dnd5eSrdMonkSaveDc(actor) },
    damageType: "Force",
    success: "half damage",
    activeTargetLimit: 1,
    harmlessEnd: "no action required"
  };
}

function dnd5eSrdMonkSaveDc(actor: Actor): number {
  return 8 + dnd5eSrdProficiencyBonus(actor) + genericFantasyAttributeModifier(actor, "wisdom");
}

function dnd5eSrdInnateSorceryMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "innateSorcery",
    uses: 2,
    recovery: "long",
    action: "Bonus Action",
    duration: "1 minute",
    spellSaveDcBonus: 1,
    spellSaveDc: dnd5eSrdSpellSaveDc(actor) + 1,
    spellAttackAdvantage: true
  };
}

function dnd5eSrdConvertSpellSlotMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "sorceryPoints",
    gain: "Sorcery Points equal to the expended spell slot level",
    max: dnd5eSrdSorceryPointsMax(Math.max(1, dnd5eSrdClassLevel(actor, "Sorcerer"))),
    action: "no action required",
    availableSlotLevels: dnd5eSrdAvailableSpellSlotLevels(actor)
  };
}

function dnd5eSrdCreateSpellSlotMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "sorceryPoints",
    action: "Bonus Action",
    createdSlotExpires: "Long Rest",
    costs: dnd5eSrdCreateSpellSlotCosts().map((entry) => ({ spellSlotLevel: entry.slotLevel, sorceryPointCost: entry.cost, minimumSorcererLevel: entry.minimumLevel })),
    availableSlotLevels: dnd5eSrdAvailableCreatableSorcererSlotLevels(Math.max(1, dnd5eSrdClassLevel(actor, "Sorcerer")))
  };
}

function dnd5eSrdMetamagicEmpoweredMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "sorceryPoints", activation: "follow-up",
    cost: 1,
    trigger: "when rolling damage for a spell",
    rerollDamageDiceUpTo: Math.max(1, genericFantasyAttributeModifier(actor, "charisma")),
    canCombineWithOtherMetamagic: true
  };
}

function dnd5eSrdMetamagicQuickenedMetadata(_actor: Actor): Record<string, unknown> {
  return {
    resource: "sorceryPoints", activation: "free",
    cost: 2,
    trigger: "when casting a spell with an Action casting time",
    castingTime: "Bonus Action",
    restriction: "cannot combine with another level 1+ spell on the same turn"
  };
}

function dnd5eSrdDraconicResilienceMetadata(actor: Actor): Record<string, unknown> {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Sorcerer"));
  const dexterityModifier = genericFantasyAttributeModifier(actor, "dexterity");
  const charismaModifier = genericFantasyAttributeModifier(actor, "charisma");
  return {
    hitPointMaximumBonus: level,
    levelThreeImmediateBonus: 3,
    unarmoredArmorClass: 10 + dexterityModifier + charismaModifier,
    armorClassFormula: "10 + Dexterity modifier + Charisma modifier",
    draconicSpells: dnd5eSrdDraconicSpells(level)
  };
}

function dnd5eSrdDraconicElementalAffinityMetadata(actor: Actor): Record<string, unknown> {
  return {
    damageTypeChoices: ["Acid", "Cold", "Fire", "Lightning", "Poison"], activation: "follow-up",
    grantsResistance: true,
    damageBonus: genericFantasyAttributeModifier(actor, "charisma"),
    trigger: "when you cast a spell that deals the chosen damage type",
    limit: "one damage roll of that spell"
  };
}

function dnd5eSrdDraconicWingsMetadata(_actor: Actor): Record<string, unknown> {
  return {
    resource: "dragonWings",
    action: "Bonus Action",
    flySpeedFt: 60,
    duration: "1 hour",
    recovery: "long",
    restoreUse: { resource: "sorceryPoints", cost: 3, actionRequired: false }
  };
}

function dnd5eSrdDraconicCompanionMetadata(): Record<string, unknown> {
  return { resource: "dragonCompanion", action: "Magic", spell: "summon-dragon", freeCasting: true, materialComponents: false, canRemoveConcentration: true, modifiedDuration: "1 minute", recovery: "long", controlledCreature: { kind: "summon", duration: { mode: "minutes", amount: 1 }, concentration: false, initiative: { mode: "shared" }, command: { required: false, action: "none" }, actor: { name: "Draconic Spirit", type: "dragon", hp: { base: 50, perSlotAbove: 10, baseSlotLevel: 5 } } } };
}

function dnd5eSrdDraconicSpells(level: number): Array<{ sorcererLevel: number; spells: string[] }> {
  const normalized = Math.max(1, Math.floor(level));
  const spells: Array<{ sorcererLevel: number; spells: string[] }> = [];
  if (normalized >= 3) spells.push({ sorcererLevel: 3, spells: ["alter-self", "chromatic-orb", "command", "dragons-breath"] });
  if (normalized >= 5) spells.push({ sorcererLevel: 5, spells: ["fear", "fly"] });
  if (normalized >= 7) spells.push({ sorcererLevel: 7, spells: ["arcane-eye", "charm-monster"] });
  if (normalized >= 9) spells.push({ sorcererLevel: 9, spells: ["legend-lore", "summon-dragon"] });
  return spells;
}

function dnd5eSrdEldritchInvocationsMetadata(actor: Actor): Record<string, unknown> {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Warlock"));
  return {
    known: dnd5eSrdEldritchInvocationsKnown(level),
    pactOptions: ["Pact of the Blade", "Pact of the Chain", "Pact of the Tome"],
    examples: level >= 2 ? ["Agonizing Blast", "Devil's Sight", "Eldritch Mind"] : ["Pact of the Tome"],
    replacement: "one invocation can be replaced when gaining a Warlock level",
    repeatable: "only when an invocation says it is repeatable"
  };
}

function dnd5eSrdMagicalCunningMetadata(actor: Actor): Record<string, unknown> {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Warlock"));
  return {
    resource: "magicalCunning",
    action: "1 minute rite",
    restores: "expended Pact Magic spell slots",
    maxRecoveredSlots: dnd5eSrdMagicalCunningLimit(level),
    pactMagic: {
      slotLevel: dnd5eSrdWarlockPactMagicSlotLevel(level),
      maxSlots: dnd5eSrdWarlockPactMagicSlotCount(level),
      recovery: "short"
    },
    recovery: "long",
    eldritchMaster: level >= 20
  };
}

function dnd5eSrdFiendDarkBlessingFormula(actor: Actor): string {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Warlock"));
  return String(Math.max(1, genericFantasyAttributeModifier(actor, "charisma") + level));
}

function dnd5eSrdFiendDarkBlessingMetadata(actor: Actor): Record<string, unknown> {
  return {
    healing: "temporaryHitPoints", activation: "free",
    temporaryHitPoints: Number(dnd5eSrdFiendDarkBlessingFormula(actor)),
    trigger: "when you or a creature within 10 feet of you reduces an enemy to 0 Hit Points",
    minimumTemporaryHitPoints: 1,
    patronSpells: dnd5eSrdFiendPatronSpells(Math.max(1, dnd5eSrdClassLevel(actor, "Warlock")))
  };
}

function dnd5eSrdFiendDarkLuckMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "fiendLuck", activation: "free",
    maxUses: dnd5eSrdFiendLuckMax(actor),
    trigger: "after seeing an ability check or saving throw roll, before its effects occur",
    limit: "once per roll",
    recovery: "long"
  };
}

function dnd5eSrdFiendResilienceMetadata(): Record<string, unknown> {
  return {
    chooseDamageType: true,
    excludedDamageTypes: ["Force"],
    timing: "when you finish a Short or Long Rest",
    grants: "Resistance until you choose a different damage type with this feature"
  };
}

function dnd5eSrdFiendHurlThroughHellMetadata(actor: Actor): Record<string, unknown> {
  return {
    effectKind: "damage", oncePerTurn: true,
    resource: "hurlThroughHell", activation: "on-hit",
    continuation: dnd5eSrdContinuationTrigger("any-attack-hit"),
    trigger: "once per turn when you hit a creature with an attack roll",
    save: { ability: "charisma", dc: dnd5eSrdSpellSaveDc(actor) },
    damageType: "Psychic",
    formula: "8d10",
    noDamageCreatureType: "Fiend",
    condition: "Incapacitated",
    duration: "until the end of your next turn",
    recovery: "long",
    restoreUse: { cost: "Pact Magic spell slot", actionRequired: false }
  };
}

function dnd5eSrdFiendPatronSpells(level: number): Array<{ warlockLevel: number; spells: string[] }> {
  const normalized = Math.max(1, Math.floor(level));
  const spells: Array<{ warlockLevel: number; spells: string[] }> = [];
  if (normalized >= 3) spells.push({ warlockLevel: 3, spells: ["burning-hands", "command", "scorching-ray", "suggestion"] });
  if (normalized >= 5) spells.push({ warlockLevel: 5, spells: ["fireball", "stinking-cloud"] });
  if (normalized >= 7) spells.push({ warlockLevel: 7, spells: ["fire-shield", "wall-of-fire"] });
  if (normalized >= 9) spells.push({ warlockLevel: 9, spells: ["geas", "insect-plague"] });
  return spells;
}

function dnd5eSrdFiendLuckMax(actor: Actor): number {
  return Math.max(1, genericFantasyAttributeModifier(actor, "charisma"));
}

function dnd5eSrdDragonbornBreathWeaponFormula(actor: Actor): string {
  const level = Math.max(1, Math.floor(numericValue(actor.data.level, 1)));
  const dice = level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1;
  return `${dice}d10`;
}

function dnd5eSrdDragonbornBreathWeaponMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "breathWeapon",
    action: "replace one attack from the Attack action",
    shapes: ["15-foot Cone", "30-foot Line"],
    save: { ability: "dexterity", dc: 8 + dnd5eSrdProficiencyBonus(actor) + genericFantasyAttributeModifier(actor, "constitution"), success: "half" },
    damageType: stringValue(recordValue(actor.data.origin).draconicAncestryDamageType) ?? "chosen Draconic Ancestry",
    damageTypes: ["Acid", "Cold", "Fire", "Lightning", "Poison"],
    uses: dnd5eSrdProficiencyBonus(actor),
    recovery: "long"
  };
}

function dnd5eSrdDraconicFlightMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "draconicFlight",
    action: "Bonus Action",
    duration: "10 minutes",
    flySpeed: numericValue(actor.data.speed, 30),
    endsWhen: ["retracted", "Incapacitated"],
    recovery: "long"
  };
}

function dnd5eSrdStonecunningMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "stonecunning",
    action: "Bonus Action",
    sense: "Tremorsense",
    rangeFt: 60,
    duration: "10 minutes",
    requirement: "on or touching a natural or worked stone surface",
    uses: dnd5eSrdProficiencyBonus(actor),
    recovery: "long"
  };
}

function dnd5eSrdSelectedGiantAncestry(actor: Actor): Dnd5eSrdGiantAncestryChoice | undefined {
  const ancestryId = stringValue(recordValue(actor.data.origin).giantAncestry);
  return ancestryId ? dnd5eSrdGiantAncestryById(ancestryId) : undefined;
}

function dnd5eSrdGiantAncestryFormula(actor: Actor): string {
  const ancestry = dnd5eSrdSelectedGiantAncestry(actor);
  if (!ancestry) return "0";
  if (ancestry.damageFormula) return ancestry.damageFormula;
  if (ancestry.damageReductionFormula) {
    return appendFormulaBonus(ancestry.damageReductionFormula, genericFantasyAttributeModifier(actor, ancestry.damageReductionAbility ?? "constitution"));
  }
  return "0";
}

function dnd5eSrdGiantAncestryMetadata(actor: Actor): Record<string, unknown> {
  const selected = dnd5eSrdSelectedGiantAncestry(actor);
  if (selected) {
    const selectedBenefit: Record<string, unknown> = {
      ...selected,
      ...(selected.damageReductionFormula
        ? { reductionFormula: appendFormulaBonus(selected.damageReductionFormula, genericFantasyAttributeModifier(actor, selected.damageReductionAbility ?? "constitution")) }
        : {})
    };
    return {
      resource: "giantAncestry",
      uses: dnd5eSrdProficiencyBonus(actor),
      recovery: "long",
      ancestryId: selected.id,
      ancestryName: selected.name,
      giantType: selected.giantType,
      activation: selected.activation,
      ...(selected.activation === "on-hit" ? { continuation: dnd5eSrdContinuationTrigger("attack-damage-hit") } : {}),
      selectedBenefit,
      requiresManualResolution: true
    };
  }
  return {
    resource: "giantAncestry",
    uses: dnd5eSrdProficiencyBonus(actor),
    recovery: "long",
    options: [
      { name: "Cloud's Jaunt", action: "Bonus Action", effect: "teleport up to 30 feet" },
      { name: "Fire's Burn", trigger: "hit and deal damage", damageFormula: "1d10", damageType: "Fire" },
      { name: "Frost's Chill", trigger: "hit and deal damage", damageFormula: "1d6", damageType: "Cold", speedReductionFt: 10 },
      { name: "Hill's Tumble", trigger: "hit and deal damage", condition: "Prone" },
      { name: "Stone's Endurance", reaction: true, reductionFormula: appendFormulaBonus("1d12", genericFantasyAttributeModifier(actor, "constitution")) },
      { name: "Storm's Thunder", reaction: true, damageFormula: "1d8", damageType: "Thunder", rangeFt: 60 }
    ]
  };
}

function dnd5eSrdLargeFormMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "largeForm",
    action: "Bonus Action",
    size: "Large",
    duration: "10 minutes",
    strengthCheckAdvantage: true,
    speedBonusFt: 10,
    speedWhileActive: numericValue(actor.data.speed, 35) + 10,
    recovery: "long"
  };
}

function dnd5eSrdResourcefulMetadata(): Record<string, unknown> {
  return {
    trigger: "finish a Long Rest",
    grants: "Heroic Inspiration",
    trackedBy: "heroicInspiration"
  };
}

function dnd5eSrdSkillfulMetadata(actor: Actor): Record<string, unknown> {
  const origin = recordValue(actor.data.origin);
  const skillProficiency = stringValue(origin.humanSkillProficiency);
  return {
    skillProficiency: skillProficiency ?? "player choice",
    selected: Boolean(skillProficiency)
  };
}

function dnd5eSrdVersatileMetadata(actor: Actor): Record<string, unknown> {
  const origin = recordValue(actor.data.origin);
  return {
    originFeat: stringValue(origin.humanOriginFeat) ?? "Skilled",
    recommended: "Skilled"
  };
}

function dnd5eSrdElvenLineageMetadata(actor: Actor): Record<string, unknown> {
  const origin = recordValue(actor.data.origin);
  const lineageId = normalizeDnd5eSrdElfLineageId(stringValue(origin.elfLineage) ?? "high-elf");
  const lineage = DND_5E_SRD_ELF_LINEAGES[lineageId] ?? DND_5E_SRD_ELF_LINEAGES["high-elf"];
  const level = Math.max(1, Math.floor(numericValue(actor.data.level, 1)));
  return {
    lineage: lineage.id,
    lineageName: lineage.name,
    spellcastingAbility: stringValue(origin.speciesSpellcastingAbility) ?? "intelligence",
    cantrip: stringValue(origin.elfCantrip) ?? lineage.cantrip,
    level3Spell: stringValue(origin.elfLevel3Spell) ?? lineage.level3Spell,
    level5Spell: stringValue(origin.elfLevel5Spell) ?? lineage.level5Spell,
    ...(lineage.senses ? { senses: [...lineage.senses] } : {}),
    ...(lineage.speed ? { speed: lineage.speed } : {}),
    freeCasting: {
      level3: { available: level >= 3, resource: "elfLineageLevel3", recovery: "long" },
      level5: { available: level >= 5, resource: "elfLineageLevel5", recovery: "long" }
    }
  };
}

function dnd5eSrdFeyAncestryMetadata(): Record<string, unknown> {
  return {
    advantage: true,
    savingThrows: ["avoid or end Charmed"]
  };
}

function dnd5eSrdTranceMetadata(): Record<string, unknown> {
  return {
    longRestHours: 4,
    remainsConscious: true
  };
}

function dnd5eSrdGnomishCunningMetadata(): Record<string, unknown> {
  return {
    advantage: true,
    savingThrows: ["intelligence", "wisdom", "charisma"]
  };
}

function dnd5eSrdGnomishLineageMetadata(actor: Actor): Record<string, unknown> {
  const origin = recordValue(actor.data.origin);
  const lineage = dnd5eSrdGnomeLineageById(stringValue(origin.gnomeLineage) ?? "forest-gnome") ?? DND_5E_SRD_GNOME_LINEAGES["forest-gnome"];
  return {
    lineage: lineage.id,
    lineageName: lineage.name,
    spellcastingAbility: stringValue(origin.speciesSpellcastingAbility) ?? "intelligence",
    cantrips: [...lineage.cantrips],
    ...(lineage.spell ? { spell: lineage.spell, freeCastResource: "gnomeSpeakWithAnimals", freeCastsPerLongRest: dnd5eSrdProficiencyBonus(actor) } : {}),
    ...(lineage.clockworkDevice
      ? {
          clockworkDevice: {
            size: "Tiny",
            ac: 5,
            hp: 1,
            durationHours: 8,
            options: ["Toy", "Fire Starter", "Music Box"]
          }
        }
      : {})
  };
}

function dnd5eSrdHalflingLuckMetadata(): Record<string, unknown> {
  return {
    trigger: "roll a 1 on a D20 Test",
    result: "reroll the die and use the new roll"
  };
}

function dnd5eSrdHalflingBraveMetadata(): Record<string, unknown> {
  return {
    advantage: true,
    savingThrows: ["avoid or end Frightened"]
  };
}

function dnd5eSrdHalflingNimblenessMetadata(): Record<string, unknown> {
  return {
    movement: "move through the space of any creature larger than you"
  };
}

function dnd5eSrdHalflingNaturallyStealthyMetadata(): Record<string, unknown> {
  return {
    action: "Hide",
    requirement: "obscured by a creature at least one size larger than you"
  };
}

function dnd5eSrdFiendishLegacyMetadata(actor: Actor): Record<string, unknown> {
  const origin = recordValue(actor.data.origin);
  const legacyId = normalizeDnd5eSrdOriginId(stringValue(origin.tieflingLegacy) ?? "infernal") as Dnd5eSrdTieflingLegacyId;
  const legacy = DND_5E_SRD_TIEFLING_LEGACIES[legacyId] ?? DND_5E_SRD_TIEFLING_LEGACIES.infernal;
  const level = Math.max(1, Math.floor(numericValue(actor.data.level, 1)));
  return {
    legacy: legacy.id,
    legacyName: legacy.name,
    damageResistance: stringValue(origin.tieflingResistance) ?? legacy.resistance,
    spellcastingAbility: stringValue(origin.speciesSpellcastingAbility) ?? "charisma",
    cantrip: stringValue(origin.tieflingCantrip) ?? legacy.cantrip,
    level3Spell: stringValue(origin.tieflingLevel3Spell) ?? legacy.level3Spell,
    level5Spell: stringValue(origin.tieflingLevel5Spell) ?? legacy.level5Spell,
    freeCasting: {
      level3: { available: level >= 3, resource: "tieflingLegacyLevel3", recovery: "long" },
      level5: { available: level >= 5, resource: "tieflingLegacyLevel5", recovery: "long" }
    }
  };
}

function dnd5eSrdOtherworldlyPresenceMetadata(actor: Actor): Record<string, unknown> {
  const origin = recordValue(actor.data.origin);
  return {
    cantrip: "thaumaturgy",
    spellcastingAbility: stringValue(origin.speciesSpellcastingAbility) ?? "charisma",
    sourceTrait: "Fiendish Legacy"
  };
}

function dnd5eSrdAdrenalineRushFormula(actor: Actor): string {
  return String(dnd5eSrdProficiencyBonus(actor));
}

function dnd5eSrdAdrenalineRushMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "adrenalineRush",
    action: "Bonus Action",
    actionGranted: "Dash",
    temporaryHitPoints: dnd5eSrdProficiencyBonus(actor),
    recovery: "short"
  };
}

function dnd5eSrdRelentlessEnduranceMetadata(): Record<string, unknown> {
  return {
    resource: "relentlessEndurance",
    trigger: "reduced to 0 HP but not killed outright",
    result: "drop to 1 HP instead",
    recovery: "long"
  };
}

function dnd5eSrdAvailableSpellSlotLevels(actor: Actor): number[] {
  const className = stringValue(actor.data.class) || "Sorcerer";
  const slots = normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, numericValue(actor.data.level, 1), { raiseMaxToDefault: true });
  return Object.keys(slots)
    .map((key) => /^level(\d+)$/.exec(key)?.[1])
    .filter((value): value is string => Boolean(value))
    .map((value) => Number(value))
    .sort((left, right) => left - right);
}

function dnd5eSrdAvailableCreatableSorcererSlotLevels(level: number): number[] {
  const normalized = Math.max(1, Math.floor(level));
  return dnd5eSrdCreateSpellSlotCosts().filter((entry) => normalized >= entry.minimumLevel).map((entry) => entry.slotLevel);
}

function dnd5eSrdCreateSpellSlotCost(slotLevel: number, sorcererLevel: number): number {
  const normalizedSlotLevel = Math.max(1, Math.floor(slotLevel));
  const entry = dnd5eSrdCreateSpellSlotCosts().find((cost) => cost.slotLevel === normalizedSlotLevel);
  if (!entry) throw new Error("Font of Magic can create spell slots no higher than level 5");
  if (Math.max(1, Math.floor(sorcererLevel)) < entry.minimumLevel) throw new Error(`Creating a level ${normalizedSlotLevel} spell slot requires Sorcerer level ${entry.minimumLevel}`);
  return entry.cost;
}

function dnd5eSrdCreateSpellSlotCosts(): Array<{ slotLevel: number; cost: number; minimumLevel: number }> {
  return [
    { slotLevel: 1, cost: 2, minimumLevel: 2 },
    { slotLevel: 2, cost: 3, minimumLevel: 3 },
    { slotLevel: 3, cost: 5, minimumLevel: 5 },
    { slotLevel: 4, cost: 6, minimumLevel: 7 },
    { slotLevel: 5, cost: 7, minimumLevel: 9 }
  ];
}

function dnd5eSrdSorcerousRestorationLimit(level: number): number {
  return Math.floor(Math.max(1, Math.floor(level)) / 2);
}

function dnd5eSrdEvokerEmpoweredEvocationFormula(actor: Actor): string {
  return String(dnd5eSrdEvokerEmpoweredEvocationBonus(actor));
}

function dnd5eSrdEvokerEmpoweredEvocationBonus(actor: Actor): number {
  return Math.max(1, genericFantasyAttributeModifier(actor, "intelligence"));
}

function dnd5eSrdEvokerPotentCantripMetadata(actor: Actor): Record<string, unknown> {
  return {
    appliesTo: "Wizard cantrip that forces a saving throw",
    saveDc: dnd5eSrdSpellSaveDc(actor, "intelligence"),
    failedSaveOnlyAvoidance: "target takes half damage instead of none",
    damageOnly: true
  };
}

function dnd5eSrdEvokerSculptSpellsMetadata(actor: Actor): Record<string, unknown> {
  return {
    appliesTo: "Wizard Evocation spell",
    protectedCreatures: "1 + spell level",
    protectedCreatureCountFormula: "1 + spell level",
    saveResult: "chosen creatures automatically succeed and take no damage on a successful save",
    saveDc: dnd5eSrdSpellSaveDc(actor, "intelligence")
  };
}

function dnd5eSrdEvokerEmpoweredEvocationMetadata(actor: Actor): Record<string, unknown> {
  const bonus = dnd5eSrdEvokerEmpoweredEvocationBonus(actor);
  return {
    appliesTo: "one damage roll of a Wizard Evocation spell", activation: "follow-up",
    damageBonus: bonus,
    ability: "intelligence",
    damageRollLimit: "once per spell"
  };
}

function dnd5eSrdEvokerOverchannelMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "overchannel",
    actionEconomy: "Free",
    appliesTo: "Wizard spell level 1-5 that deals damage",
    maximizesDamageDice: true,
    firstUseNoSelfDamage: true,
    repeatUseSelfDamage: "2d12 Necrotic per spell level, increasing by 1d12 per repeated use before a Long Rest",
    eligibleSpellLevels: [1, 2, 3, 4, 5],
    recovery: "long",
    spellSaveDc: dnd5eSrdSpellSaveDc(actor, "intelligence")
  };
}

function dnd5eSrdHasEmpoweredStrikes(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Monk") >= 6) return true;
  return normalizeStringArray(actor.data.features).includes("Empowered Strikes");
}

function dnd5eSrdHasDeflectEnergy(actor: Actor): boolean {
  if (dnd5eSrdClassLevel(actor, "Monk") >= 13) return true;
  return normalizeStringArray(actor.data.features).includes("Deflect Energy");
}

function dnd5eSrdWildShapeMetadata(actor: Actor): Record<string, unknown> {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Druid"));
  const metadata: Record<string, unknown> = {
    resource: "wildShape",
    action: "Bonus Action",
    formType: "Beast",
    maxUses: dnd5eSrdWildShapeMax(level),
    recovery: { short: 1, long: "all" },
    durationHours: Math.max(1, Math.floor(level / 2)),
    temporaryHitPoints: dnd5eSrdWildShapeTemporaryHitPoints(actor),
    knownForms: dnd5eSrdWildShapeKnownForms(level),
    maxChallengeRating: dnd5eSrdWildShapeMaxChallengeRatingForActor(actor),
    flySpeedAllowed: level >= 8,
    controlledCreature: { kind: "transformation", duration: { mode: "hours", amount: Math.max(1, Math.floor(level / 2)) }, concentration: false, initiative: { mode: "shared" }, command: { required: false, action: "none" }, temporaryHitPoints: dnd5eSrdWildShapeTemporaryHitPoints(actor), actor: { type: "beast" }, transformation: { hpCarryover: "preserve" } }
  };
  if (dnd5eSrdHasMoonCircleForms(actor)) {
    metadata.circleForms = dnd5eSrdMoonCircleFormsMetadata(actor);
  }
  if (dnd5eSrdHasMoonImprovedCircleForms(actor)) {
    metadata.improvedCircleForms = dnd5eSrdMoonImprovedCircleFormsMetadata(actor);
  }
  return metadata;
}

function dnd5eSrdMoonCircleFormsMetadata(actor: Actor): Record<string, unknown> {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Druid"));
  return {
    wildShape: true,
    maxChallengeRating: dnd5eSrdMoonWildShapeMaxChallengeRating(level),
    armorClassFloor: 13 + genericFantasyAttributeModifier(actor, "wisdom"),
    temporaryHitPoints: level * 3,
    circleSpells: dnd5eSrdMoonCircleSpells(level),
    castCircleSpellsInWildShape: true
  };
}

function dnd5eSrdMoonImprovedCircleFormsMetadata(actor: Actor): Record<string, unknown> {
  return {
    wildShape: true,
    lunarRadiance: { chooseDamageType: ["normal", "Radiant"] },
    concentrationSaveBonus: genericFantasyAttributeModifier(actor, "wisdom"),
    concentrationSaveBonusAbility: "wisdom"
  };
}

function dnd5eSrdMoonlightStepMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: "moonlightStep",
    maxUses: dnd5eSrdMoonlightStepMax(actor),
    actionEconomy: "Bonus Action",
    teleportFt: 30,
    nextAttackAdvantage: true,
    recovery: "long",
    restoreUse: { minimumSpellSlotLevel: 2 }
  };
}

function dnd5eSrdMoonLunarFormMetadata(): Record<string, unknown> {
  return {
    wildShape: true,
    damageFormula: "2d10",
    damageType: "Radiant", activation: "on-hit",
    continuation: dnd5eSrdContinuationTrigger("wild-shape-form-hit"),
    limit: "once per turn",
    trigger: "hit with a Wild Shape form attack",
    sharedMoonlight: { trigger: "Moonlight Step", willingCreatureWithinFt: 10 }
  };
}

function dnd5eSrdWildShapeTemporaryHitPoints(actor: Actor): number {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Druid"));
  return dnd5eSrdHasMoonCircleForms(actor) ? level * 3 : level;
}

function dnd5eSrdWildShapeMaxChallengeRatingForActor(actor: Actor): string {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Druid"));
  return dnd5eSrdHasMoonCircleForms(actor) ? dnd5eSrdMoonWildShapeMaxChallengeRating(level) : dnd5eSrdWildShapeMaxChallengeRating(level);
}

function dnd5eSrdMoonWildShapeMaxChallengeRating(level: number): string {
  return String(Math.max(1, Math.floor(Math.max(1, Math.floor(level)) / 3)));
}

function dnd5eSrdMoonCircleSpells(level: number): string[] {
  const spells = ["cure-wounds", "moonbeam", "starry-wisp"];
  if (level >= 5) spells.push("vampiric-touch");
  if (level >= 7) spells.push("fount-of-moonlight");
  if (level >= 9) spells.push("dawn");
  return spells;
}

function dnd5eSrdMoonlightStepMax(actor: Actor): number {
  return Math.max(1, genericFantasyAttributeModifier(actor, "wisdom"));
}

function dnd5eSrdSneakAttackFormula(actor: Actor): string {
  return `${dnd5eSrdSneakAttackDice(actor)}d6`;
}

function dnd5eSrdSneakAttackDice(actor: Actor): number {
  const level = Math.max(1, dnd5eSrdClassLevel(actor, "Rogue"));
  return Math.ceil(level / 2);
}

function dnd5eSrdSneakAttackMetadata(actor: Actor): Record<string, unknown> {
  const metadata: Record<string, unknown> = {
    effectKind: "damage", oncePerTurn: true, requiresSneakAttackEligibility: true,
    trigger: "one eligible weapon attack hit per turn", activation: "on-hit",
    continuation: dnd5eSrdContinuationTrigger("weapon-hit"),
    damageTypeOptions: ["Bludgeoning", "Piercing", "Slashing"],
    requirements: ["Finesse or Ranged weapon", "Advantage or qualifying adjacent enemy", "No Disadvantage"],
    limit: "once per turn"
  };
  if (dnd5eSrdHasCunningStrike(actor)) metadata.cunningStrike = dnd5eSrdCunningStrikeMetadata(actor);
  return metadata;
}

function dnd5eSrdCunningStrikeMetadata(actor: Actor): Record<string, unknown> {
  const dice = dnd5eSrdSneakAttackDice(actor);
  return {
    trigger: "after dealing Sneak Attack damage", activation: "follow-up",
    saveDc: dnd5eSrdRogueSaveDc(actor),
    sneakAttackDice: dice,
    options: [
      { id: "poison", name: "Poison", costDice: 1, save: { ability: "constitution", dc: dnd5eSrdRogueSaveDc(actor) }, condition: "Poisoned" },
      { id: "trip", name: "Trip", costDice: 1, save: { ability: "dexterity", dc: dnd5eSrdRogueSaveDc(actor) }, condition: "Prone" },
      { id: "withdraw", name: "Withdraw", costDice: 1, movementFt: Math.floor(numericValue(actor.data.speed, 30) / 2), opportunityAttacks: false }
    ],
    reducedSneakAttackFormula: `${Math.max(0, dice - 1)}d6`
  };
}

function dnd5eSrdThiefFastHandsMetadata(actor: Actor): Record<string, unknown> {
  return {
    actionEconomy: "Bonus Action",
    grantedBy: "Cunning Action",
    options: [
      { id: "sleight-of-hand", name: "Dexterity (Sleight of Hand)", rollId: "skill-sleight-of-hand" },
      { id: "thieves-tools", name: "Thieves' Tools", rollId: "tool-thieves-tools", uses: ["pick a lock", "disarm a trap"] },
      { id: "utilize", name: "Utilize Action", action: "Utilize" }
    ],
    saveDc: dnd5eSrdRogueSaveDc(actor)
  };
}

function dnd5eSrdThiefSecondStoryWorkMetadata(actor: Actor): Record<string, unknown> {
  const speed = numericValue(actor.data.speed, 30);
  return {
    climbSpeedFt: speed,
    jumpDistanceBonusFt: Math.max(0, genericFantasyAttributeModifier(actor, "dexterity")),
    sourceSpeedFt: speed
  };
}

function dnd5eSrdThiefSupremeSneakMetadata(actor: Actor): Record<string, unknown> {
  return {
    stealthAdvantage: true,
    rollId: "skill-stealth",
    trigger: "Dexterity (Stealth) check after moving no more than half Speed on the same turn",
    movementLimitFt: Math.floor(numericValue(actor.data.speed, 30) / 2)
  };
}

function dnd5eSrdThiefUseMagicDeviceMetadata(actor: Actor): Record<string, unknown> {
  return {
    attunementLimit: 4, activation: "follow-up",
    charges: { die: "1d6", noChargeExpendedOn: 6 },
    scrolls: { spellcastingAbility: "intelligence", reliableSpellLevels: [0, 1], higherLevelCheck: { ability: "arcana", dcFormula: "10 + spell level", spellSaveDc: dnd5eSrdSpellSaveDc(actor, "intelligence") } }
  };
}

function dnd5eSrdThiefReflexesMetadata(actor: Actor): Record<string, unknown> {
  const initiativeModifier = genericFantasyAttributeModifier(actor, "dexterity");
  return {
    trigger: "first round of combat",
    turns: [
      { initiative: "normal", modifier: initiativeModifier },
      { initiative: "normal - 10", modifier: initiativeModifier - 10 }
    ]
  };
}

function dnd5eSrdRogueSaveDc(actor: Actor): number {
  return 8 + dnd5eSrdProficiencyBonus(actor) + genericFantasyAttributeModifier(actor, "dexterity");
}

function dnd5eSrdSpellSaveDc(actor: Actor, abilityOverride?: string): number {
  const className = stringValue(actor.data.class) || "Fighter";
  return 8 + dnd5eSrdProficiencyBonus(actor) + genericFantasyAttributeModifier(actor, abilityOverride || dnd5eSrdPrimaryAbility(className));
}

function dnd5eSrdAttacksPerAction(actor: Actor): number {
  const hasExtraAttack = normalizeStringArray(actor.data.features).includes("Extra Attack");
  return dnd5eSrdActorClassLevels(actor).reduce((best, entry) => {
    const attacks = entry.className.toLowerCase() === "fighter" ? dnd5eSrdFighterAttacksPerAction(entry.level)
      : entry.className.toLowerCase() === "barbarian" ? dnd5eSrdBarbarianAttacksPerAction(entry.level)
      : entry.className.toLowerCase() === "paladin" ? dnd5eSrdPaladinAttacksPerAction(entry.level)
      : entry.className.toLowerCase() === "ranger" ? dnd5eSrdRangerAttacksPerAction(entry.level)
      : entry.className.toLowerCase() === "monk" ? dnd5eSrdMonkAttacksPerAction(entry.level)
      : 1;
    return Math.max(best, attacks);
  }, hasExtraAttack ? 2 : 1);
}

function dnd5eSrdFighterAttacksPerAction(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 20) return 4;
  if (normalized >= 11) return 3;
  if (normalized >= 5) return 2;
  return 1;
}

function dnd5eSrdBarbarianAttacksPerAction(level: number): number {
  return Math.max(1, Math.floor(level)) >= 5 ? 2 : 1;
}

function dnd5eSrdPaladinAttacksPerAction(level: number): number {
  return Math.max(1, Math.floor(level)) >= 5 ? 2 : 1;
}

function dnd5eSrdRangerAttacksPerAction(level: number): number {
  return Math.max(1, Math.floor(level)) >= 5 ? 2 : 1;
}

function dnd5eSrdMonkAttacksPerAction(level: number): number {
  return Math.max(1, Math.floor(level)) >= 5 ? 2 : 1;
}

function dnd5eSrdMonkUnarmoredMovementBonus(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 18) return 30;
  if (normalized >= 14) return 25;
  if (normalized >= 10) return 20;
  if (normalized >= 6) return 15;
  if (normalized >= 2) return 10;
  return 0;
}

function dnd5eSrdTacticalShiftMovement(actor: Actor): number {
  return dnd5eSrdTacticalShiftMovementFromSpeed(actor.data.speed);
}

function dnd5eSrdTacticalShiftMovementFromSpeed(speed: unknown): number {
  return Math.floor(numericValue(speed, 30) / 2);
}

function dnd5eSrdChampionCriticalLabel(actor: Actor): string {
  return dnd5eSrdChampionCriticalMinimumD20(actor) <= 18 ? "Superior Critical" : "Improved Critical";
}

function dnd5eSrdChampionCriticalMinimumD20(actor: Actor): number {
  if (dnd5eSrdHasChampionSuperiorCritical(actor)) return 18;
  if (dnd5eSrdHasChampionImprovedCritical(actor)) return 19;
  return 20;
}

function dnd5eSrdChampionCriticalMetadata(actor: Actor): Record<string, unknown> & { minimumD20: number; range: string } {
  const minimumD20 = dnd5eSrdChampionCriticalMinimumD20(actor);
  return {
    feature: dnd5eSrdChampionCriticalLabel(actor),
    appliesTo: ["weapon attack rolls", "Unarmed Strike attack rolls"],
    minimumD20,
    range: minimumD20 >= 20 ? "20" : `${minimumD20}-20`
  };
}

function dnd5eSrdChampionRemarkableAthleteMetadata(actor: Actor): Record<string, unknown> {
  return {
    initiativeAdvantage: true,
    athleticsAdvantage: true,
    criticalHitMovement: { movementFt: dnd5eSrdTacticalShiftMovement(actor), opportunityAttacks: false }
  };
}

function dnd5eSrdChampionHeroicWarriorMetadata(): Record<string, unknown> {
  return {
    trigger: "start your turn in combat without Heroic Inspiration",
    grantsHeroicInspiration: true
  };
}

function dnd5eSrdChampionSurvivorFormula(actor: Actor): string {
  return String(5 + genericFantasyAttributeModifier(actor, "constitution"));
}

function dnd5eSrdChampionSurvivorMetadata(actor: Actor): Record<string, unknown> {
  return {
    deathSavingThrows: { advantage: true, d20RollsCountingAs20: "18-20" }, activation: "free",
    heroicRally: {
      trigger: "start of turn while Bloodied and at least 1 HP",
      formula: dnd5eSrdChampionSurvivorFormula(actor)
    }
  };
}

function dnd5eSrdIsWeaponData(data: Record<string, unknown>): boolean {
  return stringValue(data.category) === "weapon" || stringValue(data.equipmentCategory) === "weapon";
}

function dnd5eSrdWeaponAttackAbility(actor: Actor, data: Record<string, unknown>): string {
  const ability = stringValue(data.ability) || "strength";
  const dexterityModifier = genericFantasyAttributeModifier(actor, "dexterity");
  const abilityModifier = genericFantasyAttributeModifier(actor, ability);
  const properties = normalizeStringArray(data.properties).map((property) => property.toLowerCase());
  if ((properties.includes("finesse") || (dnd5eSrdHasMartialArts(actor) && dnd5eSrdIsMonkWeapon(data))) && dexterityModifier > abilityModifier) return "dexterity";
  return ability;
}

function dnd5eSrdExplicitWeaponProficiencies(actor: Actor, items: Item[]): Set<string> {
  return new Set([
    ...normalizeStringArray(actor.data.weaponProficiencies),
    ...items
      .filter((item) => itemBelongsToActor(actor, item))
      .filter((item) => itemQuantity(recordValue(item.data)) > 0)
      .flatMap((item) => normalizeStringArray(recordValue(item.data).weaponProficiencies))
  ].map(slugId));
}

function dnd5eSrdWeaponProficiencyMultiplier(actor: Actor, weaponProficiencies: () => Set<string>, data: Record<string, unknown>): number {
  if (data.proficient === false) return 0;
  if (data.proficient === true) return 1;
  const explicitProficiencies = weaponProficiencies();
  if (explicitProficiencies.size && dnd5eSrdWeaponMatchesProficiency(explicitProficiencies, data)) return 1;
  const weaponCategory = (stringValue(data.weaponCategory) || "simple").toLowerCase();
  if (weaponCategory === "simple") return 1;
  const className = (stringValue(actor.data.class) || "Fighter").toLowerCase();
  if (["barbarian", "fighter", "paladin", "ranger"].includes(className)) return 1;
  if (className === "rogue") {
    const properties = normalizeStringArray(data.properties).map((property) => property.toLowerCase());
    return properties.includes("finesse") || properties.includes("light") ? 1 : 0;
  }
  return 0;
}

function dnd5eSrdWeaponMatchesProficiency(proficiencies: ReadonlySet<string>, data: Record<string, unknown>): boolean {
  const compendiumId = stringValue(data.compendiumId);
  const weaponCategory = stringValue(data.weaponCategory);
  const weaponKind = stringValue(data.weaponKind);
  const matches = [
    compendiumId,
    weaponCategory,
    weaponCategory ? `${weaponCategory}-weapon` : undefined,
    weaponCategory ? `${weaponCategory}-weapons` : undefined,
    weaponKind,
    weaponKind ? `${weaponKind}-weapon` : undefined,
    weaponKind ? `${weaponKind}-weapons` : undefined
  ]
    .map((value) => (value ? slugId(value) : undefined))
    .filter((value): value is string => Boolean(value));
  return matches.some((match) => proficiencies.has(match));
}

function dnd5eSrdMonkWeaponDamageFormulaForRoll(actor: Actor, items: Item[], rollId: string): string | undefined {
  if (!dnd5eSrdHasMartialArts(actor)) return undefined;
  const item = actionItemForRoll(actor, items, rollId, ["item"]);
  if (!item) return undefined;
  const data = recordValue(item.data);
  if (!dnd5eSrdIsMonkWeapon(data)) return undefined;
  const weaponDamage = rollId === `item-${item.id}-versatile-damage` ? stringValue(data.versatileDamage) : stringValue(data.damage);
  const damageDie = dnd5eSrdLargerDamageDie(weaponDamage, `1${dnd5eSrdMartialArtsDie(actor)}`);
  return appendFormulaBonus(damageDie, genericFantasyAttributeModifier(actor, "dexterity") + numericValue(data.damageBonus, 0));
}

function dnd5eSrdIsMonkWeapon(data: Record<string, unknown>): boolean {
  if (stringValue(data.category) !== "weapon" && stringValue(data.equipmentCategory) !== "weapon") return false;
  const properties = normalizeStringArray(data.properties).map((property) => property.toLowerCase());
  return properties.includes("light") || properties.includes("thrown") || properties.includes("versatile") || stringValue(data.compendiumId) === "spear";
}

function dnd5eSrdLargerDamageDie(left: string | undefined, right: string): string {
  const leftSides = dnd5eSrdDamageDieSides(left);
  const rightSides = dnd5eSrdDamageDieSides(right);
  if (!left || rightSides > leftSides) return right;
  return left;
}

function dnd5eSrdDamageDieSides(value: string | undefined): number {
  const match = /^1d(\d+)$/i.exec(value?.trim() ?? "");
  return match ? Number(match[1]) : 0;
}

function dnd5eSrdApplyShortRestResourceLimits(actor: Actor, data: Record<string, unknown>): Record<string, unknown> {
  const limitedRecovery = dnd5eSrdShortRestLimitedResources(actor);
  if (Object.keys(limitedRecovery).length === 0) return data;
  const className = stringValue(actor.data.class) || "Fighter";
  const level = numericValue(actor.data.level, 1);
  const classes = dnd5eSrdActorClassLevels(actor);
  const beforeResources = classes.length > 1
    ? dnd5eSrdCombinedClassResources(actor.data.resources, classes, actor.data, Math.floor(level), { raiseMaxToDefault: true })
    : normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
  const afterResources = classes.length > 1
    ? dnd5eSrdCombinedClassResources(data.resources, classes, data, Math.floor(level), { raiseMaxToDefault: true })
    : normalizeDnd5eSrdResources(data.resources, className, level, data, { raiseMaxToDefault: true });
  const resources = { ...afterResources };
  for (const [resourceId, maxRecovered] of Object.entries(limitedRecovery)) {
    const before = beforeResources[resourceId];
    const after = afterResources[resourceId];
    if (!before || !after) continue;
    const recovered = Math.min(maxRecovered, Math.max(0, before.max - before.current));
    resources[resourceId] = { ...after, current: Math.min(after.max, before.current + recovered) };
  }
  return {
    ...data,
    resources
  };
}

function dnd5eSrdApplyLongRestResourceLimits(actor: Actor, data: Record<string, unknown>): Record<string, unknown> {
  const className = stringValue(actor.data.class) || "Fighter";
  const level = numericValue(actor.data.level, 1);
  const classes = dnd5eSrdActorClassLevels(actor);
  const afterResources = classes.length > 1
    ? dnd5eSrdCombinedClassResources(data.resources, classes, data, Math.floor(level), { raiseMaxToDefault: true })
    : normalizeDnd5eSrdResources(data.resources, className, level, data, { raiseMaxToDefault: true });
  return {
    ...data,
    resources: Object.fromEntries(Object.entries(afterResources).map(([key, pool]) => [key, { ...pool, current: stringValue(pool.recovery) === "long" || stringValue(pool.recovery) === "short" ? pool.max : pool.current }]))
  };
}

function dnd5eSrdApplyPactMagicRecovery(actor: Actor, data: Record<string, unknown>, restType: SystemRestType): { data: Record<string, unknown>; recovered?: Record<string, unknown> } {
  const classes = dnd5eSrdActorClassLevels(actor);
  const warlockLevel = classes.find((entry) => entry.className === "Warlock")?.level ?? 0;
  if (warlockLevel <= 0 || (restType !== "short" && restType !== "long")) return { data };
  const multiclass = classes.length > 1;
  const poolKey = multiclass ? "pactSlots" : "spellSlots";
  const slots = normalizeExactResourcePools(data[poolKey], defaultDnd5eSrdWarlockPactMagicSlots(warlockLevel), { raiseMaxToDefault: true });
  const recoveredSlots: Record<string, number> = {};
  for (const [key, slot] of Object.entries(slots)) {
    if (stringValue(slot.recovery) !== "short") continue;
    const recovered = Math.max(0, slot.max - slot.current);
    if (recovered <= 0) continue;
    slots[key] = { ...slot, current: slot.max };
    recoveredSlots[key] = recovered;
  }
  const nextData = { ...data, [poolKey]: slots };
  return Object.keys(recoveredSlots).length > 0 ? { data: nextData, recovered: { [poolKey]: recoveredSlots } } : { data: nextData };
}

function dnd5eSrdApplyArcaneRecovery(actor: Actor, data: Record<string, unknown>, restType: SystemRestType, options: SystemRestOptions): { data: Record<string, unknown>; recovered?: Record<string, unknown> } {
  const selection = options.arcaneRecovery;
  if (!selection) return { data };
  if (restType !== "short") throw new Error("Arcane Recovery can only be used on a Short Rest");
  const className = "Wizard";
  const level = Math.max(1, dnd5eSrdClassLevel(actor, className));
  if (dnd5eSrdClassLevel(actor, className) === 0 && !normalizeStringArray(actor.data.features).includes("Arcane Recovery") && !("arcaneRecovery" in recordValue(actor.data.resources))) {
    throw new Error("Arcane Recovery is only available to Wizards");
  }
  const resources = normalizeDnd5eSrdResources(data.resources, className, level, data, { raiseMaxToDefault: true });
  const arcaneRecovery = resources.arcaneRecovery;
  if (!arcaneRecovery || arcaneRecovery.current <= 0) throw new Error("Arcane Recovery is unavailable until a Long Rest");
  const spellSlots = normalizeDnd5eSrdSpellSlots(data.spellSlots, className, level, { raiseMaxToDefault: true });
  const recoveredSpellSlots: Record<string, number> = {};
  let totalLevels = 0;
  for (const [key, rawAmount] of Object.entries(selection)) {
    const amount = Math.floor(numericValue(rawAmount, 0));
    if (amount <= 0) continue;
    const match = /^level([1-9]\d*)$/.exec(key);
    if (!match) throw new Error(`Unknown spell slot level: ${key}`);
    const slotLevel = Number(match[1]);
    if (slotLevel >= 6) throw new Error("Arcane Recovery cannot recover spell slots of 6th level or higher");
    const slot = spellSlots[key];
    if (!slot) throw new Error(`No ${formatOrdinal(slotLevel)}-level spell slot pool is available`);
    const expended = Math.max(0, slot.max - slot.current);
    if (amount > expended) throw new Error(`Cannot recover ${amount} ${formatOrdinal(slotLevel)}-level spell slots; only ${expended} are expended`);
    recoveredSpellSlots[key] = amount;
    totalLevels += slotLevel * amount;
  }
  if (totalLevels <= 0) throw new Error("Arcane Recovery requires at least one expended spell slot");
  const limit = dnd5eSrdArcaneRecoverySlotLevelLimit(level);
  if (totalLevels > limit) throw new Error(`Arcane Recovery can recover up to ${limit} combined spell slot levels`);
  for (const [key, amount] of Object.entries(recoveredSpellSlots)) {
    const slot = spellSlots[key]!;
    spellSlots[key] = { ...slot, current: Math.min(slot.max, slot.current + amount) };
  }
  resources.arcaneRecovery = { ...arcaneRecovery, current: arcaneRecovery.current - 1 };
  return {
    data: { ...data, resources, spellSlots },
    recovered: { spellSlots: recoveredSpellSlots, arcaneRecovery: { totalLevels, limit }, resourcesSpent: { arcaneRecovery: 1 } }
  };
}

function dnd5eSrdArcaneRecoverySlotLevelLimit(level: number): number {
  return Math.ceil(Math.max(1, Math.floor(level)) / 2);
}

function dnd5eSrdApplySorcerousRestoration(actor: Actor, data: Record<string, unknown>, restType: SystemRestType): { data: Record<string, unknown>; recovered?: Record<string, unknown> } {
  if (restType !== "short") return { data };
  if (!dnd5eSrdHasSorcerousRestoration(actor)) return { data };
  const className = "Sorcerer";
  const level = Math.max(1, dnd5eSrdClassLevel(actor, className));
  const resources = normalizeDnd5eSrdResources(data.resources, className, level, data, { raiseMaxToDefault: true });
  const sorceryPoints = resources.sorceryPoints;
  const restoration = resources.sorcerousRestoration;
  if (!sorceryPoints || !restoration || restoration.current <= 0 || sorceryPoints.current >= sorceryPoints.max) return { data };
  const limit = dnd5eSrdSorcerousRestorationLimit(level);
  const restored = Math.min(limit, sorceryPoints.max - sorceryPoints.current);
  if (restored <= 0) return { data };
  resources.sorceryPoints = { ...sorceryPoints, current: sorceryPoints.current + restored };
  resources.sorcerousRestoration = { ...restoration, current: restoration.current - 1 };
  return {
    data: { ...data, resources },
    recovered: { sorcerousRestoration: { restoredSorceryPoints: restored, limit }, resourcesSpent: { sorcerousRestoration: 1 } }
  };
}

function dnd5eSrdApplyHumanResourceful(actor: Actor, data: Record<string, unknown>, restType: SystemRestType): { data: Record<string, unknown>; recovered?: Record<string, unknown> } {
  if (restType !== "long") return { data };
  if (!dnd5eSrdHasHumanResourceful(actor)) return { data };
  if (booleanValue(data.heroicInspiration)) return { data };
  return {
    data: { ...data, heroicInspiration: true },
    recovered: { heroicInspiration: true }
  };
}

function dnd5eSrdRestRecovered(actor: Actor, data: Record<string, unknown>, recovered: Record<string, unknown>): Record<string, unknown> {
  const className = stringValue(actor.data.class) || "Fighter";
  const level = numericValue(actor.data.level, 1);
  const beforeResources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
  const afterResources = normalizeDnd5eSrdResources(data.resources, className, level, data, { raiseMaxToDefault: true });
  const resourcesRecovered = { ...recordValue(recovered.resources) };
  for (const [resourceId, after] of Object.entries(afterResources)) {
    const before = beforeResources[resourceId];
    if (!before) continue;
    const amount = Math.max(0, after.current - before.current);
    if (amount > 0) resourcesRecovered[resourceId] = amount;
    else delete resourcesRecovered[resourceId];
  }
  const beforeHp = normalizePool(actor.data.hp, 1);
  const afterHp = normalizePool(data.hp, beforeHp.max);
  const hpRecovered = Math.max(0, afterHp.current - beforeHp.current);
  return {
    ...recovered,
    ...(hpRecovered > 0 ? { hp: hpRecovered } : {}),
    resources: resourcesRecovered
  };
}

function dnd5eSrdShortRestLimitedResources(actor: Actor): Record<string, number> {
  const resources = recordValue(actor.data.resources);
  const limited: Record<string, number> = {};
  if (dnd5eSrdHasSecondWind(actor) || "secondWind" in resources) limited.secondWind = 1;
  if (dnd5eSrdHasRage(actor) || "rage" in resources) limited.rage = 1;
  if (dnd5eSrdHasChannelDivinity(actor) || "channelDivinity" in resources) limited.channelDivinity = 1;
  if (dnd5eSrdHasWildShape(actor) || "wildShape" in resources) limited.wildShape = 1;
  return limited;
}

function formatOrdinal(value: number): string {
  const suffix = value % 10 === 1 && value % 100 !== 11 ? "st" : value % 10 === 2 && value % 100 !== 12 ? "nd" : value % 10 === 3 && value % 100 !== 13 ? "rd" : "th";
  return `${value}${suffix}`;
}

function spellActionSlotLevel(spellLevel: number, requestedSlotLevel: number | undefined): number {
  const requested = typeof requestedSlotLevel === "number" && Number.isFinite(requestedSlotLevel) ? Math.floor(requestedSlotLevel) : spellLevel;
  return Math.max(spellLevel, requested);
}

function dnd5eSrdSpellActionSlotLevel(actor: Actor, items: Item[], rollId: string, options: SystemActionUseOptions): number | undefined {
  if (options.ritualCast) return undefined;
  const item = actionItemForRoll(actor, items, rollId, ["spell"]);
  if (!item || item.type !== "spell") return undefined;
  const data = recordValue(item.data);
  const spellLevel = Math.floor(numericValue(data.level, 0));
  if (spellLevel <= 0) return undefined;
  if (options.useFreeResource && (stringValue(data.freeCastResource) || stringValue(data.speciesSpellResource))) return spellLevel;
  const classes = dnd5eSrdActorClassLevels(actor);
  const warlockLevel = classes.find((entry) => entry.className === "Warlock")?.level ?? 0;
  const multiclass = classes.length > 1;
  const usePactSlot = warlockLevel > 0 && (
    !multiclass ||
    options.usePactSlot === true ||
    Object.keys(recordValue(actor.data.spellSlots)).length === 0
  );
  if (usePactSlot) return dnd5eSrdWarlockPactMagicSlotLevel(warlockLevel);
  if (typeof options.spellSlotLevel === "number" && Number.isFinite(options.spellSlotLevel)) return Math.floor(options.spellSlotLevel);
  return undefined;
}

function useDnd5eSrdSpellAction(actor: Actor, items: Item[], rollId: string, options: SystemActionUseOptions): SystemActionUseResult | undefined {
  const item = actionItemForRoll(actor, items, rollId, ["spell"]);
  if (!item || item.type !== "spell" || !rollId.startsWith(`spell-${item.id}-`)) return undefined;
  const data = recordValue(item.data);
  const spellLevel = Math.floor(numericValue(data.level, 0));
  if (options.ritualCast) {
    if (!dnd5eSrdWizardRitualSpellAvailable(actor, item)) throw new Error(`${item.name} is not an eligible Wizard ritual in this actor's stored spellbook`);
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      ritualCast: true,
      consumed: [],
      data: { ...actor.data },
      items: []
    };
  }
  if (spellLevel <= 0) return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, consumed: [], data: { ...actor.data }, items: [] };
  const level = numericValue(actor.data.level, 1);
  const freeCastResource = stringValue(data.freeCastResource) ?? stringValue(data.speciesSpellResource);
  if (options.useFreeResource && freeCastResource) {
    const className = stringValue(actor.data.class) || "Fighter";
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const label = stringValue(data.freeCastResourceLabel) ?? stringValue(data.speciesSpellResourceLabel) ?? item.name;
    const result = consumeResourcePool(resources, freeCastResource, 1, label, "resource");
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      slotLevel: spellLevel,
      consumed: [result.consumed],
      data: { ...actor.data, resources: result.pools },
      items: []
    };
  }
  if (booleanValue(data.noSpellSlotRequired) || booleanValue(data.atWill)) {
    return { systemId: DND_5E_SRD_SYSTEM_ID, actorId: actor.id, rollId, slotLevel: spellLevel, consumed: [], data: { ...actor.data }, items: [] };
  }
  const classes = dnd5eSrdActorClassLevels(actor);
  const warlockLevel = classes.find((entry) => entry.className === "Warlock")?.level ?? 0;
  if (options.usePactSlot && warlockLevel <= 0) throw new Error(`${actor.name} has no Pact Magic slots`);
  const multiclass = classes.length > 1;
  const usePactSlot = warlockLevel > 0 && (
    !multiclass ||
    options.usePactSlot === true ||
    Object.keys(recordValue(actor.data.spellSlots)).length === 0
  );
  if (!usePactSlot) return undefined;
  const slotLevel = dnd5eSrdWarlockPactMagicSlotLevel(warlockLevel);
  if (spellLevel > slotLevel) throw new Error(`${item.name} requires a level ${spellLevel} slot, but this actor's Pact Magic slots are level ${slotLevel}`);
  if (typeof options.spellSlotLevel === "number" && Math.floor(options.spellSlotLevel) !== slotLevel) {
    throw new Error(`Pact Magic uses this actor's fixed level ${slotLevel} slots`);
  }
  const slotPool = multiclass ? "pactSlots" : "spellSlots";
  const pactSlots = normalizeExactResourcePools(actor.data[slotPool], defaultDnd5eSrdWarlockPactMagicSlots(warlockLevel), { raiseMaxToDefault: true });
  const result = consumeResourcePool(pactSlots, `level${slotLevel}`, 1, `Level ${slotLevel} Pact Magic Slot`, "pactSlot");
  return {
    systemId: DND_5E_SRD_SYSTEM_ID,
    actorId: actor.id,
    rollId,
    slotLevel,
    slotPool,
    consumed: [result.consumed],
    data: { ...actor.data, [slotPool]: result.pools },
    items: []
  };
}

function dnd5eSrdResourceActionAmount(requestedAmount: number | undefined, fallback: number): number {
  const requested = typeof requestedAmount === "number" && Number.isFinite(requestedAmount) ? Math.floor(requestedAmount) : fallback;
  return Math.max(1, requested);
}

function scaleDiceFormula(formula: string, multiplier: number): string {
  const normalized = formula.trim();
  const scale = Math.max(1, multiplier);
  const numericMatch = /^([+-]?\d+)$/.exec(normalized);
  if (numericMatch) return String(Number(numericMatch[1]) * scale);
  const match = /^(\d*)d(\d+)([+-]\d+)?$/i.exec(normalized);
  if (!match) {
    return Array.from({ length: scale }, () => normalized).join("+");
  }
  const count = numericValue(match[1] ? Number(match[1]) : 1, 1);
  const dice = `${count * scale}d${match[2]}`;
  const bonus = numericValue(match[3] ? Number(match[3]) : 0, 0) * scale;
  return bonus === 0 ? dice : appendFormulaBonus(dice, bonus);
}

function itemQuantity(data: Record<string, unknown>): number {
  return Math.max(0, numericValue(data.quantity, 1));
}

function numericValue(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function booleanValue(value: unknown): boolean {
  return value === true;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function normalizeStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)];
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

// JSON round-trip, not structuredClone: canonicalizes (drops undefined members) so persisted actor data stays JSON-canonical for stableJson diffing.
function cloneJsonRecord(value: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
}

function importSource(input: CharacterImportInput): Record<string, unknown> {
  return { ...recordValue(input.data), ...recordValue(input) };
}

function clampInteger(value: unknown, min: number, max: number, fallback: number): number {
  const numeric = numericValue(value, fallback);
  return Math.max(min, Math.min(max, Math.floor(numeric)));
}

function normalizeNumberRecord(value: unknown, defaults: Record<string, number>): Record<string, number> {
  const source = recordValue(value);
  return Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [key, numericValue(source[key], fallback)]));
}

function normalizePool(value: unknown, defaultMax: number): { current: number; max: number } {
  const source = recordValue(value);
  const max = Math.max(1, numericValue(source.max, defaultMax));
  const current = Math.max(0, Math.min(max, numericValue(source.current, max)));
  return { current, max };
}

function normalizeResourcePools(
  value: unknown,
  defaults: Record<string, Record<string, unknown>> = {},
  options: { raiseMaxToDefault?: boolean } = {}
): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const source = recordValue(value);
  const keys = new Set([...Object.keys(defaults), ...Object.keys(source)]);
  return Object.fromEntries(
    [...keys].map((key) => {
      const fallback = recordValue(defaults[key]);
      const currentSource = recordValue(source[key]);
      const fallbackMax = numericValue(fallback.max, 0);
      const sourceMax = numericValue(currentSource.max, fallbackMax);
      const max = Math.max(0, options.raiseMaxToDefault ? Math.max(sourceMax, fallbackMax) : sourceMax);
      const current = Math.max(0, Math.min(max, numericValue(currentSource.current, numericValue(fallback.current, max))));
      return [key, { ...fallback, ...currentSource, current, max }];
    })
  );
}

/** Normalize only the declared pool keys, preventing one slot system from leaking into another. */
function normalizeExactResourcePools(
  value: unknown,
  defaults: Record<string, Record<string, unknown>>,
  options: { raiseMaxToDefault?: boolean } = {}
): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const normalized = normalizeResourcePools(value, defaults, options);
  return Object.fromEntries(Object.keys(defaults).map((key) => [key, normalized[key]!]));
}

function recoverResourcePools(value: unknown, restType: SystemRestType): { value: Record<string, Record<string, unknown> & { current: number; max: number }>; recovered: Record<string, number> } {
  const pools = normalizeResourcePools(value);
  const recovered: Record<string, number> = {};
  for (const [key, pool] of Object.entries(pools)) {
    const canRecover = restType === "long" || stringValue(pool.recovery) === "short";
    if (!canRecover) continue;
    const delta = pool.max - pool.current;
    if (delta > 0) {
      pool.current = pool.max;
      recovered[key] = delta;
    }
  }
  return { value: pools, recovered };
}

function consumeResourcePool(
  value: unknown,
  key: string,
  amount: number,
  label: string,
  type: SystemActionConsumptionType
): { pools: Record<string, Record<string, unknown> & { current: number; max: number }>; consumed: SystemActionConsumption } {
  const pools = normalizeResourcePools(value);
  const pool = pools[key];
  if (!pool || pool.current < amount) throw new Error(`Insufficient ${label.toLowerCase()}`);
  pool.current -= amount;
  return {
    pools,
    consumed: {
      type,
      key,
      label,
      amount,
      remaining: pool.current
    }
  };
}

function consumeComposure(value: unknown, amount: number): { composure: { current: number; max: number }; consumed: SystemActionConsumption } {
  const composure = normalizePool(value, 5);
  if (composure.current < amount) throw new Error("Insufficient composure");
  const next = { ...composure, current: composure.current - amount };
  return {
    composure: next,
    consumed: {
      type: "composure",
      key: "composure",
      label: "Composure",
      amount,
      remaining: next.current
    }
  };
}

function defaultGenericFantasyResources(className: string): Record<string, Record<string, unknown>> {
  if (className === "Mender") return { fieldPrayer: { current: 1, max: 1, recovery: "long" } };
  if (className === "Guardian") return { secondWind: { current: 1, max: 1, recovery: "short" } };
  return {};
}

function defaultGenericFantasySpellSlots(className: string, level: number): Record<string, Record<string, unknown>> {
  if (className !== "Mender") return {};
  const levelOneSlots = Math.min(4, 2 + Math.floor((level - 1) / 2));
  return { level1: { current: levelOneSlots, max: levelOneSlots, recovery: "long" } };
}

function dnd5eSrdPrimaryAbility(className: string): string {
  if (className === "Bard") return "charisma";
  if (className === "Cleric") return "wisdom";
  if (className === "Druid") return "wisdom";
  if (className === "Paladin") return "charisma";
  if (className === "Ranger") return "wisdom";
  if (className === "Monk") return "dexterity";
  if (className === "Sorcerer") return "charisma";
  if (className === "Warlock") return "charisma";
  if (className === "Wizard") return "intelligence";
  if (className === "Rogue") return "dexterity";
  return "strength";
}

function dnd5eSrdHitDieSize(className: string): Dnd5eSrdHitDieSize {
  if (className === "Barbarian") return "d12";
  if (className === "Sorcerer") return "d6";
  if (className === "Wizard") return "d6";
  if (className === "Bard") return "d8";
  if (className === "Cleric") return "d8";
  if (className === "Druid") return "d8";
  if (className === "Monk") return "d8";
  if (className === "Rogue") return "d8";
  if (className === "Warlock") return "d8";
  return "d10";
}

function normalizeDnd5eSrdResources(
  value: unknown,
  className: string,
  level = 1,
  data: Record<string, unknown> = {},
  options: { raiseMaxToDefault?: boolean } = {}
): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const storedClasses = Array.isArray(data.classes) ? data.classes.flatMap((entry) => {
    const record = recordValue(entry);
    const storedClassName = stringValue(record.className) ?? stringValue(record.class);
    const storedLevel = Math.max(0, Math.floor(numericValue(record.level, 0)));
    return storedClassName && storedLevel > 0 ? [{ className: storedClassName, level: storedLevel }] : [];
  }) : [];
  const legacyClassName = stringValue(data.class);
  const classes = storedClasses.length > 0
    ? storedClasses
    : legacyClassName
      ? [{ className: legacyClassName, level: Math.max(1, Math.floor(numericValue(data.level, 1))) }]
      : [];
  const defaults: Record<string, Record<string, unknown>> = classes.length > 1
    ? {
        ...defaultDnd5eSrdSpeciesResourcesForData(data, classes.reduce((sum, entry) => sum + entry.level, 0)),
        ...Object.assign({}, ...classes.map((entry) => defaultDnd5eSrdClassResources(entry.className, entry.level, data)))
      }
    : classes.length === 1
      ? defaultDnd5eSrdResources(classes[0]!.className, classes[0]!.level, data)
      : defaultDnd5eSrdResources(className, level, data);
  const pools = normalizeResourcePools(value, defaults, options);
  for (const [key, defaultPool] of Object.entries(defaults)) {
    const recovery = stringValue(defaultPool.recovery);
    if (recovery && pools[key]) pools[key] = { ...pools[key], recovery };
  }
  return pools;
}

function normalizeDnd5eSrdSpellSlots(
  value: unknown,
  className: string,
  level = 1,
  options: { raiseMaxToDefault?: boolean } = {}
): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const defaults = defaultDnd5eSrdSpellSlots(className, level);
  const pools = normalizeResourcePools(value, defaults, options);
  for (const [key, defaultPool] of Object.entries(defaults)) {
    const recovery = stringValue(defaultPool.recovery);
    if (recovery && pools[key]) pools[key] = { ...pools[key], recovery };
  }
  if (className === "Warlock") {
    return Object.fromEntries(Object.keys(defaults).map((key) => [key, pools[key]!]));
  }
  return pools;
}

function defaultDnd5eSrdResources(className: string, level = 1, data: Record<string, unknown> = {}): Record<string, Record<string, unknown>> {
  return {
    ...defaultDnd5eSrdClassResources(className, level, data),
    ...defaultDnd5eSrdSpeciesResourcesForData(data, level)
  };
}

function defaultDnd5eSrdClassResources(className: string, level = 1, data: Record<string, unknown> = {}): Record<string, Record<string, unknown>> {
  if (className === "Fighter") {
    const resources: Record<string, Record<string, unknown>> = {
      secondWind: { current: dnd5eSrdSecondWindMax(level), max: dnd5eSrdSecondWindMax(level), recovery: "short" }
    };
    const actionSurgeMax = dnd5eSrdActionSurgeMax(level);
    if (actionSurgeMax > 0) resources.actionSurge = { current: actionSurgeMax, max: actionSurgeMax, recovery: "short" };
    return resources;
  }
  if (className === "Cleric") {
    const channelDivinityMax = dnd5eSrdChannelDivinityMax(level);
    return channelDivinityMax > 0 ? { channelDivinity: { current: channelDivinityMax, max: channelDivinityMax, recovery: "short" } } : {};
  }
  if (className === "Barbarian") {
    return { rage: { current: dnd5eSrdRageMax(level), max: dnd5eSrdRageMax(level), recovery: "short" } };
  }
  if (className === "Bard") {
    const max = dnd5eSrdBardicInspirationMax(data);
    return { bardicInspiration: { current: max, max, recovery: Math.max(1, Math.floor(level)) >= 5 ? "short" : "long" } };
  }
  if (className === "Paladin") {
    const normalized = Math.max(1, Math.floor(level));
    const resources: Record<string, Record<string, unknown>> = {
      layOnHands: { current: dnd5eSrdLayOnHandsMax(normalized), max: dnd5eSrdLayOnHandsMax(normalized), recovery: "long" }
    };
    if (normalized >= 2) resources.paladinsSmite = { current: 1, max: 1, recovery: "long" };
    if (normalized >= 3) resources.channelDivinity = { current: dnd5eSrdChannelDivinityMax(normalized), max: dnd5eSrdChannelDivinityMax(normalized), recovery: "short" };
    if (normalized >= 5) resources.faithfulSteed = { current: 1, max: 1, recovery: "long" };
    if (normalized >= 20 && normalizeStringArray(data.features).includes("Holy Nimbus")) resources.holyNimbus = { current: 1, max: 1, recovery: "long" };
    return resources;
  }
  if (className === "Ranger") {
    const max = dnd5eSrdFavoredEnemyMax(level);
    return { favoredEnemy: { current: max, max, recovery: "long" } };
  }
  if (className === "Monk") {
    const normalized = Math.max(1, Math.floor(level));
    if (normalized < 2) return {};
    const resources: Record<string, Record<string, unknown>> = {
      focus: { current: dnd5eSrdMonkFocusMax(normalized), max: dnd5eSrdMonkFocusMax(normalized), recovery: "short" },
      uncannyMetabolism: { current: 1, max: 1, recovery: "long" }
    };
    if (normalized >= 6 && normalizeStringArray(data.features).includes("Wholeness of Body")) {
      const wholenessMax = dnd5eSrdOpenHandWholenessMaxFromData(data);
      resources.wholenessOfBody = { current: wholenessMax, max: wholenessMax, recovery: "long" };
    }
    return resources;
  }
  if (className === "Sorcerer") {
    const normalized = Math.max(1, Math.floor(level));
    const resources: Record<string, Record<string, unknown>> = {
      innateSorcery: { current: 2, max: 2, recovery: "long" }
    };
    const sorceryPointsMax = dnd5eSrdSorceryPointsMax(normalized);
    if (sorceryPointsMax > 0) resources.sorceryPoints = { current: sorceryPointsMax, max: sorceryPointsMax, recovery: "long" };
    if (normalized >= 5) resources.sorcerousRestoration = { current: 1, max: 1, recovery: "long" };
    if (normalized >= 14 && normalizeStringArray(data.features).includes("Dragon Wings")) resources.dragonWings = { current: 1, max: 1, recovery: "long" };
    if (normalized >= 18 && normalizeStringArray(data.features).includes("Dragon Companion")) resources.dragonCompanion = { current: 1, max: 1, recovery: "long" };
    return resources;
  }
  if (className === "Warlock") {
    const normalized = Math.max(1, Math.floor(level));
    const resources: Record<string, Record<string, unknown>> = {};
    if (normalized >= 2) resources.magicalCunning = { current: 1, max: 1, recovery: "long" };
    if (normalized >= 6 && normalizeStringArray(data.features).includes("Dark One's Own Luck")) {
      const attributes = recordValue(data.attributes);
      const max = Math.max(1, abilityModifier(numericValue(attributes.charisma, 10)));
      resources.fiendLuck = { current: max, max, recovery: "long" };
    }
    if (normalized >= 14 && normalizeStringArray(data.features).includes("Hurl Through Hell")) resources.hurlThroughHell = { current: 1, max: 1, recovery: "long" };
    return resources;
  }
  if (className === "Druid") {
    const normalized = Math.max(1, Math.floor(level));
    const resources: Record<string, Record<string, unknown>> = {};
    const wildShapeMax = dnd5eSrdWildShapeMax(normalized);
    if (wildShapeMax > 0) resources.wildShape = { current: wildShapeMax, max: wildShapeMax, recovery: "short" };
    if (normalized >= 5) resources.wildResurgence = { current: 1, max: 1, recovery: "long" };
    if (normalized >= 10 && normalizeStringArray(data.features).includes("Moonlight Step")) {
      const attributes = recordValue(data.attributes);
      const moonlightStepMax = Math.max(1, abilityModifier(numericValue(attributes.wisdom, 10)));
      resources.moonlightStep = { current: moonlightStepMax, max: moonlightStepMax, recovery: "long" };
    }
    return resources;
  }
  if (className === "Wizard") {
    const normalized = Math.max(1, Math.floor(level));
    const resources: Record<string, Record<string, unknown>> = { arcaneRecovery: { current: 1, max: 1, recovery: "long" } };
    if (normalized >= 14 && normalizeStringArray(data.features).includes("Overchannel")) resources.overchannel = { current: 1, max: 1, recovery: "long" };
    return resources;
  }
  return {};
}

function dnd5eSrdSecondWindMax(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 10) return 4;
  if (normalized >= 4) return 3;
  return 2;
}

function dnd5eSrdActionSurgeMax(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  return normalized >= 17 ? 2 : normalized >= 2 ? 1 : 0;
}

function dnd5eSrdChannelDivinityMax(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 18) return 4;
  if (normalized >= 6) return 3;
  if (normalized >= 2) return 2;
  return 0;
}

function dnd5eSrdRageMax(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 17) return 6;
  if (normalized >= 12) return 5;
  if (normalized >= 6) return 4;
  if (normalized >= 3) return 3;
  return 2;
}

function dnd5eSrdBardicInspirationMax(data: Record<string, unknown>): number {
  const attributes = recordValue(data.attributes);
  return Math.max(1, abilityModifier(numericValue(attributes.charisma, 16)));
}

function dnd5eSrdLayOnHandsMax(level: number): number {
  return Math.max(1, Math.floor(level)) * 5;
}

function dnd5eSrdFavoredEnemyMax(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 17) return 6;
  if (normalized >= 13) return 5;
  if (normalized >= 9) return 4;
  if (normalized >= 5) return 3;
  return 2;
}

function dnd5eSrdMonkFocusMax(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  return normalized >= 2 ? normalized : 0;
}

function dnd5eSrdSorceryPointsMax(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  return normalized >= 2 ? normalized : 0;
}

function dnd5eSrdEldritchInvocationsKnown(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 18) return 10;
  if (normalized >= 15) return 9;
  if (normalized >= 12) return 8;
  if (normalized >= 9) return 7;
  if (normalized >= 7) return 6;
  if (normalized >= 5) return 5;
  if (normalized >= 2) return 3;
  return 1;
}

function dnd5eSrdWarlockPactMagicSlotCount(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 17) return 4;
  if (normalized >= 11) return 3;
  if (normalized >= 2) return 2;
  return 1;
}

function dnd5eSrdWarlockPactMagicSlotLevel(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 9) return 5;
  if (normalized >= 7) return 4;
  if (normalized >= 5) return 3;
  if (normalized >= 3) return 2;
  return 1;
}

function dnd5eSrdMagicalCunningLimit(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  const maxSlots = dnd5eSrdWarlockPactMagicSlotCount(normalized);
  return normalized >= 20 ? maxSlots : Math.ceil(maxSlots / 2);
}

function dnd5eSrdWildShapeMax(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 17) return 4;
  if (normalized >= 6) return 3;
  if (normalized >= 2) return 2;
  return 0;
}

function dnd5eSrdWildShapeKnownForms(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 8) return 8;
  if (normalized >= 4) return 6;
  if (normalized >= 2) return 4;
  return 0;
}

function dnd5eSrdWildShapeMaxChallengeRating(level: number): string {
  const normalized = Math.max(1, Math.floor(level));
  if (normalized >= 8) return "1";
  if (normalized >= 4) return "1/2";
  return "1/4";
}

function defaultDnd5eSrdSpellSlots(className: string, level: number): Record<string, Record<string, unknown>> {
  if (className === "Warlock") return defaultDnd5eSrdWarlockPactMagicSlots(level);
  if (className === "Paladin" || className === "Ranger") return defaultDnd5eSrdHalfCasterSpellSlots(level);
  if (className !== "Bard" && className !== "Cleric" && className !== "Druid" && className !== "Sorcerer" && className !== "Wizard") return {};
  return defaultDnd5eSrdFullCasterSpellSlots(level);
}

function defaultDnd5eSrdFullCasterSpellSlots(level: number): Record<string, Record<string, unknown>> {
  const normalized = Math.max(1, Math.min(20, Math.floor(level)));
  const table: Record<number, number[]> = {
    1: [2],
    2: [3],
    3: [4, 2],
    4: [4, 3],
    5: [4, 3, 2],
    6: [4, 3, 3],
    7: [4, 3, 3, 1],
    8: [4, 3, 3, 2],
    9: [4, 3, 3, 3, 1],
    10: [4, 3, 3, 3, 2],
    11: [4, 3, 3, 3, 2, 1],
    12: [4, 3, 3, 3, 2, 1],
    13: [4, 3, 3, 3, 2, 1, 1],
    14: [4, 3, 3, 3, 2, 1, 1],
    15: [4, 3, 3, 3, 2, 1, 1, 1],
    16: [4, 3, 3, 3, 2, 1, 1, 1],
    17: [4, 3, 3, 3, 2, 1, 1, 1, 1],
    18: [4, 3, 3, 3, 3, 1, 1, 1, 1],
    19: [4, 3, 3, 3, 3, 2, 1, 1, 1],
    20: [4, 3, 3, 3, 3, 2, 2, 1, 1]
  };
  return Object.fromEntries(
    (table[normalized] ?? table[1]!).map((slotCount, index) => {
      const key = `level${index + 1}`;
      return [key, { current: slotCount, max: slotCount, recovery: "long" }];
    })
  );
}

function defaultDnd5eSrdWarlockPactMagicSlots(level: number): Record<string, Record<string, unknown>> {
  const slotLevel = dnd5eSrdWarlockPactMagicSlotLevel(level);
  const slotCount = dnd5eSrdWarlockPactMagicSlotCount(level);
  return { [`level${slotLevel}`]: { current: slotCount, max: slotCount, recovery: "short" } };
}

function defaultDnd5eSrdHalfCasterSpellSlots(level: number): Record<string, Record<string, unknown>> {
  const normalized = Math.max(1, Math.min(20, Math.floor(level)));
  const table: Record<number, number[]> = {
    1: [2],
    2: [2],
    3: [3],
    4: [3],
    5: [4, 2],
    6: [4, 2],
    7: [4, 3],
    8: [4, 3],
    9: [4, 3, 2],
    10: [4, 3, 2],
    11: [4, 3, 3],
    12: [4, 3, 3],
    13: [4, 3, 3, 1],
    14: [4, 3, 3, 1],
    15: [4, 3, 3, 2],
    16: [4, 3, 3, 2],
    17: [4, 3, 3, 3, 1],
    18: [4, 3, 3, 3, 1],
    19: [4, 3, 3, 3, 2],
    20: [4, 3, 3, 3, 2]
  };
  return Object.fromEntries(
    (table[normalized] ?? table[1]!).map((slotCount, index) => {
      const key = `level${index + 1}`;
      return [key, { current: slotCount, max: slotCount, recovery: "long" }];
    })
  );
}

function averageHitDie(hitDieSize: string): number {
  const match = /^d(\d+)$/i.exec(hitDieSize.trim());
  const sides = match ? numericValue(Number(match[1]), 8) : 8;
  return Math.floor(sides / 2) + 1;
}

function conditionsAfterRest(
  actor: Actor,
  lookup: (entryId: string) => RulesCompendiumEntry | undefined,
  restType: SystemRestType
): { conditions: NormalizedConditionRecord[]; removed: AppliedCondition[] } {
  const conditions = normalizeConditionRecords(actor.data.conditions);
  const kept: NormalizedConditionRecord[] = [];
  const removed: AppliedCondition[] = [];
  for (const condition of conditions) {
    const entry = lookup(condition.id);
    if (entry && conditionClearsOnRest(entry, restType)) {
      removed.push({ id: condition.id, name: entry.name, summary: entry.summary, appliedAt: condition.appliedAt });
    } else {
      kept.push(condition);
    }
  }
  return { conditions: kept, removed };
}

function conditionClearsOnRest(entry: RulesCompendiumEntry, restType: SystemRestType): boolean {
  const data = recordValue(entry.data);
  if (restType === "long") return booleanValue(data.longRestClears) || booleanValue(data.shortRestClears);
  return booleanValue(data.shortRestClears);
}

function actionItemForRoll(actor: Actor, items: Item[], rollId: string, prefixes: string[]): Item | undefined {
  return items
    .filter((item) => itemBelongsToActor(actor, item))
    .find((item) => prefixes.some((prefix) => rollId.startsWith(`${prefix}-${item.id}-`)));
}

function titleCaseWords(value: string): string {
  return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function normalizeImportConditions(value: unknown, lookup: (entryId: string) => RulesCompendiumEntry | undefined, warnings: string[]): string[] {
  const conditions: string[] = [];
  for (const id of normalizeImportIds(value)) {
    const entry = lookup(id);
    if (!entry || entry.type !== "condition") {
      warnings.push(`Unknown condition skipped: ${id}`);
      continue;
    }
    if (!conditions.includes(id)) conditions.push(id);
  }
  return conditions;
}

function normalizeImportItems(value: unknown, lookup: (entryId: string) => RulesCompendiumEntry | undefined, warnings: string[], conditions: string[]): CharacterTemplateItem[] {
  const items: CharacterTemplateItem[] = [];
  for (const selection of normalizeImportSelections(value)) {
    const entry = lookup(selection.entryId);
    if (!entry) {
      warnings.push(`Unknown compendium entry skipped: ${selection.entryId}`);
      continue;
    }
    if (entry.type === "condition") {
      if (!conditions.includes(entry.id)) conditions.push(entry.id);
      continue;
    }
    items.push(selection);
  }
  return items;
}

function normalizeImportIds(value: unknown): string[] {
  return normalizeImportSelections(value).map((selection) => selection.entryId);
}

function normalizeImportSelections(value: unknown): CharacterTemplateItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (typeof item === "string" && item.trim().length > 0) return [{ entryId: item.trim() }];
    const record = recordValue(item);
    const entryId = stringValue(record.entryId) ?? stringValue(record.id);
    if (!entryId) return [];
    return [{ entryId, quantity: Math.max(1, Math.floor(numericValue(record.quantity, 1))) }];
  });
}

function buildEncounterPlan(input: {
  systemId: string;
  partyRating: number;
  threats: EncounterThreat[];
  selections: EncounterThreatSelection[];
  difficultyBudgets?: EncounterPlan["difficultyBudgets"];
  difficultyForBudget?: (budget: number) => EncounterPlan["difficulty"];
  budgetLabel?: string;
}): EncounterPlan {
  const requested = input.selections.length > 0 ? input.selections : [{ id: input.threats[0]?.id ?? "", count: 1 }];
  const threats = requested.flatMap((selection) => {
    const threat = input.threats.find((item) => item.id === selection.id);
    if (!threat) return [];
    const count = Math.max(1, Math.floor(numericValue(selection.count, 1)));
    return [
      {
        id: threat.id,
        name: threat.name,
        role: threat.role,
        count,
        budgetEach: threat.budget,
        budgetTotal: threat.budget * count,
        challengeRating: threat.challengeRating,
        data: threat.data
      }
    ];
  });
  const threatBudget = threats.reduce((total, threat) => total + threat.budgetTotal, 0);
  const ratio = input.partyRating > 0 ? threatBudget / input.partyRating : 99;
  const difficulty = input.difficultyForBudget?.(threatBudget) ?? encounterDifficulty(ratio);
  const budgetLabel = input.budgetLabel ?? "budget";
  const budgetSummary = input.difficultyBudgets
    ? `${threatBudget}/${input.partyRating} ${budgetLabel}; easy ${input.difficultyBudgets.easy}, standard ${input.difficultyBudgets.standard}, hard ${input.difficultyBudgets.hard}`
    : `${threatBudget}/${input.partyRating} ${budgetLabel}`;
  return {
    systemId: input.systemId,
    partyRating: input.partyRating,
    threatBudget,
    difficulty,
    difficultyBudgets: input.difficultyBudgets,
    threats,
    summary: `${difficulty} encounter: ${threats.map((threat) => `${threat.count}x ${threat.name}`).join(", ") || "no threats"} (${budgetSummary})`
  };
}

function encounterDifficulty(ratio: number): EncounterPlan["difficulty"] {
  if (ratio <= 0.25) return "trivial";
  if (ratio <= 0.6) return "easy";
  if (ratio <= 1.1) return "standard";
  if (ratio <= 1.6) return "hard";
  return "deadly";
}
