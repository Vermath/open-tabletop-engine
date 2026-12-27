import type { Combat, CombatAction } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { validateCombatSetup } from "./combat-setup.js";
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
  snapshot.session!.user.id = "gm";
  snapshot.session!.session!.userId = "gm";
  snapshot.members[0]!.userId = "gm";
  snapshot.members[0]!.user.id = "gm";
  const selectedScene = snapshot.scenes[0]!;
  const { campaignId, id: sceneId } = selectedScene;
  snapshot.membershipScope = { campaignId, userId: "gm", sessionEpoch: api.getSessionTransportEpoch() };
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
  const setLastDndRulesUndo = vi.fn();
  const setStatus = vi.fn();
  const setQuietStatus = vi.fn();
  const reportReviewResult = vi.fn();
  let session!: ReturnType<typeof useCombatSession>;
  function Probe() {
    const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    session = useCombatSession({
      activeCombat: snapshot.combats[0], selectedScene, snapshotRef, setSnapshot: vi.fn(),
      realtimeSelectionRef, requests, records, refresh, invalidateInFlightRefreshes: vi.fn(),
      hasPermission: () => true, showCombatTracker, selectSingleToken,
      setLastDndRulesUndo, setStatus, setQuietStatus, reportReviewResult, reportError: vi.fn()
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { session, combat, realtimeSelectionRef, records, selectSingleToken, showCombatTracker, refresh, get, snapshot, setLastDndRulesUndo, setStatus, setQuietStatus, reportReviewResult };
}

afterEach(() => vi.restoreAllMocks());

function characterSetup() {
  const fixture = sessionFixture(true);
  const { snapshot, combat } = fixture;
  for (const token of snapshot.tokens) {
    token.actorId = "actor-" + token.id;
    snapshot.actors.push({
      id: token.actorId, name: token.name, campaignId: combat.campaignId,
      systemId: "dnd-5e-srd", type: "character", data: {}, permissions: {}, createdAt: timestamp, updatedAt: timestamp
    });
  }
  const selection = validateCombatSetup({
    seat: snapshot.members[0], actors: snapshot.actors, tokens: snapshot.tokens, selectedTokenIds: setup.tokenIds,
    initiativeDrafts: { a: "0" }, rollCharacterInitiative: true, rollNpcInitiative: false,
    surprisedTokenIds: ["a", "b"]
  }).submission!;
  expect(selection.characterRolls).toEqual({ b: { actorId: "actor-b", hidden: false } });
  return { ...fixture, input: { ...selection, idempotencyKey: "characters" } };
}

describe("combat session commands", () => {
  function pendingAction(combat: Combat) {
    const action: CombatAction = {
      id: "incoming", campaignId: combat.campaignId, combatId: combat.id, actorId: "archer", actorName: "Archer",
      rollId: "sword", actionLabel: "Sword", targetActorIds: ["hero"], applyEffect: true, consumeResources: true,
      status: "pending_gm", requestedByUserId: "gm", createdAt: timestamp, updatedAt: timestamp, expectedCombatUpdatedAt: timestamp,
      actorUpdates: [], rolls: [], preparedPreviewKey: "review-key",
      expectedActorUpdatedAt: { archer: timestamp, hero: timestamp }, expectedItemUpdatedAt: {},
    };
    combat.actions = [action];
    return action;
  }

  function pendingDefense(combat: Combat) {
    const action = pendingAction(combat);
    action.defense = { actorId: "hero", actorName: "Hero", shieldSlots: [1], uncannyDodge: false };
    return action;
  }

  it("retries the same GM confirmation on its original revision but only rejects an undone action at the live revision", async () => {
    const { session, combat, refresh, snapshot, setLastDndRulesUndo, setStatus, reportReviewResult } = sessionFixture();
    const action = pendingAction(combat);
    const undo = { mutationId: "resolve", expectedCombatUpdatedAt: later };
    const post = vi.spyOn(api, "apiPost").mockRejectedValueOnce(new Error("Lost receipt")).mockResolvedValue({ undo });
    await expect(session.confirmCombatAction(combat, action)).rejects.toThrow("Lost receipt");
    refresh.mockImplementationOnce(async () => {
      snapshot.combats = [{
        ...combat, updatedAt: "2026-07-17T12:00:01.100Z", // a table effect followed this action
        actions: [{ ...action, status: "confirmed", updatedAt: later, confirmedAt: later }]
      }];
      return snapshot;
    });
    await session.confirmCombatAction(combat, action);
    expect(post.mock.calls[0]).toEqual(["/api/v1/combats/fight/actions/incoming/confirm", {
      expectedUpdatedAt: timestamp, expectedActorUpdatedAt: action.expectedActorUpdatedAt, expectedItemUpdatedAt: {}
    }, { idempotencyKey: expect.any(String) }]);
    expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
    expect(setLastDndRulesUndo).toHaveBeenCalledWith(undo);
    expect(reportReviewResult).toHaveBeenCalledExactlyOnceWith("Sword confirmed");
    expect(setStatus).not.toHaveBeenCalledWith("Sword confirmed");

    const restored = { ...combat, updatedAt: "2026-07-17T12:00:02.000Z" };
    snapshot.combats = [restored];
    await session.confirmCombatAction(combat, action); // captured Retry
    await session.confirmCombatAction(restored, action);
    expect(post).toHaveBeenCalledTimes(2);
    expect(setLastDndRulesUndo).toHaveBeenCalledOnce();
    expect(setStatus).toHaveBeenLastCalledWith(expect.stringContaining("Combat changed"));
    await session.rejectCombatAction(combat, action);
    expect(reportReviewResult).toHaveBeenLastCalledWith("Sword rejected");
    expect(setStatus).not.toHaveBeenCalledWith("Sword rejected");
    expect(post).toHaveBeenLastCalledWith("/api/v1/combats/fight/actions/incoming/reject",
      { expectedUpdatedAt: restored.updatedAt }, { idempotencyKey: expect.any(String) });
  });

  it("keeps a delayed rejection receipt private to the reviewing seat", async () => {
    const { session, combat, snapshot, reportReviewResult, refresh } = sessionFixture();
    const action = pendingAction(combat);
    vi.spyOn(api, "apiPost").mockImplementationOnce(async () => {
      snapshot.members[0]!.id = "another";
    });
    await session.rejectCombatAction(combat, action);
    expect(reportReviewResult).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("does not advertise a replayed success or a spent undo after the GM restored the pending action elsewhere", async () => {
    const { session, combat, refresh, snapshot, setLastDndRulesUndo, setStatus, reportReviewResult } = sessionFixture();
    const action = pendingAction(combat);
    vi.spyOn(api, "apiPost").mockResolvedValue({ undo: { mutationId: "resolve", expectedCombatUpdatedAt: later } });
    refresh.mockImplementationOnce(async () => {
      snapshot.combats = [{ ...combat, updatedAt: "2026-07-17T12:00:02.000Z" }];
      return snapshot;
    });
    await session.confirmCombatAction(combat, action);
    expect(refresh).toHaveBeenCalledOnce();
    expect(setLastDndRulesUndo).not.toHaveBeenCalled();
    expect(reportReviewResult).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalledWith("Sword confirmed");
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining("Combat changed"));
  });

  it("retries only the read after a confirmed spend, even when realtime removes the pending row", async () => {
    const { session, combat, refresh, snapshot, setLastDndRulesUndo, setStatus, reportReviewResult } = sessionFixture();
    const action = pendingAction(combat);
    const undo = { mutationId: "resolve", expectedCombatUpdatedAt: later };
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ undo });
    refresh.mockRejectedValueOnce(new Error("Offline")).mockRejectedValueOnce(new Error("Still offline"));
    const retry = () => session.confirmCombatAction(combat, action);
    await expect(retry()).rejects.toThrow("Offline");
    await expect(retry()).rejects.toThrow("Still offline");
    expect(post).toHaveBeenCalledOnce();
    expect(setLastDndRulesUndo).not.toHaveBeenCalled();
    snapshot.combats = [{
      ...combat, updatedAt: "2026-07-17T12:00:01.100Z",
      actions: [{ ...action, status: "confirmed", confirmedAt: later, updatedAt: later }]
    }];
    await retry();
    expect(post).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(setLastDndRulesUndo).toHaveBeenCalledExactlyOnceWith(undo);
    expect(reportReviewResult).toHaveBeenCalledExactlyOnceWith("Sword confirmed");
    expect(setStatus).not.toHaveBeenCalledWith("Sword confirmed");
  });

  it("keeps a receipt when a superseded refresh returns the old pending row, but rejects a newer confirmation", async () => {
    const { session, combat, refresh, snapshot, setLastDndRulesUndo, setStatus, reportReviewResult } = sessionFixture();
    const action = pendingAction(combat);
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ undo: { mutationId: "resolve", expectedCombatUpdatedAt: later } });
    const retry = () => session.confirmCombatAction(combat, action);
    await expect(retry()).rejects.toThrow("Retry");
    // A delayed read contains the original confirmation. Realtime has already
    // delivered a second confirmation of the same action following an undo.
    const confirmed: Combat = {
      ...combat, updatedAt: later, actions: [{ ...action, status: "confirmed", confirmedAt: later, updatedAt: later }]
    };
    refresh.mockResolvedValueOnce({ ...snapshot, combats: [confirmed] });
    const newer = "2026-07-17T12:00:03.000Z";
    snapshot.combats = [{
      ...combat, updatedAt: newer, actions: [{ ...action, status: "confirmed", confirmedAt: newer, updatedAt: newer }]
    }];
    await retry();
    expect(post).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(setLastDndRulesUndo).not.toHaveBeenCalled();
    expect(reportReviewResult).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenLastCalledWith(expect.stringContaining("Combat changed"));
  });

  it("does not replace a newer action's Undo when an earlier validation finishes last", async () => {
    const { session, combat, refresh, snapshot, setLastDndRulesUndo, setStatus, reportReviewResult } = sessionFixture();
    const first = pendingAction(combat);
    const confirmed: CombatAction = { ...first, status: "confirmed", confirmedAt: later, updatedAt: later };
    const next: CombatAction = { ...first, id: "next", actionLabel: "Spear", expectedCombatUpdatedAt: later };
    const second = { ...combat, updatedAt: later, actions: [confirmed, next] };
    const newer = "2026-07-17T12:00:02.000Z";
    const undo = { mutationId: "second", expectedCombatUpdatedAt: newer };
    vi.spyOn(api, "apiPost").mockResolvedValueOnce({ undo: { mutationId: "first", expectedCombatUpdatedAt: later } })
      .mockResolvedValueOnce({ undo });
    refresh.mockImplementationOnce(async () => {
      snapshot.combats = [second];
      await session.confirmCombatAction(second, next);
      return snapshot;
    }).mockImplementationOnce(async () => {
      snapshot.combats = [{
        ...combat, updatedAt: newer, actions: [confirmed, { ...next, status: "confirmed", confirmedAt: newer, updatedAt: newer }]
      }];
      return snapshot;
    });
    await session.confirmCombatAction(combat, first);
    expect(setLastDndRulesUndo).toHaveBeenCalledExactlyOnceWith(undo);
    expect(reportReviewResult).toHaveBeenCalledExactlyOnceWith("Spear confirmed");
    expect(setStatus).not.toHaveBeenCalledWith("Spear confirmed");
  });

  it.each(["campaign", "account", "session", "seat"] as const)("ignores a receipt if the %s changes during validation", async (change) => {
    const { session, combat, refresh, snapshot, realtimeSelectionRef, setLastDndRulesUndo, setStatus, reportReviewResult } = sessionFixture();
    const action = pendingAction(combat);
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ undo: { mutationId: "resolve", expectedCombatUpdatedAt: later } });
    refresh.mockRejectedValueOnce(new Error("Offline")).mockImplementationOnce(async () => {
      if (change === "campaign") realtimeSelectionRef.current.campaignId = "another";
      if (change === "account") realtimeSelectionRef.current.userId = "another";
      if (change === "session") snapshot.session!.session!.id = "another";
      if (change === "seat") snapshot.members[0]!.id = "another";
      snapshot.combats = [{
        ...combat, updatedAt: later, actions: [{ ...action, status: "confirmed", confirmedAt: later, updatedAt: later }]
      }];
      return snapshot;
    });
    await expect(session.confirmCombatAction(combat, action)).rejects.toThrow("Offline");
    await session.confirmCombatAction(combat, action);
    expect(post).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(setLastDndRulesUndo).not.toHaveBeenCalled();
    expect(reportReviewResult).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalledWith("Sword confirmed");
  });

  it("uses one seat-bound defense intent across retries and reloads current combat after a replay", async () => {
    const { session, combat, records, refresh } = sessionFixture();
    const action = pendingDefense(combat);
    const post = vi.spyOn(api, "apiPost").mockRejectedValueOnce(new Error("Lost receipt")).mockResolvedValue({ combat });
    const answer = { expectedUpdatedAt: timestamp, expectedUserId: "gm", choice: "shield", slot: 1 } as const;
    await expect(session.defendCombatAction(combat, action, answer)).rejects.toThrow("Lost receipt");
    await session.defendCombatAction(combat, action, answer);
    expect(post.mock.calls[0]).toEqual(["/api/v1/combats/fight/actions/incoming/defense", answer, { idempotencyKey: expect.any(String) }]);
    expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
    expect(refresh).toHaveBeenCalledOnce();
    expect(records.applyCombatToSnapshot).not.toHaveBeenCalled();
  });

  it("never rebases a defense onto a new combat revision or sends an old seat's answer", async () => {
    const { session, combat, realtimeSelectionRef, refresh, snapshot } = sessionFixture();
    const action = pendingDefense(combat);
    const answer = { expectedUpdatedAt: timestamp, expectedUserId: "gm", choice: "pass" } as const;
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ combat });
    snapshot.combats = [{ ...combat, updatedAt: later }];
    await session.defendCombatAction(combat, action, answer);
    await session.defendCombatAction(snapshot.combats[0]!, action, { ...answer, expectedUpdatedAt: later });
    snapshot.combats = [combat];
    realtimeSelectionRef.current.userId = "player";
    await session.defendCombatAction(combat, action, answer);
    expect(post).not.toHaveBeenCalled();
    realtimeSelectionRef.current.userId = "gm";
    const late = session.defendCombatAction(combat, action, answer);
    realtimeSelectionRef.current.userId = "player";
    await late;
    expect(post).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("rechecks a competing GM answer instead of spending a second reaction", async () => {
    const { session, combat, refresh } = sessionFixture();
    const action = pendingDefense(combat);
    const post = vi.spyOn(api, "apiPost").mockRejectedValue(new api.ApiError("Already answered", 409, {}, ""));
    await session.defendCombatAction(combat, action, { expectedUpdatedAt: timestamp, expectedUserId: "gm", choice: "pass" });
    expect(post).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
  });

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

  it("submits only the opted-in blank character for a roll, preserving a zero total and both surprise choices", async () => {
    const { session, input, combat, snapshot } = characterSetup();
    snapshot.tokens[1]!.updatedAt = later;
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ combat, rolls: [], chatMessages: [] });
    await session.startCombat(input);
    expect(post).toHaveBeenCalledExactlyOnceWith(`/api/v1/campaigns/${combat.campaignId}/combats/start`, expect.objectContaining({
      participants: [
        { tokenId: "b", initiativeMode: "character", expectedTokenUpdatedAt: later, surprised: true },
        { tokenId: "a", initiativeMode: "manual", initiative: 0, surprised: true }
      ]
    }), { idempotencyKey: input.idempotencyKey });
  });

  it.each(["actor", "visibility", "type", "access", "campaign"])("cancels a character roll if %s changes while starting", async (change) => {
    const { session, input, snapshot, realtimeSelectionRef } = characterSetup();
    const post = vi.spyOn(api, "apiPost").mockResolvedValue(undefined);
    const pending = session.startCombat({ ...input, rollNpcInitiative: true });
    if (change === "actor") snapshot.tokens[1]!.actorId = snapshot.actors[0]!.id;
    if (change === "visibility") snapshot.tokens[1]!.layer = "gm";
    if (change === "type") snapshot.actors[1]!.type = "npc";
    if (change === "access") snapshot.members[0]!.role = "player";
    if (change === "campaign") realtimeSelectionRef.current.campaignId = "other-dnd-campaign";
    await expect(pending).rejects.toThrow("Review combatants again");
    expect(post).not.toHaveBeenCalled();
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
    const { session, combat, records, selectSingleToken, setQuietStatus, setStatus } = sessionFixture();
    const revised = { ...combat, updatedAt: later };
    const conflict = new api.ApiError("Changed", 409, { code: "stale_write", resourceType: "combat", current: revised }, "");
    const advanced = { ...revised, turnIndex: 1 };
    const patch = vi.spyOn(api, "apiPatch").mockRejectedValueOnce(conflict).mockResolvedValueOnce(advanced);
    await session.advanceCombatTurn(combat, 1);
    expect(patch).toHaveBeenCalledTimes(2);
    expect(patch.mock.calls[1]?.[1]).toEqual({ round: 1, turnIndex: 1, expectedUpdatedAt: later });
    expect(records.applyCombatToSnapshot).toHaveBeenCalledExactlyOnceWith(advanced);
    expect(setQuietStatus).toHaveBeenCalledExactlyOnceWith("Combat updated");
    expect(setStatus).not.toHaveBeenCalled();
    expect(selectSingleToken).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("keeps the turn announcement without adding a second success toast", async () => {
    const { session, combat, setQuietStatus, setStatus } = sessionFixture();
    vi.spyOn(api, "apiPost").mockResolvedValue({ ...combat, turnIndex: 1, updatedAt: later });
    await session.endTurn(combat);
    expect(setQuietStatus).toHaveBeenCalledExactlyOnceWith("Turn ended");
    expect(setStatus).not.toHaveBeenCalled();
  });

  it("still confirms a change to the combat roster", async () => {
    const { session, combat, setQuietStatus, setStatus } = sessionFixture();
    vi.spyOn(api, "apiPatch").mockResolvedValue({ ...combat, combatants: combat.combatants.slice(0, 1), updatedAt: later });
    await session.removeCombatantFromActiveCombat(combat, "two");
    expect(setQuietStatus).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenCalledExactlyOnceWith("Combat roster updated");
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
