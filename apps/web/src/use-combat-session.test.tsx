import type { Combat } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { useCombatSession } from "./use-combat-session.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";

const timestamp = "2026-07-17T12:00:00.000Z";
const later = "2026-07-17T12:00:01.000Z";
const setup = {
  tokenIds: ["b", "a"], manualInitiatives: { a: 12 }, rollNpcInitiative: true,
  surpriseEnabled: true, surprisedTokenIds: ["b"], manualTurnOrder: true, idempotencyKey: "confirmed-start"
};

function sessionFixture(starting = false) {
  const snapshot = createBlankCanvasDemoSnapshot(timestamp);
  const selectedScene = snapshot.scenes[0]!;
  const { campaignId, id: sceneId } = selectedScene;
  const combat: Combat = {
    id: "fight", campaignId, active: true, round: 1, turnIndex: 0,
    combatants: [
      { id: "one", tokenId: "a", name: "Archer", initiative: 12, defeated: false },
      { id: "two", tokenId: "b", name: "Goblin", initiative: 8, defeated: false }
    ],
    createdAt: timestamp, updatedAt: timestamp
  };
  snapshot.tokens = combat.combatants.map(({ tokenId, name }) => ({
    id: tokenId, name, sceneId, x: 0, y: 0, width: 50, height: 50, rotation: 0, hidden: false, locked: false,
    visionEnabled: false, visionRadius: 0, disposition: "neutral", metadata: {}, createdAt: timestamp, updatedAt: timestamp
  }));
  if (!starting) snapshot.combats = [combat];
  const snapshotRef = { current: snapshot };
  const realtimeSelectionRef = { current: { campaignId, sceneId, userId: "gm" } };
  const refresh = vi.fn(async () => snapshot);
  const get = vi.spyOn(api, "apiGet").mockResolvedValueOnce(snapshot.campaigns[0]).mockResolvedValueOnce(snapshot.tokens);
  const records = {
    applyActorToSnapshot: vi.fn(), applyCombatToSnapshot: vi.fn(),
    reconcileStaleWriteConflict: vi.fn(() => true)
  };
  const selectSingleToken = vi.fn();
  const showCombatTracker = vi.fn();
  let session!: ReturnType<typeof useCombatSession>;
  function Probe() {
    const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    session = useCombatSession({
      activeCombat: snapshot.combats[0], selectedScene, snapshotRef, setSnapshot: vi.fn(),
      realtimeSelectionRef, requests, records, refresh, invalidateInFlightRefreshes: vi.fn(),
      hasPermission: () => true, showCombatTracker, selectSingleToken,
      setLastDndRulesUndo: vi.fn(), setStatus: vi.fn(), reportError: vi.fn()
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { session, combat, realtimeSelectionRef, records, selectSingleToken, showCombatTracker, refresh, get, snapshot };
}

afterEach(() => vi.restoreAllMocks());

describe("combat session commands", () => {
  it("keeps reviewed ordering, individual surprise and the encounter reference in a single start request", async () => {
    const { session, combat, refresh, showCombatTracker, records, get, snapshot } = sessionFixture(true);
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ combat, rolls: [], chatMessages: [] });
    session.openEncounterCombatSetup("ambush");
    expect(showCombatTracker).not.toHaveBeenCalled();
    await session.startCombat(setup);
    expect(showCombatTracker).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledExactlyOnceWith(`/api/v1/campaigns/${combat.campaignId}/combats/start`, expect.objectContaining({
      expectedUpdatedAt: timestamp,
      encounterId: "ambush",
      manualTurnOrder: true,
      participants: [
        { tokenId: "b", initiativeMode: "server", surprised: true },
        { tokenId: "a", initiativeMode: "manual", initiative: 12, surprised: false }
      ]
    }), { idempotencyKey: setup.idempotencyKey });
    expect(get.mock.calls).toEqual([[`/api/v1/campaigns/${combat.campaignId}`], [`/api/v1/scenes/${snapshot.scenes[0]!.id}/tokens`]]);
    expect(refresh).toHaveBeenCalledOnce();
    expect(records.applyCombatToSnapshot).toHaveBeenCalledExactlyOnceWith(combat);
    expect(records.applyCombatToSnapshot.mock.invocationCallOrder[0]).toBeLessThan(refresh.mock.invocationCallOrder[0]!);
  });

  it("rechecks scene participants before committing, even when the campaign revision is unchanged", async () => {
    const { session, snapshot, refresh, showCombatTracker } = sessionFixture(true);
    snapshot.tokens[0]!.layer = "map";
    const post = vi.spyOn(api, "apiPost").mockResolvedValue(undefined);
    await expect(session.startCombat(setup)).rejects.toThrow("selected tokens changed");
    expect(post).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(showCombatTracker).not.toHaveBeenCalled();
  });

  it("leaves the new workspace alone if a start response arrives after changing maps", async () => {
    const { session, combat, realtimeSelectionRef, showCombatTracker, selectSingleToken } = sessionFixture(true);
    vi.spyOn(api, "apiPost").mockImplementationOnce(async () => {
      realtimeSelectionRef.current.sceneId = "other";
      return { combat, rolls: [], chatMessages: [] };
    });
    await session.startCombat(setup);
    expect(showCombatTracker).not.toHaveBeenCalled();
    expect(selectSingleToken).not.toHaveBeenCalled();
  });

  it("refuses to start if the scene changes during review", async () => {
    const { session, realtimeSelectionRef } = sessionFixture(true);
    const post = vi.spyOn(api, "apiPost").mockResolvedValue(undefined);
    const pending = session.startCombat(setup);
    realtimeSelectionRef.current.sceneId = "other";
    await expect(pending).rejects.toThrow("The active scene changed");
    expect(post).not.toHaveBeenCalled();
  });

  it("retries an unchanged turn once against the conflict revision", async () => {
    const { session, combat, records, selectSingleToken } = sessionFixture();
    const revised = { ...combat, updatedAt: later };
    const conflict = new api.ApiError("Changed", 409, { code: "stale_write", resourceType: "combat", current: revised }, "");
    const advanced = { ...revised, turnIndex: 1 };
    const patch = vi.spyOn(api, "apiPatch").mockRejectedValueOnce(conflict).mockResolvedValueOnce(advanced);
    await session.advanceCombatTurn(combat, 1);
    expect(patch).toHaveBeenCalledTimes(2);
    expect(patch.mock.calls[1]?.[1]).toEqual({ round: 1, turnIndex: 1, expectedUpdatedAt: later });
    expect(records.applyCombatToSnapshot).toHaveBeenCalledExactlyOnceWith(advanced);
    expect(selectSingleToken).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("avoids double advancement if another client moved the turn", async () => {
    const { session, combat, records } = sessionFixture();
    const current = { ...combat, turnIndex: 1, updatedAt: later };
    const conflict = new api.ApiError("Changed", 409, { code: "stale_write", resourceType: "combat", current }, "");
    const patch = vi.spyOn(api, "apiPatch").mockRejectedValue(conflict);
    await expect(session.advanceCombatTurn(combat, 1)).rejects.toBe(conflict);
    expect(patch).toHaveBeenCalledOnce();
    expect(records.reconcileStaleWriteConflict).toHaveBeenCalledExactlyOnceWith(conflict);
  });
});
