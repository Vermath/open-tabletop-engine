import type { AiToolDefinition } from "@open-tabletop/ai-core";
import type { AiThread, AiToolCall } from "@open-tabletop/core";
import type { FastifyRequest } from "fastify";
import { installationAiPolicy, resolveEffectiveAiPolicy, validateAiContextScopes } from "./ai-safety.js";
import { aiOperationalThreadVisibleToUser } from "./ai-thread-summaries.js";
import { type AiToolRuntime, type AiToolTurn, createAiToolContext } from "./ai-tool-context.js";
import { executeAiTool } from "./ai-tool-execution.js";
import { permissionsForUser } from "./request-access.js";
import { mutationAccessCheck, outsideWriter } from "./request-durability.js";
import type { StateStore } from "./store.js";

const active = new WeakMap<StateStore, Set<string>>();

function changed(message: string, statusCode = 409): never {
  throw Object.assign(new Error(message), { statusCode });
}

/** A manual and an operator retry may compete with different receipt keys. */
export function reserveRetries(store: StateStore, calls: AiToolCall[]) {
  const ids = active.get(store) ?? new Set<string>();
  if (calls.some((call) => ids.has(call.id))) changed("This AI tool call is already being retried.");
  active.set(store, ids);
  for (const call of calls) ids.add(call.id);
  return () => { for (const call of calls) ids.delete(call.id); };
}

export interface RetryRequest {
  request: FastifyRequest;
  signal?: AbortSignal;
}

export async function executeRetry(
  store: StateStore, runtime: AiToolRuntime, tools: AiToolDefinition[],
  options: RetryRequest & { actorUserId: string; stopForSignIn?: boolean },
  thread: AiThread, call: AiToolCall, input: unknown, turn?: AiToolTurn,
) {
  const { request, actorUserId: userId, signal } = options;
  const { campaignId } = thread;
  const accessIsCurrent = mutationAccessCheck(request, store);
  const revision = call.updatedAt;
  const contextRevision = thread.updatedAt;
  const check = () => {
    if (signal?.aborted) changed("The AI retry was cancelled.", 499);
    const current = store.state.aiThreads.find((row) => row.id === thread.id && row.campaignId === campaignId);
    const original = store.state.aiToolCalls.find((row) => row.id === call.id && row.threadId === thread.id);
    const campaign = store.state.campaigns.find((row) => row.id === campaignId);
    if (!current || !campaign || campaign.archivedAt || !original || original.status !== "failed" ||
        original.retry || original.updatedAt !== revision || current.updatedAt !== contextRevision) {
      changed("The campaign or AI history changed. Review the tool call again.");
    }
    if (!accessIsCurrent() || (options.stopForSignIn && !aiOperationalThreadVisibleToUser(store, userId, current))) {
      changed("Access to the original AI tool call changed.", 403);
    }
    const policy = resolveEffectiveAiPolicy(campaign, installationAiPolicy(store.state));
    if (!validateAiContextScopes(current.contextScopes ?? [], policy).ok) changed("This AI context is no longer available.", 403);
    return JSON.stringify([policy.campaign.revision, policy.contextScopes, current.approvalMode, current.userId, current.contextScopes]);
  };
  const policyAtStart = check();
  const verify = () => {
    if (check() !== policyAtStart) changed("AI policy changed during the retry. Review the action again.");
  };
  const permissions = permissionsForUser(store, userId, campaignId);
  return outsideWriter(request, store, async (resume) => {
    // All tool mutations go through the context. Provider calls, board
    // capture and storage precede that boundary. Retain the writer from
    // the first mutation through automatic approval and the final receipt.
    const context = createAiToolContext(store, campaignId, userId, permissions, runtime, signal, thread.id, async (operation) => {
      await resume();
      verify();
      return operation();
    }, turn);
    const result = await executeAiTool(tools, call.toolName, input, context);
    await resume();
    // The tool runner converts thrown errors into results. Reject a stale
    // read or proposal here too, without consuming the one allowed retry.
    verify();
    return result;
  }, { stageObjects: true });
}
