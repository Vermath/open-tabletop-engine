import type { Actor, Combat } from "@open-tabletop/core";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { upsertNewestRealtimeRecord } from "./realtime-snapshot-delta.js";
import { useActorRecords } from "./use-actor-records.js";
import { useCombatSession } from "./use-combat-session.js";
import { type SnapshotUpdates, useWorkspaceRequests } from "./use-workspace-requests.js";

const start = "2026-07-17T12:00:01.000Z";
const revision = "2026-07-17T12:00:02.000Z";
const newest = "2026-07-17T12:00:03.000Z";

function stale(current: Combat) {
  const body = { code: "stale_write", resourceType: "combat", current };
  return new api.ApiError("Concurrent update.", 409, body, JSON.stringify(body));
}

function fixture() {
  vi.stubGlobal("window", { crypto: globalThis.crypto });
  const snapshot = createBlankCanvasDemoSnapshot(start);
  const { campaignId, id: sceneId } = snapshot.scenes[0]!;
  const actor: Actor = {
    id: "hero", campaignId, systemId: "dnd-5e-srd", name: "Jade", type: "hero", permissions: {},
    data: {}, createdAt: start, updatedAt: revision
  };
  const combat: Combat = {
    id: "battle", campaignId, active: true, turnIndex: 0, round: 1, createdAt: start, updatedAt: start,
    combatants: [
      { id: "first", initiative: 12, defeated: false, actorId: actor.id, tokenId: "a", name: actor.name },
      { id: "second", initiative: 8, defeated: false, tokenId: "b", name: "Raven" },
    ],
  };
  snapshot.actors = [actor];
  snapshot.combats = [combat];
  const snapshotRef = { current: snapshot };
  const setSnapshot: SnapshotUpdates["setSnapshot"] = update => {
    snapshotRef.current = typeof update === "function" ? update(snapshotRef.current) : update;
  };
  const realtimeSelectionRef = { current: { userId: "gm", campaignId, sceneId } };
  const state = { snapshotRef, setSnapshot, realtimeSelectionRef, invalidateInFlightRefreshes: vi.fn(), setStatus: vi.fn() };
  const refresh = vi.fn(async () => snapshotRef.current);
  let actions!: ReturnType<typeof useCombatSession>;
  function Probe() {
    const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    const records = useActorRecords(state);
    actions = useCombatSession({
      ...state, requests, records, refresh, activeCombat: combat, hasPermission: () => true,
      selectInspectorTab: vi.fn(), selectSingleToken: vi.fn(), reportError: vi.fn(), setLastDndRulesUndo: vi.fn()
    });
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  return { ...state, actor, combat, actions };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("combat revision handling", () => {
  it("sends both revisions when changing the combatant and the character sheet together", async () => {
    const { actions, combat, actor } = fixture();
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(combat);
    await actions.updateCombatant(combat, "first", { defeated: true });
    expect(patch.mock.calls[0]?.[1]).toEqual({
      defeated: true, syncActorSheet: true, expectedUpdatedAt: combat.updatedAt, expectedActorUpdatedAt: actor.updatedAt
    });
  });

  it("rebases the exact next turn once after a non-turn edit", async () => {
    const { actions, combat, snapshotRef } = fixture();
    const later = { ...combat, updatedAt: revision };
    const result = { ...combat, updatedAt: newest, turnIndex: 1 };
    const patch = vi.spyOn(api, "apiPatch").mockRejectedValueOnce(stale(later)).mockResolvedValueOnce(result);
    await actions.advanceCombatTurn(combat, 1);
    expect(patch.mock.calls.map(call => call[1])).toEqual([start, revision].map(expectedUpdatedAt => ({
      expectedUpdatedAt, turnIndex: 1, round: 1
    })));
    expect(snapshotRef.current.combats).toEqual([result]);
  });

  it.each(["swapped", "defeated", "ended", "advanced"] as const)("does not advance again after a %s turn or roster", async change => {
    const { actions, combat, snapshotRef, setStatus } = fixture();
    const current = structuredClone({ ...combat, updatedAt: revision });
    if (change === "swapped") current.combatants.reverse();
    if (change === "defeated") current.combatants[1]!.defeated = true;
    if (change === "ended") current.active = false;
    if (change === "advanced") current.turnIndex = 1;
    const patch = vi.spyOn(api, "apiPatch").mockRejectedValue(stale(current));
    await expect(actions.advanceCombatTurn(combat, 1)).rejects.toThrow("Concurrent update");
    expect(patch).toHaveBeenCalledOnce();
    expect(snapshotRef.current.combats).toEqual([current]);
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining("review and retry"));
  });

  it("ignores a delayed conflict after a newer live turn instead of restoring and advancing it", async () => {
    const { actions, combat, snapshotRef } = fixture();
    const live = { ...combat, turnIndex: 1, updatedAt: newest };
    const patch = vi.spyOn(api, "apiPatch").mockImplementation(async () => {
      snapshotRef.current.combats = [live];
      throw stale({ ...combat, updatedAt: revision });
    });
    await expect(actions.advanceCombatTurn(combat, 1)).rejects.toThrow("Concurrent update");
    expect(snapshotRef.current.combats).toEqual([live]);
    await expect(actions.advanceCombatTurn(combat, 1)).rejects.toThrow("turn order changed");
    expect(patch).toHaveBeenCalledOnce();
  });

  it("does not send a retry from a different account", async () => {
    const { actions, combat, realtimeSelectionRef, setStatus } = fixture();
    const patch = vi.spyOn(api, "apiPatch").mockImplementation(async () => {
      realtimeSelectionRef.current.userId = "other";
      throw stale({ ...combat, updatedAt: revision });
    });
    await actions.advanceCombatTurn(combat, 1);
    expect(patch).toHaveBeenCalledOnce();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it("retries an unconfirmed reward with the same key and applies only the still-current part of the receipt", async () => {
    const { actions, combat, actor, snapshotRef } = fixture();
    const updated = { ...combat, updatedAt: revision };
    const live = { ...actor, updatedAt: newest, name: "Live edit" };
    const post = vi.spyOn(api, "apiPost").mockRejectedValueOnce(new Error("Lost response")).mockResolvedValueOnce({
      combat: updated, actors: [actor], reward: { totalXp: 10, xpPerActor: 10, totalGp: 0, loot: [] }
    });
    await expect(actions.awardPartyXp(10)).rejects.toThrow("Lost response");
    snapshotRef.current.actors = [live];
    await actions.awardPartyXp(10);
    const [first, retry] = post.mock.calls;
    expect(first![1]).toMatchObject({
      expectedUpdatedAt: start, expectedActorUpdatedAt: { hero: revision }, totalXp: 10, recipientActorIds: ["hero"]
    });
    expect(retry![1]).toEqual(first![1]);
    expect(first![2]?.idempotencyKey).toBeTruthy();
    expect(retry![2]?.idempotencyKey).toBe(first![2]?.idempotencyKey);
    expect(snapshotRef.current.actors).toEqual([live]);
    expect(snapshotRef.current.combats).toEqual([updated]);
  });

  it("keeps the newest authoritative combat revision when HTTP and realtime results reorder", () => {
    const current = { id: "combat-1", updatedAt: "2026-07-17T12:00:02.000Z", round: 2 };
    const stale = { id: "combat-1", updatedAt: "2026-07-17T12:00:01.000Z", round: 1 };
    const authoritative = { id: "combat-1", updatedAt: "2026-07-17T12:00:03.000Z", round: 3 };

    expect(upsertNewestRealtimeRecord([current], stale)).toEqual([current]);
    expect(upsertNewestRealtimeRecord([current], authoritative)).toEqual([authoritative]);
  });
});
