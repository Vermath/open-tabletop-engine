import { tableRuleHistoryLimit, tableRuleLimit, type RuleBinding, type StoredTableRuleEvent } from "@open-tabletop/api-contracts/table-rules";
import { canManageGameRules, characterRule, findRuleActor, gamePlan, gameRevision } from "./table-rule-characters.js";
import { prepareRuleBatch } from "./table-rule-effects.js";
import { applyRuleChanges, planRuleReversal, reverseRuleEvent } from "./table-rule-history.js";
import {
  createEvent, createId, createTimestamped, nowIso, type CampaignMember, type EngineEvent,
  type StoredTableRule, type StoredTableRulePrompt, type StoredTableRules, type TableRuleCommand, type TableRuleEvent,
} from "@open-tabletop/core";
import { planAudioCue } from "./audio-cue-plan.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { appendServerAuditLog } from "./server-audit.js";
import type { StateStore } from "./store.js";
import { authorizedRule, promptStillApplies, rulePreview } from "./table-rules-preview.js";
import { ruleConflict, TableRuleError } from "./table-rules-validation.js";
import { applyTableToolsCommand } from "./table-tools.js";

export interface RuleRuntime {
  store: StateStore;
  broadcast(event: EngineEvent): void;
}

export function suspended(store: StateStore, campaignId: string) {
  return Boolean(store.state.tableTools.find((row) => row.campaignId === campaignId)?.pauseRequestedAt
    || store.state.campaigns.find((row) => row.id === campaignId)?.archivedAt);
}

export function recordRuleEvent(board: StoredTableRules, rule: StoredTableRule, reason: string, status: TableRuleEvent["status"], detail: string, game?: Pick<StoredTableRuleEvent, "changes" | "rolls" | "reversal">) {
  board.history.unshift({
    id: createId("rule_event"), at: nowIso(), ruleId: rule.id, name: rule.name, reason, status, detail,
    ...(status === "ran" && rule.effects.notice && { notice: rule.effects.notice }),
    ...(characterRule(rule) && { game: true }), ...game,
  });
  board.history = boundedHistory(board.history);
}

/** Undo data is kept for the newest ten actions. One action can set off a feature on everyone it
 * reached, and undoing it needs all of them, so an action's effects are kept or dropped together. */
function boundedHistory(history: StoredTableRuleEvent[]): StoredTableRuleEvent[] {
  const group = (row: StoredTableRuleEvent) => row.reversal?.mutationId ?? row.id;
  const sizes = new Map<string, number>();
  for (const row of history) sizes.set(group(row), (sizes.get(group(row)) ?? 0) + 1);
  const kept = new Set<string>();
  let rows = 0;
  for (const [id, size] of sizes) {
    rows += size;
    if (kept.size === 10 || (kept.size && rows > tableRuleHistoryLimit * 3)) break;
    kept.add(id);
  }
  return history.flatMap((row, index) => {
    if (row.reversal && kept.has(group(row))) return [row];
    if (index >= tableRuleHistoryLimit) return [];
    const { reversal: _dropped, ...entry } = row;
    return [entry];
  });
}

