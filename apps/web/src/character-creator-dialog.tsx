import "./character-creator.css";
import { dnd5eAbilities, dnd5eStandardArray } from "@open-tabletop/api-contracts/domain-types";
import { characterScoreIssue, pointBuyBudget, pointBuyCost, rolledScore, type CharacterScoreRoll } from "@open-tabletop/api-contracts/character-scores";
import { CharacterCreatorScores, type ScoreRollError } from "./character-creator-scores.js";
import type { CharacterChoices, CharacterPlan, CharacterPlanChoices } from "@open-tabletop/api-contracts/character-plans";
import { planChoices, planDraft, planEditor, sendCharacterPlan, type CharacterPlanAccess, type PlanEditor } from "./character-plan.js";
import { CharacterPlanInbox, CharacterPlanUnavailable, DownloadPlan, LoadPlan, PlanFeedback } from "./character-plan-panel.js";
import { classSuggestions, suggestCharacter, suggestCharacterName, suggestScores } from "./character-recommendations.js";
import { initialScoreChoices, previewCreatorAbilityScores, scoreLabels, selectedScores, validDraftScores, validStandardAssignment, type ScoreChoices } from "./character-score-state.js";
import { CharacterSheetPreview, type CharacterCreatorRulesPreview } from "./character-sheet-preview.js";
export type { CharacterCreatorRulesPreview } from "./character-sheet-preview.js";
export { previewCreatorAbilityScores, swapCreatorScore as swapCreatorStandardArrayScore, validStandardAssignment as validCreatorStandardArrayAssignment } from "./character-score-state.js";
import {
  Axe, BowArrow, Check, ChevronLeft, ChevronRight, Flame, Hand, Leaf, Music, Orbit, ShieldCheck,
  ShieldPlus, Shuffle, Swords, Trash2, UserPlus, VenetianMask, WandSparkles, X, type LucideIcon
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Dnd5eAbility, Dnd5eAbilityScoreMethod } from "@open-tabletop/core";
import { ApiError, type CampaignMemberInfo, type CharacterTemplateInfo, type Snapshot } from "./api.js";
import { newCreationKey, validCreationKey, type CollectionCreation } from "./creation-receipt.js";
import { characterDraftStore, type CharacterDraftStore } from "./character-draft-store.js";
import type { DraftWriteStatus } from "./local-draft-storage.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import { errorMessage, prettyOriginId } from "./sheet-format.js";
import { t } from "./i18n.js";


