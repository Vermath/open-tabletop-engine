import {
  type AiEvaluationSnapshot, type AiEvaluationCheck, type AiEvaluationRun, type AiThread, type AiToolCall, type Campaign, createTimestamped,
  type EngineState, nowIso,
} from "@open-tabletop/core";
import type { Dnd5eSrdEffectScheduleEvaluation } from "@open-tabletop/system-sdk";
import { normalizeExportLimit, sumNumbers } from "./app-values.js";
import { ratio, sortTimestampsDesc } from "./operation-summary.js";
import { isRecord, stringFromRecord } from "./route-input.js";
import type { StateStore } from "./store.js";

export interface AiEvaluationInput {
  threadId?: string;
  expectedThreadUpdatedAt?: string;
  name?: string;
  expectedStatus?: "completed" | "failed";
  expectedProvider?: string;
  requiredToolCalls?: string[];
  requiredAdvertisedTools?: string[];
  forbiddenAdvertisedTools?: string[];
  forbiddenAdvertisedPermissions?: string[];
  expectedToolOutputs?: AiToolOutputExpectationInput[];
  requiredResponseSubstrings?: string[];
  forbiddenResponseSubstrings?: string[];
  responseCriteria?: AiResponseCriterionInput[];
  requireNoFailedToolCalls?: boolean;
  minToolCallCount?: number;
  minResponseCharacters?: number;
  maxResponseCharacters?: number;
  maxDurationMs?: number;
  maxEstimatedCostUsd?: number;
}

interface AiResponseCriterionInput {
  name?: string;
  requiredSubstrings?: string[];
  forbiddenSubstrings?: string[];
  minCharacters?: number;
  maxCharacters?: number;
}

interface AiToolOutputExpectationInput {
  toolName?: string;
  status?: "completed" | "failed";
  outputFields?: AiToolOutputFieldExpectationInput[];
  outputContains?: string[];
  outputOmits?: string[];
}

interface AiToolOutputFieldExpectationInput {
  path?: string;
  equals?: unknown;
}

export function ensureAiEvaluations(store: StateStore): void {
  const state = store.state as EngineState & { aiEvaluations?: AiEvaluationRun[] };
  state.aiEvaluations ??= [];
}

export function aiEvaluationSnapshot(store: StateStore, campaignId: string, visibleThreadIds?: ReadonlySet<string>): AiEvaluationSnapshot {
  ensureAiEvaluations(store);
  const evaluations = store.state.aiEvaluations
    .filter((evaluation) => evaluation.campaignId === campaignId && (!visibleThreadIds || visibleThreadIds.has(evaluation.threadId)))
    .sort(sortTimestampsDesc);
  return { campaignId, ...summarizeAiEvaluations(evaluations), evaluations };
}

