import type { Actor, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  applyDnd5eSrdAttunement,
  dnd5eGearStack,
  dnd5eInventoryApplyPatch,
  dnd5eInventoryAssertGraph,
  dnd5eInventoryCanSupply,
  dnd5eInventoryMetadata,
  dnd5eInventorySummary,
  dnd5eInventoryTransferPlan,
  dnd5eSrdActionRolls,
  dnd5eSrdAttunementState,
  dnd5eSrdCompendiumEntry,
  dnd5eStartingInventory,
  resolveDnd5eSrdAction,
  useDnd5eSrdAction
} from "./index.js";
import { timestampedFixture } from "./test-fixtures.js";

const actor: Actor = timestampedFixture({
  id: "act_scout", campaignId: "camp_trail", systemId: "dnd-5e-srd", type: "character", name: "Scout",
  data: { class: "Fighter", level: 1, attributes: { strength: 10, dexterity: 14 }, hp: { max: 10, current: 10 } },
  permissions: {}
});
const owner = { kind: "actor", actorId: actor.id } as const;

function gear(entryId: string, id = entryId, extra: Record<string, unknown> = {}): Item {
  const entry = dnd5eSrdCompendiumEntry(entryId)!;
  return timestampedFixture({
    id, actorId: actor.id, campaignId: actor.campaignId, systemId: actor.systemId,
    type: entry.type, name: entry.name,
    data: { ...dnd5eGearStack(entry.data, 1), compendiumId: entryId, ...extra }
  });
}

