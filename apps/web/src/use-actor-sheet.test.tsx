import type { Actor } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { createVaultDemoSnapshot } from "./ember-vault-demo.js";
import { useActorRecords, type ActorRecords } from "./use-actor-records.js";
import { useActorSheet } from "./use-actor-sheet.js";
import { useInventoryActions } from "./use-inventory-actions.js";
import { useWorkspaceRequests, type WorkspaceRequests } from "./use-workspace-requests.js";

const timestamp = "2026-07-17T12:00:00.000Z";
const newer = "2026-07-17T12:00:01.000Z";

function sheetFixture(systemId = "generic-fantasy", trialActor?: Actor) {
  const snapshot = createBlankCanvasDemoSnapshot(timestamp);
  const campaignId = snapshot.campaigns[0]!.id;
  const actor: Actor = trialActor ?? {
    id: "hero", name: "Robin", type: "character", campaignId, systemId, permissions: {},
    data: { hp: { current: 14, max: 20 } }, createdAt: timestamp, updatedAt: timestamp
  };
  snapshot.actors = [actor];
  const snapshotRef = { current: snapshot };
  const realtimeSelectionRef = { current: { campaignId, sceneId: snapshot.scenes[0]!.id, userId: "gm" } };
  const setStatus = vi.fn();
  const reportError = vi.fn();
  const refresh = vi.fn(async () => snapshot);
  const invalidateInFlightRefreshes = vi.fn();
  let records!: ActorRecords;
  let requests!: WorkspaceRequests;
  let sheet!: ReturnType<typeof useActorSheet>;
  let inventory!: ReturnType<typeof useInventoryActions>;
  // Keep snapshotRef on the previous render so queued writes must use the latest HTTP revision.
  let rendered = snapshot;
  function Probe() {
    requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    records = useActorRecords({
      snapshotRef, realtimeSelectionRef, setStatus, invalidateInFlightRefreshes,
      setSnapshot(change) { rendered = typeof change === "function" ? change(rendered) : change; }
    });
    sheet = useActorSheet({
      snapshotRef, realtimeSelectionRef, records, requests, refresh, selectedActor: actor, setStatus,
      reportError, onDeleted: vi.fn(), setLastDndRulesUndo: vi.fn(), localDemo: !!trialActor
    });
    inventory = useInventoryActions({
      snapshot, snapshotRef, records, runWorkspaceBoundAction: requests.runWorkspaceBoundAction,
      selectedActor: actor, canUpdateSelectedActor: true, hasPermission: () => true, setStatus, reportError
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { actor, records, requests, sheet, inventory, setStatus, invalidateInFlightRefreshes, rendered: () => rendered.actors[0]! };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("actor sheet updates", () => {
  it("attunes imported gear with bounded retry keys that distinguish revised intent", async () => {
    const { actor, inventory } = sheetFixture("dnd-5e-srd");
    actor.id = "act_imp_camp_abcdefghijklmnop_00000000_0000_4000_a000_000000000001";
    const item = {
      id: "item_imp_camp_abcdefghijklmnop_00000000_0000_4000_a000_000000000002",
      actorId: actor.id, campaignId: actor.campaignId, systemId: actor.systemId,
      name: "Talisman", type: "gear", data: { requiresAttunement: true }, createdAt: timestamp, updatedAt: timestamp
    };
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ actor, item });
    await inventory.changeActorAttunement(actor, item, true);
    await inventory.changeActorAttunement(actor, item, true);
    await inventory.changeActorAttunement(actor, item, false, { breakCurse: true, overrideReason: "Lifted" });
    await inventory.changeActorAttunement(actor, item, false, { breakCurse: true, overrideReason: "Dispelled" });
    expect(post.mock.calls[0]?.[0]).toContain(`/actors/${actor.id}/attunement`);
    expect(post.mock.calls[0]?.[1]).toEqual({ itemId: item.id, attuned: true, expectedUpdatedAt: actor.updatedAt, expectedItemUpdatedAt: item.updatedAt });
    const keys = post.mock.calls.map(([, , options]) => options?.idempotencyKey);
    expect(keys[0]).toMatch(/^attunement:[a-f0-9]{16}$/);
    expect(keys[0]).toBe(keys[1]);
    expect(new Set(keys).size).toBe(3);
  });

  it("keeps trial HP, data and conditions local and applies same-tick edits in order", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(timestamp));
    const { actor, sheet, rendered } = sheetFixture(undefined, createVaultDemoSnapshot(timestamp).actors[0]!);
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    sheet.adjustActorHp(actor, -3);
    sheet.adjustActorHp(actor, -2);
    expect(rendered().data.hp).toEqual({ current: 19, max: 24 });
    await sheet.updateActorHp(actor, 1000);
    expect(rendered().data.hp).toEqual({ current: 24, max: 24 });
    await sheet.updateActorHp(actor, -10);
    await sheet.updateActorData(actor, { armorClass: 18 });
    sheet.toggleActorCondition(actor, "blessed");
    sheet.toggleActorCondition(actor, "poisoned");
    sheet.toggleActorCondition(actor, "blessed");
    expect(rendered().data).toMatchObject({ hp: { current: 0, max: 24 }, armorClass: 18, conditions: ["poisoned"] });
    expect(rendered().updatedAt > actor.updatedAt).toBe(true);
    expect(actor.data.hp).toEqual({ current: 24, max: 24 });
    await vi.runAllTimersAsync();
    expect(request).not.toHaveBeenCalled();
  });

  it("accumulates rapid HP changes in one optimistic write", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    const { actor, sheet, rendered } = sheetFixture();
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue({ ...actor, data: { hp: { current: 8, max: 20 } }, updatedAt: newer });
    sheet.adjustActorHp(actor, -5);
    sheet.adjustActorHp(actor, -1);
    expect(rendered().data.hp).toEqual({ current: 8, max: 20 });
    expect(patch).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(patch).toHaveBeenCalledExactlyOnceWith("/api/v1/actors/hero", {
      data: { hp: { current: 8, max: 20 } }, expectedUpdatedAt: timestamp
    }, expect.objectContaining({ signal: expect.any(AbortSignal), idempotencyKey: expect.any(String) }));
    expect(rendered().updatedAt).toBe(newer);
  });

  it("uses the first confirmed edit as the second edit's base even before rendering", async () => {
    const { actor, sheet } = sheetFixture();
    const first = { ...actor, data: { ...actor.data, initiative: 11 }, updatedAt: newer };
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValueOnce(first).mockResolvedValueOnce({ ...first, data: { ...first.data, notes: "hidden" } });
    await Promise.all([sheet.updateActorData(actor, { initiative: 11 }), sheet.updateActorData(actor, { notes: "hidden" })]);
    expect(patch.mock.calls[1]?.[1]).toEqual({ data: { ...first.data, notes: "hidden" }, expectedUpdatedAt: newer });
  });

  it("queues custom conditions behind healing and sends the confirmed HP and revision", async () => {
    vi.stubGlobal("window", globalThis);
    const { actor, sheet, rendered } = sheetFixture("dnd-5e-srd");
    const healed = { ...actor, data: { hp: { current: 17, max: 20 }, conditions: ["prone"] }, updatedAt: newer };
    const conditions = ["blessed", "prone"];
    const saved = { ...healed, data: { ...healed.data, conditions }, updatedAt: "2026-07-17T12:00:02.000Z" };
    let finishHealing!: () => void;
    const healing = new Promise<void>((resolve) => { finishHealing = resolve; });
    const post = vi.spyOn(api, "apiPost").mockReturnValueOnce(healing.then(() => ({ actor: healed })));
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValueOnce(saved);
    const pendingHp = sheet.updateActorHp(actor, 17);
    const pendingConditions = sheet.updateActorData(actor, { conditions });
    await vi.waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(post.mock.calls[0]?.[1]).toEqual({ kind: "healing", amount: 3, expectedActorUpdatedAt: timestamp });
    expect(patch).not.toHaveBeenCalled();
    finishHealing();
    await Promise.all([pendingHp, pendingConditions]);
    expect(patch).toHaveBeenCalledOnce();
    expect(patch.mock.calls[0]?.[1]).toMatchObject({ data: saved.data, expectedUpdatedAt: newer });
    expect(rendered()).toEqual(saved);
  });

  it("clears delayed and queued edits on a workspace switch", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    const { actor, sheet, requests } = sheetFixture();
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(actor);
    sheet.adjustActorHp(actor, 1);
    const pending = sheet.updateActorData(actor, { initiative: 3 });
    requests.abortWorkspaceRequests();
    sheet.clearActorQueues();
    await pending;
    await vi.runAllTimersAsync();
    expect(patch).not.toHaveBeenCalled();
  });

  it("keeps rules-managed damage off generic HP controls", () => {
    const { actor, sheet, setStatus, rendered } = sheetFixture("dnd-5e-srd");
    sheet.adjustActorHp(actor, -3);
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining("Reviewed typed damage"));
    expect(rendered()).toBe(actor);
  });

  it("rejects older and foreign actor revisions after a conflict response", () => {
    const { actor, records, invalidateInFlightRefreshes, rendered } = sheetFixture();
    const authoritative = { ...actor, name: "Arden", updatedAt: newer };
    expect(records.reconcileStaleWriteConflict(new api.ApiError("Changed", 409, {
      code: "stale_write", resourceType: "actor", current: authoritative
    }, ""))).toBe(true);
    records.applyActorToSnapshot(actor);
    records.applyActorToSnapshot({ ...authoritative, campaignId: "foreign", name: "Other" });
    expect(invalidateInFlightRefreshes).toHaveBeenCalledOnce();
    expect(rendered()).toBe(authoritative);
  });
});
