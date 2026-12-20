import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { staleDraftPreservedMessage } from "./shared-mutation.js";
import { useWorkspaceRequests, type RefreshWorkspace, type WorkspaceRequests } from "./use-workspace-requests.js";

function requestFixture() {
  const snapshotRef = { current: createBlankCanvasDemoSnapshot() };
  const campaign = snapshotRef.current.campaigns[0]!;
  const selection = { current: { campaignId: campaign.id, userId: "gm", sceneId: "scene" } };
  const refresh = vi.fn<RefreshWorkspace>(async () => snapshotRef.current);
  let requests!: WorkspaceRequests;
  function Probe() {
    requests = useWorkspaceRequests(selection, snapshotRef, refresh);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { requests, selection, snapshotRef, campaign, refresh };
}

afterEach(() => vi.unstubAllGlobals());

async function staleWrite() {
  throw new ApiError("stale", 409, { code: "stale_write" }, "");
}

describe("workspace requests", () => {
  it("reads identity and campaign revision at dispatch and aborts only outstanding work", () => {
    const { requests, selection, snapshotRef, campaign } = requestFixture();
    const first = requests.beginWorkspaceBoundRequest();
    requests.finishWorkspaceBoundRequest(first);
    selection.current.userId = "player";
    snapshotRef.current.campaigns = [{ ...campaign, updatedAt: "2026-08-01T00:00:00Z" }];
    const second = requests.beginWorkspaceBoundRequest();
    expect(second.userId).toBe("player");
    expect(second.campaignUpdatedAt).toBe("2026-08-01T00:00:00Z");
    expect(requests.workspaceBoundRequestIsCurrent(first)).toBe(false);
    expect(requests.workspaceBoundRequestIsCurrent(second)).toBe(true);

    requests.abortWorkspaceRequests();
    expect(first.controller.signal.aborted).toBe(false);
    expect(second.controller.signal.aborted).toBe(true);
    expect(requests.workspaceBoundRequestIsCurrent(second)).toBe(false);
  });

  it("ignores responses crossing an account switch even when the transport cannot abort", async () => {
    const { requests, selection } = requestFixture();
    const apply = vi.fn();
    const completion = requests.runWorkspaceBoundAction(async () => "private result", apply);
    selection.current.userId = "player";
    await completion;
    expect(apply).not.toHaveBeenCalled();
  });

  it("refreshes the current scene for a stale write and preserves unrelated failures", async () => {
    const { requests, selection, campaign, refresh } = requestFixture();
    const conflict = new ApiError("stale", 409, { code: "stale_write" }, "");
    const apply = vi.fn();
    const completion = requests.runWorkspaceBoundAction(async () => { throw conflict; }, apply);
    selection.current.sceneId = "next";
    await expect(completion).rejects.toThrow(staleDraftPreservedMessage);
    expect(refresh).toHaveBeenCalledExactlyOnceWith(campaign.id, "next", { syncStatus: false });
    expect(apply).not.toHaveBeenCalled();

    const denied = new ApiError("forbidden", 403, {}, "");
    await expect(requests.runSharedMutation(async () => { throw denied; })).rejects.toBe(denied);
    await expect(requests.runSharedMutation(async () => { throw conflict; }, "other")).rejects.toBe(conflict);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it.each(["account switch", "campaign switch", "logout"])("drops conflict feedback after a mid-refresh %s", async (change) => {
    const { requests, selection, snapshotRef, refresh } = requestFixture();
    const apply = vi.fn();
    refresh.mockImplementationOnce(async () => {
      if (change === "account switch") selection.current.userId = "player";
      else if (change === "campaign switch") selection.current.campaignId = "other";
      else requests.abortWorkspaceRequests();
      return snapshotRef.current;
    });
    await requests.runWorkspaceBoundAction(staleWrite, apply);
    expect(refresh).toHaveBeenCalledOnce();
    expect(apply).not.toHaveBeenCalled();
  });

  it("keeps the warning across scene navigation and reports a failed refresh in the same workspace", async () => {
    const { requests, selection, snapshotRef, refresh } = requestFixture();
    refresh.mockImplementationOnce(async () => {
      selection.current.sceneId = "next";
      return snapshotRef.current;
    });
    await expect(requests.runSharedMutation(staleWrite)).rejects.toThrow(staleDraftPreservedMessage);
    const offline = new Error("offline");
    refresh.mockRejectedValueOnce(offline);
    await expect(requests.runWorkspaceBoundAction(staleWrite, vi.fn())).rejects.toBe(offline);
  });

  it.each(["before", "during"])("rejects a shared write without returning a receipt when the user changes %s recovery", async (when) => {
    const { requests, selection, snapshotRef, refresh } = requestFixture();
    refresh.mockImplementationOnce(async () => {
      selection.current.userId = "player";
      return snapshotRef.current;
    });
    const pending = requests.runSharedMutation(staleWrite);
    if (when === "before") selection.current.userId = "player";
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(refresh).toHaveBeenCalledTimes(when === "before" ? 0 : 1);
  });

  it("keeps long resource paths local and retries independently across scopes", () => {
    const { requests } = requestFixture();
    vi.stubGlobal("window", { crypto: globalThis.crypto });
    const scope = "rollable-table:draw:/api/v1/campaigns/party/rollable-tables/" + "table-id".repeat(32) + "/draw";
    const intent = { count: 3, visibility: "public" };
    const first = requests.beginAppendMutation(scope, intent);
    const second = requests.beginAppendMutation(scope + "-other", intent);
    expect(first.idempotencyKey).toMatch(/^append:[a-f0-9-]{36}$/);
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(requests.beginAppendMutation(scope, intent)).toBe(first);
    expect(requests.beginAppendMutation(scope + "-other", intent)).toBe(second);
  });

  it("cannot clear a newer append attempt when an older one finishes", () => {
    const { requests } = requestFixture();
    vi.stubGlobal("window", { crypto: globalThis.crypto });
    const first = requests.beginAppendMutation("invite", { email: "one@example.test" });
    const second = requests.beginAppendMutation("invite", { email: "two@example.test" });
    requests.completeAppendMutation("invite", first);
    expect(requests.beginAppendMutation("invite", { email: "two@example.test" })).toBe(second);
    requests.completeAppendMutation("invite", second);
    expect(requests.beginAppendMutation("invite", { email: "two@example.test" }).idempotencyKey).not.toBe(second.idempotencyKey);
  });
});
