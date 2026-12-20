import {
  gameRuleTriggerProblem, ruleProgramProblem, tableRuleLimit, tableRuleSounds,
  type GameRuleTrigger, type RuleProgram,
} from "@open-tabletop/api-contracts/table-rules";
import type { StoredTableRules, TableRuleCommand, TableRuleDraft, TableRuleEffects, TableRuleTrigger } from "@open-tabletop/core";
import { createHash } from "node:crypto";

export class TableRuleError extends Error {
  constructor(message: string, readonly status: 400 | 403 | 409 = 400) { super(message); }
}

export function ruleConflict(message = "Table rules changed. Review the latest version before continuing."): never {
  throw new TableRuleError(message, 409);
}

function invalid(message: string): never {
  throw new TableRuleError(message);
}

export function ruleDigest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function record(value: unknown, keys: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !keys.includes(key))) {
    invalid("Use the listed table rule fields only.");
  }
}

function label(value: unknown, max = 160) {
  if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) {
    invalid("Use non-empty text up to " + max + " characters.");
  }
  return value.trim();
}

function flag(value: unknown) {
  if (typeof value !== "boolean") invalid("Choose whether to enable this setting.");
  return value;
}

function revision(value: unknown) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)) || value.length > 40) invalid("Supply the current revision.");
  return value;
}

function trigger(value: unknown): TableRuleTrigger {
  record(value, ["kind", "sceneId", "clockId", "wallId", "tileId", "round", "event", "actorId", "itemId", "rollId"]);
  const { kind } = value;
  switch (kind) {
    case "game": {
      const problem = gameRuleTriggerProblem(value);
      if (problem) invalid(problem);
      return structuredClone(value) as unknown as GameRuleTrigger;
    }
    case "manual":
      record(value, ["kind"]);
      return { kind };
    case "scene":
      record(value, ["kind", "sceneId"]);
      return { kind, sceneId: label(value.sceneId) };
    case "area":
      record(value, ["kind", "sceneId", "tileId"]);
      return { kind, sceneId: label(value.sceneId), tileId: label(value.tileId) };
    case "door":
      record(value, ["kind", "sceneId", "wallId"]);
      return { kind, sceneId: label(value.sceneId), wallId: label(value.wallId) };
    case "clock":
      record(value, ["kind", "clockId"]);
      return { kind, clockId: label(value.clockId) };
    case "round":
      record(value, ["kind", "round"]);
      if (typeof value.round !== "number" || !Number.isInteger(value.round) || value.round < 1 || value.round > 999) {
        invalid("Choose a round from 1 through 999.");
      }
      return { kind, round: value.round };
    default:
      invalid("Choose a trigger.");
  }
}

function definition(value: unknown): TableRuleDraft {
  record(value, ["name", "mode", "repeat", "trigger", "effects"]);
  const { effects, mode } = value;
  const when = trigger(value.trigger);
  if (mode !== "review" && mode !== "automatic") invalid("Choose a review mode.");
  if (mode === "automatic" && when.kind === "manual") invalid("Manual rules run only on your command.");
  record(effects, ["notice", "narration", "clockId", "sound", "game"]);
  const result: TableRuleEffects = {};
  if (effects.game !== undefined) {
    const problem = ruleProgramProblem(effects.game);
    if (problem) invalid(problem);
    const program = structuredClone(effects.game) as RuleProgram;
    const hasActor = when.kind === "game" || when.kind === "area";
    if (!hasActor && program.target !== "actor") invalid("Choose a fixed character for this trigger.");
    if (!hasActor && (program.cost || program.steps.some((step) => "until" in step && step.until === "sourceStart"))) {
      invalid("This trigger has no acting character to pay a cost or anchor a duration.");
    }
    result.game = program;
  }
  if (effects.notice !== undefined) result.notice = label(effects.notice, 600);
  if (effects.narration !== undefined) {
    result.narration = label(effects.narration, 600);
    if (result.narration.startsWith("/")) invalid("Write plain narration without a slash command.");
  }
  if (effects.clockId !== undefined) {
    result.clockId = label(effects.clockId);
    if (when.kind === "clock" && when.clockId === result.clockId) invalid("Choose a different clock to advance.");
  }
  if (effects.sound !== undefined) {
    const sound = tableRuleSounds.find((option) => option === effects.sound);
    if (!sound) invalid("Choose a built-in sound.");
    result.sound = sound;
  }
  if (!Object.keys(result).length) invalid("Choose at least one result.");
  return { name: label(value.name, 80), trigger: when, mode, repeat: flag(value.repeat), effects: result };
}

