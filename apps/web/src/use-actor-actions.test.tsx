import type { Actor } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import * as reviews from "./consequence-review.js";
import { useActorActions } from "./use-actor-actions.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";

const timestamp = "2026-07-17T12:00:00.000Z";
const prepared = {
  status: "ready",
  preparation: { preparedPreviewKey: "server-ticket" },
  resolution: {
    commitMode: "preview",
    action: { label: "Longsword", kind: "action" },
    rolls: [{ rollId: "longsword", label: "Longsword attack", formula: "1d20+5" }]
  }
};
const undo = { mutationId: "m1", expectedActorUpdatedAt: { hero: timestamp }, expectedItemUpdatedAt: {} };

function concentrationFixture() {
  const context = actionFixture();
  const { actor, snapshotRef } = context;
  actor.data.rulesEngine = { concentration: { label: "Fear" } };
  const ally = { ...actor, id: "ally", name: "Pearl" };
  snapshotRef.current.actors.push(ally);
  const reason = "Failed DC 10 Constitution save after 3 damage";
  const revisions = { actorUpdatedAt: { hero: timestamp, ally: timestamp }, combatUpdatedAt: { combat: timestamp } };
  const combatant = { id: "piece", name: "Pearl", conditions: ["frightened:2"] };
  const preview = {
    actor, status: "ready",
    preparation: { preparedPreviewKey: "cleanup", actorId: actor.id, request: { reason }, revisions },
    review: {
      reason,
      changes: [
        { actorId: actor.id, reason: "ended", removedEffectIds: ["spell"], removedConditionIds: ["concentration"] },
        { actorId: ally.id, reason: "linked-cleanup", removedEffectIds: [], removedConditionIds: ["frightened"] }
      ],
      actorUpdates: [{ actorId: actor.id, before: { rulesEngine: { activeEffects: [{ id: "spell", label: "Fear" }] } } }],
      combatUpdates: [{ before: { combatants: [combatant] }, after: { combatants: [{ ...combatant, conditions: [] }] } }]
    }
  };
  return { ...context, reason, ally, preview, revisions };
}

