import type { AiThread, AiToolCall } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasAppliedAiWork, prepareAiThreadReplay, prepareAiToolRetry } from "./ai-activity-retry.js";
import { codexAuthPromptFromError } from "./ai-agent-event-utils.js";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";

afterEach(() => vi.restoreAllMocks());

function activity() {
  const snapshot = createBlankCanvasDemoSnapshot();
  const { campaignId, userId } = snapshot.members[0]!;
  snapshot.membershipScope = { campaignId, userId, sessionEpoch: api.getSessionTransportEpoch() };
  const thread: AiThread = {
    id: "thread", campaignId, userId, approvalMode: "auto", status: "failed", title: "Add", prompt: "Add the bridge",
    contextScopes: ["public"], provider: "test", createdAt: "start", updatedAt: "failure",
  };
  const call: AiToolCall = {
    id: "call", threadId: thread.id, toolName: "draft_scene", status: "failed", input: { name: "Bridge" },
    output: { error: "tool_failed" }, createdAt: "start", updatedAt: "call-revision",
  };
  snapshot.aiThreads = [thread];
  snapshot.aiToolCalls = [call];
  const context = { snapshotRef: { current: snapshot }, approvalModeRef: { current: "auto" as "manual" | "auto" } };
  const request = { campaignId, userId, campaignUpdatedAt: "campaign-revision", controller: new AbortController() };
  const post = vi.spyOn(api, "apiPost").mockResolvedValue({});
  const sendBoth = async () => {
    await prepareAiThreadReplay(thread, context)!(request);
    await prepareAiToolRetry(call, context)(request);
  };
  return { snapshot, thread, call, context, request, post, sendBoth };
}

