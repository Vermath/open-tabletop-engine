import { randomUUID } from "node:crypto";
import type { ChatMessage, RollableTable, RollableTableEntry } from "@open-tabletop/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { drawDistinctResults } from "./rollable-tables.js";
import { MemoryStateStore } from "./store.js";

const path = "/api/v1/campaigns/camp_demo/rollable-tables";
const close: Array<() => Promise<void>> = [];
afterEach(async () => { for (const stop of close.splice(0)) await stop(); });

async function setup() {
  const store = new MemoryStateStore();
  const app = await buildApp({ store });
  close.push(async () => { await app.close(); });
  const headers = (key: string, player = false) => ({ "x-user-id": player ? "usr_demo_player" : "usr_demo_gm", "idempotency-key": key });
  async function create(name: string, rows: (string | RollableTableEntry)[], visibility: "public" | "gm_only" = "public") {
    const result = await app.inject({
      method: "POST", url: path, headers: headers(randomUUID()),
      payload: { name, category: "loot", visibility, entries: rows.map((row) => typeof row === "string" ? { text: row, weight: 1 } : row) },
    });
    expect(result.statusCode, result.body.slice(0, 160)).toBe(200);
    return result.json<RollableTable>();
  }
  const draw = (table: RollableTable, payload: object, key: string = randomUUID(), player = false) =>
    app.inject({ method: "POST", url: path + "/" + table.id + "/draw", headers: headers(key, player), payload });
  const publicView = async () => app.inject({
    method: "GET", url: "/api/v1/campaigns/camp_demo/snapshot", headers: { "x-user-id": "usr_demo_player" },
  });
  return { store, create, draw, publicView };
}

const link = (row: RollableTable) => ({ tableId: row.id, expectedUpdatedAt: row.updatedAt });