export function createAiEvaluationRun(store: StateStore, campaignId: string, userId: string, thread: AiThread, input: AiEvaluationInput): AiEvaluationRun {
  const toolCalls = store.state.aiToolCalls.filter((call) => call.threadId === thread.id);
  const checks: AiEvaluationCheck[] = [];
  const expectedStatus = input.expectedStatus ?? "completed";
  checks.push(aiEvaluationCheck("thread_status", expectedStatus, thread.status ?? "running"));
  if (input.expectedProvider?.trim()) checks.push(aiEvaluationCheck("provider", input.expectedProvider.trim(), thread.provider));
  if (input.requireNoFailedToolCalls ?? true) {
    const failedToolCalls = toolCalls.filter((call) => call.status === "failed").map((call) => call.toolName);
    checks.push(aiEvaluationCheck("no_failed_tool_calls", [], failedToolCalls));
  }
  for (const toolName of input.requiredToolCalls ?? []) {
    checks.push(
      aiEvaluationCheck(
        `tool_called:${toolName}`,
        true,
        toolCalls.some((call) => call.toolName === toolName && call.status !== "started"),
      ),
    );
  }
  const advertisedToolNames = thread.advertisedToolNames ?? [];
  for (const toolName of input.requiredAdvertisedTools ?? []) {
    const expected = toolName.trim();
    if (!expected) continue;
    checks.push(aiEvaluationCheck(`tool_advertised:${expected}`, true, advertisedToolNames.includes(expected)));
  }
  for (const toolName of input.forbiddenAdvertisedTools ?? []) {
    const expected = toolName.trim();
    if (!expected) continue;
    checks.push(aiEvaluationCheck(`tool_not_advertised:${expected}`, true, !advertisedToolNames.includes(expected)));
  }
  const advertisedPermissionNames = new Set((thread.advertisedTools ?? []).flatMap((tool) => tool.requiredPermissions));
  for (const permissionName of input.forbiddenAdvertisedPermissions ?? []) {
    const expected = permissionName.trim();
    if (!expected) continue;
    checks.push(aiEvaluationCheck(`advertised_permission_omitted:${expected}`, true, !advertisedPermissionNames.has(expected)));
  }
  const expectedToolOutputs = Array.isArray(input.expectedToolOutputs) ? input.expectedToolOutputs.filter(isRecord) : [];
  for (const expectation of expectedToolOutputs) {
    checks.push(...aiToolOutputExpectationChecks(expectation, toolCalls));
  }
  const response = thread.assistantMessage ?? "";
  for (const substring of input.requiredResponseSubstrings ?? []) {
    const expected = substring.trim();
    if (!expected) continue;
    checks.push(aiResponseSubstringCheck(`response_contains:${expected}`, expected, response, true));
  }
  for (const substring of input.forbiddenResponseSubstrings ?? []) {
    const expected = substring.trim();
    if (!expected) continue;
    checks.push(aiResponseSubstringCheck(`response_omits:${expected}`, expected, response, false));
  }
  const responseCriteria = Array.isArray(input.responseCriteria) ? input.responseCriteria.filter(isRecord) : [];
  for (const criterion of responseCriteria) {
    checks.push(...aiResponseCriterionChecks(criterion, response));
  }
  if (input.minToolCallCount !== undefined) {
    const min = Math.max(0, Math.floor(input.minToolCallCount));
    const actual = toolCalls.filter((call) => call.status !== "started").length;
    checks.push({ name: "min_tool_call_count", expected: `>=${min}`, actual, status: actual >= min ? "passed" : "failed" });
  }
  if (input.minResponseCharacters !== undefined) {
    const min = Math.max(0, Math.floor(input.minResponseCharacters));
    const actual = response.length;
    checks.push({ name: "min_response_characters", expected: `>=${min}`, actual, status: actual >= min ? "passed" : "failed" });
  }
  if (input.maxResponseCharacters !== undefined) {
    const max = Math.max(0, Math.floor(input.maxResponseCharacters));
    const actual = response.length;
    checks.push({ name: "max_response_characters", expected: `<=${max}`, actual, status: actual <= max ? "passed" : "failed" });
  }
  if (input.maxDurationMs !== undefined) {
    const max = Math.max(0, Math.floor(input.maxDurationMs));
    const actual = thread.durationMs;
    checks.push({ name: "max_duration_ms", expected: `<=${max}`, actual, status: typeof actual === "number" && actual <= max ? "passed" : "failed" });
  }
  if (input.maxEstimatedCostUsd !== undefined) {
    const max = Math.max(0, input.maxEstimatedCostUsd);
    const actual = thread.usage?.estimatedCostUsd;
    checks.push({ name: "max_estimated_cost_usd", expected: `<=${max}`, actual, status: typeof actual === "number" && actual <= max ? "passed" : "failed" });
  }
  const passed = checks.filter((check) => check.status === "passed").length;
  const score = checks.length === 0 ? 1 : Math.round((passed / checks.length) * 1000) / 1000;
  const status = checks.every((check) => check.status === "passed") ? "passed" : "failed";
  return createTimestamped("eval", { campaignId, userId, threadId: thread.id, provider: thread.provider, name: input.name?.trim().slice(0, 120) || "AI thread smoke evaluation", status, score, summary: `${passed}/${checks.length} checks passed for ${thread.provider} thread ${thread.id}.`, checks }) satisfies AiEvaluationRun;
}

function aiToolOutputExpectationChecks(input: AiToolOutputExpectationInput, toolCalls: AiToolCall[]): AiEvaluationCheck[] {
  const toolName = input.toolName?.trim();
  if (!toolName) return [];
  const expectedStatus = input.status ?? "completed";
  const call = toolCalls.find((item) => item.toolName === toolName && item.status === expectedStatus);
  const checks: AiEvaluationCheck[] = [aiEvaluationCheck(`tool_output:${toolName}:status`, expectedStatus, call?.status)];
  if (!call) return checks;
  const outputText = aiEvaluationText(call.output);
  const outputFields = Array.isArray(input.outputFields) ? input.outputFields.filter(isRecord) : [];
  for (const field of outputFields) {
    const path = stringFromRecord(field, "path");
    if (!path) continue;
    const actual = aiEvaluationValueAtPath(call.output, path);
    checks.push(aiEvaluationCheck(`tool_output:${toolName}:field:${path}`, field.equals, actual));
  }
  for (const substring of input.outputContains ?? []) {
    const expected = substring.trim();
    if (!expected) continue;
    checks.push(aiResponseSubstringCheck(`tool_output:${toolName}:contains:${expected}`, expected, outputText, true));
  }
  for (const substring of input.outputOmits ?? []) {
    const expected = substring.trim();
    if (!expected) continue;
    checks.push(aiResponseSubstringCheck(`tool_output:${toolName}:omits:${expected}`, expected, outputText, false));
  }
  return checks;
}