describe("AI Studio Activity retries", () => {
  it("replays a public prompt with the original scopes and retries only the failed call under the original approval", async () => {
    const { request, post, sendBoth } = activity();
    await sendBoth();
    const base = `/api/v1/campaigns/${request.campaignId}/ai`;
    const options = { signal: request.controller.signal, idempotencyKey: expect.any(String) };
    expect(post.mock.calls).toEqual([
      [base + "/threads", { prompt: "Add the bridge", contextScopes: ["public"], approvalMode: "auto", expectedUpdatedAt: "campaign-revision" }, options],
      [base + "/tool-calls/call/retry", { approvalMode: "auto", expectedUpdatedAt: "call-revision" }, options],
    ]);
  });

  it.each(["manual", "legacy", "other user", "switched off", "revoked"])(
    "keeps both requests manual for %s", async (condition) => {
      const { thread, snapshot, context, post, sendBoth } = activity();
      if (condition === "manual") thread.approvalMode = "manual";
      if (condition === "legacy") delete thread.approvalMode;
      if (condition === "other user") thread.userId = "someone-else";
      if (condition === "switched off") context.approvalModeRef.current = "manual";
      if (condition === "revoked") snapshot.members[0]!.permissions = ["ai.use", "ai.proposeChanges"];
      await sendBoth();
      expect(post.mock.calls.map(([, body]) => body)).toEqual([
        { prompt: "Add the bridge", contextScopes: ["public"], expectedUpdatedAt: "campaign-revision" },
        { expectedUpdatedAt: "call-revision" },
      ]);
    },
  );

  it.each(["other campaign", "expired seat", "private access lost", "removed thread"])("stops before sending the old prompt after %s", (change) => {
    const { thread, context, request, post, snapshot } = activity();
    thread.contextScopes = ["gm_private"];
    const replay = prepareAiThreadReplay(thread, context)!;
    if (change === "other campaign") request.campaignId = "another-table";
    if (change === "expired seat") snapshot.membershipScope!.sessionEpoch++;
    if (change === "private access lost") snapshot.members[0]!.permissions = ["ai.use", "ai.proposeChanges", "ai.applyChanges"];
    if (change === "removed thread") snapshot.aiThreads = [];
    expect(() => replay(request)).toThrow("no longer available");
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps title-only replays manual and preserves an empty set of scopes", async () => {
    const { thread, context, request, post } = activity();
    delete thread.prompt;
    thread.contextScopes = [];
    await prepareAiThreadReplay(thread, context)!(request);
    expect(post.mock.calls[0]![1]).toEqual({ prompt: "Add", contextScopes: [], expectedUpdatedAt: "campaign-revision" });
  });

  it.each(["applied", "reverted", "memory", "combat", "host-confirmed"] as const)("avoids repeating %s work automatically but can still retry one failed step", async (work) => {
    const { thread, snapshot, call, sendBoth, post } = activity();
    if (work === "host-confirmed") {
      thread.hasAppliedChanges = true;
    } else if (work === "applied" || work === "reverted") {
      snapshot.proposals = [{
        id: "prop", sourceId: thread.id, campaignId: thread.campaignId, status: work, title: "Bridge", summary: "",
        createdByType: "ai", approvalRequired: false, changesJson: [], diffJson: {}, createdAt: "", updatedAt: "",
      }];
    } else {
      snapshot.aiToolCalls.push({ ...call, id: "earlier", status: "completed", toolName: work === "memory" ? "create_memory" : "run_combat", output: { autoApproved: work === "memory" } });
    }
    expect(hasAppliedAiWork(thread, snapshot)).toBe(true);
    await sendBoth();
    expect(post.mock.calls[0]![1]).not.toHaveProperty("approvalMode");
    expect(post.mock.calls[1]![1]).toHaveProperty("approvalMode", "auto");
  });

  it("cannot gain approval while waiting for sign-in, even if the preference changes", async () => {
    const { thread, context, request, post } = activity();
    context.approvalModeRef.current = "manual";
    const replay = prepareAiThreadReplay(thread, context)!;
    post.mockRejectedValueOnce(new Error("sign in"));
    await expect(replay(request)).rejects.toThrow("sign in");
    context.approvalModeRef.current = "auto";
    await replay({ ...request, campaignUpdatedAt: "new-revision" });
    expect(post.mock.calls[1]![1]).toEqual({ prompt: thread.prompt, contextScopes: ["public"], expectedUpdatedAt: "new-revision" });
  });

  it.each([
    { body: { thread: { hasAppliedChanges: true } }, requests: 1 },
    { body: { events: [{ type: "proposal.applied" }] }, requests: 1 },
    { body: { events: [{ type: "tool.completed", toolName: "create_memory", output: { autoApproved: true } }] }, requests: 1 },
    { body: { events: [{ type: "tool.completed", toolName: "read_scene", output: {} }] }, requests: 2 },
  ])("only offers to resume after sign-in when the interrupted turn made no changes", async ({ body, requests }) => {
    const { thread, context, request, post } = activity();
    const replay = prepareAiThreadReplay(thread, context)!;
    post.mockRejectedValueOnce(new api.ApiError("sign in", 428, { ...body, error: "codex_auth_required", codexAuth: { type: "chatgpt" } }, ""));
    await replay(request).catch((error) => {
      if (codexAuthPromptFromError(error)) return replay(request);
    });
    expect(post).toHaveBeenCalledTimes(requests);
    for (const [, payload] of post.mock.calls) expect(payload).toHaveProperty("approvalMode", "auto");
  });

  it.each(["permission", "preference"])("rechecks the latest %s after sign-in and keys the actual tool payload", async (change) => {
    const { context, call, request, post } = activity();
    const retry = prepareAiToolRetry(call, context);
    post.mockRejectedValueOnce(new Error("sign in"));
    await expect(retry(request)).rejects.toThrow("sign in");
    const updated = structuredClone(context.snapshotRef.current);
    if (change === "permission") updated.members[0]!.permissions = ["ai.use", "ai.proposeChanges"];
    else context.approvalModeRef.current = "manual";
    context.snapshotRef.current = updated;
    await retry(request);
    expect(post.mock.calls[0]![1]).toHaveProperty("approvalMode", "auto");
    expect(post.mock.calls[1]![1]).toEqual({ expectedUpdatedAt: call.updatedAt });
    expect(post.mock.calls[0]![2]?.idempotencyKey).not.toEqual(post.mock.calls[1]![2]?.idempotencyKey);
  });
});
