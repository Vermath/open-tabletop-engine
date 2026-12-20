import { randomUUID } from "node:crypto";
import { createTimestamped, type RollableTable } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";
import { validTableEntries } from "./rollable-tables.js";

const campaignId = "camp_demo";
const collection = "/api/v1/campaigns/" + campaignId + "/rollable-tables";
const gm = { "x-user-id": "usr_demo_gm" };
const player = { "x-user-id": "usr_demo_player" };
const keyed = (seat = gm, key: string = randomUUID()) => ({ ...seat, "idempotency-key": key });
const result = { text: "A sealed envelope", weight: 3 };
const journal = { kind: "journal", id: "jnl_hook" };
const input = {
  name: "Clues", category: "rumor", visibility: "public",
  entries: [{ ...result, link: journal }],
};

describe("weighted result links", () => {
  it("rejects malformed or ambiguous links without changing legacy results", () => {
    expect(validTableEntries([result])).toBe(true);
    for (const link of [
      null, false, [], "journal", {}, { ...journal, id: 1 }, { ...journal, kind: "handout" },
      { ...journal, title: "copy" }, ...["", " ", "other ", "x".repeat(257)].map((id) => ({ ...journal, id })),
    ]) expect(validTableEntries([{ ...result, link }])).toBe(false);
  });

  it("projects each row for the reader, including stale draws, and never copies the linked record to chat", async () => {
    const store = new MemoryStateStore();
    const actor = store.state.actors[0]!;
    actor.ownerUserId = gm["x-user-id"];
    const item = createTimestamped("itm", {
      campaignId, actorId: actor.id, systemId: actor.systemId, type: "gear", name: "Secret map", data: {},
    });
    store.state.items.push(item);
    const entries = [
      ...input.entries,
      { text: "Visit the smith", weight: 1, link: { kind: "actor", id: actor.id } },
      { text: "A scrap of paper", weight: 2, link: { kind: "item", id: item.id } },
    ];
    const publicRows = [result, entries[1], { text: entries[2]!.text, weight: entries[2]!.weight }];
    const app = await buildApp({ store });
    try {
      const saved = await app.inject({ method: "POST", url: collection, headers: keyed(), payload: { ...input, entries } });
      expect(saved.statusCode, saved.body).toBe(200);
      const table = saved.json<RollableTable>();
      expect(table.entries).toEqual(entries);
      const list = (headers = player) => app.inject({ method: "GET", url: collection, headers });
      expect((await list()).json()[0].entries).toEqual(publicRows);
      const snapshot = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/snapshot", headers: player });
      expect(snapshot.json().rollableTables[0].entries).toEqual(publicRows);
      const draw = (expectedUpdatedAt: string) => app.inject({
        method: "POST", url: collection + "/" + table.id + "/draw", headers: keyed(player),
        payload: { visibility: "public", count: 3, expectedUpdatedAt },
      });
      const stale = await draw("2001-01-01T00:00:00Z");
      expect(stale.statusCode, stale.body).toBe(409);
      expect(stale.json().current.entries).toEqual(publicRows);
      const posted = await draw(table.updatedAt);
      expect(posted.statusCode, posted.body).toBe(200);
      expect(posted.json().tableDraws).toHaveLength(3);
      for (const { link } of entries) expect(posted.body).not.toContain(link.id);
      expect(posted.body).not.toContain(item.name);
      expect((await list(gm)).json()[0].entries).toEqual(entries);

      // The linked records can change without an edit to the table.
      store.state.journals[0]!.visibility = "public";
      store.state.actors[0]!.ownerUserId = player["x-user-id"];
      expect((await list()).json()[0]).toEqual(table);
      store.state.journals.length = 0;
      store.state.items.length = 0;
      expect((await list(gm)).json()[0].entries).toEqual(publicRows);
      expect(store.state.rollableTables[0]!.entries).toEqual(entries);
    } finally { await app.close(); }
  });

  it("checks the selected campaign and current access on writes, replays, recovery and deletion", async () => {
    const store = new MemoryStateStore();
    store.state.permissionGrants.push(createTimestamped("grant", {
      subjectType: "user" as const, subjectId: player["x-user-id"], campaignId, permissions: ["campaign.update" as const],
    }));
    store.state.journals.push({ ...store.state.journals[0]!, campaignId: "elsewhere", id: "foreign", visibility: "public" });
    const app = await buildApp({ store });
    try {
      const create = (id: string, key: string = randomUUID(), check = false) => app.inject({
        method: "POST", url: collection, headers: { ...keyed(player, key), ...(check && { "x-otte-replay-only": "1" }) },
        payload: { ...input, entries: [{ ...result, link: { ...journal, id } }] },
      });
      for (const id of ["foreign", "missing", journal.id]) {
        const denied = await create(id);
        expect(denied.statusCode, denied.body).toBe(400);
        expect(denied.body).not.toContain(id);
      }
      store.state.journals[0]!.visibility = "public";
      const saved = await create(journal.id, "table-save");
      expect(saved.statusCode, saved.body).toBe(200);
      const table = saved.json<RollableTable>();
      expect(table.entries).toEqual(input.entries);
      const url = collection + "/" + table.id;
      const rename = () => app.inject({
        method: "PATCH", url, headers: keyed(player, "table-rename"), payload: { name: "Leads", expectedUpdatedAt: table.updatedAt },
      });
      const renamed = (await rename()).json<RollableTable>();
      expect(renamed.entries).toEqual(input.entries);
      store.state.journals[0]!.visibility = "gm_only";
      for (const replay of [await create(journal.id, "table-save"), await create(journal.id, "table-save", true), await rename()]) {
        expect(replay.headers["idempotency-replayed"]).toBe("true");
        expect(replay.json().entries).toEqual([result]);
      }
      const update = (payload: object, expectedUpdatedAt = renamed.updatedAt) => app.inject({
        method: "PATCH", url, headers: keyed(player), payload: { ...payload, expectedUpdatedAt },
      });
      expect((await update({ entries: input.entries })).statusCode).toBe(400);
      expect((await update(input, table.updatedAt)).json().current.entries).toEqual([result]);
      const changed = await update({ name: "New leads" });
      expect(changed.json().entries).toEqual([result]);
      expect(store.state.rollableTables[0]!.entries).toEqual(input.entries);
      const removed = await app.inject({
        method: "DELETE", url, headers: keyed(player), query: { expectedUpdatedAt: changed.json().updatedAt },
      });
      expect(removed.json().entries).toEqual([result]);
    } finally { await app.close(); }
  });
});