export type CharacterOriginsInfo = {
  standardArray?: { abilities: Dnd5eAbility[]; values: number[] };
  backgrounds: Array<{ id: string; name: string; abilityScores: string[]; feat: string; skillProficiencies: string[]; toolProficiencies: string[]; startingGp: number }>;
  species: Array<{ id: string; name: string; size: string; speed: number; traits: string[]; senses?: string[] }>;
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
  spellOptions: Array<{ id: string; name: string; level: 0 | 1; classes: string[]; ritual: boolean }>;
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

export type CharacterCreatorValidationIssue = {
  step: "Class" | "Origin" | "Background" | "Finish";
  message: string;
};

export interface CharacterCreatorSpellOption {
  id: string;
  name: string;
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

export function CharacterCreatorSpellOptions(props: {
  groupLabel: string;
  spells: readonly CharacterCreatorSpellOption[];
  selectedSpellIds: readonly string[];
  capacity: number;
  onSelectionChange(spellId: string, checked: boolean): void;
}) {
  return (
    <div className="creator-skill-options" role="group" aria-label={t("{0} choices", props.groupLabel)}>
      {props.spells.map((spell) => {
        const checked = props.selectedSpellIds.includes(spell.id);
        return (
          <label key={spell.id}>
            <input
              aria-label={`${props.groupLabel}: ${spell.name}`}
              type="checkbox"
              checked={checked}
              disabled={!checked && props.selectedSpellIds.length >= props.capacity}
              onChange={(event) => props.onSelectionChange(spell.id, event.currentTarget.checked)}
            />
            <span>{spell.name}</span>
          </label>
        );
      })}
    </div>
  );
}

export interface StoredCharacterCreatorDraft {
  templateId: string;
  stepIndex: number;
  input: CharacterCreateInput;
  scoreChoices?: ScoreChoices;
  pending?: { systemId: string; idempotencyKey: string };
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
  if (draft.planSendUnconfirmed !== undefined && (draft.planSendUnconfirmed !== true || draft.pending !== undefined)) return undefined;
  if (draft.pending !== undefined && (!isRecord(draft.pending) || !validCreationKey(draft.pending.idempotencyKey)
    || typeof draft.pending.systemId !== "string" || !draft.pending.systemId || Object.keys(draft.pending).length !== 2)) return undefined;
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
  if (scoreIssue) add("Background", scoreIssue.message);
  else if (!input.value.abilityScoreMethod || (input.value.abilityScoreMethod === "standard-array" && !validStandardAssignment(input.value.standardArrayAssignment))) {
    add("Background", "Assign each standard-array score exactly once across all six abilities.");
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
  if (!species) add("Origin", "Choose a supported species.");
  if (!background) add("Background", "Choose a supported background.");

  const classPackage = classEquipment?.packages.find((pkg) => pkg.id === input.value.classEquipmentPackageId);
  const backgroundPackage = backgroundEquipment?.packages.find((pkg) => pkg.id === input.value.backgroundEquipmentPackageId);
  if (!classEquipment) add("Background", "Class starting-equipment choices could not be loaded.");
  else if (!classPackage) add("Background", `Choose a ${classEquipment.className} starting-equipment package.`);
  if (background && !backgroundEquipment) add("Background", "Background starting-equipment choices could not be loaded.");
  else if (backgroundEquipment && !backgroundPackage) add("Background", `Choose a ${backgroundEquipment.backgroundName} starting-equipment package.`);
  const validatePackageChoices = (
    pkg: typeof classPackage,
    choices: Record<string, string> | undefined,
    label: string
  ): void => {
    const explicit = pkg?.choices.filter((choice) => !choice.matchSelection) ?? [];
    const provided = choices ?? {};
    if (Object.keys(provided).some((id) => !explicit.some((choice) => choice.id === id))) add("Background", `${label} equipment includes an unavailable choice.`);
    for (const choice of explicit) {
      if (!choice.optionIds.includes(provided[choice.id] ?? "")) add("Background", `Choose ${choice.label} for the ${label.toLowerCase()} equipment package.`);
    }
  };
  validatePackageChoices(classPackage, input.value.classEquipmentChoices, "Class");
  validatePackageChoices(backgroundPackage, input.value.backgroundEquipmentChoices, "Background");
  const classTools = input.value.classToolProficiencyChoices ?? [];
  if (classEquipment) {
    if (classTools.length !== classEquipment.toolProficiencyChoice.count) add("Background", `Choose exactly ${classEquipment.toolProficiencyChoice.count} ${classEquipment.className} tool ${classEquipment.toolProficiencyChoice.count === 1 ? "proficiency" : "proficiencies"}.`);
    if (new Set(classTools).size !== classTools.length) add("Background", "Class tool proficiency choices cannot repeat a tool.");
    if (classTools.some((tool) => !classEquipment.toolProficiencyChoice.optionIds.includes(tool))) add("Background", `Choose ${classEquipment.className} tools from its published list.`);
  }
  const backgroundTool = input.value.backgroundToolProficiencyChoice;
  if (backgroundEquipment?.toolProficiencyChoice.count === 1 && !backgroundEquipment.toolProficiencyChoice.optionIds.includes(backgroundTool ?? "")) add("Background", `Choose the ${backgroundEquipment.backgroundName} tool proficiency.`);
  if (backgroundEquipment?.toolProficiencyChoice.count === 0 && backgroundTool) add("Background", `${backgroundEquipment.backgroundName} has no selectable tool proficiency.`);
  const masteries = input.value.weaponMasteryChoices ?? [];
  if (!masteryChoice) add("Background", "Weapon Mastery choices could not be loaded for this class.");
  else {
    if (masteries.length !== masteryChoice.count) add("Background", `Choose exactly ${masteryChoice.count} ${masteryChoice.className} Weapon Mastery ${masteryChoice.count === 1 ? "weapon" : "weapons"}.`);
    if (new Set(masteries).size !== masteries.length) add("Background", "Weapon Mastery choices cannot repeat a weapon kind.");
    if (masteries.some((weapon) => !masteryChoice.weaponIds.includes(weapon))) add("Background", `Choose weapons eligible for ${masteryChoice.className} Weapon Mastery.`);
  }

  const featureChoice = input.origins.levelOneClassFeatureChoices.find((choice) => choice.templateId === input.template?.id);
  if (featureChoice?.field === "fightingStyle" && !featureChoice.optionIds.includes(input.value.fightingStyle ?? "")) add("Background", "Choose a published Fighter Fighting Style.");
  if (featureChoice?.field === "divineOrder" && !featureChoice.optionIds.includes(input.value.divineOrder ?? "")) add("Background", "Choose a Cleric Divine Order.");
  if (featureChoice?.field === "primalOrder" && !featureChoice.optionIds.includes(input.value.primalOrder ?? "")) add("Background", "Choose a Druid Primal Order.");
  if (featureChoice?.field === "eldritchInvocation" && !featureChoice.optionIds.includes(input.value.eldritchInvocation ?? "")) add("Background", "Choose an Eldritch Invocation whose prerequisites a level-one Warlock meets.");
  const expectedCantripCount = (classSpellChoice?.cantripCount ?? 0)
    + (input.template?.id === "cleric" && input.value.divineOrder === "thaumaturge" ? 1 : 0)
    + (input.template?.id === "druid" && input.value.primalOrder === "magician" ? 1 : 0);
  const classCantrips = input.value.classCantripChoices ?? [];
  const classPrepared = input.value.classPreparedSpellChoices ?? [];
  const wizardSpellbook = input.value.wizardSpellbookChoices ?? [];
  if (!classSpellChoice) add("Background", "Class spell choices could not be loaded.");
  else {
    if (classCantrips.length !== expectedCantripCount || new Set(classCantrips).size !== classCantrips.length || classCantrips.some((id) => !classSpellChoice.cantripIds.includes(id))) add("Background", `Choose exactly ${expectedCantripCount} published ${classSpellChoice.className} cantrips.`);
    if (classPrepared.length !== classSpellChoice.preparedSpellCount || new Set(classPrepared).size !== classPrepared.length || classPrepared.some((id) => !classSpellChoice.levelOneSpellIds.includes(id) || classSpellChoice.alwaysPreparedSpellIds.includes(id))) add("Background", `Choose exactly ${classSpellChoice.preparedSpellCount} published ${classSpellChoice.className} level 1 spells; always-prepared spells do not count.`);
    if (input.template?.id === "wizard") {
      if (wizardSpellbook.length !== classSpellChoice.spellbookSpellCount || new Set(wizardSpellbook).size !== wizardSpellbook.length || wizardSpellbook.some((id) => !classSpellChoice.levelOneSpellIds.includes(id))) add("Background", "Choose exactly six published level 1 Wizard spells for the spellbook.");
      if (classPrepared.some((id) => !wizardSpellbook.includes(id))) add("Background", "Choose the four prepared Wizard spells from the six spells in the spellbook.");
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
  validateMagicInitiate(background?.feat, input.value.backgroundMagicInitiateCantrips, input.value.backgroundMagicInitiateSpell, input.value.backgroundMagicInitiateAbility, `${background?.name ?? "background"} Magic Initiate`, "Background");
  if (species?.id === "human") validateMagicInitiate(input.value.originFeat, input.value.originFeatMagicInitiateCantrips, input.value.originFeatMagicInitiateSpell, input.value.originFeatMagicInitiateAbility, "Human Magic Initiate", "Origin");

  const skilled = input.value.skilledProficiencyChoices ?? [];
  if (species?.id === "human" && input.value.originFeat === "Skilled") {
    if (skilled.length !== 3 || new Set(skilled).size !== 3 || skilled.some((id) => !input.origins!.skilledProficiencyOptions.some((option) => option.id === id))) add("Origin", "Choose exactly three different skills or tools for Skilled.");
    const known = knownBeforeSkilled(background, classEquipment, input.value);
    const available = input.origins.skilledProficiencyOptions.filter(({ id }) => !known.has(id) && !skilled.includes(id));
    for (const selected of input.origins.skilledProficiencyOptions) {
      const source = known.get(selected.id);
      if (!source || !skilled.includes(selected.id)) continue;
      const other = available.find(({ category }) => category === selected.category) ?? available[0];
      if (other) available.splice(available.indexOf(other), 1);
      add("Origin", `${source} already grants ${selected.label}. Remove it from Skilled${other ? " or try " + other.label : ""}.`);
    }
  } else if (skilled.length > 0) {
    add("Origin", "Skilled proficiency choices require the Human Skilled origin feat.");
  }
  const expertise = input.value.rogueExpertiseChoices ?? [];
  if (input.template?.id === "rogue") {
    const skilledSkills = skilled.filter((id) => input.origins!.skilledProficiencyOptions.some((option) => option.id === id && option.category === "skill"));
    const known = new Set([...(background?.skillProficiencies ?? []), ...classSkills, ...(species?.id === "human" && input.value.skillProficiency ? [input.value.skillProficiency] : []), ...skilledSkills]);
    if (expertise.length !== 2 || new Set(expertise).size !== 2 || expertise.some((id) => !known.has(id))) add("Background", "Choose exactly two current skill proficiencies for Rogue Expertise.");
  }
  if (input.value.eldritchInvocation === "pact-of-the-tome") {
    const tomeCantrips = input.value.pactTomeCantripChoices ?? [];
    const tomeRituals = input.value.pactTomeRitualChoices ?? [];
    const anyCantrips = input.origins.spellOptions.filter((spell) => spell.level === 0).map((spell) => spell.id);
    const anyRituals = input.origins.spellOptions.filter((spell) => spell.level === 1 && spell.ritual).map((spell) => spell.id);
    if (tomeCantrips.length !== 3 || new Set(tomeCantrips).size !== 3 || tomeCantrips.some((id) => !anyCantrips.includes(id))) add("Background", "Choose exactly three published cantrips for Pact of the Tome.");
    if (tomeRituals.length !== 2 || new Set(tomeRituals).size !== 2 || tomeRituals.some((id) => !anyRituals.includes(id))) add("Background", "Choose exactly two published level 1 ritual spells for Pact of the Tome.");
  } else if ((input.value.pactTomeCantripChoices?.length ?? 0) > 0 || (input.value.pactTomeRitualChoices?.length ?? 0) > 0) {
    add("Background", "Pact Tome spell choices require the Pact of the Tome invocation.");
  }
  const backgroundMagicInitiateOption = input.origins.originFeatOptions.find((feat) => feat.id === background?.feat && feat.magicInitiateClass);
  const humanMagicInitiateOption = species?.id === "human" ? input.origins.originFeatOptions.find((feat) => feat.id === input.value.originFeat && feat.magicInitiateClass) : undefined;
  const classSpellIds = [...classCantrips, ...(input.template?.id === "wizard" ? wizardSpellbook : classPrepared), ...(classSpellChoice?.alwaysPreparedSpellIds ?? [])];
  const duplicateSpellSources = [
    ...(backgroundMagicInitiateOption ? [{
      ids: [...(input.value.backgroundMagicInitiateCantrips ?? []), ...(input.value.backgroundMagicInitiateSpell ? [input.value.backgroundMagicInitiateSpell] : [])],
      step: "Background" as const, label: "Background Magic Initiate", list: backgroundMagicInitiateOption.magicInitiateClass
    }] : []),
    ...(humanMagicInitiateOption ? [{
      ids: [...(input.value.originFeatMagicInitiateCantrips ?? []), ...(input.value.originFeatMagicInitiateSpell ? [input.value.originFeatMagicInitiateSpell] : [])],
      step: "Origin" as const, label: "Human Magic Initiate", list: humanMagicInitiateOption.magicInitiateClass
    }] : []),
    ...(input.value.eldritchInvocation === "pact-of-the-tome" ? [{
      ids: [...(input.value.pactTomeCantripChoices ?? []), ...(input.value.pactTomeRitualChoices ?? [])],
      step: "Background" as const, label: "Pact of the Tome", list: undefined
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
    add("Background", "Choose either +2/+1 or +1/+1/+1 using this background's listed abilities.");
  }

  if (!classSkillChoice) add("Background", "Class skill choices could not be loaded for this class.");
  else {
    if (classSkills.length !== classSkillChoice.count) add("Background", `Choose exactly ${classSkillChoice.count} ${classSkillChoice.className} class skills.`);
    if (new Set(classSkills).size !== classSkills.length) add("Background", "Class skill choices cannot repeat a skill.");
    if (classSkills.some((skill) => !classSkillChoice.skillIds.includes(skill))) add("Background", `Choose skills from the ${classSkillChoice.className} class list.`);
    if (background && classSkills.some((skill) => background.skillProficiencies.includes(skill))) add("Background", `Choose class skills not already granted by ${background.name}.`);
  }

  const originLanguages = input.value.originLanguageChoices ?? [];
  if (!originLanguageChoice) add("Origin", "Origin language choices could not be loaded.");
  else {
    if (originLanguages.length !== originLanguageChoice.count) add("Origin", `Choose exactly ${originLanguageChoice.count} origin languages.`);
    if (new Set(originLanguages).size !== originLanguages.length) add("Origin", "Origin language choices cannot repeat a language.");
    if (originLanguages.some((language) => !originLanguageChoice.languageIds.includes(language))) add("Origin", "Choose origin languages from the Standard Languages list.");
  }

  const classLanguages = input.value.classLanguageChoices ?? [];
  if (!classLanguageChoice) add("Origin", "Class language rules could not be loaded for this class.");
  else {
    if (classLanguageChoice.count === 0 && classLanguages.length > 0) add("Origin", `${classLanguageChoice.className} has no selectable level-one class language.`);
    else if (classLanguages.length !== classLanguageChoice.count) add("Origin", `Choose exactly ${classLanguageChoice.count} ${classLanguageChoice.className} class language ${classLanguageChoice.count === 1 ? "choice" : "choices"}.`);
    if (new Set(classLanguages).size !== classLanguages.length) add("Origin", "Class language choices cannot repeat a language.");
    if (classLanguageChoice.count > 0 && classLanguages.some((language) => !classLanguageChoice.languageIds.includes(language))) add("Origin", `Choose the ${classLanguageChoice.className} class language from its allowed language tables.`);
    const alreadyKnown = new Set([...(originLanguageChoice?.fixedLanguageIds ?? []), ...originLanguages, ...classLanguageChoice.fixedLanguageIds]);
    if (classLanguages.some((language) => alreadyKnown.has(language))) add("Origin", "Choose a class language the character does not already know.");
  }

  if (species?.id === "human") {
    const skill = input.origins.skills.find((item) => item.id === input.value.skillProficiency);
    if (!skill) add("Origin", "Choose the Human Skillful proficiency.");
    else if (background?.skillProficiencies.includes(skill.id)) add("Origin", `Choose a skill not already granted by ${background.name}.`);
    else if (classSkills.includes(skill.id)) add("Origin", `Choose a skill not already granted by the ${classSkillChoice?.className ?? "class"}.`);
    if (!input.value.originFeat || !input.origins.originFeats.includes(input.value.originFeat)) add("Origin", "Choose a supported Human Versatile origin feat.");
    else if (background?.feat === input.value.originFeat) add("Origin", `Choose a feat other than ${background.feat}, which ${background.name} already grants.`);
  }

  if (species?.id === "dragonborn") {
    if (!input.origins.draconicAncestors.some((ancestor) => ancestor.id === input.value.draconicAncestry)) add("Origin", "Choose a supported Draconic Ancestry.");
  } else if (input.value.draconicAncestry !== undefined) {
    add("Origin", "Draconic Ancestry is only available to Dragonborn characters.");
  }
  if (species?.id === "goliath") {
    if (!input.origins.giantAncestries.some((ancestry) => ancestry.id === input.value.giantAncestry)) add("Origin", "Choose a supported Giant Ancestry benefit.");
  } else if (input.value.giantAncestry !== undefined) {
    add("Origin", "Giant Ancestry is only available to Goliath characters.");
  }

  if (species && ["elf", "gnome", "tiefling"].includes(species.id) && !input.origins.spellcastingAbilities.includes(input.value.speciesSpellcastingAbility ?? "")) {
    add("Origin", `Choose the ${species.name} spellcasting ability.`);
  }
  if (species?.id === "elf") {
    const lineage = input.origins.elfLineages.find((item) => item.id === input.value.elfLineage);
    if (!lineage) add("Origin", "Choose an Elven Lineage.");
    else if (lineage.id === "high-elf" && !input.origins.highElfCantrips.includes(input.value.elfCantrip ?? "")) add("Origin", "Choose a supported High Elf Wizard cantrip.");
  }
  if (species?.id === "gnome" && !input.origins.gnomeLineages.some((item) => item.id === input.value.gnomeLineage)) add("Origin", "Choose a Gnomish Lineage.");
  if (species?.id === "tiefling" && !input.origins.tieflingLegacies.some((item) => item.id === input.value.tieflingLegacy)) add("Origin", "Choose a Tiefling Fiendish Legacy.");

  if (!input.value.name.trim()) add("Finish", "Enter a character name.");
  if (!input.value.ownerUserId) add("Finish", "Choose who plays this character.");
  return issues;
}


interface CharacterCreatorDialogProps {
  campaignId: string;
  deviceSeat?: CampaignMemberInfo;
  planning?: CharacterPlanAccess;
  templates: CharacterTemplateInfo[];
  origins?: CharacterOriginsInfo;
  members: Snapshot["members"];
  currentUserId: string;
  onClose(): void;
  onCreate(template: CharacterTemplateInfo, input: CharacterCreateInput, attempt: Pick<CollectionCreation, "idempotencyKey" | "replayOnly">,
    sourcePlanId?: string, onAccepted?: () => boolean): Promise<void>;
  onPreview?(template: CharacterTemplateInfo, input: CharacterPreviewInput, signal?: AbortSignal): Promise<CharacterCreatorRulesPreview>;
  onRollScores?(idempotencyKey: string): Promise<CharacterScoreRoll>;
}

type CharacterCreatorStoredDraftState =
  | { status: "missing" }
  | { status: "ready"; draft: StoredCharacterCreatorDraft }
  | { status: "invalid" | "unsupported" | "corrupt" };

export function CharacterCreatorDialog(props: CharacterCreatorDialogProps) {
  const access = props.planning;
  const [selection, setSelection] = useState<{ plan?: CharacterPlan } | undefined>(() =>
    access && (access.gm || access.plans.length) ? undefined : {});
  const editor = access && selection && planEditor(access, selection.plan);
  // A GM review is temporary. Never copy another player's plans into the
  // GM's private draft, even by resuming an older local creator session.
  const [store] = useState(() => characterDraftStore(!access?.gm && props.deviceSeat?.campaignId === props.campaignId
    && props.deviceSeat.userId === props.currentUserId ? props.deviceSeat : undefined, undefined, !!access));
  const [recoveryError, setRecoveryError] = useState("");
  // Fill choices and Undo remount the form. Keep the GM's unsent note in
  // this review dialog only, separate from the player's choices and drafts.
  const [feedback, setFeedback] = useState("");
  // Hydrate recommendations through the same path as local drafts. The
  // storage copy stays mounted, so a conflicting tab cannot be overwritten.
  const [review, setReview] = useState<{ version: number; draft: StoredCharacterCreatorDraft; previous?: StoredCharacterCreatorDraft }>();
  const [storedDraftState] = useState<CharacterCreatorStoredDraftState>(() => {
    const stored = store.initial;
    if (stored.status === "missing") return { status: "missing" };
    if (stored.status !== "ready") return { status: stored.status };
    const draft = storedCharacterCreatorDraft(stored.value);
    if ((access && draft?.pending) || (!access && draft?.planSendUnconfirmed)) return { status: "invalid" };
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
      editor={editor}
      feedback={feedback}
      onFeedback={setFeedback}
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

function navigateCards(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const direction = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1
    : ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0;
  if (!direction && event.key !== "Home" && event.key !== "End") return;
  const cards = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
  const index = cards.findIndex((card) => card === event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0 : event.key === "End" ? cards.length - 1
    : (index + direction + cards.length) % cards.length;
  cards[next]?.focus();
  cards[next]?.click();
}

function CharacterCreatorForm(props: CharacterCreatorDialogProps & {
  store: CharacterDraftStore;
  editor?: PlanEditor;
  feedback: string;
  onFeedback(value: string): void;
  initiallyTouched: boolean;
  initialDraft?: StoredCharacterCreatorDraft;
  previous?: StoredCharacterCreatorDraft;
  onReview(next: StoredCharacterCreatorDraft, previous?: StoredCharacterCreatorDraft): void;
}) {
  const steps = props.origins ? ["Class", "Origin", "Background", "Finish"] : ["Class", "Finish"];
  const { store, editor, feedback } = props;
  const planning = !!editor && !editor.access.gm;
  const reviewing = !!editor?.access.gm;
  const sourcePlanId = reviewing ? editor?.original?.id : undefined;
  const storedDraft = props.initialDraft;
  const initialInput = storedDraft?.input;
  const initialAbilityIncreases = Object.entries(initialInput?.abilityScoreIncreases ?? {});
  const standardArrayAbilities = props.origins?.standardArray?.abilities?.length === 6 ? props.origins.standardArray.abilities : [...dnd5eCreatorAbilities];
  const initialTemplateId = storedDraft && props.templates.some((template) => template.id === storedDraft.templateId) ? storedDraft.templateId : props.templates[0]?.id ?? "";
  const [stepIndex, setStepIndex] = useState(Math.max(0, Math.min(steps.length - 1, storedDraft?.stepIndex ?? 0)));
  const [templateId, setTemplateId] = useState(initialTemplateId);
  const [name, setName] = useState(initialInput?.name ?? "");
  const [ownerUserId, setOwnerUserId] = useState(editor ? editor.original?.userId ?? props.currentUserId : initialInput?.ownerUserId ?? props.currentUserId);
  const [speciesId, setSpeciesId] = useState(initialInput?.speciesId ?? "human");
  const [backgroundId, setBackgroundId] = useState(initialInput?.backgroundId ?? "soldier");
  const [spreadMode, setSpreadMode] = useState<"2-1" | "1-1-1">(initialAbilityIncreases.length === 3 ? "1-1-1" : "2-1");
  const [plusTwoChoice, setPlusTwoChoice] = useState(initialAbilityIncreases.find(([, value]) => value === 2)?.[0] ?? "");
  const [plusOneChoice, setPlusOneChoice] = useState(initialAbilityIncreases.find(([, value]) => value === 1)?.[0] ?? "");
  const [scoreMethod, setScoreMethod] = useState<Dnd5eAbilityScoreMethod>(initialInput?.abilityScoreMethod ?? "standard-array");
  const [scoreChoices, setScoreChoices] = useState(() => initialScoreChoices(initialInput, storedDraft?.scoreChoices));
  const standardArrayAssignment = scoreChoices["standard-array"];
  const [rolling, setRolling] = useState(false);
  const [rollError, setRollError] = useState<ScoreRollError>();
  const [showPreview, setShowPreview] = useState(false);
  const [hostIssues, setHostIssues] = useState<{ build: string; messages: string[] }>();
  const [previous, setPrevious] = useState(props.previous);
  const bodyRef = useRef<HTMLDivElement>(null);
  const lastStep = useRef(stepIndex);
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
  const [spellAbility, setSpellAbility] = useState(initialInput?.speciesSpellcastingAbility ?? "intelligence");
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
  const [backgroundMagicInitiateAbility, setBackgroundMagicInitiateAbility] = useState(initialInput?.backgroundMagicInitiateAbility ?? "intelligence");
  const [originFeatMagicInitiateCantrips, setOriginFeatMagicInitiateCantrips] = useState<string[]>(initialInput?.originFeatMagicInitiateCantrips ?? []);
  const [originFeatMagicInitiateSpell, setOriginFeatMagicInitiateSpell] = useState(initialInput?.originFeatMagicInitiateSpell ?? "");
  const [originFeatMagicInitiateAbility, setOriginFeatMagicInitiateAbility] = useState(initialInput?.originFeatMagicInitiateAbility ?? "intelligence");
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
  const originLanguageHelpId = useId();
  const classLanguageHelpId = useId();
  const draconicAncestryHelpId = useId();
  const giantAncestryHelpId = useId();
  const classEquipmentHelpId = useId();
  const backgroundEquipmentHelpId = useId();
  const classToolHelpId = useId();
  const masteryHelpId = useId();
  const classSpellHelpId = useId();
  const magicInitiateHelpId = useId();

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
  const dialogRef = useModalAccessibility<HTMLDivElement>(requestClose, { enabled: !unconfirmed && !withdrawn, initialFocusRef: bodyRef });
  useLayoutEffect(() => {
    if (lastStep.current === stepIndex || !bodyRef.current) return;
    lastStep.current = stepIndex;
    bodyRef.current.scrollTop = 0;
    bodyRef.current.focus({ preventScroll: true });
    setPrevious(undefined);
    setError("");
  }, [stepIndex]);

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
  const plusTwo = spreadAbilities.includes(plusTwoChoice) ? plusTwoChoice : spreadAbilities[0] ?? "";
  const plusOneFallback = spreadAbilities.find((ability) => ability !== plusTwo) ?? "";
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
  const classSkillLabels = classSkillProficiencies.map((skillId) => origins?.skills.find((skill) => skill.id === skillId)?.label ?? prettyOriginId(skillId));
  const originLanguageOptions = origins?.languages.filter((language) => origins.originLanguageChoice.languageIds.includes(language.id)) ?? [];
  const classLanguageOptions = origins?.languages.filter((language) =>
    classLanguageChoice?.languageIds.includes(language.id)
    && !origins.originLanguageChoice.fixedLanguageIds.includes(language.id)
    && !originLanguageChoices.includes(language.id)
    && !classLanguageChoice.fixedLanguageIds.includes(language.id)
  ) ?? [];
  const originLanguageLabels = originLanguageChoices.map((languageId) => origins?.languages.find((language) => language.id === languageId)?.label ?? prettyOriginId(languageId));
  const classFeatureLanguageLabels = [...(classLanguageChoice?.fixedLanguageIds ?? []), ...classLanguageChoices]
    .map((languageId) => origins?.languages.find((language) => language.id === languageId)?.label ?? prettyOriginId(languageId));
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
  const buildSummary = [species?.name, background?.name, template?.name].filter(Boolean).join(" ");
  const spellLabels = (ids: string[]) => ids.map((id) => origins?.spellOptions.find((spell) => spell.id === id)?.name ?? prettyOriginId(id));
  const choices = [
    speciesId === "human" && originFeat && ["Human origin feat", [originFeat, ...activeSkilled.map(prettyOriginId)].join(" · ")],
    templateId === "fighter" && ["Fighting style", origins?.fightingStyles.find((choice) => choice.id === fightingStyle)?.name],
    templateId === "cleric" && ["Divine order", origins?.divineOrders.find((choice) => choice.id === divineOrder)?.name],
    templateId === "druid" && ["Primal order", origins?.primalOrders.find((choice) => choice.id === primalOrder)?.name],
    templateId === "warlock" && ["Eldritch invocation", origins?.eldritchInvocations.find((choice) => choice.id === eldritchInvocation)?.name],
    templateId === "rogue" && ["Expertise", rogueExpertiseChoices.map(prettyOriginId).join(", ")],
    ["Cantrips", spellLabels(classCantripChoices).join(", ")],
    templateId === "wizard" && ["Spellbook", spellLabels(wizardSpellbookChoices).join(", ")],
    ["Prepared", spellLabels(classPreparedSpellChoices).join(", ")],
    ["Always prepared", spellLabels(classSpellChoice?.alwaysPreparedSpellIds ?? []).join(", ")],
    backgroundMagicInitiate && [`${backgroundMagicInitiate.name} · ${prettyOriginId(backgroundMagicInitiateAbility)}`, spellLabels([...backgroundMagicInitiateCantrips, ...(backgroundMagicInitiateSpell ? [backgroundMagicInitiateSpell] : [])]).join(", ")],
    humanMagicInitiate && [`Human · ${humanMagicInitiate.name} · ${prettyOriginId(originFeatMagicInitiateAbility)}`, spellLabels([...originFeatMagicInitiateCantrips, ...(originFeatMagicInitiateSpell ? [originFeatMagicInitiateSpell] : [])]).join(", ")],
    templateId === "warlock" && eldritchInvocation === "pact-of-the-tome" && ["Pact Tome", spellLabels([...pactTomeCantripChoices, ...pactTomeRitualChoices]).join(", ")]
  ].filter((row): row is [string, string] => Array.isArray(row) && Boolean(row[1]));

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

  function toggleClassSkill(skillId: string, selected: boolean): void {
    setClassSkillProficiencies((current) => {
      if (!selected) return current.filter((item) => item !== skillId);
      if (current.includes(skillId) || current.length >= (classSkillChoice?.count ?? 0)) return current;
      return [...current, skillId];
    });
  }

  function toggleOriginLanguage(languageId: string, selected: boolean): void {
    setOriginLanguageChoices((current) => {
      if (!selected) return current.filter((item) => item !== languageId);
      if (current.includes(languageId) || current.length >= (origins?.originLanguageChoice.count ?? 0)) return current;
      return [...current, languageId];
    });
    if (selected) setClassLanguageChoices((current) => current.filter((item) => item !== languageId));
  }

  function toggleClassLanguage(languageId: string, selected: boolean): void {
    setClassLanguageChoices((current) => {
      if (!selected) return current.filter((item) => item !== languageId);
      if (current.includes(languageId) || current.length >= (classLanguageChoice?.count ?? 0)) return current;
      return [...current, languageId];
    });
  }

  function toggleClassTool(toolId: string, selected: boolean): void {
    setClassToolProficiencyChoices((current) => {
      if (!selected) return current.filter((item) => item !== toolId);
      if (current.includes(toolId) || current.length >= (classStartingEquipment?.toolProficiencyChoice.count ?? 0)) return current;
      return [...current, toolId];
    });
  }

  function toggleWeaponMastery(weaponId: string, selected: boolean): void {
    setWeaponMasteryChoices((current) => {
      if (!selected) return current.filter((item) => item !== weaponId);
      if (current.includes(weaponId) || current.length >= (classWeaponMasteryChoice?.count ?? 0)) return current;
      return [...current, weaponId];
    });
  }

  const stepName = steps[stepIndex] ?? "Class";
  const draftSnapshot: StoredCharacterCreatorDraft = {
    templateId,
    stepIndex,
    input: creationInput(),
    ...(planSendUnconfirmed && { planSendUnconfirmed: true as const }),
    ...(origins ? { scoreChoices } : {})
  };
  const validationIssues = validateCharacterCreatorInput({ template, origins, value: draftSnapshot.input });
  const owners = props.members.filter((member) => member.campaignId === props.campaignId && member.active);
  const missingOwner = !owners.some((member) => member.user.id === ownerUserId);
  if (missingOwner) validationIssues.push({ step: "Finish", message: "Choose a current member to play this character." });
  const draftFingerprint = JSON.stringify(draftSnapshot);
  const { onPreview } = props;
  const scorePending = scoreMethod === "rolled" && scoreChoices.pendingRollKey;
  const activeScoreError = scorePending
    ? { message: rolling ? "The host is recording your dice." : "Resolve the pending roll under Ability scores or choose another method." }
    : characterScoreIssue(draftSnapshot.input);
  if (scorePending && scoreChoices.rolled && activeScoreError) validationIssues.push({ step: "Background", message: activeScoreError.message });
  const previewOpen = stepName === "Finish" || (stepName === "Background" && showPreview);
  const incomplete = validationIssues.some((issue) => issue.step !== "Finish");
  // An explicitly requested early look can use the same recommendations
  // as Fill choices. Never synthesize dice, scores or a finished submission.
  const forPreview = !incomplete ? draftSnapshot.input :
    stepName === "Background" && previewOpen && !activeScoreError && template && origins
      ? suggestCharacter(templateId, origins, { ownerUserId, name: template.name }, draftSnapshot.input)
      : undefined;
  const previewInput = previewOpen && forPreview ? characterPreviewInput(template, forPreview) : undefined;
  if (previewInput && sourcePlanId) previewInput.sourcePlanId = sourcePlanId;
  const build = JSON.stringify([templateId, previewInput]);
  const preview = onPreview && template && previewInput && <CharacterSheetPreview build={build} suggested={incomplete}
    load={(signal) => onPreview(template, previewInput, signal)}
    onReview={(evaluated, messages) => setHostIssues(messages.length ? { build: evaluated, messages } : undefined)} />;
  if (preview && !incomplete && hostIssues?.build === build) {
    for (const message of hostIssues.messages) validationIssues.push({ step: "Background", message });
  }
  const exportable = !reviewing && template && stepName === "Finish" && !validationIssues.length
    ? planChoices(template.id, draftSnapshot.input) : undefined;
  if (planning && !validationIssues.length && stepName === "Finish" && !exportable) {
    validationIssues.push({ step: "Finish", message: "Use a single-line name of up to 120 characters and valid character choices." });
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
    if (!planning) draft.input.ownerUserId = "";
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
      ...draftSnapshot, pending: { systemId: template.systemId, idempotencyKey: newCreationKey() },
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
      await props.onCreate(template, submitted.input, { idempotencyKey: submitted.pending.idempotencyKey, replayOnly: !!unconfirmed },
        sourcePlanId, store.clearSubmitted);
    } catch (submitError) {
      if (!unconfirmed && submitError instanceof ApiError && ([400, 401, 403, 404, 422].includes(submitError.status) || (reviewing && submitError.status === 409))) {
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
    const next = suggestCharacter(template.id, origins, { name, ownerUserId }, stepName === "Class" ? undefined : draftSnapshot.input);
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
    props.onReview({ ...draftSnapshot, stepIndex: steps.length - 1, input: next, scoreChoices: initialScoreChoices(next, scoreChoices) }, draftSnapshot);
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
      const abilityScores = suggestScores(templateId, scoreRoll.dice.map(rolledScore));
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

  const visibleValidationIssues = validationIssues.filter((issue) => steps.indexOf(issue.step) <= stepIndex);
  const nextDisabled = rolling || visibleValidationIssues.length > 0;
  const suggestion = origins && classSuggestions[templateId];
  const quickBuild = suggestion && stepName === "Class";
  const pointsLeft = scoreMethod === "point-buy" ? pointBuyBudget - pointBuyCost(scoreChoices["point-buy"]) : 0;

  return (
    <div className="modal-backdrop creator-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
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
            <h2>{planning ? t("Plan a character") : reviewing ? t("Review character plan") : t("Create a character")}</h2>
            <p>{stepName === "Class" && origins ? t("Level 1 · D&D SRD 5.2.1") : buildSummary || template?.name || t("Choose a class to begin")}</p>
            {reviewing ? <small>{t("Edits stay here until approval.")}</small>
              : (!draftTouched || draftSaveStatus === "idle") && origins && <small>{editor?.original ? t("Edits stay private until you send.") : t("Only this browser keeps your draft.")}</small>}
            {rolling && <small role="status">{t("Waiting for ability scores…")}</small>}
            {!creating && !rolling && draftTouched && draftSaveStatus === "saved" && <small role="status">{t("Draft saved in this browser.")}</small>}
            {draftTouched && draftSaveStatus === "conflict" && <small role="alert">{t("Another tab changed the draft. This version is only in this editor.")}</small>}
            {(creating || draftTouched) && draftSaveStatus === "failed" && <small role="alert">Draft could not be saved in this browser.{creating && t(" Keep this tab open until the table confirms.")}</small>}
          </div>
          <div className="inline-actions" inert={creating || undefined}>
            {draftTouched && !reviewing && <button className="ghost-button" type="button" disabled={rolling} onClick={requestClose} aria-label={t("Discard draft")} title={t("Discard draft")}>
              <Trash2 aria-hidden="true" size={16} /><span>{t("Discard draft")}</span>
            </button>}
            <button className="icon-button" type="button" aria-label={t("Close character creator")} disabled={rolling} onClick={requestClose}><X size={16} /></button>
          </div>
        </header>
        <nav className="creator-steps" aria-label={t("Creator steps")} inert={creating || undefined}>
          {steps.map((step, index) => (
            <button key={step} type="button" aria-current={index === stepIndex ? "step" : undefined} className={index === stepIndex ? "creator-step active" : index < stepIndex ? "creator-step done" : "creator-step"} onClick={() => setStepIndex(Math.min(index, stepIndex))} disabled={rolling || index > stepIndex}>
              {index < stepIndex ? <Check size={12} /> : <span className="creator-step-number">{index + 1}</span>} {t(step)}
            </button>
          ))}
        </nav>
        <div ref={bodyRef} className="creator-body" role="group" aria-label={stepName + " choices"} tabIndex={-1} inert={creating || undefined}>
          {quickBuild && <section className="creator-starter" aria-label={t("Suggested level one character")}>
            <div>
              <strong>{template?.name} · {prettyOriginId(suggestion.species)} · {prettyOriginId(suggestion.background)}</strong>
              <p>{t("Quick build suggests a complete character with the standard array. Choose Next to make your own picks.")}</p>
              {planning && <p>{t("Send your plan to the GMs when it’s ready. They can edit and create it for you.")}</p>}
            </div>
            {!draftTouched && !editor?.original && <LoadPlan onRead={loadPlan} />}
          </section>}
          {origins && suggestion && (stepName === "Origin" || stepName === "Background") &&
            <section className="creator-starter" aria-label={t("Complete character choices")}>
              <div>
                <strong>{stepName === "Origin" ? t("Pick a species and languages") : t("Choose your background, scores and gear")}</strong>
                <p>{activeScoreError ? activeScoreError.message : t("Fill gaps and replace conflicting choices, then review everything.")}</p>
              </div>
              <button type="button" className="ghost-button" disabled={rolling || !!activeScoreError} onClick={applySuggestions}>{t("Fill choices")}</button>
            </section>}
          {previous && stepName === "Finish" && <div className="creator-starter">
            <div><strong>{t("Review your {0}", template?.name)}</strong><p>Change any choice above. {planning ? t("A GM must approve your plan.") : reviewing ? t("Approval creates this character for the player.") : t("Only Create character adds this hero to the party.")}</p></div>
            <button className="ghost-button" type="button" onClick={() => props.onReview({
              ...previous, input: { ...previous.input, name: initialInput?.name === name ? previous.input.name : name, ownerUserId }
            })}>{t("Undo suggestions")}</button>
          </div>}
          {stepName === "Class" && (
            <div className="creator-grid" role="radiogroup" aria-label={t("Class")} onKeyDown={navigateCards}>
              {props.templates.map((item) => {
                const Icon = origins && classIcons[item.id];
                return (
                <button key={item.id} type="button" role="radio" aria-checked={item.id === templateId} tabIndex={item.id === templateId ? 0 : -1} className={item.id === templateId ? "creator-card selected" : "creator-card"} onClick={() => { if (item.id === templateId) return; setTemplateId(item.id); setClassSkillProficiencies([]); setClassLanguageChoices([]); setClassEquipmentPackageChoice(""); setClassEquipmentChoiceValues({}); setClassToolProficiencyChoices([]); setWeaponMasteryChoices([]); setClassCantripChoices([]); setClassPreparedSpellChoices([]); setWizardSpellbookChoices([]); setRogueExpertiseChoices([]); setPactTomeCantripChoices([]); setPactTomeRitualChoices([]); }}>
                  <strong>{Icon && <Icon aria-hidden="true" size={19} />}{item.name}</strong>
                  <small>{origins && classSuggestions[item.id]?.approach || item.summary}</small>
                </button>
                );
              })}
            </div>
          )}
          {stepName === "Origin" && origins && (
            <>
              <div className="creator-grid compact" role="radiogroup" aria-label={t("Species")} onKeyDown={navigateCards}>
                {origins.species.map((item) => (
                  <button key={item.id} type="button" role="radio" aria-checked={item.id === speciesId} tabIndex={item.id === speciesId ? 0 : -1} className={item.id === speciesId ? "creator-card selected" : "creator-card"} onClick={() => setSpeciesId(item.id)}>
                    <strong>{item.name}</strong>
                    <small>{item.size} · {item.speed} ft. · {item.traits.slice(0, 3).join(", ")}</small>
                  </button>
                ))}
              </div>
              <div className="creator-choices">
                {speciesId === "dragonborn" && (
                  <>
                    <label>
                      <span>{t("Draconic ancestry")}</span>
                      <select aria-label={t("Draconic ancestry")} aria-describedby={draconicAncestryHelpId} value={draconicAncestry} onChange={(event) => setDraconicAncestry(event.target.value)}>
                        {origins.draconicAncestors.map((ancestor) => <option key={ancestor.id} value={ancestor.id}>{ancestor.name} · {prettyOriginId(ancestor.damageType)}</option>)}
                      </select>
                    </label>
                    <p id={draconicAncestryHelpId} className="creator-note">{selectedDraconicAncestor ? t("{0} sets Breath Weapon damage and {1} resistance.", selectedDraconicAncestor.name, prettyOriginId(selectedDraconicAncestor.damageType)) : t("Choose the dragon ancestor that sets Breath Weapon damage and resistance.")}</p>
                  </>
                )}
                {speciesId === "goliath" && (
                  <>
                    <label>
                      <span>{t("Giant ancestry")}</span>
                      <select aria-label={t("Giant ancestry")} aria-describedby={giantAncestryHelpId} value={giantAncestry} onChange={(event) => setGiantAncestry(event.target.value)}>
                        {origins.giantAncestries.map((ancestry) => <option key={ancestry.id} value={ancestry.id}>{ancestry.name} ({ancestry.giantType})</option>)}
                      </select>
                    </label>
                    <p id={giantAncestryHelpId} className="creator-note">{selectedGiantAncestry?.summary ?? t("Choose one Giant Ancestry benefit.")} The sheet tracks its uses; movement, conditions, and target effects remain manual.</p>
                  </>
                )}
                {speciesId === "human" && (
                  <>
                    <label>
                      <span>{t("Skillful proficiency")}</span>
                      <select aria-label={t("Human skill proficiency")} value={skillProficiency} onChange={(event) => setSkillProficiency(event.target.value)}>
                        <option value="">{t("Choose a skill")}</option>
                        {skillProficiency && !humanSkillOptions.some((skill) => skill.id === skillProficiency) &&
                          <option disabled value={skillProficiency}>{t("{0} · choose a different skill", prettyOriginId(skillProficiency))}</option>}
                        {humanSkillOptions.map((skill) => <option key={skill.id} value={skill.id}>{t(skill.label)}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>{t("Versatile origin feat")}</span>
                      <select aria-label={t("Human origin feat")} value={originFeat} onChange={(event) => { setOriginFeat(event.target.value); setSkilledProficiencyChoices([]); setOriginFeatMagicInitiateCantrips([]); setOriginFeatMagicInitiateSpell(""); }}>
                        {originFeat === background?.feat && <option disabled value={originFeat}>{t("{0} · already granted", originFeat)}</option>}
                        {origins.originFeats.filter((feat) => feat !== background?.feat).map((feat) => <option key={feat} value={feat}>{feat}</option>)}
                      </select>
                    </label>
                  </>
                )}
                {speciesId === "human" && originFeat === "Skilled" && (
                  <fieldset className="creator-skill-choices">
                    <legend>{t("Skilled proficiencies ({0}/3)", skilledProficiencyChoices.length)}</legend>
                    <p className="creator-note">{t("Choose any three different skills or tools you do not already have.")}</p>
                    <div className="creator-skill-options">
                      {origins.skilledProficiencyOptions.map((option) => {
                        const checked = skilledProficiencyChoices.includes(option.id);
                        const alreadyKnown = known.get(option.id);
                        return (
                          <label key={`${option.category}-${option.id}`}>
                            <input type="checkbox" checked={checked} disabled={!checked && (!!alreadyKnown || skilledProficiencyChoices.length >= 3)}
                              onChange={(event) => setSkilledProficiencyChoices(updateCreatorPicks(skilledProficiencyChoices, option.id, event.target.checked, 3))} />
                            <span>{option.label} <small>{alreadyKnown ? "from " + alreadyKnown : option.category}</small></span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                )}
                {humanMagicInitiate && (
                  <fieldset className="creator-skill-choices" aria-describedby={magicInitiateHelpId}>
                    <legend>{humanMagicInitiate.name}</legend>
                    <p id={magicInitiateHelpId} className="creator-note">{t("Choose two cantrips, one level 1 spell, and its casting ability. The level 1 spell gets one free cast per Long Rest.")}</p>
                    <CharacterCreatorSpellOptions
                      groupLabel="Human Magic Initiate cantrip"
                      spells={magicInitiateOptions(humanMagicInitiate, 0)}
                      selectedSpellIds={originFeatMagicInitiateCantrips}
                      capacity={2}
                      onSelectionChange={(spellId, checked) => setOriginFeatMagicInitiateCantrips((current) => updateCreatorPicks(current, spellId, checked, 2))}
                    />
                    <label><span>{t("Level 1 spell")}</span><select aria-label={t("Human Magic Initiate level 1 spell")} value={originFeatMagicInitiateSpell} onChange={(event) => setOriginFeatMagicInitiateSpell(event.target.value)}><option value="">{t("Choose a spell")}</option>{magicInitiateOptions(humanMagicInitiate, 1).map((spell) => <option key={spell.id} value={spell.id}>{spell.name}</option>)}</select></label>
                    <label><span>{t("Spellcasting ability")}</span><select aria-label={t("Human Magic Initiate spellcasting ability")} value={originFeatMagicInitiateAbility} onChange={(event) => setOriginFeatMagicInitiateAbility(event.target.value)}>{origins.spellcastingAbilities.map((ability) => <option key={ability} value={ability}>{prettyOriginId(ability)}</option>)}</select></label>
                  </fieldset>
                )}
                {speciesId === "elf" && (
                  <>
                    <label>
                      <span>{t("Elven lineage")}</span>
                      <select aria-label={t("Elven lineage")} value={elfLineage} onChange={(event) => setElfLineage(event.target.value)}>
                        {origins.elfLineages.map((lineage) => <option key={lineage.id} value={lineage.id}>{lineage.name}</option>)}
                      </select>
                    </label>
                    {elfLineage === "high-elf" && (
                      <label>
                        <span>{t("High Elf cantrip")}</span>
                        <select aria-label={t("High Elf cantrip")} value={elfCantrip} onChange={(event) => setElfCantrip(event.target.value)}>
                          {origins.highElfCantrips.map((cantrip) => <option key={cantrip} value={cantrip}>{prettyOriginId(cantrip)}</option>)}
                        </select>
                      </label>
                    )}
                  </>
                )}
                {speciesId === "gnome" && (
                  <label>
                    <span>{t("Gnomish lineage")}</span>
                    <select aria-label={t("Gnomish lineage")} value={gnomeLineage} onChange={(event) => setGnomeLineage(event.target.value)}>
                      {origins.gnomeLineages.map((lineage) => <option key={lineage.id} value={lineage.id}>{lineage.name}</option>)}
                    </select>
                  </label>
                )}
                {speciesId === "tiefling" && (
                  <label>
                    <span>{t("Fiendish legacy")}</span>
                    <select aria-label={t("Fiendish legacy")} value={tieflingLegacy} onChange={(event) => setTieflingLegacy(event.target.value)}>
                      {origins.tieflingLegacies.map((legacy) => <option key={legacy.id} value={legacy.id}>{t("{0} · resists {1}", legacy.name, legacy.resistance)}</option>)}
                    </select>
                  </label>
                )}
                {speciesNeedsSpellAbility && (
                  <label>
                    <span>{t("Spellcasting ability for species spells")}</span>
                    <select aria-label={t("Species spellcasting ability")} value={spellAbility} onChange={(event) => setSpellAbility(event.target.value)}>
                      {origins.spellcastingAbilities.map((ability) => <option key={ability} value={ability}>{prettyOriginId(ability)}</option>)}
                    </select>
                  </label>
                )}
                <fieldset className="creator-skill-choices" aria-describedby={originLanguageHelpId}>
                  <legend>{t("Origin languages ({0}/{1})", originLanguageChoices.length, origins.originLanguageChoice.count)}</legend>
                  <p id={originLanguageHelpId} className="creator-note">{t("Common is included automatically. Choose {0} different languages from the Standard Languages list.", origins.originLanguageChoice.count)}</p>
                  <div className="creator-skill-options">
                    {originLanguageOptions.map((language) => {
                      const checked = originLanguageChoices.includes(language.id);
                      return (
                        <label key={language.id}>
                          <input
                            aria-label={t("Origin language {0}", language.label)}
                            type="checkbox"
                            checked={checked}
                            disabled={!checked && originLanguageChoices.length >= origins.originLanguageChoice.count}
                            onChange={(event) => toggleOriginLanguage(language.id, event.target.checked)}
                          />
                          <span>{language.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
                {classLanguageChoice && classLanguageChoice.fixedLanguageIds.length > 0 && (
                  <p className="creator-note">{classLanguageChoice.className} includes {classLanguageChoice.fixedLanguageIds.map((languageId) => origins.languages.find((language) => language.id === languageId)?.label ?? prettyOriginId(languageId)).join(", ")} automatically as a class feature.</p>
                )}
                {classLanguageChoice && classLanguageChoice.count > 0 && (
                  <fieldset className="creator-skill-choices" aria-describedby={classLanguageHelpId}>
                    <legend>{t("{0} class language ({1}/{2})", classLanguageChoice.className, classLanguageChoices.length, classLanguageChoice.count)}</legend>
                    <p id={classLanguageHelpId} className="creator-note">{t("Choose a language from the Standard or Rare tables that the character does not already know.")}</p>
                    <div className="creator-skill-options">
                      {classLanguageOptions.map((language) => {
                        const checked = classLanguageChoices.includes(language.id);
                        return (
                          <label key={language.id}>
                            <input
                              aria-label={t("{0} class language {1}", classLanguageChoice.className, language.label)}
                              type="checkbox"
                              checked={checked}
                              disabled={!checked && classLanguageChoices.length >= classLanguageChoice.count}
                              onChange={(event) => toggleClassLanguage(language.id, event.target.checked)}
                            />
                            <span>{language.label} <small>{language.category}</small></span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                )}
              </div>
            </>
          )}
          {stepName === "Background" && origins && (
            <>
              <div className="creator-grid compact" role="radiogroup" aria-label={t("Background")} onKeyDown={navigateCards}>
                {origins.backgrounds.map((item) => (
                  <button key={item.id} type="button" role="radio" aria-checked={item.id === backgroundId} tabIndex={item.id === backgroundId ? 0 : -1} className={item.id === backgroundId ? "creator-card selected" : "creator-card"} onClick={() => { if (item.id === backgroundId) return; setBackgroundId(item.id); setRogueExpertiseChoices([]); setClassSkillProficiencies([]); setBackgroundEquipmentPackageChoice(""); setBackgroundEquipmentChoiceValues({}); setBackgroundToolProficiencyChoice(""); setBackgroundMagicInitiateCantrips([]); setBackgroundMagicInitiateSpell(""); }}>
                    <strong>{item.name}</strong>
                    <small>{item.feat} · {item.skillProficiencies.map(prettyOriginId).join(", ")}</small>
                  </button>
                ))}
              </div>
              <div className="creator-choices">
                <CharacterCreatorScores
                  templateId={templateId} method={scoreMethod} choices={scoreChoices} increases={abilityScoreIncreases}
                  onMethod={(method) => { setScoreMethod(method); setDraftTouched(true); }}
                  onChange={(choices) => { setScoreChoices(choices); setDraftTouched(true); }}
                  onRoll={props.onRollScores && (() => void rollScores())} rolling={rolling} rollError={rollError}
                  onClearPending={() => {
                    setScoreChoices(current => ({ ...current, pendingRollKey: undefined }));
                    setRollError(undefined);
                  }}
                />
                <strong className="creator-note">{t("Background increases · {0}", background?.name)}</strong>
                <div className="segmented-control" role="group" aria-label={t("Ability score spread")}>
                  <button aria-pressed={spreadMode === "2-1"} className={spreadMode === "2-1" ? "active" : ""} type="button" onClick={() => setSpreadMode("2-1")}>+2 / +1</button>
                  <button aria-pressed={spreadMode === "1-1-1"} className={spreadMode === "1-1-1" ? "active" : ""} type="button" onClick={() => setSpreadMode("1-1-1")}>+1 / +1 / +1</button>
                </div>
                {spreadMode === "2-1" ? (
                  <>
                    <label>
                      <span>{t("+2 to")}</span>
                      <select aria-label={t("Plus two ability")} value={plusTwo} onChange={(event) => setPlusTwoChoice(event.target.value)}>
                        {spreadAbilities.map((ability) => <option key={ability} value={ability}>{prettyOriginId(ability)}</option>)}
                      </select>
                    </label>
                    <label>
                      <span>{t("+1 to")}</span>
                      <select aria-label={t("Plus one ability")} value={plusOne} onChange={(event) => setPlusOneChoice(event.target.value)}>
                        {spreadAbilities.filter((ability) => ability !== plusTwo).map((ability) => <option key={ability} value={ability}>{prettyOriginId(ability)}</option>)}
                      </select>
                    </label>
                  </>
                ) : (
                  <p className="creator-note">+1 to {spreadAbilities.map(prettyOriginId).join(", ")}.</p>
                )}
                {onPreview && <button type="button" className="ghost-button creator-preview-switch"
                  aria-expanded={showPreview} onClick={() => setShowPreview(!showPreview)}>
                  {showPreview ? t("Hide live sheet") : t("Preview stats and actions")}
                </button>}
                {showPreview && (preview || <p className="creator-note" role="status">{activeScoreError?.message ?? t("Complete the remaining choices below for a live sheet preview.")}</p>)}
                {classSkillChoice && (
                  <fieldset className="creator-skill-choices">
                    <legend>{t("{0} class skills ({1}/{2})", classSkillChoice.className, classSkillProficiencies.length, classSkillChoice.count)}</legend>
                    <p className="creator-note">Choose {classSkillChoice.count}. Skills from {background?.name ?? t("the background")} are already included.</p>
                    <div className="creator-skill-options">
                      {classSkillOptions.map((skill) => {
                        const checked = classSkillProficiencies.includes(skill.id);
                        return (
                          <label key={skill.id}>
                            <input
                              aria-label={t("{0} class skill {1}", classSkillChoice.className, skill.label)}
                              type="checkbox"
                              checked={checked}
                              disabled={!checked && classSkillProficiencies.length >= classSkillChoice.count}
                              onChange={(event) => toggleClassSkill(skill.id, event.target.checked)}
                            />
                            <span>{t(skill.label)}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                )}
                {templateId === "rogue" && (
                  <fieldset className="creator-skill-choices">
                    <legend>{t("Rogue Expertise ({0}/2)", rogueExpertiseChoices.length)}</legend>
                    <p className="creator-note">{t("Choose two current skill proficiencies.")}</p>
                    <div className="creator-skill-options">
                      {rogueExpertiseOptions.map((skill) => {
                        const checked = rogueExpertiseChoices.includes(skill.id);
                        return <label key={skill.id}>
                          <input type="checkbox" checked={checked} disabled={!checked && rogueExpertiseChoices.length >= 2}
                            onChange={(event) => setRogueExpertiseChoices(updateCreatorPicks(rogueExpertiseChoices, skill.id, event.target.checked, 2))} />
                          <span>{t(skill.label)}</span>
                        </label>;
                      })}
                    </div>
                  </fieldset>
                )}
                {backgroundMagicInitiate && (
                  <fieldset className="creator-skill-choices">
                    <legend>{t("{0} from {1}", backgroundMagicInitiate.name, background?.name)}</legend>
                    <p className="creator-note">{t("Choose two cantrips, one level 1 spell, and its casting ability. The level 1 spell gets one free cast per Long Rest.")}</p>
                    <CharacterCreatorSpellOptions
                      groupLabel={`${background?.name ?? "Background"} Magic Initiate cantrip`}
                      spells={magicInitiateOptions(backgroundMagicInitiate, 0)}
                      selectedSpellIds={backgroundMagicInitiateCantrips}
                      capacity={2}
                      onSelectionChange={(spellId, checked) => setBackgroundMagicInitiateCantrips((current) => updateCreatorPicks(current, spellId, checked, 2))}
                    />
                    <label><span>{t("Level 1 spell")}</span><select aria-label={`${background?.name ?? "Background"} Magic Initiate level 1 spell`} value={backgroundMagicInitiateSpell} onChange={(event) => setBackgroundMagicInitiateSpell(event.target.value)}><option value="">{t("Choose a spell")}</option>{magicInitiateOptions(backgroundMagicInitiate, 1).map((spell) => <option key={spell.id} value={spell.id}>{spell.name}</option>)}</select></label>
                    <label><span>{t("Spellcasting ability")}</span><select aria-label={`${background?.name ?? "Background"} Magic Initiate spellcasting ability`} value={backgroundMagicInitiateAbility} onChange={(event) => setBackgroundMagicInitiateAbility(event.target.value)}>{origins.spellcastingAbilities.map((ability) => <option key={ability} value={ability}>{prettyOriginId(ability)}</option>)}</select></label>
                  </fieldset>
                )}
                {templateId === "fighter" && (
                  <label><span>{t("Fighting Style")}</span><select value={fightingStyle} onChange={(event) => setFightingStyle(event.target.value)}>{origins.fightingStyles.map((option) => <option key={option.id} value={option.id}>{option.name} — {option.summary}</option>)}</select></label>
                )}
                {templateId === "cleric" && (
                  <label><span>{t("Divine Order")}</span><select value={divineOrder} onChange={(event) => { setDivineOrder(event.target.value); setClassCantripChoices([]); }}>{origins.divineOrders.map((option) => <option key={option.id} value={option.id}>{option.name} — {option.summary}</option>)}</select></label>
                )}
                {templateId === "druid" && (
                  <label><span>{t("Primal Order")}</span><select value={primalOrder} onChange={(event) => { setPrimalOrder(event.target.value); setClassCantripChoices([]); }}>{origins.primalOrders.map((option) => <option key={option.id} value={option.id}>{option.name} — {option.summary}</option>)}</select></label>
                )}
                {templateId === "warlock" && (
                  <label><span>{t("Eldritch Invocation")}</span><select value={eldritchInvocation} onChange={(event) => { setEldritchInvocation(event.target.value); setPactTomeCantripChoices([]); setPactTomeRitualChoices([]); }}>{origins.eldritchInvocations.map((option) => <option key={option.id} value={option.id}>{option.name} — {option.summary}</option>)}</select></label>
                )}
                {eldritchInvocation === "pact-of-the-tome" && templateId === "warlock" && (
                  <>
                    <fieldset className="creator-skill-choices"><legend>{t("Pact Tome cantrips ({0}/3)", pactTomeCantripChoices.length)}</legend><CharacterCreatorSpellOptions groupLabel="Pact Tome cantrip" spells={pactTomeCantripOptions} selectedSpellIds={pactTomeCantripChoices} capacity={3} onSelectionChange={(spellId, checked) => setPactTomeCantripChoices((current) => updateCreatorPicks(current, spellId, checked, 3))} /></fieldset>
                    <fieldset className="creator-skill-choices"><legend>{t("Pact Tome rituals ({0}/2)", pactTomeRitualChoices.length)}</legend><CharacterCreatorSpellOptions groupLabel="Pact Tome ritual" spells={pactTomeRitualOptions} selectedSpellIds={pactTomeRitualChoices} capacity={2} onSelectionChange={(spellId, checked) => setPactTomeRitualChoices((current) => updateCreatorPicks(current, spellId, checked, 2))} /></fieldset>
                  </>
                )}
                {classSpellChoice && expectedClassCantripCount > 0 && (
                  <fieldset className="creator-skill-choices" aria-describedby={classSpellHelpId}>
                    <legend>{t("{0} cantrips ({1}/{2})", classSpellChoice.className, classCantripChoices.length, expectedClassCantripCount)}</legend>
                    <p id={classSpellHelpId} className="creator-note">{t("Choose from the published SRD class list.")}</p>
                    <CharacterCreatorSpellOptions groupLabel={`${classSpellChoice.className} cantrip`} spells={classCantripOptions} selectedSpellIds={classCantripChoices} capacity={expectedClassCantripCount} onSelectionChange={(spellId, checked) => setClassCantripChoices((current) => updateCreatorPicks(current, spellId, checked, expectedClassCantripCount))} />
                  </fieldset>
                )}
                {classSpellChoice && classSpellChoice.spellbookSpellCount > 0 && (
                  <fieldset className="creator-skill-choices"><legend>{t("Wizard spellbook ({0}/{1})", wizardSpellbookChoices.length, classSpellChoice.spellbookSpellCount)}</legend><p className="creator-note">{t("These six spells are in the spellbook; preparation is selected separately below.")}</p><CharacterCreatorSpellOptions groupLabel="Wizard spellbook" spells={classLevelOneSpellOptions} selectedSpellIds={wizardSpellbookChoices} capacity={classSpellChoice.spellbookSpellCount} onSelectionChange={(spellId, checked) => { setWizardSpellbookChoices((current) => updateCreatorPicks(current, spellId, checked, classSpellChoice.spellbookSpellCount)); if (!checked) setClassPreparedSpellChoices((current) => current.filter((id) => id !== spellId)); }} /></fieldset>
                )}
                {classSpellChoice && classSpellChoice.preparedSpellCount > 0 && (
                  <fieldset className="creator-skill-choices"><legend>{t("{0} prepared spells ({1}/{2})", classSpellChoice.className, classPreparedSpellChoices.length, classSpellChoice.preparedSpellCount)}</legend>{classSpellChoice.alwaysPreparedSpellIds.length > 0 && <p className="creator-note">Always prepared automatically: {classSpellChoice.alwaysPreparedSpellIds.map(prettyOriginId).join(", ")}.</p>}<CharacterCreatorSpellOptions groupLabel={`${classSpellChoice.className} prepared spell`} spells={classLevelOneSpellOptions.filter((spell) => templateId !== "wizard" || wizardSpellbookChoices.includes(spell.id))} selectedSpellIds={classPreparedSpellChoices} capacity={classSpellChoice.preparedSpellCount} onSelectionChange={(spellId, checked) => setClassPreparedSpellChoices((current) => updateCreatorPicks(current, spellId, checked, classSpellChoice.preparedSpellCount))} /></fieldset>
                )}
                {classStartingEquipment && (
                  <fieldset className="creator-skill-choices" aria-describedby={classEquipmentHelpId}>
                    <legend>{t("{0} starting equipment", classStartingEquipment.className)}</legend>
                    <p id={classEquipmentHelpId} className="creator-note">{t("Choose one SRD package. Currency shown here combines with the background package.")}</p>
                    <div className="creator-skill-options">
                      {classStartingEquipment.packages.map((pkg) => (
                        <label key={pkg.id}>
                          <input
                            type="radio"
                            name="class-starting-equipment"
                            checked={pkg.id === classEquipmentPackageId}
                            onChange={() => { setClassEquipmentPackageChoice(pkg.id); setClassEquipmentChoiceValues({}); }}
                          />
                          <span>{pkg.label}</span>
                        </label>
                      ))}
                    </div>
                    {(classEquipmentPackage?.choices ?? []).filter((choice) => !choice.matchSelection).map((choice) => (
                      <label key={choice.id}>
                        <span>{choice.label}</span>
                        <select
                          aria-label={t("Class equipment {0}", choice.label)}
                          value={resolvedClassEquipmentChoices[choice.id] ?? ""}
                          onChange={(event) => setClassEquipmentChoiceValues((current) => ({ ...current, [choice.id]: event.target.value }))}
                        >
                          {choice.optionIds.map((optionId) => <option key={optionId} value={optionId}>{prettyOriginId(optionId)}</option>)}
                        </select>
                      </label>
                    ))}
                  </fieldset>
                )}
                {classStartingEquipment && classStartingEquipment.toolProficiencyChoice.count > 0 && (
                  <fieldset className="creator-skill-choices" aria-describedby={classToolHelpId}>
                    <legend>{t("{0} tools ({1}/{2})", classStartingEquipment.className, classToolProficiencyChoices.length, classStartingEquipment.toolProficiencyChoice.count)}</legend>
                    <p id={classToolHelpId} className="creator-note">{t("These are proficiency choices. A linked Monk equipment package uses the same selected tool.")}</p>
                    <div className="creator-skill-options">
                      {classStartingEquipment.toolProficiencyChoice.optionIds.map((toolId) => {
                        const checked = classToolProficiencyChoices.includes(toolId);
                        return (
                          <label key={toolId}>
                            <input type="checkbox" checked={checked} disabled={!checked && classToolProficiencyChoices.length >= classStartingEquipment.toolProficiencyChoice.count} onChange={(event) => toggleClassTool(toolId, event.target.checked)} />
                            <span>{prettyOriginId(toolId)}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                )}
                {backgroundStartingEquipment && (
                  <fieldset className="creator-skill-choices" aria-describedby={backgroundEquipmentHelpId}>
                    <legend>{t("{0} starting equipment", backgroundStartingEquipment.backgroundName)}</legend>
                    <p id={backgroundEquipmentHelpId} className="creator-note">{t("Choose the listed equipment or its 50 GP alternative.")}</p>
                    <div className="creator-skill-options">
                      {backgroundStartingEquipment.packages.map((pkg) => (
                        <label key={pkg.id}>
                          <input
                            type="radio"
                            name="background-starting-equipment"
                            checked={pkg.id === backgroundEquipmentPackageId}
                            onChange={() => { setBackgroundEquipmentPackageChoice(pkg.id); setBackgroundEquipmentChoiceValues({}); }}
                          />
                          <span>{pkg.label}</span>
                        </label>
                      ))}
                    </div>
                    {(backgroundEquipmentPackage?.choices ?? []).filter((choice) => !choice.matchSelection).map((choice) => (
                      <label key={choice.id}>
                        <span>{choice.label}</span>
                        <select
                          aria-label={t("Background equipment {0}", choice.label)}
                          value={resolvedBackgroundEquipmentChoices[choice.id] ?? ""}
                          onChange={(event) => setBackgroundEquipmentChoiceValues((current) => ({ ...current, [choice.id]: event.target.value }))}
                        >
                          {choice.optionIds.map((optionId) => <option key={optionId} value={optionId}>{prettyOriginId(optionId)}</option>)}
                        </select>
                      </label>
                    ))}
                    {backgroundStartingEquipment.toolProficiencyChoice.count === 1 && (
                      <label>
                        <span>{t("{0} tool proficiency", backgroundStartingEquipment.backgroundName)}</span>
                        <select aria-label={t("Background tool proficiency")} value={resolvedBackgroundToolProficiencyChoice} onChange={(event) => setBackgroundToolProficiencyChoice(event.target.value)}>
                          <option value="">{t("Choose a tool")}</option>
                          {backgroundStartingEquipment.toolProficiencyChoice.optionIds.map((toolId) => <option key={toolId} value={toolId}>{prettyOriginId(toolId)}</option>)}
                        </select>
                      </label>
                    )}
                  </fieldset>
                )}
                {classWeaponMasteryChoice && classWeaponMasteryChoice.count > 0 && (
                  <fieldset className="creator-skill-choices" aria-describedby={masteryHelpId}>
                    <legend>{t("Weapon Mastery ({0}/{1})", weaponMasteryChoices.length, classWeaponMasteryChoice.count)}</legend>
                    <p id={masteryHelpId} className="creator-note">{t("Choose proficient weapon kinds. You do not need to start with or equip the weapon; later Long Rest swaps remain manual.")}</p>
                    <div className="creator-skill-options">
                      {weaponMasteryOptions.map((weapon) => {
                        const checked = weaponMasteryChoices.includes(weapon.id);
                        return (
                          <label key={weapon.id}>
                            <input type="checkbox" checked={checked} disabled={!checked && weaponMasteryChoices.length >= classWeaponMasteryChoice.count} onChange={(event) => toggleWeaponMastery(weapon.id, event.target.checked)} />
                            <span>{weapon.name} <small>{prettyOriginId(weapon.mastery)}</small></span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                )}
              </div>
            </>
          )}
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
              {editor ? <div className="creator-plan-owner">
                <strong>Played by {owners.find((member) => member.user.id === ownerUserId)?.user.displayName ?? t("an unavailable player")}</strong>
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
              {reviewing && <PlanFeedback message={feedback} onChange={props.onFeedback} onSend={() => void sendFeedback()} />}
              {origins && background && (
                <p className="creator-note">
                  {buildSummary}. {speciesId === "dragonborn" && selectedDraconicAncestor ? `${selectedDraconicAncestor.name} (${prettyOriginId(selectedDraconicAncestor.damageType)}) · ` : ""}{speciesId === "goliath" && selectedGiantAncestry ? `${selectedGiantAncestry.name} · ` : ""}{spreadMode === "2-1" ? `${prettyOriginId(plusTwo)} +2, ${prettyOriginId(plusOne)} +1` : `${spreadAbilities.map(prettyOriginId).join(" +1, ")} +1`} · Languages: Common, {originLanguageLabels.join(", ")}{classFeatureLanguageLabels.length > 0 ? `, ${classFeatureLanguageLabels.join(", ")}` : ""} · Class skills: {classSkillLabels.join(", ")} · {background.feat} · {selectedStartingGp} gp.
                </p>
              )}
              {origins && finalAbilityPreview && (
                <section className="creator-note standard-array-preview" aria-label={t("Final ability score preview")}>
                  <strong>{t("Final ability scores after background boosts · {0}", t(scoreLabels[scoreMethod]))}</strong>
                  {pointsLeft > 0 && <p>{pointsLeft} unspent {pointsLeft === 1 ? t("point") : t("points")}. Return to Background to allocate them.</p>}
                  <dl>
                    {standardArrayAbilities.map((ability) => {
                      const { score, modifier } = finalAbilityPreview[ability];
                      return (
                        <div key={ability}>
                          <dt>{prettyOriginId(ability)}</dt>
                          <dd>{score} ({modifier >= 0 ? "+" : ""}{modifier})</dd>
                        </div>
                      );
                    })}
                  </dl>
                </section>
              )}
              {preview}
              {origins && background && choices.length > 0 && (
                <dl className="creator-note creator-build-choices" aria-label={t("Character choices")}>
                  {choices.map(([label, values]) => <div key={label}><dt>{label}</dt><dd>{values}</dd></div>)}
                </dl>
              )}
              {exportable && <DownloadPlan choices={exportable} />}
            </div>
          )}
          {visibleValidationIssues.length > 0 && (
            <div className="creator-validation" aria-live="polite" tabIndex={-1}>
              <strong>{stepName === "Finish" ? (planning ? t("Before sending") : t("Before creating")) : t("Complete this step")}</strong>
              <ul>{visibleValidationIssues.map((issue) => <li key={`${issue.step}:${issue.message}`}>{issue.step !== stepName && <button type="button" className="ghost-button small" onClick={() => setStepIndex(steps.indexOf(issue.step))}>{issue.step}</button>} {issue.message}</li>)}</ul>
            </div>
          )}
          {error && <p className="creator-error" role="alert">{error}</p>}
        </div>
        <footer className="creator-footer">
          {quickBuild ? (
            <button type="button" className="primary-button" onClick={applySuggestions}>
              <WandSparkles aria-hidden="true" size={16} /> {t("Quick build")}
            </button>
          ) : (
            <button className="ghost-button" type="button" disabled={creating || rolling || stepIndex === 0} onClick={() => setStepIndex((index) => Math.max(0, index - 1))}>
              <ChevronLeft size={14} /> {t("Back")}
            </button>
          )}
          {visibleValidationIssues.length > 0 && <button type="button" className="ghost-button small creator-fix"
            onClick={() => bodyRef.current?.querySelector<HTMLElement>(".creator-validation")?.focus()}>
            {t("{0} to review", visibleValidationIssues.length)}
          </button>}
          {stepIndex < steps.length - 1 ? (
            <button className={quickBuild ? "ghost-button" : "primary-button"} type="button" disabled={nextDisabled} onClick={() => setStepIndex((index) => Math.min(steps.length - 1, index + 1))}>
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