/** Check every linked definition and permission before committing any part of the batch. */
function run(runtime: RuleRuntime, board: StoredTableRules, rule: StoredTableRule, reason: string,
  reviewer?: CampaignMember, binding: RuleBinding = { targetActorIds: [] }, sourceId?: string): string | undefined {
  const { store, broadcast } = runtime;
  const { state } = store;
  const { campaignId } = board;
  const access = authorizedRule(store, campaignId, rule);
  if (!access) return "The GM who armed the rule is no longer authorized.";
  if (access.preview.problem) return access.preview.problem;
  const operator = reviewer ?? access.member;
  const preview = reviewer ? rulePreview(store, reviewer, rule) : access.preview;
  if (preview.problem) return preview.problem;
  const userId = operator.userId;
  const { sound, narration, clockId } = rule.effects;
  const audio = sound && planAudioCue({
    mode: "play", layers: [{ sound, volume: 0.5 }],
    expectedPlaying: state.audioTracks.filter((track) => track.campaignId === campaignId && track.playing)
      .map((track) => ({ trackId: track.id, expectedUpdatedAt: track.updatedAt })),
  }, campaignId, userId, state.audioTracks, state.assets);
  if (audio && "error" in audio) return audio.error;
  let batch: ReturnType<typeof prepareRuleBatch>;
  let reversal: ReturnType<typeof planRuleReversal>;
  if (rule.effects.game) {
    try {
      batch = prepareRuleBatch(store, campaignId, rule, binding);
      if (batch) reversal = planRuleReversal(store, campaignId, binding, batch, rule.trigger.kind === "game" ? sourceId : undefined);
    } catch (error) {
      return (error instanceof Error ? error.message : "Review character effects before running this rule.").slice(0, 1000);
    }
  }
  if (clockId) {
    const clock = state.tableClocks.find((row) => row.id === clockId && row.campaignId === campaignId);
    if (!clock || clock.filled >= clock.segments) return "Progress clock unavailable or full.";
    applyTableToolsCommand(state, operator, {
      action: "clock.set", id: clockId, expectedUpdatedAt: clock.updatedAt, filled: clock.filled + 1,
    });
    broadcast(createEvent({ campaignId, type: "tableTools.updated", payload: {} }));
  }
  if (narration) {
    // No trigger label, source token, private note or rule identity crosses into public chat.
    const message = createTimestamped("msg", {
      campaignId, userId, type: "system" as const, visibility: "public" as const, body: narration, recipientUserIds: [],
    });
    state.chat.push(message);
    broadcast(createEvent({ campaignId, type: "chat.message.created", actorUserId: userId, targetId: message.id, payload: message }));
  }
  if (audio) {
    for (const track of audio.changes) {
      const index = state.audioTracks.findIndex((row) => row.campaignId === campaignId && row.id === track.id);
      if (index >= 0) state.audioTracks[index] = track;
      else state.audioTracks.push(track);
      broadcast(createEvent({ campaignId, type: "audio.updated", actorUserId: userId, targetId: track.id, payload: track }));
    }
  }
  if (reversal) applyRuleChanges(runtime, campaignId, reversal, "after");
  if (batch && rule.authorization) rule.authorization.uses = batch.uses;
  const detail = [reviewer ? "GM confirmed" : "Ran automatically", ...preview.shared].join(" · ");
  recordRuleEvent(board, rule, reason, "ran", detail, batch && {
    ...(batch.changes.length && { changes: batch.changes }), ...(batch.rolls.length && { rolls: batch.rolls }), ...(reversal && { reversal }),
  });
  if (!rule.repeat) delete rule.authorization;
  appendServerAuditLog(store, userId, {
    campaignId, action: "tableRule.executed", targetType: "table_rule", targetId: rule.id,
    after: { mode: rule.mode, narrated: !!narration, advanced: !!clockId, sound: !!sound, ...(batch && { characters: batch.actors.length, rolls: batch.rolls.length }) },
  });
  return undefined;
}

function dismiss(board: StoredTableRules, rule: StoredTableRule, prompt: StoredTableRulePrompt, detail: string) {
  board.pending = board.pending.filter((item) => item.id !== prompt.id);
  recordRuleEvent(board, rule, prompt.reason, "dismissed", detail);
}

/** Run a command's automatic effects in event order, then decide which
 * reviews are still eligible and bind them to that final state. Older
 * prompts retain their original revision guard. */
export function deliverRuleTriggers(runtime: RuleRuntime, board: StoredTableRules, prompts: StoredTableRulePrompt[]) {
  if (!prompts.length) return false;
  const definitions = new Map(board.rules.map((rule) => [rule.id, rule]));
  let changed = false;
  for (const mode of ["automatic", "review"] as const) {
    for (const prompt of prompts) {
      const rule = definitions.get(prompt.ruleId);
      if (rule?.authorization && rule.mode === mode && receiveTrigger(runtime, board, rule, prompt)) changed = true;
    }
  }
  if (changed) saveRules(runtime, board);
  return changed;
}

function receiveTrigger(runtime: RuleRuntime, board: StoredTableRules, rule: StoredTableRule, prompt: StoredTableRulePrompt) {
  const waiting = board.pending.find((item) => item.ruleId === rule.id);
  if (waiting && promptStillApplies(runtime.store, board.campaignId, rule, waiting)) return false;
  const access = authorizedRule(runtime.store, board.campaignId, rule);
  let problem = access ? access.preview.problem : "The GM who armed the rule is no longer authorized.";
  if (!problem && characterRule(rule)) {
    const binding = prompt.binding ?? { targetActorIds: [] };
    try {
      const context = gamePlan(runtime.store, board.campaignId, rule, binding);
      if (context?.plan.status === "skip") return false;
      if (context?.plan.status === "blocked") problem = context.plan.reason;
      else {
        const recipients = context?.plan.status === "ready" ? context.plan.recipients : [];
        prompt.binding = binding;
        if (recipients.length) prompt.recipients = recipients.map((id) =>
          findRuleActor(runtime.store, board.campaignId, id)?.name.slice(0, 160) || "Character");
        prompt.gameRevision = gameRevision(runtime.store, board.campaignId, binding, recipients);
      }
    } catch { problem = "Review the characters, active effects and resources for this rule."; }
  }
  if (waiting) dismiss(board, rule, waiting, "Replaced by a newer trigger");
  if (!problem) {
    if (rule.mode === "review") board.pending.unshift(prompt);
    else problem = run(runtime, board, rule, prompt.reason, undefined, prompt.binding, prompt.sourceId);
  }
  if (problem) {
    recordRuleEvent(board, rule, prompt.reason, "blocked", problem);
    delete rule.authorization;
  }
  return true;
}

