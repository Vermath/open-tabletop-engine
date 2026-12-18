import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadAdminMaintenance, loadAdminSnapshot, storeSession, type AdminSnapshot } from "./api.js";

const paths = {
  users: "users",
  sessions: "sessions",
  emailOutbox: "email-outbox",
  audit: "audit-logs?limit=12",
  jobs: "jobs?limit=12",
  jobOperations: "jobs/operations",
  authOperations: "auth/operations",
  storageOperations: "storage/operations",
  operationsMetrics: "operations/metrics",
  retentionOperations: "retention/operations",
  assetStorage: "assets/storage",
  assetIntegrity: "assets/integrity",
  renderingOperations: "rendering/operations",
  systemOperations: "systems/operations",
  aiOperations: "ai/operations",
  pluginReviews: "plugins/reviews",
  pluginOperations: "plugins/operations",
  scimGroupRoleMappings: "scim/group-role-mappings"
} satisfies Record<keyof AdminSnapshot, string>;

beforeEach(() => {
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => key === "otte:userId" ? "usr_demo_gm" : key === "otte:sessionTransport" ? "cookie" : null,
    setItem: vi.fn(), removeItem: vi.fn()
  });
});

afterEach(() => vi.unstubAllGlobals());

function server() {
  const reads: { path: string; signal: AbortSignal; finish: (response: Response) => void }[] = [];
  let pending = 0;
  let peak = 0;
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    expect(init.credentials).toBe("include");
    expect(new Headers(init.headers).get("authorization")).toMatch(/^Bearer /);
    expect(url.startsWith("/api/v1/admin/")).toBe(true);
    const signal = init.signal!;
    peak = Math.max(peak, ++pending);
    return new Promise<Response>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      reads.push({ path: url.slice("/api/v1/admin/".length), signal, finish: resolve });
    }).finally(() => pending--);
  });
  return {
    reads,
    peak: () => peak,
    waitFor: (count: number) => vi.waitFor(() => expect(reads).toHaveLength(count), { interval: 2, timeout: 3000 })
  };
}

describe("server administration reads", () => {
  it("refreshes the six affected maintenance diagnostics together, with ledger and storage in the first wave", async () => {
    const { reads, waitFor } = server();
    const published = vi.fn();
    const result = loadAdminMaintenance().then(published);
    await waitFor(4);
    expect(reads.map((read) => read.path)).toEqual([paths.jobs, paths.jobOperations, paths.storageOperations, paths.audit]);
    for (const read of reads.slice(1)) read.finish(Response.json(read.path));
    await waitFor(6);
    for (const read of reads.slice(4)) read.finish(Response.json(read.path));
    expect(published).not.toHaveBeenCalled();
    reads[0]!.finish(Response.json(paths.jobs));
    await result;
    expect(published).toHaveBeenCalledExactlyOnceWith({
      jobs: paths.jobs, jobOperations: paths.jobOperations, storageOperations: paths.storageOperations,
      audit: paths.audit, retentionOperations: paths.retentionOperations, operationsMetrics: paths.operationsMetrics,
    });
  });

  it("keeps four connections busy as they free up and publishes exactly one complete report", async () => {
    const { reads, waitFor, peak } = server();
    const published = vi.fn();
    const result = loadAdminSnapshot().then(published);
    await waitFor(4);
    // Hold the first response. The other workers must keep taking new reads.
    for (let i = 1; i < Object.keys(paths).length; i++) {
      const read = reads[i]!;
      read.finish(Response.json(read.path));
      if (i + 4 <= Object.keys(paths).length) await waitFor(i + 4);
    }
    expect(peak()).toBe(4);
    expect(published).not.toHaveBeenCalled();
    const first = reads[0]!;
    first.finish(Response.json(first.path));
    await result;
    expect(published).toHaveBeenCalledExactlyOnceWith(paths);
  });

  it.each([401, 403])("preserves a %s even if a superseding read interrupts its response body", async (status) => {
    const { reads, waitFor } = server();
    const result = loadAdminMaintenance();
    await waitFor(4);
    const response = new Response(null, { status });
    vi.spyOn(response, "text").mockRejectedValue(new DOMException("Superseded", "AbortError"));
    reads[0]!.finish(response);
    await expect(result).rejects.toMatchObject({ status, message: "Server administration access denied." });
  });

  it("propagates an authorization failure and cancels siblings without dispatching the queue", async () => {
    const { reads, waitFor } = server();
    const result = loadAdminSnapshot();
    await waitFor(4);
    reads[1]!.finish(Response.json({ message: "No admin access" }, { status: 403 }));
    await expect(result).rejects.toMatchObject({ status: 403, message: "No admin access" });
    expect(reads).toHaveLength(4);
    expect(reads.every((read) => read.signal.aborted)).toBe(true);
  });

  it("honors preflight and in-flight workspace cancellation", async () => {
    const { reads, waitFor } = server();
    const controller = new AbortController();
    const result = loadAdminSnapshot({ signal: controller.signal });
    await waitFor(4);
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    await expect(loadAdminSnapshot({ signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(reads).toHaveLength(4);
  });

  it("discards the report and stops dispatch after a session rotation for the same account", async () => {
    const { reads, waitFor } = server();
    const result = loadAdminSnapshot();
    await waitFor(4);
    storeSession({ user: { id: "usr_demo_gm" } } as Parameters<typeof storeSession>[0]);
    reads[0]!.finish(Response.json([]));
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(reads).toHaveLength(4);
    expect(reads.every((read) => read.signal.aborted)).toBe(true);
  });
});