export function ruleCommand(value: unknown): TableRuleCommand {
  const keys = ["expectedUserId", "expectedUpdatedAt", "action"];
  record(value, [...keys, "rule", "id", "previewKey", "paused", "promptId", "eventId"]);
  const { action } = value;
  const base = { expectedUserId: label(value.expectedUserId), expectedUpdatedAt: value.expectedUpdatedAt === null ? null : revision(value.expectedUpdatedAt) };
  switch (action) {
    case "create":
      record(value, [...keys, "rule"]);
      return { ...base, action, rule: definition(value.rule) };
    case "edit":
      record(value, [...keys, "id", "rule"]);
      return { ...base, action, id: label(value.id), rule: definition(value.rule) };
    case "delete": case "disarm":
      record(value, [...keys, "id"]);
      return { ...base, action, id: label(value.id) };
    case "arm": case "run":
      record(value, [...keys, "id", "previewKey"]);
      return { ...base, action, id: label(value.id), previewKey: label(value.previewKey) };
    case "approve": case "dismiss":
      record(value, [...keys, "promptId"]);
      return { ...base, action, promptId: label(value.promptId) };
    case "undo": case "replay":
      record(value, [...keys, "eventId"]);
      return { ...base, action, eventId: label(value.eventId) };
    case "pause":
      record(value, [...keys, "paused"]);
      return { ...base, action, paused: flag(value.paused) };
    default:
      invalid("Choose an action for these table rules.");
  }
}

/** A campaign archive can carry inert drafts. Never restore an executor, retry key or pending action. */
export function validArchivedTableRules(value: unknown): boolean {
  try {
    record(value, ["id", "campaignId", "createdAt", "updatedAt", "paused", "rules", "pending", "history", "receipts"]);
    label(value.id);
    label(value.campaignId);
    revision(value.createdAt);
    revision(value.updatedAt);
    if (value.paused !== true || ![value.pending, value.history, value.receipts].every((list) => Array.isArray(list) && !list.length)) return false;
    if (!Array.isArray(value.rules) || value.rules.length > tableRuleLimit) return false;
    const ids = new Set<string>();
    for (const row of value.rules) {
      record(row, ["id", "name", "mode", "repeat", "trigger", "effects"]);
      const { id, ...rule } = row;
      if (label(id) !== id || ids.has(id)) return false;
      ids.add(id);
      definition(rule);
    }
    return true;
  } catch { return false; }
}

export function remapRuleReferences(row: StoredTableRules, ids: ReadonlyMap<string, string>,
  linkedItem: (trigger: GameRuleTrigger) => string | undefined): StoredTableRules["rules"] {
  const remap = (id: string) => ids.get(id) ?? id;
  return row.rules.map(({ id, ...fields }) => {
    const draft = definition(fields);
    const { trigger, effects } = draft;
    if ("sceneId" in trigger) trigger.sceneId = remap(trigger.sceneId);
    if (trigger.kind === "clock") trigger.clockId = remap(trigger.clockId);
    if (trigger.kind === "game") {
      const itemId = trigger.rollId && linkedItem(trigger);
      if (itemId && trigger.rollId) trigger.rollId = trigger.rollId.replace("-" + itemId + "-", () => "-" + remap(itemId) + "-");
      if (trigger.actorId) trigger.actorId = remap(trigger.actorId);
      if (trigger.itemId) trigger.itemId = remap(trigger.itemId);
    }
    if (effects.clockId) effects.clockId = remap(effects.clockId);
    if (effects.game?.actorId) effects.game.actorId = remap(effects.game.actorId);
    for (const test of effects.game?.predicates ?? []) if (test.kind === "area") test.sceneId = remap(test.sceneId);
    return { id, ...draft };
  });
}
