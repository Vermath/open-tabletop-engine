import type { AiThread, AiToolCall } from "@open-tabletop/core";
import type { AdminScimGroupRoleMapping } from "./api.js";
import { recordValue } from "./sheet-format.js";

export function scimMappingLabel(mapping: AdminScimGroupRoleMapping): string {
  return mapping.group?.displayName ?? mapping.groupDisplayName ?? mapping.groupExternalId ?? mapping.groupId ?? "Unmatched SCIM group";
}

export function aiToolCallErrorCode(output: unknown): string | undefined {
  const error = recordValue(output).error;
  return typeof error === "string" && error.trim() ? error.trim() : undefined;
}

export function retryableAiToolCalls(calls: AiToolCall[], threads: Pick<AiThread, "id">[]): AiToolCall[] {
  const threadIds = new Set(threads.map((thread) => thread.id));
  return calls.filter((call) => {
    if (call.status !== "failed" || call.retry !== undefined || call.toolName === "run_combat" || !threadIds.has(call.threadId)) return false;
    const error = aiToolCallErrorCode(call.output);
    if (error !== "tool_failed" && error !== "stale_tool_call") return false;
    // Older calls stored their input on a separate start event, as in aiToolCallRetryInputCall.
    return call.input !== undefined || calls.some((start) => start.threadId === call.threadId && start.toolName === call.toolName &&
      start.status === "started" && start.input !== undefined && start.createdAt <= call.createdAt);
  });
}