function actionFixture(canManageCombat = true) {
  vi.stubGlobal("window", { crypto: globalThis.crypto });
  const snapshot = createBlankCanvasDemoSnapshot(timestamp);
  const { campaignId, id: sceneId } = snapshot.scenes[0]!;
  const actor: Actor = {
    id: "hero", campaignId, systemId: "dnd-5e-srd", name: "Ari", type: "hero", permissions: {},
    data: {}, createdAt: timestamp, updatedAt: timestamp
  };
  snapshot.actors = [actor];
  const snapshotRef = { current: snapshot };
  const realtimeSelectionRef = { current: { campaignId, sceneId, userId: "gm" } };
  const refresh = vi.fn(async () => snapshotRef.current);
  const review = vi.fn(async () => true);
  const choose = vi.fn<ReturnType<typeof reviews.useConsequenceReview>["choose"]>();
  vi.spyOn(reviews, "useConsequenceReview").mockReturnValue({ review, choose, dialog: null });
  const selectInspectorTab = vi.fn();
  const setStatus = vi.fn();
  const notifications = {
    pushToast: vi.fn(), dismissToastAction: vi.fn(), reportError: vi.fn(), setQuietStatus: vi.fn()
  };
  const records = {
    applyActorToSnapshot: vi.fn(), applyCombatToSnapshot: vi.fn(), reconcileStaleWriteConflict: vi.fn(() => false)
  };
  let actions!: ReturnType<typeof useActorActions>;
  function Probe() {
    const requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    actions = useActorActions({
      canManageCombat, campaignId, currentUserId: "gm", selectedActor: actor, diceVisibility: "public", snapshotRef,
      setSnapshot: (update) => {
        snapshotRef.current = typeof update === "function" ? update(snapshotRef.current) : update;
      },
      realtimeSelectionRef, requests, refresh, selectInspectorTab, setStatus, notifications, records
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { actions, actor, review, choose, setStatus, notifications, selectInspectorTab, snapshotRef, realtimeSelectionRef, records, refresh };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("actor decisions", () => {
  it("keeps the system roll confirmation when loading the result", async () => {
    const { actions, setStatus, refresh, realtimeSelectionRef } = actionFixture();
    vi.spyOn(api, "apiPost").mockResolvedValue({});
    await actions.rollSystemCheck();
    const { campaignId, sceneId } = realtimeSelectionRef.current;
    expect(setStatus).toHaveBeenCalledExactlyOnceWith("System roll posted");
    expect(refresh).toHaveBeenCalledExactlyOnceWith(campaignId, sceneId, { syncStatus: false });
  });

  it("confirms linked effects and tracker changes before ending concentration, then offers undo", async () => {
    const { actor, actions, ally, records, notifications, review, reason, preview, revisions } = concentrationFixture();
    const combat = { id: "combat" };
    const post = vi.spyOn(api, "apiPost").mockResolvedValueOnce(preview).mockResolvedValueOnce({
      actor, updatedActors: [actor, ally], updatedCombats: [combat], undo
    });
    const pending = actions.endConcentration(actor, reason);
    expect(await actions.endConcentration(actor, reason)).toBe(false);
    expect(await pending).toBe(true);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0]?.[0]).toBe("/api/v1/actors/hero/concentration/end");
    expect(post.mock.calls[0]?.[1]).toEqual({ prepare: true, reason });
    expect(review).toHaveBeenCalledWith(expect.objectContaining({
      title: "End concentration for Ari?", summary: expect.stringContaining("separate review"),
      sections: [
        expect.objectContaining({ items: [
          expect.objectContaining({ label: "Ari", value: "End concentration on Fear", detail: "Clear Concentration" }),
          expect.objectContaining({ label: "Pearl", detail: "Clear Frightened" }),
        ] }),
        expect.objectContaining({ items: [{ label: "Pearl", value: "Clear frightened:2" }] })
      ]
    }));
    expect(post.mock.calls[1]?.[1]).toEqual({
      preparedPreviewKey: "cleanup", reason,
      expectedActorUpdatedAt: revisions.actorUpdatedAt, expectedCombatUpdatedAt: revisions.combatUpdatedAt
    });
    expect(post.mock.calls[1]?.[2]?.idempotencyKey).not.toBe(post.mock.calls[0]?.[2]?.idempotencyKey);
    expect(records.applyActorToSnapshot.mock.calls).toEqual([[actor], [ally]]);
    expect(records.applyCombatToSnapshot).toHaveBeenCalledWith(combat);
    expect(notifications.pushToast).toHaveBeenCalledWith("Ari ended concentration", "info", 12000,
      expect.objectContaining({ id: undo.mutationId, label: "Undo" }));
  });

  it("cancels on rejection, stale sheets or changing seats during a concentration review", async () => {
    const { actor, actions, review, reason, preview, records, realtimeSelectionRef, notifications } = concentrationFixture();
    const post = vi.spyOn(api, "apiPost").mockResolvedValue(preview);
    review.mockResolvedValueOnce(false);
    expect(await actions.endConcentration(actor, reason)).toBe(false);
    expect(await actions.endConcentration({ ...actor, updatedAt: "older" }, reason)).toBe(false);
    expect(notifications.reportError).toHaveBeenCalledOnce();
    review.mockImplementationOnce(async () => {
      realtimeSelectionRef.current.userId = "another-seat";
      return true;
    });
    expect(await actions.endConcentration(actor, reason)).toBe(false);
    expect(post).toHaveBeenCalledTimes(3);
    expect(review).toHaveBeenCalledTimes(2);
    expect(records.applyActorToSnapshot).not.toHaveBeenCalled();
  });
  it("offers a single group undo for prepared damage and ignores a late result from another table", () => {
    const { actions, actor, notifications, realtimeSelectionRef, records } = actionFixture();
    const second = { ...actor, id: "ally" };
    const result = { applied: true as const, actor, actors: [actor, second], previews: [], rulesMutationId: undo.mutationId, undo };
    actions.applyTypedDamageResult(result);
    expect(records.applyActorToSnapshot.mock.calls).toEqual([[actor], [second]]);
    expect(notifications.setQuietStatus).toHaveBeenCalledWith("Damage applied to 2 characters");
    expect(notifications.pushToast).toHaveBeenCalledWith("Damage applied to 2 characters", "info", 12000,
      expect.objectContaining({ id: undo.mutationId, label: "Undo" }));
    realtimeSelectionRef.current.campaignId = "other";
    actions.applyTypedDamageResult(result);
    expect(notifications.pushToast).toHaveBeenCalledOnce();
    expect(records.applyActorToSnapshot).toHaveBeenCalledTimes(2);
  });
  it("prepares before review and commits only the reviewed ticket against the actor revision", async () => {
    const { actions, actor, review, snapshotRef, notifications } = actionFixture();
    const updated = { ...actor, name: "Ari after action" };
    const post = vi.spyOn(api, "apiPost").mockResolvedValueOnce(prepared).mockResolvedValueOnce({ updatedActors: [updated] });
    await actions.commitActorAction("longsword");
    expect(review).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0]?.[1]).toMatchObject({ prepare: true, commit: false, rollId: "longsword", expectedUpdatedAt: timestamp });
    expect(post.mock.calls[1]?.[1]).toEqual({ preparedPreviewKey: "server-ticket", expectedUpdatedAt: timestamp });
    expect(post.mock.calls[1]?.[2]?.signal).toBe(post.mock.calls[0]?.[2]?.signal);
    expect(snapshotRef.current.actors).toEqual([updated]);
    expect(notifications.reportError).not.toHaveBeenCalled();
  });

  it.each([
    { active: false, manager: false, offerUndo: true },
    { active: true, manager: true, offerUndo: true },
    { active: true, manager: false, offerUndo: false },
  ])("updates the stack and HP with the confirmed one-dose result, combat $active, manager $manager", async ({ active, manager, offerUndo }) => {
    const { actions, actor, review, notifications, snapshotRef } = actionFixture(manager);
    const item = {
      id: "dose", actorId: actor.id, name: "Remedy", type: "item", campaignId: actor.campaignId, systemId: actor.systemId,
      data: { quantity: 2 }, createdAt: timestamp, updatedAt: timestamp,
    };
    snapshotRef.current.items = [item];
    const combatUpdatedAt = active ? timestamp : undefined;
    const input = {
      consumeResources: true, applyEffect: true, oneStep: true, targetActorId: actor.id,
      consumable: {
        actorId: actor.id, actorUpdatedAt: timestamp, targetActorId: actor.id, itemId: item.id, itemUpdatedAt: timestamp,
        combatUpdatedAt, kind: "bonusAction" as const, quantity: 2, formula: "2d4+2", effect: "healing" as const,
      },
    };
    const next = "2026-07-17T12:00:01.000Z";
    const resolution = {
      action: { label: "Remedy", kind: "bonusAction" },
      resourceConsumption: [{ key: item.id, type: "itemQuantity", label: item.name, amount: 1, remaining: 1 }],
      effects: [{ targetActorId: actor.id, targetActorName: actor.name, type: "healing", pool: "hp", before: 2, after: 9 }],
      itemUpdates: [{ ...item, updatedAt: next, data: { quantity: 1 } }],
    };
    const revisions = { itemUpdatedAt: { dose: timestamp }, actorUpdatedAt: { hero: timestamp }, combatUpdatedAt };
    const preview = {
      preparation: { ...prepared.preparation, sourceActorId: actor.id, revisions }, resolution,
      rolls: [{ formula: "2d4+2", total: 7 }],
    };
    const post = vi.spyOn(api, "apiPost").mockResolvedValueOnce(preview).mockResolvedValueOnce({
      actor: { ...actor, updatedAt: next, data: { hp: { current: 9 } } }, resolution,
      undo: { ...undo, expectedCombatUpdatedAt: active ? next : undefined },
    });
    await actions.commitActorAction("item-dose-healing", input);
    expect(review).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[0]?.[1]).not.toHaveProperty("consumable");
    expect(post.mock.calls[1]?.[1]).toEqual({ preparedPreviewKey: "server-ticket", expectedUpdatedAt: timestamp });
    expect(snapshotRef.current.items).toEqual(resolution.itemUpdates);
    expect(snapshotRef.current.actors[0]?.data.hp).toEqual({ current: 9 });
    expect(notifications.pushToast).toHaveBeenCalledWith("Ari · HP 2 → 9 · Remedy · 1 left", "info", 12000,
      offerUndo ? expect.objectContaining({ label: "Undo" }) : undefined);

    post.mockResolvedValueOnce({ ...preview, preparation: {
      ...preview.preparation, revisions: { ...revisions, itemUpdatedAt: { dose: next } },
    } });
    await actions.commitActorAction("item-dose-healing", input);
    expect(post).toHaveBeenCalledTimes(3);
    expect(notifications.reportError).toHaveBeenCalledOnce();
  });

  it("will not bypass an unresolved warning even with one-step use selected", async () => {
    const { actions, review, setStatus } = actionFixture();
    review.mockResolvedValueOnce(false);
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({
      ...prepared, resolution: { ...prepared.resolution, warnings: ["Confirm line of sight"] }
    });
    await actions.commitActorAction("longsword", { oneStep: true });
    expect(review).toHaveBeenCalledOnce();
    expect(post).toHaveBeenCalledOnce();
    expect(setStatus).toHaveBeenCalledWith("Ari action cancelled after review");
  });

  it("requests familiar placement explicitly and retains the ritual choice", async () => {
    const { actions, review } = actionFixture();
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ controlledCreatureHandoff: { actorId: "hero" } });
    await actions.commitActorAction("spell-book-effect", { reviewFamiliar: true, ritualCast: true });
    expect(post).toHaveBeenCalledOnce();
    expect(post.mock.calls[0]![1]).toMatchObject({ prepare: true, commit: false, controlledCreature: {}, ritualCast: true });
    expect(review).not.toHaveBeenCalled();
  });

  it("opens controlled creatures without a second commit or resource spend", async () => {
    const { actions, review, selectInspectorTab } = actionFixture();
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ controlledCreatureHandoff: { actorId: "hero" } });
    await actions.commitActorAction("summon", { oneStep: true });
    expect(selectInspectorTab).toHaveBeenCalledExactlyOnceWith("compendium");
    expect(post).toHaveBeenCalledOnce();
    expect(review).not.toHaveBeenCalled();
  });

  it("does not restore actor snapshots or dismiss undo actions after an account switch", async () => {
    const { actions, actor, realtimeSelectionRef, notifications, snapshotRef } = actionFixture();
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ actors: [{ ...actor, name: "Old" }], items: [] });
    const pending = actions.undoLastDndRulesMutation(undo);
    realtimeSelectionRef.current.userId = "other";
    await pending;
    expect(post).toHaveBeenCalledOnce();
    expect(notifications.dismissToastAction).not.toHaveBeenCalled();
    expect(snapshotRef.current.actors[0]).toBe(actor);
  });
});
