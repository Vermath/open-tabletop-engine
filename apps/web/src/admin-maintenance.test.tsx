import type { OrganizationWorkspace } from "@open-tabletop/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, loadAdminMaintenance, loadAdminSnapshot, updateWorkspaceDefaults, type AdminJob, type AdminSnapshot } from "./api.js";
import { applyConfirmedJob, type AdminRefresh } from "./admin-maintenance.js";
import { workspaceDefaultFields } from "./admin-workspace-defaults.js";
import { useWorkspaceAdmin } from "./use-workspace-admin.js";
import { settleWorkspaceBoundAction, type WorkspaceBoundRequest } from "./workspace-bound-action.js";

const hooks = vi.hoisted(() => ({ index: 0, values: [] as unknown[] }));
vi.mock("react", async () => ({
  ...await vi.importActual<typeof import("react")>("react"),
  useEffect: (effect: () => void) => effect(),
  useRef: <T,>(initial: T) => hooks.values[hooks.index++] ??= { current: initial },
  useState: <T,>(initial: T) => {
    const index = hooks.index++;
    if (!(index in hooks.values)) hooks.values[index] = initial;
    return [hooks.values[index], (next: T | ((before: T) => T)) => {
      hooks.values[index] = typeof next === "function" ? (next as (before: T) => T)(hooks.values[index] as T) : next;
    }];
  },
}));
vi.mock("./api.js", async () => ({
  ...await vi.importActual<typeof import("./api.js")>("./api.js"),
  loadAdminSnapshot: vi.fn(), loadAdminMaintenance: vi.fn(), updateWorkspaceDefaults: vi.fn(),
}));

const job = (id: string, status: AdminJob["status"], seconds: number): AdminJob => ({
  id, status, type: "storage.backup", updatedAt: new Date(seconds * 1000).toISOString(),
} as AdminJob);
const queued = job("one", "queued", 1);
const cancelled = job("one", "cancelled", 2);
function report(jobs: AdminJob[] = [queued]) {
  return { jobs, users: [], pluginOperations: { registryRevision: "r1" }, storageOperations: { restoreStateRevision: "before" } } as unknown as AdminSnapshot;
}
function holdMaintenance() {
  type Fields = Awaited<ReturnType<typeof loadAdminMaintenance>>;
  let release!: (fields: Fields) => void;
  vi.mocked(loadAdminMaintenance).mockReturnValueOnce(new Promise<Fields>((resolve) => { release = resolve; }));
  return (row: AdminJob) => release({ jobs: [row], storageOperations: { restoreStateRevision: "after" } } as Fields);
}

// Keep hook state across explicit renders and run the normal workspace guards
// while controlling the order in which HTTP responses reach the panel.
async function open() {
  hooks.values = [];
  const initial = report();
  vi.mocked(loadAdminSnapshot).mockResolvedValue(initial);
  const organization: OrganizationWorkspace = {
    ...workspaceDefaultFields(), name: "Bellwater", id: "org", ownerUserId: "u",
    createdAt: new Date(0).toISOString(), updatedAt: new Date(1000).toISOString()
  };
  const session = { serverAdmin: true, user: { id: "u" }, organization };
  const snapshot = { session, workspaceDefaults: organization };
  const setSnapshot = vi.fn<(apply: (value: typeof snapshot) => typeof snapshot) => void>();
  const invalidateInFlightRefreshes = vi.fn();
  const identity = { userId: "u", campaignId: "c" };
  const runWorkspaceBoundAction = async <T,>(
    task: (request: WorkspaceBoundRequest) => Promise<T>,
    onResult: (result: T, request: WorkspaceBoundRequest) => void | Promise<void>,
  ) => settleWorkspaceBoundAction({ ...identity, campaignUpdatedAt: "", controller: new AbortController() },
    (request) => !request.controller.signal.aborted, task, onResult, () => {});
  const render = () => {
    hooks.index = 0;
    const result = useWorkspaceAdmin({
      snapshot, snapshotRef: { current: snapshot }, setSnapshot, invalidateInFlightRefreshes, requests: { runWorkspaceBoundAction },
      realtimeSelectionRef: { current: identity }, campaignId: "c", currentUserId: "u",
      workspaceMode: "manage", manageCategory: "serverAdmin", blankCanvasDemoOpen: false,
    } as unknown as Parameters<typeof useWorkspaceAdmin>[0]);
    const props = result.adminPanel?.props.children.props as {
      admin?: AdminSnapshot;
      status: string;
      onRefresh(change?: AdminRefresh): Promise<void>;
      onUpdateWorkspaceDefaults(input: Partial<OrganizationWorkspace>): Promise<OrganizationWorkspace | void>;
    } | undefined;
    return { ...props, synced: result.adminSynced, registryRevision: result.registryRevision };
  };
  await render().onRefresh!();
  return { render, initial, session, snapshot, invalidateInFlightRefreshes, setSnapshot };
}

