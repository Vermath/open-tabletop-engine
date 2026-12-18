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

function actionFixture() {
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
  vi.spyOn(reviews, "useConsequenceReview").mockReturnValue({ review, dialog: null });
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
      campaignId, currentUserId: "gm", selectedActor: actor, diceVisibility: "public", snapshotRef,
      setSnapshot: (update) => {
        snapshotRef.current = typeof update === "function" ? update(snapshotRef.current) : update;
      },
      realtimeSelectionRef, requests, refresh, selectInspectorTab, setStatus, notifications, records
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { actions, actor, review, setStatus, notifications, selectInspectorTab, snapshotRef, realtimeSelectionRef, records };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("actor decisions", () => {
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
