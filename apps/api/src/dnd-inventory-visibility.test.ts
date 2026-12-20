import { Socket } from "node:net";
import { createTimestamped, type EngineEvent, type Item } from "@open-tabletop/core";
import {
  DND5E_INVENTORY_METADATA_KEY,
  DND5E_LOOT_DATA_KEY,
  DND5E_MERCHANT_DATA_KEY,
  DND5E_MERCHANT_ITEM_TYPE,
  DND5E_PARTY_STASH_DATA_KEY,
  DND5E_PARTY_STASH_ITEM_TYPE,
} from "@open-tabletop/system-sdk";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const peer = "usr_other_player";
const campaignId = "camp_demo";
const base = "/api/v1/campaigns/camp_demo";

async function table() {
  const store = new MemoryStateStore();
  store.state.users.push(createTimestamped("usr", { id: peer, displayName: "Other player" }));
  store.state.members.push(createTimestamped("mem", { campaignId, userId: peer, role: "player" as const }));
  store.state.organizationMembers.push(
    createTimestamped("orgmem", {
      organizationId: "org_demo",
      userId: peer,
      role: "member" as const,
    }),
  );
  const actor = store.state.actors.find((record) => record.id === "act_valen")!;
  const item = (id: string, type: string, data: Record<string, unknown>): Item =>
    createTimestamped("itm", { id, name: id, campaignId, systemId: actor.systemId, type, data });
  const merchant = item("quartermaster", DND5E_MERCHANT_ITEM_TYPE, {
    [DND5E_MERCHANT_DATA_KEY]: {
      version: 1,
      name: "Quartermaster",
      description: "",
      buybackRate: 0.5,
      currency: { gp: 150 },
      catalog: [{ id: "pack", type: "gear", name: "Satchel", unitPriceGp: 1, availableQuantity: 3, data: {} }],
    },
  });
  const stash = item("stash", DND5E_PARTY_STASH_ITEM_TYPE, {
    [DND5E_PARTY_STASH_DATA_KEY]: { version: 1, name: "Party stash", currency: {} },
  });
  const loot = item("vault-key", "gear", {
    [DND5E_INVENTORY_METADATA_KEY]: {
      version: 1,
      quantity: 1,
      weightLb: 1,
      storage: { kind: "party_stash", stashId: stash.id },
    },
    [DND5E_LOOT_DATA_KEY]: { version: 1, combatId: "combat", rewardId: "reward", status: "available" },
  });
  store.state.items.push(merchant, stash, loot);
  const app = await buildApp({ store });
  await app.ready();
  const client = new Socket();
  const socket = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + peer, wsUpgradeContext(client));
  const events: EngineEvent<Item>[] = [];
  socket.on("message", (raw: unknown) => {
    const message = JSON.parse(String(raw));
    if (message.type === "item.updated" || message.type === "item.created") events.push(message);
  });
  const read = async (userId: string, url: string) => {
    const response = await app.inject({ method: "GET", url, headers: { "x-user-id": userId } });
    expect(response.statusCode, url).toBe(200);
    return response.json();
  };
  const act = (path: string, key: string, payload: object, userId = player) =>
    app.inject({
      method: "POST",
      url: base + "/dnd/" + path,
      headers: { "x-user-id": userId, "idempotency-key": key },
      payload,
    });
  async function close() {
    socket.terminate();
    client.destroy();
    await app.close();
  }
  return { actor, merchant, stash, loot, store, item, read, act, events, close };
}

function expectRefresh(event: EngineEvent) {
  expect(event.payload).toEqual({ refreshRequired: true });
  expect(event).not.toHaveProperty("actorUserId");
  expect(event).not.toHaveProperty("targetId");
}

