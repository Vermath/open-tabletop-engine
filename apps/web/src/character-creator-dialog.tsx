import "./character-creator.css";
import { observePanelViewport } from "./movable-panel.js";
import { dnd5eAbilities, dnd5eStandardArray } from "@open-tabletop/api-contracts/domain-types";
import { characterScoreIssue, pointBuyBudget, pointBuyCost, rolledScore, type CharacterScoreRoll } from "@open-tabletop/api-contracts/character-scores";
import { CreatorCards, CreatorChecks, CreatorGuide, CreatorSection, CreatorSteps } from "./character-creator-parts.js";
import { backgroundGuides, classGuides, featGuides, gnomeLineageGuides, masteryGuides, skillGuides, speciesGuides, traitGuides } from "./character-guide.js";
import { CharacterCreatorScores, type ScoreRollError } from "./character-creator-scores.js";
import { validPlayerCharacterCreation, type CharacterChoices, type CharacterPlan, type CharacterPlanChoices, type PlayerCharacterCreation } from "@open-tabletop/api-contracts/character-plans";
import { type PlayerCreator, useStartingPositions } from "./player-character.js";
import { planChoices, planDraft, planEditor, sendCharacterPlan, type CharacterPlanAccess, type PlanEditor } from "./character-plan.js";
import { CharacterPlanInbox, CharacterPlanUnavailable, DownloadPlan, LoadPlan, PlanFeedback } from "./character-plan-panel.js";
import { classPriorities, classSuggestion, classSuggestions, suggestCharacter, suggestCharacterName, suggestScores } from "./character-recommendations.js";
import { initialScoreChoices, previewCreatorAbilityScores, scoreLabels, selectedScores, validDraftScores, validStandardAssignment, type ScoreChoices } from "./character-score-state.js";
import { CharacterSheetPreview, type CharacterCreatorRulesPreview, type SheetIdentity } from "./character-sheet-preview.js";
export type { CharacterCreatorRulesPreview } from "./character-sheet-preview.js";
export { previewCreatorAbilityScores, swapCreatorScore as swapCreatorStandardArrayScore, validStandardAssignment as validCreatorStandardArrayAssignment } from "./character-score-state.js";
import {
  Axe, BookOpen, BowArrow, ChevronLeft, ChevronRight, Flame, Hand, Leaf, Music, Orbit, ShieldCheck,
  ShieldPlus, Shuffle, Swords, Trash2, UserPlus, VenetianMask, WandSparkles, X, type LucideIcon
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { Actor, Dnd5eAbility, Dnd5eAbilityScoreMethod } from "@open-tabletop/core";
import { CharacterArtPicker, useCharacterArt, type CharacterArtContext, type CharacterArtwork } from "./character-art.js";
import { ApiError, type CampaignMemberInfo, type CharacterTemplateInfo, type Snapshot } from "./api.js";
import { newCreationKey, validCreationKey, type CollectionCreation } from "./creation-receipt.js";
import { characterDraftStore, type CharacterDraftStore } from "./character-draft-store.js";
import type { DraftWriteStatus } from "./local-draft-storage.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { errorMessage, prettyOriginId } from "./sheet-format.js";
import { t } from "./i18n.js";


export type CharacterOriginsInfo = {
  standardArray?: { abilities: Dnd5eAbility[]; values: number[] };
  backgrounds: Array<{ id: string; name: string; abilityScores: string[]; feat: string; skillProficiencies: string[]; toolProficiencies: string[]; startingGp: number; summary?: string }>;
  species: Array<{ id: string; name: string; size: string; speed: number; traits: string[]; senses?: string[]; summary?: string }>;
  draconicAncestors: Array<{ id: string; name: string; damageType: "acid" | "cold" | "fire" | "lightning" | "poison" }>;
  giantAncestries: Array<{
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
  }>;
  classSkillChoices: Array<{ templateId: string; className: string; count: number; skillIds: string[] }>;
  languages: Array<{ id: string; label: string; category: "standard" | "rare" }>;
  originLanguageChoice: { count: number; fixedLanguageIds: string[]; languageIds: string[] };
  classLanguageChoices: Array<{ templateId: string; className: string; count: number; fixedLanguageIds: string[]; languageIds: string[] }>;
  classStartingEquipment: Array<{
    templateId: string;
    className: string;
    packages: Array<{
      id: string;
      label: string;
      gp: number;
      grants: Array<{ entryId: string; quantity?: number; data?: Record<string, unknown> }>;
      choices: Array<{ id: string; label: string; count: 1; optionIds: string[]; matchSelection?: "class-tool-proficiency" | "background-tool-proficiency" }>;
    }>;
    toolProficiencyChoice: { count: number; optionIds: string[] };
    fixedToolProficiencyIds: string[];
    sourcePage: number;
    sourcePdfPage: number;
  }>;
  backgroundStartingEquipment: Array<{
    backgroundId: string;
    backgroundName: string;
    packages: Array<{
      id: string;
      label: string;
      gp: number;
      grants: Array<{ entryId: string; quantity?: number; data?: Record<string, unknown> }>;
      choices: Array<{ id: string; label: string; count: 1; optionIds: string[]; matchSelection?: "class-tool-proficiency" | "background-tool-proficiency" }>;
    }>;
    toolProficiencyChoice: { count: number; optionIds: string[] };
    sourcePage: number;
    sourcePdfPage: number;
  }>;
  weaponMasteryOptions: Array<{ id: string; name: string; weaponCategory: "simple" | "martial"; weaponKind: "melee" | "ranged"; properties: string[]; mastery: string }>;
  classWeaponMasteryChoices: Array<{ templateId: string; className: string; count: number; weaponIds: string[]; sourcePage: number; sourcePdfPage: number }>;
  spellOptions: Array<{ id: string; name: string; level: 0 | 1; classes: string[]; ritual: boolean; summary?: string; school?: string; castingTime?: string; range?: string }>;
  classSpellChoices: Array<{ templateId: string; className: string; spellcastingAbility?: "intelligence" | "wisdom" | "charisma"; cantripCount: number; preparedSpellCount: number; spellbookSpellCount: number; cantripIds: string[]; levelOneSpellIds: string[]; alwaysPreparedSpellIds: string[]; slotPool: "none" | "spellcasting" | "pact-magic"; slotCount: number; slotRecovery: "none" | "long" | "short"; changeTiming: "none" | "long-rest" | "class-level"; sourcePage: number; sourcePdfPage: number }>;
  levelOneClassFeatureChoices: Array<{ templateId: string; field: string; count: number; optionIds: string[]; sourcePage: number; sourcePdfPage: number }>;
  fightingStyles: Array<{ id: string; name: string; summary: string }>;
  divineOrders: Array<{ id: string; name: string; summary: string }>;
  primalOrders: Array<{ id: string; name: string; summary: string }>;
  eldritchInvocations: Array<{ id: string; name: string; minimumWarlockLevel: number; grantedSpellId?: string; pactTomeCantripCount?: number; pactTomeRitualCount?: number; summary: string }>;
  originFeatOptions: Array<{ id: string; name: string; magicInitiateClass?: "cleric" | "druid" | "wizard"; cantripCount?: 2; levelOneSpellCount?: 1; skilledProficiencyCount?: 3 }>;
  skilledProficiencyOptions: Array<{ id: string; label: string; category: "skill" | "tool" }>;
  elfLineages: Array<{ id: string; name: string; cantrip: string; level3Spell: string; level5Spell: string }>;
  gnomeLineages: Array<{ id: string; name: string }>;
  tieflingLegacies: Array<{ id: string; name: string; resistance: string }>;
  highElfCantrips: string[];
  skills: Array<{ id: string; label: string; ability: string }>;
  originFeats: string[];
  spellcastingAbilities: string[];
  /** Classes the GM added to this campaign, and where each campaign option is from. */
  campaignTemplates?: CharacterTemplateInfo[];
  campaignGuides?: Record<string, { from: string; text: Record<string, string> }>;
};


export type CharacterCreateInput = CharacterChoices & {
  creationMode?: "level-one-srd";
  name: string;
  ownerUserId: string;
};

export type CharacterPreviewInput = Omit<CharacterCreateInput, "name" | "ownerUserId"> & { sourcePlanId?: string };

/** The rules engine derives a sheet using the template. Keep the draft's identity on this device. */
export function characterPreviewInput(template: CharacterTemplateInfo | undefined, input: CharacterCreateInput): CharacterPreviewInput | undefined {
  if (template?.systemId !== "dnd-5e-srd" || input.creationMode !== "level-one-srd") return;
  const { name: _name, ownerUserId: _owner, ...rules } = input;
  return rules;
}

export const characterCreatorSteps = ["Class", "Species", "Background", "Abilities", "Skills", "Spells", "Equipment", "Finish"] as const;
export type CharacterCreatorStep = typeof characterCreatorSteps[number];

export type CharacterCreatorValidationIssue = {
  step: CharacterCreatorStep;
  message: string;
};

export interface CharacterCreatorSpellOption {
  id: string;
  name: string;
  summary?: string;
  castingTime?: string;
  range?: string;
  ritual?: boolean;
}

export { updateCreatorPicks as updateCharacterCreatorSpellChoices };

function updateCreatorPicks(
  current: readonly string[],
  choiceId: string,
  checked: boolean,
  capacity: number
): string[] {
  if (!checked) return current.filter((id) => id !== choiceId);
  return [...current.filter((id) => id !== choiceId), choiceId].slice(0, capacity);
}

/** "Evocation cantrip that bursts acid." reads better as "Bursts acid." beside the spell's own facts. */
export function spellBlurb(summary: string) {
  const effect = /^[^.]*?\b(?:cantrip|spell|ritual|reaction) that (.+)$/.exec(summary)?.[1];
  return effect ? effect[0]!.toUpperCase() + effect.slice(1) : summary;
}

function spellFacts(spell: CharacterCreatorSpellOption) {
  return [spell.castingTime === "bonus" ? "bonus action" : spell.castingTime, spell.range,
    spell.ritual && !spell.castingTime?.includes("ritual") && "ritual"].filter(Boolean).join(" · ");
}

export function CharacterCreatorSpellOptions(props: {
  groupLabel: string;
  spells: readonly CharacterCreatorSpellOption[];
  selectedSpellIds: readonly string[];
  capacity: number;
  /** One spell only: picking another swaps it. */
  single?: boolean;
  onSelectionChange(spellId: string, checked: boolean): void;
}) {
  const id = useId();
  return (
    <div className="creator-skill-options creator-spells" role="group" aria-label={t("{0} choices", props.groupLabel)}>
      {props.spells.map((spell) => {
        const checked = props.selectedSpellIds.includes(spell.id);
        const facts = spellFacts(spell);
        return (
          <label key={spell.id}>
            <input
              aria-label={`${props.groupLabel}: ${spell.name}`}
              aria-describedby={spell.summary ? id + spell.id : undefined}
              type="checkbox"
              checked={checked}
              disabled={!checked && !props.single && props.selectedSpellIds.length >= props.capacity}
              onChange={(event) => props.onSelectionChange(spell.id, event.currentTarget.checked)}
            />
            <span>{spell.name}{facts && <em>{facts}</em>}{spell.summary && <small id={id + spell.id}>{spellBlurb(spell.summary)}</small>}</span>
          </label>
        );
      })}
    </div>
  );
}

export interface StoredCharacterCreatorDraft {
  templateId: string;
  /** The page in the four-page creator: class, origin, background, finish. Earlier versions read only this. */
  stepIndex: number;
  /** The page in this creator. */
  step?: CharacterCreatorStep;
  input: CharacterCreateInput;
  scoreChoices?: ScoreChoices;
  pending?: { systemId: string; idempotencyKey: string; playerCreation?: PlayerCharacterCreation };
  planSendUnconfirmed?: true;
}

const unconfirmedPlanNotice = "Your GM may already have this plan. Check Party or your shared plan before sending again.";

const characterCreatorStringFields = [
  "name",
  "ownerUserId",
  "backgroundId",
  "speciesId",
  "draconicAncestry",
  "giantAncestry",
  "skillProficiency",
  "originFeat",
  "elfLineage",
  "elfCantrip",
  "gnomeLineage",
  "tieflingLegacy",
  "speciesSpellcastingAbility",
  "classEquipmentPackageId",
  "backgroundEquipmentPackageId",
  "backgroundToolProficiencyChoice",
  "backgroundMagicInitiateSpell",
  "backgroundMagicInitiateAbility",
  "originFeatMagicInitiateSpell",
  "originFeatMagicInitiateAbility",
  "fightingStyle",
  "divineOrder",
  "primalOrder",
  "eldritchInvocation"
] as const satisfies ReadonlyArray<keyof CharacterCreateInput>;

export const dnd5eCreatorAbilities: readonly Dnd5eAbility[] = dnd5eAbilities;
export const dnd5eCreatorStandardArray: readonly number[] = dnd5eStandardArray;

const characterCreatorStringArrayFields = [
  "classSkillProficiencies",
  "originLanguageChoices",
  "classLanguageChoices",
  "classToolProficiencyChoices",
  "weaponMasteryChoices",
  "classCantripChoices",
  "classPreparedSpellChoices",
  "wizardSpellbookChoices",
  "backgroundMagicInitiateCantrips",
  "originFeatMagicInitiateCantrips",
  "skilledProficiencyChoices",
  "rogueExpertiseChoices",
  "pactTomeCantripChoices",
  "pactTomeRitualChoices"
] as const satisfies ReadonlyArray<keyof CharacterCreateInput>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isStringRecord(value: unknown): boolean {
  return isRecord(value) && Object.values(value).every((entry) => typeof entry === "string");
}

function isNumberRecord(value: unknown): boolean {
  return isRecord(value) && Object.values(value).every((entry) => typeof entry === "number" && Number.isFinite(entry));
}

export function storedCharacterCreatorDraft(value: unknown): StoredCharacterCreatorDraft | undefined {
  if (!isRecord(value)) return undefined;
  const draft = value as Partial<StoredCharacterCreatorDraft>;
  if (typeof draft.templateId !== "string" || draft.templateId.length === 0 || !Number.isInteger(draft.stepIndex) || (draft.stepIndex ?? -1) < 0 || (draft.stepIndex ?? 4) > 3 || !isRecord(draft.input)) return undefined;
  if (draft.step !== undefined && !characterCreatorSteps.includes(draft.step)) return undefined;
  if (draft.planSendUnconfirmed !== undefined && (draft.planSendUnconfirmed !== true || draft.pending !== undefined)) return undefined;
  if (draft.pending !== undefined && (!isRecord(draft.pending) || !validCreationKey(draft.pending.idempotencyKey)
    || typeof draft.pending.systemId !== "string" || !draft.pending.systemId
    || (draft.pending.playerCreation !== undefined && !validPlayerCharacterCreation(draft.pending.playerCreation))
    || Object.keys(draft.pending).length !== (draft.pending.playerCreation ? 3 : 2))) return undefined;
  if (Object.hasOwn(draft.input, "pendingRollKey")) return undefined;
  if (draft.input.creationMode !== undefined && draft.input.creationMode !== "level-one-srd") return undefined;
  if (!validDraftScores(draft.input, draft.scoreChoices, !!draft.pending)) return undefined;
  for (const field of characterCreatorStringFields) {
    const fieldValue = draft.input[field];
    if (fieldValue !== undefined && typeof fieldValue !== "string") return undefined;
  }
  if (typeof draft.input.name !== "string" || typeof draft.input.ownerUserId !== "string") return undefined;
  for (const field of characterCreatorStringArrayFields) {
    const fieldValue = draft.input[field];
    if (fieldValue !== undefined && (!Array.isArray(fieldValue) || !fieldValue.every((entry) => typeof entry === "string"))) return undefined;
  }
  if (draft.input.abilityScoreIncreases !== undefined && !isNumberRecord(draft.input.abilityScoreIncreases)) return undefined;
  if (draft.input.classEquipmentChoices !== undefined && !isStringRecord(draft.input.classEquipmentChoices)) return undefined;
  if (draft.input.backgroundEquipmentChoices !== undefined && !isStringRecord(draft.input.backgroundEquipmentChoices)) return undefined;
  return draft as StoredCharacterCreatorDraft;
}

export function recoverableCharacterCreatorDraft(
  draft: StoredCharacterCreatorDraft | undefined,
  templates: CharacterTemplateInfo[]
): StoredCharacterCreatorDraft | undefined {
  return draft && templates.some((template) => template.id === draft.templateId &&
    (!draft.pending || template.systemId === draft.pending.systemId)) ? draft : undefined;
}

// Without the origin catalog the template form can only preserve these two
// fields. Opening a detailed draft there would autosave a truncated character.
function needsOriginCatalog(draft: StoredCharacterCreatorDraft) {
  return Object.keys(draft.input).some((field) => field !== "name" && field !== "ownerUserId");
}

const originRecoveryNotice = "Character origin options could not load. Your saved choices are unchanged. Close and reopen the creator to try again.";

/** The Skilled feat comes after these grants, including tools fixed by the
 * class. A later background or kit change can overlap a prior selection. */
function knownBeforeSkilled(
  background: CharacterOriginsInfo["backgrounds"][number] | undefined,
  equipment: CharacterOriginsInfo["classStartingEquipment"][number] | undefined,
  value: Pick<CharacterCreateInput, "skillProficiency" | "classSkillProficiencies" | "classToolProficiencyChoices" | "backgroundToolProficiencyChoice">
) {
  const known = new Map<string, string>();
  if (background) {
    for (const id of background.skillProficiencies) known.set(id, background.name);
    if (background.id !== "soldier") for (const id of background.toolProficiencies) known.set(id, background.name);
    if (value.backgroundToolProficiencyChoice) known.set(value.backgroundToolProficiencyChoice, background.name);
  }
  if (equipment) {
    for (const id of [...equipment.fixedToolProficiencyIds, ...(value.classSkillProficiencies ?? []), ...(value.classToolProficiencyChoices ?? [])]) {
      known.set(id, equipment.className);
    }
  }
  if (value.skillProficiency) known.set(value.skillProficiency, "Human Skillful");
  return known;
}

export function validateCharacterCreatorInput(input: {
  template?: CharacterTemplateInfo;
  origins?: CharacterOriginsInfo;
  value: CharacterCreateInput;
}): CharacterCreatorValidationIssue[] {
  const issues: CharacterCreatorValidationIssue[] = [];
  const add = (step: CharacterCreatorValidationIssue["step"], message: string): void => {
    if (!issues.some((issue) => issue.step === step && issue.message === message)) issues.push({ step, message });
  };
  if (!input.template) add("Class", "Choose a class template.");
  if (!input.origins) {
    if (input.template?.systemId === "dnd-5e-srd") add("Finish", "D&D origin choices could not be loaded. Close the creator and try again.");
    return issues;
  }
  const scoreIssue = characterScoreIssue(input.value);
  if (scoreIssue) add("Abilities", scoreIssue.message);
  else if (!input.value.abilityScoreMethod || (input.value.abilityScoreMethod === "standard-array" && !validStandardAssignment(input.value.standardArrayAssignment))) {
    add("Abilities", "Assign each standard-array score exactly once across all six abilities.");
  }

  const background = input.origins.backgrounds.find((item) => item.id === input.value.backgroundId);
  const species = input.origins.species.find((item) => item.id === input.value.speciesId);
  const classSkillChoice = input.origins.classSkillChoices.find((item) => item.templateId === input.template?.id);
  const originLanguageChoice = input.origins.originLanguageChoice;
  const classLanguageChoice = input.origins.classLanguageChoices.find((item) => item.templateId === input.template?.id);
  const classEquipment = input.origins.classStartingEquipment.find((item) => item.templateId === input.template?.id);
  const backgroundEquipment = input.origins.backgroundStartingEquipment.find((item) => item.backgroundId === background?.id);
  const masteryChoice = input.origins.classWeaponMasteryChoices.find((item) => item.templateId === input.template?.id);
  const classSpellChoice = input.origins.classSpellChoices.find((item) => item.templateId === input.template?.id);
  const classSkills = input.value.classSkillProficiencies ?? [];
  if (!species) add("Species", "Choose a supported species.");
  if (!background) add("Background", "Choose a supported background.");

  const classPackage = classEquipment?.packages.find((pkg) => pkg.id === input.value.classEquipmentPackageId);
  const backgroundPackage = backgroundEquipment?.packages.find((pkg) => pkg.id === input.value.backgroundEquipmentPackageId);
  if (!classEquipment) add("Equipment", "Class starting-equipment choices could not be loaded.");
  else if (!classPackage) add("Equipment", `Choose a ${classEquipment.className} starting-equipment package.`);
  if (background && !backgroundEquipment) add("Equipment", "Background starting-equipment choices could not be loaded.");
  else if (backgroundEquipment && !backgroundPackage) add("Equipment", `Choose a ${backgroundEquipment.backgroundName} starting-equipment package.`);
  const validatePackageChoices = (
    pkg: typeof classPackage,
    choices: Record<string, string> | undefined,
    label: string
  ): void => {
    const explicit = pkg?.choices.filter((choice) => !choice.matchSelection) ?? [];
    const provided = choices ?? {};
    if (Object.keys(provided).some((id) => !explicit.some((choice) => choice.id === id))) add("Equipment", `${label} equipment includes an unavailable choice.`);
    for (const choice of explicit) {
      if (!choice.optionIds.includes(provided[choice.id] ?? "")) add("Equipment", `Choose ${choice.label} for the ${label.toLowerCase()} equipment package.`);
    }
  };
  validatePackageChoices(classPackage, input.value.classEquipmentChoices, "Class");
  validatePackageChoices(backgroundPackage, input.value.backgroundEquipmentChoices, "Background");
  const classTools = input.value.classToolProficiencyChoices ?? [];
  if (classEquipment) {
    if (classTools.length !== classEquipment.toolProficiencyChoice.count) add("Skills", `Choose exactly ${classEquipment.toolProficiencyChoice.count} ${classEquipment.className} tool ${classEquipment.toolProficiencyChoice.count === 1 ? "proficiency" : "proficiencies"}.`);
    if (new Set(classTools).size !== classTools.length) add("Skills", "Class tool proficiency choices cannot repeat a tool.");
    if (classTools.some((tool) => !classEquipment.toolProficiencyChoice.optionIds.includes(tool))) add("Skills", `Choose ${classEquipment.className} tools from its published list.`);
  }
  const backgroundTool = input.value.backgroundToolProficiencyChoice;
  if (backgroundEquipment?.toolProficiencyChoice.count === 1 && !backgroundEquipment.toolProficiencyChoice.optionIds.includes(backgroundTool ?? "")) add("Skills", `Choose the ${backgroundEquipment.backgroundName} tool proficiency.`);
  if (backgroundEquipment?.toolProficiencyChoice.count === 0 && backgroundTool) add("Skills", `${backgroundEquipment.backgroundName} has no selectable tool proficiency.`);
  const masteries = input.value.weaponMasteryChoices ?? [];
  if (!masteryChoice) add("Equipment", "Weapon Mastery choices could not be loaded for this class.");
  else {
    if (masteries.length !== masteryChoice.count) add("Equipment", `Choose exactly ${masteryChoice.count} ${masteryChoice.className} Weapon Mastery ${masteryChoice.count === 1 ? "weapon" : "weapons"}.`);
    if (new Set(masteries).size !== masteries.length) add("Equipment", "Weapon Mastery choices cannot repeat a weapon kind.");
    if (masteries.some((weapon) => !masteryChoice.weaponIds.includes(weapon))) add("Equipment", `Choose weapons eligible for ${masteryChoice.className} Weapon Mastery.`);
  }

  const featureChoice = input.origins.levelOneClassFeatureChoices.find((choice) => choice.templateId === input.template?.id);
  if (featureChoice?.field === "fightingStyle" && !featureChoice.optionIds.includes(input.value.fightingStyle ?? "")) add("Class", "Choose a published Fighter Fighting Style.");
  if (featureChoice?.field === "divineOrder" && !featureChoice.optionIds.includes(input.value.divineOrder ?? "")) add("Class", "Choose a Cleric Divine Order.");
  if (featureChoice?.field === "primalOrder" && !featureChoice.optionIds.includes(input.value.primalOrder ?? "")) add("Class", "Choose a Druid Primal Order.");
  if (featureChoice?.field === "eldritchInvocation" && !featureChoice.optionIds.includes(input.value.eldritchInvocation ?? "")) add("Class", "Choose an Eldritch Invocation whose prerequisites a level-one Warlock meets.");
  const expectedCantripCount = (classSpellChoice?.cantripCount ?? 0)
    + (input.template?.id === "cleric" && input.value.divineOrder === "thaumaturge" ? 1 : 0)
    + (input.template?.id === "druid" && input.value.primalOrder === "magician" ? 1 : 0);
  const classCantrips = input.value.classCantripChoices ?? [];
  const classPrepared = input.value.classPreparedSpellChoices ?? [];
  const wizardSpellbook = input.value.wizardSpellbookChoices ?? [];
  if (!classSpellChoice) add("Spells", "Class spell choices could not be loaded.");
  else {
    if (classCantrips.length !== expectedCantripCount || new Set(classCantrips).size !== classCantrips.length || classCantrips.some((id) => !classSpellChoice.cantripIds.includes(id))) add("Spells", `Choose exactly ${expectedCantripCount} published ${classSpellChoice.className} cantrips.`);
    if (classPrepared.length !== classSpellChoice.preparedSpellCount || new Set(classPrepared).size !== classPrepared.length || classPrepared.some((id) => !classSpellChoice.levelOneSpellIds.includes(id) || classSpellChoice.alwaysPreparedSpellIds.includes(id))) add("Spells", `Choose exactly ${classSpellChoice.preparedSpellCount} published ${classSpellChoice.className} level 1 spells; always-prepared spells do not count.`);
    if (input.template?.id === "wizard") {
      if (wizardSpellbook.length !== classSpellChoice.spellbookSpellCount || new Set(wizardSpellbook).size !== wizardSpellbook.length || wizardSpellbook.some((id) => !classSpellChoice.levelOneSpellIds.includes(id))) add("Spells", "Choose exactly six published level 1 Wizard spells for the spellbook.");
      if (classPrepared.some((id) => !wizardSpellbook.includes(id))) add("Spells", "Choose the four prepared Wizard spells from the six spells in the spellbook.");
    }
  }

  const validateMagicInitiate = (
    feat: string | undefined,
    cantrips: string[] | undefined,
    spell: string | undefined,
    ability: string | undefined,
    label: string,
    step: CharacterCreatorValidationIssue["step"]
  ): void => {
    const option = input.origins!.originFeatOptions.find((candidate) => candidate.id === feat);
    if (!option?.magicInitiateClass) {
      if ((cantrips?.length ?? 0) > 0 || spell || ability) add(step, `${label} choices are not available for the selected feat.`);
      return;
    }
    const allowedCantrips = input.origins!.spellOptions.filter((candidate) => candidate.level === 0 && candidate.classes.includes(option.magicInitiateClass!)).map((candidate) => candidate.id);
    const allowedSpells = input.origins!.spellOptions.filter((candidate) => candidate.level === 1 && candidate.classes.includes(option.magicInitiateClass!)).map((candidate) => candidate.id);
    const selectedCantrips = cantrips ?? [];
    if (selectedCantrips.length !== 2 || new Set(selectedCantrips).size !== 2 || selectedCantrips.some((id) => !allowedCantrips.includes(id))) add(step, `Choose exactly two ${label} cantrips from the ${option.magicInitiateClass} list.`);
    if (!spell || !allowedSpells.includes(spell)) add(step, `Choose one ${label} level 1 spell from the ${option.magicInitiateClass} list.`);
    if (!input.origins!.spellcastingAbilities.includes(ability ?? "")) add(step, `Choose Intelligence, Wisdom, or Charisma for ${label}.`);
  };
  validateMagicInitiate(background?.feat, input.value.backgroundMagicInitiateCantrips, input.value.backgroundMagicInitiateSpell, input.value.backgroundMagicInitiateAbility, `${background?.name ?? "background"} Magic Initiate`, "Spells");
  if (species?.id === "human") validateMagicInitiate(input.value.originFeat, input.value.originFeatMagicInitiateCantrips, input.value.originFeatMagicInitiateSpell, input.value.originFeatMagicInitiateAbility, "Human Magic Initiate", "Spells");

  const skilled = input.value.skilledProficiencyChoices ?? [];
  if (species?.id === "human" && input.value.originFeat === "Skilled") {
    if (skilled.length !== 3 || new Set(skilled).size !== 3 || skilled.some((id) => !input.origins!.skilledProficiencyOptions.some((option) => option.id === id))) add("Skills", "Choose exactly three different skills or tools for Skilled.");
    const known = knownBeforeSkilled(background, classEquipment, input.value);
    const available = input.origins.skilledProficiencyOptions.filter(({ id }) => !known.has(id) && !skilled.includes(id));
    for (const selected of input.origins.skilledProficiencyOptions) {
      const source = known.get(selected.id);
      if (!source || !skilled.includes(selected.id)) continue;
      const other = available.find(({ category }) => category === selected.category) ?? available[0];
      if (other) available.splice(available.indexOf(other), 1);
      add("Skills", `${source} already grants ${selected.label}. Remove it from Skilled${other ? " or try " + other.label : ""}.`);
    }
  } else if (skilled.length > 0) {
    add("Skills", "Skilled proficiency choices require the Human Skilled origin feat.");
  }
  const expertise = input.value.rogueExpertiseChoices ?? [];
  if (input.template?.id === "rogue") {
    const skilledSkills = skilled.filter((id) => input.origins!.skilledProficiencyOptions.some((option) => option.id === id && option.category === "skill"));
    const known = new Set([...(background?.skillProficiencies ?? []), ...classSkills, ...(species?.id === "human" && input.value.skillProficiency ? [input.value.skillProficiency] : []), ...skilledSkills]);
    if (expertise.length !== 2 || new Set(expertise).size !== 2 || expertise.some((id) => !known.has(id))) add("Skills", "Choose exactly two current skill proficiencies for Rogue Expertise.");
  }
  if (input.value.eldritchInvocation === "pact-of-the-tome") {
    const tomeCantrips = input.value.pactTomeCantripChoices ?? [];
    const tomeRituals = input.value.pactTomeRitualChoices ?? [];
    const anyCantrips = input.origins.spellOptions.filter((spell) => spell.level === 0).map((spell) => spell.id);
    const anyRituals = input.origins.spellOptions.filter((spell) => spell.level === 1 && spell.ritual).map((spell) => spell.id);
    if (tomeCantrips.length !== 3 || new Set(tomeCantrips).size !== 3 || tomeCantrips.some((id) => !anyCantrips.includes(id))) add("Spells", "Choose exactly three published cantrips for Pact of the Tome.");
    if (tomeRituals.length !== 2 || new Set(tomeRituals).size !== 2 || tomeRituals.some((id) => !anyRituals.includes(id))) add("Spells", "Choose exactly two published level 1 ritual spells for Pact of the Tome.");
  } else if ((input.value.pactTomeCantripChoices?.length ?? 0) > 0 || (input.value.pactTomeRitualChoices?.length ?? 0) > 0) {
    add("Spells", "Pact Tome spell choices require the Pact of the Tome invocation.");
  }
  const backgroundMagicInitiateOption = input.origins.originFeatOptions.find((feat) => feat.id === background?.feat && feat.magicInitiateClass);
  const humanMagicInitiateOption = species?.id === "human" ? input.origins.originFeatOptions.find((feat) => feat.id === input.value.originFeat && feat.magicInitiateClass) : undefined;
  const classSpellIds = [...classCantrips, ...(input.template?.id === "wizard" ? wizardSpellbook : classPrepared), ...(classSpellChoice?.alwaysPreparedSpellIds ?? [])];
  const duplicateSpellSources = [
    ...(backgroundMagicInitiateOption ? [{
      ids: [...(input.value.backgroundMagicInitiateCantrips ?? []), ...(input.value.backgroundMagicInitiateSpell ? [input.value.backgroundMagicInitiateSpell] : [])],
      step: "Spells" as const, label: "Background Magic Initiate", list: backgroundMagicInitiateOption.magicInitiateClass
    }] : []),
    ...(humanMagicInitiateOption ? [{
      ids: [...(input.value.originFeatMagicInitiateCantrips ?? []), ...(input.value.originFeatMagicInitiateSpell ? [input.value.originFeatMagicInitiateSpell] : [])],
      step: "Spells" as const, label: "Human Magic Initiate", list: humanMagicInitiateOption.magicInitiateClass
    }] : []),
    ...(input.value.eldritchInvocation === "pact-of-the-tome" ? [{
      ids: [...(input.value.pactTomeCantripChoices ?? []), ...(input.value.pactTomeRitualChoices ?? [])],
      step: "Spells" as const, label: "Pact of the Tome", list: undefined
    }] : [])
  ];
  const seen = new Map(classSpellIds.map((id) => [id, classSpellChoice?.className ?? "Your class"]));
  const taken = new Set([...classSpellIds, ...duplicateSpellSources.flatMap((source) => source.ids)]);
  for (const source of duplicateSpellSources) {
    for (const id of source.ids) {
      const prior = seen.get(id);
      const spell = input.origins.spellOptions.find((row) => row.id === id);
      if (prior && spell) {
        const alternative = input.origins.spellOptions.find((row) => row.level === spell.level && !taken.has(row.id) &&
          (source.list ? row.classes.includes(source.list) : !row.level || row.ritual));
        if (alternative) taken.add(alternative.id);
        add(source.step, `${prior} already grants ${spell.name}. Replace it in ${source.label}${alternative ? " with a spell like " + alternative.name : ""}.`);
      }
      seen.set(id, source.label);
    }
  }

  const increases = Object.entries(input.value.abilityScoreIncreases ?? {});
  const increaseValues = increases.map(([, value]) => value).sort((left, right) => right - left);
  const validSpread = (increaseValues.length === 2 && increaseValues[0] === 2 && increaseValues[1] === 1)
    || (increaseValues.length === 3 && increaseValues.every((value) => value === 1));
  if (!validSpread || (background && increases.some(([ability]) => !background.abilityScores.includes(ability)))) {
    add("Abilities", "Choose either +2/+1 or +1/+1/+1 using this background's listed abilities.");
  }

  if (!classSkillChoice) add("Skills", "Class skill choices could not be loaded for this class.");
  else {
    if (classSkills.length !== classSkillChoice.count) add("Skills", `Choose exactly ${classSkillChoice.count} ${classSkillChoice.className} class skills.`);
    if (new Set(classSkills).size !== classSkills.length) add("Skills", "Class skill choices cannot repeat a skill.");
    if (classSkills.some((skill) => !classSkillChoice.skillIds.includes(skill))) add("Skills", `Choose skills from the ${classSkillChoice.className} class list.`);
    if (background && classSkills.some((skill) => background.skillProficiencies.includes(skill))) add("Skills", `Choose class skills not already granted by ${background.name}.`);
  }

  const originLanguages = input.value.originLanguageChoices ?? [];
  if (!originLanguageChoice) add("Skills", "Origin language choices could not be loaded.");
  else {
    if (originLanguages.length !== originLanguageChoice.count) add("Skills", `Choose exactly ${originLanguageChoice.count} origin languages.`);
    if (new Set(originLanguages).size !== originLanguages.length) add("Skills", "Origin language choices cannot repeat a language.");
    if (originLanguages.some((language) => !originLanguageChoice.languageIds.includes(language))) add("Skills", "Choose origin languages from the Standard Languages list.");
  }

  const classLanguages = input.value.classLanguageChoices ?? [];
  if (!classLanguageChoice) add("Skills", "Class language rules could not be loaded for this class.");
  else {
    if (classLanguageChoice.count === 0 && classLanguages.length > 0) add("Skills", `${classLanguageChoice.className} has no selectable level-one class language.`);
    else if (classLanguages.length !== classLanguageChoice.count) add("Skills", `Choose exactly ${classLanguageChoice.count} ${classLanguageChoice.className} class language ${classLanguageChoice.count === 1 ? "choice" : "choices"}.`);
    if (new Set(classLanguages).size !== classLanguages.length) add("Skills", "Class language choices cannot repeat a language.");
    if (classLanguageChoice.count > 0 && classLanguages.some((language) => !classLanguageChoice.languageIds.includes(language))) add("Skills", `Choose the ${classLanguageChoice.className} class language from its allowed language tables.`);
    const alreadyKnown = new Set([...(originLanguageChoice?.fixedLanguageIds ?? []), ...originLanguages, ...classLanguageChoice.fixedLanguageIds]);
    if (classLanguages.some((language) => alreadyKnown.has(language))) add("Skills", "Choose a class language the character does not already know.");
  }

  if (species?.id === "human") {
    const skill = input.origins.skills.find((item) => item.id === input.value.skillProficiency);
    if (!skill) add("Skills", "Choose the Human Skillful proficiency.");
    else if (background?.skillProficiencies.includes(skill.id)) add("Skills", `Choose a skill not already granted by ${background.name}.`);
    else if (classSkills.includes(skill.id)) add("Skills", `Choose a skill not already granted by the ${classSkillChoice?.className ?? "class"}.`);
    if (!input.value.originFeat || !input.origins.originFeats.includes(input.value.originFeat)) add("Species", "Choose a supported Human Versatile origin feat.");
    else if (background?.feat === input.value.originFeat) add("Species", `Choose a feat other than ${background.feat}, which ${background.name} already grants.`);
  }

  if (species?.id === "dragonborn") {
    if (!input.origins.draconicAncestors.some((ancestor) => ancestor.id === input.value.draconicAncestry)) add("Species", "Choose a supported Draconic Ancestry.");
  } else if (input.value.draconicAncestry !== undefined) {
    add("Species", "Draconic Ancestry is only available to Dragonborn characters.");
  }
  if (species?.id === "goliath") {
    if (!input.origins.giantAncestries.some((ancestry) => ancestry.id === input.value.giantAncestry)) add("Species", "Choose a supported Giant Ancestry benefit.");
  } else if (input.value.giantAncestry !== undefined) {
    add("Species", "Giant Ancestry is only available to Goliath characters.");
  }

  if (species && ["elf", "gnome", "tiefling"].includes(species.id) && !input.origins.spellcastingAbilities.includes(input.value.speciesSpellcastingAbility ?? "")) {
    add("Species", `Choose the ${species.name} spellcasting ability.`);
  }
  if (species?.id === "elf") {
    const lineage = input.origins.elfLineages.find((item) => item.id === input.value.elfLineage);
    if (!lineage) add("Species", "Choose an Elven Lineage.");
    else if (lineage.id === "high-elf" && !input.origins.highElfCantrips.includes(input.value.elfCantrip ?? "")) add("Species", "Choose a supported High Elf Wizard cantrip.");
  }
  if (species?.id === "gnome" && !input.origins.gnomeLineages.some((item) => item.id === input.value.gnomeLineage)) add("Species", "Choose a Gnomish Lineage.");
  if (species?.id === "tiefling" && !input.origins.tieflingLegacies.some((item) => item.id === input.value.tieflingLegacy)) add("Species", "Choose a Tiefling Fiendish Legacy.");

  if (!input.value.name.trim()) add("Finish", "Enter a character name.");
  if (!input.value.ownerUserId) add("Finish", "Choose who plays this character.");
  return issues;
}


interface CharacterCreatorDialogProps {
  campaignId: string;
  deviceSeat?: CampaignMemberInfo;
  planning?: CharacterPlanAccess;
  playerCreator?: PlayerCreator;
  offeredCharacters?: Snapshot["actors"];
  templates: CharacterTemplateInfo[];
  origins?: CharacterOriginsInfo;
  members: Snapshot["members"];
  currentUserId: string;
  onClose(): void;
  /** Left out where characters have no pictures, such as an offline demo. */
  art?: CharacterArtContext;
  onCreate(template: CharacterTemplateInfo, input: CharacterCreateInput,
    attempt: Pick<CollectionCreation, "idempotencyKey" | "replayOnly"> & { playerCreation?: PlayerCharacterCreation },
    sourcePlanId?: string, onAccepted?: () => boolean, dress?: (actor: Actor) => void): Promise<void>;
  onPreview?(template: CharacterTemplateInfo, input: CharacterPreviewInput, signal?: AbortSignal): Promise<CharacterCreatorRulesPreview>;
  onRollScores?(idempotencyKey: string): Promise<CharacterScoreRoll>;
}

type CharacterCreatorStoredDraftState =
  | { status: "missing" }
  | { status: "ready"; draft: StoredCharacterCreatorDraft }
  | { status: "invalid" | "unsupported" | "corrupt" };

export function CharacterCreatorDialog(props: CharacterCreatorDialogProps) {
  const access = props.planning;
  const startingPositions = useStartingPositions(props.campaignId, props.offeredCharacters ?? [], props.playerCreator);
  const [selection, setSelection] = useState<{ plan?: CharacterPlan } | undefined>(() =>
    access && (access.gm || access.plans.length) ? undefined : {});
  const editor = access && selection && planEditor(access, selection.plan);
  // A GM review is temporary. Never copy another player's plans into the
  // GM's private draft, even by resuming an older local creator session.
  const [store] = useState(() => characterDraftStore(!access?.gm && props.deviceSeat?.campaignId === props.campaignId
    && props.deviceSeat.userId === props.currentUserId ? props.deviceSeat : undefined, undefined, !!access, !!props.playerCreator));
  const [recoveryError, setRecoveryError] = useState("");
  // Fill choices and Undo remount the form. Keep the GM's unsent note in
  // this review dialog only, separate from the player's choices and drafts.
  const [feedback, setFeedback] = useState("");
  // For the same reason the picture is kept here, so it survives a remount.
  const artwork = useCharacterArt(props.art);
  // Hydrate recommendations through the same path as local drafts. The
  // storage copy stays mounted, so a conflicting tab cannot be overwritten.
  const [review, setReview] = useState<{ version: number; draft: StoredCharacterCreatorDraft; previous?: StoredCharacterCreatorDraft }>();
  const [storedDraftState] = useState<CharacterCreatorStoredDraftState>(() => {
    const stored = store.initial;
    if (stored.status === "missing") return { status: "missing" };
    if (stored.status !== "ready") return { status: stored.status };
    const draft = storedCharacterCreatorDraft(stored.value);
    if ((access && draft?.pending) || (!access && draft?.planSendUnconfirmed) ||
        (draft?.pending && Boolean(draft.pending.playerCreation) !== Boolean(props.playerCreator))) return { status: "invalid" };
    return draft ? { status: "ready", draft } : { status: "invalid" };
  });
  const storedDraft = storedDraftState.status === "ready" ? storedDraftState.draft : undefined;
  const hasStoredDraft = storedDraftState.status !== "missing";
  const recoverableDraft = recoverableCharacterCreatorDraft(storedDraft, props.templates);
  const needsCatalog = recoverableDraft && !recoverableDraft.pending && !props.origins && needsOriginCatalog(recoverableDraft);
  const [recoveryDecision, setRecoveryDecision] = useState<"pending" | "resume" | "fresh">(hasStoredDraft ? "pending" : "fresh");
  const recovering = !!selection && hasStoredDraft && (recoveryDecision === "pending" || (recoveryDecision === "resume" && !!needsCatalog));
  const recoveryDialogRef = useModalAccessibility<HTMLDivElement>(props.onClose, { enabled: recovering });
  if (access && !selection) return <CharacterPlanInbox access={access} templates={props.templates} members={props.members}
    onClose={props.onClose} onOpen={(plan) => setSelection({ plan })} />;

  if (recovering) {
    return (
      <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
        <div
          ref={recoveryDialogRef}
          className="modal-dialog character-creator"
          role="dialog"
          aria-modal="true"
          aria-labelledby="character-draft-recovery-title"
          aria-describedby="character-draft-recovery-description"
          tabIndex={-1}
        >
          <header className="creator-header">
            <div>
              <h2 id="character-draft-recovery-title">{t("Recover character draft?")}</h2>
              <p id="character-draft-recovery-description">
                {recoverableDraft?.pending ? t("This character may already be in the party. Resume to check the original submission.")
                  : recoverableDraft?.planSendUnconfirmed ? unconfirmedPlanNotice
                  : needsCatalog ? originRecoveryNotice
                  : recoverableDraft ? t("A saved character is waiting in this browser. Resume it or discard it and start over.")
                  : storedDraftState.status === "invalid" ? t("This saved character did not pass safety validation. It remains stored unchanged until you explicitly discard it.")
                    : storedDraftState.status === "unsupported" ? t("This character draft was saved by an unsupported app version. It remains stored unchanged until you open it with a compatible version or explicitly discard it.")
                      : storedDraftState.status === "corrupt" ? t("This character draft cannot be parsed. Its original browser value remains stored unchanged until you explicitly discard it.")
                        : t("This draft uses a class template that is no longer available. It remains stored unchanged until you explicitly discard it.")}
              </p>
            </div>
            <button className="icon-button" type="button" aria-label={t("Close and keep saved character draft")} onClick={props.onClose}><X size={16} /></button>
          </header>
          <div className="creator-body">
            {recoveryError && <p role="alert">{recoveryError}</p>}
            {editor?.original && <p className="creator-note">{t("Your shared plan is separate. Discarding this local draft takes you back to the shared choices.")}</p>}
            {store.legacy && !needsCatalog && <p className="creator-note">{t("This older draft belongs to your account and campaign. Resume to move it to your current seat.")}</p>}
            {recoverableDraft && !store.legacy && (
              <p className="creator-note">
                {props.templates.find((template) => template.id === recoverableDraft.templateId)?.name ?? recoverableDraft.templateId}
                {recoverableDraft.input.name.trim() ? ` · ${recoverableDraft.input.name.trim()}` : ""}
              </p>
            )}
          </div>
          <footer className="creator-footer">
            <button
              className="ghost-button"
              type="button"
              onClick={() => {
                if (store.discard()) setRecoveryDecision("fresh");
                else setRecoveryError("Could not remove this copy. Reopen the creator to review the latest draft.");
              }}
            >
              {t("Discard draft")}
            </button>
            {needsCatalog && <button type="button" className="ghost-button wide" onClick={props.onClose}>{t("Keep and close")}</button>}
            {recoverableDraft && !needsCatalog && (
              <button className="ghost-button wide" type="button" onClick={() => {
                if (store.resume(recoverableDraft)) setRecoveryDecision("resume");
                else setRecoveryError("This copy changed or device storage is unavailable. Close and reopen the creator to try again.");
              }}>
                {t("Resume saved draft")}
              </button>
            )}
          </footer>
        </div>
      </div>
    );
  }

  const localDraft = review?.draft ?? (recoveryDecision === "resume" ? recoverableDraft : undefined);
  const original = editor?.original;
  return (
    <CharacterCreatorForm
      key={`${recoveryDecision}:${recoverableDraft?.templateId ?? "fresh"}:${review?.version ?? 0}`}
      {...props}
      store={store}
      startingPositions={startingPositions}
      editor={editor}
      feedback={feedback}
      onFeedback={setFeedback}
      artwork={props.art && artwork}
      initialDraft={localDraft ?? (original && planDraft(original.choices, original.userId))}
      initiallyTouched={!!localDraft}
      previous={review?.previous}
      onReview={(draft, previous) => setReview((current) => ({ version: (current?.version ?? 0) + 1, draft, previous }))}
    />
  );
}

function CheckCharacterCreation({ name, busy, saved, error, close, check, edit, reviewing }: {
  name: string; busy: boolean; saved: boolean; error: string; reviewing?: boolean; close(): void; check(): void; edit?(): void;
}) {
  const ref = useModalAccessibility<HTMLDivElement>(close, { closeOnEscape: !busy && saved });
  return <div className="modal-backdrop" role="presentation">
    <div ref={ref} className="modal-dialog character-creator" role="dialog" aria-modal="true"
      aria-label={t("Check character creation")} tabIndex={-1}>
      <header className="creator-header"><h2>Did {name || t("your character")} join the party?</h2></header>
      <div className="creator-body">
        <p>{t("Check the original submission without creating another character or adding gear twice.")}</p>
        {error && <p className="creator-error" role="alert">{error}</p>}
        {!saved && <p role="alert">{reviewing ? t("Edits to a player’s plan stay in this tab.") : t("This browser couldn’t save the submission.")} Keep this tab open until you’ve checked the party.</p>}
        <button type="button" className="primary-button wide" disabled={busy} onClick={check}>
          {busy ? t("Checking…") : t("Check original submission")}
        </button>
        <p className="creator-note">{!edit ? originRecoveryNotice
          : reviewing ? t("You can approve this plan only if it’s still waiting for review.")
          : t("If the character is missing, choose Edit as new to review the draft before creating a separate character.")}</p>
      </div>
      <footer className="creator-footer">
        <button type="button" className="ghost-button" disabled={busy} onClick={close}>{saved ? t("Keep and close") : t("Close without saving")}</button>
        {edit && <button type="button" className="ghost-button" disabled={busy} onClick={edit}>{reviewing ? t("Return to review") : t("Edit as new")}</button>}
      </footer>
    </div>
  </div>;
}

type DraftCloseStep = "choose" | "failed" | "conflict" | "review";

function CharacterDraftClosePrompt(props: {
  step: DraftCloseStep;
  onContinue(): void;
  onKeep(): void;
  onDiscard(): void;
  onLeave(): void;
}) {
  const promptRef = useModalAccessibility<HTMLDivElement>(props.onContinue);
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onContinue(); }}>
      <div
        ref={promptRef}
        className="modal-dialog confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="character-draft-close-title"
        aria-describedby="character-draft-close-description"
        tabIndex={-1}
      >
        <h2 id="character-draft-close-title">{props.step === "review" ? t("Discard your edits?") : t("Keep this character draft?")}</h2>
        <p id="character-draft-close-description" role={props.step === "choose" ? undefined : "alert"}>
          {props.step === "review" ? t("The player’s shared plan will stay unchanged. Your edits and unsent feedback will be lost.")
            : props.step === "failed" ? t("Couldn’t delete the device draft. Check browser storage and retry. Closing now loses any unsaved edits.")
            : props.step === "conflict" ? t("Another tab changed the draft. Its copy is safe. Closing now loses your edits in this tab.")
              : t("Choose what happens before the creator closes.")}
        </p>
        <div className="inline-actions">
          <button className="ghost-button" type="button" onClick={props.onContinue}>{t("Continue editing")}</button>
          {props.step !== "conflict" && <button className="ghost-button" type="button" onClick={props.onDiscard}>
            {props.step === "failed" ? t("Retry discard") : t("Discard and close")}
          </button>}
          {props.step !== "review" && (props.step === "choose"
            ? <button className="ghost-button wide" type="button" onClick={props.onKeep}>{t("Keep draft and close")}</button>
            : <button className="ghost-button wide" type="button" onClick={props.onLeave}>{t("Close without saving or deleting")}</button>)}
        </div>
      </div>
    </div>
  );
}

