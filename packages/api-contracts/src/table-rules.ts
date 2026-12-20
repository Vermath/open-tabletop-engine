// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import type { ID, Timestamps } from "./domain-types.js";
import type { TableSound } from "./audio-cue.js";

export const tableRuleSounds = ["bell", "horn", "thunder", "shimmer"] as const satisfies readonly TableSound[];
export const tableRuleLimit = 24;
export const tableRuleHistoryLimit = 40;

export type TableRuleTrigger =
  | { kind: "manual" }
  | { kind: "scene"; sceneId: ID }
  | { kind: "area"; sceneId: ID; tileId: ID }
  | { kind: "door"; sceneId: ID; wallId: ID }
  | { kind: "round"; round: number }
  | { kind: "clock"; clockId: ID };

/** Only explicit literals and references. No interpolation, code or external URLs. */
export interface TableRuleEffects {
  notice?: string;
  narration?: string;
  clockId?: ID;
  sound?: typeof tableRuleSounds[number];
}

export interface TableRuleDraft {
  name: string;
  trigger: TableRuleTrigger;
  mode: "review" | "automatic";
  repeat: boolean;
  effects: TableRuleEffects;
}

export interface TableRulePreview {
  when: string;
  shared: string[];
  /** Any change in the rule or a linked definition requires a new preview. */
  key: string;
  problem?: string;
}

export interface TableRule extends TableRuleDraft {
  id: ID;
  armed: boolean;
  preview: TableRulePreview;
}

export interface TableRulePrompt {
  id: ID;
  ruleId: ID;
  occurredAt: string;
  reason: string;
  problem?: string;
}

export interface TableRuleEvent {
  id: ID;
  ruleId: ID;
  name: string;
  reason: string;
  status: "ran" | "dismissed" | "blocked";
  at: string;
  detail: string;
  notice?: string;
}

export interface TableRules {
  campaignId: ID;
  updatedAt: string | null;
  paused: boolean;
  rules: TableRule[];
  pending: TableRulePrompt[];
  history: TableRuleEvent[];
}

export type TableRuleAction =
  | { action: "create"; rule: TableRuleDraft }
  | { action: "edit"; id: ID; rule: TableRuleDraft }
  | { action: "delete" | "disarm"; id: ID }
  | { action: "arm" | "run"; id: ID; previewKey: string }
  | { action: "approve" | "dismiss"; promptId: ID }
  | { action: "pause"; paused: boolean };

export type TableRuleCommand = TableRuleAction & { expectedUserId: ID; expectedUpdatedAt: string | null };

/** Only the disabled definitions travel in archives. Authorizations and history are local. */
export interface StoredTableRule extends TableRuleDraft {
  id: ID;
  authorization?: { userId: ID; memberId: ID; previewKey: string };
}

export interface StoredTableRulePrompt extends TableRulePrompt {
  sourceId: ID;
  sourceRevision?: string;
}

export interface StoredTableRules extends Timestamps {
  id: ID;
  campaignId: ID;
  paused: boolean;
  rules: StoredTableRule[];
  pending: StoredTableRulePrompt[];
  history: TableRuleEvent[];
  receipts: Array<{ keyHash: string; inputHash: string }>;
}

const date = { type: "string", format: "date-time" };
const nullableDate = { anyOf: [date, { type: "null" }] };
const text = (maxLength: number) => ({ type: "string", minLength: 1, maxLength });
const id = text(160);
const flag = { type: "boolean" };
const choice = (...values: string[]) => ({ type: "string", enum: values });
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: "object", additionalProperties: false, properties, required });
const array = (items: unknown, maxItems: number) => ({ type: "array", items, maxItems });
const draft = {
  name: text(80), mode: choice("review", "automatic"), repeat: flag,
  trigger: { oneOf: [
    object({ kind: choice("manual") }),
    object({ kind: choice("scene"), sceneId: id }),
    object({ kind: choice("area"), sceneId: id, tileId: id }),
    object({ kind: choice("door"), sceneId: id, wallId: id }),
    object({ kind: choice("round"), round: { type: "integer", minimum: 1, maximum: 999 } }),
    object({ kind: choice("clock"), clockId: id }),
  ] },
  effects: { ...object({ notice: text(600), narration: text(600), clockId: id, sound: choice(...tableRuleSounds) }, []), minProperties: 1 },
};
const revision = { expectedUserId: id, expectedUpdatedAt: nullableDate };
const command = (fields: Record<string, unknown>) => object({ ...revision, ...fields });

export const tableRuleSchemas = {
  TableRuleCommand: {
    description: "Save a disabled definition, then arm its exact preview. Use the latest rules revision, or null for a new board.",
    oneOf: [
      command({ action: choice("create"), rule: object(draft) }),
      command({ action: choice("edit"), id, rule: object(draft) }),
      command({ action: choice("delete", "disarm"), id }),
      command({ action: choice("arm", "run"), id, previewKey: id }),
      command({ action: choice("approve", "dismiss"), promptId: id }),
      command({ action: choice("pause"), paused: flag }),
    ],
  },
  TableRules: object({
    campaignId: id, updatedAt: nullableDate, paused: flag,
    rules: array(object({ id, ...draft, armed: flag,
      preview: object({ when: text(1000), shared: array(text(1000), 3), key: id, problem: text(1000) }, ["when", "shared", "key"]),
    }), tableRuleLimit),
    pending: array(object({ id, ruleId: id, occurredAt: date, reason: text(1000), problem: text(1000) },
      ["id", "ruleId", "occurredAt", "reason"]), tableRuleLimit),
    history: array(object({ id, ruleId: id, name: text(80), reason: text(1000), status: choice("ran", "dismissed", "blocked"),
      at: date, detail: text(3000), notice: text(600) }, ["id", "ruleId", "name", "reason", "status", "at", "detail"]), tableRuleHistoryLimit),
  }),
};
