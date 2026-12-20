import { describe, expect, it, vi } from "vitest";
import { workspaceSelectionMatches } from "./realtime-refresh.js";
import { settleWorkspaceLoreLoad, workspaceLoreCallbacks } from "./workspace-lore-load.js";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe("workspaceLoreCallbacks", () => {
  it("checks the active session before refreshing, reloading or reporting the result", async () => {
    const deferredRefresh = deferred<void>();
    let active = false;
    const refresh = vi.fn(() => deferredRefresh.promise);
    const reload = vi.fn();
    const status = vi.fn();
    const callbacks = workspaceLoreCallbacks({ current: () => active, refresh, reload, status });
    await callbacks.onRefreshSharedState();
    expect(refresh).not.toHaveBeenCalled();
    active = true;
    const pending = callbacks.onRefreshSharedState();
    active = false;
    deferredRefresh.resolve();
    await pending;
    callbacks.onStatus("Secret handout saved");
    expect(refresh).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
    expect(status).not.toHaveBeenCalled();
    active = true;
    await callbacks.onRefreshSharedState();
    callbacks.onStatus("Entry saved");
    expect(reload).toHaveBeenCalledOnce();
    expect(status).toHaveBeenCalledExactlyOnceWith("Entry saved");
  });
});

describe("settleWorkspaceLoreLoad", () => {
  it("commits a result while the requesting workspace remains selected", async () => {
    const pending = deferred<string[]>();
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const completion = settleWorkspaceLoreLoad(pending.promise, () => true, onSuccess, onError);

    pending.resolve(["current world"]);
    await completion;

    expect(onSuccess).toHaveBeenCalledWith(["current world"]);
    expect(onError).not.toHaveBeenCalled();
  });

  it("drops success and error completions after selection changes but before effect cleanup", async () => {
    const requestedWorkspace = { campaignId: "campaign-a", userId: "user-a" };
    let selectedWorkspace = requestedWorkspace;
    const requestIsCurrent = () => workspaceSelectionMatches(requestedWorkspace, selectedWorkspace);
    const successPending = deferred<string[]>();
    const errorPending = deferred<string[]>();
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const successCompletion = settleWorkspaceLoreLoad(successPending.promise, requestIsCurrent, onSuccess, onError);
    const errorCompletion = settleWorkspaceLoreLoad(errorPending.promise, requestIsCurrent, onSuccess, onError);

    selectedWorkspace = { campaignId: "campaign-b", userId: "user-a" };
    successPending.resolve(["stale world"]);
    errorPending.reject(new Error("stale handout failure"));
    await Promise.all([successCompletion, errorCompletion]);

    expect(onSuccess).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });
});
