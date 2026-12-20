// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import type { DiceRoll } from "./domain-types.js";

export interface DetectionCheck {
  formula: string;
  sources: string[];
}

export interface DetectionPassive {
  base: number;
  adjustment: number;
  score: number;
  sources: string[];
}

export interface DetectionResult {
  checkedAt: string;
  total: number;
  spent?: "action" | "bonusAction";
  /** A GM-set DC has no fabricated dice or formula. */
  roll?: DetectionCheck & { faces: number[] };
}

/** Sent exclusively to GMs with private sheet and token access. */
export interface DetectionObserver {
  name: string;
  passive: DetectionPassive;
  search?: DetectionResult;
  staleSearch?: boolean;
  noticedBy?: "passive" | "search" | "both";
  clearRays: number;
  sightNotes: string[];
  ownerWouldSee?: boolean;
}

export interface DetectionReview {
  revision: string;
  canRoll: boolean;
  canJudge: boolean;
  /** Only on this piece's visible turn. No other combatants or turn order. */
  turn?: { round: number; actionBlocked?: string; cunningAction?: { blocked?: string } };
  stealth: DetectionCheck;
  perception: DetectionCheck;
  passive: DetectionPassive;
  hide?: DetectionResult;
  search?: DetectionResult;
  dc?: number;
  observers?: DetectionObserver[];
  matches?: { name: string; dc: number; noticedBy: NonNullable<DetectionObserver["noticedBy"]> }[];
  remainingObservers?: number;
}

export type DetectionCommand =
  | { action: "hide"; revision: string; spend?: "action" | "bonusAction" }
  | { action: "search"; revision: string; spend?: "action" }
  | { action: "endHide" | "endSearch"; revision: string }
  | { action: "setDc"; dc: number; revision: string };

/** One live record per piece on this host. Never included in portable archives. */
export interface StoredDetection {
  id: string;
  campaignId: string;
  sceneId: string;
  tokenId: string;
  actorId: string;
  binding: string;
  createdAt: string;
  updatedAt: string;
  hide?: DetectionResult & Pick<DiceRoll, "fairness">;
  search?: DetectionResult & Pick<DiceRoll, "fairness">;
}

const text = { type: "string" } as const;
const flag = { type: "boolean" } as const;
const score = { type: "number" } as const;
const labels = { type: "array", items: text } as const;
const check = { type: "object", required: ["formula", "sources"], properties: { formula: text, sources: labels } } as const;
const passive = {
  type: "object", required: ["base", "adjustment", "score", "sources"],
  properties: { base: score, adjustment: score, score, sources: labels },
} as const;
const checked = {
  type: "object", required: ["checkedAt", "total"],
  properties: {
    checkedAt: text, total: score, spent: { ...text, enum: ["action", "bonusAction"] },
    roll: { type: "object", required: ["formula", "sources", "faces"], properties: { ...check.properties, faces: { type: "array", items: score } } },
  },
} as const;

export const detectionSchemas = {
  DetectionCommand: {
    oneOf: [
      {
        type: "object", additionalProperties: false, required: ["action", "revision"],
        properties: { action: { ...text, enum: ["endHide", "endSearch"] }, revision: text },
      },
      {
        type: "object", additionalProperties: false, required: ["action", "revision"],
        properties: { action: { ...text, enum: ["hide"] }, revision: text, spend: { ...text, enum: ["action", "bonusAction"] } },
      },
      {
        type: "object", additionalProperties: false, required: ["action", "revision"],
        properties: { action: { ...text, enum: ["search"] }, revision: text, spend: { ...text, enum: ["action"] } },
      },
      {
        type: "object", additionalProperties: false, required: ["action", "revision", "dc"],
        properties: { action: { ...text, enum: ["setDc"] }, revision: text, dc: { type: "integer", minimum: 1, maximum: 40 } },
      },
    ],
  },
  DetectionReview: {
    type: "object", required: ["revision", "canRoll", "canJudge", "stealth", "perception", "passive"],
    properties: {
      revision: text, canRoll: flag, canJudge: flag, stealth: check, perception: check, passive, hide: checked, search: checked,
      dc: score, remainingObservers: { type: "integer", minimum: 0 },
      turn: {
        type: "object", required: ["round"], properties: {
          round: { type: "integer" }, actionBlocked: text,
          cunningAction: { type: "object", properties: { blocked: text } },
        },
      },
      matches: {
        type: "array", items: {
          type: "object", required: ["name", "dc", "noticedBy"],
          properties: { name: text, dc: score, noticedBy: { ...text, enum: ["passive", "search", "both"] } },
        },
      },
      observers: {
        type: "array", items: {
          type: "object", required: ["name", "passive", "clearRays", "sightNotes"],
          properties: {
            name: text, passive, search: checked, staleSearch: flag, noticedBy: { ...text, enum: ["passive", "search", "both"] },
            clearRays: { type: "integer", minimum: 0, maximum: 5 }, sightNotes: labels, ownerWouldSee: flag,
          },
        },
      },
    },
  },
} as const;