describe("weighted table batches", () => {
  it("removes all tickets of a chosen result, including canonically equivalent text, without mutating entries", () => {
    const entries = [
      { text: "Hélice", weight: 2 }, { text: "Key", weight: 1 }, { text: "He\u0301lice", weight: 5 }, { text: "Anchor", weight: 2 },
    ];
    const totals: number[] = [];
    const tickets = [3, 2];
    const table = { id: "cargo", updatedAt: "now", entries };
    const source = { tableId: table.id, tableUpdatedAt: table.updatedAt };
    expect(drawDistinctResults(table, 3, (max) => { totals.push(max); return tickets.shift()!; })).toEqual([
      { text: "He\u0301lice", receipt: { ...source, entryIndex: 2, ticket: 4, ticketCount: 10 } },
      { text: "Anchor", receipt: { ...source, entryIndex: 3, ticket: 3, ticketCount: 3 } },
      { text: "Key", receipt: { ...source, entryIndex: 1, ticket: 1, ticketCount: 1 } },
    ]);
    expect(totals).toEqual([10, 3]);
    expect(entries).toHaveLength(4);
    for (const count of [0, 1, 1.5, 4, 7]) expect(drawDistinctResults(table, count)).toBeUndefined();
  });

  it("retains the original row and last ticket at the six-pick and 100-row limits", () => {
    const entries = Array.from({ length: 100 }, (_, i) => ({ text: String(i), weight: 10_000 }));
    const table = { id: "cargo", updatedAt: "now", entries };
    const bounds: number[] = [];
    const draws = drawDistinctResults(table, 6, (max) => { bounds.push(max); return max - 1; });
    expect(bounds).toEqual([1_000_000, 990_000, 980_000, 970_000, 960_000, 950_000]);
    expect(draws).toEqual(bounds.map((ticketCount, i) => ({
      text: String(99 - i),
      receipt: { tableId: table.id, tableUpdatedAt: table.updatedAt, entryIndex: 99 - i, ticket: ticketCount, ticketCount },
    })));
  });

  it("publishes one numbered, unique chat result and binds a durable retry to the entire batch", async () => {
    const { create, store, draw } = await setup();
    const table = await create("Lost cargo", ["Glass", "Salt", { text: "Glass", weight: 5 }, { text: "Cork", weight: 3 }]);
    const payload = { count: 3, visibility: "public", expectedUpdatedAt: table.updatedAt };
    const key = randomUUID();
    const first = await draw(table, payload, key, true);
    expect(first.statusCode, first.body).toBe(200);
    const result = first.json<ChatMessage>();
    expect(result).toMatchObject({ visibility: "public", rollableTableId: table.id, userId: "usr_demo_player" });
    const [name, ...lines] = result.body.split("\n");
    expect(name).toBe(table.name);
    expect(lines.map((line, i) => line.replace(new RegExp("^" + (i + 1) + "\\. "), "")).sort()).toEqual(["Cork", "Glass", "Salt"]);
    // Reconstruct each ticket pool independently, retaining the original row numbers.
    let tickets = table.entries.flatMap(({ weight }, i) => Array.from({ length: weight }, () => i));
    expect(result.tableDraws).toHaveLength(3);
    for (const [i, pick] of result.tableDraws!.entries()) {
      const entryIndex = tickets[pick.ticket - 1]!;
      expect(pick).toEqual({ tableId: table.id, tableUpdatedAt: table.updatedAt, ticketCount: tickets.length, ticket: pick.ticket, entryIndex });
      const { text } = table.entries[entryIndex]!;
      expect(lines[i]).toBe(`${i + 1}. ${text}`);
      tickets = tickets.filter((index) => table.entries[index]!.text !== text);
    }
    expect((await draw(table, payload, key, true)).json()).toEqual(result);
    store.state.idempotencyRecords = store.state.idempotencyRecords.filter((row) => row.key !== key);
    store.save();
    store.flush();
    for (const other of [{ ...payload, count: 2 }, { visibility: "public" }]) expect((await draw(table, other, key, true)).statusCode).toBe(409);
    const retry = await draw(table, payload, key, true);
    expect(retry.headers["idempotency-replayed"]).toBe("true");
    expect(retry.json()).toEqual(result);
    expect(store.state.chat.filter((message) => message.rollableTableId === table.id)).toHaveLength(1);
  });

  it("combines up to three named results, shares only public groups and hides private linked data from other seats", async () => {
    const { create, draw, publicView, store } = await setup();
    const first = await create("Who", ["Captain"]);
    const second = await create("Where", ["Wharf"]);
    const third = await create("What", ["Compass"]);
    const secret = await create("Buried clue", ["Unmarked grave"], "gm_only");
    const group = { visibility: "public", linked: [link(second), link(third)], expectedUpdatedAt: first.updatedAt };
    const publicDraw = await draw(first, group, randomUUID(), true);
    expect(publicDraw.statusCode, publicDraw.body).toBe(200);
    expect(publicDraw.json().body).toBe("Who: Captain\nWhere: Wharf\nWhat: Compass");
    const onlyTicket = (table: RollableTable) =>
      ({ tableId: table.id, tableUpdatedAt: table.updatedAt, entryIndex: 0, ticket: 1, ticketCount: 1 });
    expect(publicDraw.json<ChatMessage>().tableDraws).toEqual([first, second, third].map(onlyTicket));
    expect(publicDraw.json<ChatMessage>().rollId).toBeUndefined();
    const mixed = { ...group, linked: [link(second), link(secret)] };
    const denied = await draw(first, mixed, randomUUID(), true);
    expect(denied.statusCode).toBe(404);
    expect(denied.body).not.toContain(secret.name);
    expect((await draw(first, mixed)).statusCode).toBe(400);
    expect((await draw(first, { ...group, visibility: "gm_only" }, randomUUID(), true)).statusCode).toBe(403);
    const privateDraw = await draw(first, { ...mixed, visibility: "gm_only" });
    expect(privateDraw.statusCode).toBe(200);
    expect(privateDraw.json().body).toContain("Buried clue: Unmarked grave");
    expect(privateDraw.json<ChatMessage>().tableDraws).toEqual([first, second, secret].map(onlyTicket));
    const visible = await publicView();
    expect(visible.statusCode).toBe(200);
    expect(visible.body).toContain(publicDraw.json().id);
    expect(visible.body).not.toContain(privateDraw.json().id);
    expect(visible.body).not.toContain("Unmarked grave");
    expect(visible.body).not.toContain(secret.id);
    expect(store.state.chat.filter((message) => message.rollableTableId === first.id)).toHaveLength(2);
  });

  it("rechecks the private audience when the same user retries after losing the GM role", async () => {
    const { store, create, draw } = await setup();
    const table = await create("Watch", ["Midnight"]);
    const secret = await create("Destination", ["Secret stair"], "gm_only");
    const key = randomUUID();
    const input = { visibility: "gm_only", expectedUpdatedAt: table.updatedAt, linked: [link(secret)] };
    const [first, duplicate] = await Promise.all([draw(table, input, key), draw(table, input, key)]);
    expect(first.statusCode).toBe(200);
    expect(duplicate.json()).toEqual(first.json());
    const seat = store.state.members.find((row) => row.campaignId === table.campaignId && row.userId === "usr_demo_gm")!;
    seat.role = "player";
    const denied = await draw(table, input, key);
    expect(denied.statusCode).toBe(403);
    expect(denied.body).not.toContain("Secret stair");
    expect(denied.body).not.toContain(secret.id);
    expect(store.state.chat.filter((message) => message.rollableTableId === table.id)).toHaveLength(1);
  });

  it("replays a legacy chat result after an edit without fabricating a ticket from the current table", async () => {
    const { create, store, draw } = await setup();
    const table = await create("Watch", ["Midnight"]);
    const key = randomUUID();
    const payload = { visibility: "public" };
    const first = await draw(table, payload, key, true);
    expect(first.statusCode).toBe(200);
    const legacy = store.state.chat.find((row) => row.id === first.json().id)!;
    delete legacy.tableDraws;
    store.state.idempotencyRecords = store.state.idempotencyRecords.filter((record) => record.key !== key);
    const current = store.state.rollableTables.find((row) => row.id === table.id)!;
    current.entries = [{ text: "Dawn", weight: 42 }];
    current.updatedAt = "2030-01-01T00:00:00.000Z";
    store.save();
    store.flush();
    const retry = await draw(table, payload, key, true);
    expect(retry.headers["idempotency-replayed"]).toBe("true");
    expect(retry.json()).toEqual(legacy);
    expect(retry.json().body).toBe("Watch: Midnight");
    expect(retry.json()).not.toHaveProperty("tableDraws");
  });

  it("rejects stale, ambiguous, oversized or cross-campaign batches with no partial draw", async () => {
    const { create, store, draw } = await setup();
    const first = await create("Stone", ["Agate", "Jade", "Jade"]);
    const other = await create("Metal", ["Gold"]);
    const basic = { visibility: "public", expectedUpdatedAt: first.updatedAt };
    const older = "2025-01-01T00:00:00.000Z";
    for (const invalid of [
      { count: 0 }, { count: 1 }, { count: 1.5 }, { count: 3 }, { count: 7 }, { count: 2, linked: [link(other)] },
      { linked: [] }, { linked: [link(first)] }, { linked: [link(other), link(other)] }, { linked: [link(other), link(other), link(other)] },
      { linked: [{ tableId: other.id }] }, { count: 2, expectedUpdatedAt: undefined },
      { count: 2, ticket: 1 }, { count: 2, tableDraws: [] },
    ]) {
      const response = await draw(first, { ...basic, ...invalid });
      expect(response.statusCode, JSON.stringify(invalid) + " " + response.body.slice(0, 90)).toBe(400);
    }
    expect((await draw(first, { ...basic, count: 2, expectedUpdatedAt: older })).statusCode).toBe(409);
    expect((await draw(first, { ...basic, linked: [{ ...link(other), expectedUpdatedAt: older }] })).statusCode).toBe(409);
    store.state.rollableTables.find((table) => table.id === other.id)!.campaignId = "camp_elsewhere";
    expect((await draw(first, { ...basic, linked: [link(other)] })).statusCode).toBe(404);
    expect(store.state.chat.some((message) => message.rollableTableId === first.id)).toBe(false);
  });
});
