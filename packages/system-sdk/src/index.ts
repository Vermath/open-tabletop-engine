import type { Actor, ActorCalculationExplanation, CalculationSource, CalculationTerm, Combat, CompendiumCatalogEntry, CompendiumProvenance, DiceRollTerm, Item, PermissionName, SystemCapability, SystemManifestData } from "@open-tabletop/api-contracts";
import type { Dnd5eSrdConcentrationCleanup, RulesResolutionActorUpdate } from "./dnd-resolution-types.js";
import { ownsConcentrationEffect } from "./dnd-concentration-effects.js";
import {
  defaultDnd5eSrdAttributes,
  dnd5eSrdAbilityKeys,
  dnd5eSrdSkills,
  dnd5eSrdSkillDefinition,
  dnd5eSrdSaveProficienciesForClass,
  dnd5eSrdSkillProficienciesForClass,
  dnd5eSrdSkillProficienciesFromExplicit,
  normalizeDnd5eSrdSkillId,
  type Dnd5eSrdSkill
} from "./dnd-check-proficiencies.js";
import { buildDnd5eSrdIndex, DND_5E_SRD_COMPENDIUM_PROVENANCE } from "./dnd-compendium-catalog.js";
import { dnd5eSrdAdventuringGearCompendiumEntries, dnd5eSrdMagicItemCompendiumEntries, dnd5eSrdToolCompendiumEntries } from "./dnd-equipment-catalog.js";
import { dnd5eAttackAmmunition, dnd5eGearStack, dnd5eGearUses, dnd5eInventoryApplyPatch, dnd5eInventoryItem, dnd5eInventoryMetadata } from "./dnd-inventory-commerce.js";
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
import { dnd5eSrdCurrentSpellGrant, dnd5eSrdPreparationClasses, dnd5eSrdRitualSource, dnd5eSrdWizardRitualSpellAvailable } from "./dnd-spell-preparation.js";
import type { Dnd5eSrdSpellClass } from "@open-tabletop/api-contracts";
import { applySmiteBonus, classActionProblem, classSpellActions, divineSmiteEffect } from "./dnd-class-actions.js";
import { dnd5eSrdCastingProblem, dnd5eSrdPactLevel, dnd5eSrdCastingRolls, dnd5eSrdWarlockPactMagicSlotLevel } from "./dnd-casting.js";
import { applyDnd5eSrdDeathSaveRoll, dnd5eSrdDeathSaveChatSuffix, type Dnd5eSrdDeathSaveSummary } from "./dnd-combat-progression.js";
import { dnd5eSrdActorClassLevels, dnd5eSrdCharacterLevel, dnd5eSrdClassLevel, type Dnd5eSrdClassLevel } from "./dnd-class-levels.js";
import { dnd5eSrdExactMonsterInitiativeBonus, dnd5eSrdExactMonsterSaveBonus, dnd5eSrdExactMonsterSkillBonus } from "./dnd-monster-core-rolls.js";
import { hasFightingStyle } from "./dnd-fighting-styles.js";
import { applyLightExtraAttack, applyDnd5eSrdSlotCast, applyDnd5eSrdStandardActionUse, dnd5eSrdTurnActionLedger, consumeDnd5eSrdContinuation, dnd5eSrdActionKind, grantDnd5eSrdActionSurge, grantDnd5eSrdContinuations, type Dnd5eSrdTurnActionLedger } from "./dnd-action-economy.js";
import { sneakAttackWeaponDamageType, dnd5eSrdResolvedAttacks, dnd5eSrdAttackSourceContinuation, dnd5eSrdContinuationGrantForRoll, dnd5eSrdContinuationTrigger, dnd5eSrdGuardedContinuation, type Dnd5eSrdContinuationRollMetadata, type Dnd5eSrdRollEffectKind } from "./dnd-action-continuations.js";
import { resolveDnd5eSrdTacticalMind, type Dnd5eSrdTacticalMindCheck, type Dnd5eSrdTacticalMindOutcome } from "./dnd-tactical-mind.js";
import { dnd5eSrdD20AutomationFromSources, dnd5eSrdFeatureAdvantageRoll, dnd5eSrdFormulaD20Mode, dnd5eSrdWeaponRollMode, type Dnd5eSrdD20Automation, type Dnd5eSrdWeaponTargeting } from "./dnd-roll-mode.js";
import { DND_5E_SRD_ARMOR_CLASS_INTENT_KEY, DND_5E_SRD_ARMOR_CLASS_REVIEW_KEY, classifyDnd5eSrdStoredArmorClass, dnd5eSrdArmorClassOverrideIntent, dnd5eSrdArmorClassReview, dnd5eSrdArmorClassSheetData } from "./dnd-armor-class-intent.js";
import { dnd5eSrdActiveRageEffect, dnd5eSrdRageActionBlock, dnd5eSrdRageDamageBonus, dnd5eSrdRageDamageBonusForRoll, dnd5eSrdRageFeatureRolls, dnd5eSrdRagePreflight, endDnd5eSrdRage, resolveDnd5eSrdRageLifecycle } from "./dnd-rage-lifecycle.js";
import { dnd5eSrdActorHasWeaponMastery, dnd5eSrdNickExtraAttackRequested, dnd5eSrdWeaponMasteryChoiceCount, dnd5eSrdWeaponMasteryPreflight, dnd5eSrdWeaponMasteryRollModeSources, dnd5eSrdWeaponMasterySpeedPenalty, resolveDnd5eSrdWeaponMastery, type Dnd5eSrdWeaponMasteryResolution, type Dnd5eSrdWeaponMasteryUse } from "./dnd-weapon-mastery.js";
import { createDnd5eSrdDerivedStats, dnd5eSrdStealthArmor } from "./dnd-derived-stats.js";
import { DND_5E_SRD_ABILITIES, DND_5E_SRD_STANDARD_ARRAY, dnd5eSrdValidateStandardArrayAssignment, previewDnd5eSrdStandardArrayAssignment, type Dnd5eSrdAbility } from "./dnd-standard-array.js";
import { characterScoreIssue, pointBuyCost, type CharacterScores, type CharacterPreviewDetails } from "@open-tabletop/api-contracts/character-scores";
import { dnd5eSrdSpellcastingClassProfile } from "./dnd-spell-grants.js";
import { classAbilityBoost, entryTraining, subclassHitPoints } from "./dnd-level-effects.js";
import { dnd5eSrdCustomAdvancementFeats } from "./dnd-homebrew-feats.js";
export { dnd5eSrdCustomAdvancementFeats } from "./dnd-homebrew-feats.js";
import {
  unmetClassRequirements, progressionBoost, type AdvancementTraining, type AdvancementTrainingSelection,
  type AdvancementCantrips, type CharacterProgression, type ProgressionClass, type ProgressionFeat, type ProgressionMilestone
} from "@open-tabletop/api-contracts/character-progression";
import {
  channelUsesByClass, defaultDnd5eSrdClassResources, dnd5eSrdClassResourcePlan,
  dnd5eSrdFavoredEnemyMax, dnd5eSrdLayOnHandsMax, dnd5eSrdMonkFocusMax,
  dnd5eSrdSorceryPointsMax, dnd5eSrdWildShapeMax, paladinChannelKey
} from "./dnd-progression-resources.js";
import { normalizeDnd5eSrdCharacterImportFields } from "./dnd-character-import.js";
import { dnd5eSrdManagedEndTurnRepeatSaveSchedule } from "./dnd-advanced-mechanics.js";
import { dnd5eSrdActorIsDead, dnd5eSrdExhaustionDeathData, normalizeConditionRecords, type NormalizedConditionRecord } from "./dnd-condition-lifecycle.js";
import * as dndRollIds from "./dnd-roll-identifiers.js";
import { dnd5eSrdSpellEntries } from "./dnd-spell-catalog.js";
import * as dndStaticContent from "./dnd-static-content.js";
import { dnd5eSrdShieldActive, dnd5eSrdWithShield } from "./dnd-shield.js";
export * from "./dnd-shield.js";
export { dnd5eSrdResolvedAttacks };
import { activeRuleModifiers, dndRuleDamageTypes as DND_5E_SRD_DAMAGE_TYPE_IDS } from "@open-tabletop/api-contracts/table-rules";
export { DND_5E_SRD_DAMAGE_TYPE_IDS };
export * from "./game-rules.js";
import { validateDeclarativeSystemManifest } from "./declarative-system.js";
export * from "./declarative-system.js";
export * from "./dnd-calculation-explanations.js";
export * from "./dnd-roll-identifiers.js";
export { dnd5eSrdCastingRequestError, dnd5eSrdPactLevel } from "./dnd-casting.js";
export { DND_5E_SRD_SYSTEM_ID, DND_5E_SRD_VERSION, dnd5eSrdXpThresholds, dnd5eSrdMulticlassPrerequisites, dnd5eSrdAbilityScoreImprovementLevels } from "./dnd-static-content.js";
export * from "./dnd-validation-preview.js";
export * from "./dnd-effect-lifecycle.js";
export * from "./dnd-custom-content.js";
import { dndHomebrewFeatureRolls } from "./dnd-homebrew.js";
import { dndHomebrewCastingAbility } from "./dnd-homebrew-equipment.js";
export * from "./dnd-homebrew-equipment.js";
export * from "./dnd-homebrew.js";
export * from "./dnd-monster-variants.js";
export * from "./dnd-inventory-commerce.js";
import { companionDescriptor } from "./dnd-companion-forms.js";
import { dndControlledCreatureActionHandoff as buildCreatureHandoff, type DndControlledCreatureActionHandoffInput } from "./dnd-controlled-creatures.js";
export * from "./dnd-controlled-creatures.js";

export function dndControlledCreatureActionHandoff(input: DndControlledCreatureActionHandoffInput) {
  return buildCreatureHandoff(input, (ability) => {
    const saveDc = dnd5eSrdSpellSaveDc(input.actor, ability);
    const gear = dnd5eSrdEquippedItemNumericBonus(input.actor, input.items, "spellAttackBonus");
    return { saveDc, attackBonus: saveDc - 8 + gear.total, proficiencyBonus: dnd5eSrdProficiencyBonus(input.actor) };
  });
}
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
export * from "./dnd-legendary-strikes.js";
export * from "./dnd-exploration-math.js";
export * from "./dnd-resolution-types.js";
export { migrateDnd5eSrdLegacyLegendaryActions } from "./dnd-monster-stat-blocks.js";
export { dnd5eSrdEncounterThreat, dnd5eSrdEncounterThreats, dnd5eSrdMonsterCatalog } from "./dnd-monster-catalog.js";
export { dnd5eSrdCompendiumProvenance } from "./dnd-compendium-catalog.js";
export type { Dnd5eSrdLegendaryActions, Dnd5eSrdMonsterAction, Dnd5eSrdMonsterStatBlock } from "./dnd-monster-stat-blocks.js";

const { DND_5E_SRD_DEATH_SAVE_ROLL_ID, DND_5E_SRD_CONCENTRATION_ROLL_ID, DND_5E_SRD_UNARMED_STRIKE_ROLL_ID, DND_5E_SRD_SECOND_WIND_ROLL_ID, DND_5E_SRD_ACTION_SURGE_ROLL_ID, DND_5E_SRD_TACTICAL_MIND_ROLL_ID, DND_5E_SRD_CHAMPION_CRITICAL_ROLL_ID, DND_5E_SRD_CHAMPION_REMARKABLE_ATHLETE_ROLL_ID, DND_5E_SRD_CHAMPION_HEROIC_WARRIOR_ROLL_ID, DND_5E_SRD_CHAMPION_SURVIVOR_ROLL_ID, DND_5E_SRD_RAGE_ROLL_ID, DND_5E_SRD_RAGE_DAMAGE_ROLL_ID, DND_5E_SRD_RECKLESS_ATTACK_ROLL_ID, DND_5E_SRD_BERSERKER_FRENZY_ROLL_ID, DND_5E_SRD_BERSERKER_MINDLESS_RAGE_ROLL_ID, DND_5E_SRD_BERSERKER_RETALIATION_ROLL_ID, DND_5E_SRD_BERSERKER_INTIMIDATING_PRESENCE_ROLL_ID, DND_5E_SRD_BARDIC_INSPIRATION_ROLL_ID, DND_5E_SRD_FONT_OF_INSPIRATION_ROLL_ID, DND_5E_SRD_LORE_CUTTING_WORDS_ROLL_ID, DND_5E_SRD_LORE_MAGICAL_DISCOVERIES_ROLL_ID, DND_5E_SRD_LORE_PEERLESS_SKILL_ROLL_ID, DND_5E_SRD_LAY_ON_HANDS_ROLL_ID, DND_5E_SRD_DIVINE_SMITE_ROLL_ID, DND_5E_SRD_FAITHFUL_STEED_ROLL_ID, DND_5E_SRD_DEVOTION_SACRED_WEAPON_ROLL_ID, DND_5E_SRD_DEVOTION_AURA_ROLL_ID, DND_5E_SRD_DEVOTION_SMITE_PROTECTION_ROLL_ID, DND_5E_SRD_DEVOTION_HOLY_NIMBUS_ROLL_ID, DND_5E_SRD_HUNTERS_MARK_DAMAGE_ROLL_ID, DND_5E_SRD_HUNTER_LORE_ROLL_ID, DND_5E_SRD_HUNTER_PREY_ROLL_ID, DND_5E_SRD_HUNTER_DEFENSIVE_TACTICS_ROLL_ID, DND_5E_SRD_HUNTER_SUPERIOR_PREY_ROLL_ID, DND_5E_SRD_HUNTER_SUPERIOR_DEFENSE_ROLL_ID, DND_5E_SRD_MARTIAL_ARTS_DAMAGE_ROLL_ID, DND_5E_SRD_FLURRY_OF_BLOWS_ROLL_ID, DND_5E_SRD_PATIENT_DEFENSE_ROLL_ID, DND_5E_SRD_STEP_OF_THE_WIND_ROLL_ID, DND_5E_SRD_UNCANNY_METABOLISM_ROLL_ID, DND_5E_SRD_DEFLECT_ATTACKS_DAMAGE_ROLL_ID, DND_5E_SRD_STUNNING_STRIKE_ROLL_ID, DND_5E_SRD_OPEN_HAND_TECHNIQUE_ROLL_ID, DND_5E_SRD_OPEN_HAND_WHOLENESS_ROLL_ID, DND_5E_SRD_OPEN_HAND_FLEET_STEP_ROLL_ID, DND_5E_SRD_OPEN_HAND_QUIVERING_PALM_ROLL_ID, DND_5E_SRD_INNATE_SORCERY_ROLL_ID, DND_5E_SRD_CONVERT_SPELL_SLOT_ROLL_ID, DND_5E_SRD_CREATE_SPELL_SLOT_ROLL_ID, DND_5E_SRD_METAMAGIC_EMPOWERED_ROLL_ID, DND_5E_SRD_METAMAGIC_QUICKENED_ROLL_ID, DND_5E_SRD_DRACONIC_RESILIENCE_ROLL_ID, DND_5E_SRD_DRACONIC_ELEMENTAL_AFFINITY_ROLL_ID, DND_5E_SRD_DRACONIC_WINGS_ROLL_ID, DND_5E_SRD_DRACONIC_COMPANION_ROLL_ID, DND_5E_SRD_EVOKER_POTENT_CANTRIP_ROLL_ID, DND_5E_SRD_EVOKER_SCULPT_SPELLS_ROLL_ID, DND_5E_SRD_EVOKER_EMPOWERED_EVOCATION_ROLL_ID, DND_5E_SRD_EVOKER_OVERCHANNEL_ROLL_ID, DND_5E_SRD_ELDRITCH_INVOCATIONS_ROLL_ID, DND_5E_SRD_MAGICAL_CUNNING_ROLL_ID, DND_5E_SRD_FIEND_DARK_BLESSING_ROLL_ID, DND_5E_SRD_FIEND_DARK_LUCK_ROLL_ID, DND_5E_SRD_FIEND_RESILIENCE_ROLL_ID, DND_5E_SRD_FIEND_HURL_THROUGH_HELL_ROLL_ID, DND_5E_SRD_WILD_SHAPE_ROLL_ID, DND_5E_SRD_WILD_COMPANION_ROLL_ID, DND_5E_SRD_WILD_RESURGENCE_WILD_SHAPE_ROLL_ID, DND_5E_SRD_WILD_RESURGENCE_SPELL_SLOT_ROLL_ID, DND_5E_SRD_MOON_CIRCLE_FORMS_ROLL_ID, DND_5E_SRD_MOON_IMPROVED_CIRCLE_FORMS_ROLL_ID, DND_5E_SRD_MOON_MOONLIGHT_STEP_ROLL_ID, DND_5E_SRD_MOON_LUNAR_FORM_ROLL_ID, DND_5E_SRD_DIVINE_SPARK_HEALING_ROLL_ID, DND_5E_SRD_DIVINE_SPARK_DAMAGE_ROLL_ID, DND_5E_SRD_TURN_UNDEAD_ROLL_ID, DND_5E_SRD_SEAR_UNDEAD_DAMAGE_ROLL_ID, DND_5E_SRD_LIFE_DISCIPLE_ROLL_ID, DND_5E_SRD_LIFE_PRESERVE_LIFE_ROLL_ID, DND_5E_SRD_LIFE_BLESSED_HEALER_ROLL_ID, DND_5E_SRD_LIFE_SUPREME_HEALING_ROLL_ID, DND_5E_SRD_SNEAK_ATTACK_DAMAGE_ROLL_ID, DND_5E_SRD_CUNNING_STRIKE_ROLL_ID, DND_5E_SRD_THIEF_FAST_HANDS_ROLL_ID, DND_5E_SRD_THIEF_SECOND_STORY_WORK_ROLL_ID, DND_5E_SRD_THIEF_SUPREME_SNEAK_ROLL_ID, DND_5E_SRD_THIEF_USE_MAGIC_DEVICE_ROLL_ID, DND_5E_SRD_THIEF_REFLEXES_ROLL_ID, DND_5E_SRD_DRAGONBORN_BREATH_WEAPON_ROLL_ID, DND_5E_SRD_DRACONIC_FLIGHT_ROLL_ID, DND_5E_SRD_DWARF_STONECUNNING_ROLL_ID, DND_5E_SRD_GOLIATH_GIANT_ANCESTRY_ROLL_ID, DND_5E_SRD_GOLIATH_LARGE_FORM_ROLL_ID, DND_5E_SRD_HUMAN_RESOURCEFUL_ROLL_ID, DND_5E_SRD_HUMAN_SKILLFUL_ROLL_ID, DND_5E_SRD_HUMAN_VERSATILE_ROLL_ID, DND_5E_SRD_ELF_ELVEN_LINEAGE_ROLL_ID, DND_5E_SRD_ELF_FEY_ANCESTRY_ROLL_ID, DND_5E_SRD_ELF_TRANCE_ROLL_ID, DND_5E_SRD_GNOME_GNOMISH_CUNNING_ROLL_ID, DND_5E_SRD_GNOME_LINEAGE_ROLL_ID, DND_5E_SRD_HALFLING_LUCK_ROLL_ID, DND_5E_SRD_HALFLING_BRAVE_ROLL_ID, DND_5E_SRD_HALFLING_NIMBLENESS_ROLL_ID, DND_5E_SRD_HALFLING_NATURALLY_STEALTHY_ROLL_ID, DND_5E_SRD_TIEFLING_FIENDISH_LEGACY_ROLL_ID, DND_5E_SRD_TIEFLING_OTHERWORLDLY_PRESENCE_ROLL_ID, DND_5E_SRD_ORC_ADRENALINE_RUSH_ROLL_ID, DND_5E_SRD_ORC_RELENTLESS_ENDURANCE_ROLL_ID } = dndRollIds;
const { DND_5E_SRD_RAGE_EXTEND_ROLL_ID, DND_5E_SRD_RAGE_END_ROLL_ID } = dndRollIds;
const { DND_5E_SRD_SYSTEM_ID, DND_5E_SRD_VERSION, DND_5E_SRD_CANTRIP_D10_SCALING, dnd5eSrdXpThresholds, dnd5eSrdFullCasterClasses, dnd5eSrdHalfCasterClasses, dnd5eSrdMulticlassPrerequisites, dnd5eSrdMulticlassSlotTable, dnd5eSrdAbilityScoreImprovementLevels, DND_5E_SRD_CONDITION_ENTRIES, DND_5E_SRD_LEVEL_ONE_SPELL_CLASS_OVERRIDES, DND_5E_SRD_ENCOUNTER_XP_BUDGETS_BY_LEVEL } = dndStaticContent;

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