export function saveRules({ store, broadcast }: RuleRuntime, board: StoredTableRules) {
  const index = store.state.tableRules.findIndex((row) => row.campaignId === board.campaignId);
  board.updatedAt = nextRevisionTimestamp(board.updatedAt);
  if (index < 0) store.state.tableRules.push(board);
  else store.state.tableRules[index] = board;
  store.save();
  // Send only an invalidation. Recompute previews for each authorized viewer.
  broadcast(createEvent({ campaignId: board.campaignId, type: "tableRules.updated", payload: { refreshRequired: true } }));
}

export function updateRules(runtime: RuleRuntime, member: CampaignMember, command: TableRuleCommand,
  previous: StoredTableRules | undefined, receipt: StoredTableRules["receipts"][number]) {
  const { store } = runtime;
  const { campaignId, userId } = member;
  if ((previous?.updatedAt ?? null) !== command.expectedUpdatedAt) ruleConflict();
  const board: StoredTableRules = previous ? structuredClone(previous) : createTimestamped("rules", {
    campaignId, paused: false, rules: [], pending: [], history: [], receipts: [],
  });
  function checkCharacterAccess(rule: Parameters<typeof characterRule>[0]) {
    if (characterRule(rule) && !canManageGameRules(store, member)) {
      throw new TableRuleError("You need private character, editing and dice permissions to manage this rule.", 403);
    }
  }
  if ("rule" in command) checkCharacterAccess(command.rule);
  const find = (id: string) => {
    const rule = board.rules.find((entry) => entry.id === id) ?? ruleConflict();
    checkCharacterAccess(rule);
    return rule;
  };
  const requireLive = () => {
    if (board.paused || suspended(store, campaignId)) ruleConflict("Resume the table and rules before running an action.");
  };
  switch (command.action) {
    case "undo": case "replay":
      requireLive();
      reverseRuleEvent(runtime, member, board, command.eventId, command.action);
      break;
    case "pause":
      board.paused = command.paused;
      break;
    case "create":
      if (board.rules.length >= tableRuleLimit) throw new TableRuleError("Keep at most " + tableRuleLimit + " table rules.");
      board.rules.unshift({ id: createId("rule"), ...command.rule });
      break;
    case "edit": case "delete": case "disarm": {
      const rule = find(command.id);
      const pending = board.pending.find((entry) => entry.ruleId === rule.id);
      if (pending) dismiss(board, rule, pending, "Rule edited, disabled or deleted");
      delete rule.authorization;
      if (command.action === "edit") Object.assign(rule, command.rule);
      if (command.action === "delete") board.rules = board.rules.filter((item) => item.id !== rule.id);
      break;
    }
    case "arm": case "run": {
      const rule = find(command.id);
      const preview = rulePreview(store, member, rule);
      if (command.previewKey !== preview.key) ruleConflict("The linked definition changed. Preview this rule again.");
      if (preview.problem) ruleConflict(preview.problem);
      if (command.action === "arm") {
        if (rule.authorization) ruleConflict("Disable this rule before arming it again.");
        rule.authorization = { userId, memberId: member.id, previewKey: preview.key };
      } else {
        requireLive();
        if (rule.trigger.kind !== "manual") ruleConflict("Only a manual rule can run on demand.");
        const error = run(runtime, board, rule, preview.when, member);
        if (error) ruleConflict(error);
      }
      break;
    }
    case "approve": case "dismiss": {
      const prompt = board.pending.find((item) => item.id === command.promptId) ?? ruleConflict();
      const rule = find(prompt.ruleId);
      if (command.action === "dismiss") dismiss(board, rule, prompt, "Skipped by a GM");
      else {
        requireLive();
        if (!promptStillApplies(store, campaignId, rule, prompt)) ruleConflict("This trigger no longer applies. Dismiss it.");
        const error = run(runtime, board, rule, prompt.reason, member, prompt.binding, prompt.sourceId);
        if (error) ruleConflict(error);
        board.pending = board.pending.filter((row) => row.id !== prompt.id);
      }
      break;
    }
  }
  board.receipts = [receipt, ...board.receipts.slice(0, 127)];
  appendServerAuditLog(store, userId, {
    campaignId, action: "tableRule." + command.action, targetType: "table_rule",
    targetId: "id" in command ? command.id : board.id, after: { paused: board.paused, count: board.rules.length },
  });
  saveRules(runtime, board);
}
