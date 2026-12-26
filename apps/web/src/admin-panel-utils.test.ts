import type { AiToolCall } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { aiToolCallErrorCode, retryableAiToolCalls, scimMappingLabel } from "./admin-panel-utils.js";

describe("admin panel utilities", () => {
  it("keeps SCIM and tool failure labels available without loading the admin workspace", () => {
    expect(scimMappingLabel({ id: "mapping-1", campaignId: "campaign-1", role: "player", groupId: "group-1", targetSetHash: "hash-1", createdAt: "2026-07-15T00:00:00.000Z", updatedAt: "2026-07-15T00:00:00.000Z" })).toBe("group-1");
    expect(aiToolCallErrorCode({ error: " tool_failed " })).toBe("tool_failed");
    expect(aiToolCallErrorCode({ error: "" })).toBeUndefined();
  });

  it("offers Activity retries only for unconsumed failures with a visible thread and usable input", () => {
    const active: AiToolCall = {
      id: "active", threadId: "thread", toolName: "read_actor", status: "failed", input: {}, output: { error: "tool_failed" },
      createdAt: "2026-07-15T00:00:01.000Z", updatedAt: "2026-07-15T00:00:01.000Z",
    };
    const legacy = { ...active, id: "legacy", toolName: "read_scene", input: undefined, output: { error: "stale_tool_call" } };
    const calls: AiToolCall[] = [
      { ...active, id: "old", retry: { resultCallId: "active", startedCallId: "active", retriedAt: active.createdAt, resultStatus: "failed" } },
      { ...active, id: "done", retry: { resultCallId: "result", startedCallId: "result", retriedAt: active.createdAt, resultStatus: "completed" } },
      { ...active, id: "missing", input: undefined },
      { ...active, id: "late", status: "started", createdAt: "2026-07-15T00:00:02.000Z" },
      { ...active, id: "hidden", threadId: "other" },
      { ...active, id: "live", toolName: "run_combat" },
      { ...active, id: "blocked", output: { error: "missing_permission" } },
      { ...legacy, id: "earlier", status: "started", input: {}, createdAt: "2026-07-15T00:00:00.000Z" },
      legacy, active,
    ];
    expect(retryableAiToolCalls(calls, [{ id: "thread" }])).toEqual([legacy, active]);
  });
});
