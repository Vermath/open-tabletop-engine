import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { useTokenMutations } from "./use-token-mutations.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";

const timestamp = "2026-07-17T12:00:00.000Z";
const later = "2026-07-17T12:00:01.000Z";

function tokenFixture(blankCanvasDemoOpen = false) {
  const snapshot = createBlankCanvasDemoSnapshot(timestamp);
  const { campaignId, id: sceneId } = snapshot.scenes[0]!;
  snapshot.tokens = ["one", "two"].map((id) => ({
    id, name: id, sceneId, x: 0, y: 0, width: 50, height: 50, rotation: 0, hidden: false, locked: false,
    visionEnabled: false, visionRadius: 0, disposition: "neutral", metadata: {}, targetedByUserIds: ["ally"],
    createdAt: timestamp, updatedAt: timestamp
  }));
  const token = snapshot.tokens[0]!;
  const snapshotRef = { current: snapshot };
  const realtimeSelectionRef = { current: { campaignId, sceneId, userId: "gm" } };
  const refresh = vi.fn(async () => snapshot);
  const setStatus = vi.fn();
  const invalidateInFlightRefreshes = vi.fn();
  let mutations!: ReturnType<typeof useTokenMutations>;
  function Probe() {
    const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    mutations = useTokenMutations({
      selectedToken: token, targetSceneId: sceneId, currentUserId: "gm", blankCanvasDemoOpen,
      snapshotRef, realtimeSelectionRef, requests, refresh, invalidateInFlightRefreshes,
      setSnapshot: (update) => {
        snapshotRef.current = typeof update === "function" ? update(snapshotRef.current) : update;
      },
      setStatus, setQuietStatus: vi.fn(), setActiveTokenLayer: vi.fn(), selectSingleToken: vi.fn()
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { mutations, snapshot, snapshotRef, token, realtimeSelectionRef, refresh, setStatus, invalidateInFlightRefreshes };
}

afterEach(() => vi.restoreAllMocks());

describe("token mutations", () => {
  it("refuses to overwrite another GM's latest aura or marker list and permits a rebase after movement alone", async () => {
    const { mutations, token, snapshotRef, setStatus } = tokenFixture();
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue({ ...token, updatedAt: later });
    const moved = { ...token, x: 50, updatedAt: later };
    snapshotRef.current = { ...snapshotRef.current, tokens: [{ ...moved,
      conditions: [{ id: "leader", name: "Leader" }], auras: [{ id: "guard", name: "Guard", radius: 10 }]
    }] };
    await expect(mutations.updateSelectedToken({ conditions: [] })).resolves.toBe(false);
    await expect(mutations.updateSelectedToken({ auras: [] })).resolves.toBe(false);
    expect(setStatus).toHaveBeenLastCalledWith(expect.stringContaining("Markers changed"));
    expect(patch).not.toHaveBeenCalled();
    snapshotRef.current = { ...snapshotRef.current, tokens: [moved] };
    await expect(mutations.updateSelectedToken({ auras: [] })).resolves.toBe(true);
    expect(patch).toHaveBeenCalledExactlyOnceWith("/api/v1/tokens/one", { auras: [], expectedUpdatedAt: later },
      expect.objectContaining({ signal: expect.any(AbortSignal), idempotencyKey: expect.any(String) }));
  });

  it("keeps other players' targets when adding and clearing demo targets", async () => {
    const { mutations, snapshotRef, refresh } = tokenFixture(true);
    const post = vi.spyOn(api, "apiPost").mockResolvedValue(undefined);
    await mutations.setTokenTargets(["one", "two", "one"], true);
    await mutations.setTokenTarget("one", false);
    expect(snapshotRef.current.tokens.map((token) => token.targetedByUserIds)).toEqual([["ally"], ["ally", "gm"]]);
    expect(post).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("deduplicates group targets and refreshes only once after all confirmed changes", async () => {
    const { mutations, snapshot, snapshotRef, refresh } = tokenFixture();
    const post = vi.spyOn(api, "apiPost");
    for (const token of snapshot.tokens) post.mockResolvedValueOnce({ ...token, updatedAt: later });
    await mutations.setTokenTargets(["one", "", "two", "one"], true);
    expect(post.mock.calls.map(([url]) => url)).toEqual(["/api/v1/tokens/one/target", "/api/v1/tokens/two/target"]);
    expect(snapshotRef.current.tokens.map((token) => token.updatedAt)).toEqual([later, later]);
    expect(refresh).toHaveBeenCalledExactlyOnceWith(snapshot.scenes[0]!.campaignId, snapshot.scenes[0]!.id, { syncStatus: false });
  });

  it("rejects stale queued edits but lets unrelated changes rebase", async () => {
    const { mutations, token, snapshotRef } = tokenFixture();
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue({ ...token, updatedAt: later });
    const current = { ...token, x: 50, notes: "Other GM", name: "New", ownerUserIds: ["one"], updatedAt: later };
    snapshotRef.current = { ...snapshotRef.current, tokens: [current] };
    for (const stale of [{ notes: "" }, { name: "Old" }, { x: 140 }, { width: 90 }, { height: 80 }, { ownerUserIds: [] }])
      await expect(mutations.updateSelectedToken(stale)).resolves.toBe(false);
    expect(patch).not.toHaveBeenCalled();
    await expect(mutations.updateSelectedToken({ elevation: 20 })).resolves.toBe(true);
    expect(patch).toHaveBeenCalledExactlyOnceWith("/api/v1/tokens/one", { elevation: 20, expectedUpdatedAt: later }, expect.anything());
  });

  it("won’t replace an earlier edit on the same queue or a newly issued token", async () => {
    const { mutations, token, snapshot, snapshotRef } = tokenFixture();
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue({ ...token, ownerUserIds: ["first"], updatedAt: later });
    const first = mutations.updateSelectedToken({ ownerUserIds: ["first"] });
    const second = mutations.updateSelectedToken({ ownerUserIds: ["second"] });
    await expect(Promise.all([first, second])).resolves.toEqual([true, false]);
    expect(patch).toHaveBeenCalledOnce();
    mutations.clearTokenQueues();
    snapshotRef.current = { ...snapshot, tokens: [{ ...token, createdAt: later, updatedAt: later }] };
    await expect(mutations.updateSelectedToken({ notes: "Do not copy" })).resolves.toBe(false);
    expect(patch).toHaveBeenCalledOnce();
  });

  it("does not retire note drafts on a mismatched reply or a newer write arriving before the acknowledgement", async () => {
    const { mutations, token, snapshot, snapshotRef } = tokenFixture();
    const written = { ...token, updatedAt: later, notes: "Sent" };
    const replacement = { ...written, updatedAt: "2026-07-17T12:00:02.000Z", notes: "Updated again" };
    vi.spyOn(api, "apiPatch")
      .mockResolvedValueOnce({ ...written, id: "two" })
      .mockImplementationOnce(async () => {
        snapshotRef.current = { ...snapshot, tokens: [replacement] };
        return written;
      });
    await expect(mutations.updateSelectedToken({ notes: "Sent" })).resolves.toBe(false);
    expect(snapshotRef.current.tokens).toEqual(snapshot.tokens);
    await expect(mutations.updateSelectedToken({ notes: "Sent" })).resolves.toBe(false);
    expect(snapshotRef.current.tokens).toEqual([replacement]);
  });

  it("clears actor and image only for explicit nulls, both live and in the local demo", async () => {
    const { mutations, token } = tokenFixture();
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue({ ...token, updatedAt: later });
    await expect(mutations.updateSelectedToken({ actorId: null, imageAssetId: null })).resolves.toBe(true);
    expect(patch).toHaveBeenCalledExactlyOnceWith("/api/v1/tokens/one",
      { actorId: null, imageAssetId: null, expectedUpdatedAt: timestamp }, expect.anything());
    const demo = tokenFixture(true);
    Object.assign(demo.token, { actorId: "hero", imageAssetId: "portrait" });
    await demo.mutations.updateSelectedToken({ imageAssetId: null });
    expect(demo.snapshotRef.current.tokens[0]).toMatchObject({ actorId: "hero", imageAssetId: undefined });
    await demo.mutations.updateSelectedToken({ actorId: null });
    expect(demo.snapshotRef.current.tokens[0]?.actorId).toBeUndefined();
    expect(patch).toHaveBeenCalledOnce();
  });

  it("uses the last confirmed edit for subsequent targets before a new render", async () => {
    const { mutations, token, snapshot, snapshotRef } = tokenFixture();
    vi.spyOn(api, "apiPatch").mockResolvedValue({ ...token, name: "Mira", updatedAt: later });
    const post = vi.spyOn(api, "apiPost").mockResolvedValue(token);
    await mutations.updateSelectedToken({ name: "Mira" });
    snapshotRef.current = snapshot;
    await mutations.setTokenTarget(token.id, true);
    expect(post).toHaveBeenCalledExactlyOnceWith("/api/v1/tokens/one/target", {
      targeted: true, expectedUpdatedAt: later
    }, { idempotencyKey: expect.any(String), signal: expect.any(AbortSignal) });
    expect(mutations.latestAuthoritativeToken(token.id)).toMatchObject({ name: "Mira", updatedAt: later });
  });

  it("ignores pending results for a different player, including the first response of a batch", async () => {
    const { mutations, token, realtimeSelectionRef, invalidateInFlightRefreshes, refresh, setStatus } = tokenFixture();
    const post = vi.spyOn(api, "apiPost").mockImplementation(async () => {
      realtimeSelectionRef.current.userId = "other";
      return { ...token, updatedAt: later };
    });
    await mutations.setTokenTargets(["one", "two"], true);
    expect(post).toHaveBeenCalledTimes(1);
    expect(invalidateInFlightRefreshes).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it("submits one sight update against the inspected revision, refusing a stale draft or failed command", async () => {
    const { mutations, token, snapshotRef, setStatus, refresh } = tokenFixture();
    const patch = vi.spyOn(api, "apiPatch").mockRejectedValue(new Error("Map changed"));
    const update = { visionEnabled: true, visionCone: { angle: 90, facing: 45 }, senses: [{ type: "darkvision" as const, range: 120 }] };
    await expect(mutations.updateSelectedTokenVision({ ...update, expectedUpdatedAt: later })).resolves.toBe(false);
    expect(patch).not.toHaveBeenCalled();
    await expect(mutations.updateSelectedTokenVision({ ...update, expectedUpdatedAt: timestamp })).resolves.toBe(false);
    expect(patch).toHaveBeenCalledExactlyOnceWith("/api/v1/tokens/one", { ...update, expectedUpdatedAt: timestamp },
      expect.objectContaining({ signal: expect.any(AbortSignal), idempotencyKey: expect.any(String) }));
    expect(setStatus).toHaveBeenLastCalledWith("Token vision update failed: Map changed");
    expect(snapshotRef.current.tokens[0]).toEqual(token);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("applies the preview's sight and clears the cone in a local session without sending requests", async () => {
    const { mutations, snapshotRef, refresh } = tokenFixture(true);
    const patch = vi.spyOn(api, "apiPatch");
    const update = { visionEnabled: true, visionCone: { angle: 60, facing: 90 }, senses: [{ type: "truesight" as const, range: 120 }] };
    await expect(mutations.updateSelectedTokenVision({ ...update, expectedUpdatedAt: timestamp })).resolves.toBe(true);
    expect(snapshotRef.current.tokens[0]).toMatchObject(update);
    await expect(mutations.updateSelectedTokenVision({ visionCone: null })).resolves.toBe(true);
    expect(snapshotRef.current.tokens[0]?.visionCone).toBeUndefined();
    expect(snapshotRef.current.tokens[0]?.senses).toEqual(update.senses);
    expect(patch).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("rejects a vision confirmation for a campaign that is no longer open", async () => {
    const { mutations, token, realtimeSelectionRef, invalidateInFlightRefreshes, refresh } = tokenFixture();
    vi.spyOn(api, "apiPatch").mockResolvedValue({ ...token, visionEnabled: true, updatedAt: later });
    const pending = mutations.updateSelectedTokenVision({ visionEnabled: true });
    realtimeSelectionRef.current.campaignId = "other";
    expect(await pending).toBe(false);
    expect(invalidateInFlightRefreshes).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
