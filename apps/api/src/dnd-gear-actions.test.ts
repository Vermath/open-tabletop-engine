import { createTimestamped, type Actor, type Item } from "@open-tabletop/core";
import { dnd5eGearStack, dnd5eInventoryApplyPatch, dnd5eInventoryMetadata, dnd5eSrdCompendiumEntry } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { MemoryStateStore } from "./store.js";

const campaignId = "camp_demo";
const player = "usr_demo_player";
const gm = "usr_demo_gm";
const base = "/api/v1/campaigns/" + campaignId;

async function expedition() {
  const store = new MemoryStateStore();
  function character(id: string, ownerUserId: string): Actor {
    const actor = createTimestamped("act", {
      id, campaignId, ownerUserId, systemId: "dnd-5e-srd", type: "character", name: "Pathfinder",
      data: {
        ruleset: "SRD 5.2.1", class: "Fighter", level: 1, currency: { gp: 20 },
        attributes: { strength: 10, dexterity: 14, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
        hp: { current: 8, max: 10 }, conditions: [],
      }, permissions: {},
    });
    store.state.actors.push(actor);
    return actor;
  }
  const hero = character("act_gear_scout", player);
  const other = character("act_gear_guide", gm);
  function equip(id: string, owner = hero, extra: Record<string, unknown> = {}): Item {
    const entry = dnd5eSrdCompendiumEntry(id)!;
    const item: Item = createTimestamped("itm", {
      id: "itm_" + owner.id + "_" + id, campaignId, actorId: owner.id, systemId: owner.systemId, name: entry.name, type: entry.type,
      data: { ...dnd5eGearStack(entry.data, 1), compendiumId: id, equipped: true, ...extra },
    });
    store.state.items.push(item);
    return item;
  }
  const arrows = equip("arrows");
  const bow = equip("shortbow");
  bow.data = dnd5eInventoryApplyPatch(bow, { ammunitionSourceItemId: arrows.id }).data;
  const app = await buildApp({ store });
  const path = base + "/systems/dnd-5e-srd/actors/" + hero.id;
  const send = (url: string, key: string, payload: object, userId = player, method: "PATCH" | "POST" = "POST") =>
    app.inject({ url, method, payload, headers: { "x-user-id": userId, "idempotency-key": "gear-test-" + key } });
  const prepare = (key: string, item = bow, phase = "attack") =>
    send(path + "/roll", key, { rollId: "item-" + item.id + "-" + phase, commit: false, prepare: true, consumeResources: true });
  const commit = (key: string, preparedPreviewKey: string, expectedUpdatedAt: string) =>
    send(path + "/roll", key, { preparedPreviewKey: "gear-test-" + preparedPreviewKey, expectedUpdatedAt });
  const inventory = (item: Item) => base + "/dnd/inventory/items/" + item.id;
  const revision = (item: Item) => ({ expectedUpdatedAt: item.updatedAt, expectedOwnerUpdatedAt: hero.updatedAt });
  const patch = (item: Item, key: string, body: object) => send(inventory(item), key, { ...revision(item), ...body }, player, "PATCH");
  return { store, app, hero, other, equip, arrows, bow, path, send, prepare, commit, inventory, revision, patch };
}

describe("inventory rules in reviewed D&D actions", () => {
  it("guards spending and attunement definitions against raw edits while leaving ordinary equipment toggles available", async () => {
    const { app, arrows, equip, send } = await expedition();
    try {
      const gloves = equip("gauntlets-of-ogre-power");
      const raw = (item: Item, key: string, patch: object, user = player, manualOverrideReason?: string) =>
        send("/api/v1/items/" + item.id, key, {
          data: { ...item.data, ...patch }, expectedUpdatedAt: item.updatedAt, manualOverrideReason,
        }, user, "PATCH");
      const toggle = await raw(gloves, "unequip", { equipped: false });
      expect(toggle.statusCode, toggle.body).toBe(200);
      expect((await raw(arrows, "price", { amountPerPurchase: 1 }, player, "New pack")).statusCode).toBe(403);
      expect((await raw(gloves, "skip", { requiresAttunement: false }, player, "Custom pair")).statusCode).toBe(403);
      expect(gloves.data.requiresAttunement).toBe(true);
      expect(arrows.data.amountPerPurchase).toBe(20);
      const ruling = await raw(gloves, "custom", { requiresAttunement: false }, gm, "Custom pair");
      expect(ruling.statusCode, ruling.body).toBe(200);
      expect(gloves.data.requiresAttunement).toBe(false);
    } finally {
      await app.close();
    }
  });

  it("splits a purchase into a quiver once and rejects overflow and foreign containers before changing the stack", async () => {
    const { app, store, hero, other, equip, arrows, bow, patch, inventory, send } = await expedition();
    try {
      const quiver = equip("quiver");
      const foreign = equip("quiver", other);
      expect((await patch(arrows, "arrows", { quantity: 40 })).statusCode).toBe(200);
      const count = store.state.items.length;
      const split = (quantity: number, destinationParentItemId: string | null) => ({
        quantity, destination: { kind: "actor", actorId: hero.id }, destinationParentItemId,
        expectedUpdatedAt: arrows.updatedAt, expectedSourceUpdatedAt: hero.updatedAt, expectedDestinationUpdatedAt: hero.updatedAt,
      });
      const url = inventory(arrows) + "/transfer";
      expect((await send(url, "no-room", split(21, quiver.id))).statusCode).toBe(400);
      expect((await send(url, "same-owner", split(20, foreign.id))).statusCode).toBe(400);
      expect(store.state.items).toHaveLength(count);
      expect(arrows.data.quantity).toBe(40);
      const reviewed = split(20, quiver.id);
      const response = await send(url, "pack", reviewed);
      expect(response.statusCode, response.body).toBe(200);
      const { movedItems, source, destination } = response.json();
      expect(source.updatedAt).toBe(destination.updatedAt);
      expect(source.updatedAt).toBe(hero.updatedAt);
      expect(movedItems).toHaveLength(1);
      expect(movedItems[0].data.dnd5eInventory).toMatchObject({ quantity: 20, weightLb: 0.05, parentItemId: quiver.id });
      expect(dnd5eInventoryMetadata(arrows).parentItemId).toBeUndefined();
      expect(dnd5eInventoryMetadata(bow).ammunitionSourceItemId).toBe(arrows.id);
      expect((await send(url, "pack", reviewed)).headers["idempotency-replayed"]).toBe("true");
      expect((await send(url, "stale", reviewed)).statusCode).toBe(409);
      expect(arrows.data.quantity).toBe(20);
      expect(store.state.items).toHaveLength(count + 1);
      const carried = await send(url, "direct", split(10, null));
      expect(carried.statusCode, carried.body).toBe(200);
      expect(carried.json().movedItems[0].data.dnd5eInventory.parentItemId).toBeUndefined();
      expect(arrows.data.quantity).toBe(10);
    } finally {
      await app.close();
    }
  });

  it("charges and restocks ammunition by listed packs, counting shots only in the inventory", async () => {
    const { app, store, hero, send } = await expedition();
    try {
      const campaign = store.state.campaigns.find((candidate) => candidate.id === campaignId)!;
      const create = await send(base + "/dnd/merchants", "fletcher", {
        name: "Fletcher", buybackRate: 0.5, currency: { gp: 10 },
        catalog: [{ compendiumEntryId: "arrows", availableQuantity: 2 }], expectedCampaignUpdatedAt: campaign.updatedAt,
      }, gm);
      expect(create.statusCode, create.body).toBe(201);
      const first = create.json().merchant;
      const shop = base + "/dnd/merchants/" + first.id;
      const purchase = await send(shop + "/buy", "two-packs", {
        actorId: hero.id, catalogEntryId: "arrows", quantity: 2, expectedActorUpdatedAt: hero.updatedAt, expectedMerchantUpdatedAt: first.updatedAt,
      });
      expect(purchase.statusCode, purchase.body).toBe(200);
      expect(purchase.json()).toMatchObject({
        purchase: { quantity: 2, totalPriceGp: 2 }, actor: { data: { currency: { gp: 18 } } },
        item: { data: { quantity: 40, weightLb: 0.05 } },
      });
      const { item, merchant } = purchase.json();
      const sale = (quantity: number) => send(shop + "/sell", "sell-" + quantity, {
        actorId: hero.id, itemId: item.id, quantity, expectedActorUpdatedAt: hero.updatedAt,
        expectedMerchantUpdatedAt: merchant.updatedAt, expectedItemUpdatedAt: item.updatedAt,
      });
      expect((await sale(39)).statusCode).toBe(400);
      expect(hero.data.currency).toMatchObject({ gp: 18 });
      const sold = await sale(40);
      expect(sold.statusCode, sold.body).toBe(200);
      expect(sold.json()).toMatchObject({
        actor: { data: { currency: { gp: 19 } } },
        merchant: { data: { dnd5eMerchant: { catalog: [{ availableQuantity: 2 }] } } },
        sale: { quantity: 40, unitPriceGp: 0.025, totalPriceGp: 1 },
      });
    } finally {
      await app.close();
    }
  });

  it("binds attunement to the reviewed item, explains duplicate limits and protects the last attuned copy", async () => {
    const { app, hero, equip, path, patch, send } = await expedition();
    try {
      const gloves = equip("gauntlets-of-ogre-power");
      const second = equip("gauntlets-of-ogre-power", hero);
      second.id += "_spare";
      const attune = (item: Item, key: string, extra = {}, userId = player) => send(path + "/attunement", key, {
        itemId: item.id, attuned: true, expectedUpdatedAt: hero.updatedAt, expectedItemUpdatedAt: item.updatedAt, ...extra,
      }, userId);
      const overview = async () => {
        const read = await app.inject({
          method: "GET", url: base + "/dnd/inventory?actorId=" + hero.id, headers: { "x-user-id": player },
        });
        expect(read.statusCode, read.body).toBe(200);
        return read.json();
      };
      expect((await overview()).actorSummary.capacityLb).toBe(150);
      expect((await attune(gloves, "outdated", { expectedItemUpdatedAt: "2020-01-01T00:00:00.000Z" })).statusCode).toBe(409);
      expect((await attune(gloves, "attune")).statusCode).toBe(200);
      const current = await overview();
      expect(current.actorSummary).toMatchObject({ capacityLb: 285, pushDragLiftLb: 570, coinWeightLb: 0.4 });
      expect(current.attunement.restrictions).toEqual([{ itemId: second.id, reason: expect.stringContaining("another copy") }]);
      expect((await attune(second, "repeat")).statusCode).toBe(400);
      expect((await attune(second, "owner-override", { overrideReason: "Second pair" })).statusCode).toBe(403);
      expect((await patch(gloves, "last-pair", { quantity: 0 })).statusCode).toBe(400);
      expect((await attune(gloves, "unattune", { attuned: false })).statusCode).toBe(200);
      expect((await overview()).actorSummary.capacityLb).toBe(150);
    } finally {
      await app.close();
    }
  });

  it("charges the last consumable once and bounds manual kit uses without applying a second effect", async () => {
    const { app, hero, equip, prepare, commit, patch } = await expedition();
    try {
      const acid = equip("acid");
      const kit = equip("healers-kit");
      const review = await prepare("acid", acid, "damage");
      expect(review.statusCode, review.body).toBe(200);
      const consumed = await commit("throw", "acid", hero.updatedAt);
      expect(consumed.statusCode, consumed.body).toBe(200);
      expect(acid.data.quantity).toBe(0);
      expect(dnd5eInventoryMetadata(acid).quantity).toBe(0);
      expect((await prepare("depleted", acid, "damage")).statusCode).not.toBe(200);
      expect((await patch(acid, "restock", { quantity: 2 })).statusCode).toBe(200);
      expect((await prepare("fresh", acid, "damage")).statusCode).toBe(200);
      expect((await patch(kit, "spend", { adjustUses: -1 })).statusCode).toBe(200);
      expect(kit.data).toMatchObject({ quantity: 1, uses: 9 });
      expect((await patch(kit, "over", { adjustUses: 2 })).statusCode).toBe(400);
      expect((await patch(kit, "refill", { adjustUses: 1 })).statusCode).toBe(200);
      expect(kit.data.uses).toBe(10);
      expect(hero.data.hp).toMatchObject({ current: 8 });
    } finally {
      await app.close();
    }
  });

  it("previews and spends exactly one linked arrow, binds both revisions and undoes both", async () => {
    const { app, hero, arrows, prepare, commit, send } = await expedition();
    try {
      const actorRevision = hero.updatedAt;
      const itemRevision = arrows.updatedAt;
      const review = await prepare("aim");
      expect(review.statusCode, review.body).toBe(200);
      expect(review.json().resolution.resourceConsumption).toEqual([expect.objectContaining({
        key: arrows.id, type: "itemQuantity", amount: 1, remaining: 19,
      })]);
      expect(hero.updatedAt).toBe(actorRevision);
      expect(arrows.data.quantity).toBe(20);
      const attack = await commit("loose", "aim", actorRevision);
      expect(attack.statusCode, attack.body).toBe(200);
      expect(dnd5eInventoryMetadata(arrows)).toMatchObject({ quantity: 19, ammunitionSpent: 1 });
      expect(hero.updatedAt).not.toBe(actorRevision);
      expect(arrows.updatedAt).not.toBe(itemRevision);
      const { undo, rulesMutationId } = attack.json();
      expect(undo.expectedActorUpdatedAt[hero.id]).toBe(hero.updatedAt);
      expect(undo.expectedItemUpdatedAt[arrows.id]).toBe(arrows.updatedAt);
      const retry = await commit("loose", "aim", actorRevision);
      expect(retry.headers["idempotency-replayed"]).toBe("true");
      expect(dnd5eInventoryMetadata(arrows)).toMatchObject({ quantity: 19, ammunitionSpent: 1 });
      const undone = await send(base + "/dnd/rules-mutations/" + rulesMutationId + "/undo", "unshoot", {
        expectedActorUpdatedAt: undo.expectedActorUpdatedAt, expectedItemUpdatedAt: undo.expectedItemUpdatedAt,
      });
      expect(undone.statusCode, undone.body).toBe(200);
      expect(dnd5eInventoryMetadata(arrows).quantity).toBe(20);
      expect(dnd5eInventoryMetadata(arrows).ammunitionSpent).toBeUndefined();
    } finally {
      await app.close();
    }
  });

  it("rejects a stale prepared attack, empty stacks, double recovery and cross-character shot requests", async () => {
    const { app, hero, other, equip, arrows, bow, prepare, commit, send, inventory, patch, revision } = await expedition();
    try {
      const review = await prepare("aim");
      expect(review.statusCode, review.body).toBe(200);
      const actorRevision = hero.updatedAt;
      const hidden = equip("arrows", other);
      const record = (key: string, ammo: Item, amount: number) => send(inventory(bow) + "/consume-ammunition", key, {
        ammunitionItemId: ammo.id, amount, expectedUpdatedAt: bow.updatedAt,
        expectedActorUpdatedAt: hero.updatedAt, expectedAmmunitionUpdatedAt: ammo.updatedAt,
      });
      expect((await record("wrong", hidden, 1)).statusCode).toBe(404);
      expect(hero.updatedAt).toBe(actorRevision);
      expect((await record("manual", arrows, 3)).statusCode).toBe(200);
      expect((await commit("stale", "aim", actorRevision)).statusCode).toBe(409);
      expect(dnd5eInventoryMetadata(arrows)).toMatchObject({ quantity: 17, ammunitionSpent: 3 });
      const claim = { ...revision(arrows), ammunitionRecovery: "recover" };
      expect((await patch(arrows, "recover", claim)).statusCode).toBe(200);
      expect((await patch(arrows, "recover", claim)).headers["idempotency-replayed"]).toBe("true");
      expect((await patch(arrows, "recover-twice", { ammunitionRecovery: "recover" })).statusCode).toBe(400);
      expect(arrows.data.quantity).toBe(18);
      expect((await patch(arrows, "empty", { quantity: 0 })).statusCode).toBe(200);
      const empty = await prepare("aim-again");
      expect(empty.statusCode, empty.body).toBe(409);
      expect(arrows.data.quantity).toBe(0);
      expect((await patch(arrows, "refill", { quantity: 10 })).statusCode).toBe(200);
      expect((await prepare("ready-again")).statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("keeps custody, contents and the recovery tally with their rightful owners across transfers", async () => {
    const { app, hero, other, equip, arrows, bow, send, inventory, patch } = await expedition();
    try {
      const quiver = equip("quiver");
      expect((await patch(arrows, "pack", { parentItemId: quiver.id })).statusCode).toBe(200);
      expect((await patch(arrows, "overfill", { quantity: 21 })).statusCode).toBe(400);
      expect((await send(inventory(bow) + "/consume-ammunition", "spent", {
        expectedUpdatedAt: bow.updatedAt, expectedAmmunitionUpdatedAt: arrows.updatedAt, expectedActorUpdatedAt: hero.updatedAt, amount: 4,
      })).statusCode).toBe(200);
      const move = (item: Item, key: string, quantity: number, user = gm) => send(inventory(item) + "/transfer", key, {
        destination: { kind: "actor", actorId: other.id }, quantity, expectedUpdatedAt: item.updatedAt,
        expectedSourceUpdatedAt: hero.updatedAt, expectedDestinationUpdatedAt: other.updatedAt,
      }, user);
      expect((await move(arrows, "denied", 1, player)).statusCode).toBe(403);
      expect((await move(quiver, "stuffed", 1)).statusCode).toBe(400);
      const split = await move(arrows, "split", 2);
      expect(split.statusCode, split.body).toBe(200);
      expect(split.json().remainingItem.data.dnd5eInventory).toMatchObject({ quantity: 14, ammunitionSpent: 4, parentItemId: quiver.id });
      expect(split.json().movedItems[0].data.dnd5eInventory).toEqual({ version: 1, quantity: 2, weightLb: 0.05 });
      expect((await patch(arrows, "clear", { ammunitionRecovery: "forfeit" })).statusCode).toBe(200);
      expect((await move(quiver, "linked", 1)).statusCode).toBe(400);
      expect((await patch(bow, "unlink", { ammunitionSourceItemId: null })).statusCode).toBe(200);
      const packed = await move(quiver, "whole", 1);
      expect(packed.statusCode, packed.body).toBe(200);
      expect(packed.json().movedItems).toHaveLength(2);
      expect(arrows.actorId).toBe(other.id);
      expect(dnd5eInventoryMetadata(arrows)).toMatchObject({ parentItemId: quiver.id, quantity: 14 });
    } finally {
      await app.close();
    }
  });
});
