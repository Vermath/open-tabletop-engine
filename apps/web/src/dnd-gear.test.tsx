import type { Actor, Dnd5eInventoryOverview, Item } from "@open-tabletop/core";
import type { DragEvent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { GearControls, GearSummary } from "./dnd-gear-controls.js";
import { canPack, gearDrop, gearReadyDuringRefresh, inventoryLayout, looseInventoryItem, merchantUnit, type DndGearContext } from "./dnd-gear.js";
import { itemDropMime, readItemDropData } from "./token-drag.js";
import { useInventoryActions } from "./use-inventory-actions.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";

const time = "2026-07-17T12:00:00.000Z";
const later = "2026-07-17T12:01:00.000Z";
const actor: Actor = {
  id: "hero", name: "Poppy", type: "character", ownerUserId: "owner",
  campaignId: createBlankCanvasDemoSnapshot(time).campaigns[0]!.id,
  systemId: "dnd-5e-srd", permissions: {}, data: {}, createdAt: time, updatedAt: time,
};
const second = { ...actor, id: "helper", name: "Hale" };
const other = { ...second, ownerUserId: "another-user" };

function item(id: string, data: Item["data"]): Item {
  return { id, type: "gear", campaignId: actor.campaignId, actorId: actor.id, systemId: actor.systemId,
    name: id, data, createdAt: time, updatedAt: time };
}
const arrows = item("Arrows", { ammunition: "arrow", amountPerPurchase: 20, quantity: 20, compendiumId: "arrows" });
const bow = item("Bow", { category: "weapon", ammunition: "arrow" });
const quiver = item("Quiver", { ammunition: "arrow", capacityAmmunition: 20 });

function ownerSheet() {
  const snapshot = createBlankCanvasDemoSnapshot(time);
  snapshot.actors = [actor, second];
  snapshot.items = [arrows];
  const snapshotRef = { current: snapshot };
  const seat = { current: { campaignId: actor.campaignId, sceneId: snapshot.scenes[0]!.id, userId: "owner" } };
  const applyItemToSnapshot = vi.fn();
  const applyActorToSnapshot = vi.fn();
  const setStatus = vi.fn();
  const reportError = vi.fn();
  let controls!: ReturnType<typeof useInventoryActions>;
  function Probe() {
    const requests = useWorkspaceRequests(seat, snapshotRef, async () => snapshot);
    controls = useInventoryActions({
      snapshot, snapshotRef, selectedActor: actor, canUpdateSelectedActor: true,
      records: { applyItemToSnapshot, applyActorToSnapshot },
      hasPermission: (permission) => permission === "actor.updateOwned", setStatus, reportError,
      runWorkspaceBoundAction: requests.runWorkspaceBoundAction,
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { controls, applyItemToSnapshot, applyActorToSnapshot, setStatus, reportError, snapshot };
}

function drag() {
  const getData = vi.fn(() => JSON.stringify([actor.campaignId, arrows.id, arrows.updatedAt]));
  const dataTransfer = { types: [itemDropMime], getData, dropEffect: "none" };
  const event = { dataTransfer, preventDefault: vi.fn() } as unknown as DragEvent<HTMLButtonElement>;
  return { getData, event };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("inventory controls", () => {
  it("keeps matching gear usable on a read but blocks a shot against stale or missing ammunition", () => {
    const linked = { ...bow, data: { ...bow.data, dnd5eInventory: { ammunitionSourceItemId: arrows.id } } };
    const ring = item("Ring", { requiresAttunement: true });
    const layout = inventoryLayout([linked, arrows, ring]);
    const ready = (...items: Item[]) => gearReadyDuringRefresh(actor, items, layout);
    expect(ready(linked, arrows, ring)).toEqual(new Set([linked.id, arrows.id, ring.id]));
    expect(ready(linked, { ...arrows, updatedAt: later }, ring)).toEqual(new Set([ring.id]));
    expect(ready(linked, ring)).toEqual(new Set([ring.id]));
    expect(ready({ ...linked, updatedAt: later }, arrows, { ...ring, updatedAt: later })).toEqual(new Set([arrows.id]));
    expect(ready(linked, { ...arrows, actorId: second.id }, { ...ring, campaignId: "elsewhere" })).toEqual(new Set());
  });

  it("accepts protected dragover by type, then resolves an exact item revision only on drop", async () => {
    const { controls, snapshot, setStatus } = ownerSheet();
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({ source: actor, destination: second, movedItems: [] });
    const { getData, event } = drag();
    controls.handleRailItemDragOver(event, second);
    expect(getData).not.toHaveBeenCalled();
    expect(event.preventDefault).toHaveBeenCalled();
    expect(event.dataTransfer.dropEffect).toBe("move");
    expect(readItemDropData(event.dataTransfer, [arrows])).toBe(arrows);
    snapshot.items[0] = { ...arrows, updatedAt: later };
    controls.giveDroppedItemToActor(event, second);
    expect(setStatus).toHaveBeenCalledWith(expect.stringContaining("changed"));
    expect(post).not.toHaveBeenCalled();
    getData.mockReturnValue(JSON.stringify(["different-campaign", arrows.id, later]));
    expect(readItemDropData(event.dataTransfer, snapshot.items)).toBeUndefined();
    getData.mockReturnValue("malformed");
    expect(readItemDropData(event.dataTransfer, snapshot.items)).toBeUndefined();
  });

  it("requires control of both actors and sends an idempotent split with reviewed revisions", async () => {
    const { controls, applyItemToSnapshot, applyActorToSnapshot } = ownerSheet();
    const remainder = { ...arrows, updatedAt: later, data: { ...arrows.data, quantity: 18 } };
    const moved = { ...arrows, id: "new-stack", actorId: second.id, updatedAt: later, data: { ...arrows.data, quantity: 2 } };
    const post = vi.spyOn(api, "apiPost").mockResolvedValue({
      source: actor, destination: second, remainingItem: remainder, movedItems: [moved],
    });
    const raw = vi.spyOn(api, "apiPatch");
    const { event } = drag();
    controls.handleRailItemDragOver(event, other);
    expect(event.preventDefault).not.toHaveBeenCalled();
    await expect(controls.assignItemToActor(arrows, other)).rejects.toThrow("inventory you can edit");
    await expect(controls.assignItemToActor({ ...arrows, actorId: "other" }, second)).rejects.toThrow("inventory you can edit");
    await expect(controls.assignItemToActor(arrows, actor)).rejects.toThrow("inventory you can edit");
    expect(post).not.toHaveBeenCalled();
    await controls.assignItemToActor(arrows, second, 2);
    expect(post.mock.calls[0]?.[0]).toBe(`/api/v1/campaigns/${actor.campaignId}/dnd/inventory/items/Arrows/transfer`);
    expect(post.mock.calls[0]?.[1]).toEqual({
      destination: { kind: "actor", actorId: second.id }, quantity: 2, expectedUpdatedAt: arrows.updatedAt,
      expectedSourceUpdatedAt: actor.updatedAt, expectedDestinationUpdatedAt: second.updatedAt,
    });
    expect(applyItemToSnapshot).toHaveBeenCalledWith(remainder);
    expect(applyItemToSnapshot).toHaveBeenCalledWith(moved);
    expect(applyActorToSnapshot).toHaveBeenCalledTimes(2);
    await controls.assignItemToActor(arrows, second, 2);
    await controls.assignItemToActor(arrows, second, 3);
    const keys = post.mock.calls.map(([, , options]) => options?.idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[1]).not.toBe(keys[2]);
    expect(raw).not.toHaveBeenCalled();
  });

  it("keeps granted gear separate from builder originals, stashes, merchants and unrelated records", () => {
    const original = { ...item("Homebrew", { builderSchemaVersion: "1.0.0", customContentKind: "gear",
      compendiumProvenance: { sourceKind: "user" } }), actorId: undefined };
    expect(looseInventoryItem(original, actor)).toBe(false);
    expect(looseInventoryItem({ ...original, data: { ...original.data, compendiumId: "custom-reference" } }, actor)).toBe(true);
    const loose = { ...arrows, actorId: undefined };
    expect(looseInventoryItem(loose, actor)).toBe(true);
    for (const hidden of [
      { ...loose, campaignId: "other" }, { ...loose, type: "dnd5e-merchant" },
      { ...loose, data: { dnd5eInventory: { storage: { kind: "party_stash", stashId: "party" } } } },
      { ...loose, type: "spell" }, { ...loose, redacted: true },
    ]) expect(looseInventoryItem(hidden, actor)).toBe(false);
  });

  it("orders a pack and its contents once, avoiding cycles and wrong ammunition in both move modes", () => {
    const pack = item("Pack", { capacityLb: 30 });
    const pouch = item("Pouch", { capacityLb: 3, dnd5eInventory: { parentItemId: pack.id } });
    const layout = inventoryLayout([pouch, arrows, bow, quiver, pack]);
    expect(layout.ordered.slice(-2)).toEqual([pack, pouch]);
    expect(canPack(layout, pack, pouch)).toBe(false);
    expect(canPack(layout, arrows, quiver)).toBe(true);
    expect(canPack(layout, bow, quiver)).toBe(false);
    expect(gearDrop(layout, arrows, quiver)?.patch).toEqual({ parentItemId: quiver.id });
    expect(gearDrop(layout, arrows, bow)).toMatchObject({ item: bow, patch: { ammunitionSourceItemId: arrows.id } });
    expect(gearDrop(layout, pouch)?.patch).toEqual({ parentItemId: null });
    expect(gearDrop(layout, arrows, item("Bolt case", { capacityAmmunition: 20, ammunition: "bolt" }))).toBeUndefined();
    const invalid = inventoryLayout([item("Pack", { dnd5eInventory: { parentItemId: pouch.id } }), pouch]);
    expect(invalid.ordered).toHaveLength(2);
  });

  it("renders host limits, manual recovery and a disabled view with commerce pack sizes", () => {
    const liveBow = { ...bow, data: { ...bow.data, dnd5eInventory: { ammunitionSourceItemId: arrows.id } } };
    const stack = { ...arrows, data: { ...arrows.data, dnd5eInventory: { ammunitionSpent: 5, quantity: 15 } } };
    const overview: Dnd5eInventoryOverview = {
      campaignId: actor.campaignId, campaignUpdatedAt: time, actor, actorItems: [liveBow, stack],
      actorSummary: { owner: { kind: "actor", actorId: actor.id }, itemCount: 2, totalQuantity: 16, capacityLb: 60, coinWeightLb: 1,
        pushDragLiftLb: 120, carriedWeightLb: 75, overCapacityByLb: 15, status: "over_capacity", containers: [], warnings: [] },
      attunement: { activeAttunedItemIds: ["ring"], inactiveAttunedItemIds: [], limit: 3, restrictions: [] },
      partyStashItems: [], merchants: [], lootItems: [], warnings: [],
    };
    const gear: DndGearContext = { overview, loading: false, writing: false, patch: vi.fn(), split: vi.fn(), stash: vi.fn(), consume: vi.fn(), sell: vi.fn(), refresh: vi.fn() };
    const layout = inventoryLayout(overview.actorItems);
    const html = renderToStaticMarkup(<>
      <GearSummary gear={gear} />
      {overview.actorItems.map((entry) => <GearControls key={entry.id} gear={gear} layout={layout} item={entry}
        disabled attuned={false} canSpend={false} recipients={[]} give={vi.fn()} />)}
    </>);
    expect(html).toContain("Over by 15 lb");
    expect(html).toContain("1 / 3 active");
    expect(html).toContain("15 shots from Arrows");
    expect(html).toContain('disabled="">Recover 2 after search');
    expect(merchantUnit(arrows, item("Fletcher", {}))).toBe(20);
    expect(merchantUnit(arrows, item("Retailer", { dnd5eMerchant: { catalog: [{ id: "stock", compendiumEntryId: "arrows", data: {} }] } }))).toBe(1);
  });
});
