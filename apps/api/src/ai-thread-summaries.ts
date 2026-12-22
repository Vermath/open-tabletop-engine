/** AI thread visibility, usage, cost and duration summaries. */
import type { AiThread, AiUsageMetrics, ChatMessage } from "@open-tabletop/core";
import { jsonCharacterLength, percentile, roundCurrency, sumNumbers } from "./app-values.js";
import { canCampaign } from "./campaign-record-access.js";
import { envNumber } from "./runtime-settings.js";
import type { StateStore } from "./store.js";

export function aiProviderErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "AI provider failed";
  return message.slice(0, 500) || "AI provider failed";
}

export function createInitialAiUsage(prompt: string, context: unknown): AiUsageMetrics {
  return { promptCharacters: prompt.length, contextCharacters: jsonCharacterLength(context) };
}

export function recordAiResponseUsage(thread: AiThread, content: string): void {
  mergeAiUsage(thread, { responseCharacters: content.length });
}

export function mergeAiUsage(thread: AiThread, usage: AiUsageMetrics): void {
  thread.usage = normalizeAiUsage({ ...(thread.usage ?? {}), ...usage });
}

export function finalizeAiUsage(thread: AiThread): void {
  if (!thread.usage) return;
  thread.usage = normalizeAiUsage(thread.usage);
}

function normalizeAiUsage(usage: AiUsageMetrics): AiUsageMetrics {
  const normalized = { ...usage };
  if (normalized.totalTokens === undefined && normalized.inputTokens !== undefined && normalized.outputTokens !== undefined) {
    normalized.totalTokens = normalized.inputTokens + normalized.outputTokens;
  }
  const estimatedCostUsd = estimateAiCostUsd(normalized);
  if (estimatedCostUsd !== undefined) normalized.estimatedCostUsd = estimatedCostUsd;
  return normalized;
}

function estimateAiCostUsd(usage: AiUsageMetrics): number | undefined {
  if (usage.inputTokens === undefined || usage.outputTokens === undefined) return usage.estimatedCostUsd;
  const inputRate = envNumber("OTTE_AI_INPUT_TOKEN_COST_USD_PER_1K");
  const outputRate = envNumber("OTTE_AI_OUTPUT_TOKEN_COST_USD_PER_1K");
  if (inputRate === undefined || outputRate === undefined) return usage.estimatedCostUsd;
  return roundCurrency((usage.inputTokens / 1000) * inputRate + (usage.outputTokens / 1000) * outputRate);
}

export function summarizeAiUsage(campaignId: string, threads: AiThread[]) {
  const providers = new Map<string, AiThread[]>();
  for (const thread of threads) {
    const providerThreads = providers.get(thread.provider) ?? [];
    providerThreads.push(thread);
    providers.set(thread.provider, providerThreads);
  }
  return {
    campaignId,
    ...summarizeAiThreads(threads),
    providers: Array.from(providers.entries())
      .map(([provider, providerThreads]) => ({ provider, ...summarizeAiThreads(providerThreads) }))
      .sort((a, b) => a.provider.localeCompare(b.provider)),
  };
}

export function sanitizeAiProviderError(message: string | undefined): string | undefined {
  if (!message?.trim()) return undefined;
  if (/\b(?:timeout|timed out)\b/i.test(message)) return "provider_timeout";
  if (/\brate[ _-]limit(?:ed)?\b/i.test(message)) return "provider_rate_limited";
  return "provider_error";
}

export function summarizeAiThreads(threads: AiThread[]) {
  return { threadCount: threads.length, completedThreadCount: threads.filter((thread) => thread.status === "completed").length, failedThreadCount: threads.filter((thread) => thread.status === "failed").length, runningThreadCount: threads.filter((thread) => thread.status === "running").length, retryAttempts: sumNumbers(threads.map((thread) => thread.retryAttempts)), eventCount: sumNumbers(threads.map((thread) => thread.eventCount)), toolCallCount: sumNumbers(threads.map((thread) => thread.toolCallCount)), durationMs: sumNumbers(threads.map((thread) => thread.durationMs)), usage: aggregateAiUsage(threads.map((thread) => thread.usage)) };
}

export function aggregateAiUsage(usages: Array<AiUsageMetrics | undefined>): AiUsageMetrics {
  return normalizeAiUsage({ promptCharacters: sumNumbers(usages.map((usage) => usage?.promptCharacters)), contextCharacters: sumNumbers(usages.map((usage) => usage?.contextCharacters)), responseCharacters: sumNumbers(usages.map((usage) => usage?.responseCharacters)), inputTokens: sumNumbers(usages.map((usage) => usage?.inputTokens)), outputTokens: sumNumbers(usages.map((usage) => usage?.outputTokens)), totalTokens: sumNumbers(usages.map((usage) => usage?.totalTokens)), estimatedCostUsd: roundCurrency(sumNumbers(usages.map((usage) => usage?.estimatedCostUsd))) });
}

export function summarizeDurations(values: Array<number | undefined>) {
  const durations = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0).sort((left, right) => left - right);
  return { count: durations.length, average: durations.length > 0 ? Math.round(sumNumbers(durations) / durations.length) : 0, p95: percentile(durations, 0.95), max: durations.at(-1) ?? 0 };
}

export function aiThreadUsesGmPrivateContext(thread: Pick<AiThread, "contextScopes" | "sources">): boolean {
  return thread.contextScopes?.includes("gm_private") === true || thread.sources?.some((source) => source.visibility === "gm_private") === true;
}

export function aiThreadVisibility(thread: Pick<AiThread, "contextScopes" | "sources">): ChatMessage["visibility"] {
  return aiThreadUsesGmPrivateContext(thread) ? "gm_only" : "public";
}

export function aiOperationalThreadVisibleToUser(store: StateStore, userId: string, thread: AiThread): boolean {
  if (canCampaign(store, userId, thread.campaignId, "ai.readGmMemory")) return true;
  return thread.userId === userId && !aiThreadUsesGmPrivateContext(thread);
}

export function visibleAiOperationalThreads(store: StateStore, userId: string, campaignId: string): AiThread[] {
  return store.state.aiThreads
    .filter((thread) => thread.campaignId === campaignId && aiOperationalThreadVisibleToUser(store, userId, thread))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}