const classIcons: Record<string, LucideIcon> = {
  fighter: Swords, barbarian: Axe, bard: Music, cleric: ShieldPlus, druid: Leaf, paladin: ShieldCheck,
  ranger: BowArrow, monk: Hand, sorcerer: Flame, warlock: Orbit, wizard: WandSparkles, rogue: VenetianMask
};

/** The best of the three spellcasting abilities for this class. */
function castingAbility(templateId: string, origins?: CharacterOriginsInfo) {
  return classPriorities(templateId, origins).find((ability) => ["intelligence", "wisdom", "charisma"].includes(ability)) ?? "intelligence";
}

/** Earlier drafts name one of four pages. Skills, spells and gear shared the background page. */
export function draftStep(draft: StoredCharacterCreatorDraft | undefined, detailed: boolean): CharacterCreatorStep {
  if (!draft) return "Class";
  if (!detailed) return draft.stepIndex > 0 ? "Finish" : "Class";
  return draft.step ?? (["Class", "Species", "Background", "Finish"] as const)[draft.stepIndex] ?? "Class";
}

/** The four-page number that earlier versions of the creator can open. */
export function legacyStepIndex(step: CharacterCreatorStep, detailed: boolean) {
  if (!detailed) return step === "Finish" ? 1 : 0;
  return step === "Class" ? 0 : step === "Species" ? 1 : step === "Finish" ? 3 : 2;
}

