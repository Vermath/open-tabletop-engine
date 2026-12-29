import { characterScoreIssue, characterScoreProperties, validAbilityScores, type CharacterScores } from "./character-scores.js";
import { dnd5eAbilities, dnd5eStandardArray } from "./domain-types.js";

/** The common inputs to guided preview, planning and final creation. */
export interface CharacterChoices extends CharacterScores {
  backgroundId?: string;
  speciesId?: string;
  abilityScoreIncreases?: Record<string, number>;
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

/** Direct creation is tied to the same active membership and policy the player saw. */
export interface PlayerCharacterCreation {
  memberId: string;
  memberUpdatedAt: string;
  policyUpdatedAt: string;
  position?: { actorId: string; expectedUpdatedAt: string };
}

export function validPlayerCharacterCreation(value: unknown): value is PlayerCharacterCreation {
  if (!isObject(value) || !choiceText(value.memberId) || !choiceText(value.memberUpdatedAt) || !choiceText(value.policyUpdatedAt)) return false;
  const slot = value.position;
  return slot === undefined ? Object.keys(value).length === 3
    : Object.keys(value).length === 4 && isObject(slot) && Object.keys(slot).length === 2 &&
      choiceText(slot.actorId) && choiceText(slot.expectedUpdatedAt);
}

export interface CharacterPlanChoices extends CharacterChoices {
  templateId: string;
  name: string;
}

export interface CharacterPlan {
  /** Every send or replacement has a new ID. Approval consumes that exact submission. */
  id: string;
  userId: string;
  updatedAt: string;
  choices: CharacterPlanChoices;
  status: "sent" | "returned";
  feedback?: string;
}

export interface StoredCharacterPlan extends CharacterPlan {
  campaignId: string;
  createdAt: string;
  memberId: string;
  memberUpdatedAt: string;
}

export type CharacterPlanCommand =
  | { action: "send"; memberId: string; memberUpdatedAt: string; expectedUpdatedAt: string | null; replaces?: string; choices: CharacterPlanChoices }
  | { action: "withdraw"; id: string; expectedUpdatedAt: string }
  | { action: "return"; id: string; expectedUpdatedAt: string; feedback: string };

const idSchema = { type: "string", minLength: 1 };
const choiceList = { type: "array", items: idSchema };
export const characterChoiceProperties = {
  ...characterScoreProperties,
  backgroundId: idSchema,
  speciesId: idSchema,
  standardArrayAssignment: {
    type: "object",
    additionalProperties: false,
    required: [...dnd5eAbilities],
    properties: Object.fromEntries(dnd5eAbilities.map((ability) => [ability, { type: "integer", enum: [...dnd5eStandardArray] }])),
  },
  abilityScoreIncreases: {
    type: "object",
    additionalProperties: { type: "integer", minimum: 1, maximum: 2 },
  },
  classSkillProficiencies: choiceList,
  originLanguageChoices: choiceList,
  classLanguageChoices: choiceList,
  draconicAncestry: idSchema,
  giantAncestry: idSchema,
  skillProficiency: idSchema,
  originFeat: { type: "string" },
  elfLineage: idSchema,
  elfCantrip: idSchema,
  gnomeLineage: idSchema,
  tieflingLegacy: idSchema,
  speciesSpellcastingAbility: idSchema,
  classEquipmentPackageId: idSchema,
  backgroundEquipmentPackageId: idSchema,
  classEquipmentChoices: { type: "object", additionalProperties: idSchema },
  backgroundEquipmentChoices: { type: "object", additionalProperties: idSchema },
  classToolProficiencyChoices: choiceList,
  backgroundToolProficiencyChoice: idSchema,
  weaponMasteryChoices: choiceList,
  classCantripChoices: choiceList,
  classPreparedSpellChoices: choiceList,
  wizardSpellbookChoices: choiceList,
  backgroundMagicInitiateCantrips: choiceList,
  backgroundMagicInitiateSpell: idSchema,
  backgroundMagicInitiateAbility: idSchema,
  originFeatMagicInitiateCantrips: choiceList,
  originFeatMagicInitiateSpell: idSchema,
  originFeatMagicInitiateAbility: idSchema,
  skilledProficiencyChoices: choiceList,
  fightingStyle: idSchema,
  divineOrder: idSchema,
  primalOrder: idSchema,
  rogueExpertiseChoices: choiceList,
  eldritchInvocation: idSchema,
  pactTomeCantripChoices: choiceList,
  pactTomeRitualChoices: choiceList,
} satisfies Record<keyof CharacterChoices, object>;

const revision = { type: "string", format: "date-time" };
const choices = {
  type: "object", additionalProperties: false,
  required: ["templateId", "name"],
  properties: { templateId: idSchema, name: { ...idSchema, maxLength: 120 }, ...characterChoiceProperties },
};
const feedback = { ...idSchema, maxLength: 300 };
function command(action: CharacterPlanCommand["action"], fields: Record<string, unknown>) {
  return {
    type: "object", additionalProperties: false,
    properties: { action: { type: "string", enum: [action] }, ...fields },
    required: ["action", ...Object.keys(fields).filter((key) => key !== "replaces")],
  };
}
export const characterPlanSchemas = {
  CharacterPlan: {
    type: "object", additionalProperties: false, required: ["id", "userId", "updatedAt", "choices", "status"],
    properties: { id: idSchema, userId: idSchema, updatedAt: revision, choices, status: { type: "string", enum: ["sent", "returned"] }, feedback },
  },
  CharacterPlanCommand: { oneOf: [
    command("send", { memberId: idSchema, memberUpdatedAt: revision, expectedUpdatedAt: { ...revision, nullable: true }, replaces: idSchema, choices }),
    command("withdraw", { id: idSchema, expectedUpdatedAt: revision }),
    command("return", { id: idSchema, expectedUpdatedAt: revision, feedback }),
  ] },
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function choiceText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 128 && value.trim() === value && !/[\u0000-\u001f\u007f]/.test(value);
}

/** Only accept bounded declarative choices from a player or file. The host
 * still decides whether this combination is legal and verifies the dice. */
export function validCharacterPlanChoices(value: unknown): value is CharacterPlanChoices {
  if (!isObject(value) || !choiceText(value.templateId) || !choiceText(value.name) || value.name.length > 120) return false;
  if (characterScoreIssue(value)) return false;
  for (const [key, entry] of Object.entries(value)) {
    if (key === "templateId" || key === "name" || Object.hasOwn(characterScoreProperties, key)) continue;
    if (!Object.hasOwn(characterChoiceProperties, key)) return false;
    if (key === "standardArrayAssignment") {
      if (!validAbilityScores(entry, 8, 15) || new Set(Object.values(entry)).size !== 6 ||
          !dnd5eStandardArray.every((score) => Object.values(entry).includes(score))) return false;
    } else if (key === "abilityScoreIncreases") {
      if (!isObject(entry) || !Object.entries(entry).every(([ability, bonus]) =>
        dnd5eAbilities.some((key) => key === ability) && (bonus === 1 || bonus === 2))) return false;
    } else if (key === "classEquipmentChoices" || key === "backgroundEquipmentChoices") {
      if (!isObject(entry) || Object.keys(entry).length > 32 || !Object.entries(entry).every(([slot, pick]) =>
        choiceText(slot) && !Object.hasOwn(Object.prototype, slot) && slot !== "prototype" && choiceText(pick))) return false;
    } else if (characterChoiceProperties[key as keyof CharacterChoices] === choiceList) {
      if (!Array.isArray(entry) || entry.length > 32 || !entry.every(choiceText)) return false;
    } else if (!choiceText(entry)) return false;
  }
  return true;
}