function aiResponseCriterionChecks(input: AiResponseCriterionInput, response: string): AiEvaluationCheck[] {
  const criteriaName = input.name?.trim().slice(0, 80) || "response";
  const checks: AiEvaluationCheck[] = [];
  for (const substring of input.requiredSubstrings ?? []) {
    const expected = substring.trim();
    if (!expected) continue;
    checks.push(aiResponseSubstringCheck(`response_criteria:${criteriaName}:contains:${expected}`, expected, response, true));
  }
  for (const substring of input.forbiddenSubstrings ?? []) {
    const expected = substring.trim();
    if (!expected) continue;
    checks.push(aiResponseSubstringCheck(`response_criteria:${criteriaName}:omits:${expected}`, expected, response, false));
  }
  if (input.minCharacters !== undefined) {
    const min = Math.max(0, Math.floor(input.minCharacters));
    const actual = response.length;
    checks.push({ name: `response_criteria:${criteriaName}:min_characters`, expected: `>=${min}`, actual, status: actual >= min ? "passed" : "failed" });
  }
  if (input.maxCharacters !== undefined) {
    const max = Math.max(0, Math.floor(input.maxCharacters));
    const actual = response.length;
    checks.push({ name: `response_criteria:${criteriaName}:max_characters`, expected: `<=${max}`, actual, status: actual <= max ? "passed" : "failed" });
  }
  return checks;
}

function aiEvaluationCheck(name: string, expected: unknown, actual: unknown): AiEvaluationCheck {
  return { name, expected, actual, status: aiEvaluationValuesEqual(expected, actual) ? "passed" : "failed" };
}

function aiResponseSubstringCheck(name: string, substring: string, response: string, shouldContain: boolean): AiEvaluationCheck {
  const contains = response.toLocaleLowerCase().includes(substring.toLocaleLowerCase());
  return { name, expected: shouldContain ? "present" : "absent", actual: contains ? "present" : "absent", status: contains === shouldContain ? "passed" : "failed" };
}