function CharacterCreatorForm(props: CharacterCreatorDialogProps & {
  startingPositions?: ReturnType<typeof useStartingPositions>;
  store: CharacterDraftStore;
  editor?: PlanEditor;
  feedback: string;
  onFeedback(value: string): void;
  artwork?: CharacterArtwork;
  initiallyTouched: boolean;
  initialDraft?: StoredCharacterCreatorDraft;
  previous?: StoredCharacterCreatorDraft;
  onReview(next: StoredCharacterCreatorDraft, previous?: StoredCharacterCreatorDraft): void;
}) {
  const { store, editor, feedback } = props;
  const planning = !!editor && !editor.access.gm;
  const reviewing = !!editor?.access.gm;
  const sourcePlanId = reviewing ? editor?.original?.id : undefined;
  const storedDraft = props.initialDraft;
  const initialInput = storedDraft?.input;
  const initialAbilityIncreases = Object.entries(initialInput?.abilityScoreIncreases ?? {});
  const initialTemplateId = storedDraft && props.templates.some((template) => template.id === storedDraft.templateId) ? storedDraft.templateId : props.templates[0]?.id ?? "";
  const [openStep, setOpenStep] = useState<CharacterCreatorStep>(() => draftStep(storedDraft, !!props.origins));
  const [visited, setVisited] = useState<readonly CharacterCreatorStep[]>(() =>
    characterCreatorSteps.slice(0, characterCreatorSteps.indexOf(draftStep(storedDraft, !!props.origins)) + 1));
  const [templateId, setTemplateId] = useState(initialTemplateId);
  const [name, setName] = useState(initialInput?.name ?? "");
  const direct = props.playerCreator;
  const [positionId, setPositionId] = useState("");
  const position = props.startingPositions?.positions?.find(p => p.actorId === positionId);
  const [ownerUserId, setOwnerUserId] = useState(direct ? props.currentUserId
    : editor ? editor.original?.userId ?? props.currentUserId : initialInput?.ownerUserId ?? props.currentUserId);
  const [speciesId, setSpeciesId] = useState(initialInput?.speciesId ?? classSuggestion(initialTemplateId, props.origins)?.species ?? "human");
  // Until someone picks these, they follow the class so the live sheet shows a sensible hero.
  const [picked, setPicked] = useState({ species: !!initialInput?.speciesId, background: !!initialInput?.backgroundId, scores: !!initialInput?.abilityScoreMethod });
  const [backgroundId, setBackgroundId] = useState(initialInput?.backgroundId ?? classSuggestion(initialTemplateId, props.origins)?.background ?? "soldier");
  const [spreadMode, setSpreadMode] = useState<"2-1" | "1-1-1">(initialAbilityIncreases.length === 3 ? "1-1-1" : "2-1");
  const [plusTwoChoice, setPlusTwoChoice] = useState(initialAbilityIncreases.find(([, value]) => value === 2)?.[0] ?? "");
  const [plusOneChoice, setPlusOneChoice] = useState(initialAbilityIncreases.find(([, value]) => value === 1)?.[0] ?? "");
  const [scoreMethod, setScoreMethod] = useState<Dnd5eAbilityScoreMethod>(initialInput?.abilityScoreMethod ?? "standard-array");
  const [scoreChoices, setScoreChoices] = useState(() => {
    const choices = initialScoreChoices(initialInput, storedDraft?.scoreChoices);
    return initialInput?.abilityScoreMethod ? choices : { ...choices, "standard-array": suggestScores(initialTemplateId, undefined, props.origins) };
  });
  const standardArrayAssignment = scoreChoices["standard-array"];
  const [rolling, setRolling] = useState(false);
  const [rollError, setRollError] = useState<ScoreRollError>();
  const [showPreview, setShowPreview] = useState(false);
  const [hostIssues, setHostIssues] = useState<{ build: string; messages: string[] }>();
  const [previous, setPrevious] = useState(props.previous);
  const bodyRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lastStep = useRef(openStep);
  const [classSkillProficiencies, setClassSkillProficiencies] = useState<string[]>(initialInput?.classSkillProficiencies ?? []);
  const [originLanguageChoices, setOriginLanguageChoices] = useState<string[]>(initialInput?.originLanguageChoices ?? []);
  const [classLanguageChoices, setClassLanguageChoices] = useState<string[]>(initialInput?.classLanguageChoices ?? []);
  const [draconicAncestry, setDraconicAncestry] = useState(initialInput?.draconicAncestry ?? "black");
  const [giantAncestry, setGiantAncestry] = useState(initialInput?.giantAncestry ?? "cloud");
  const [skillProficiency, setSkillProficiency] = useState(initialInput?.skillProficiency ?? "");
  const [originFeat, setOriginFeat] = useState(initialInput?.originFeat ?? "Skilled");
  const [elfLineage, setElfLineage] = useState(initialInput?.elfLineage ?? "high-elf");
  const [elfCantrip, setElfCantrip] = useState(initialInput?.elfCantrip ?? "prestidigitation");
  const [gnomeLineage, setGnomeLineage] = useState(initialInput?.gnomeLineage ?? "forest-gnome");
  const [tieflingLegacy, setTieflingLegacy] = useState(initialInput?.tieflingLegacy ?? "infernal");
  const [spellAbility, setSpellAbility] = useState(initialInput?.speciesSpellcastingAbility ?? castingAbility(initialTemplateId, props.origins));
  const [classEquipmentPackageChoice, setClassEquipmentPackageChoice] = useState(initialInput?.classEquipmentPackageId ?? "");
  const [backgroundEquipmentPackageChoice, setBackgroundEquipmentPackageChoice] = useState(initialInput?.backgroundEquipmentPackageId ?? "");
  const [classEquipmentChoiceValues, setClassEquipmentChoiceValues] = useState<Record<string, string>>(initialInput?.classEquipmentChoices ?? {});
  const [backgroundEquipmentChoiceValues, setBackgroundEquipmentChoiceValues] = useState<Record<string, string>>(initialInput?.backgroundEquipmentChoices ?? {});
  const [classToolProficiencyChoices, setClassToolProficiencyChoices] = useState<string[]>(initialInput?.classToolProficiencyChoices ?? []);
  const [backgroundToolProficiencyChoice, setBackgroundToolProficiencyChoice] = useState(initialInput?.backgroundToolProficiencyChoice ?? "");
  const [weaponMasteryChoices, setWeaponMasteryChoices] = useState<string[]>(initialInput?.weaponMasteryChoices ?? []);
  const [classCantripChoices, setClassCantripChoices] = useState<string[]>(initialInput?.classCantripChoices ?? []);
  const [classPreparedSpellChoices, setClassPreparedSpellChoices] = useState<string[]>(initialInput?.classPreparedSpellChoices ?? []);
  const [wizardSpellbookChoices, setWizardSpellbookChoices] = useState<string[]>(initialInput?.wizardSpellbookChoices ?? []);
  const [backgroundMagicInitiateCantrips, setBackgroundMagicInitiateCantrips] = useState<string[]>(initialInput?.backgroundMagicInitiateCantrips ?? []);
  const [backgroundMagicInitiateSpell, setBackgroundMagicInitiateSpell] = useState(initialInput?.backgroundMagicInitiateSpell ?? "");
  const [backgroundMagicInitiateAbility, setBackgroundMagicInitiateAbility] = useState(initialInput?.backgroundMagicInitiateAbility ?? castingAbility(initialTemplateId, props.origins));
  const [originFeatMagicInitiateCantrips, setOriginFeatMagicInitiateCantrips] = useState<string[]>(initialInput?.originFeatMagicInitiateCantrips ?? []);
  const [originFeatMagicInitiateSpell, setOriginFeatMagicInitiateSpell] = useState(initialInput?.originFeatMagicInitiateSpell ?? "");
  const [originFeatMagicInitiateAbility, setOriginFeatMagicInitiateAbility] = useState(initialInput?.originFeatMagicInitiateAbility ?? castingAbility(initialTemplateId, props.origins));
  const [skilledProficiencyChoices, setSkilledProficiencyChoices] = useState<string[]>(initialInput?.skilledProficiencyChoices ?? []);
  const [fightingStyle, setFightingStyle] = useState(initialInput?.fightingStyle ?? "defense");
  const [divineOrder, setDivineOrder] = useState(initialInput?.divineOrder ?? "protector");
  const [primalOrder, setPrimalOrder] = useState(initialInput?.primalOrder ?? "warden");
  const [selectedExpertise, setRogueExpertiseChoices] = useState<string[]>(initialInput?.rogueExpertiseChoices ?? []);
  const [eldritchInvocation, setEldritchInvocation] = useState(initialInput?.eldritchInvocation ?? "eldritch-mind");
  const [pactTomeCantripChoices, setPactTomeCantripChoices] = useState<string[]>(initialInput?.pactTomeCantripChoices ?? []);
  const [pactTomeRitualChoices, setPactTomeRitualChoices] = useState<string[]>(initialInput?.pactTomeRitualChoices ?? []);
  const [draftTouched, setDraftTouched] = useState(props.initiallyTouched);
  const [draftSaveStatus, setDraftSaveStatus] = useState<DraftWriteStatus>(props.initiallyTouched && !reviewing ? "saved" : "idle");
  const [closeStep, setCloseStep] = useState<DraftCloseStep>();
  const closePromptOpen = Boolean(closeStep);
  const [creating, setCreating] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(storedDraft?.pending ? storedDraft : undefined);
  const [planSendUnconfirmed, setPlanSendUnconfirmed] = useState(planning && !!storedDraft?.planSendUnconfirmed);
  const [error, setError] = useState("");

  function requestClose(): void {
    if (creating || rolling) return;
    if (unconfirmed) {
      if (draftSaveStatus === "saved") props.onClose();
      return;
    }
    if (draftTouched) {
      setCloseStep(reviewing ? "review" : "choose");
      return;
    }
    props.onClose();
  }

  const withdrawn = !!(reviewing && editor?.stale && !creating && !unconfirmed);
  const dialogRef = useModalAccessibility<HTMLDivElement>(requestClose, { enabled: !unconfirmed && !withdrawn, initialFocusRef: headingRef });
  useLayoutEffect(() => {
    const area = scrollRef.current;
    if (!area) return;
    // A software keyboard can shrink the step after the browser has already
    // focused the field. Keep it in the scrollable area above the footer.
    const observer = new ResizeObserver(() => {
      area.querySelector<HTMLElement>(":is(input, textarea, select):focus")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, [unconfirmed, withdrawn]);
  useLayoutEffect(() => {
    if (lastStep.current === openStep || !bodyRef.current) return;
    lastStep.current = openStep;
    // Wide screens scroll the choices, narrow ones scroll choices and sheet together.
    bodyRef.current.scrollTop = 0;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    bodyRef.current.focus({ preventScroll: true });
    setPrevious(undefined);
    setError("");
  }, [openStep]);

  const template = props.templates.find((item) => item.id === templateId);
  const origins = props.origins;
  const species = origins?.species.find((item) => item.id === speciesId);
  const background = origins?.backgrounds.find((item) => item.id === backgroundId);
  const classSkillChoice = origins?.classSkillChoices.find((item) => item.templateId === templateId);
  const classLanguageChoice = origins?.classLanguageChoices.find((item) => item.templateId === templateId);
  const classStartingEquipment = origins?.classStartingEquipment.find((item) => item.templateId === templateId);
  const backgroundStartingEquipment = origins?.backgroundStartingEquipment.find((item) => item.backgroundId === backgroundId);
  const classWeaponMasteryChoice = origins?.classWeaponMasteryChoices.find((item) => item.templateId === templateId);
  const classSpellChoice = origins?.classSpellChoices.find((item) => item.templateId === templateId);
  const classEquipmentPackageId = classStartingEquipment?.packages.some((pkg) => pkg.id === classEquipmentPackageChoice)
    ? classEquipmentPackageChoice
    : classStartingEquipment?.packages[0]?.id ?? "";
  const backgroundEquipmentPackageId = backgroundStartingEquipment?.packages.some((pkg) => pkg.id === backgroundEquipmentPackageChoice)
    ? backgroundEquipmentPackageChoice
    : backgroundStartingEquipment?.packages[0]?.id ?? "";
  const classEquipmentPackage = classStartingEquipment?.packages.find((pkg) => pkg.id === classEquipmentPackageId);
  const backgroundEquipmentPackage = backgroundStartingEquipment?.packages.find((pkg) => pkg.id === backgroundEquipmentPackageId);
  const resolvedClassEquipmentChoices = Object.fromEntries((classEquipmentPackage?.choices ?? [])
    .filter((choice) => !choice.matchSelection)
    .map((choice) => [choice.id, choice.optionIds.includes(classEquipmentChoiceValues[choice.id] ?? "") ? classEquipmentChoiceValues[choice.id] ?? "" : choice.optionIds[0] ?? ""]));
  const resolvedBackgroundEquipmentChoices = Object.fromEntries((backgroundEquipmentPackage?.choices ?? [])
    .filter((choice) => !choice.matchSelection)
    .map((choice) => [choice.id, choice.optionIds.includes(backgroundEquipmentChoiceValues[choice.id] ?? "") ? backgroundEquipmentChoiceValues[choice.id] ?? "" : choice.optionIds[0] ?? ""]));
  const resolvedBackgroundToolProficiencyChoice = backgroundStartingEquipment?.toolProficiencyChoice.optionIds.includes(backgroundToolProficiencyChoice)
    ? backgroundToolProficiencyChoice
    : "";
  const spreadAbilities = background?.abilityScores ?? [];
  const spreadPriority = classPriorities(templateId, origins).filter((ability) => spreadAbilities.includes(ability));
  const plusTwo = spreadAbilities.includes(plusTwoChoice) ? plusTwoChoice : spreadPriority[0] ?? "";
  const plusOneFallback = spreadPriority.find((ability) => ability !== plusTwo) ?? "";
  const plusOne = spreadAbilities.includes(plusOneChoice) && plusOneChoice !== plusTwo ? plusOneChoice : plusOneFallback;
  const abilityScoreIncreases: Record<string, number> = spreadMode === "2-1"
    ? { [plusTwo]: 2, [plusOne]: 1 }
    : Object.fromEntries(spreadAbilities.map((ability) => [ability, 1]));
  const baseScores = selectedScores(scoreMethod, scoreChoices);
  const finalAbilityPreview = baseScores && previewCreatorAbilityScores(baseScores, abilityScoreIncreases);
  const humanSkillOptions = origins?.skills.filter((skill) => !background?.skillProficiencies.includes(skill.id) && !classSkillProficiencies.includes(skill.id)) ?? [];
  const classSkillOptions = origins?.skills.filter((skill) =>
    classSkillChoice?.skillIds.includes(skill.id)
    && !background?.skillProficiencies.includes(skill.id)
    && !(speciesId === "human" && skill.id === skillProficiency)
  ) ?? [];
  const originLanguageOptions = origins?.languages.filter((language) => origins.originLanguageChoice.languageIds.includes(language.id)) ?? [];
  const classLanguageOptions = origins?.languages.filter((language) =>
    classLanguageChoice?.languageIds.includes(language.id)
    && !origins.originLanguageChoice.fixedLanguageIds.includes(language.id)
    && !originLanguageChoices.includes(language.id)
    && !classLanguageChoice.fixedLanguageIds.includes(language.id)
  ) ?? [];
  const selectedDraconicAncestor = origins?.draconicAncestors.find((ancestor) => ancestor.id === draconicAncestry);
  const selectedGiantAncestry = origins?.giantAncestries.find((ancestry) => ancestry.id === giantAncestry);
  const weaponMasteryOptions = origins?.weaponMasteryOptions.filter((weapon) => classWeaponMasteryChoice?.weaponIds.includes(weapon.id)) ?? [];
  const expectedClassCantripCount = (classSpellChoice?.cantripCount ?? 0)
    + (templateId === "cleric" && divineOrder === "thaumaturge" ? 1 : 0)
    + (templateId === "druid" && primalOrder === "magician" ? 1 : 0);
  const classCantripOptions = origins?.spellOptions.filter((spell) => spell.level === 0 && classSpellChoice?.cantripIds.includes(spell.id)) ?? [];
  const classLevelOneSpellOptions = origins?.spellOptions.filter((spell) => spell.level === 1 && classSpellChoice?.levelOneSpellIds.includes(spell.id) && !classSpellChoice.alwaysPreparedSpellIds.includes(spell.id)) ?? [];
  const backgroundMagicInitiate = origins?.originFeatOptions.find((feat) => feat.id === background?.feat && feat.magicInitiateClass);
  const humanMagicInitiate = speciesId === "human" ? origins?.originFeatOptions.find((feat) => feat.id === originFeat && feat.magicInitiateClass) : undefined;
  const magicInitiateOptions = (feat: typeof backgroundMagicInitiate, level: 0 | 1) => origins?.spellOptions.filter((spell) => spell.level === level && feat?.magicInitiateClass && spell.classes.includes(feat.magicInitiateClass)) ?? [];
  const known = knownBeforeSkilled(background, classStartingEquipment, {
    classSkillProficiencies, classToolProficiencyChoices, backgroundToolProficiencyChoice: resolvedBackgroundToolProficiencyChoice,
    skillProficiency: speciesId === "human" ? skillProficiency : undefined
  });
  const activeSkilled = speciesId === "human" && originFeat === "Skilled" ? skilledProficiencyChoices : [];
  const rogueExpertiseOptions = origins?.skills.filter((skill) => known.has(skill.id) || activeSkilled.includes(skill.id)) ?? [];
  const rogueExpertiseChoices = selectedExpertise.filter((id) => rogueExpertiseOptions.some((skill) => skill.id === id));
  const pactTomeCantripOptions = origins?.spellOptions.filter((spell) => spell.level === 0) ?? [];
  const pactTomeRitualOptions = origins?.spellOptions.filter((spell) => spell.level === 1 && spell.ritual) ?? [];
  const selectedStartingGp = (classEquipmentPackage?.gp ?? 0) + (backgroundEquipmentPackage?.gp ?? 0);
  const speciesNeedsSpellAbility = speciesId === "elf" || speciesId === "gnome" || speciesId === "tiefling";
  const spellLabels = (ids: string[]) => ids.map((id) => origins?.spellOptions.find((spell) => spell.id === id)?.name ?? prettyOriginId(id));
  const skillLabel = (id: string) => origins?.skilledProficiencyOptions.find((option) => option.id === id)?.label ?? prettyOriginId(id);
  const languageLabel = (id: string) => origins?.languages.find((language) => language.id === id)?.label ?? prettyOriginId(id);
  const lineageSpells = (lineage: CharacterOriginsInfo["elfLineages"][number]) => t("{0} now, {1} at level 3, {2} at level 5",
    ...spellLabels([lineage.cantrip, lineage.level3Spell, lineage.level5Spell]));
  const classFeature = [origins?.fightingStyles.find((choice) => templateId === "fighter" && choice.id === fightingStyle),
    origins?.divineOrders.find((choice) => templateId === "cleric" && choice.id === divineOrder),
    origins?.primalOrders.find((choice) => templateId === "druid" && choice.id === primalOrder),
    origins?.eldritchInvocations.find((choice) => templateId === "warlock" && choice.id === eldritchInvocation)].find(Boolean);
  const speciesDetail = [
    speciesId === "dragonborn" && selectedDraconicAncestor?.name, speciesId === "goliath" && selectedGiantAncestry?.name,
    speciesId === "elf" && origins?.elfLineages.find((row) => row.id === elfLineage)?.name,
    speciesId === "gnome" && origins?.gnomeLineages.find((row) => row.id === gnomeLineage)?.name,
    speciesId === "tiefling" && origins?.tieflingLegacies.find((row) => row.id === tieflingLegacy)?.name
  ].filter((value): value is string => !!value);
  const spellSources = [
    [t("Cantrips"), classCantripChoices],
    [t("Spellbook"), templateId === "wizard" ? wizardSpellbookChoices : []],
    [t("Prepared"), classPreparedSpellChoices],
    [t("Always prepared"), classSpellChoice?.alwaysPreparedSpellIds ?? []],
    [backgroundMagicInitiate ? `${backgroundMagicInitiate.name} · ${prettyOriginId(backgroundMagicInitiateAbility)}` : "", backgroundMagicInitiate ? [...backgroundMagicInitiateCantrips, backgroundMagicInitiateSpell] : []],
    [humanMagicInitiate ? `Human · ${humanMagicInitiate.name} · ${prettyOriginId(originFeatMagicInitiateAbility)}` : "", humanMagicInitiate ? [...originFeatMagicInitiateCantrips, originFeatMagicInitiateSpell] : []],
    [t("Pact Tome"), templateId === "warlock" && eldritchInvocation === "pact-of-the-tome" ? [...pactTomeCantripChoices, ...pactTomeRitualChoices] : []]
  ].map(([label, ids]) => [label, (ids as string[]).filter(Boolean)] as [string, string[]]);
  const trainedSkills = [...new Set([...(background?.skillProficiencies ?? []), ...classSkillProficiencies,
    ...(speciesId === "human" && skillProficiency ? [skillProficiency] : []), ...activeSkilled])]
    .flatMap((id) => origins?.skills.find((skill) => skill.id === id) ?? [])
    .map((skill) => ({ ...skill, expert: templateId === "rogue" && rogueExpertiseChoices.includes(skill.id) }));
  const languageLabels = ["common", ...originLanguageChoices, ...(classLanguageChoice?.fixedLanguageIds ?? []), ...classLanguageChoices].map(languageLabel);
  const templateData = template?.data ?? {};
  const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  const fromBook = (id: string) => origins?.campaignGuides?.[id]?.from;
  const guideText = (id: string, name: string) => origins?.campaignGuides?.[id]?.text[name];
  const classData = {
    hitDie: (templateData.hitDice as { size?: string } | undefined)?.size, saves: strings(templateData.saveProficiencies), features: strings(templateData.features)
  };
  const heroTitle = t("Level 1 {0}", [species?.name, template?.name].filter(Boolean).join(" "));
  const identity: SheetIdentity = {
    icon: (() => { const Icon = classIcons[templateId] ?? UserPlus; return <Icon size={22} />; })(),
    name: name.trim(), title: heroTitle, background: background?.name, abilities: finalAbilityPreview,
    skills: trainedSkills, languages: languageLabels, gold: selectedStartingGp,
    features: [...new Set([...classData.features, ...(classFeature ? [classFeature.name] : []), ...speciesDetail, ...(species?.traits ?? []),
      ...(background ? [background.feat] : []), ...(speciesId === "human" ? [originFeat] : [])])],
    spells: [...new Set(spellSources.flatMap(([, ids]) => spellLabels(ids)))]
  };
  const boosts = spreadMode === "2-1" ? `${t(prettyOriginId(plusTwo))} +2, ${t(prettyOriginId(plusOne))} +1`
    : spreadAbilities.map((ability) => t(prettyOriginId(ability)) + " +1").join(", ");
  const choices = ([
    [t("Class"), [template?.name, classFeature?.name].filter(Boolean).join(" · ")],
    [t("Species"), [species?.name, ...speciesDetail].filter(Boolean).join(" · ")],
    [t("Human origin feat"), speciesId === "human" ? [originFeat, ...activeSkilled.map((id) => t(skillLabel(id)))].join(" · ") : ""],
    [t("Background"), [background?.name, background?.feat].filter(Boolean).join(" · ")],
    [t("Ability scores"), `${t(scoreLabels[scoreMethod])} · ${boosts}`],
    [t("Skills"), trainedSkills.map((skill) => t(skill.label)).join(", ")],
    [t("Expertise"), templateId === "rogue" ? rogueExpertiseChoices.map((id) => t(skillLabel(id))).join(", ") : ""],
    [t("Languages"), languageLabels.join(", ")],
    ...spellSources.map(([label, ids]) => [label, spellLabels(ids).join(", ")]),
    [t("Weapon Mastery"), weaponMasteryChoices.map(prettyOriginId).join(", ")],
    [t("Gear"), [classEquipmentPackage?.label, backgroundEquipmentPackage?.label].filter(Boolean).join(" · ")]
  ] as Array<[string, string]>).filter(([, value]) => value);

  const abilityChoice = (label: string, name: string, value: string, onChange: (ability: string) => void) => <label className="creator-field">
    <span>{label}</span>
    <select aria-label={name} value={value} onChange={(event) => onChange(event.target.value)}>
      {(origins?.spellcastingAbilities ?? []).map((ability) => <option key={ability} value={ability}>{t(prettyOriginId(ability))}</option>)}
    </select>
  </label>;

  function magicInitiateChoices(title: string, group: string, feat: typeof backgroundMagicInitiate, picks: {
    cantrips: string[]; setCantrips: Dispatch<SetStateAction<string[]>>;
    spell: string; setSpell(id: string): void; ability: string; setAbility(id: string): void;
  }) {
    return <CreatorSection title={title} help={t("Cast the level 1 spell free once per Long Rest.")}>
      <fieldset className="creator-skill-choices">
        <legend>{t("Cantrips ({0}/2)", picks.cantrips.length)}</legend>
        <CharacterCreatorSpellOptions groupLabel={group + " cantrip"} spells={magicInitiateOptions(feat, 0)} selectedSpellIds={picks.cantrips} capacity={2}
          onSelectionChange={(id, checked) => picks.setCantrips((current) => updateCreatorPicks(current, id, checked, 2))} />
      </fieldset>
      <fieldset className="creator-skill-choices">
        <legend>{t("Level 1 spell ({0}/1)", picks.spell ? 1 : 0)}</legend>
        <CharacterCreatorSpellOptions single groupLabel={group + " level 1 spell"} spells={magicInitiateOptions(feat, 1)} selectedSpellIds={picks.spell ? [picks.spell] : []} capacity={1}
          onSelectionChange={(id, checked) => picks.setSpell(checked ? id : "")} />
      </fieldset>
      {abilityChoice(t("Spellcasting ability"), group + " spellcasting ability", picks.ability, picks.setAbility)}
    </CreatorSection>;
  }

  function creationInput(): CharacterCreateInput {
    const input: CharacterCreateInput = { name, ownerUserId };
    if (!origins) return input;
    input.creationMode = "level-one-srd";
    if (scoreMethod === "standard-array") {
      input.abilityScoreMethod = "standard-array";
      input.standardArrayAssignment = { ...standardArrayAssignment };
    } else {
      input.abilityScoreMethod = scoreMethod;
      if (baseScores) input.abilityScores = { ...baseScores };
      if (scoreMethod === "rolled") input.scoreRoll = scoreChoices.rolled?.scoreRoll;
    }
    input.backgroundId = backgroundId;
    input.speciesId = speciesId;
    input.abilityScoreIncreases = abilityScoreIncreases;
    input.classSkillProficiencies = [...classSkillProficiencies];
    input.originLanguageChoices = [...originLanguageChoices];
    input.classLanguageChoices = [...classLanguageChoices];
    input.classEquipmentPackageId = classEquipmentPackageId;
    input.backgroundEquipmentPackageId = backgroundEquipmentPackageId;
    if (Object.keys(resolvedClassEquipmentChoices).length > 0) input.classEquipmentChoices = resolvedClassEquipmentChoices;
    if (Object.keys(resolvedBackgroundEquipmentChoices).length > 0) input.backgroundEquipmentChoices = resolvedBackgroundEquipmentChoices;
    input.classToolProficiencyChoices = [...classToolProficiencyChoices];
    if (resolvedBackgroundToolProficiencyChoice) input.backgroundToolProficiencyChoice = resolvedBackgroundToolProficiencyChoice;
    input.weaponMasteryChoices = [...weaponMasteryChoices];
    input.classCantripChoices = [...classCantripChoices];
    input.classPreparedSpellChoices = [...classPreparedSpellChoices];
    if (templateId === "wizard") input.wizardSpellbookChoices = [...wizardSpellbookChoices];
    if (templateId === "fighter") input.fightingStyle = fightingStyle;
    if (templateId === "cleric") input.divineOrder = divineOrder;
    if (templateId === "druid") input.primalOrder = primalOrder;
    if (templateId === "rogue") input.rogueExpertiseChoices = [...rogueExpertiseChoices];
    if (templateId === "warlock") {
      input.eldritchInvocation = eldritchInvocation;
      if (eldritchInvocation === "pact-of-the-tome") {
        input.pactTomeCantripChoices = [...pactTomeCantripChoices];
        input.pactTomeRitualChoices = [...pactTomeRitualChoices];
      }
    }
    if (backgroundMagicInitiate) {
      input.backgroundMagicInitiateCantrips = [...backgroundMagicInitiateCantrips];
      if (backgroundMagicInitiateSpell) input.backgroundMagicInitiateSpell = backgroundMagicInitiateSpell;
      input.backgroundMagicInitiateAbility = backgroundMagicInitiateAbility;
    }
    if (speciesId === "dragonborn") input.draconicAncestry = draconicAncestry;
    if (speciesId === "goliath") input.giantAncestry = giantAncestry;
    if (speciesId === "human") {
      if (skillProficiency) input.skillProficiency = skillProficiency;
      input.originFeat = originFeat;
      if (originFeat === "Skilled") input.skilledProficiencyChoices = [...skilledProficiencyChoices];
      if (humanMagicInitiate) {
        input.originFeatMagicInitiateCantrips = [...originFeatMagicInitiateCantrips];
        if (originFeatMagicInitiateSpell) input.originFeatMagicInitiateSpell = originFeatMagicInitiateSpell;
        input.originFeatMagicInitiateAbility = originFeatMagicInitiateAbility;
      }
    }
    if (speciesId === "elf") {
      input.elfLineage = elfLineage;
      if (elfLineage === "high-elf") input.elfCantrip = elfCantrip;
    }
    if (speciesId === "gnome") input.gnomeLineage = gnomeLineage;
    if (speciesId === "tiefling") input.tieflingLegacy = tieflingLegacy;
    if (speciesNeedsSpellAbility) input.speciesSpellcastingAbility = spellAbility;
    return input;
  }

  /** Weapons in the chosen kits come first, because those are the ones in hand. */
  const kitItems = [...(classEquipmentPackage?.grants ?? []), ...(backgroundEquipmentPackage?.grants ?? [])].map((grant) => grant.entryId);
  const usesTome = templateId === "warlock" && eldritchInvocation === "pact-of-the-tome";
  const hasSpells = !!backgroundMagicInitiate || !!humanMagicInitiate || usesTome || expectedClassCantripCount > 0
    || !!classSpellChoice && classSpellChoice.preparedSpellCount + classSpellChoice.spellbookSpellCount > 0;
  const steps: CharacterCreatorStep[] = origins ? characterCreatorSteps.filter((step) => step !== "Spells" || hasSpells) : ["Class", "Finish"];

  function openCreatorStep(step: CharacterCreatorStep) {
    setOpenStep(step);
    setVisited((current) => current.includes(step) ? current : [...current, step]);
  }

  function pickBackground(id: string) {
    setBackgroundId(id);
    setRogueExpertiseChoices([]);
    setClassSkillProficiencies([]);
    setBackgroundEquipmentPackageChoice("");
    setBackgroundEquipmentChoiceValues({});
    setBackgroundToolProficiencyChoice("");
    setBackgroundMagicInitiateCantrips([]);
    setBackgroundMagicInitiateSpell("");
  }

  function pickClass(id: string) {
    setTemplateId(id);
    setClassSkillProficiencies([]);
    setClassLanguageChoices([]);
    setClassEquipmentPackageChoice("");
    setClassEquipmentChoiceValues({});
    setClassToolProficiencyChoices([]);
    setWeaponMasteryChoices([]);
    setClassCantripChoices([]);
    setClassPreparedSpellChoices([]);
    setWizardSpellbookChoices([]);
    setRogueExpertiseChoices([]);
    setPactTomeCantripChoices([]);
    setPactTomeRitualChoices([]);
    const suggested = classSuggestion(id, origins);
    if (!origins || !suggested) return;
    if (!picked.species && origins.species.some((row) => row.id === suggested.species)) {
      setSpeciesId(suggested.species);
      setSpellAbility(castingAbility(id, origins));
    }
    if (!picked.background && suggested.background !== backgroundId && origins.backgrounds.some((row) => row.id === suggested.background)) {
      pickBackground(suggested.background);
      setBackgroundMagicInitiateAbility(castingAbility(id, origins));
    }
    if (!picked.scores) setScoreChoices((current) => ({ ...current, "standard-array": suggestScores(id, undefined, origins) }));
  }

  const pickFrom = (set: Dispatch<SetStateAction<string[]>>, capacity: number) => (id: string, checked: boolean) =>
    set((current) => updateCreatorPicks(current, id, checked, capacity));

  const stepName: CharacterCreatorStep = steps.includes(openStep) ? openStep : "Class";
  const stepIndex = steps.indexOf(stepName);
  const draftSnapshot: StoredCharacterCreatorDraft = {
    templateId,
    stepIndex: legacyStepIndex(stepName, !!origins),
    ...(origins ? { step: stepName } : {}),
    input: creationInput(),
    ...(planSendUnconfirmed && { planSendUnconfirmed: true as const }),
    ...(origins ? { scoreChoices } : {})
  };
  const suggestion = origins && classSuggestion(templateId, origins);
  const quickBuild = !!suggestion && stepName === "Class" && visited.length === 1;
  const validationIssues = validateCharacterCreatorInput({ template, origins, value: draftSnapshot.input });
  const owners = props.members.filter((member) => member.campaignId === props.campaignId && member.active);
  const missingOwner = !owners.some((member) => member.user.id === ownerUserId);
  if (missingOwner) validationIssues.push({ step: "Finish", message: "Choose a current member to play this character." });
  const draftFingerprint = JSON.stringify(draftSnapshot);
  const { onPreview } = props;
  const scorePending = scoreMethod === "rolled" && scoreChoices.pendingRollKey;
  const activeScoreError = scorePending
    ? { message: rolling ? t("The host is recording your dice.") : t("Resolve the pending roll under Abilities or choose another method.") }
    : characterScoreIssue(draftSnapshot.input);
  if (scorePending && scoreChoices.rolled && activeScoreError) validationIssues.push({ step: "Abilities", message: activeScoreError.message });
  const incomplete = validationIssues.some((issue) => issue.step !== "Finish");
  // The live sheet uses the same recommendations as Fill choices for anything
  // still open. Never synthesize dice, scores or a finished submission.
  const forPreview = !incomplete ? draftSnapshot.input : !activeScoreError && template && origins
    ? suggestCharacter(templateId, origins, { ownerUserId, name: template.name }, draftSnapshot.input) : undefined;
  const previewInput = forPreview && characterPreviewInput(template, forPreview);
  if (previewInput && sourcePlanId) previewInput.sourcePlanId = sourcePlanId;
  const build = JSON.stringify([templateId, previewInput]);
  const canPreview = !!onPreview && !!template && !!previewInput;
  if (canPreview && !incomplete && hostIssues?.build === build) {
    for (const message of hostIssues.messages) validationIssues.push({ step: "Finish", message });
  }
  const exportable = !reviewing && template && stepName === "Finish" && !validationIssues.length
    ? planChoices(template.id, draftSnapshot.input) : undefined;
  if ((planning || direct) && !validationIssues.length && stepName === "Finish" && !exportable) {
    validationIssues.push({ step: "Finish", message: "Use a single-line name of up to 120 characters and valid character choices." });
  }
  if (direct?.positions && !position) {
    const message = !props.startingPositions ? t("Loading starting positions…")
      : props.startingPositions.failed ? t("Couldn’t load starting positions. Reopen the creator to try again.")
      : !props.startingPositions.positions?.length ? t("No starting positions are open. Ask the GM to offer a character in People.")
      : positionId ? t("Someone took that position. Choose another.") : t("Choose your starting position.");
    validationIssues.push({ step: "Finish", message });
  }
  if (editor?.stale) validationIssues.push({ step: "Finish", message: "This plan changed. Close and reopen character plans to check the latest version." });
  if (planning && !draftTouched && editor?.original?.status === "sent") validationIssues.push({ step: "Finish", message: "This version is already with your GM. Make a change before resending." });
  if (reviewing && feedback.trim()) validationIssues.push({ step: "Finish", message: "Send or clear your feedback before approving." });

  useEffect(() => {
    if (!draftTouched || unconfirmed || reviewing || creating) return;
    setDraftSaveStatus(store.change(JSON.parse(draftFingerprint) as StoredCharacterCreatorDraft));
  }, [draftFingerprint, store, draftTouched, unconfirmed, reviewing, creating]);
  useLayoutEffect(() => {
    if (error) bodyRef.current?.querySelector<HTMLElement>(".creator-error[role=alert]")?.scrollIntoView({ block: "nearest" });
  }, [error]);

  function loadPlan(fields: CharacterPlanChoices) {
    const target = props.templates.find((item) => item.id === fields.templateId && item.systemId === "dnd-5e-srd");
    const draft = planDraft(fields, props.currentUserId);
    if (!target || !origins || validateCharacterCreatorInput({ template: target, origins, value: draft.input }).length) {
      setError("These choices don’t match the current level-one rules. Review the plan at the original table.");
      return;
    }
    if (!planning && !direct) draft.input.ownerUserId = "";
    props.onReview(draft);
  }

  async function sendFeedback() {
    if (!editor?.original || !reviewing || editor.stale || creating || !feedback.trim()) return;
    const { id, updatedAt } = editor.original;
    setCreating(true);
    setError("");
    try {
      await editor.access.update({ action: "return", id, expectedUpdatedAt: updatedAt, feedback: feedback.trim() });
      props.onClose();
    } catch (reason) {
      setCreating(false);
      setError(errorMessage(reason));
    }
  }

  function discardDraft(): void {
    const result = store.change();
    if (result === "conflict") setDraftSaveStatus(result);
    if (result === "failed" || result === "conflict") setCloseStep(result);
    else props.onClose();
  }

  function keepDraftAndClose(): void {
    const result = store.change(draftSnapshot);
    setDraftSaveStatus(result);
    if (result !== "saved") {
      setCloseStep(undefined);
      setError("This browser could not save the character draft. The creator stayed open so your work is not lost.");
      return;
    }
    props.onClose();
  }

  async function submit() {
    if (!template || creating || (!unconfirmed && validationIssues.length > 0)) return;
    if (editor && planning) {
      if (!exportable || editor.stale) return;
      // A GM may approve the plan before a disconnected player receives the reply.
      const saved = store.change({ ...draftSnapshot, planSendUnconfirmed: true });
      setDraftSaveStatus(saved);
      if (saved === "conflict") {
        setError("Another tab changed your draft. Download this plan or reopen to review its copy.");
        return;
      }
      setCreating(true);
      setError("");
      let accepted = false;
      try {
        await sendCharacterPlan(editor, exportable, () => {
          accepted = true;
          return saved === "saved" && store.clearSubmitted();
        });
        props.onClose();
      } catch (reason) {
        if (accepted) return; // The table changed during refresh. Do not restore the submitted draft.
        if (reason instanceof ApiError && reason.status >= 400 && reason.status < 500 && reason.status !== 408) {
          setDraftSaveStatus(store.change(draftSnapshot));
        } else {
          setPlanSendUnconfirmed(true);
        }
        setCreating(false);
        setError(errorMessage(reason));
      }
      return;
    }
    // Freeze the exact input before the first request. Restoring a draft never
    // sends it, and checking it must not substitute today's form defaults.
    const submitted = unconfirmed ?? {
      ...draftSnapshot, pending: {
        systemId: template.systemId, idempotencyKey: newCreationKey(),
        ...(direct && { playerCreation: { ...direct.binding,
          ...(position && { position: { actorId: position.actorId, expectedUpdatedAt: position.updatedAt } }),
        } }),
      },
    };
    if (!submitted.pending || submitted.pending.systemId !== template.systemId || submitted.templateId !== template.id) return;
    const saved = store.change(submitted);
    setDraftSaveStatus(saved);
    if (saved === "conflict") {
      setError("Another tab changed this character. Reopen the creator to review its copy.");
      return;
    }
    setCreating(true);
    setError("");
    try {
      await props.onCreate(template, submitted.input, { idempotencyKey: submitted.pending.idempotencyKey, replayOnly: !!unconfirmed,
        ...(submitted.pending.playerCreation && { playerCreation: submitted.pending.playerCreation }) },
        sourcePlanId, store.clearSubmitted, props.artwork?.give);
    } catch (submitError) {
      if (!unconfirmed && submitError instanceof ApiError && ([400, 401, 403, 404, 422].includes(submitError.status) || ((reviewing || direct) && submitError.status === 409))) {
        setDraftSaveStatus(store.change(draftSnapshot));
      } else {
        setUnconfirmed(submitted);
      }
      setError(errorMessage(submitError));
      setCreating(false);
    }
  }

  function applySuggestions() {
    if (!origins || !template || rolling) return;
    const next = suggestCharacter(template.id, origins, { name, ownerUserId }, quickBuild ? {
      // A quick build keeps the class feature chosen on this page and suggests the rest.
      name, ownerUserId,
      ...(templateId === "fighter" && { fightingStyle }), ...(templateId === "cleric" && { divineOrder }),
      ...(templateId === "druid" && { primalOrder }), ...(templateId === "warlock" && { eldritchInvocation })
    } : draftSnapshot.input);
    if (!next) {
      setError("The class catalog is incomplete. Reopen the creator or choose the options yourself.");
      return;
    }
    const first = validateCharacterCreatorInput({ template, origins, value: next })
      .find((issue) => issue.step !== "Finish");
    if (first) {
      setError(first.message);
      return;
    }
    props.onReview({ ...draftSnapshot, stepIndex: 3, step: "Finish", input: next, scoreChoices: initialScoreChoices(next, scoreChoices) }, draftSnapshot);
  }

  async function rollScores() {
    if (!props.onRollScores || rolling) return;
    // Save before the POST. A lost reply or reload can then recover the same
    // private roll without sending the key in a character or shared plan.
    const key = scoreChoices.pendingRollKey ?? newCreationKey();
    const pending = { ...scoreChoices, pendingRollKey: key };
    if (!reviewing) setDraftSaveStatus(store.change({ ...draftSnapshot, scoreChoices: pending }));
    setScoreChoices(pending);
    setDraftTouched(true);
    setRolling(true);
    setRollError(undefined);
    try {
      const scoreRoll = await props.onRollScores(key);
      const abilityScores = suggestScores(templateId, scoreRoll.dice.map(rolledScore), origins);
      setScoreChoices(current => ({ ...current, pendingRollKey: undefined, rolled: { scoreRoll, abilityScores } }));
    } catch (reason) {
      // A new session or a removed Chat post can make this receipt unavailable.
      // Never replace the key automatically, especially on a timeout.
      setRollError(reason instanceof ApiError && reason.status === 409
        ? { conflict: true, message: "The table can’t recover these dice. Check Chat before rolling again. Clearing the request keeps your draft and chat history." }
        : { message: errorMessage(reason) });
    } finally {
      setRolling(false);
    }
  }

  if (withdrawn) return <CharacterPlanUnavailable onClose={props.onClose} />;
  if (unconfirmed) {
    return <CheckCharacterCreation name={unconfirmed.input.name} busy={creating} error={error} reviewing={reviewing}
      saved={draftSaveStatus === "saved"} close={props.onClose} check={() => void submit()}
      edit={!origins && needsOriginCatalog(unconfirmed) ? undefined : () => {
        setError("");
        setUnconfirmed(undefined);
        setDraftTouched(true);
      }} />;
  }

  const visibleValidationIssues = stepName === "Finish" ? validationIssues : validationIssues.filter((issue) => issue.step === stepName);
  const stepPicks: Partial<Record<CharacterCreatorStep, string>> = origins ? {
    Class: template?.name, Species: species?.name, Background: background?.name, Abilities: t(scoreLabels[scoreMethod]),
    Skills: trainedSkills.map((skill) => t(skill.label)).join(", "), Spells: t("{0} spells", identity.spells.length),
    Equipment: `${selectedStartingGp} gp`, Finish: name.trim()
  } : { Class: template?.name, Finish: name.trim() };
  const creatorStepList = steps.map((id) => ({
    id, pick: stepPicks[id], left: id === "Finish" && !visited.includes(id) ? 0 : validationIssues.filter((issue) => issue.step === id).length, visited: visited.includes(id)
  }));
  const stepHeadings: Record<CharacterCreatorStep, string> = {
    Class: t("Choose a class"), Species: t("Choose a species"), Background: t("Choose a background"), Abilities: t("Set your ability scores"),
    Skills: t("Pick skills and languages"), Spells: t("Pick your spells"), Equipment: t("Choose your gear"), Finish: t("Name your hero")
  };
  const pointsLeft = scoreMethod === "point-buy" ? pointBuyBudget - pointBuyCost(scoreChoices["point-buy"]) : 0;

  return (
    <div className="modal-backdrop creator-backdrop" ref={observePanelViewport} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
      <div
        ref={dialogRef}
        className="modal-dialog character-creator guided-creator"
        data-guided={!!origins || undefined}
        role="dialog"
        aria-modal={closePromptOpen ? undefined : "true"}
        aria-hidden={closePromptOpen ? "true" : undefined}
        inert={closePromptOpen ? true : undefined}
        aria-busy={creating || undefined}
        aria-label={planning ? t("Plan a character") : reviewing ? t("Review character plan") : t("Character creator")}
        tabIndex={-1}
        // Run after the field handler. Updating this controlled form during
        // input capture can restore the old value before the first change.
        onChange={() => setDraftTouched(true)}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest(".creator-card, .segmented-control button")) setDraftTouched(true);
        }}
      >
        <header className="creator-header">
          <div>
            <h2 ref={headingRef} tabIndex={-1}>{planning ? t("Plan a character") : reviewing ? t("Review character plan") : t("Create a character")}</h2>
            <p>{origins ? t("Level 1 · D&D SRD 5.2.1") : template?.name || t("Choose a class to begin")}</p>
            {reviewing ? <small>{t("Edits stay here until approval.")}</small>
              : (!draftTouched || draftSaveStatus === "idle") && origins && <small>{editor?.original ? t("Edits stay private until you send.") : t("Only this browser keeps your draft.")}</small>}
            {rolling && <small role="status">{t("Waiting for ability scores…")}</small>}
            {!creating && !rolling && draftTouched && draftSaveStatus === "saved" && <small role="status">{t("Draft saved in this browser.")}</small>}
            {draftTouched && draftSaveStatus === "conflict" && <small role="alert">{t("Another tab changed the draft. This version is only in this editor.")}</small>}
            {(creating || draftTouched) && draftSaveStatus === "failed" && <small role="alert">{t("Draft could not be saved in this browser.")}{creating && t(" Keep this tab open until the table confirms.")}</small>}
          </div>
          <div className="inline-actions" inert={creating || undefined}>
            {draftTouched && !reviewing && <button className="ghost-button" type="button" disabled={rolling} onClick={requestClose} aria-label={t("Discard draft")} title={t("Discard draft")}>
              <Trash2 aria-hidden="true" size={16} /><span>{t("Discard draft")}</span>
            </button>}
            <button className="icon-button" type="button" aria-label={t("Close character creator")} disabled={rolling} onClick={requestClose}><X size={16} /></button>
          </div>
        </header>
        <CreatorSteps steps={creatorStepList} current={stepName} disabled={rolling} inert={creating || undefined}
          onOpen={(step) => openCreatorStep(step as CharacterCreatorStep)} />
        <div ref={scrollRef} className="creator-main">
        <div ref={bodyRef} className="creator-body" role="group" aria-label={t("{0} choices", t(stepName))} tabIndex={-1} inert={creating || undefined}>
          {origins && <header className="creator-step-intro">
            <h3>{stepHeadings[stepName]}</h3>
            {stepName === "Class" && <p>{planning ? t("Send your plan to the GMs when it’s ready. They can edit and create it for you.")
              : direct ? t("Build your own character. Finish to join the party immediately. You can use Quick build and change its suggestions.")
              : t("Pick a class, then go step by step. Quick build finishes the rest for you, and you can change anything after.")}</p>}
          </header>}
          {quickBuild && !draftTouched && !editor?.original && <LoadPlan onRead={loadPlan} />}
          {previous && stepName === "Finish" && <div className="creator-starter">
            <div><strong>{t("Review your {0}", template?.name)}</strong><p>{t("Change any choice in the steps.")} {planning ? t("A GM must approve your plan.") : reviewing ? t("Approval creates this character for the player.") : t("Only Create character adds this hero to the party.")}</p></div>
            <button className="ghost-button" type="button" onClick={() => props.onReview({
              ...previous, input: { ...previous.input, name: initialInput?.name === name ? previous.input.name : name, ownerUserId }
            })}>{t("Undo suggestions")}</button>
          </div>}
          {stepName === "Class" && <>
            <CreatorCards label={t("Class")} value={templateId} onChange={pickClass} options={props.templates.map((item) => {
              const Icon = origins && (classIcons[item.id] ?? BookOpen);
              return {
                id: item.id, name: item.name,
                summary: origins && (classGuides[item.id]?.role ?? classSuggestions[item.id]?.approach) || item.summary,
                tag: fromBook(item.id),
                icon: Icon && <Icon aria-hidden="true" size={19} />
              };
            })} />
            {origins && template && <CreatorGuide title={template.name} text={suggestion?.approach ?? template.summary}
              facts={[
                [t("Hit Die"), classData.hitDie],
                [t("Best abilities"), classPriorities(templateId, origins).slice(0, 2).map((ability) => t(prettyOriginId(ability))).join(", ")],
                [t("Saves"), classData.saves.map((ability) => t(prettyOriginId(ability))).join(", ")],
                [t("Armor"), classGuides[templateId]?.wears]
              ]}
              benefits={classData.features.map((feature) => ({ name: feature, summary: classGuides[templateId]?.features[feature] ?? guideText(templateId, feature) }))} />}
            {origins && templateId === "fighter" && <CreatorSection title={t("Fighting Style")}>
              <CreatorCards compact label={t("Fighting Style")} value={fightingStyle} options={origins.fightingStyles} onChange={setFightingStyle} />
            </CreatorSection>}
            {origins && templateId === "cleric" && <CreatorSection title={t("Divine Order")}>
              <CreatorCards compact label={t("Divine Order")} value={divineOrder} options={origins.divineOrders} onChange={(id) => { setDivineOrder(id); setClassCantripChoices([]); }} />
            </CreatorSection>}
            {origins && templateId === "druid" && <CreatorSection title={t("Primal Order")}>
              <CreatorCards compact label={t("Primal Order")} value={primalOrder} options={origins.primalOrders} onChange={(id) => { setPrimalOrder(id); setClassCantripChoices([]); }} />
            </CreatorSection>}
            {origins && templateId === "warlock" && <CreatorSection title={t("Eldritch Invocation")}>
              <CreatorCards compact label={t("Eldritch Invocation")} value={eldritchInvocation} options={origins.eldritchInvocations} onChange={(id) => { setEldritchInvocation(id); setPactTomeCantripChoices([]); setPactTomeRitualChoices([]); }} />
            </CreatorSection>}
          </>}
          {stepName === "Species" && origins && <>
            <CreatorCards compact label={t("Species")} value={speciesId} onChange={(id) => { setSpeciesId(id); setPicked((current) => ({ ...current, species: true })); }}
              options={origins.species.map((item) => ({
                id: item.id, name: item.name, summary: speciesGuides[item.id] ?? item.summary ?? item.traits.slice(0, 3).join(", "),
                tag: item.id === suggestion?.species ? t("Suits a {0}", template?.name) : fromBook(item.id)
              }))} />
            {species && <CreatorGuide title={species.name}
              facts={[[t("Size"), species.size], [t("Speed"), `${species.speed} ft.`], [t("Senses"), species.senses?.join(", ")]]}
              benefits={species.traits.map((trait) => ({ name: trait, summary: guideText(speciesId, trait) ?? traitGuides[trait] }))} />}
            {speciesId === "dragonborn" && <CreatorSection title={t("Draconic ancestry")}
              help={selectedDraconicAncestor ? t("{0} sets Breath Weapon damage and {1} resistance.", selectedDraconicAncestor.name, prettyOriginId(selectedDraconicAncestor.damageType)) : t("Choose the dragon ancestor that sets Breath Weapon damage and resistance.")}>
              <CreatorCards compact label={t("Draconic ancestry")} value={draconicAncestry} onChange={setDraconicAncestry}
                options={origins.draconicAncestors.map((ancestor) => ({ id: ancestor.id, name: ancestor.name, summary: prettyOriginId(ancestor.damageType) }))} />
            </CreatorSection>}
            {speciesId === "goliath" && <CreatorSection title={t("Giant ancestry")}
              help={t("The sheet tracks its uses; movement, conditions, and target effects remain manual.")}>
              <CreatorCards compact label={t("Giant ancestry")} value={giantAncestry} onChange={setGiantAncestry}
                options={origins.giantAncestries.map((ancestry) => ({ id: ancestry.id, name: ancestry.name, summary: ancestry.summary }))} />
            </CreatorSection>}
            {speciesId === "elf" && <CreatorSection title={t("Elven lineage")}>
              <CreatorCards compact label={t("Elven lineage")} value={elfLineage} onChange={setElfLineage}
                options={origins.elfLineages.map((lineage) => ({ id: lineage.id, name: lineage.name, summary: lineageSpells(lineage) }))} />
              {elfLineage === "high-elf" && <label className="creator-field">
                <span>{t("High Elf cantrip")}</span>
                <select aria-label={t("High Elf cantrip")} value={elfCantrip} onChange={(event) => setElfCantrip(event.target.value)}>
                  {origins.highElfCantrips.map((cantrip) => <option key={cantrip} value={cantrip}>{prettyOriginId(cantrip)}</option>)}
                </select>
              </label>}
            </CreatorSection>}
            {speciesId === "gnome" && <CreatorSection title={t("Gnomish lineage")}>
              <CreatorCards compact label={t("Gnomish lineage")} value={gnomeLineage} onChange={setGnomeLineage} options={origins.gnomeLineages.map((lineage) => ({ ...lineage, summary: gnomeLineageGuides[lineage.id] }))} />
            </CreatorSection>}
            {speciesId === "tiefling" && <CreatorSection title={t("Fiendish legacy")}>
              <CreatorCards compact label={t("Fiendish legacy")} value={tieflingLegacy} onChange={setTieflingLegacy}
                options={origins.tieflingLegacies.map((legacy) => ({ id: legacy.id, name: legacy.name, summary: t("Resists {0} damage", prettyOriginId(legacy.resistance)) }))} />
            </CreatorSection>}
            {speciesNeedsSpellAbility && abilityChoice(t("Spellcasting ability for species spells"), t("Species spellcasting ability"), spellAbility, setSpellAbility)}
            {speciesId === "human" && <CreatorSection title={t("Versatile origin feat")} help={t("Your background already gives you {0}.", background?.feat)}>
              <CreatorCards compact label={t("Human origin feat")} value={originFeat}
                options={origins.originFeats.map((feat) => ({ id: feat, name: feat, summary: featGuides[feat], disabled: feat === background?.feat, tag: feat === background?.feat ? t("Already granted") : undefined }))}
                onChange={(feat) => { setOriginFeat(feat); setSkilledProficiencyChoices([]); setOriginFeatMagicInitiateCantrips([]); setOriginFeatMagicInitiateSpell(""); }} />
            </CreatorSection>}
          </>}
          {stepName === "Background" && origins && <>
            <CreatorCards compact label={t("Background")} value={backgroundId} onChange={(id) => { pickBackground(id); setPicked((current) => ({ ...current, background: true })); }}
              options={origins.backgrounds.map((item) => ({
                id: item.id, name: item.name, summary: backgroundGuides[item.id] ?? item.summary,
                tag: item.id === suggestion?.background ? t("Suits a {0}", template?.name) : fromBook(item.id)
              }))} />
            {background && <CreatorGuide title={background.name}
              facts={[
                [t("Skills"), background.skillProficiencies.map((id) => t(skillLabel(id))).join(", ")],
                [t("Tools"), background.toolProficiencies.map(skillLabel).join(", ")],
                [t("Raises"), background.abilityScores.map((ability) => t(prettyOriginId(ability))).join(", ")]
              ]}
              benefits={[{ name: background.feat, summary: guideText(backgroundId, background.feat) ?? featGuides[background.feat] }]} />}
          </>}
          {stepName === "Abilities" && origins && <>
            <CreatorSection title={t("Background increases · {0}", background?.name)} help={spreadMode === "1-1-1" ? t("+1 to {0}.", spreadAbilities.map((ability) => t(prettyOriginId(ability))).join(", ")) : undefined}>
              <div className="creator-boosts">
                <div className="segmented-control" role="group" aria-label={t("Ability score spread")}>
                  <button aria-pressed={spreadMode === "2-1"} className={spreadMode === "2-1" ? "active" : ""} type="button" onClick={() => setSpreadMode("2-1")}>+2 / +1</button>
                  <button aria-pressed={spreadMode === "1-1-1"} className={spreadMode === "1-1-1" ? "active" : ""} type="button" onClick={() => setSpreadMode("1-1-1")}>+1 / +1 / +1</button>
                </div>
                {spreadMode === "2-1" && <>
                  <label className="creator-field">
                    <span>{t("+2 to")}</span>
                    <select aria-label={t("Plus two ability")} value={plusTwo} onChange={(event) => setPlusTwoChoice(event.target.value)}>
                      {spreadAbilities.map((ability) => <option key={ability} value={ability}>{t(prettyOriginId(ability))}</option>)}
                    </select>
                  </label>
                  <label className="creator-field">
                    <span>{t("+1 to")}</span>
                    <select aria-label={t("Plus one ability")} value={plusOne} onChange={(event) => setPlusOneChoice(event.target.value)}>
                      {spreadAbilities.filter((ability) => ability !== plusTwo).map((ability) => <option key={ability} value={ability}>{t(prettyOriginId(ability))}</option>)}
                    </select>
                  </label>
                </>}
              </div>
            </CreatorSection>
            <CharacterCreatorScores
              templateId={templateId} origins={origins} method={scoreMethod} choices={scoreChoices} increases={abilityScoreIncreases}
              onMethod={(method) => { setScoreMethod(method); setDraftTouched(true); }}
              onChange={(choices) => { setScoreChoices(choices); setPicked((current) => ({ ...current, scores: true })); setDraftTouched(true); }}
              onRoll={props.onRollScores && (() => void rollScores())} rolling={rolling} rollError={rollError}
              onClearPending={() => {
                setScoreChoices(current => ({ ...current, pendingRollKey: undefined }));
                setRollError(undefined);
              }}
            />
          </>}
          {stepName === "Skills" && origins && <>
            <CreatorSection title={t("Already yours")}>
              <ul className="creator-chips">
                {[...known].filter(([id]) => !classSkillProficiencies.includes(id) && !classToolProficiencyChoices.includes(id)).map(([id, source]) =>
                  <li key={id}><b>{t(skillLabel(id))}</b> <small>{source}</small></li>)}
                {(classLanguageChoice?.fixedLanguageIds ?? []).map((id) => <li key={id}><b>{languageLabel(id)}</b> <small>{template?.name}</small></li>)}
                <li><b>{languageLabel("common")}</b> <small>{t("Everyone")}</small></li>
              </ul>
            </CreatorSection>
            {classSkillChoice && <CreatorChecks
              legend={t("{0} class skills ({1}/{2})", classSkillChoice.className, classSkillProficiencies.length, classSkillChoice.count)}
              options={classSkillOptions.map((skill) => ({
                id: skill.id, label: t(skill.label), name: t("{0} class skill {1}", classSkillChoice.className, skill.label),
                detail: `${t(prettyOriginId(skill.ability))} · ${skillGuides[skill.id] ?? ""}`
              }))}
              selected={classSkillProficiencies} capacity={classSkillChoice.count} onToggle={pickFrom(setClassSkillProficiencies, classSkillChoice.count)} />}
            {speciesId === "human" && <CreatorSection title={t("Skillful proficiency")} help={t("Humans learn one extra skill.")}>
              <label className="creator-field">
                <span>{t("Skill")}</span>
                <select aria-label={t("Human skill proficiency")} value={skillProficiency} onChange={(event) => setSkillProficiency(event.target.value)}>
                  <option value="">{t("Choose a skill")}</option>
                  {skillProficiency && !humanSkillOptions.some((skill) => skill.id === skillProficiency) &&
                    <option disabled value={skillProficiency}>{t("{0} · choose a different skill", prettyOriginId(skillProficiency))}</option>}
                  {humanSkillOptions.map((skill) => <option key={skill.id} value={skill.id}>{t(skill.label)}</option>)}
                </select>
              </label>
            </CreatorSection>}
            {speciesId === "human" && originFeat === "Skilled" && <CreatorChecks
              legend={t("Skilled proficiencies ({0}/3)", skilledProficiencyChoices.length)}
              help={t("Choose any three different skills or tools you do not already have.")}
              options={origins.skilledProficiencyOptions.map((option) => {
                const source = known.get(option.id);
                return { id: option.id, label: t(option.label), detail: source ? t("from {0}", source) : t(option.category), disabled: !!source };
              })}
              selected={skilledProficiencyChoices} capacity={3} onToggle={pickFrom(setSkilledProficiencyChoices, 3)} />}
            {templateId === "rogue" && <CreatorChecks
              legend={t("Rogue Expertise ({0}/2)", rogueExpertiseChoices.length)} help={t("Choose two current skill proficiencies.")}
              options={rogueExpertiseOptions.map((skill) => ({ id: skill.id, label: t(skill.label), detail: skillGuides[skill.id] }))}
              selected={rogueExpertiseChoices} capacity={2} onToggle={(id, checked) => setRogueExpertiseChoices(updateCreatorPicks(rogueExpertiseChoices, id, checked, 2))} />}
            {classStartingEquipment && classStartingEquipment.toolProficiencyChoice.count > 0 && <CreatorChecks
              legend={t("{0} tools ({1}/{2})", classStartingEquipment.className, classToolProficiencyChoices.length, classStartingEquipment.toolProficiencyChoice.count)}
              help={templateId === "monk" ? t("These are proficiency choices. A linked Monk equipment package uses the same selected tool.") : undefined}
              options={classStartingEquipment.toolProficiencyChoice.optionIds.map((id) => ({ id, label: skillLabel(id) }))}
              selected={classToolProficiencyChoices} capacity={classStartingEquipment.toolProficiencyChoice.count}
              onToggle={pickFrom(setClassToolProficiencyChoices, classStartingEquipment.toolProficiencyChoice.count)} />}
            {backgroundStartingEquipment?.toolProficiencyChoice.count === 1 && <CreatorSection title={t("{0} tool proficiency", backgroundStartingEquipment.backgroundName)}>
              <label className="creator-field">
                <span>{t("Tool")}</span>
                <select aria-label={t("Background tool proficiency")} value={resolvedBackgroundToolProficiencyChoice} onChange={(event) => setBackgroundToolProficiencyChoice(event.target.value)}>
                  <option value="">{t("Choose a tool")}</option>
                  {backgroundStartingEquipment.toolProficiencyChoice.optionIds.map((toolId) => <option key={toolId} value={toolId}>{prettyOriginId(toolId)}</option>)}
                </select>
              </label>
            </CreatorSection>}
            <CreatorChecks
              legend={t("Origin languages ({0}/{1})", originLanguageChoices.length, origins.originLanguageChoice.count)}
              help={t("Common is included automatically. Choose {0} different languages from the Standard Languages list.", origins.originLanguageChoice.count)}
              options={originLanguageOptions.map((language) => ({ id: language.id, label: language.label, name: t("Origin language {0}", language.label) }))}
              selected={originLanguageChoices} capacity={origins.originLanguageChoice.count}
              onToggle={(id, checked) => {
                pickFrom(setOriginLanguageChoices, origins.originLanguageChoice.count)(id, checked);
                if (checked) setClassLanguageChoices((current) => current.filter((item) => item !== id));
              }} />
            {classLanguageChoice && classLanguageChoice.count > 0 && <CreatorChecks
              legend={t("{0} class language ({1}/{2})", classLanguageChoice.className, classLanguageChoices.length, classLanguageChoice.count)}
              help={t("Choose a language from the Standard or Rare tables that the character does not already know.")}
              options={classLanguageOptions.map((language) => ({ id: language.id, label: language.label, detail: t(language.category), name: t("{0} class language {1}", classLanguageChoice.className, language.label) }))}
              selected={classLanguageChoices} capacity={classLanguageChoice.count} onToggle={pickFrom(setClassLanguageChoices, classLanguageChoice.count)} />}
          </>}
          {stepName === "Spells" && origins && <>
            {classSpellChoice && expectedClassCantripCount > 0 && <fieldset className="creator-skill-choices">
              <legend>{t("{0} cantrips ({1}/{2})", classSpellChoice.className, classCantripChoices.length, expectedClassCantripCount)}</legend>
              <p className="creator-note">{t("Cantrips never run out. Cast them as often as you like.")}</p>
              <CharacterCreatorSpellOptions groupLabel={`${classSpellChoice.className} cantrip`} spells={classCantripOptions} selectedSpellIds={classCantripChoices} capacity={expectedClassCantripCount} onSelectionChange={pickFrom(setClassCantripChoices, expectedClassCantripCount)} />
            </fieldset>}
            {classSpellChoice && classSpellChoice.spellbookSpellCount > 0 && <fieldset className="creator-skill-choices">
              <legend>{t("Wizard spellbook ({0}/{1})", wizardSpellbookChoices.length, classSpellChoice.spellbookSpellCount)}</legend>
              <p className="creator-note">{t("These six spells are in the spellbook; preparation is selected separately below.")}</p>
              <CharacterCreatorSpellOptions groupLabel="Wizard spellbook" spells={classLevelOneSpellOptions} selectedSpellIds={wizardSpellbookChoices} capacity={classSpellChoice.spellbookSpellCount} onSelectionChange={(spellId, checked) => { setWizardSpellbookChoices((current) => updateCreatorPicks(current, spellId, checked, classSpellChoice.spellbookSpellCount)); if (!checked) setClassPreparedSpellChoices((current) => current.filter((id) => id !== spellId)); }} />
            </fieldset>}
            {classSpellChoice && classSpellChoice.preparedSpellCount > 0 && <fieldset className="creator-skill-choices">
              <legend>{t("{0} prepared spells ({1}/{2})", classSpellChoice.className, classPreparedSpellChoices.length, classSpellChoice.preparedSpellCount)}</legend>
              <p className="creator-note">{classSpellChoice.slotCount === 1 ? t("Each casting uses your one level 1 spell slot.") : t("Each casting uses one of your {0} level 1 spell slots.", classSpellChoice.slotCount)} {classSpellChoice.alwaysPreparedSpellIds.length > 0 && t("Always prepared automatically: {0}.", spellLabels(classSpellChoice.alwaysPreparedSpellIds).join(", "))}</p>
              {templateId === "wizard" && !wizardSpellbookChoices.length ? <p className="creator-note">{t("Fill the spellbook first.")}</p>
                : <CharacterCreatorSpellOptions groupLabel={`${classSpellChoice.className} prepared spell`} spells={classLevelOneSpellOptions.filter((spell) => templateId !== "wizard" || wizardSpellbookChoices.includes(spell.id))} selectedSpellIds={classPreparedSpellChoices} capacity={classSpellChoice.preparedSpellCount} onSelectionChange={pickFrom(setClassPreparedSpellChoices, classSpellChoice.preparedSpellCount)} />}
            </fieldset>}
            {usesTome && <>
              <fieldset className="creator-skill-choices"><legend>{t("Pact Tome cantrips ({0}/3)", pactTomeCantripChoices.length)}</legend><CharacterCreatorSpellOptions groupLabel="Pact Tome cantrip" spells={pactTomeCantripOptions} selectedSpellIds={pactTomeCantripChoices} capacity={3} onSelectionChange={pickFrom(setPactTomeCantripChoices, 3)} /></fieldset>
              <fieldset className="creator-skill-choices"><legend>{t("Pact Tome rituals ({0}/2)", pactTomeRitualChoices.length)}</legend><CharacterCreatorSpellOptions groupLabel="Pact Tome ritual" spells={pactTomeRitualOptions} selectedSpellIds={pactTomeRitualChoices} capacity={2} onSelectionChange={pickFrom(setPactTomeRitualChoices, 2)} /></fieldset>
            </>}
            {backgroundMagicInitiate && magicInitiateChoices(t("{0} from {1}", backgroundMagicInitiate.name, background?.name), `${background?.name ?? "Background"} Magic Initiate`, backgroundMagicInitiate, {
              cantrips: backgroundMagicInitiateCantrips, setCantrips: setBackgroundMagicInitiateCantrips, spell: backgroundMagicInitiateSpell, setSpell: setBackgroundMagicInitiateSpell,
              ability: backgroundMagicInitiateAbility, setAbility: setBackgroundMagicInitiateAbility
            })}
            {humanMagicInitiate && magicInitiateChoices(t("{0} from {1}", humanMagicInitiate.name, t("Human##species")), "Human Magic Initiate", humanMagicInitiate, {
              cantrips: originFeatMagicInitiateCantrips, setCantrips: setOriginFeatMagicInitiateCantrips, spell: originFeatMagicInitiateSpell, setSpell: setOriginFeatMagicInitiateSpell,
              ability: originFeatMagicInitiateAbility, setAbility: setOriginFeatMagicInitiateAbility
            })}
          </>}
          {stepName === "Equipment" && origins && <>
            {classStartingEquipment && <fieldset className="creator-skill-choices">
              <legend>{t("{0} starting equipment", classStartingEquipment.className)}</legend>
              <div className="creator-kits">
                {classStartingEquipment.packages.map((pkg) => <label key={pkg.id}>
                  <input type="radio" name="class-starting-equipment" checked={pkg.id === classEquipmentPackageId}
                    onChange={() => { setClassEquipmentPackageChoice(pkg.id); setClassEquipmentChoiceValues({}); }} />
                  <span>{pkg.label}</span>
                </label>)}
              </div>
              {(classEquipmentPackage?.choices ?? []).filter((choice) => !choice.matchSelection).map((choice) => <label key={choice.id} className="creator-field">
                <span>{choice.label}</span>
                <select aria-label={t("Class equipment {0}", choice.label)} value={resolvedClassEquipmentChoices[choice.id] ?? ""}
                  onChange={(event) => setClassEquipmentChoiceValues((current) => ({ ...current, [choice.id]: event.target.value }))}>
                  {choice.optionIds.map((optionId) => <option key={optionId} value={optionId}>{prettyOriginId(optionId)}</option>)}
                </select>
              </label>)}
            </fieldset>}
            {backgroundStartingEquipment && <fieldset className="creator-skill-choices">
              <legend>{t("{0} starting equipment", backgroundStartingEquipment.backgroundName)}</legend>
              <div className="creator-kits">
                {backgroundStartingEquipment.packages.map((pkg) => <label key={pkg.id}>
                  <input type="radio" name="background-starting-equipment" checked={pkg.id === backgroundEquipmentPackageId}
                    onChange={() => { setBackgroundEquipmentPackageChoice(pkg.id); setBackgroundEquipmentChoiceValues({}); }} />
                  <span>{pkg.label}</span>
                </label>)}
              </div>
              {(backgroundEquipmentPackage?.choices ?? []).filter((choice) => !choice.matchSelection).map((choice) => <label key={choice.id} className="creator-field">
                <span>{choice.label}</span>
                <select aria-label={t("Background equipment {0}", choice.label)} value={resolvedBackgroundEquipmentChoices[choice.id] ?? ""}
                  onChange={(event) => setBackgroundEquipmentChoiceValues((current) => ({ ...current, [choice.id]: event.target.value }))}>
                  {choice.optionIds.map((optionId) => <option key={optionId} value={optionId}>{prettyOriginId(optionId)}</option>)}
                </select>
              </label>)}
            </fieldset>}
            <p className="creator-note">{t("You start with {0} gp from both packages.", selectedStartingGp)}</p>
            {classWeaponMasteryChoice && classWeaponMasteryChoice.count > 0 && <CreatorChecks
              legend={t("Weapon Mastery ({0}/{1})", weaponMasteryChoices.length, classWeaponMasteryChoice.count)}
              help={t("Choose proficient weapon kinds. You do not need to start with or equip the weapon; later Long Rest swaps remain manual.")}
              options={[...weaponMasteryOptions].sort((a, b) => Number(kitItems.includes(b.id)) - Number(kitItems.includes(a.id))).map((weapon) => ({
                id: weapon.id, label: weapon.name + (kitItems.includes(weapon.id) ? " · " + t("in your kit") : ""),
                detail: `${prettyOriginId(weapon.mastery)} · ${masteryGuides[weapon.mastery] ?? ""}`
              }))}
              selected={weaponMasteryChoices} capacity={classWeaponMasteryChoice.count} onToggle={pickFrom(setWeaponMasteryChoices, classWeaponMasteryChoice.count)} />}
          </>}
          {stepName === "Finish" && (
            <div className="creator-choices creator-review">
              <div className="creator-name">
                <label>
                  <span>{t("Character name")}</span>
                  <input aria-label={t("Character name")} type="text" placeholder={template?.name ?? t("Name")} value={name} onChange={(event) => setName(event.target.value)} />
                </label>
                {origins && <button type="button" className="icon-button" title={t("Suggest a name")} aria-label={t("Suggest a name")} onClick={() => {
                  setName(suggestCharacterName(name)); setDraftTouched(true);
                }}><Shuffle size={16} /></button>}
              </div>
              {direct ? <div className="creator-plan-owner">
                <strong>{t("Your character")}</strong>
                <p>{direct.startingLevel > 1
                  ? t("Play right away. You have enough XP to reach level {0}. Use Level Up on your sheet to make each choice.", direct.startingLevel)
                  : t("Your sheet is ready to play as soon as you create it.")}</p>
                {direct.positions && <label>
                  <span>{t("Starting position")}</span>
                  <select aria-label={t("Starting position")} value={position?.actorId ?? ""} onChange={e => setPositionId(e.target.value)}>
                    <option value="" disabled>{t("Choose a position")}</option>
                    {props.startingPositions?.positions?.map(option => <option key={option.actorId} value={option.actorId}>{option.name}</option>)}
                  </select>
                  <small>{t("Your hero takes this spot on every prepared map. Your class and choices stay yours.")}</small>
                </label>}
              </div> : editor ? <div className="creator-plan-owner">
                <strong>{t("Played by {0}", owners.find((member) => member.user.id === ownerUserId)?.user.displayName ?? t("an unavailable player"))}</strong>
                <p>{planning ? t("Only you and this table’s GMs can read a shared plan. A GM can edit it before approval.")
                  : t("Approval creates a new character for this player. You can edit these choices first.")}</p>
                {planSendUnconfirmed && !creating && <p role="alert">{unconfirmedPlanNotice}</p>}
                {planning && editor.original && <p>{t("Sending replaces your previous plan, {0}.", editor.original.choices.name)}</p>}
                {editor.original?.feedback && <p className="creator-feedback">{t("GM · {0}", editor.original.feedback)}</p>}
              </div> : <label>
                <span>{t("Played by")}</span>
                <select aria-label={t("Character owner")} value={missingOwner ? "" : ownerUserId} onChange={(event) => setOwnerUserId(event.target.value)}>
                  {missingOwner && <option value="" disabled>{t("Choose a current player")}</option>}
                  {owners.map((member) => <option key={member.user.id} value={member.user.id}>{member.user.displayName} · {member.role}</option>)}
                </select>
              </label>}
              {props.artwork && !planning && <CharacterArtPicker art={props.artwork} canPaint={!!props.art?.canPaint} onRemove={props.artwork.src ? props.artwork.clear : undefined}
                look={{ name: name.trim(), facts: [heroTitle, background?.name].filter(Boolean).join(", ") }} />}
              {props.art && planning && <p className="creator-note">{t("Add a picture from the character sheet once your GM approves this character.")}</p>}
              {reviewing && <PlanFeedback message={feedback} onChange={props.onFeedback} onSend={() => void sendFeedback()} />}
              {pointsLeft > 0 && <p className="creator-note">{pointsLeft === 1 ? t("1 ability point is unspent. Return to Abilities to use it.") : t("{0} ability points are unspent. Return to Abilities to use them.", pointsLeft)}</p>}
            </div>
          )}
          {visibleValidationIssues.length > 0 && (
            <div className="creator-validation" aria-live="polite" tabIndex={-1}>
              <strong>{stepName === "Finish" ? (planning ? t("Before sending") : t("Before creating")) : t("Still to choose")}</strong>
              <ul>{visibleValidationIssues.map((issue) => <li key={`${issue.step}:${issue.message}`}>{issue.step !== stepName && <button type="button" className="ghost-button small" onClick={() => openCreatorStep(steps.includes(issue.step) ? issue.step : "Class")}>{t(issue.step)}</button>} {issue.message}</li>)}</ul>
            </div>
          )}
          {stepName === "Finish" && origins && background && (
            <dl className="creator-note creator-build-choices" aria-label={t("Character choices")}>
              {choices.map(([label, values]) => <div key={label}><dt>{label}</dt><dd>{values}</dd></div>)}
            </dl>
          )}
          {exportable && <DownloadPlan choices={exportable} />}
          {error && <p className="creator-error" role="alert">{error}</p>}
          {origins && onPreview && stepName !== "Finish" && <button type="button" className="ghost-button creator-preview-switch"
            aria-expanded={showPreview} onClick={() => setShowPreview(!showPreview)}>
            {showPreview ? t("Hide live sheet") : t("Preview stats and actions")}
          </button>}
        </div>
        {origins && <aside className="creator-sheet" data-open={showPreview || stepName === "Finish" || undefined} inert={creating || undefined}>
          <CharacterSheetPreview identity={identity} suggested={incomplete} build={canPreview ? build : undefined}
            waiting={activeScoreError?.message ?? t("Finish the ability scores to see the rest of the sheet.")}
            load={onPreview && ((signal) => onPreview(template!, previewInput!, signal))}
            onReview={(evaluated, messages) => setHostIssues(messages.length ? { build: evaluated, messages } : undefined)} />
        </aside>}
        </div>
        <footer className="creator-footer">
          {quickBuild ? (
            <button type="button" className="primary-button" onClick={applySuggestions}>
              <WandSparkles aria-hidden="true" size={16} /> {t("Quick build")}
            </button>
          ) : <>
            <button className="ghost-button" type="button" disabled={creating || rolling || stepIndex === 0} onClick={() => openCreatorStep(steps[stepIndex - 1] ?? "Class")}>
              <ChevronLeft size={14} /> {t("Back")}
            </button>
            {suggestion && incomplete && <button type="button" className="ghost-button" disabled={rolling || !!activeScoreError || creating} title={activeScoreError?.message ?? t("Fill gaps and replace conflicting choices, then review everything.")} onClick={applySuggestions}>
              <WandSparkles aria-hidden="true" size={16} /> {t("Fill choices")}
            </button>}
          </>}
          {stepName !== "Finish" ? (
            <button className={quickBuild ? "ghost-button" : "primary-button"} type="button" disabled={rolling} onClick={() => openCreatorStep(steps[stepIndex + 1] ?? "Finish")}>
              {t("Next")} <ChevronRight size={14} />
            </button>
          ) : (
            <button className="primary-button wide" type="button" disabled={!template || creating || validationIssues.length > 0} onClick={() => void submit()}>
              <UserPlus size={15} /> {creating ? (planning || feedback.trim() ? t("Sending…") : t("Creating…"))
                : planning ? (editor?.original ? t("Resend to GM") : t("Send to GM")) : reviewing ? t("Approve and create") : t("Create character")}
            </button>
          )}
        </footer>
      </div>
      {closeStep && (
        <CharacterDraftClosePrompt
          step={closeStep}
          onContinue={() => setCloseStep(undefined)}
          onKeep={keepDraftAndClose}
          onDiscard={discardDraft}
          onLeave={props.onClose}
        />
      )}
    </div>
  );
}
