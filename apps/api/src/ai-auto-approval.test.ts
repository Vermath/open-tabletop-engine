import type { AiProvider } from "@open-tabletop/ai-core";
import { createTimestamped, type PermissionName } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { DurableMutationCoordinator } from "./request-durability.js";
import { buildApp } from "./app.js";
import { appendServerAuditLog } from "./server-audit.js";
import { MemoryStateStore } from "./store.js";

const campaignId = "camp_demo";
const gm = "usr_demo_gm";
const player = "usr_demo_player";

describe("AI Agent approvals", () => {
  it.each([
    { tool: "create_memory", args: { text: "Stopped memory", visibility: "public" }, phase: 2 },
    { tool: "send_chat_message", args: { body: "Stopped chat" }, phase: 3 },
  ])("does not commit $tool after cancellation while waiting for its writer", async ({ tool, args, phase }) => {
    const store = new MemoryStateStore();
    const before = store.state.aiMemory.length;
    let stop!: () => void;
    let result: unknown;
    const aiProvider: AiProvider = {
      id: "stopped-turn", label: "Stopped turn",
      async *stream(input) {
        // A tool reads permissions, writes its draft and (for proposals) applies
        // it in separate phases. Disconnect as the selected phase gets the lock.
        let acquired = 0;
        const acquire = DurableMutationCoordinator.prototype.acquire;
        const gate = vi.spyOn(DurableMutationCoordinator.prototype, "acquire")
          .mockImplementation(async function (this: DurableMutationCoordinator) {
            const release = await acquire.call(this);
            if (++acquired === phase) stop();
            return release;
          });
        try {
          result = await input.executeTool!(tool, args);
        } finally {
          gate.mockRestore();
        }
        yield { type: "message.completed", content: "Stopped" };
      },
    };
    const app = await buildApp({ store, aiProvider });
    app.addHook("onRequest", async (request) => { stop = () => request.raw.emit("aborted"); });
    try {
      const response = await app.inject({
        method: "POST", url: "/api/v1/campaigns/camp_demo/ai/threads",
        headers: { "x-user-id": gm, "idempotency-key": "stopped-" + tool },
        payload: { prompt: "Stop this turn", approvalMode: "auto",
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === campaignId)!.updatedAt },
      });
      expect(response.statusCode, response.body).toBe(499);
      expect(response.json().thread.status).toBe("cancelled");
      expect(store.state.aiMemory).toHaveLength(before);
      expect(store.state.chat.some((message) => message.body === "Stopped chat")).toBe(false);
      if (tool === "send_chat_message") {
        expect(store.state.proposals.find((item) => item.sourceId === response.json().thread.id)?.status).toBe("pending");
      }
      expect(result).toMatchObject({ error: "tool_cancelled" });
    } finally {
      await app.close();
    }
  });

  it.each([
    { scenario: "automatic", automatic: true },
    { scenario: "manual original", automatic: false },
    { scenario: "manual retry", automatic: false },
    { scenario: "legacy original", automatic: false },
    { scenario: "different user", automatic: false },
    { scenario: "permission withdrawn", automatic: false },
    { scenario: "policy changed", automatic: false },
  ])("limits $scenario retries to the new result and records one decision", async ({ scenario, automatic }) => {
    const store = new MemoryStateStore();
    const permissions: PermissionName[] = ["ai.use", "ai.proposeChanges", "ai.applyChanges", "chat.write"];
    const grant = createTimestamped("grant", { campaignId, subjectType: "user" as const, subjectId: player, permissions });
    store.state.permissionGrants.push(grant);
    const aiProvider: AiProvider = {
      id: "replay", label: "Replay",
      async *stream(input) {
        if (scenario !== "manual original") {
          expect(input.messages).toContainEqual({ role: "system", content: expect.stringContaining("Never ask for another review") });
        }
        yield { type: "message.completed", content: "Ready" };
      },
    };
    const app = await buildApp({ store, aiProvider });
    try {
      const approvalMode = scenario === "manual original" ? "manual" : "auto";
      const started = await app.inject({
        method: "POST", url: "/api/v1/campaigns/camp_demo/ai/threads",
        headers: { "x-user-id": player, "idempotency-key": "start-retry" },
        payload: { prompt: "Remember and send", approvalMode, contextScopes: ["public"],
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === campaignId)!.updatedAt },
      });
      expect(started.statusCode, started.body).toBe(200);
      expect(started.json().thread.approvalMode).toBe(approvalMode);
      const thread = store.state.aiThreads.find((item) => item.id === started.json().thread.id)!;
      if (scenario === "legacy original") delete thread.approvalMode;
      if (scenario === "permission withdrawn") {
        const active = store.state.permissionGrants.find((row) => row.id === grant.id)!;
        active.permissions = active.permissions.filter((name) => name !== "ai.applyChanges");
      }
      if (scenario === "policy changed") delete thread.policyRevision;
      const pending = createTimestamped("prop", {
        campaignId, sourceId: thread.id, createdByType: "ai" as const, createdByUserId: player,
        title: "Other draft", summary: "Leave pending", status: "pending" as const,
        changesJson: [], diffJson: {}, approvalRequired: true,
      });
      store.state.proposals.push(pending);

      const text = "The signal at dawn";
      const retry = async (toolName: string, input: Record<string, unknown>) => {
        const call = createTimestamped("tool", {
          threadId: thread.id, toolName, input, output: { error: "tool_failed" }, status: "failed" as const,
        });
        store.state.aiToolCalls.push(call);
        const request = (dryRun: boolean) => ({
          method: "POST" as const, url: `/api/v1/campaigns/camp_demo/ai/tool-calls/${call.id}/retry`,
          headers: { "x-user-id": scenario === "different user" ? gm : player, "idempotency-key": `retry-${toolName}-${dryRun}` },
          payload: { expectedUpdatedAt: call.updatedAt, dryRun, ...(scenario !== "manual retry" && { approvalMode: "auto" }) },
        });
        const preview = await app.inject(request(true));
        expect(preview.statusCode, preview.body).toBe(200);
        expect(preview.json()).toMatchObject({ matched: 1, retried: 0 });
        const response = await app.inject(request(false));
        expect(response.statusCode, response.body).toBe(200);
        expect(response.json()).toMatchObject({ completed: 1, failed: 0 });
        const repeated = await app.inject(request(false));
        expect(repeated.statusCode, repeated.body).toBe(200);
        const resultId = store.state.aiToolCalls.find((item) => item.id === call.id)!.retry!.resultCallId;
        const completed = store.state.aiToolCalls.find((item) => item.id === resultId)!;
        expect(completed.status).toBe("completed");
        return completed.output;
      };

      const output = await retry("send_chat_message", { body: text });
      const drafts = store.state.proposals.filter((item) => item.sourceId === thread.id && item.id !== pending.id);
      expect(drafts).toHaveLength(1);
      const draft = drafts[0]!;
      expect(output).toMatchObject({ proposalId: draft.id, approvalRequired: !automatic });
      expect(draft.status).toBe(automatic ? "applied" : "pending");
      expect(store.state.chat.filter((message) => message.body === text)).toHaveLength(automatic ? 1 : 0);
      const memory = await retry("create_memory", { text, visibility: "public" });
      const facts = store.state.aiMemory.filter((fact) => fact.text === text);
      expect(facts).toHaveLength(1);
      expect(facts[0]!.status).toBe(automatic ? "approved" : "candidate");
      expect(store.state.auditLogs.filter((log) => log.targetId === facts[0]!.id && log.action === "ai.memory.approve")).toHaveLength(automatic ? 1 : 0);
      if (automatic) {
        expect(output).toMatchObject({ autoApplied: true, autoAppliedProposal: { proposal: { status: "applied" } } });
        expect(memory).toMatchObject({ autoApproved: true });
      } else {
        expect(output).not.toHaveProperty("autoApplied");
        expect(memory).not.toHaveProperty("autoApproved");
      }
      expect(store.state.proposals.find((item) => item.id === pending.id)?.status).toBe("pending");
      expect(Boolean(store.state.aiThreads.find((item) => item.id === thread.id)?.hasAppliedChanges)).toBe(automatic);
      if (scenario === "manual retry") {
        Object.assign(draft, { status: "approved", approvalRequired: false });
        await retry("apply_approved_proposal", { proposalId: draft.id });
        expect(store.state.chat.filter((message) => message.body === text)).toHaveLength(1);
        expect(store.state.aiToolCalls.some((item) => item.status === "started" && item.threadId === thread.id)).toBe(false);
        expect(store.state.aiThreads.find((item) => item.id === thread.id)?.hasAppliedChanges).toBe(true);
      }
    } finally {
      await app.close();
    }
  });

  it.each([
    { lifecycle: "no events", status: 502 },
    { lifecycle: "start only", status: 428 },
    { lifecycle: "out of order", status: 502 },
  ])("records each applied result once when a provider stops with $lifecycle", async ({ lifecycle, status }) => {
    const store = new MemoryStateStore();
    let attempts = 0;
    const args = { text: "Keep the gate closed", visibility: "public" };
    const second = { ...args, text: "Watch the river" };
    const aiProvider: AiProvider = {
      id: "interrupted", label: "Interrupted", executesToolsInTurn: true,
      async *stream(request) {
        attempts++;
        if (lifecycle !== "no events") yield { type: "tool.started", toolName: "create_memory", input: args };
        if (lifecycle === "out of order") {
          yield { type: "tool.started", toolName: "create_memory", input: second };
          const output = await request.executeTool!("create_memory", second);
          yield { type: "tool.completed", toolName: "create_memory", output };
        }
        await request.executeTool!("create_memory", args);
        if (status === 428) throw Object.assign(new Error("Sign in"), { code: "codex_auth_required", login: { type: "chatgpt" } });
        throw new Error("Lost connection");
      },
    };
    const app = await buildApp({ store, aiProvider });
    try {
      const response = await app.inject({
        method: "POST", url: "/api/v1/campaigns/camp_demo/ai/threads",
        headers: { "x-user-id": gm, "idempotency-key": "interrupted-turn" },
        payload: { prompt: "Remember the watch", approvalMode: "auto",
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === campaignId)!.updatedAt },
      });
      expect(response.statusCode, response.body).toBe(status);
      expect(attempts).toBe(1);
      const { thread } = response.json();
      const count = lifecycle === "out of order" ? 2 : 1;
      expect(thread).toMatchObject({ status: "failed", hasAppliedChanges: true, retryAttempts: 0, toolCallCount: count });
      expect(store.state.aiThreads.find((row) => row.id === thread.id)?.hasAppliedChanges).toBe(true);
      const calls = store.state.aiToolCalls.filter((row) => row.threadId === thread.id);
      expect(calls).toHaveLength(count);
      const facts = store.state.aiMemory.filter((fact) => [args.text, second.text].includes(fact.text));
      expect(facts).toHaveLength(count);
      for (const fact of facts) {
        expect(fact.status).toBe("approved");
        expect(calls).toContainEqual(expect.objectContaining({
          status: "completed",
          input: expect.objectContaining({ text: fact.text }),
          output: expect.objectContaining({ autoApproved: true, memoryId: fact.id }),
        }));
      }
    } finally {
      await app.close();
    }
  });

  it("pairs failed and duplicate tool reports with the right inputs even if starts are missing", async () => {
    const store = new MemoryStateStore();
    const first = { text: "First", visibility: "public" };
    const invalid = { text: "", visibility: "public" };
    const last = { text: "Last", visibility: "public" };
    const aiProvider: AiProvider = {
      id: "reports", label: "Reports", executesToolsInTurn: true,
      async *stream(request) {
        const toolName = "create_memory";
        yield { type: "tool.started", toolName, input: first };
        yield { type: "tool.started", toolName, input: invalid };
        const output = await request.executeTool!(toolName, invalid);
        yield { type: "tool.completed", toolName, output };
        yield { type: "tool.completed", toolName, output };
        for (const input of [first, last]) {
          yield { type: "tool.completed", toolName, output: await request.executeTool!(toolName, input) };
        }
        yield { type: "message.completed", content: "Finished" };
      },
    };
    const app = await buildApp({ store, aiProvider });
    try {
      const response = await app.inject({
        method: "POST", url: "/api/v1/campaigns/camp_demo/ai/threads",
        headers: { "x-user-id": gm, "idempotency-key": "parallel-results" },
        payload: { prompt: "Remember two facts", approvalMode: "auto",
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === campaignId)!.updatedAt },
      });
      expect(response.statusCode, response.body).toBe(200);
      const { thread } = response.json();
      expect(thread.toolCallCount).toBe(3);
      expect(store.state.aiToolCalls.filter((call) => call.threadId === thread.id)).toMatchObject([
        { status: "completed", input: first, output: { autoApproved: true } },
        { status: "failed", input: invalid, output: { error: "invalid_tool_input" } },
        { status: "completed", input: last, output: { autoApproved: true } },
      ]);
    } finally {
      await app.close();
    }
  });

  it("cancels a tool still waiting to write when its provider fails", async () => {
    const store = new MemoryStateStore();
    let pending: Promise<unknown> | undefined;
    const aiProvider: AiProvider = {
      id: "lost-provider", label: "Lost provider", executesToolsInTurn: true,
      async *stream(request) {
        const toolName = "create_memory";
        const input = { text: "Never saved", visibility: "public" };
        yield { type: "tool.started", toolName, input };
        let blocked!: () => void;
        const waiting = new Promise<void>((resolve) => { blocked = resolve; });
        const acquire = DurableMutationCoordinator.prototype.acquire;
        const gate = vi.spyOn(DurableMutationCoordinator.prototype, "acquire")
          .mockImplementationOnce(acquire)
          .mockImplementationOnce(async function (this: DurableMutationCoordinator) {
            const release = await acquire.call(this);
            blocked();
            await new Promise((resolve) => request.signal!.addEventListener("abort", resolve, { once: true }));
            return release;
          });
        try {
          pending = request.executeTool!(toolName, input);
          await waiting;
        } finally {
          gate.mockRestore();
        }
        throw new Error("Provider disconnected");
      },
    };
    const app = await buildApp({ store, aiProvider });
    try {
      const response = await app.inject({
        method: "POST", url: "/api/v1/campaigns/camp_demo/ai/threads",
        headers: { "x-user-id": gm, "idempotency-key": "lost-provider" },
        payload: { prompt: "Keep this", approvalMode: "auto",
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === campaignId)!.updatedAt },
      });
      expect(response.statusCode, response.body).toBe(502);
      expect(await pending).toMatchObject({ error: "tool_cancelled" });
      expect(store.state.aiMemory.some((fact) => fact.text === "Never saved")).toBe(false);
      expect(response.json().thread.hasAppliedChanges).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it("rejects empty memory without approving a placeholder fact", async () => {
    const store = new MemoryStateStore();
    const before = structuredClone(store.state.aiMemory);
    const aiProvider: AiProvider = {
      id: "empty-memory", label: "Empty memory",
      async *stream() {
        yield { type: "tool.started", toolName: "create_memory", input: { text: " \t\n ", visibility: "public" } };
        yield { type: "message.completed", content: "Done" };
      },
    };
    const app = await buildApp({ store, aiProvider });
    try {
      const response = await app.inject({
        method: "POST", url: "/api/v1/campaigns/camp_demo/ai/threads",
        headers: { "x-user-id": gm, "idempotency-key": "empty-memory" },
        payload: { prompt: "Remember this", approvalMode: "auto", expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === campaignId)!.updatedAt },
      });
      expect(response.statusCode, response.body).toBe(200);
      expect(store.state.aiToolCalls.find((call) => call.threadId === response.json().thread.id)?.output).toMatchObject({ error: "invalid_tool_input" });
      expect(store.state.aiMemory).toEqual(before);
    } finally {
      await app.close();
    }
  });

  it("stops showing pending drafts as soon as approval permission is withdrawn", async () => {
    const store = new MemoryStateStore();
    const permissions: PermissionName[] = ["ai.use", "ai.applyChanges"];
    const grant = createTimestamped("grant", { campaignId, subjectType: "user" as const, subjectId: player, permissions });
    store.state.permissionGrants.push(grant);
    const draft = createTimestamped("prop", {
      campaignId, createdByType: "ai" as const, createdByUserId: gm, title: "GM draft", summary: "A hidden plot",
      status: "pending" as const, changesJson: [], diffJson: {}, approvalRequired: true,
    });
    store.state.proposals.push(draft);
    const aiProvider: AiProvider = {
      id: "draft-access", label: "Draft access",
      async *stream() {
        yield { type: "tool.started", toolName: "get_proposal", input: { proposalId: draft.id } };
        store.state.permissionGrants.find((item) => item.id === grant.id)!.permissions = ["ai.use"];
        yield { type: "tool.started", toolName: "get_proposal", input: { proposalId: draft.id } };
        yield { type: "tool.started", toolName: "list_proposals", input: { status: "pending" } };
        yield { type: "message.completed", content: "Done" };
      },
    };
    const app = await buildApp({ store, aiProvider });
    try {
      const response = await app.inject({
        method: "POST", url: "/api/v1/campaigns/camp_demo/ai/threads",
        headers: { "x-user-id": player, "idempotency-key": "proposal-access" },
        payload: { prompt: "Check the drafts", approvalMode: "auto", expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === campaignId)!.updatedAt },
      });
      expect(response.statusCode, response.body).toBe(200);
      const calls = store.state.aiToolCalls.filter((call) => call.threadId === response.json().thread.id);
      expect(calls.map((call) => call.output)).toMatchObject([
        { proposal: { id: draft.id } }, { error: "not_found" }, { proposals: [] },
      ]);
    } finally {
      await app.close();
    }
  });

  it("keeps an earlier draft pending when another turn mentions its ID or tries to apply it", async () => {
    const store = new MemoryStateStore();
    let previousId = "";
    const aiProvider: AiProvider = {
      id: "approval-scope", label: "Approval scope",
      async *stream() {
        if (previousId) {
          yield { type: "tool.started", toolName: "apply_approved_proposal", input: { proposalId: previousId } };
          yield { type: "proposal.created", proposalId: previousId };
          yield { type: "proposal.applied", proposalId: previousId };
          yield { type: "tool.completed", toolName: "create_proposal", output: { proposalId: previousId } };
        }
        yield { type: "tool.started", toolName: "send_chat_message", input: { body: previousId ? "Current message" : "Earlier draft" } };
        yield { type: "message.completed", content: "Done" };
      },
    };
    const app = await buildApp({ store, aiProvider });
    try {
      const turn = async (approvalMode: "auto" | "manual") => {
        const response = await app.inject({
          method: "POST", url: "/api/v1/campaigns/camp_demo/ai/threads",
          headers: { "x-user-id": gm, "idempotency-key": "scope-" + approvalMode },
          payload: { prompt: "Say hello", approvalMode, expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === campaignId)!.updatedAt },
        });
        expect(response.statusCode, response.body).toBe(200);
        return response.json().events as Array<{ type: string; proposalId?: string }>;
      };
      const manual = await turn("manual");
      previousId = manual.find((event) => event.type === "proposal.created")!.proposalId!;
      const automatic = await turn("auto");
      const current = store.state.proposals.find((proposal) => proposal.id !== previousId)!;
      expect(automatic.filter((event) => event.type.startsWith("proposal."))).toEqual([
        { type: "proposal.created", proposalId: current.id }, { type: "proposal.applied", proposalId: current.id },
      ]);
      expect(current.status).toBe("applied");
      expect(store.state.proposals.find((proposal) => proposal.id === previousId)?.status).toBe("pending");
      expect(store.state.chat.some((message) => message.body === "Earlier draft")).toBe(false);
    } finally {
      await app.close();
    }
  });

  it.each([
    { mode: "auto", user: gm, revoke: false, automatic: true },
    { mode: "manual", user: gm, revoke: false, automatic: false },
    { mode: "auto", user: player, revoke: false, automatic: false },
    { mode: "auto", user: player, revoke: true, automatic: false },
  ])("$mode for $user with mid-turn revocation $revoke", async ({ mode, user, revoke, automatic }) => {
    const store = new MemoryStateStore();
    store.state.users.find((user) => user.id === gm)!.serverAdmin = true;
    const permissions: PermissionName[] = ["ai.use", "ai.proposeChanges", "chat.write"];
    if (revoke) permissions.push("ai.applyChanges");
    const grant = createTimestamped("grant", { campaignId, subjectType: "user" as const, subjectId: player, permissions });
    store.state.permissionGrants.push(grant);
    const text = "The bell tower rings at dawn.";
    const aiProvider: AiProvider = {
      id: "approval-test", label: "Approval test",
      async *stream() {
        if (revoke) {
          const active = store.state.permissionGrants.find((item) => item.id === grant.id)!;
          active.permissions = active.permissions.filter((permission) => permission !== "ai.applyChanges");
        }
        yield { type: "tool.started", toolName: "create_memory", input: { text, visibility: "public" } };
        yield { type: "tool.started", toolName: "send_chat_message", input: { body: text } };
        yield { type: "message.completed", content: "Done" };
      },
    };
    const app = await buildApp({ store, aiProvider });
    try {
      const request = {
        method: "POST" as const, url: "/api/v1/campaigns/camp_demo/ai/threads",
        headers: { "x-user-id": user, "idempotency-key": "agent-save" },
        payload: { prompt: "Remember and announce the bell time", approvalMode: mode, surface: "agent_panel",
          expectedUpdatedAt: store.state.campaigns.find((campaign) => campaign.id === campaignId)!.updatedAt },
      };
      const response = await app.inject(request);
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json().thread.approvalMode).toBe(automatic || revoke ? "auto" : "manual");
      const retry = await app.inject(request);
      expect(retry.statusCode, retry.body).toBe(200);
      const facts = store.state.aiMemory.filter((fact) => fact.text === text);
      expect(facts).toHaveLength(1);
      const fact = facts[0]!;
      expect(fact.status).toBe(automatic ? "approved" : "candidate");
      expect(fact.approvedByUserId).toBe(automatic ? gm : undefined);
      expect(store.state.auditLogs.filter((log) => log.targetId === fact.id && log.action === "ai.memory.approve")).toHaveLength(automatic ? 1 : 0);
      const proposals = store.state.proposals.filter((item) => item.sourceId === response.json().thread.id);
      expect(proposals).toHaveLength(1);
      const proposal = proposals[0]!;
      expect(proposal.status).toBe(automatic ? "applied" : "pending");
      expect(store.state.chat.filter((message) => message.body === text)).toHaveLength(automatic ? 1 : 0);
      const output = (name: string) => store.state.aiToolCalls.find((call) => call.threadId === proposal.sourceId && call.toolName === name)?.output;
      expect(output("create_memory")).toMatchObject({ memoryId: fact.id });
      expect(output("send_chat_message")).toMatchObject({ proposalId: proposal.id, approvalRequired: !automatic });
      if (automatic) {
        expect(output("create_memory")).toMatchObject({ autoApproved: true });
        expect(output("send_chat_message")).toMatchObject({ autoApplied: true, autoAppliedProposal: { proposal: { status: "applied", approvalRequired: false } } });
      } else {
        expect(output("create_memory")).not.toHaveProperty("autoApproved");
        expect(output("send_chat_message")).not.toHaveProperty("autoApplied");
      }

      // A failed attempt before the final decision remains inspectable in the audit history.
      appendServerAuditLog(store, user, { campaignId, action: "ai.proposal.apply.failed", targetType: "proposal", targetId: proposal.id });
      const operations = await app.inject({ method: "GET", url: "/api/v1/admin/ai/operations", headers: { "x-user-id": gm } });
      expect(operations.statusCode, operations.body).toBe(200);
      expect(operations.json().proposalReview).toMatchObject({
        approvalRequiredCount: automatic ? 0 : 1, actionRequired: !automatic,
        applyFailureCount: 1, recentApplyFailures: [expect.objectContaining({ proposalId: proposal.id })],
      });
      const outstanding = operations.json().remediationQueue.filter((row: { code: string }) => row.code === "review_ai_proposal_apply_failures");
      expect(outstanding).toHaveLength(automatic ? 0 : 1);
    } finally {
      await app.close();
    }
  });
});