describe("D&D gear in use", () => {
  it("pairs class and background grants separately without guessing between two stacks", () => {
    const grants = ["class", "background"].flatMap((kind) =>
      ["shortbow", "arrows", "quiver"].map((id) => gear(id, kind + id, { startingEquipment: { kind } })));
    const paired = dnd5eStartingInventory(grants);
    expect(paired.map((item) => dnd5eInventoryMetadata(item).ammunitionSourceItemId)).toEqual([
      "classarrows", undefined, undefined, "backgroundarrows", undefined, undefined
    ]);
    expect(dnd5eInventoryMetadata(paired[1]!)).toMatchObject({ quantity: 20, weightLb: 0.05, parentItemId: "classquiver" });
    expect(dnd5eInventoryMetadata(paired[4]!)).toMatchObject({ parentItemId: "backgroundquiver" });
    expect(() => dnd5eInventoryAssertGraph(paired)).not.toThrow();
    const ambiguous = dnd5eStartingInventory([...grants, gear("arrows", "more", { startingEquipment: { kind: "class" } })]);
    expect(dnd5eInventoryMetadata(ambiguous[0]!).ammunitionSourceItemId).toBeUndefined();
    expect(dnd5eGearStack(dnd5eSrdCompendiumEntry("arrows")!.data, 3, "items")).toMatchObject({ quantity: 3, weightLb: 0.05 });
  });

  it("spends one shot on an attack even on a miss, never on damage or a pure roll", () => {
    const arrows = gear("arrows");
    const bow = dnd5eInventoryApplyPatch(gear("shortbow", "bow-one"), { ammunitionSourceItemId: arrows.id });
    const decoy = gear("acid", "bow"); // Prefix of bow-one is not the source.
    const items = [decoy, bow, arrows];
    const rolls = dnd5eSrdActionRolls(actor, items);
    const resolve = (suffix: string, consumeResources: boolean) => resolveDnd5eSrdAction({
      actor, items, roll: rolls.find((entry) => entry.id === "item-bow-one-" + suffix)!,
      options: { consumeResources, selfRollResult: { total: 1, naturalD20: 1 } }
    });
    const attack = resolve("attack", true);
    expect(attack.itemUpdates).toMatchObject([{ id: arrows.id, data: { quantity: 19, dnd5eInventory: { quantity: 19 } } }]);
    expect(attack.usage?.consumed).toEqual([{ type: "itemQuantity", key: arrows.id, label: "Arrows", amount: 1, remaining: 19 }]);
    expect(resolve("attack", false).itemUpdates).toEqual([]);
    expect(resolve("damage", true).itemUpdates).toEqual([]);
    expect(dnd5eInventoryMetadata(arrows).quantity).toBe(20);
  });

  it("rejects empty, unmatched and foreign linked stacks and preserves manual unlinked attacks", () => {
    const arrows = gear("arrows");
    const bow = dnd5eInventoryApplyPatch(gear("shortbow"), { ammunitionSourceItemId: arrows.id });
    const attack = (item: Item, ...stacks: Item[]) => useDnd5eSrdAction(actor, [item, ...stacks], "item-shortbow-attack");
    expect(() => attack(bow)).toThrow("matching ammunition");
    expect(() => attack(bow, dnd5eInventoryApplyPatch(arrows, { quantity: 0 }))).toThrow("empty");
    expect(() => attack(bow, { ...arrows, actorId: "other" })).toThrow("matching ammunition");
    expect(() => attack(bow, { ...arrows, campaignId: "other" })).toThrow("matching ammunition");
    expect(() => attack(bow, gear("crossbow-bolts", arrows.id))).toThrow("matching ammunition");
    expect(attack(gear("shortbow")).consumed).toEqual([]);
    for (const invalid of [bow, gear("quiver"), gear("longbow"), { ...arrows, type: "spell" }]) {
      expect(dnd5eInventoryCanSupply(bow, invalid)).toBe(false);
    }
    expect(dnd5eInventoryCanSupply(gear("sling"), gear("firearm-bullets"))).toBe(false);
    expect(dnd5eInventoryCanSupply(gear("musket"), gear("sling-bullets"))).toBe(false);
    expect(dnd5eInventoryCanSupply(gear("musket"), gear("firearm-bullets"))).toBe(true);
  });

  it("consumes the last tracked dose once and restores the action after restocking", () => {
    const acid = dnd5eInventoryApplyPatch(gear("acid"), { quantity: 1 });
    acid.data.quantity = 5; // A nested stack is authoritative if an old mirror drifted.
    const id = "item-acid-damage";
    const used = useDnd5eSrdAction(actor, [acid], id);
    const spent = used.items[0]!;
    expect(spent.data).toMatchObject({ quantity: 0, dnd5eInventory: { quantity: 0 } });
    expect(() => useDnd5eSrdAction(actor, [spent], id)).toThrow("no remaining uses");
    expect(dnd5eSrdActionRolls(actor, [spent])).toEqual([]);
    expect(dnd5eSrdActionRolls(actor, [dnd5eInventoryApplyPatch(spent, { quantity: 2 })]).map((roll) => roll.id)).toContain(id);
  });

  it("settles only actual shots once and keeps the tally with the source of a split", () => {
    const arrows = gear("arrows");
    const bow = dnd5eInventoryApplyPatch(gear("shortbow"), { ammunitionSourceItemId: arrows.id });
    let remaining = arrows;
    for (let shot = 0; shot < 5; shot++) remaining = useDnd5eSrdAction(actor, [bow, remaining], "item-shortbow-attack").items[0]!;
    expect(dnd5eInventoryMetadata(remaining)).toMatchObject({ quantity: 15, ammunitionSpent: 5 });
    const transfer = (amount: number) => dnd5eInventoryTransferPlan([remaining], arrows.id, amount,
      { kind: "actor", actorId: "act_other" }, { id: "grant", createdAt: arrows.createdAt, updatedAt: arrows.updatedAt });
    expect(() => transfer(15)).toThrow("Resolve ammunition recovery");
    const split = transfer(5);
    expect(dnd5eInventoryMetadata(split.createdItem!).ammunitionSpent).toBeUndefined();
    const kept = split.updatedItems[0]!;
    expect(dnd5eInventoryMetadata(kept)).toMatchObject({ quantity: 10, ammunitionSpent: 5 });
    const settled = dnd5eInventoryApplyPatch(kept, { ammunitionRecovery: "recover" });
    expect(dnd5eInventoryMetadata(settled)).toEqual({ version: 1, quantity: 12, weightLb: 0.05 });
    expect(() => dnd5eInventoryApplyPatch(settled, { ammunitionRecovery: "recover" })).toThrow("no recorded shots");
    expect(() => dnd5eInventoryApplyPatch(kept, { ammunitionRecovery: "recover", quantity: 30 })).toThrow("separately");
    const lost = dnd5eInventoryApplyPatch(kept, { ammunitionRecovery: "forfeit" });
    expect(dnd5eInventoryMetadata(lost)).toEqual({ version: 1, quantity: 10, weightLb: 0.05 });
  });

  it("spends fixed charges only on activating an item and bounds kit and charge adjustments", () => {
    const pipes = gear("pipes-of-haunting");
    const result = useDnd5eSrdAction(actor, [pipes], "item-pipes-of-haunting-effect");
    expect(result.items[0]!.data.charges).toMatchObject({ current: 2, max: 3, recovery: "dawn" });
    expect(result.consumed).toMatchObject([{ key: pipes.id, amount: 1, remaining: 2 }]);
    expect(() => dnd5eInventoryApplyPatch(pipes, { adjustUses: 1 })).toThrow("0 to 3 charges");
    const empty = dnd5eInventoryApplyPatch(pipes, { adjustUses: -3 });
    expect(() => useDnd5eSrdAction(actor, [empty], "item-pipes-of-haunting-effect")).toThrow("0 to 3 charges");
    const kit = dnd5eInventoryApplyPatch(gear("healers-kit"), { adjustUses: -1 });
    expect(kit.data).toMatchObject({ quantity: 1, uses: 9, dnd5eInventory: { useLimit: 10 } });
    expect(dnd5eInventoryApplyPatch(kit, { adjustUses: 1 }).data.uses).toBe(10);
    expect(() => dnd5eInventoryApplyPatch(kit, { adjustUses: -10 })).toThrow("0 to 10 uses");
  });

  it("checks shared quiver capacity and restores legacy bag fields only when set", () => {
    const quiver = gear("quiver");
    const stack = (id: string, quantity: number) => dnd5eInventoryApplyPatch(gear("arrows", id), { quantity, parentItemId: quiver.id });
    expect(() => dnd5eInventoryAssertGraph([quiver, stack("a", 17), stack("b", 3)])).not.toThrow();
    expect(() => dnd5eInventoryAssertGraph([quiver, stack("a", 18), stack("b", 3)])).toThrow("holds 20 shots");
    expect(() => dnd5eInventoryAssertGraph([quiver, dnd5eInventoryApplyPatch(gear("crossbow-bolts"), { parentItemId: quiver.id })])).toThrow("does not fit");
    const bag = gear("bag-of-holding");
    const regular = dnd5eInventoryApplyPatch(bag, { extradimensional: false });
    expect(dnd5eInventoryMetadata(regular).container).toEqual({ capacityLb: 500 });
    expect(dnd5eInventoryMetadata(dnd5eInventoryApplyPatch(regular, { containerCapacityLb: null })).container).toBeUndefined();
  });

  it("counts coins, worn active Strength gear, size and Powerful Build without stacking an inactive potion", () => {
    const gloves = gear("gauntlets-of-ogre-power");
    const gearList = [gloves, gear("potion-of-giant-strength-storm"), gear("arrows")];
    const summary = (data = {}, activeAttunedItemIds: string[] = []) => dnd5eInventorySummary(owner, gearList, {
      actor: { ...actor, data: { ...actor.data, ...data } }, activeAttunedItemIds
    });
    expect(summary({ currency: { gp: 40, sp: 8, pp: 1, cp: 1 } })).toMatchObject({ coinWeightLb: 1, capacityLb: 150, pushDragLiftLb: 300 });
    expect(summary({ origin: { speciesId: "goliath" } }, [gloves.id])).toMatchObject({ capacityLb: 570, pushDragLiftLb: 1140 });
    expect(summary({ size: "small", countsAsOneSizeLargerForCarrying: true })).toMatchObject({ capacityLb: 150 });
    gloves.data.equipped = false;
    expect(summary({ size: "tiny" }, [gloves.id])).toMatchObject({ capacityLb: 75 });
    expect(summary({ carryingCapacityLb: 0.5 })).toMatchObject({ capacityLb: 0.5, status: "over_capacity" });
  });

  it("does not toggle an already attuned item or reuse the GM's override for another slot", () => {
    const items = Array.from({ length: 5 }, (_, n) => gear("gauntlets-of-ogre-power", "gloves" + n));
    let current = actor;
    for (const item of items.slice(0, 4)) {
      current = { ...actor, data: applyDnd5eSrdAttunement(current, item, true, { overrideReason: "Reviewed slot" }) };
    }
    expect(dnd5eSrdAttunementState(current).activeAttunedItemIds).toEqual(items.slice(0, 4).map(({ id }) => id));
    expect(applyDnd5eSrdAttunement(current, items[3]!, true)).toEqual(current.data);
    expect(() => applyDnd5eSrdAttunement(current, items[4]!, true, { items })).toThrow("another copy");
    expect(() => applyDnd5eSrdAttunement(current, items[4]!, true)).toThrow("override reason is required");
    expect(() => applyDnd5eSrdAttunement(current, dnd5eInventoryApplyPatch(items[4]!, { quantity: 0 }), true)).toThrow("not in stock");
  });
});