export interface Dnd5eSrdCharacterOriginOptions extends Omit<CharacterScores, "standardArrayAssignment"> {
  backgroundId?: string;
  speciesId?: string;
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
    details: CharacterPreviewDetails;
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

export interface Dnd5eSrdAdvancementChoices extends AdvancementTrainingSelection {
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
  /** Party rests require a personal opt-in. Existing individual rests retain their default. */
  sorcerousRestoration?: boolean;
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
  weaponTargeting?: Dnd5eSrdWeaponTargeting;
  saveOutcome?: RulesSaveOutcome;
  rollTotal?: number;
  /** Server-rolled faces, before any Fighting Style adjustment. */
  rollTerms?: readonly DiceRollTerm[];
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
  lightExtraAttack?: boolean;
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
  /** Pass the actor's items to reject a second copy of an attuned catalog item. */
  items?: readonly Item[];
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
  spellClasses?: Dnd5eSrdSpellClass[];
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
  return items.filter((item) => itemBelongsToActor(actor, item)).flatMap((item) => genericFantasyItemActionRolls(actor, item));
}

function genericFantasyItemActionRolls(actor: Actor, item: Item): QuickRoll[] {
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
  const saves = savingThrowInputs(actor, items);
  const skills = skillCheckInputs(actor, items);
  return [
    ...abilities.map((ability) => dnd5eSrdAbilityCheck(actor, ability)),
    ...abilities.map((ability) => savingThrowDetails(actor, ability, saves).roll),
    dnd5eSrdInitiativeRoll(actor),
    ...dnd5eSrdCoreCombatRolls(actor, items),
    ...dnd5eSrdSkills().map((skill) => skillCheckDetails(actor, skill, skills).roll),
    ...additionalActionRolls(actor, items)
  ];
}

function additionalActionRolls(actor: Actor, items: Item[]): QuickRoll[] {
  if (actor.data.familiarCannotAttack === true) return [];
  return [
    ...dnd5eSrdToolProficiencies(actor, "toolProficiencies").map((toolId) => dnd5eSrdToolCheck(actor, toolId)),
    ...dnd5eSrdClassFeatureRolls(actor),
    ...dnd5eSrdSpeciesTraitRolls(actor),
    ...dndHomebrewFeatureRolls(actor),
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
  const criticalMinimum = dnd5eSrdChampionCriticalMinimumD20(actor);
  if (criticalMinimum < 20) {
    rolls.push({
      id: DND_5E_SRD_CHAMPION_CRITICAL_ROLL_ID,
      label: dnd5eSrdChampionCriticalLabel(criticalMinimum),
      formula: "0",
      metadata: dnd5eSrdChampionCriticalMetadata(criticalMinimum)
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
      metadata: { resource: "faithfulSteed", action: "Magic", spell: "Find Steed", freeCasting: true, recovery: "long", slotLevel: 2, controlledCreature: { profile: "faithful-steed", kind: "persistent_companion", duration: { mode: "persistent" }, concentration: false, initiative: { mode: "shared" }, command: { required: false, action: "none" }, actor: { name: "Otherworldly Steed", type: "celestial", hp: { base: 5, perSlotAbove: 10, baseSlotLevel: 0 } } } }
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
      metadata: { spell: "Find Familiar", action: "Magic", cost: ["spell slot", "Wild Shape"], resource: "wildShape", familiarType: "Fey", duration: "until Long Rest", materialComponents: false, controlledCreature: { profile: "wild-companion", kind: "summon", duration: { mode: "until_dismissed" }, concentration: false, initiative: { mode: "independent" }, command: { required: false, action: "none" }, actor: { name: "Familiar", type: "fey", hp: { current: 1, max: 1 } } } }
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
    const saveDc = dnd5eSrdSpellSaveDc(actor, "wisdom");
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

// Scope actor-only rules to this action list. A later edit to the actor or inventory
// must take effect on the very next call, even if the objects kept their identity.
function dnd5eSrdActionContext(actor: Actor, items: Item[]) {
  let proficiencies: Set<string> | undefined;
  return {
    attacksPerAction: dnd5eSrdAttacksPerAction(actor),
    proficiencyBonus: dnd5eSrdProficiencyBonus(actor),
    martialArtsDie: dnd5eSrdHasMartialArts(actor) ? dnd5eSrdMartialArtsDie(actor) : undefined,
    rage: dnd5eSrdActiveRageEffect(actor),
    sneakAttack: dnd5eSrdHasSneakAttack(actor),
    criticalMinimum: dnd5eSrdChampionCriticalMinimumD20(actor),
    conditionRoll: dnd5eSrdD20Automation(actor, "attack-roll"),
    weaponProficiencies: () => (proficiencies ??= dnd5eSrdExplicitWeaponProficiencies(actor, items))
  };
}

type Dnd5eSrdActionContext = ReturnType<typeof dnd5eSrdActionContext>;

export function dnd5eSrdActionRolls(actor: Actor, items: Item[] = []): QuickRoll[] {
  return dnd5eSrdItemActionRolls(actor, dnd5eSrdActionAvailableItems(actor, items));
}

function dnd5eSrdItemActionRolls(actor: Actor, actionItems: Item[], sources = actionItems, omitPositiveModifier = false): QuickRoll[] {
  if (!sources.length) return [];
  const context = dnd5eSrdActionContext(actor, actionItems);
  let spellAttackBonus: ReturnType<typeof dnd5eSrdEquippedItemNumericBonus> | undefined;
  // Preserve sheet order across all items: attacks, then effects, then damage and healing.
  const attacks: QuickRoll[] = [];
  const effects: QuickRoll[] = [];
  const actions: QuickRoll[] = [];
  for (const item of sources) {
    const data = recordValue(item.data);
    const spell = item.type === "spell";
    const weapon = !spell && dnd5eSrdIsWeaponData(data);
    const monkWeapon = Boolean(weapon && context.martialArtsDie && dnd5eSrdIsMonkWeapon(data));
    const ability = weapon ? dnd5eSrdWeaponAttackAbility(actor, data, monkWeapon) : undefined;
    if (spell && booleanValue(data.spellAttack)) {
      spellAttackBonus ??= dnd5eSrdEquippedItemNumericBonus(actor, actionItems, "spellAttackBonus");
      attacks.push(dnd5eSrdSpellAttackRoll(actor, item, data, context, spellAttackBonus));
    } else if (ability && stringValue(data.damage)) {
      attacks.push(dnd5eSrdWeaponAttackRoll(actor, item, data, context, monkWeapon, ability));
    }
    if ((spell || item.type === "item") && (dnd5eSrdHasEffectRollData(data) || (spell && dnd5eSrdRitualSource(actor, item)))) {
      effects.push(dnd5eSrdEffectRoll(actor, item, data));
    }

    const rageDamageBonus = context.rage && ability === "strength" ? context.rage.damageBonus : 0;
    // Each roll and its metadata are fresh. Enrich them before exposing the list.
    for (const roll of genericFantasyItemActionRolls(actor, item)) {
      applyDnd5eSrdActionMetadata(actor, item, roll);
      const metadata = roll.metadata;
      const role = metadata?.continuation?.role;
      if (!spell && metadata?.effectKind === "damage" && (role === "primary" || role === "versatile")) {
        // Use the same ability as the attack. The Light exception applies to
        // the ability alone, never to an item's bonus or an active Rage.
        if (ability && (monkWeapon || ability !== data.ability || omitPositiveModifier)) {
          const damage = stringValue(role === "versatile" ? data.versatileDamage : data.damage);
          if (damage && stringValue(data.ability)) {
            const die = monkWeapon ? dnd5eSrdLargerDamageDie(damage, "1" + context.martialArtsDie) : damage;
            const modifier = genericFantasyAttributeModifier(actor, ability);
            const bonus = (omitPositiveModifier ? Math.min(modifier, 0) : modifier) + numericValue(data.damageBonus, 0);
            roll.formula = omitPositiveModifier && !bonus ? die : appendFormulaBonus(die, bonus);
            metadata.ability = ability;
            if (monkWeapon) metadata.martialArts = { die: context.martialArtsDie, dexterousAttacks: true };
          }
        }
        if (rageDamageBonus > 0) {
          roll.formula = appendFormulaBonus(roll.formula, rageDamageBonus);
          metadata.rageDamageBonus = rageDamageBonus;
          metadata.rageSource = "Rage";
        }
        if (weapon && context.attacksPerAction > 1) {
          metadata.attacksPerAction = context.attacksPerAction;
          metadata.feature = "Extra Attack";
        }
      }
      actions.push(roll);
    }
  }
  return [...attacks, ...effects, ...actions];
}

function applyDnd5eSrdActionMetadata(actor: Actor, item: Item, roll: QuickRoll): void {
  const metadata = recordValue(roll.metadata);
  if (metadata.sourceItemId !== item.id || metadata.sourceItemType !== item.type) return;
  const data = recordValue(item.data);
  const continuation = recordValue(metadata.continuation);
  const effectKind = stringValue(metadata.effectKind);
  const isSecondaryDamage = continuation.role === "secondary";
  const isDamage = effectKind === "damage";
  const isHealing = effectKind === "healing";
  const pairedAttackDamage = isDamage
    && ((item.type !== "spell" && dnd5eSrdIsWeaponData(data) && Boolean(stringValue(data.damage))) || (item.type === "spell" && booleanValue(data.spellAttack)));
  let hasResolutionMetadata = false;
  if (isDamage) {
    if (isSecondaryDamage || pairedAttackDamage) {
      metadata.activation = isSecondaryDamage ? "follow-up" : "on-hit";
      continuation.activation = metadata.activation;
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
  if (isDamage && !isSecondaryDamage && item.type === "spell" && data.compendiumId === "divine-smite") {
    Object.assign(metadata, divineSmiteEffect());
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
}

function dnd5eSrdActionAvailableItems(actor: Actor, items: Item[]): Item[] {
  const level = dnd5eSrdCharacterLevel(actor);
  const attunement = dnd5eSrdAttunementStateForData(actor.data);
  const available: Item[] = [];
  for (const candidate of items) {
    if (!itemBelongsToActor(actor, candidate) || candidate.campaignId !== actor.campaignId || candidate.systemId !== actor.systemId) continue;
    const item = dnd5eSrdCurrentSpellGrant(actor, candidate);
    if (dnd5eInventoryItem(item) && dnd5eInventoryMetadata(item).quantity === 0) continue;
    if (dnd5eSrdItemRequiresAttunement(item) && !attunement.activeAttunedItemIds.includes(item.id)) continue;
    const data = recordValue(item.data);
    if (item.type === "spell" && data.prepared === false && !dnd5eSrdWizardRitualSpellAvailable(actor, item)) continue;
    const minimumCharacterLevel = numericValue(data.minimumCharacterLevel, Number.NaN);
    if (!Number.isFinite(minimumCharacterLevel) || level >= minimumCharacterLevel) available.push(item);
  }
  return available;
}

function dnd5eSrdAttackConditionMetadata(roll: Dnd5eSrdD20Automation) {
  if (!roll.metadata) return;
  // Source lists belong to each editable result, even when conditions are shared.
  const metadata = { ...roll.metadata };
  for (const key in metadata) {
    const value = metadata[key];
    if (Array.isArray(value)) metadata[key] = [...value];
  }
  return metadata;
}

function dnd5eSrdWeaponAttackRoll(actor: Actor, item: Item, data: Record<string, unknown>, context: Dnd5eSrdActionContext, monkWeapon: boolean, ability: string): QuickRoll {
  const { conditionRoll, attacksPerAction, criticalMinimum } = context;
  const abilityBonus = genericFantasyAttributeModifier(actor, ability);
  const proficiencyMultiplier = dnd5eSrdWeaponProficiencyMultiplier(actor, context.weaponProficiencies, data);
  const proficiencyBonus = context.proficiencyBonus * proficiencyMultiplier;
  const itemBonus = numericValue(data.attackBonus, 0);
  const sourceTags = ["deals-damage", ...(monkWeapon ? ["monk-weapon"] : []), ...(ability === "strength" && context.rage ? ["rage-active"] : [])];
  const metadata: Record<string, unknown> = {
    ...dnd5eSrdAttackConditionMetadata(conditionRoll),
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
  if (context.sneakAttack && sneakAttackWeaponDamageType(item)) metadata.sneakAttackWeapon = true;
  if (weaponKind) metadata.weaponKind = weaponKind;
  if (weaponCategory) metadata.weaponCategory = weaponCategory;
  if (range) metadata.range = range;
  if (mastery && dnd5eSrdActorHasWeaponMastery(actor, item, data)) metadata.mastery = mastery;
  if (itemBonus !== 0) metadata.itemBonus = itemBonus;
  if (criticalMinimum < 20) {
    const championCritical = dnd5eSrdChampionCriticalMetadata(criticalMinimum);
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

function dnd5eSrdSpellAttackRoll(actor: Actor, item: Item, data: Record<string, unknown>, context: Dnd5eSrdActionContext, equippedBonus: ReturnType<typeof dnd5eSrdEquippedItemNumericBonus>): QuickRoll {
  const className = stringValue(actor.data.class) || "Fighter";
  const ability = stringValue(data.spellcastingAbility) || dndHomebrewCastingAbility(actor, className) || dnd5eSrdPrimaryAbility(className);
  const { conditionRoll, proficiencyBonus } = context;
  const abilityBonus = genericFantasyAttributeModifier(actor, ability);
  const directBonus = numericValue(data.spellAttackBonus, 0);
  const itemBonus = equippedBonus.total + directBonus;
  const metadata: Record<string, unknown> = {
    ...dnd5eSrdAttackConditionMetadata(conditionRoll),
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

function dnd5eSrdHasEffectRollData(data: Record<string, unknown>): boolean {
  if (stringValue(data.damageFormula) || stringValue(data.healingFormula)) return false;
  return Boolean(
    Object.keys(recordValue(data.controlledCreature)).length > 0 || companionDescriptor(data) ||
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
  const controlledCreature = recordValue(data.controlledCreature ?? companionDescriptor(data));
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
      if (actor.data.dnd5eCompanion && action.damageType) metadata.damageType = action.damageType;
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

function dnd5eSrdD20Automation(actor: Actor, context: Dnd5eSrdD20Context, ability?: string, featureAdvantageSources: string[] = [], equipmentDisadvantageSources?: string[]): Dnd5eSrdD20Automation {
  const conditions = normalizeConditionRecords(actor.data.conditions);
  const effects = dnd5eSrdConditionEffects(conditions);
  const conditionAdvantageSources = dnd5eSrdD20RollModeSources(effects, context, ability, "advantage");
  const conditionDisadvantageSources = dnd5eSrdD20RollModeSources(effects, context, ability, "disadvantage");
  const rollKind = context === "attack-roll" ? "attack" : context === "saving-throw" ? "save" : "check";
  for (const modifier of activeRuleModifiers(actor.data)) {
    if ("roll" in modifier && modifier.roll === rollKind) {
      (modifier.kind === "advantage" ? conditionAdvantageSources : conditionDisadvantageSources).push("table-rule");
    }
  }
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
    equipmentDisadvantageSources,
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
  return initiativeDetails(actor).roll;
}

function initiativeDetails(actor: Actor) {
  const conditionRoll = dnd5eSrdD20Automation(actor, "initiative", "dexterity");
  const remarkableAthlete = dnd5eSrdHasChampionRemarkableAthlete(actor) ? dnd5eSrdFeatureAdvantageRoll(conditionRoll, "Remarkable Athlete") : conditionRoll;
  const statBlockBonus = dnd5eSrdExactMonsterInitiativeBonus(actor);
  const baseBonus = statBlockBonus ?? genericFantasyAttributeModifier(actor, "dexterity");
  const metadata = remarkableAthlete.metadata || statBlockBonus !== undefined
    ? { ...remarkableAthlete.metadata, ...(statBlockBonus !== undefined ? { statBlockBonus, bonusSource: "monsterStatBlock" } : {}) }
    : undefined;
  const roll: QuickRoll = {
    id: "initiative",
    label: "Initiative",
    formula: `${remarkableAthlete.d20}${formatSignedNumber(baseBonus + remarkableAthlete.modifier)}`,
    ...(metadata ? { metadata } : {})
  };
  return { roll, statBlockBonus, automation: remarkableAthlete };
}

function dnd5eSrdSaveFeatureAdvantageSources(actor: Actor, ability: string): string[] {
  const dangerSense = ability === "dexterity" && dnd5eSrdHasDangerSense(actor) && !dnd5eSrdConditionEffects(normalizeConditionRecords(actor.data.conditions)).some((effect) => effect.id === "incapacitated");
  const gnomishCunning = ["intelligence", "wisdom", "charisma"].includes(ability) && dnd5eSrdHasGnomeGnomishCunning(actor);
  const rage = ability === "strength" && Boolean(dnd5eSrdActiveRageEffect(actor));
  return [...(dangerSense ? ["Danger Sense"] : []), ...(gnomishCunning ? ["Gnomish Cunning"] : []), ...(rage ? ["Rage"] : [])];
}

export function dnd5eSrdSavingThrow(actor: Actor, ability: string, items: Item[] = []): QuickRoll {
  return savingThrowDetails(actor, ability, savingThrowInputs(actor, items)).roll;
}

function savingThrowInputs(actor: Actor, items: Item[]) {
  return {
    proficiency: dnd5eSrdProficiencyBonus(actor),
    saves: dnd5eSrdSaveProficiencies(actor),
    itemBonus: dnd5eSrdEquippedItemNumericBonus(actor, items, "savingThrowBonus"),
    blessed: dnd5eSrdActorConditions(actor).some((condition) => condition.id === "blessed")
  };
}

function savingThrowDetails(actor: Actor, ability: string, inputs: ReturnType<typeof savingThrowInputs>) {
  const abilityBonus = genericFantasyAttributeModifier(actor, ability);
  const saveProficiency = inputs.saves.includes(ability) ? inputs.proficiency : 0;
  const statBlockBonus = dnd5eSrdExactMonsterSaveBonus(actor, ability);
  const baseBonus = statBlockBonus ?? abilityBonus + saveProficiency;
  const itemBonus = inputs.itemBonus.total;
  const bonus = inputs.blessed ? "+1d4" : "";
  const label = `${ability.charAt(0).toUpperCase()}${ability.slice(1)} Save`;
  const conditionRoll = dnd5eSrdD20Automation(actor, "saving-throw", ability, dnd5eSrdSaveFeatureAdvantageSources(actor, ability));
  const dangerSense = conditionRoll.advantageSources.includes("Danger Sense");
  const gnomishCunning = conditionRoll.advantageSources.includes("Gnomish Cunning");
  const metadata = conditionRoll.metadata || itemBonus !== 0 || statBlockBonus !== undefined
    ? { ...conditionRoll.metadata, ...(dangerSense ? { exceptConditions: ["Incapacitated"] } : {}), ...(gnomishCunning ? { savingThrows: ["intelligence", "wisdom", "charisma"] } : {}), ...(itemBonus !== 0 ? { itemBonus } : {}), ...(statBlockBonus !== undefined ? { statBlockBonus, bonusSource: "monsterStatBlock" } : {}) }
    : undefined;
  const roll: QuickRoll = {
    id: `save-${ability}`,
    label,
    formula: conditionRoll.automaticFailure ? "0" : `${conditionRoll.d20}${formatSignedNumber(baseBonus + itemBonus + conditionRoll.modifier)}${bonus}`,
    ...(metadata ? { metadata } : {})
  };
  return { roll, automation: conditionRoll, abilityBonus, saveProficiency, statBlockBonus };
}

export function dnd5eSrdSkillCheck(actor: Actor, skillId: string, items: Item[] = []): QuickRoll {
  return skillCheckDetails(actor, dnd5eSrdSkillDefinition(skillId), skillCheckInputs(actor, items)).roll;
}

export function dnd5eSrdPerception(actor: Actor) {
  const { roll, numericModifier, automation } = skillCheckDetails(actor, dnd5eSrdSkillDefinition("perception"), skillCheckInputs(actor));
  const base = 10 + numericModifier;
  const adjustment = automation.d20Mode === "normal" ? 0 : automation.d20Mode === "advantage" ? 5 : -5;
  return { roll, base, adjustment, passive: base + adjustment };
}

function skillCheckInputs(actor: Actor, items: Item[] = []) {
  const proficiency = dnd5eSrdProficiencyBonus(actor);
  return {
    proficiency,
    stealthArmor: dnd5eSrdStealthArmor(actor, items),
    trained: dnd5eSrdSkillProficienciesForClass(stringValue(actor.data.class), actor.data.skillProficiencies),
    expertise: dnd5eSrdSkillProficienciesFromExplicit(actor.data.skillExpertise),
    jackOfAllTrades: dnd5eSrdHasJackOfAllTrades(actor) ? Math.floor(proficiency / 2) : 0
  };
}

function skillCheckDetails(actor: Actor, skill: Dnd5eSrdSkill, inputs: ReturnType<typeof skillCheckInputs>) {
  const abilityBonus = genericFantasyAttributeModifier(actor, skill.ability);
  const proficiencyMultiplier = inputs.expertise.includes(skill.id) ? 2 : inputs.trained.includes(skill.id) ? 1 : 0;
  const proficiencyContribution = proficiencyMultiplier * inputs.proficiency;
  const statBlockBonus = dnd5eSrdExactMonsterSkillBonus(actor, skill.id);
  const jackOfAllTradesBonus = statBlockBonus === undefined && proficiencyMultiplier === 0 ? inputs.jackOfAllTrades : 0;
  const baseBonus = statBlockBonus ?? abilityBonus + proficiencyContribution + jackOfAllTradesBonus;
  const conditionRoll = dnd5eSrdD20Automation(actor, "skill-check", skill.ability,
    skill.ability === "strength" && dnd5eSrdActiveRageEffect(actor) ? ["Rage"] : [],
    skill.id === "stealth" && inputs.stealthArmor ? ["Equipped armor"] : undefined);
  const skillRoll = skill.id === "athletics" && dnd5eSrdHasChampionRemarkableAthlete(actor) ? dnd5eSrdFeatureAdvantageRoll(conditionRoll, "Remarkable Athlete") : conditionRoll;
  const metadata = skillRoll.metadata || jackOfAllTradesBonus > 0 || statBlockBonus !== undefined
    ? { ...skillRoll.metadata, ...(jackOfAllTradesBonus > 0 ? { feature: "Jack of All Trades", bonus: jackOfAllTradesBonus } : {}), ...(statBlockBonus !== undefined ? { statBlockBonus, bonusSource: "monsterStatBlock" } : {}) }
    : undefined;
  const numericModifier = baseBonus + skillRoll.modifier;
  const roll: QuickRoll = {
    id: `skill-${skill.id}`,
    label: `${skill.label} Check`,
    formula: `${skillRoll.d20}${formatSignedNumber(numericModifier)}`,
    ...(metadata ? { metadata } : {})
  };
  return {
    roll, abilityBonus, proficiencyMultiplier, proficiencyContribution, statBlockBonus, numericModifier,
    automation: skillRoll, jackOfAllTrades: jackOfAllTradesBonus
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

/** The sheet's Unarmed Strike is the damage step. An opportunity also
 * needs a d20 against AC before that damage can be applied. */
export function dnd5eSrdUnarmedOpportunity(actor: Actor, items: Item[]) {
  const martialArts = dnd5eSrdHasMartialArts(actor) && !items.some(({ data }) =>
    data.equipped && (data.armorCategory || data.equipmentCategory === "armor" || data.shield ||
      (dnd5eSrdIsWeaponData(data) && !dnd5eSrdIsMonkWeapon(data))));
  const strength = genericFantasyAttributeModifier(actor, "strength");
  const dexterity = genericFantasyAttributeModifier(actor, "dexterity");
  const ability = martialArts && dexterity > strength ? "dexterity" : "strength";
  const modifier = ability === "dexterity" ? dexterity : strength;
  const d20 = dnd5eSrdD20Automation(actor, "attack-roll");
  const attack: QuickRoll = {
    id: "unarmed-opportunity-attack", label: "Unarmed Strike",
    formula: d20.d20 + formatSignedNumber(modifier + dnd5eSrdProficiencyBonus(actor) + d20.modifier),
    metadata: { ...d20.metadata, attackType: "unarmed", ability, effectKind: "attack", action: "reaction" },
  };
  const rage = ability === "strength" ? dnd5eSrdRageDamageBonusForRoll(actor, [], DND_5E_SRD_UNARMED_STRIKE_ROLL_ID) : 0;
  const damage = martialArts ? appendFormulaBonus("1" + dnd5eSrdMartialArtsDie(actor), modifier + rage) : dnd5eSrdUnarmedStrike(actor).formula;
  return { attack, damage };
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
  return [dnd5eSrdDeathSavingThrow(actor), dnd5eSrdConcentrationCheck(actor, undefined, items), ...(actor.data.familiarCannotAttack === true ? [] : [dnd5eSrdUnarmedStrike(actor)])];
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
    const current = Math.max(0, Math.min(entry.level, numericValue(stored.find((pool) => pool.className.toLowerCase() === entry.className.toLowerCase())?.current, entry.level)));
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
  if (!Array.isArray(actor.data.dnd5eCustomClasses)) return;
  const normalized = selection.trim().toLowerCase();
  if (dnd5eSrdStandardClassNames.some((name) => name.toLowerCase() === normalized)) return;
  for (const entry of dnd5eSrdCustomCatalogEntries(actor, "dnd5eCustomClasses", "class")) {
    const id = stringValue(entry.id);
    const name = stringValue(entry.name);
    if (!id || !name || (id.toLowerCase() !== normalized && name.toLowerCase() !== normalized)) continue;
    if (dnd5eSrdStandardClassNames.some((standard) => standard.toLowerCase() === name.toLowerCase())) continue;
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
      featLevels: dnd5eSrdXpThresholds.map((_, index) => index + 1).filter((level) => dnd5eSrdFeatGrantAtClassLevel(standard, level)),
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

/** The same class set is used for progression forecasts and actionable choices. */
export function dnd5eSrdClassProfilesForActor(actor: Actor): Dnd5eSrdClassAdvancementProfile[] {
  const profiles = dnd5eSrdStandardClassNames.map((name) => dnd5eSrdClassAdvancementProfile(actor, name)!);
  const occupied = new Set(profiles.map((profile) => profile.id));
  for (const entry of dnd5eSrdCustomCatalogEntries(actor, "dnd5eCustomClasses", "class")) {
    const name = stringValue(entry.name);
    const profile = name && dnd5eSrdCustomClassProfile(actor, name);
    if (!profile || occupied.has(profile.name.toLowerCase()) || occupied.has(profile.id.toLowerCase())) continue;
    occupied.add(profile.name.toLowerCase());
    occupied.add(profile.id.toLowerCase());
    profiles.push(profile);
  }
  return profiles;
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
  // Keep a pinned campaign option from shadowing a standard id or name,
  // including in profiles that predate the catalog validation.
  const names = new Set<string>();
  return [...standard, ...custom].filter((option) => {
    const id = option.id.toLowerCase();
    const name = option.name.toLowerCase();
    if (names.has(id) || names.has(name)) return false;
    names.add(id);
    names.add(name);
    return true;
  }).sort((left, right) => left.name.localeCompare(right.name));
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
  const profile = dnd5eSrdClassAdvancementProfile(actor, className);
  if (!profile?.multiclassPrerequisites.length) {
    return { eligible: false, requirement: profile ? "Authored multiclass prerequisites" : "Unknown class", missing: [className] };
  }
  const attributes = recordValue(actor.data.attributes);
  const checks = profile.multiclassPrerequisites;
  const scores = Object.fromEntries(checks.map(({ ability }) => [ability, numericValue(attributes[ability], 10)]));
  const missing = unmetClassRequirements(profile, scores).map(({ ability }) => titleCaseWords(ability));
  const joiner = profile.multiclassPrerequisiteMode === "any" ? " or " : " and ";
  const requirement = checks.map(({ ability, minimum }) => `${titleCaseWords(ability)} ${minimum}`).join(joiner);
  return { eligible: missing.length === 0, requirement, missing };
}

export function dnd5eSrdCanMulticlassInto(actor: Actor, targetClassName: string): { eligible: boolean; reasons: string[] } {
  const classes = dnd5eSrdActorClassLevels(actor);
  if (classes.reduce((total, entry) => total + entry.level, 0) >= 20) return { eligible: false, reasons: ["Cannot advance beyond total level 20"] };
  const targetName = dnd5eSrdClassAdvancementProfile(actor, targetClassName)?.name;
  // Prerequisites apply when entering a new class, never to another level in a class already held.
  if (targetName && classes.some((entry) => entry.className.toLowerCase() === targetName.toLowerCase())) return { eligible: true, reasons: [] };
  const reasons: string[] = [];
  for (const entry of classes) {
    const current = dnd5eSrdMeetsMulticlassPrerequisite(actor, entry.className);
    if (!current.eligible) reasons.push(`Current class ${entry.className} requires ${current.requirement}`);
  }
  const target = dnd5eSrdMeetsMulticlassPrerequisite(actor, targetClassName);
  if (!target.eligible) reasons.push(`${targetName ?? targetClassName} requires ${target.requirement}`);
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
      ? normalizeExactResourcePools(classes.length === 1 ? actor.data.spellSlots : actor.data.pactSlots, defaultDnd5eSrdWarlockPactMagicSlots(warlockLevels), { raiseMaxToDefault: true })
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
    { id: "boon-of-combat-prowess", name: "Boon of Combat Prowess", category: "epic-boon", summary: "+1 to an ability score (max 30). Turn a missed attack into a hit once, then regain this benefit at the start of your next turn.", data: { abilityIncrease: 1, maximumScore: 30, missToHitPerTurn: 1 } },
    { id: "boon-of-dimensional-travel", name: "Boon of Dimensional Travel", category: "epic-boon", summary: "+1 to an ability score (max 30); teleport 30 feet after the Attack or Magic action.", data: { abilityIncrease: 1, maximumScore: 30, teleportFt: 30 } },
    { id: "boon-of-energy-resistance", name: "Boon of Energy Resistance", category: "epic-boon", summary: "+1 to an ability score (max 30); resistance to two damage types of your choice.", data: { abilityIncrease: 1, maximumScore: 30, resistanceChoices: 2 } },
    { id: "boon-of-fate", name: "Boon of Fate", category: "epic-boon", summary: "+1 to an ability score (max 30); add or subtract 2d4 from a nearby d20 test after seeing the roll.", data: { abilityIncrease: 1, maximumScore: 30, fateFormula: "2d4", rangeFt: 60, recovery: "short" } },
    { id: "boon-of-fortitude", name: "Boon of Fortitude", category: "epic-boon", summary: "+1 to an ability score (max 30); hit point maximum increases by 40; regain extra hit points when healed.", data: { abilityIncrease: 1, maximumScore: 30, hpMaximumBonus: 40 } },
    { id: "boon-of-irresistible-offense", name: "Boon of Irresistible Offense", category: "epic-boon", summary: "+1 Strength or Dexterity (max 30). Bludgeoning, Piercing, and Slashing ignore resistance. A natural 20 can deal extra damage equal to the increased score.", data: { abilityChoices: ["strength", "dexterity"], abilityIncrease: 1, maximumScore: 30, bypassesResistance: true } },
    { id: "boon-of-recovery", name: "Boon of Recovery", category: "epic-boon", summary: "+1 to an ability score (max 30); drop to 1 HP instead of 0 once per long rest; regain hit dice.", data: { abilityIncrease: 1, maximumScore: 30, deathWard: true, recovery: "long" } },
    { id: "boon-of-skill", name: "Boon of Skill", category: "epic-boon", summary: "+1 to an ability score (max 30); gain proficiency in all skills.", data: { abilityIncrease: 1, maximumScore: 30, allSkillProficiency: true } },
    { id: "boon-of-speed", name: "Boon of Speed", category: "epic-boon", summary: "+1 to an ability score (max 30); speed increases by 30 feet; Disengage as a bonus action.", data: { abilityIncrease: 1, maximumScore: 30, speedBonusFt: 30 } },
    { id: "boon-of-spell-recall", name: "Boon of Spell Recall", category: "epic-boon", summary: "+1 Intelligence, Wisdom, or Charisma (max 30). When casting with a level 1–4 slot, a d4 matching that level saves the slot.", data: { abilityChoices: ["intelligence", "wisdom", "charisma"], abilityIncrease: 1, maximumScore: 30, requiresFeature: "Spellcasting", freeSlotChance: "d4 matching slot level", slotLevels: [1, 2, 3, 4] } },
    { id: "boon-of-the-night-spirit", name: "Boon of the Night Spirit", category: "epic-boon", summary: "+1 to an ability score (max 30); merge with shadows for resistance to all but psychic and radiant damage.", data: { abilityIncrease: 1, maximumScore: 30, requiresDimLightOrDarkness: true } },
    { id: "boon-of-truesight", name: "Boon of Truesight", category: "epic-boon", summary: "+1 to an ability score (max 30); truesight with a range of 60 feet.", data: { abilityIncrease: 1, maximumScore: 30, truesightFt: 60 } }
  ];
}

export function dnd5eSrdFeatEntry(featId: string, actor?: Actor): Dnd5eSrdFeat | undefined {
  const choices = actor && featId.startsWith("campaign-item:") ? dnd5eSrdCustomAdvancementFeats(actor) : dnd5eSrdGeneralFeats();
  return choices.find((feat) => feat.id === featId);
}

const dnd5eSrdAbilityNames: readonly string[] = DND_5E_SRD_ABILITIES;

// A handful of pre-existing table options are outside the SRD feat list.
// Keep them available to existing tables without presenting them as SRD.
const srdAdvancementFeatIds = new Set([
  "ability-score-improvement", "grappler", "boon-of-combat-prowess", "boon-of-dimensional-travel",
  "boon-of-fate", "boon-of-irresistible-offense", "boon-of-spell-recall", "boon-of-the-night-spirit", "boon-of-truesight"
]);

export function dnd5eSrdProgressionFeat(actor: Actor, feat: Dnd5eSrdFeat): ProgressionFeat {
  const { id, name, category, summary, data } = feat;
  const prerequisite = recordValue(data.prerequisite);
  const minimum = category === "epic-boon" ? 19 : category === "general" ? 4 : 1;
  const anyAbility = normalizeStringArray(prerequisite.anyAbility);
  const abilityPoints = numericValue(data.abilityPoints, numericValue(data.abilityIncrease, 0));
  const choices = normalizeStringArray(data.abilityChoices);
  const hitPointBonus = numericValue(data.hpMaximumBonus, 0);
  return {
    id, name, category, summary, abilityPoints,
    source: id.startsWith("campaign-item:") ? "Campaign" : srdAdvancementFeatIds.has(id) ? "SRD 5.2.1" : "Table option",
    repeatable: data.repeatable === true,
    alreadySelected: normalizeStringArray(actor.data.feats).includes(id) || normalizeStringArray(actor.data.features).includes(name),
    maximumScore: numericValue(data.maximumScore, 20),
    abilityChoices: abilityPoints > 0 && choices.length === 0 ? [...dnd5eSrdAbilityNames] : choices,
    minimumLevel: Math.max(minimum, Math.floor(numericValue(prerequisite.minimumLevel, minimum))),
    ...(anyAbility.length ? { prerequisite: { anyAbility, minimumScore: Math.max(1, Math.floor(numericValue(prerequisite.minimumScore, 1))) } } : {}),
    ...(typeof data.requiresFeature === "string" ? { requiresFeature: data.requiresFeature } : {}),
    ...(hitPointBonus > 0 ? { hitPointBonus } : {})
  };
}

function dnd5eSrdFeatEligibilityReasons(actor: Actor, feat: Dnd5eSrdFeat, characterLevel: number): string[] {
  const choice = dnd5eSrdProgressionFeat(actor, feat);
  const reasons: string[] = [];
  if (choice.alreadySelected && !choice.repeatable) reasons.push(`${feat.name} is not repeatable and has already been selected`);
  if (characterLevel < choice.minimumLevel) reasons.push(`${feat.name} requires character level ${choice.minimumLevel}`);
  const features = normalizeStringArray(actor.data.features);
  if (feat.category === "fighting-style" && !features.some((feature) => feature.toLowerCase().includes("fighting style"))) {
    reasons.push(`${feat.name} requires the Fighting Style feature`);
  }
  if (choice.requiresFeature && !features.includes(choice.requiresFeature) &&
    !dnd5eSrdActorClassLevels(actor).some(({ className, level }) => dnd5eSrdClassFeaturesForLevel(className, level).includes(choice.requiresFeature!))) {
    reasons.push(`${feat.name} requires the ${choice.requiresFeature} feature`);
  }
  if (choice.prerequisite) {
    const { anyAbility, minimumScore } = choice.prerequisite;
    const attributes = recordValue(actor.data.attributes);
    const qualifies = anyAbility.some((ability) => numericValue(attributes[ability], 0) >= minimumScore);
    if (!qualifies) reasons.push(`${feat.name} requires ${anyAbility.map(titleCaseWords).join(" or ")} ${minimumScore}`);
  }
  return reasons;
}

function advancementFeatEligibility(actor: Actor, feat: Dnd5eSrdFeat, context: Dnd5eSrdAdvancementFeatContext): Dnd5eSrdFeatEligibility {
  const reasons = dnd5eSrdFeatEligibilityReasons(actor, feat, context.nextCharacterLevel);
  if (feat.category === "fighting-style") reasons.push(`${feat.name} cannot be selected through Ability Score Improvement advancement`);
  if (feat.category === "epic-boon" && context.nextCharacterLevel < 19) {
    reasons.push(`Choose ${feat.name} at class level 19 or another feat choice once your character reaches level 19.`);
  }
  return { featId: feat.id, eligible: reasons.length === 0, reasons: [...new Set(reasons)] };
}

export function dnd5eSrdAdvancementFeatEligibility(
  actor: Actor,
  featId: string,
  context: Dnd5eSrdAdvancementFeatContext
): Dnd5eSrdFeatEligibility {
  const feat = dnd5eSrdFeatEntry(featId, actor);
  return feat ? advancementFeatEligibility(actor, feat, context) : { featId, eligible: false, reasons: [`Unknown feat: ${featId}`] };
}

export function dnd5eSrdAdvancementEligibleFeats(actor: Actor, context: Dnd5eSrdAdvancementFeatContext): Dnd5eSrdFeat[] {
  return [...dnd5eSrdGeneralFeats(), ...dnd5eSrdCustomAdvancementFeats(actor)].filter((feat) => advancementFeatEligibility(actor, feat, context).eligible);
}

export function applyDnd5eSrdFeat(
  actor: Actor,
  featId: string,
  choices: { abilities?: Record<string, number>; advancement?: Dnd5eSrdAdvancementFeatContext } = {}
): Record<string, unknown> {
  const feat = dnd5eSrdFeatEntry(featId, actor);
  if (!feat) throw new Error(`Unknown feat: ${featId}`);
  const reasons = choices.advancement
    ? advancementFeatEligibility(actor, feat, choices.advancement).reasons
    : dnd5eSrdFeatEligibilityReasons(actor, feat, dnd5eSrdCharacterLevel(actor));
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
    const characterLevel = dnd5eSrdCharacterLevel(actor);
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
  if (choices.advancement && (abilityChoices.charisma || abilityChoices.wisdom)) {
    // Bardic Inspiration and subclass pools can increase with the newly
    // selected score. A greater maximum does not restore spent uses.
    data.resources = normalizeDnd5eSrdResources(data.resources, dnd5eSrdAdvancementClassName(actor), dnd5eSrdCharacterLevel(actor), data, { raiseMaxToDefault: true });
  }
  return data;
}

export function dnd5eSrdStoredSubclassId(actor: Actor, className: string): string | undefined {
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
function dnd5eSrdCombinedClassResources(value: unknown, classes: Dnd5eSrdClassLevel[], data: Record<string, unknown>, totalLevel: number, options: { raiseMaxToDefault?: boolean; previousClasses?: Dnd5eSrdClassLevel[] } = {}): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const defaults: Record<string, Record<string, unknown>> = { ...defaultDnd5eSrdSpeciesResourcesForData(data, totalLevel) };
  for (const entry of classes) Object.assign(defaults, defaultDnd5eSrdClassResources(entry.className, entry.level, data));
  const sources = defaults.paladinChannelDivinity ? channelUsesByClass(recordValue(value), options.previousClasses) : value;
  const pools = normalizeResourcePools(sources, defaults, options);
  for (const [key, defaultPool] of Object.entries(defaults)) {
    const recovery = stringValue(defaultPool.recovery);
    if (recovery && pools[key]) pools[key] = { ...pools[key], recovery };
  }
  return pools;
}

function dnd5eSrdAdvancementHitPointGain(actor: Actor, className: string, choices: Dnd5eSrdAdvancementChoices): number {
  const profile = dnd5eSrdClassAdvancementProfile(actor, className);
  if (!profile) throw new Error(`${className} has no reviewed advancement progression attached to this actor`);
  const hitDieSize = profile.hitDie;
  const hitDieFaces = dnd5eSrdHitDieFaces(hitDieSize);
  const rolledHitPoints = choices.hitPointRoll;
  if (rolledHitPoints !== undefined && (!Number.isInteger(rolledHitPoints) || rolledHitPoints < 1 || rolledHitPoints > hitDieFaces)) {
    throw new Error(`${className} Hit Point Die result must be a whole number from 1 to ${hitDieFaces}`);
  }
  const die = rolledHitPoints ?? averageHitDie(hitDieSize);
  return Math.max(1, die + genericFantasyAttributeModifier(actor, "constitution")) + (dnd5eSrdHasDwarvenToughnessData(actor.data) ? 1 : 0);
}

/** Pact Magic changes the tier of the same slots, so a tier change cannot refill spent slots. */
function advancedPactSlots(actor: Actor, level: number) {
  const classes = dnd5eSrdActorClassLevels(actor);
  const priorLevel = classes.find((entry) => entry.className === "Warlock")?.level ?? 0;
  const slots = defaultDnd5eSrdWarlockPactMagicSlots(level);
  if (priorLevel < 1) return slots;
  const prior = recordValue(classes.length === 1 ? actor.data.spellSlots : actor.data.pactSlots);
  const before = recordValue(prior[`level${dnd5eSrdWarlockPactMagicSlotLevel(priorLevel)}`]);
  const spent = Math.max(0, numericValue(before.max, dnd5eSrdWarlockPactMagicSlotCount(priorLevel)) - numericValue(before.current, dnd5eSrdWarlockPactMagicSlotCount(priorLevel)));
  const tier = `level${dnd5eSrdWarlockPactMagicSlotLevel(level)}`;
  slots[tier] = { ...before, ...slots[tier], current: Math.max(0, dnd5eSrdWarlockPactMagicSlotCount(level) - spent) };
  return slots;
}

/** Single-class slot pools for initial creation and later advancement, including pinned class profiles. */
export function dnd5eSrdAdvancementSpellSlots(
  actor: Actor,
  classes: Dnd5eSrdClassLevel[],
  className: string,
  classLevel: number,
): Record<string, Record<string, unknown> & { current: number; max: number }> {
  const profile = dnd5eSrdClassAdvancementProfile(actor, className);
  if (className === "Warlock") return normalizeResourcePools(advancedPactSlots(actor, classLevel));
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
  if (totalLevel > 20) throw new Error("Cannot advance beyond total level 20");
  if (new Set(classes.map(({ className }) => className.toLowerCase())).size !== classes.length) throw new Error("Each class must appear once in the class list");
  const primary = [...classes].sort((left, right) => right.level - left.level)[0]!.className;
  const leveledClassLevel = classes.find((entry) => entry.className === leveledClassName)!.level;
  const subclasses = dnd5eSrdResolveAdvancementSubclasses(actor, classes, leveledClassName, choices);
  const primarySubclass = subclasses[primary] ? dnd5eSrdSubclassOptionForActor(actor, primary, subclasses[primary]!) : undefined;
  const attributes = { ...recordValue(actor.data.attributes) };
  const boost = classAbilityBoost(leveledClassName, leveledClassLevel);
  const beforeConstitution = abilityModifier(numericValue(attributes.constitution, 10));
  if (boost) for (const ability of boost.abilities) {
    attributes[ability] = progressionBoost(numericValue(attributes[ability], 10), boost.points, boost.maximum);
  }
  const retroactive = (abilityModifier(numericValue(attributes.constitution, 10)) - beforeConstitution) * totalLevel;
  const bonus = subclassHitPoints(leveledClassName, subclasses[leveledClassName]);
  const subclassGain = bonus ? (leveledClassLevel === 3 ? bonus.atSelection : bonus.perClassLevel) : 0;
  const hpGain = dnd5eSrdAdvancementHitPointGain(actor, leveledClassName, choices) + subclassGain + retroactive;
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
  const advanced: Record<string, unknown> = {
    ...actor.data, class: primary, classes, subclasses, level: totalLevel, attributes,
    hp: { ...recordValue(actor.data.hp), current: hp.current + hpGain, max: hp.max + hpGain },
    hitDice: hitDicePools.length > 0
      ? dnd5eSrdAggregateHitDiceFromPools(actor, hitDicePools, primary)
      : {
          current: Math.min(totalLevel, numericValue(recordValue(actor.data.hitDice).current, totalLevel - 1) + 1),
          max: totalLevel,
          size: dnd5eSrdClassHitDieSize(primary, actor)
        },
    ...(hitDicePools.length > 0 ? { hitDicePools } : {}),
    proficiencyBonus: dnd5eSrdProficiencyBonusForLevel(totalLevel, undefined),
    features: combinedFeatures,
    combat: classes.length > 1
      ? dnd5eSrdCombinedClassCombat(recordValue(actor.data.combat), classes, actor.data.speed)
      : dnd5eSrdApplyClassCombat(recordValue(actor.data.combat), primary, totalLevel, actor.data.speed),
    ruleset: DND_5E_SRD_VERSION
  };
  if (primarySubclass) advanced.subclass = primarySubclass.name;
  else delete advanced.subclass;
  advanced.resources = dnd5eSrdCombinedClassResources(actor.data.resources, classes, advanced, totalLevel, { raiseMaxToDefault: true, previousClasses });
  if (classes.length === 1) {
    advanced.spellSlots = dnd5eSrdAdvancementSpellSlots(actor, classes, primary, totalLevel);
  } else {
    applyMulticlassTraining(actor, advanced, leveledClassName, choices);
    // A single Warlock stores Pact Magic in spellSlots. Move those uses
    // to the separate pact pool before deriving shared Spellcasting slots.
    const wasWarlock = previousClasses.length === 1 && previousClasses[0]!.className === "Warlock";
    const warlockLevel = classes.find((entry) => entry.className === "Warlock")?.level;
    const sharedDefaults = dnd5eSrdMulticlassSpellSlots(classes, actor);
    const hasManualPact = classes.some(({ className }) => dnd5eSrdCustomClassProfile(actor, className)?.spellcastingProgression === "pact");
    const normalize = hasManualPact ? normalizeResourcePools : normalizeExactResourcePools;
    advanced.spellSlots = normalize(wasWarlock ? {} : actor.data.spellSlots, sharedDefaults, { raiseMaxToDefault: true });
    if (warlockLevel) advanced.pactSlots = advancedPactSlots(actor, warlockLevel);
  }
  if (choices.weaponMasteryChoices !== undefined || "weaponMasteries" in actor.data || "weaponMasteriesByClass" in actor.data) {
    return applyDnd5eSrdWeaponMasteryAdvancement({ ...actor, data: advanced }, leveledClassName, leveledClassLevel, choices.weaponMasteryChoices);
  }
  return advanced;
}

/** Milestones describe the same class-level totals used by reviewed changes.
 * Future spell and proficiency choices never enter the actor or this request. */
function progressionClass(actor: Actor, profile: Dnd5eSrdClassAdvancementProfile): ProgressionClass {
  const { id, name, custom, hitDie, subclassSelectionLevel, spellcastingProgression, multiclassPrerequisites, multiclassPrerequisiteMode } = profile;
  const seen = new Set(["Ability Score Improvement", "Epic Boon"]);
  const levels = dnd5eSrdXpThresholds.map((_, index): ProgressionMilestone => {
    const level = index + 1;
    const current = custom
      ? profile.features.filter((feature) => feature.level === level).map((feature) => feature.name)
      : dnd5eSrdClassFeaturesForLevel(name, level).filter((feature) => !seen.has(feature));
    for (const feature of current) seen.add(feature);
    const milestone: ProgressionMilestone = { features: current };
    if (profile.featLevels.includes(level)) milestone.feat = level === 19 ? "epic-boon" : "general";
    const boost = classAbilityBoost(name, level);
    if (boost) milestone.abilityBoost = boost;
    const { attacksPerAction } = dnd5eSrdApplyClassCombat({}, name, level, actor.data.speed);
    if (typeof attacksPerAction === "number" && attacksPerAction > 1) milestone.attacks = attacksPerAction;
    const weaponMasteries = dnd5eSrdWeaponMasteryChoiceCount(name, level);
    if (weaponMasteries > 0) milestone.weaponMasteries = weaponMasteries;
    const resources = dnd5eSrdClassResourcePlan(name, level);
    if (resources.length) milestone.resources = resources;
    const casterLevel = dnd5eSrdMulticlassCasterLevel([{ className: name, level }], actor);
    if (casterLevel > 0) milestone.casterLevel = casterLevel;
    if (name === "Warlock") milestone.pact = { level: dnd5eSrdWarlockPactMagicSlotLevel(level), slots: dnd5eSrdWarlockPactMagicSlotCount(level) };
    const spells = dnd5eSrdSpellcastingClassProfile(name, level);
    if (spells) milestone.spells = {
      ability: spells.spellcastingAbility, maximumLevel: spells.maxSpellLevel,
      capacity: spells.preparedSpellCapacity, bookAdditions: spells.spellbookAdditions,
      cantrips: dnd5eSrdCantripProgression(name, level).total
    };
    return milestone;
  });
  const training = dnd5eSrdMulticlassTraining(actor, name);
  return {
    id, name, custom, hitDie, fixedHitPoints: averageHitDie(hitDie), levels,
    spellcastingProgression, multiclassPrerequisites, multiclassPrerequisiteMode, subclassSelectionLevel,
    ...(training ? { training } : {}),
    subclasses: dnd5eSrdSubclassOptionsForActor(actor, name).map((option) => {
      const hitPoints = subclassHitPoints(name, option.id);
      return {
        id: option.id, name: option.name, selectionLevel: option.selectionLevel,
        features: option.features.map(({ level, names }) => ({ level, names: [...names] })),
        ...(hitPoints ? { hitPoints } : {})
      };
    })
  };
}

/** Opt-in, owner-visible projection for local planning. All actual choices
 * still require a server review against the current sheet and spell items. */
export function dnd5eSrdCharacterProgression(actor: Actor): CharacterProgression {
  const attributes = recordValue(actor.data.attributes);
  const feats = [...dnd5eSrdGeneralFeats(), ...dnd5eSrdCustomAdvancementFeats(actor)]
    .filter((feat) => feat.category !== "fighting-style")
    .map((feat) => dnd5eSrdProgressionFeat(actor, feat));
  const features = normalizeStringArray(actor.data.features);
  return {
    actorUpdatedAt: actor.updatedAt, rulesVersion: DND_5E_SRD_VERSION,
    attributes: Object.fromEntries(dnd5eSrdAbilityNames.map((ability) => [ability, numericValue(attributes[ability], 10)])),
    hitPointMaximum: normalizePool(actor.data.hp, 1).max,
    bonusHitPointsPerLevel: dnd5eSrdHasDwarvenToughnessData(actor.data) ? 1 : 0,
    currentClasses: dnd5eSrdActorClassLevels(actor).map((entry) => {
      const subclassId = dnd5eSrdStoredSubclassId(actor, entry.className);
      return { ...entry, ...(subclassId ? { subclassId } : {}) };
    }),
    classes: dnd5eSrdClassProfilesForActor(actor).map((profile) => progressionClass(actor, profile)),
    feats,
    prerequisitesMet: uniqueStrings(feats.flatMap(({ requiresFeature }) => requiresFeature && features.includes(requiresFeature) ? [requiresFeature] : [])),
    spellSlots: dnd5eSrdMulticlassSlotTable.map((row) => [...row]),
    levels: dnd5eSrdXpThresholds.map((xp, index) => {
      const level = index + 1;
      const proficiencyBonus = dnd5eSrdProficiencyBonusForLevel(level, undefined);
      const pools = defaultDnd5eSrdSpeciesResourcesForData({ ...actor.data, proficiencyBonus }, level);
      const resources = Object.fromEntries(Object.entries(pools).map(([key, pool]) => [key, pool.max]));
      return { xp, proficiencyBonus, ...(Object.keys(resources).length ? { resources } : {}) };
    })
  };
}

export function applyDnd5eSrdMulticlassLevel(actor: Actor, className: string, choices: Dnd5eSrdAdvancementChoices = {}): Record<string, unknown> {
  const eligibility = dnd5eSrdCanMulticlassInto(actor, className);
  if (!eligibility.eligible) throw new Error(eligibility.reasons.join("; "));
  const target = dnd5eSrdClassAdvancementProfile(actor, className)?.name ?? className;
  const existing = dnd5eSrdActorClassLevels(actor);
  const current = existing.find((entry) => entry.className.toLowerCase() === target.toLowerCase());
  const classes = current
    ? existing.map((entry) => entry === current ? { className: target, level: entry.level + 1 } : entry)
    : [...existing, { className: target, level: 1 }];
  return dnd5eSrdApplyClassLevels(actor, classes, target, choices);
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
    ...dnd5eSrdSpellEntries(),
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

/** Use the same class-scoped selection as the commit, including legacy flat records. */
export function dnd5eSrdStoredWeaponMasteryIds(actor: Actor, className: string): string[] {
  const entries = Object.entries(dnd5eSrdStoredWeaponMasteriesByClass(actor))
    .find(([key]) => key.toLowerCase() === className.toLowerCase())?.[1] ?? [];
  return uniqueStrings(entries.map((entry) => String(entry.weaponId)));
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

/** The six classes with a cantrip column each add one at class levels 4 and 10.
 * Origin, invocation, order and fighting style grants are independent. */
export function dnd5eSrdCantripProgression(className: string, level: number) {
  const base = DND_5E_SRD_CLASS_SPELL_CHOICE_SEEDS.find((entry) => entry.className.toLowerCase() === className.toLowerCase())?.cantripCount;
  if (!base || level < 1 || level > 20 || !Number.isInteger(level)) return { additions: 0, total: 0 };
  return {
    additions: level === 1 ? base : level === 4 || level === 10 ? 1 : 0,
    total: base + Number(level >= 4) + Number(level >= 10),
  };
}

export function dnd5eSrdKnownClassCantrips(actor: Actor, className: string): string[] {
  const spellcasting = recordValue(actor.data.spellcasting);
  const lists = recordValue(spellcasting.cantripsByClass);
  const id = className.toLowerCase();
  const key = Object.keys(lists).find((name) => name.toLowerCase() === id);
  const original = stringValue(spellcasting.className) ?? stringValue(actor.data.class);
  const values = key ? lists[key] : original?.toLowerCase() === id ? spellcasting.cantrips : undefined;
  return uniqueStrings(normalizeStringArray(values).map((choice) => choice.trim().toLowerCase()));
}

export function dnd5eSrdAdvancementCantrips(
  actor: Actor, className: string, level: number, alwaysPreparedIds: string[] = []
): AdvancementCantrips | undefined {
  const { additions } = dnd5eSrdCantripProgression(className, level);
  if (!additions) return;
  const held = new Set([...dnd5eSrdKnownClassCantrips(actor, className), ...alwaysPreparedIds]);
  const key = className.toLowerCase();
  const options = srdIndex().entries.flatMap((entry) =>
    entry.type === "spell" && entry.data.level === 0 && !held.has(entry.id) && normalizeStringArray(entry.data.classes).includes(key)
      ? [{ id: entry.id, name: entry.name }] : []
  ).sort((left, right) => left.name.localeCompare(right.name));
  return { additions, options };
}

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

/** Only a first level in a new class grants its limited additional training. */
export function dnd5eSrdMulticlassTraining(actor: Actor, className: string): AdvancementTraining | undefined {
  if (dnd5eSrdClassLevel(actor, className) > 0) return;
  const startingClass = dnd5eSrdActorClassLevels(actor)[0]?.className;
  if (!startingClass) return;
  const existingSkills = dnd5eSrdSkillProficienciesForClass(startingClass, actor.data.skillProficiencies);
  const existingTools = normalizeStringArray(actor.data.toolProficiencies);
  const skills = dnd5eSrdClassSkillChoiceForTemplate(className.toLowerCase())?.skillIds.filter((skill) => !existingSkills.includes(skill)) ?? [];
  return entryTraining(className, skills, DND_5E_SRD_MUSICAL_INSTRUMENT_IDS.filter((id) => !existingTools.includes(id)));
}

function applyMulticlassTraining(actor: Actor, data: Record<string, unknown>, className: string, choices: AdvancementTrainingSelection) {
  const training = dnd5eSrdMulticlassTraining(actor, className);
  const { multiclassSkillId, multiclassToolId } = choices;
  if (multiclassSkillId !== undefined && !training?.skillChoices.includes(multiclassSkillId)) throw new Error(`Choose a new skill from the ${className} skill list.`);
  if (multiclassToolId !== undefined && !training?.toolChoices.includes(multiclassToolId)) throw new Error(`Choose a new ${className} instrument.`);
  // The most advanced class can change. Legacy sheets without explicit
  // proficiencies must keep those granted by their original class.
  const first = dnd5eSrdActorClassLevels(actor)[0]?.className;
  if (!Array.isArray(data.saveProficiencies)) data.saveProficiencies = dnd5eSrdSaveProficienciesForClass(first, undefined);
  const existingSkills = Array.isArray(data.skillProficiencies) ? data.skillProficiencies : dnd5eSrdSkillProficienciesForClass(first, undefined);
  data.skillProficiencies = multiclassSkillId ? [...existingSkills, multiclassSkillId] : existingSkills;
  if (!training) return;
  if (training.weapons.length) data.weaponProficiencies = uniqueStrings([...normalizeStringArray(data.weaponProficiencies), ...training.weapons]);
  if (training.armor.length) data.armorTraining = uniqueStrings([...normalizeStringArray(data.armorTraining), ...training.armor]);
  if (training.tools.length || multiclassToolId) {
    const known = Array.isArray(data.toolProficiencies) ? normalizeStringArray(data.toolProficiencies) : dnd5eSrdToolProficiencies(actor, "toolProficiencies");
    data.toolProficiencies = uniqueStrings([...known, ...training.tools, ...(multiclassToolId ? [multiclassToolId] : [])]);
  }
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

// Earlier SDK callers could provide the standard array alone. HTTP creation
// still validates the explicit method before it enters the SDK.
function originScoreIssue(options: Dnd5eSrdCharacterOriginOptions) {
  return characterScoreIssue(options.abilityScoreMethod === undefined && options.standardArrayAssignment !== undefined
    ? { ...options, abilityScoreMethod: "standard-array" } : options);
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

  const scoreIssue = originScoreIssue(options);
  if (scoreIssue) addIssue(scoreIssue.field, scoreIssue.code, scoreIssue.message);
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
  const scoreIssue = originScoreIssue(options);
  if (scoreIssue) throw new Error(scoreIssue.message);
  if (options.standardArrayAssignment !== undefined) {
    const standardArray = dnd5eSrdValidateStandardArrayAssignment(options.standardArrayAssignment);
    if (!standardArray.ok || !standardArray.assignment) throw new Error(standardArray.issues.map((issue) => issue.message).join(" "));
    data.attributes = { ...standardArray.assignment };
    data.origin = {
      ...recordValue(data.origin),
      abilityScoreMethod: "standard-array",
      standardArrayAssignment: { ...standardArray.assignment }
    };
  } else if (options.abilityScores) {
    data.attributes = { ...options.abilityScores };
    data.origin = {
      ...recordValue(data.origin),
      abilityScoreMethod: options.abilityScoreMethod,
      abilityScores: { ...options.abilityScores },
      ...(options.abilityScoreMethod === "point-buy" ? { pointBuyCost: pointBuyCost(options.abilityScores) } : {}),
      ...(options.scoreRoll ? { scoreRoll: { rollId: options.scoreRoll.rollId, dice: options.scoreRoll.dice.map((group) => [...group]) } } : {})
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
  if (options.standardArrayAssignment !== undefined || options.abilityScores !== undefined) {
    // Rebuild the fresh pool from final Charisma. A template's three uses
    // would otherwise floor the maximum even with a lower modifier.
    if (className === "Bard" && level === 1) delete resources.bardicInspiration;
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
  const armor = dnd5eSrdArmorClass(actor, items);
  const speed = dnd5eSrdSpeed(actor, items);
  const { quickRolls } = dnd5eSrdSheet(actor, items);
  return {
    ok: validation.ok,
    issues: validation.issues.map((issue) => ({ ...issue })),
    proposedData: cloneJsonRecord(build.data),
    proposedItems: build.items.map((item) => ({ ...item, ...(item.data ? { data: cloneJsonRecord(item.data) } : {}) })),
    derived: {
      abilityScores,
      abilityModifiers,
      savingThrows,
      armorClass: armor.value,
      hitPoints: { current: numericValue(hp.current, 0), max: numericValue(hp.max, 0) },
      speed: speed.value,
      details: {
        initiative: quickRolls.find((roll) => roll.id === "initiative")!.formula,
        armor: {
          name: armor.armorName, base: armor.base, dexterity: armor.dexModifier, shield: armor.shieldBonus,
          bonus: armor.value - armor.base - armor.dexModifier - armor.shieldBonus
        },
        armorPenalty: speed.armorPenalty,
        actions: quickRolls.filter((roll) => /^(?:feature|species|item|spell)-/.test(roll.id))
          .map((roll) => ({ label: roll.label, formula: roll.formula, kind: dnd5eSrdActionKind(roll) })),
        equipment: items.filter((item) => item.type !== "spell").map((item) => ({
          name: item.name, quantity: numericValue(item.data.quantity, 1), equipped: item.data.equipped === true
        }))
      },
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

/** Rebuild derived rules after a reviewed character import. This is a
 * snapshot of existing levels, so never award a new level, score or HP. */
export function dnd5eSrdImportedProgression(actor: Actor, projected: Record<string, unknown>): Record<string, unknown> {
  const classes = dnd5eSrdActorClassLevels({ data: projected });
  const primary = stringValue(projected.class);
  const total = classes.reduce((sum, entry) => sum + entry.level, 0);
  if (!primary || !classes.some((entry) => entry.className === primary) || total !== actor.data.level || total > 20 ||
      classes.some((entry) => !dnd5eSrdStandardClassNames.includes(entry.className)) ||
      new Set(classes.map((entry) => entry.className)).size !== classes.length) {
    throw new Error("Check each class and its level before importing this character.");
  }
  const data: Record<string, unknown> = { ...actor.data, class: primary, classes };
  const subclasses: Record<string, string> = {};
  for (const { className, level } of classes) {
    const selection = stringValue(recordValue(projected.subclasses)[className]);
    if (!selection) continue;
    const option = dnd5eSrdSubclassOptionForActor(actor, className, selection);
    if (!option || level < option.selectionLevel) throw new Error("Check the " + className + " subclass and its required level.");
    subclasses[className] = option.id;
    if (className === primary) data.subclass = option.name;
  }
  data.subclasses = subclasses;
  // Reinsert the class features alongside their matching subclasses in class
  // order, so exporting and reviewing the same sheet again stays stable.
  const derived = new Set(classes.flatMap((row) => dnd5eSrdClassFeaturesForLevel(row.className, row.level)));
  const features = normalizeStringArray(projected.features).filter((entry) => !derived.has(entry));
  data.features = dnd5eSrdCombinedClassFeatures(actor, features, classes, subclasses);
  data.combat = dnd5eSrdCombinedClassCombat({}, classes, data.speed);
  data.resources = dnd5eSrdCombinedClassResources(projected.resources, classes, data, total, { previousClasses: classes });
  if (classes.length > 1) {
    const restored = { ...actor, data: { ...data, hitDicePools: projected.hitDicePools, pactSlots: projected.pactSlots } };
    const pools = dnd5eSrdHitDicePools(restored);
    data.hitDicePools = pools;
    data.hitDice = dnd5eSrdAggregateHitDiceFromPools(restored, pools, primary);
    const slots = dnd5eSrdMulticlassSpellSlots(classes);
    data.spellSlots = Object.fromEntries(Object.entries(slots).map(([key, slot]) => {
      const remaining = numericValue(recordValue(recordValue(projected.spellSlots)[key]).current, slot.max);
      return [key, { ...slot, current: Math.min(slot.max, Math.max(0, Math.floor(remaining))) }];
    }));
    const warlock = classes.find((entry) => entry.className === "Warlock");
    if (warlock) data.pactSlots = advancedPactSlots(restored, warlock.level);
  }
  return data;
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
  const effectiveActor = { ...actor, data: { ...actor.data, level: dnd5eSrdCharacterLevel(actor) } };
  const advancementClassName = dnd5eSrdAdvancementClassName(actor);
  const nextClassLevel = (classes.find((entry) => entry.className.toLowerCase() === advancementClassName.toLowerCase())?.level ?? 0) + 1;
  const featGrant = dnd5eSrdAdvancementFeatGrant(advancementClassName, nextClassLevel, actor);
  return genericFantasyAdvancementOptions(effectiveActor).map((option) => ({
    ...option,
    systemId: DND_5E_SRD_SYSTEM_ID,
    summary: featGrant
      ? `Reach ${advancementClassName} level ${nextClassLevel}: increase hit points and choose ${featGrant === "epic-boon" ? "an Epic Boon or another eligible feat" : "an Ability Score Improvement or a feat"}.`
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
  const primary = dnd5eSrdAdvancementClassName(actor);
  const existing = dnd5eSrdActorClassLevels(actor);
  const classes = existing.length
    ? existing.map((entry) => entry.className === primary ? { ...entry, level: entry.level + 1 } : entry)
    : [{ className: primary, level: option.nextValue }];
  return dnd5eSrdApplyClassLevels(actor, classes, primary, choices);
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
    resources: normalizeDnd5eSrdResources(restHitDice.data.resources, className, level, restHitDice.data, { raiseMaxToDefault: true }),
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
  const sorcerousRestoration = options.sorcerousRestoration === false
    ? { data: arcaneRecovery.data, recovered: undefined }
    : dnd5eSrdApplySorcerousRestoration(actor, arcaneRecovery.data, restType);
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

function fantasySheet(actor: Actor, items: Item[], fields: Pick<GenericFantasySheet, "data" | "quickRolls" | "conditions" | "spellClasses">): GenericFantasySheet {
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
  items = items.map((item) => dnd5eSrdCurrentSpellGrant(actor, item));
  const classes = dnd5eSrdPreparationClasses(actor);
  const bonus = classes.length ? dnd5eSrdEquippedItemNumericBonus(actor, items, "spellAttackBonus").total : 0;
  const spellClasses = classes.map((entry) => {
    const ability = dnd5eSrdPrimaryAbility(entry.className);
    const saveDc = dnd5eSrdSpellSaveDc(actor, ability);
    return { ...entry, ability, saveDc, attackBonus: saveDc - 8 + bonus };
  });
  const armorClassDetails = dnd5eSrdArmorClass(actor, items);
  const armorClassData = dnd5eSrdArmorClassSheetData(actor, armorClassDetails);
  if (dnd5eSrdShieldActive(actor)) {
    armorClassData.armorClass += 5;
    armorClassData.armorClassDetails.value += 5;
    armorClassData.armorClassDetails.shieldSpellBonus = 5;
  }
  const speedDetails = dnd5eSrdSpeed(actor, items);
  const hitDicePools = dnd5eSrdHitDicePools(actor);
  const hitDicePoolSummary = hitDicePools.length > 0 ? hitDicePools.map((pool) => `${pool.max}${pool.size}`).join(" + ") : undefined;
  return fantasySheet(actor, items, {
    data: { ...actor.data, ...armorClassData, passivePerception: dnd5eSrdPerception(actor).passive,
      effectiveSpeed: speedDetails.value, speedDetails, ...(hitDicePoolSummary ? { hitDicePoolSummary } : {}) },
    quickRolls: dnd5eSrdCastingRolls(actor, items, dnd5eSrdQuickRolls(actor, items)),
    ...(spellClasses.length ? { spellClasses } : {}),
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
  const shieldSpell = dnd5eSrdShieldActive(actor);
  const armorResult = (exactMonsterArmorClass ?? armor.value) + (shieldSpell ? 5 : 0);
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
    ? [{ label: "Monster stat-block Armor Class", signedValue: exactMonsterArmorClass, source: monsterStatBlockSource }]
    : [
        { label: armor.armorName, signedValue: armor.base, source: armorSource },
        { label: "Dexterity modifier", signedValue: armor.dexModifier, source: actorSource },
        ...(extraArmorContribution !== 0 ? [{ label: `${armor.armorName} ability contribution`, signedValue: extraArmorContribution, source: armorSource }] : []),
        ...(armor.shieldBonus !== 0 ? [{ label: `Shield: ${itemById.get(shieldIds[0] ?? "")?.name ?? "equipped shield"}`, signedValue: armor.shieldBonus, source: shieldIds[0] ? itemSource(shieldIds[0]) : systemSource }] : []),
        ...activeNumericItemTerms(armor.armorClassBonusItemIds ?? [], "armorClassBonus", "Armor class bonus")
      ];
  if (shieldSpell) armorTerms.push({ label: "Shield spell", signedValue: 5, source: systemSource });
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

  const { roll: initiativeRoll, automation: remarkableInitiative, statBlockBonus: statBlockInitiative } = initiativeDetails(actor);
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

  const saves = savingThrowInputs(actor, actorItems);
  const { itemBonus, blessed } = saves;
  const savingThrows: Dnd5eSrdRollCalculationInput[] = dnd5eSrdAbilityKeys().map((ability) => {
    const { roll, automation, abilityBonus, saveProficiency, statBlockBonus } = savingThrowDetails(actor, ability, saves);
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

  const skills = skillCheckInputs(actor, actorItems);
  const skillCalculations = dnd5eSrdSkills().map((skill) => {
    const { roll, automation, abilityBonus, proficiencyMultiplier, proficiencyContribution, statBlockBonus, jackOfAllTrades, numericModifier } =
      skillCheckDetails(actor, skill, skills);
    const terms: CalculationTerm[] = [
      d20Term(automation),
      ...(skill.id === "stealth" && skills.stealthArmor
        ? [{ label: "Stealth disadvantage", formula: "Disadvantage", source: itemSource(skills.stealthArmor.id) }] : []),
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
      ? { ambiguous: true, reasons: [`This is the base score. The sheet applies +5 for advantage or −5 for disadvantage unless the GM sets a fixed score. Current mode is ${perceptionMode}.`] }
      : {}
  };

  const speed = dnd5eSrdSpeed(actor, actorItems);
  const speedTerms: CalculationTerm[] = [
    { label: "Base speed", signedValue: speed.base, source: actorSource },
    ...(speed.classBonus ? [{ label: "Class movement", signedValue: speed.classBonus, source: featureSource(speed.classSources.join(" + ")) }] : []),
    ...(speed.armorPenalty ? [{ label: "Armor strength penalty", signedValue: speed.armorPenalty, source: armor.armorItemId ? itemSource(armor.armorItemId) : systemSource }] : []),
    ...(speed.conditionPenalty ? [{ label: "Exhaustion penalty", signedValue: speed.conditionPenalty, source: conditionSource("exhaustion") }] : []),
    ...(speed.ruleModifier ? [{ label: "Table rule", signedValue: speed.ruleModifier, source: systemSource }] : []),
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
  const spellcastingAbility = dndHomebrewCastingAbility(actor, className ?? "") ?? dnd5eSrdPrimaryAbility(className ?? "");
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
    ...skillCalculations.map(({ skill }) => `skill-${skill.id}`)
  ]);
  // Core checks above already carry their terms. Keep action order and skip reserved IDs.
  const actionRolls: Dnd5eSrdRollCalculationInput[] = [
    ...dnd5eSrdCoreCombatRolls(actor, actorItems),
    ...additionalActionRolls(actor, actorItems)
  ]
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
  if (rollId === DND_5E_SRD_UNARMED_STRIKE_ROLL_ID) return actor.data.familiarCannotAttack === true ? undefined : dnd5eSrdUnarmedStrike(actor).formula;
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
  if (rollId === DND_5E_SRD_DIVINE_SMITE_ROLL_ID) return dnd5eSrdDivineSmiteFormula(actor, options.useFreeResource ? 1 : options.usePactSlot ? dnd5eSrdPactLevel(actor) : options.spellSlotLevel);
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
  if (rollId.startsWith("homebrew-")) return dndHomebrewFeatureRolls(actor).find((roll) => roll.id === rollId)?.formula;
  if (rollId.startsWith("monster-")) return dnd5eSrdMonsterActionRolls(actor).find((roll) => roll.id === rollId)?.formula;
  const actionItems = dnd5eSrdActionAvailableItems(actor, items);
  if (rollId.startsWith("item-") && rollId.endsWith("-damage")) {
    const item = actionItemForRoll(actor, actionItems, rollId, ["item"]);
    if (item && dnd5eSrdIsWeaponData(item.data)) {
      return dnd5eSrdItemActionRolls(actor, actionItems, [item]).find((roll) => roll.id === rollId)?.formula;
    }
  }
  if (rollId.endsWith("-attack") || rollId.endsWith("-effect")) {
    // Match the full item ID, including any embedded dashes. Equipped bonuses and
    // proficiency grants still come from the entire eligible inventory.
    const family = rollId.slice(0, rollId.lastIndexOf("-"));
    const sources = actionItems.filter((item) => family === `${item.type === "spell" ? "spell" : "item"}-${item.id}`);
    return dnd5eSrdItemActionRolls(actor, actionItems, sources).find((roll) => roll.id === rollId)?.formula;
  }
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
  const ordinaryKind = dnd5eSrdActionKind(input.roll);
  const actionKind = options.lightExtraAttack ? "bonusAction" : ordinaryKind;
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
  let blocked = dnd5eSrdCastingProblem(input.actor, requestedItem, input.roll.id, options) ?? (
    requestedItem && dnd5eSrdItemRequiresAttunement(requestedItem) && !dnd5eSrdItemModifiersAreActive(input.actor, requestedItem)
    ? { code: "attunement_required", reason: `${requestedItem.name} requires active attunement before its actions can be used.` }
    : options.ignoreSourceActionRestrictions
    ? undefined
    : dnd5eSrdResolutionBlock(input.actor, actionKind));
  if (!blocked && options.ritualCast) {
    metadata.ritualCast = true;
    if (requestedItem) metadata.ritualSource = dnd5eSrdRitualSource(input.actor, requestedItem);
    warnings.push("Ritual casting takes 10 extra minutes. Check time and material costs with the GM.");
  }
  if (!blocked && options.usePactSlot) metadata.usePactSlot = true;
  if (!blocked) blocked = dnd5eSrdRagePreflight({ actor: input.actor, items, ...(requestedItem ? { requestedItem } : {}), roll: { id: input.roll.id, metadata }, consumeResources: Boolean(options.consumeResources) });
  if (!blocked) blocked = classActionProblem(input);
  const targetInputs = targets.length > 0 ? targets : [];
  const weapon = metadata.attackType === "weapon" && input.roll.id.endsWith("-attack");
  const lightWeaponId = weapon && requestedItem?.type === "item" && input.roll.id === "item-" + requestedItem.id + "-attack"
    && normalizeStringArray(requestedItem.data.properties).some((property) => property.toLowerCase() === "light") ? requestedItem.id : undefined;
  const nick = dnd5eSrdNickExtraAttackRequested(metadata, options.weaponMastery);
  const light = nick || options.lightExtraAttack === true;
  const omitPositiveModifier = light && !hasFightingStyle(input.actor, "two-weapon-fighting");
  if (!blocked && light) {
    if (nick && options.lightExtraAttack) blocked = { code: "light_attack_choice", reason: "Choose either Nick or a Bonus Action for the Light extra attack." };
    else if (!input.combat?.active || !lightWeaponId || ordinaryKind !== "action" || options.reactionUse || targetInputs.length !== 1) {
      blocked = { code: "light_attack_unavailable", reason: "Choose one target and an attack with a Light weapon on your combat turn." };
    } else {
      metadata.lightExtraAttack = nick ? "nick" : "bonus";
      warnings.push(omitPositiveModifier ? "Light extra attack. Damage omits a positive ability modifier." : "Two-Weapon Fighting adds the normal ability modifier to this Light extra attack.");
    }
  }
  let formula = input.roll.formula;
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
    if (!blocked && continuation.omitPositiveModifier && requestedItem) {
      if (stringValue(calculationOverride.id) || !stringValue(requestedItem.data.ability)) {
        warnings.push("Check this custom Light damage formula with the GM. It should omit a positive ability modifier.");
      } else {
        const damage = dnd5eSrdItemActionRolls(input.actor, items, [requestedItem], true).find((roll) => roll.id === input.roll.id);
        if (damage) {
          metadata.omitPositiveModifier = true;
          formula = damage.formula;
          warnings.push("Light extra attack damage omits a positive ability modifier.");
        }
      }
    }
    if (!blocked && input.roll.id === DND_5E_SRD_SNEAK_ATTACK_DAMAGE_ROLL_ID && continuation.sourceDamageType) {
      const requestedDamageType = stringValue(options.effectChoice)?.toLowerCase();
      if (requestedDamageType && requestedDamageType !== continuation.sourceDamageType) blocked = { code: "continuation_damage_type_mismatch", reason: `Sneak Attack must use the triggering weapon's ${continuation.sourceDamageType} damage type.` };
      else { metadata.damageType = continuation.sourceDamageType; metadata.damageTypeOptions = [continuation.sourceDamageType]; options.effectChoice = continuation.sourceDamageType; }
    }
  }
  if (!blocked) blocked = dnd5eSrdWeaponMasteryPreflight({ actor: input.actor, data: actorData, ...(requestedItem ? { item: requestedItem } : {}), roll: { id: input.roll.id, metadata }, targets: targetInputs.map((target) => ({ ...target, armorClass: dnd5eSrdTargetArmorClass(target, target.actor, input.combat), proneImmune: dnd5eSrdConditionImmunities(target.actor, target.items).includes("prone") })), combat: input.combat, options: options.weaponMastery });
  const resolutionRoll = { ...input.roll, formula, metadata };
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
  if (weapon && rolls.length > 1 && (nick || actionKind !== "action") && !blocked) {
    blocked = { code: "attack_limit", reason: "Choose one target for this additional attack." };
  }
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

  if (light && !blocked && input.combat && lightWeaponId) {
    const extra = applyLightExtraAttack(actorData, input.actor.id, input.combat, lightWeaponId, nick ? "nick" : "bonus");
    actorData = extra.data; actionLedger = extra.ledger;
    blocked = extra.blocked;
  }
  if (actionKind === "action" && !blocked && !nick && input.combat) {
    // Cleave supplies a distinct secondary strike, not a second ordinary attack.
    const cleave = options.weaponMastery?.use && stringValue(metadata.mastery)?.toLowerCase() === "cleave"
      && rolls.slice(1).some((roll) => roll.targetActorId === options.weaponMastery?.secondaryTargetActorId);
    const actionResult = applyDnd5eSrdStandardActionUse(actorData, input.actor.id, input.roll.id, input.combat, now, {
      attacksPerAction: dnd5eSrdAttacksPerAction(input.actor),
      attempts: rolls.length - (cleave ? 1 : 0),
      weapon, lightWeaponId,
      loading: weapon && normalizeStringArray(requestedItem?.data.properties).some((property) => property.toLowerCase() === "loading"),
      magic: requestedItem?.type === "spell" || metadata.magicAction === true || /^magic( action)?$/i.test(stringValue(metadata.action) ?? "")
    });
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
      usage = useDnd5eSrdAction({ ...input.actor, data: actorData }, items, input.roll.id, options, weapon ? rolls.length : 1);
      actorData = cloneJsonRecord(usage.data);
      // Only actual casts count, never slot conversions, recovery or free uses.
      const castsSpell = requestedItem?.type === "spell" || classSpellActions.has(input.roll.id);
      if (castsSpell && usage.consumed.some(({ type }) => type === "spellSlot" || type === "pactSlot")) {
        const cast = applyDnd5eSrdSlotCast(actorData, input.actor.id, input.combat);
        actorData = cast.data;
        actionLedger = cast.ledger;
        blocked = cast.blocked;
      }
      for (const updatedItem of usage.items) itemUpdates.set(updatedItem.id, updatedItem);
    } catch (error) {
      blocked = {
        code: "resource_unavailable",
        reason: error instanceof Error ? error.message : "System action resources are unavailable"
      };
    }
  }
  if (!blocked && actionKind === "reaction" && requestedItem && usage?.consumed.some(({ type }) => type === "spellSlot" || type === "pactSlot")) {
    actorData = dnd5eSrdWithShield({ ...input.actor, data: actorData }, requestedItem, input.combat).data;
  }
  if (input.roll.id === DND_5E_SRD_ACTION_SURGE_ROLL_ID && usage && !blocked) {
    const actionSurge = grantDnd5eSrdActionSurge(actorData, input.actor.id, input.roll.id, input.combat, now);
    actorData = actionSurge.data; actionLedger = actionSurge.ledger;
    auditEvents.push(...actionSurge.auditEvents);
    if (actionSurge.blocked) blocked = actionSurge.blocked;
  }
  if (blocked && (light || blocked.code === "spell_slot_cast" || blocked.code === "action_surge_already_used" ||
      blocked.code === "action_surge_out_of_turn" || blocked.code === "resource_unavailable")) {
    // A failed spend must not preview a consumed action, ammunition or hit ticket.
    actorData = cloneJsonRecord(input.actor.data);
    actionLedger = input.combat ? dnd5eSrdTurnActionLedger(actorData, input.combat, input.actor.id) : undefined;
    usage = undefined;
    itemUpdates.clear();
    auditEvents.length = 0;
  }
  if (!blocked) {
    const rage = resolveDnd5eSrdRageLifecycle({ actor: { ...input.actor, data: actorData }, items, roll: { id: input.roll.id, metadata }, targetActorIds: targetInputs.map((target) => target.actor.id), combat: input.combat, now });
    actorData = rage.data;
    effects.push(...rage.effects); conditions.push(...rage.conditions); warnings.push(...rage.warnings); auditEvents.push(...rage.auditEvents); concentrationCleanups.push(...rage.concentrationCleanups);
    if (rage.blocked) blocked = rage.blocked;
  }
  if (!blocked) {
    const masteryTargets = targetInputs.map((target) => { const actor = targetActorForResolution(target); return { ...target, actor, armorClass: dnd5eSrdTargetArmorClass(target, actor, input.combat), proneImmune: dnd5eSrdConditionImmunities(actor, target.items).includes("prone") }; });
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
    const attackTargets = targetInputs.map((target, index) => ({
        d20Mode: rolls[index]?.d20Mode,
        actorId: target.actor.id,
        rollTotal: target.rollTotal,
        naturalD20: target.naturalD20,
        armorClass: dnd5eSrdTargetArmorClass(target, target.actor, input.combat),
        criticalHitsBecomeNormalHits: dnd5eSrdCriticalHitsBecomeNormalHits(target.actor, target.items ?? [])
    }));
    const grant = dnd5eSrdContinuationGrantForRoll({
      roll: resolutionRoll,
      available: dnd5eSrdQuickRolls(input.actor, items),
      ...(requestedItem ? { requestedItem } : {}),
      targets: attackTargets,
      ...(continuationSlotLevel !== undefined ? { spellSlotLevel: continuationSlotLevel } : {}),
      omitPositiveModifier,
      sneakAttackEligible: options.sneakAttackEligible
    });
    if (metadata.effectKind === "attack" && attackTargets.some((target) => target.rollTotal !== undefined)) {
      metadata.criticalOutcomes = grant?.criticalOutcomes ??
        dnd5eSrdResolvedAttacks(resolutionRoll, attackTargets).map(({ criticalOutcome }) => criticalOutcome);
    }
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

  // Inventory changes advance the owner revision too, including an item-only use outside combat.
  if (itemUpdates.size > 0 || JSON.stringify(actorData) !== JSON.stringify(input.actor.data)) {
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
  const withBonus = applySmiteBonus(roll, target?.actor);
  const effectiveRoll = criticalHit && dnd5eSrdRollEffectType(roll) === "damage"
    ? { ...withBonus, formula: dnd5eSrdCriticalDamageFormula(withBonus.formula), metadata: { ...metadata, criticalHit: true } }
    : withBonus;
  const targetAware = dnd5eSrdTargetAwareRoll(actor, target?.actor, effectiveRoll, target?.weaponTargeting);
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

export function dnd5eSrdTargetArmorClass(target: RulesResolutionTargetInput, actor = target.actor, combat?: Combat): number {
  const base = dnd5eSrdArmorClassSheetData(actor, dnd5eSrdArmorClass(actor, target.items ?? [])).armorClass;
  return base + (target.weaponTargeting?.coverBonus ?? 0) + (dnd5eSrdShieldActive(actor, combat) ? 5 : 0);
}

function dnd5eSrdTargetAwareRoll(actor: Actor, target: Actor | undefined, roll: QuickRoll, map?: Dnd5eSrdWeaponTargeting): { formula: string; d20Mode?: RulesD20Mode; advantageSources: string[]; disadvantageSources: string[] } {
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
  // Preserve training, feature and table rule modifiers already on the
  // owned roll. Being seen cancels the Invisible attack benefit.
  const advantageSources = map ? normalizeStringArray(roll.metadata?.advantageSources)
    .filter(label => !map.targetCanSeeSource || label !== dnd5eSrdD20SourceLabel("invisible")) : [];
  const disadvantageSources = map ? normalizeStringArray(roll.metadata?.disadvantageSources) : [];
  const masterySources = dnd5eSrdWeaponMasteryRollModeSources(actor, target);
  advantageSources.push(...masterySources.advantageSources);
  disadvantageSources.push(...masterySources.disadvantageSources);
  for (const effect of dnd5eSrdConditionEffects(normalizeConditionRecords(actor.data.conditions))) {
    if (map?.targetCanSeeSource && effect.id === "invisible") continue;
    const source = dnd5eSrdCompendiumEntry(effect.sourceId)?.name ?? titleCaseWords(effect.sourceId);
    if (stringValue(effect.data.attackRolls) === "advantage" || stringValue(effect.data.attackRollsWhileSourceVisible) === "advantage") advantageSources.push(source);
    if (stringValue(effect.data.attackRolls) === "disadvantage" || stringValue(effect.data.attackRollsWhileSourceVisible) === "disadvantage") disadvantageSources.push(source);
  }
  let prone = false;
  if (target) {
    for (const effect of dnd5eSrdConditionEffects(normalizeConditionRecords(target.data.conditions))) {
      if (map?.sourceCanSeeTarget && effect.id === "invisible") continue;
      if (effect.id === "prone") prone = true;
      const source = dnd5eSrdCompendiumEntry(effect.sourceId)?.name ?? titleCaseWords(effect.sourceId);
      if (stringValue(effect.data.attacksAgainst) === "advantage") advantageSources.push(`${target.name}: ${source}`);
      if (stringValue(effect.data.attacksAgainst) === "disadvantage") disadvantageSources.push(`${target.name}: ${source}`);
    }
  }
  if (map) {
    const { mode, d20, advantageSources: high, disadvantageSources: low } = dnd5eSrdWeaponRollMode(advantageSources, disadvantageSources, map, prone);
    return { formula: roll.formula.replace(/^(?:1d20|2d20k[hl]1)/i, d20), d20Mode: mode, advantageSources: high, disadvantageSources: low };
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

/** Use the same turn ledger and incapacity check for a GM-authored reaction and a sheet action. */
export function dnd5eSrdRuleReaction(actor: Actor, combat: Combat, now: string) {
  const blocked = dnd5eSrdResolutionBlock(actor, "reaction");
  if (blocked) return { data: actor.data, blocked };
  return dnd5eSrdApplyReactionUse(actor.data, actor.id, "table-reaction", combat, now);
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
        message: "Reaction used until the start of this actor’s next turn",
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

export function dnd5eSrdActorDamageDefenses(actor: Actor, items: Item[] = []): { resistance: string[]; immunity: string[]; vulnerability: string[] } {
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
  if (roll.id.startsWith("homebrew-")) {
    const kind = roll.metadata?.effectKind;
    return kind === "damage" || kind === "healing" ? kind : undefined;
  }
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
  const state = dnd5eSrdAttunementStateForData(actor.data);
  if (state.attunedItemIds.includes(normalizedItemId) === attuned) return { ...actor.data };
  if (attuned) {
    if (!dnd5eInventoryMetadata(item).quantity) throw new Error(`${item.name} is not in stock`);
    const prerequisite = dnd5eSrdAttunementPrerequisite(actor, item, options.items);
    if (!prerequisite.eligible && !stringValue(options.overrideReason)?.trim()) throw new Error(prerequisite.reason ?? `${actor.name} does not meet the attunement prerequisite for ${item.name}`);
  } else {
    const itemData = recordValue(item.data);
    if ((booleanValue(itemData.cursed) || booleanValue(itemData.cursePersistsAfterRemovingShield) || booleanValue(itemData.cannotUnattune) || booleanValue(itemData.cannotVoluntarilyEndAttunement)) && !options.breakCurse) {
      throw new Error(`${item.name || normalizedItemId} is cursed and cannot be unattuned until the curse is broken`);
    }
  }
  const nextIds = state.attunedItemIds.filter((candidate) => candidate !== normalizedItemId);
  if (attuned) nextIds.push(normalizedItemId);
  const overrideReason = attuned ? stringValue(options.overrideReason)?.trim() : state.overrideReason;
  if (attuned && nextIds.length > state.limit && !overrideReason) {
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
export function dnd5eSrdAttunementPrerequisite(actor: Actor, item: Item, items: readonly Item[] = []): Dnd5eSrdAttunementPrerequisiteResult {
  const entryId = stringValue(item.data.compendiumId);
  if (entryId && items.length) {
    const attuned = dnd5eSrdAttunementState(actor).attunedItemIds;
    if (items.some((other) => other.id !== item.id && other.actorId === actor.id && other.campaignId === actor.campaignId &&
        other.systemId === actor.systemId && other.data.compendiumId === entryId && attuned.includes(other.id))) {
      return { supported: true, eligible: false, reason: `${actor.name} is already attuned to another copy of ${item.name}` };
    }
  }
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

export function dnd5eSrdItemRequiresAttunement(item: Item): boolean {
  const data = recordValue(item.data);
  return booleanValue(data.requiresAttunement) || Boolean(stringValue(data.attunementRequirement));
}

export function dnd5eSrdItemModifiersAreActive(actor: Actor, item: Item): boolean {
  if (!dnd5eSrdItemRequiresAttunement(item)) return true;
  return dnd5eSrdAttunementStateForData(actor.data).activeAttunedItemIds.includes(item.id);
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
  } else if (item && (item.type === "item" || dnd5eInventoryItem(item)) && rollId.startsWith(`item-${item.id}-`) && booleanValue(recordValue(item.data).consumable)) {
    const itemData = recordValue(item.data);
    const tracked = dnd5eInventoryItem(item);
    const quantity = tracked ? dnd5eInventoryMetadata(item).quantity : Math.floor(itemQuantity(itemData));
    if (quantity < 1) throw new Error(`${item.name} has no remaining uses`);
    const remaining = quantity - 1;
    updatedItems.push(tracked ? dnd5eInventoryApplyPatch(item, { quantity: remaining }) : { ...item, data: { ...itemData, quantity: remaining } });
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

export function useDnd5eSrdAction(actor: Actor, items: Item[] = [], rollId: string, options: SystemActionUseOptions = {}, attackCount = 1): SystemActionUseResult {
  const requestedItem = actionItemForRoll(actor, items, rollId, ["spell", "item"]);
  if (requestedItem && dnd5eInventoryItem(requestedItem) && !dnd5eInventoryMetadata(requestedItem).quantity) {
    throw new Error(`${requestedItem.name} has no remaining uses`);
  }
  const rageBlock = dnd5eSrdRageActionBlock(actor, requestedItem, { id: rollId });
  if (rageBlock) throw new Error(rageBlock.reason);
  const castingProblem = dnd5eSrdCastingProblem(actor, requestedItem, rollId, options);
  if (castingProblem) throw new Error(castingProblem.reason);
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
    const spellSlots = dnd5eSrdActionSpellSlots(actor, className, level);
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
    if (options.usePactSlot) return spendDnd5eSrdPactSlot(actor, rollId, dnd5eSrdClassLevel(actor, "Warlock"));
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
    const spellSlots = dnd5eSrdActionSpellSlots(actor, className, level);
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
    const result = consumeResourcePool(resources, paladinChannelKey(actor.data), 1, "Channel Divinity", "resource");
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
    const spellSlots = dnd5eSrdActionSpellSlots(actor, className, level);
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
    const spellSlots = dnd5eSrdActionSpellSlots(actor, className, level);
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
    const cost = dnd5eSrdCreateSpellSlotCost(slotLevel, dnd5eSrdClassLevel(actor, "Sorcerer"));
    const resources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
    const spellSlots = dnd5eSrdActionSpellSlots(actor, className, level);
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
    const { classes, warlockLevels, pactSlots } = dnd5eSrdMulticlassSpellcasting(actor);
    const key = `level${dnd5eSrdWarlockPactMagicSlotLevel(warlockLevels)}`;
    const slot = pactSlots[key];
    if (!slot || slot.current >= slot.max) throw new Error("Pact Magic spell slots are already full");
    const resources = normalizeDnd5eSrdResources(actor.data.resources, "Warlock", warlockLevels, actor.data, { raiseMaxToDefault: true });
    const cunning = consumeResourcePool(resources, "magicalCunning", 1, "Magical Cunning", "resource");
    const current = Math.min(slot.max, slot.current + dnd5eSrdMagicalCunningLimit(warlockLevels));
    const pool = classes.length > 1 ? "pactSlots" : "spellSlots";
    return {
      systemId: DND_5E_SRD_SYSTEM_ID,
      actorId: actor.id,
      rollId,
      consumed: [cunning.consumed],
      data: { ...actor.data, resources: cunning.pools, [pool]: { [key]: { ...slot, current } } },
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
    const spellSlots = dnd5eSrdActionSpellSlots(actor, className, level);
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
      const spellSlots = dnd5eSrdActionSpellSlots(actor, className, level);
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
    const spellSlots = dnd5eSrdActionSpellSlots(actor, className, level);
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
    const spellSlots = dnd5eSrdActionSpellSlots(actor, className, level);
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
      const spellSlots = dnd5eSrdActionSpellSlots(actor, className, level);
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
  const usage = useGenericFantasyAction(actor, actionItems, rollId, options);
  const chargeCost = requestedItem?.data.chargeCost;
  if (requestedItem && rollId === `item-${requestedItem.id}-effect` && !requestedItem.data.consumable &&
      typeof chargeCost === "number" && chargeCost > 0 && dnd5eGearUses(requestedItem)?.kind === "charges") {
    const charged = dnd5eInventoryApplyPatch(requestedItem, { adjustUses: -chargeCost });
    usage.items.push(charged);
    usage.consumed.push({ type: "resource", key: requestedItem.id, label: `${requestedItem.name} charges`, amount: chargeCost, remaining: dnd5eGearUses(charged)!.current });
  }
  if (requestedItem && rollId === `item-${requestedItem.id}-attack`) {
    const stack = dnd5eAttackAmmunition(requestedItem, items, attackCount);
    if (stack) {
      if (!actionItems.some((item) => item.id === stack.id)) throw new Error(`${stack.name} is not available for this attack`);
      usage.items.push(stack);
      usage.consumed.push({ type: "itemQuantity", key: stack.id, label: stack.name, amount: attackCount, remaining: dnd5eInventoryMetadata(stack).quantity });
    }
  }
  return { ...usage, systemId: DND_5E_SRD_SYSTEM_ID };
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
    itemData: { ...dnd5eGearStack(entry.data, purchaseQuantity), compendiumId: entry.id, purchasedForGp: totalCostGp }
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

function dnd5eSrdProficiencyBonus(actor: Actor): number {
  return dnd5eSrdProficiencyBonusForLevel(dnd5eSrdCharacterLevel(actor), actor.data.proficiencyBonus);
}

function dnd5eSrdProficiencyBonusForLevel(level: number, explicit: unknown): number {
  return Math.max(2, Math.floor(numericValue(explicit, 2 + Math.floor((Math.max(1, level) - 1) / 4))));
}

function dnd5eSrdSaveProficiencies(actor: Actor): string[] {
  return dnd5eSrdSaveProficienciesForClass(stringValue(actor.data.class), actor.data.saveProficiencies);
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
  const species = stringValue(recordValue(data.origin).speciesId) ?? stringValue(data.species);
  return species?.toLowerCase() === "dwarf" || normalizeStringArray(data.features).includes("Dwarven Toughness");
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
    ...divineSmiteEffect(),
    spellSlotLevel: 1,
    upcast: "+1d8 per spell slot level above 1",
    freeCastResource: dnd5eSrdHasPaladinsSmite(actor) ? "paladinsSmite" : undefined,
    ...(dnd5eSrdHasDevotionSmiteProtection(actor) ? { smiteOfProtection: dnd5eSrdDevotionSmiteProtectionMetadata() } : {}),
    recovery: "long"
  };
}

function dnd5eSrdDevotionSacredWeaponMetadata(actor: Actor): Record<string, unknown> {
  return {
    resource: paladinChannelKey(actor.data),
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
    spellSaveDc: dnd5eSrdSpellSaveDc(actor, "charisma") + 1,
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
  return { resource: "dragonCompanion", action: "Magic", spell: "summon-dragon", freeCasting: true, materialComponents: false, canRemoveConcentration: true, modifiedDuration: "1 minute", recovery: "long", controlledCreature: { profile: "dragon-companion", kind: "summon", duration: { mode: "minutes", amount: 1 }, concentration: false, initiative: { mode: "shared" }, command: { required: false, action: "none" }, actor: { name: "Draconic Spirit", type: "dragon", hp: { base: 50, perSlotAbove: 10, baseSlotLevel: 5 } } } };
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
    save: { ability: "charisma", dc: dnd5eSrdSpellSaveDc(actor, "charisma") },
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

/** Feature costs (Divine Smite, Flexible Casting, etc.) share the same
 * multiclass table as spells. Keep explicitly created temporary slots. */
function dnd5eSrdActionSpellSlots(actor: Actor, className: string, level: number) {
  const classes = dnd5eSrdActorClassLevels(actor);
  if (classes.length < 2) return normalizeDnd5eSrdSpellSlots(actor.data.spellSlots, className, level, { raiseMaxToDefault: true });
  return normalizeResourcePools(actor.data.spellSlots, dnd5eSrdMulticlassSpellSlots(classes, actor), { raiseMaxToDefault: true });
}

function dnd5eSrdAvailableSpellSlotLevels(actor: Actor): number[] {
  const className = stringValue(actor.data.class) || "Sorcerer";
  const slots = dnd5eSrdActionSpellSlots(actor, className, numericValue(actor.data.level, 1));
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
    requirements: ["Finesse or Ranged weapon", "Advantage or a non-Incapacitated ally within 5 feet of the target", "No Disadvantage"],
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
  return 8 + dnd5eSrdProficiencyBonus(actor) + genericFantasyAttributeModifier(actor, abilityOverride || dndHomebrewCastingAbility(actor, className) || dnd5eSrdPrimaryAbility(className));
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

function dnd5eSrdChampionCriticalLabel(minimumD20: number): string {
  return minimumD20 <= 18 ? "Superior Critical" : "Improved Critical";
}

function dnd5eSrdChampionCriticalMinimumD20(actor: Actor): number {
  if (dnd5eSrdHasChampionSuperiorCritical(actor)) return 18;
  if (dnd5eSrdHasChampionImprovedCritical(actor)) return 19;
  return 20;
}

function dnd5eSrdChampionCriticalMetadata(minimumD20: number): Record<string, unknown> & { minimumD20: number; range: string } {
  return {
    feature: dnd5eSrdChampionCriticalLabel(minimumD20),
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

function dnd5eSrdWeaponAttackAbility(actor: Actor, data: Record<string, unknown>, monkWeapon: boolean): string {
  const ability = stringValue(data.ability) || "strength";
  if (!monkWeapon && !normalizeStringArray(data.properties).some((property) => property.toLowerCase() === "finesse")) return ability;
  return genericFantasyAttributeModifier(actor, "dexterity") > genericFantasyAttributeModifier(actor, ability) ? "dexterity" : ability;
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
  const weaponCategory = (stringValue(data.weaponCategory) || "simple").toLowerCase();
  if (weaponCategory === "simple") return 1;
  const classes = dnd5eSrdActorClassLevels(actor);
  if (!classes.length || classes.some(({ className }) => ["Barbarian", "Fighter", "Paladin", "Ranger"].includes(className))) return 1;
  const explicitProficiencies = weaponProficiencies();
  if (explicitProficiencies.size && dnd5eSrdWeaponMatchesProficiency(explicitProficiencies, data)) return 1;
  // Rogue and Monk do not grant their weapon training on a later multiclass entry.
  if (classes[0]?.className === "Rogue" || classes[0]?.className === "Monk") {
    const properties = normalizeStringArray(data.properties).map((property) => property.toLowerCase());
    if (classes[0].className === "Monk") return properties.includes("light") && data.weaponKind === "melee" ? 1 : 0;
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
  const beforeResources = normalizeDnd5eSrdResources(actor.data.resources, className, level, actor.data, { raiseMaxToDefault: true });
  const afterResources = normalizeDnd5eSrdResources(data.resources, className, level, data, { raiseMaxToDefault: true });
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
  const afterResources = normalizeDnd5eSrdResources(data.resources, className, level, data, { raiseMaxToDefault: true });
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
  if (paladinChannelKey(actor.data) === "paladinChannelDivinity") limited.paladinChannelDivinity = 1;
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
    if (!dnd5eSrdRitualSource(actor, item)) throw new Error(`${item.name} is not an eligible ritual`);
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
  return spendDnd5eSrdPactSlot(actor, rollId, warlockLevel);
}

function spendDnd5eSrdPactSlot(actor: Actor, rollId: string, warlockLevel: number): SystemActionUseResult {
  const slotLevel = dnd5eSrdWarlockPactMagicSlotLevel(warlockLevel);
  const slotPool = dnd5eSrdActorClassLevels(actor).length > 1 ? "pactSlots" : "spellSlots";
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
  const classes = dnd5eSrdActorClassLevels({ data });
  if (!classes.length) classes.push({ className, level });
  const total = classes.reduce((sum, entry) => sum + entry.level, 0);
  return dnd5eSrdCombinedClassResources(value, classes, data, total, options);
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

function dnd5eSrdBardicInspirationMax(data: Record<string, unknown>): number {
  const attributes = recordValue(data.attributes);
  return Math.max(1, abilityModifier(numericValue(attributes.charisma, 16)));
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

function dnd5eSrdMagicalCunningLimit(level: number): number {
  const normalized = Math.max(1, Math.floor(level));
  const maxSlots = dnd5eSrdWarlockPactMagicSlotCount(normalized);
  return normalized >= 20 ? maxSlots : Math.ceil(maxSlots / 2);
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
  return dnd5eSrdMulticlassSpellSlots([{ className, level: Math.max(1, level) }]);
}

function defaultDnd5eSrdWarlockPactMagicSlots(level: number): Record<string, Record<string, unknown>> {
  const slotLevel = dnd5eSrdWarlockPactMagicSlotLevel(level);
  const slotCount = dnd5eSrdWarlockPactMagicSlotCount(level);
  return { [`level${slotLevel}`]: { current: slotCount, max: slotCount, recovery: "short" } };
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

export function dnd5eSrdActionItem(actor: Actor, items: Item[], rollId: string): Item | undefined {
  return actionItemForRoll(actor, items, rollId, ["spell", "item"]);
}

function actionItemForRoll(actor: Actor, items: Item[], rollId: string, prefixes: string[]): Item | undefined {
  // Imported identifiers can contain dashes. A shorter prefix must not spend a different stack.
  let matched: Item | undefined;
  for (const item of items) {
    if (matched && item.id.length <= matched.id.length) continue;
    if (!itemBelongsToActor(actor, item) || item.campaignId !== actor.campaignId || item.systemId !== actor.systemId) continue;
    if (prefixes.some((prefix) => rollId.startsWith(`${prefix}-${item.id}-`))) matched = item;
  }
  return matched;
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
