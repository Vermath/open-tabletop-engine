import type { DiceReview, ID } from "./domain-types.js";
export type { DiceReview } from "./domain-types.js";

export interface DiceReroll {
  id: ID;
  at: string;
  userId: ID;
  actorName: string;
  label: string;
  before: number;
  after: number;
}

export type FairnessOverrideKind = "sheet" | "item" | "calculation" | "health" | "save" | "recharge" | "cover" | "spell-ruling" | "undo" | "rejected";

/** A result someone set, changed or withdrew by hand. */
export interface FairnessOverride {
  id: ID;
  at: string;
  userId?: ID;
  kind: FairnessOverrideKind;
  subject: string;
  detail?: string;
}

/** Private to GMs. Player names travel separately, so a renamed player stays recognizable. */
export interface DiceFairnessReport {
  reviews: DiceReview[];
  rerolls: DiceReroll[];
  overrides: FairnessOverride[];
  people: Record<ID, string>;
}

const text = { type: "string" } as const;
const count = { type: "integer", minimum: 0 } as const;
const number = { type: "number" } as const;

export const diceFairnessSchemas = {
  DiceReview: {
    type: "object", required: ["id", "campaignId", "actorId", "actorName", "purpose", "status", "reviewCount", "reviews", "createdAt", "updatedAt"],
    properties: {
      id: text, campaignId: text, actorId: text, actorName: text, createdAt: text, updatedAt: text, closedByUserId: text,
      purpose: { ...text, enum: ["action", "damage", "rest", "advancement", "area-spell", "opportunity"] },
      status: { ...text, enum: ["held", "used", "released"] }, reviewCount: count, returned: count,
      reviews: {
        type: "array", items: {
          type: "object", required: ["at", "userId", "label", "rolls"],
          properties: {
            at: text, userId: text, label: text,
            rolls: { type: "array", items: { type: "object", required: ["formula", "total"], properties: { formula: text, total: number } } },
          },
        },
      },
    },
  },
  DiceFairnessReport: {
    type: "object", required: ["reviews", "rerolls", "overrides", "people"],
    properties: {
      reviews: { type: "array", items: { $ref: "#/components/schemas/DiceReview" } },
      rerolls: {
        type: "array", items: {
          type: "object", required: ["id", "at", "userId", "actorName", "label", "before", "after"],
          properties: { id: text, at: text, userId: text, actorName: text, label: text, before: number, after: number },
        },
      },
      overrides: {
        type: "array", items: {
          type: "object", required: ["id", "at", "kind", "subject"],
          properties: {
            id: text, at: text, userId: text, subject: text, detail: text,
            kind: { ...text, enum: ["sheet", "item", "calculation", "health", "save", "recharge", "cover", "spell-ruling", "undo", "rejected"] },
          },
        },
      },
      people: { type: "object", additionalProperties: text },
    },
  },
} as const;