beforeEach(() => vi.resetAllMocks());

describe("confirmed administration results", () => {
  it("supersedes pending workspace reads and updates both copies of the defaults after a save", async () => {
    const { render, snapshot, invalidateInFlightRefreshes, setSnapshot } = await open();
    const { workspaceDefaults: original } = snapshot;
    const patch = { defaultSceneName: "New pier" };
    const saved = { ...original, ...patch, updatedAt: new Date(2000).toISOString() };
    vi.mocked(updateWorkspaceDefaults).mockResolvedValueOnce(saved);
    await expect(render().onUpdateWorkspaceDefaults!(patch)).resolves.toEqual(saved);
    expect(updateWorkspaceDefaults).toHaveBeenCalledWith(
      { ...patch, expectedUpdatedAt: original.updatedAt }, expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(invalidateInFlightRefreshes).toHaveBeenCalledOnce();
    const apply = setSnapshot.mock.calls[0]![0];
    expect(apply(snapshot)).toMatchObject({ workspaceDefaults: saved, session: { organization: saved } });
    const newer = { ...snapshot, workspaceDefaults: { ...original, updatedAt: new Date(3000).toISOString() } };
    const other = { ...snapshot, workspaceDefaults: { ...original, id: "elsewhere" } };
    expect(apply(newer)).toBe(newer);
    expect(apply(other)).toBe(other);
  });

  it("keeps a newer workspace revision when a previous save arrives late", async () => {
    const { render, snapshot, setSnapshot } = await open();
    const patch = { defaultSceneName: "Early ferry" };
    vi.mocked(updateWorkspaceDefaults).mockResolvedValueOnce({
      ...snapshot.workspaceDefaults, ...patch, updatedAt: new Date(2000).toISOString()
    });
    const saving = render().onUpdateWorkspaceDefaults!(patch);
    snapshot.workspaceDefaults = { ...snapshot.workspaceDefaults, defaultSceneName: "Last ferry", updatedAt: new Date(3000).toISOString() };
    await expect(saving).rejects.toThrow("changed elsewhere");
    expect(setSnapshot).not.toHaveBeenCalled();
    expect(render().status).toContain("Review workspace defaults");
  });

  it("refuses to save from an editor belonging to a previous organization", async () => {
    const { render, session, setSnapshot } = await open();
    const save = render().onUpdateWorkspaceDefaults!;
    session.organization = { ...session.organization, id: "another" };
    await expect(save({ defaultSceneName: "Wrong port" })).rejects.toThrow("Reload the workspace");
    expect(updateWorkspaceDefaults).not.toHaveBeenCalled();
    expect(setSnapshot).not.toHaveBeenCalled();
  });

  it("applies a server receipt immediately and supersedes older diagnostics when a retry follows a cancel", async () => {
    const { render, initial } = await open();
    const first = holdMaintenance();
    const cancel = render().onRefresh!({ job: cancelled, previous: queued });
    expect(render().admin?.jobs).toEqual([cancelled]);
    expect(render().synced).toBe(false);
    expect(render().registryRevision).toBeUndefined();
    const second = holdMaintenance();
    const retry = job("one", "queued", 3);
    const retrying = render().onRefresh!({ job: retry, previous: cancelled });
    expect(render().admin?.jobs).toEqual([retry]);
    expect(vi.mocked(loadAdminMaintenance).mock.calls[0]![0]!.signal?.aborted).toBe(true);
    second(retry);
    await retrying;
    first(cancelled);
    await cancel;
    expect(render().admin?.jobs).toEqual([retry]);
    expect(render().admin?.users).toBe(initial.users);
    expect(render().admin?.storageOperations.restoreStateRevision).toBe("after");
    expect(render().synced).toBe(true);
    expect(loadAdminSnapshot).toHaveBeenCalledOnce();
  });

  it("rejects repeated, missing and stale transitions, bounds the ledger and keeps unrelated diagnostics", () => {
    const current = report([cancelled]);
    expect(applyConfirmedJob(current, { job: queued })).toBe(current);
    expect(applyConfirmedJob(current, { job: cancelled, previous: queued })).toBe(current);
    expect(applyConfirmedJob(current, { job: queued, previous: cancelled })).toBe(current);
    expect(applyConfirmedJob(current, { job: job("gone", "cancelled", 4), previous: job("gone", "queued", 1) })).toBe(current);
    const full = report(Array.from({ length: 12 }, (_, n) => job(String(n), "queued", 12 - n)));
    const created = job("new", "queued", 13);
    const next = applyConfirmedJob(full, { job: created });
    expect(next.jobs).toEqual([created, ...full.jobs.slice(0, 11)]);
    expect(next.users).toBe(full.users);
  });

  it("retains confirmed rows on a transient error and requires a complete refresh before reporting synced", async () => {
    const { render } = await open();
    vi.mocked(loadAdminMaintenance).mockRejectedValueOnce(new Error("Unavailable"));
    await expect(render().onRefresh!({ job: cancelled, previous: queued })).rejects.toThrow("Unavailable");
    expect(render().admin?.jobs).toEqual([cancelled]);
    expect(render().synced).toBe(false);
    expect(render().status).toContain("Previous results are out of date and read-only.");
    expect(render().registryRevision).toBeUndefined();
    vi.mocked(loadAdminSnapshot).mockResolvedValueOnce(report([cancelled]));
    await render().onRefresh!("maintenance");
    expect(loadAdminSnapshot).toHaveBeenCalledTimes(2);
    expect(render().synced).toBe(true);
    expect(render().registryRevision).toBe("r1");
  });

  it.each([401, 403])("takes a same-session %s seriously even when its request was superseded", async (code) => {
    const { render } = await open();
    let deny!: (reason: Error) => void;
    vi.mocked(loadAdminMaintenance).mockReturnValueOnce(new Promise((_resolve, reject) => { deny = reject; }));
    const old = render().onRefresh!("maintenance");
    await render().onRefresh!();
    expect(render().synced).toBe(true);
    deny(new ApiError("Access revoked", code, {}, ""));
    await old;
    expect(render().admin).toBeUndefined();
    expect(render().status).not.toContain("Previous results");
    expect(render().synced).toBe(false);
  });

  it("hides all data on loss of authorization and ignores late responses after revocation", async () => {
    const { render, session } = await open();
    vi.mocked(loadAdminMaintenance).mockRejectedValueOnce(new ApiError("Forbidden", 403, {}, ""));
    await render().onRefresh!("maintenance").catch(() => {});
    expect(render().admin).toBeUndefined();
    expect(render().synced).toBe(false);
    await render().onRefresh!();
    const release = holdMaintenance();
    const pending = render().onRefresh!("maintenance");
    session.serverAdmin = false;
    expect(render().admin).toBeUndefined();
    release(cancelled);
    await pending;
    session.serverAdmin = true;
    expect(render().admin).toBeUndefined();
  });
});
