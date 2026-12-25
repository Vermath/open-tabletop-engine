// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import {
  gameRuleEvents, ruleAmountPattern, ruleDefenses, ruleDurations, ruleLimits, ruleMaxSteps, ruleMaxTests, ruleRollKinds,
  type GameRuleTrigger, type RuleBinding, type RuleProgram, type RuleRollReceipt, type StoredRuleUse,
} from "./rule-program.js";
export * from "./rule-program.js";
export * from "./dnd-table-rules.js";
import type { Combatant, ID, Timestamps } from "./domain-types.js";
import type { TableSound } from "./audio-cue.js";

export const tableRuleSounds = ["bell", "horn", "thunder", "shimmer"] as const satisfies readonly TableSound[];
export const tableRuleLimit = 24;
export const tableRuleHistoryLimit = 40;

export type TableRuleTrigger =
  | GameRuleTrigger
  | { kind: "manual" }
  | { kind: "scene"; sceneId: ID }
  | { kind: "area"; sceneId: ID; tileId: ID }
  | { kind: "door"; sceneId: ID; wallId: ID }
  | { kind: "round"; round: number }
  | { kind: "clock"; clockId: ID };

/** Only explicit literals and references. No interpolation, code or external URLs. */
export interface TableRuleEffects {
  game?: RuleProgram;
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
  /** Intended sheet changes, visible only to permitted GMs. */
  mechanics?: string[];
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
  recipients?: string[];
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
  changes?: string[];
  rolls?: RuleRollReceipt[];
  reversal?: { next: "undo" | "replay"; problem?: string };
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
  | { action: "undo" | "replay"; eventId: ID }
  | { action: "pause"; paused: boolean };

export type TableRuleCommand = TableRuleAction & { expectedUserId: ID; expectedUpdatedAt: string | null };

/** Only the disabled definitions travel in archives. Authorizations and history are local. */
export interface StoredTableRule extends TableRuleDraft {
  id: ID;
  authorization?: { userId: ID; memberId: ID; previewKey: string; uses?: StoredRuleUse[] };
}

export interface StoredTableRulePrompt extends TableRulePrompt {
  sourceId: ID;
  sourceRevision?: string;
  binding?: RuleBinding;
  /** Opaque comparison against the involved sheets, equipment and turn. */
  gameRevision?: string;
}

export interface RuleRevisionPoint {
  actors: Array<{ actorId: string; updatedAt: string }>;
  combat?: { id: string; updatedAt: string };
}

export interface StoredRuleReversal {
  /** Revision of each modified root immediately before the most recent direction was applied. */
  returnPoint?: RuleRevisionPoint;
  /** Current versions of all participants, including a source or target that only supplied a condition. */
  expected?: RuleRevisionPoint;
  mutationId?: string;
  next: "undo" | "replay";
  revision: string;
  binding: RuleBinding;
  /** Only roots changed by this transaction. Missing keys mean deletion. */
  actors: Array<{ actorId: string; before: Record<string, unknown>; after: Record<string, unknown> }>;
  combat?: { id: string; before: Combatant[]; after: Combatant[] };
}

export interface StoredTableRuleEvent extends Omit<TableRuleEvent, "reversal"> {
  game?: boolean;
  reversal?: StoredRuleReversal;
}

export interface StoredTableRules extends Timestamps {
  id: ID;
  campaignId: ID;
  paused: boolean;
  rules: StoredTableRule[];
  pending: StoredTableRulePrompt[];
  history: StoredTableRuleEvent[];
  receipts: Array<{ keyHash: string; inputHash: string }>;
  /** Once-per-turn limits of triggers written into characters' own features. */
  featureUses?: Record<string, StoredRuleUse[]>;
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
const bounded = (minimum: number, maximum: number) => ({ type: "integer", minimum, maximum });
const name = { ...text(64), pattern: "^[a-zA-Z][a-zA-Z0-9_ -]{0,63}$" };
const amount = { ...text(16), pattern: ruleAmountPattern };
const until = choice(...ruleDurations);
const gameTrigger = object({ kind: choice("game"), event: choice(...gameRuleEvents), actorId: id, itemId: id, rollId: id }, ["kind", "event"]);
const tests = { oneOf: [
  object({ kind: choice("defense"), defense: choice(...ruleDefenses), damageType: name, negate: flag }),
  object({ kind: choice("condition"), condition: name, negate: flag }),
  object({ kind: choice("hp"), atMostPercent: bounded(0, 100) }),
  object({ kind: choice("resource"), resource: name, atLeast: bounded(0, 999) }),
  object({ kind: choice("area"), sceneId: id, tileId: id, negate: flag }),
] };
const steps = { oneOf: [
  object({ kind: choice("damage"), amount, damageType: name }),
  object({ kind: choice("heal", "temporaryHp"), amount }),
  object({ kind: choice("speed"), delta: { oneOf: [bounded(-120, -1), bounded(1, 120)] }, until }),
  object({ kind: choice("resource"), resource: name, delta: { oneOf: [bounded(-999, -1), bounded(1, 999)] } }),
  object({ kind: choice("condition"), condition: name, until }),
  object({ kind: choice("resistance"), damageType: name, until }),
  object({ kind: choice("advantage", "disadvantage"), roll: choice(...ruleRollKinds), until }),
] };
const programFields = {
  limit: choice(...ruleLimits), predicates: array(tests, ruleMaxTests), steps: { ...array(steps, ruleMaxSteps), minItems: 1 },
  cost: { oneOf: [object({ kind: choice("reaction") }), object({ kind: choice("resource"), resource: name, amount: bounded(1, 999) })] },
};
const programKeys = ["target", "limit", "predicates", "steps"];
const program = { oneOf: [
  object({ ...programFields, target: choice("source", "target", "targets") }, programKeys),
  object({ ...programFields, target: choice("actor"), actorId: id }, [...programKeys, "actorId"]),
] };
const draft = {
  name: text(80), mode: choice("review", "automatic"), repeat: flag,
  trigger: { oneOf: [
    gameTrigger,
    object({ kind: choice("manual") }),
    object({ kind: choice("scene"), sceneId: id }),
    object({ kind: choice("area"), sceneId: id, tileId: id }),
    object({ kind: choice("door"), sceneId: id, wallId: id }),
    object({ kind: choice("round"), round: { type: "integer", minimum: 1, maximum: 999 } }),
    object({ kind: choice("clock"), clockId: id }),
  ] },
  effects: { ...object({ game: program, notice: text(600), narration: text(600), clockId: id, sound: choice(...tableRuleSounds) }, []), minProperties: 1 },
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
      command({ action: choice("undo", "replay"), eventId: id }),
    ],
  },
  TableRules: object({
    campaignId: id, updatedAt: nullableDate, paused: flag,
    rules: array(object({ id, ...draft, armed: flag,
      preview: object({ when: text(1000), shared: array(text(1000), 3), mechanics: array(text(1000), 20), key: id, problem: text(1000) }, ["when", "shared", "key"]),
    }), tableRuleLimit),
    pending: array(object({ id, ruleId: id, occurredAt: date, reason: text(1000), recipients: array(text(160), 24), problem: text(1000) },
      ["id", "ruleId", "occurredAt", "reason"]), tableRuleLimit),
    history: array(object({ id, ruleId: id, name: text(80), reason: text(1000), status: choice("ran", "dismissed", "blocked"),
      at: date, detail: text(3000), notice: text(600),
      changes: array(text(1000), 240),
      rolls: array(object({ label: text(300), formula: text(200), total: { type: "number" }, faces: array({ type: "integer" }, 100) }), 240),
      reversal: object({ next: choice("undo", "replay"), problem: text(1000) }, ["next"]) }, ["id", "ruleId", "name", "reason", "status", "at", "detail"]), tableRuleHistoryLimit),
  }),
};