describe("shared inventory projections", () => {
  it("reconciles a split stack and both directions of a container transfer without forwarding hidden contents", async () => {
    const { actor, stash, store, item, read, act, events, close } = await table();
    try {
      const gear = (id: string, extra: object) => item(id, "gear", {
        [DND5E_INVENTORY_METADATA_KEY]: { version: 1, quantity: 1, weightLb: 1, storage: { kind: "party_stash", stashId: stash.id }, ...extra },
      });
      const stack = gear("coins", { quantity: 5 });
      const container = gear("bag", { container: { capacityLb: 10 } });
      const child = gear("key", { parentItemId: container.id });
      store.state.items.push(stack, container, child);
      const transfer = async (source: Item, key: string, quantity = 1) => {
        const response = await act("inventory/items/" + source.id + "/transfer", "transfer-" + key, {
          destination: source.actorId ? { kind: "party_stash", stashId: stash.id } : { kind: "actor", actorId: actor.id },
          quantity, expectedUpdatedAt: source.updatedAt,
          expectedSourceUpdatedAt: source.actorId ? actor.updatedAt : stash.updatedAt,
          expectedDestinationUpdatedAt: source.actorId ? stash.updatedAt : actor.updatedAt,
        }, gm);
        expect(response.statusCode, response.body).toBe(200);
        return response.json<{ movedItems: Item[] }>().movedItems;
      };
      const visible = async () => (await read(peer, base + "/items")) as Item[];
      const changes = () => events.filter(({ targetId }) => targetId !== stash.id);
      const split = await transfer(stack, "split", 2);
      await expect.poll(() => changes().length).toBe(1);
      expect(changes()[0]!.type).toBe("item.created");
      expectRefresh(changes()[0]!);
      const after = await visible();
      expect(after.find(({ id }) => id === stack.id)!.data[DND5E_INVENTORY_METADATA_KEY]).toMatchObject({ quantity: 3 });
      expect(after.some(({ id }) => id === split[0]!.id)).toBe(false);
      await transfer(container, "pack");
      await expect.poll(() => changes().length).toBe(3);
      expect((await visible()).some(({ id }) => id === container.id || id === child.id)).toBe(false);
      await transfer(container, "unpack");
      await expect.poll(() => changes().length).toBe(5);
      expect((await visible()).map(({ id }) => id)).toEqual(expect.arrayContaining([container.id, child.id]));
      for (const event of changes()) expectRefresh(event);
    } finally {
      await close();
    }
  });

  it("withholds merchant cash from players in overview, lists, detail, snapshot, trade, retry and live events", async () => {
    const { actor, merchant, read, act, events, close } = await table();
    const check = (value: Item) => {
      const data = value.data[DND5E_MERCHANT_DATA_KEY];
      expect(data).toMatchObject({ catalog: [{ name: "Satchel" }] });
      expect(data).not.toHaveProperty("currency");
    };
    try {
      const overview = await read(player, base + "/dnd/inventory");
      check(overview.merchants[0]);
      expect(overview.warnings).not.toContain(merchant.name + " uses manual merchant liquidity");
      check((await read(player, base + "/items")).find((entry: Item) => entry.id === merchant.id));
      check(await read(player, "/api/v1/items/" + merchant.id));
      check((await read(peer, base + "/snapshot")).items.find((entry: Item) => entry.id === merchant.id));

      const payload = {
        actorId: actor.id,
        catalogEntryId: "pack",
        quantity: 2,
        expectedActorUpdatedAt: actor.updatedAt,
        expectedMerchantUpdatedAt: merchant.updatedAt,
      };
      const buy = "merchants/" + merchant.id + "/buy";
      const purchased = await act(buy, "buy-pack", payload);
      expect(purchased.statusCode).toBe(200);
      check(purchased.json().merchant);
      check((await act(buy, "buy-pack", payload)).json().merchant);
      const stale = await act(buy, "stale-pack", { ...payload, expectedActorUpdatedAt: actor.updatedAt });
      expect(stale.statusCode).toBe(409);
      check(stale.json().current);
      const sold = await act("merchants/" + merchant.id + "/sell", "sell-pack", {
        actorId: actor.id,
        itemId: purchased.json().item.id,
        quantity: 1,
        expectedActorUpdatedAt: actor.updatedAt,
        expectedMerchantUpdatedAt: merchant.updatedAt,
        expectedItemUpdatedAt: purchased.json().item.updatedAt,
      });
      expect(sold.statusCode).toBe(200);
      check(sold.json().merchant);
      await vi.waitFor(() => expect(events.filter(({ targetId }) => targetId === merchant.id)).toHaveLength(2));
      for (const event of events) if (event.targetId === merchant.id) check(event.payload);
      const full = await read(gm, "/api/v1/items/" + merchant.id);
      expect(full.data[DND5E_MERCHANT_DATA_KEY].currency).toEqual({ gp: 151, sp: 5, cp: 0 });
    } finally {
      await close();
    }
  });

  it("projects a claim identically in stash and loot views without removing it from manager or claimant reads", async () => {
    const { actor, stash, loot, read, act, events, close } = await table();
    try {
      const claim = await act("loot/" + loot.id + "/claim", "claim-loot", {
        actorId: actor.id,
        expectedUpdatedAt: loot.updatedAt,
        expectedStashUpdatedAt: stash.updatedAt,
        expectedActorUpdatedAt: actor.updatedAt,
      });
      expect(claim.statusCode).toBe(200);
      const inventory = await read(peer, base + "/dnd/inventory");
      const check = (value: Item) => {
        const data = value.data[DND5E_LOOT_DATA_KEY];
        expect(data).toMatchObject({ status: "claimed", claimedForActorId: actor.id });
        expect(data).not.toHaveProperty("claimedByUserId");
      };
      check(inventory.lootItems[0]);
      check(inventory.partyStashItems[0]);
      check(await read(peer, "/api/v1/items/" + loot.id));
      check((await read(peer, base + "/snapshot")).items.find((entry: Item) => entry.id === loot.id));
      await vi.waitFor(() => expect(events.some(({ targetId }) => targetId === loot.id)).toBe(true));
      for (const event of events) {
        if (event.targetId === loot.id) check(event.payload);
        if (event.targetId === loot.id || event.targetId === stash.id)
          expect(event.actorUserId).toBeUndefined();
      }
      for (const user of [gm, player]) {
        const full = await read(user, base + "/dnd/inventory");
        expect(full.lootItems[0].data[DND5E_LOOT_DATA_KEY].claimedByUserId).toBe(player);
        expect(full.partyStashItems[0].data[DND5E_LOOT_DATA_KEY].claimedByUserId).toBe(player);
      }
      const assigned = await act("loot/" + loot.id + "/assignment", "assign-loot", {
        action: "assign", actorId: actor.id, expectedUpdatedAt: loot.updatedAt,
        expectedStashUpdatedAt: stash.updatedAt, expectedActorUpdatedAt: actor.updatedAt,
      }, gm);
      expect(assigned.statusCode, assigned.body).toBe(200);
      await expect.poll(() => events.length).toBe(4);
      expectRefresh(events.at(-1)!);
      expect((await read(peer, base + "/snapshot")).items.some((entry: Item) => entry.id === loot.id)).toBe(false);
    } finally {
      await close();
    }
  });
});
