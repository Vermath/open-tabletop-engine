import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { campaignPluginActions } from "./campaign-plugin-actions.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";

const plugin = { id: "notes", name: "Notes", installed: false, distribution: { latestVersion: "2.0.0" } };

function fixture() {
  vi.stubGlobal("window", { crypto: globalThis.crypto });
  const snapshotRef = { current: createBlankCanvasDemoSnapshot() };
  const campaign = snapshotRef.current.campaigns[0]!;
  const realtimeSelectionRef = { current: { campaignId: campaign.id, sceneId: "town", userId: "gm" } };
  const setStatus = vi.fn();
  const refresh = vi.fn(async () => snapshotRef.current);
  let actions!: ReturnType<typeof campaignPluginActions>;
  function Probe() {
    const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    actions = campaignPluginActions({ requests, realtimeSelectionRef, refresh, setStatus });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { actions, campaign, refresh, realtimeSelectionRef, setStatus };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("campaign plugin commands", () => {
  it.each([[true, "awaiting approval"], [false, "ran"]] as const)(
    "keeps the command result visible when approvalRequired is %s",
    async (approvalRequired, result) => {
      const { actions, campaign, refresh, setStatus } = fixture();
      vi.spyOn(api, "apiPost").mockResolvedValue({ approvalRequired });
      await actions.runPluginCommand(plugin, "record");
      expect(setStatus).toHaveBeenCalledExactlyOnceWith("Notes command " + result);
      expect(refresh).toHaveBeenCalledExactlyOnceWith(campaign.id, "town", { syncStatus: false });
    }
  );

  it("reuses an uncertain install attempt only until a matching confirmation", async () => {
    const { actions, campaign } = fixture();
    const post = vi.spyOn(api, "apiPost").mockRejectedValueOnce(new Error("Lost reply")).mockResolvedValue({});
    const install = () => actions.installPlugin(plugin, "2.0.0", ["chat.read"]);
    await expect(install()).rejects.toThrow("Lost reply");
    await install();
    await install();
    expect(post).toHaveBeenCalledWith("/api/v1/campaigns/" + campaign.id + "/plugins/notes/install", {
      version: "2.0.0", permissions: ["chat.read"], expectedUpdatedAt: campaign.updatedAt
    }, { signal: expect.any(AbortSignal), idempotencyKey: expect.any(String) });
    const keys = post.mock.calls.map(([, , options]) => options?.idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[1]).not.toBe(keys[2]);
  });

  it("keeps a successful upgrade distinct from a failed background refresh", async () => {
    const { actions, refresh, setStatus } = fixture();
    vi.spyOn(api, "apiPost").mockResolvedValue({});
    refresh.mockRejectedValueOnce(new Error("offline"));
    await actions.installPlugin({ ...plugin, installed: true }, "2.0.0", []);
    expect(setStatus).toHaveBeenCalledWith("Notes upgraded");
    expect(setStatus).toHaveBeenLastCalledWith(expect.stringContaining("Reload to reconcile plugin state."));
  });

  it("routes a reviewed permission replacement to exactly one installed package and campaign", async () => {
    const { actions, campaign, setStatus } = fixture();
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({});
    await actions.installPlugin({ ...plugin, installed: true, installedVersion: "1.0.0", id: "notes/field #1" }, "1.0.0", ["chat.write"]);
    expect(post).toHaveBeenCalledWith("/api/v1/campaigns/" + campaign.id + "/plugins/notes%2Ffield%20%231/install", {
      version: "1.0.0", permissions: ["chat.write"], expectedUpdatedAt: campaign.updatedAt,
    }, { signal: expect.any(AbortSignal), idempotencyKey: expect.any(String) });
    expect(setStatus).toHaveBeenCalledWith("Notes reinstalled");
  });

  it("ignores a pending approval notice after switching accounts", async () => {
    const { actions, realtimeSelectionRef, refresh, setStatus } = fixture();
    vi.spyOn(api, "apiPost").mockResolvedValue({ approvalRequired: true });
    const pending = actions.runPluginCommand(plugin, "/save");
    realtimeSelectionRef.current.userId = "player";
    await pending;
    expect(refresh).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it("requires a reviewed registry revision before a sync", async () => {
    const { actions, setStatus } = fixture();
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({});
    await actions.syncPluginRegistries();
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining("Refresh server administration"));
    expect(post).not.toHaveBeenCalled();
  });
});
