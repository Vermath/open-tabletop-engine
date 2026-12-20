import { randomUUID } from "node:crypto";
import { Socket } from "node:net";
import { createTimestamped, type EngineEvent, type Item, type RollableTable } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player", peer = "usr_peer", witness = "usr_witness";
const campaignId = "camp_demo";
const headers = () => ({ "x-user-id": gm, "idempotency-key": randomUUID() });

async function table() {
  const store = new MemoryStateStore();
  for (const userId of [peer, witness]) {
    store.state.users.push(createTimestamped("usr", { id: userId, displayName: userId }));
    store.state.members.push(createTimestamped("mem", { campaignId, userId, role: "player" as const }));
    store.state.organizationMembers.push(createTimestamped("orgmem", { organizationId: "org_demo", userId, role: "member" as const }));
  }
  const actor = store.state.actors.find(({ id }) => id === "act_generic_demo")!;
  const other = { ...structuredClone(actor), id: "act_peer", ownerUserId: peer };
  store.state.actors.push(other);
  const item = createTimestamped("itm", {
    campaignId, systemId: actor.systemId, actorId: actor.id, name: "Hidden key", type: "gear", data: { inscription: "hidden inscription" },
  });
  store.state.items.push(item);
  const link = { kind: "item" as const, id: item.id };
  store.state.rollableTables.push(createTimestamped("tbl", {
    campaignId, name: "Treasure", visibility: "public" as const, category: "loot" as const,
    entries: [{ text: "A clue", weight: 1, link }],
  }));
  const app = await buildApp({ store, requestLogStream: { write() {} } });
  await app.ready();
  const subscribe = async (userId: string) => {
    const client = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=" + campaignId + "&userId=" + userId, wsUpgradeContext(client));
    const events: EngineEvent[] = [];
    ws.on("message", (raw: unknown) => events.push(JSON.parse(String(raw))));
    return {
      items: () => events.filter((event) => event.type?.startsWith("item.")),
      actors: () => events.filter((event) => event.type === "actor.updated"),
      close: () => { ws.terminate(); client.destroy(); },
    };
  };
  const [first, second, third, manager] = await Promise.all([subscribe(player), subscribe(peer), subscribe(witness), subscribe(gm)]);
  const check = async (userId: string, visible: boolean) => {
    const response = await app.inject({ method: "GET", url: "/api/v1/campaigns/" + campaignId + "/snapshot", headers: { "x-user-id": userId } });
    expect(response.statusCode).toBe(200);
    const snapshot = response.json<{ items: Item[]; rollableTables: RollableTable[] }>();
    expect(snapshot.items.some(({ id }) => id === item.id)).toBe(visible);
    expect(snapshot.rollableTables[0]!.entries[0]!.link).toEqual(visible ? link : undefined);
  };
  const patch = async (collection: "items" | "actors", fields: object) => {
    const record = collection === "items" ? item : actor;
    const response = await app.inject({
      method: "PATCH", url: "/api/v1/" + collection + "/" + record.id, headers: headers(),
      payload: { expectedUpdatedAt: record.updatedAt, ...fields },
    });
    expect(response.statusCode, response.body).toBe(200);
  };
  return {
    first, second, third, manager, check, patch, other, item, app,
    close: async () => { for (const seat of [first, second, third, manager]) seat.close(); await app.close(); },
  };
}

function anonymous(event: EngineEvent) {
  expect(event.payload).toEqual({ refreshRequired: true });
  expect(event).not.toHaveProperty("targetId");
  expect(event).not.toHaveProperty("actorUserId");
}

it("refreshes only the readers gaining or losing an item and its table link, including on deletion", async () => {
  const { first, second, third, manager, check, patch, other, item, app, close } = await table();
  try {
    await check(player, true);
    await check(peer, false);
    await patch("items", { name: "Engraved key" });
    await expect.poll(() => first.items().length).toBe(1);
    expect(first.items()[0]!.payload).toMatchObject({ id: item.id, name: "Engraved key" });
    await patch("items", { actorId: other.id, name: "New secret" });
    await expect.poll(() => [first, second, manager].map((seat) => seat.items().length)).toEqual([2, 1, 2]);
    anonymous(first.items()[1]!);
    anonymous(second.items()[0]!);
    expect(manager.items()[1]!.payload).toMatchObject({ id: item.id, actorId: other.id });
    await check(player, false);
    await check(peer, true);
    await check(witness, false);
    await patch("items", { name: "Later secret" });
    const removed = await app.inject({ method: "DELETE", url: "/api/v1/items/" + item.id, query: { expectedUpdatedAt: item.updatedAt }, headers: headers() });
    expect(removed.statusCode, removed.body).toBe(200);
    await expect.poll(() => [second, manager].map((seat) => seat.items().at(-1)?.type)).toEqual(["item.deleted", "item.deleted"]);
    expect(second.items()[1]!.payload).toMatchObject({ id: item.id, name: "Later secret" });
    anonymous(second.items()[2]!);
    anonymous(manager.items().at(-1)!);
    expect(first.items()).toHaveLength(2);
    expect(third.items()).toEqual([]);
    expect(JSON.stringify(third.actors())).not.toContain(item.id);
    await check(peer, false);
    await check(gm, false);
  } finally {
    await close();
  }
});

it("refreshes inventory on owner and per-character permission changes while unchanged readers keep incremental updates", async () => {
  const { first, second, third, manager, check, patch, close } = await table();
  try {
    await patch("actors", { ownerUserId: peer });
    await expect.poll(() => [first, second].map((seat) => seat.actors().length)).toEqual([1, 1]);
    anonymous(first.actors()[0]!);
    anonymous(second.actors()[0]!);
    await check(player, false);
    await check(peer, true);
    await patch("actors", { permissions: { [player]: ["actor.readPrivate"] } });
    await check(player, true);
    await patch("actors", { name: "Revised name" });
    await patch("actors", { permissions: {} });
    await expect.poll(() => [first, second, third, manager].map((seat) => seat.actors().length)).toEqual([4, 4, 4, 4]);
    anonymous(first.actors()[1]!);
    expect(first.actors()[2]!.payload).toMatchObject({ name: "Revised name" });
    anonymous(first.actors()[3]!);
    for (const event of second.actors().slice(1)) expect(event.payload).toHaveProperty("data");
    for (const event of manager.actors()) expect(event.payload).toHaveProperty("data");
    for (const event of third.actors()) expect(event.payload).toMatchObject({ redacted: true, permissions: {}, data: {} });
    await check(player, false);
    await check(peer, true);
    await check(witness, false);
  } finally {
    await close();
  }
});
