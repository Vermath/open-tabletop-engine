// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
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

function rowFields(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
}

export function readDndHomebrewRoll(raw: unknown): DndHomebrewRoll | undefined {
  const { formula, timing, effect, damageType } = rowFields(raw);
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
export function homebrewFeatureActions(actor: Actor, classLevel: (actor: Actor, name: string) => number) {
  const result: Array<DndHomebrewRoll & { id: string; label: string; source: string; sourceId: string }> = [];
  if (actor.systemId !== "dnd-5e-srd" || actor.type !== "character") return result;
  const same = (value: unknown, name: string) => typeof value === "string" && value.toLowerCase() === name.toLowerCase();
  const { data } = actor;
  // Repeatable feat benefits don't duplicate their buttons.
  const seen = new Set<string>();
  for (const key of ["dnd5eCustomClasses", "dnd5eCustomSubclasses", "dnd5eHomebrew", "dnd5eCustomFeats"]) {
    const entries = data[key];
    if (!Array.isArray(entries)) continue;
    for (const raw of entries) {
      const { id, name, type, provenance } = rowFields(raw);
      const rules = rowFields(rowFields(raw).data);
      if (typeof id !== "string" || !id.startsWith("campaign-item:") || seen.has(id) || typeof name !== "string" ||
          rowFields(provenance).sourceKind !== "user" || rowFields(provenance).systemId !== actor.systemId ||
          rules.customContentKind !== type || rules.builderSchemaVersion !== "1.0.0") continue;
      let level = 0;
      let rows: unknown;
      if (key === "dnd5eCustomClasses" && type === "class") {
        level = classLevel(actor, name);
        rows = rules.features;
      } else if (key === "dnd5eCustomSubclasses" && type === "subclass" && typeof rules.parentClass === "string") {
        const parent = rules.parentClass;
        level = classLevel(actor, parent);
        const chosen = Object.entries(rowFields(data.subclasses)).find(([key]) => same(key, parent))?.[1] ??
          (same(data.class, parent) ? data.subclass : undefined);
        if ((!same(chosen, id) && !same(chosen, name)) || typeof rules.selectionLevel !== "number" || level < rules.selectionLevel) continue;
        rows = rules.features;
      } else if (key === "dnd5eHomebrew" && type === "species" && same(data.species, name)) {
        rows = rules.traits;
      } else if (type === "feat" && (key === "dnd5eHomebrew" || key === "dnd5eCustomFeats") &&
          Array.isArray(data.feats) && (data.feats.includes(id) || (key === "dnd5eHomebrew" && data.feats.includes(name)))) {
        rows = rules.benefits;
      }
      if (!Array.isArray(rows)) continue;
      seen.add(id);
      rows.forEach((rawRow, index) => {
        const row = rowFields(rawRow);
        if ((type === "class" || type === "subclass") &&
            (typeof row.level !== "number" || !Number.isInteger(row.level) || row.level < 1 || row.level > level)) return;
        const roll = readDndHomebrewRoll(row.roll);
        if (!roll || typeof row.name !== "string" || !row.name.trim()) return;
        result.push({ ...roll, id: "homebrew-" + id + "-" + index + "-" + roll.effect, label: row.name, source: name, sourceId: id });
      });
    }
  }
  return result;
}
