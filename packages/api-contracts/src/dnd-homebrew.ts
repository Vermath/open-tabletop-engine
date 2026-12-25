// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import { homebrewFields, homebrewRows } from "./dnd-homebrew-rows.js";
import { dnd5eAbilities, dnd5eStandardArray, type Actor, type Dnd5eStandardArrayAssignment } from "./domain-types.js";

export interface DndHomebrewInput {
  /** Campaign revision for a new hero, character revision for a grant. */
  expectedUpdatedAt: string;
  /** Only campaign library ids and reviewed versions. Rules come from the host. */
  entries: { itemId: string; updatedAt: string }[];
  target: {
    mode: "create";
    name: string;
    ownerUserId?: string;
    /** Supply a bundled class template or select a class in entries. */
    templateId?: string;
    standardArrayAssignment: Dnd5eStandardArrayAssignment;
    classSkills: string[];
  } | { mode: "grant"; actorId: string };
  size?: string;
  /** Offer eligible General feats at advancement. Origin feats remain immediate grants. */
  featsForAdvancement?: boolean;
}

export interface DndHomebrewPreview {
  reviewHash: string;
  name: string;
  className: string;
  level: number;
  maxHp: number;
  hitDie: string;
  skills: string[];
  saves: string[];
  features: string[];
  rolls: { label: string; formula: string }[];
  changes: string[];
  warnings: string[];
}

export interface DndHomebrewReceipt {
  actorId: string;
  updatedAt: string;
  campaignUpdatedAt: string;
  itemCount: number;
}

export type DndHomebrewApply = DndHomebrewInput & { reviewHash: string };

const text = { type: "string" } as const;
const texts = { type: "array", items: text } as const;
const date = { type: "string", format: "date-time" } as const;
const fields = {
  expectedUpdatedAt: { ...date, description: "Campaign revision on creation, character revision on grant." },
  entries: {
    type: "array", minItems: 1, maxItems: 24,
    items: {
      type: "object", additionalProperties: false, required: ["itemId", "updatedAt"],
      properties: { itemId: text, updatedAt: date },
    },
  },
  size: text, featsForAdvancement: { type: "boolean" },
  target: {
    oneOf: [
      {
        type: "object", additionalProperties: false,
        required: ["mode", "name", "standardArrayAssignment", "classSkills"],
        properties: {
          mode: { ...text, enum: ["create"] }, name: { ...text, minLength: 1, maxLength: 120 },
          ownerUserId: text, templateId: text, classSkills: { ...texts, maxItems: 30 },
          standardArrayAssignment: {
            type: "object", additionalProperties: false, required: dnd5eAbilities,
            properties: Object.fromEntries(dnd5eAbilities.map((ability) => [ability, { type: "integer", enum: dnd5eStandardArray }])),
          },
        },
      },
      {
        type: "object", additionalProperties: false, required: ["mode", "actorId"],
        properties: { mode: { ...text, enum: ["grant"] }, actorId: text },
      },
    ],
  },
} as const;

export const dndHomebrewSchemas = {
  DndHomebrewInput: {
    type: "object", additionalProperties: false, required: ["expectedUpdatedAt", "entries", "target"],
    properties: fields,
  },
  DndHomebrewApply: {
    type: "object", additionalProperties: false, required: ["expectedUpdatedAt", "entries", "target", "reviewHash"],
    properties: { ...fields, reviewHash: text },
  },
  DndHomebrewPreview: {
    type: "object", additionalProperties: false,
    required: ["reviewHash", "name", "className", "level", "maxHp", "hitDie", "skills", "saves", "features", "rolls", "changes", "warnings"],
    properties: {
      reviewHash: text, name: text, className: text, level: { type: "integer" }, maxHp: { type: "number" },
      hitDie: text, skills: texts, saves: texts, features: texts, changes: texts, warnings: texts,
      rolls: {
        type: "array", items: {
          type: "object", additionalProperties: false, required: ["label", "formula"],
          properties: { label: text, formula: text },
        },
      },
    },
  },
  DndHomebrewReceipt: {
    type: "object", additionalProperties: false, required: ["actorId", "updatedAt", "campaignUpdatedAt", "itemCount"],
    properties: { actorId: text, updatedAt: date, campaignUpdatedAt: date, itemCount: { type: "integer", minimum: 0 } },
  },
} as const;

/** A named row can supply one explicit dice action. Free-form descriptions
 * never select targets, classify results or grant automatic effects. */
export interface DndHomebrewRoll {
  formula: string;
  timing: "action" | "bonus" | "reaction";
  effect: "roll" | "damage" | "healing";
  damageType?: string;
}

export const homebrewDamageTypes = Object.freeze([
  "acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder",
]);


export function readDndHomebrewRoll(raw: unknown): DndHomebrewRoll | undefined {
  const { formula, timing, effect, damageType } = homebrewFields(raw);
  if (typeof formula !== "string" || formula.length > 80 ||
      !/^(?:[1-9]|[1-9][0-9])?d(?:4|6|8|10|12|20|100)(?:[+-][0-9]{1,3})?$/i.test(formula.trim()) ||
      (timing !== "action" && timing !== "bonus" && timing !== "reaction") ||
      (effect !== "roll" && effect !== "damage" && effect !== "healing")) return;
  const dice = formula.trim().toLowerCase();
  const normalized = dice.startsWith("d") ? "1" + dice : dice;
  if (effect !== "damage") return { formula: normalized, timing, effect };
  if (typeof damageType !== "string" || !homebrewDamageTypes.includes(damageType)) return;
  return { formula: normalized, timing, effect, damageType };
}

/** The same pinned row gets the same action ID in the SDK, sheet, hotbar
 * and table rule editor. Only the host may resolve a requested action. */
export function homebrewFeatureActions(actor: Actor) {
  if (actor.systemId !== "dnd-5e-srd" || actor.type !== "character") return [];
  return homebrewRows(actor.data).flatMap(({ source, index, name, row }): Array<DndHomebrewRoll & { id: string; label: string; source: string; sourceId: string }> => {
    const roll = readDndHomebrewRoll(row.roll);
    return roll ? [{ ...roll, id: "homebrew-" + source.id + "-" + index + "-" + roll.effect, label: name, source: source.name, sourceId: source.id }] : [];
  });
}