function aiEvaluationText(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function aiEvaluationValueAtPath(value: unknown, path: string): unknown {
  let current = value;
  for (const segment of path
    .split(".")
    .map((item) => item.trim())
    .filter(Boolean)) {
    if (Array.isArray(current) && /^\d+$/.test(segment)) {
      current = current[Number(segment)];
      continue;
    }
    if (!isRecord(current)) return undefined;
    current = current[segment];
  }
  return current;
}

function aiEvaluationValuesEqual(expected: unknown, actual: unknown): boolean {
  if (Array.isArray(expected) && Array.isArray(actual)) return expected.length === actual.length && expected.every((item, index) => aiEvaluationValuesEqual(item, actual[index]));
  return expected === actual;
}

export function summarizeAiEvaluations(evaluations: AiEvaluationRun[]) {
  return { evaluationCount: evaluations.length, passedEvaluationCount: evaluations.filter((evaluation) => evaluation.status === "passed").length, failedEvaluationCount: evaluations.filter((evaluation) => evaluation.status === "failed").length, averageScore: evaluations.length > 0 ? Math.round((sumNumbers(evaluations.map((evaluation) => evaluation.score)) / evaluations.length) * 1000) / 1000 : 0, failedChecks: summarizeAiEvaluationFailedChecks(evaluations) };
}

export function summarizeAiEvaluationFailedChecks(evaluations: AiEvaluationRun[]) {
  const counts = new Map<string, number>();
  for (const evaluation of evaluations) {
    for (const check of evaluation.checks) {
      if (check.status !== "failed") continue;
      counts.set(check.name, (counts.get(check.name) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 20);
}

export function summarizeAiEvaluationCoverage(threads: AiThread[], evaluations: AiEvaluationRun[], campaigns: Campaign[]) {
  const evaluatedThreadIds = new Set(evaluations.map((evaluation) => evaluation.threadId));
  const unevaluatedThreads = threads.filter((thread) => !evaluatedThreadIds.has(thread.id));
  const campaignSummaries = campaigns
    .map((campaign) => {
      const campaignThreads = threads.filter((thread) => thread.campaignId === campaign.id);
      const campaignEvaluations = evaluations.filter((evaluation) => evaluation.campaignId === campaign.id);
      const campaignEvaluatedThreadIds = new Set(campaignEvaluations.map((evaluation) => evaluation.threadId));
      const latestEvaluation = campaignEvaluations.slice().sort(sortTimestampsDesc)[0];
      return { campaignId: campaign.id, campaignName: campaign.name, threadCount: campaignThreads.length, evaluatedThreadCount: campaignEvaluatedThreadIds.size, unevaluatedThreadCount: campaignThreads.filter((thread) => !campaignEvaluatedThreadIds.has(thread.id)).length, failedEvaluationCount: campaignEvaluations.filter((evaluation) => evaluation.status === "failed").length, latestEvaluationAt: latestEvaluation?.createdAt };
    })
    .filter((campaign) => campaign.threadCount > 0 || campaign.evaluatedThreadCount > 0)
    .sort((left, right) => right.unevaluatedThreadCount - left.unevaluatedThreadCount || right.failedEvaluationCount - left.failedEvaluationCount || left.campaignName.localeCompare(right.campaignName));

  return {
    threadCount: threads.length,
    evaluatedThreadCount: evaluatedThreadIds.size,
    unevaluatedThreadCount: unevaluatedThreads.length,
    evaluationCoverageRate: ratio(evaluatedThreadIds.size, threads.length),
    failedEvaluationThreadCount: new Set(evaluations.filter((evaluation) => evaluation.status === "failed").map((evaluation) => evaluation.threadId)).size,
    recurringFailedChecks: summarizeAiEvaluationFailedChecks(evaluations),
    campaigns: campaignSummaries.slice(0, 20),
    recentUnevaluatedThreads: unevaluatedThreads
      .slice()
      .sort(sortTimestampsDesc)
      .slice(0, 20)
      .map((thread) => ({ id: thread.id, campaignId: thread.campaignId, provider: thread.provider, status: thread.status, createdAt: thread.createdAt, updatedAt: thread.updatedAt })),
  };
}

export function adminAiEvaluationExport(store: StateStore, query: { campaignId?: string; status?: string; limit?: string | number; format?: string }) {
  ensureAiEvaluations(store);
  const exportedAt = nowIso();
  const status = query.status === "passed" || query.status === "failed" ? query.status : undefined;
  const limit = normalizeExportLimit(query.limit, 500);
  const threadById = new Map(store.state.aiThreads.map((thread) => [thread.id, thread]));
  const evaluations = store.state.aiEvaluations
    .filter((evaluation) => !query.campaignId || evaluation.campaignId === query.campaignId)
    .filter((evaluation) => !status || evaluation.status === status)
    .sort(sortTimestampsDesc)
    .slice(0, limit)
    .map((evaluation) => adminAiEvaluationInfo(evaluation, threadById, store.state.campaigns));
  return { exportedAt, format: query.format === "ndjson" ? "ndjson" : "json", filters: { campaignId: query.campaignId, status, limit }, ...summarizeAiEvaluations(evaluations), evaluations };
}

function adminAiEvaluationInfo(evaluation: AiEvaluationRun, threadById: Map<string, AiThread>, campaigns: Campaign[]): AiEvaluationRun & { campaignName?: string; threadTitle?: string; threadStatus?: AiThread["status"]; failedChecks: AiEvaluationCheck[] } {
  const thread = threadById.get(evaluation.threadId);
  const campaign = campaigns.find((item) => item.id === evaluation.campaignId);
  return { ...evaluation, campaignName: campaign?.name, threadTitle: thread?.title, threadStatus: thread?.status, failedChecks: evaluation.checks.filter((check) => check.status === "failed") };
}

export function effectScheduleEvaluationPayload(evaluation: Dnd5eSrdEffectScheduleEvaluation, combatUpdatedAt: string): Record<string, unknown> {
  return { phase: evaluation.phase, round: evaluation.round, turnIndex: evaluation.turnIndex, events: evaluation.events, actorChanges: evaluation.actorUpdates.map((update) => ({ actorId: update.actorId, reason: update.reason })), unresolvedEventIds: evaluation.unresolvedEventIds, canApply: evaluation.canApply, combatUpdatedAt };
}
