import type { DndCustomContentKind, RulebookCampaignReceipt, RulebookDetails, RulebookInfo, RulebookList } from "@open-tabletop/api-contracts";
import { createTimestamped, type Item } from "@open-tabletop/core";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { campaign, campaignId, gm, peer, player, reopen, table } from "./fixtures/area-spells.js";
import { makeArchive } from "@open-tabletop/core";

type App = Awaited<ReturnType<typeof reopen>>["app"];
const books = "/dnd/rulebooks", library = "/dnd/custom-content";
const second = "camp_second";
const spell = {
  level: 1, classes: ["Warlock"], school: "necromancy", castingTime: "1 action", range: "60 ft", duration: "Instantaneous",
  components: { verbal: true }, saveAbility: "constitution", damageFormula: "2d6", damageType: "necrotic", description: "Shadows bite.",
};
const draft = (kind: DndCustomContentKind, name: string, data: object, license = "Private") => ({
  kind, name, summary: name + " from the book.", sourceName: "Shadow book", sourceVersion: "1", contentVersion: "1",
  license: { usage: "private_home_game", name: license }, data,
});

async function shelf() {
  const { state } = await table();
  const home = state.campaigns.find((row) => row.id === campaignId)!;
  state.campaigns.push({ ...structuredClone(home), id: second, name: "Second table" });
  state.members.push({ ...state.members.find((row) => row.campaignId === campaignId && row.userId === gm)!, id: "mem_second", campaignId: second });
  const { app, reopened: store } = await reopen(state);
  const send = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object, user = gm, at = campaign) =>
    app.inject({ method, url: at + url, headers: { "x-user-id": user, ...(method !== "GET" && { "idempotency-key": randomUUID() }) }, ...(payload && { payload }) });
  const revision = (id = campaignId) => store.state.campaigns.find((row) => row.id === id)!.updatedAt;
  const add = async (name: string, data: object = {}) => {
    const response = await send("POST", library, { ...draft("spell", name, { ...spell, ...data }), expectedUpdatedAt: revision() });
    expect(response.statusCode, response.body).toBe(201);
    return response.json<{ item: Item }>().item.id;
  };
  const make = async (itemIds: string[]) => {
    const response = await send("POST", books, { name: "Shadow book", itemIds, expectedUpdatedAt: revision() });
    expect(response.statusCode, response.body).toBe(201);
    return response.json<RulebookCampaignReceipt>().book!;
  };
  const secondUrl = campaign.replace(campaignId, second);
  const use = (bookId: string) => send("POST", books + "/" + bookId + "/campaign", { expectedUpdatedAt: revision(second) }, gm, secondUrl);
  const list = async (at = campaign) => (await send("GET", books, undefined, gm, at)).json<RulebookList>().books;
  const entries = async (at = campaign) => (await send("GET", library, undefined, gm, at)).json<Array<{ item: Item; book?: { edited: boolean }; draft: { data: Record<string, unknown> } }>>();
  return { app: app as App, store, send, revision, add, make, use, list, entries, secondUrl };
}

describe("books saved on the server", () => {
  it("keeps a book for every campaign its GM runs, through a restart", async () => {
    const t = await shelf();
    const ids = [await t.add("Shadow Bolt"), await t.add("Haunt")];
    const book = await t.make(ids);
    expect(book).toMatchObject({ name: "Shadow book", owned: true, counts: { spell: 2 }, campaign: { entries: 2, added: 0, changed: 0, removed: 0, edited: 0 } });
    // The entry itself never shows its bookkeeping.
    const [first] = await t.entries();
    expect(first).toMatchObject({ book: { name: "Shadow book", edited: false } });
    expect(first!.draft.data).not.toHaveProperty("rulebook");

    t.store.flush();
    const again = await reopen(t.store.state);
    const listed = await again.app.inject({ url: t.secondUrl + books, headers: { "x-user-id": gm } });
    expect(listed.json<RulebookList>().books).toEqual([expect.objectContaining({ id: book.id, counts: { spell: 2 } })]);
    expect(listed.json<RulebookList>().books[0]).not.toHaveProperty("campaign");

    const used = await t.use(book.id);
    expect(used.statusCode, used.body).toBe(200);
    expect(used.json()).toMatchObject({ added: 2, changed: 0, removed: 0, kept: 0 });
    const copies = await t.entries(t.secondUrl);
    expect(copies.map((row) => row.item.name)).toEqual(["Haunt", "Shadow Bolt"]);
    expect(ids).not.toContain(copies[0]!.item.id);
    const catalog = (await t.send("GET", "/systems/dnd-5e-srd/compendium?types=spell&q=Haunt", undefined, gm, t.secondUrl)).json();
    expect(catalog.entries[0]).toMatchObject({ id: "campaign-item:" + copies[0]!.item.id, name: "Haunt" });
    expect(JSON.stringify(catalog)).not.toContain(book.id);
    // Hundreds of entries must not load with every snapshot or travel in an archive as a book.
    const items = (await t.app.inject({ url: t.secondUrl + "/snapshot", headers: { "x-user-id": gm } })).json().items as Item[];
    expect(items.some((item) => item.name === "Haunt")).toBe(false);
    const archive = makeArchive(t.store.state, second);
    expect([archive.data.rulebooks, archive.data.rulebookEntries]).toEqual([[], []]);
    expect(archive.data.items.filter((item) => item.name === "Haunt")).toHaveLength(1);
  });

  it("updates a campaign's copy but keeps the GM's own edits and deletions", async () => {
    const t = await shelf();
    const [bolt, haunt, curse, rot] = [await t.add("Shadow Bolt"), await t.add("Haunt"), await t.add("Curse"), await t.add("Rot")];
    const book = await t.make([bolt, haunt, curse, rot]);
    await t.use(book.id);
    const copy = async (name: string) => (await t.entries(t.secondUrl)).find((row) => row.item.name === name);
    const mine = (await copy("Haunt"))!;
    const edited = await t.send("PATCH", library + "/" + mine.item.id,
      { ...draft("spell", "Haunt", { ...spell, damageFormula: "9d6" }), expectedUpdatedAt: mine.item.updatedAt }, gm, t.secondUrl);
    expect(edited.json()).toMatchObject({ book: { edited: true } });
    const unwanted = (await copy("Curse"))!;
    expect((await t.send("DELETE", library + "/" + unwanted.item.id + "?expectedUpdatedAt=" + unwanted.item.updatedAt, undefined, gm, t.secondUrl)).statusCode).toBe(200);
    expect(await copy("Curse")).toBeUndefined();

    // Change two spells at home, save them to the book, drop one and add another.
    for (const id of [bolt, haunt]) {
      const row = (await t.entries()).find((entry) => entry.item.id === id)!;
      expect((await t.send("PATCH", library + "/" + id, { ...draft("spell", row.item.name, { ...spell, damageFormula: "4d6" }), expectedUpdatedAt: row.item.updatedAt })).statusCode).toBe(200);
    }
    const details = (await t.send("GET", books + "/" + book.id)).json<RulebookDetails>();
    const patched = await t.send("PATCH", books + "/" + book.id, {
      expectedUpdatedAt: details.updatedAt, name: "Shadow book II", itemIds: [bolt, haunt, await t.add("Soulfire")],
      removeEntryIds: [details.entries.find((entry) => entry.draft.name === "Rot")!.id],
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.json<RulebookInfo>()).toMatchObject({ name: "Shadow book II", counts: { spell: 4 } });
    expect((await t.list(t.secondUrl))[0]!.campaign).toEqual({ entries: 3, edited: 1, added: 1, changed: 1, removed: 1 });

    const updated = await t.use(book.id);
    expect(updated.json(), updated.body).toMatchObject({ added: 1, changed: 1, removed: 1, kept: 1 });
    expect((await t.entries(t.secondUrl)).map((row) => [row.item.name, row.draft.data.damageFormula])).toEqual([["Haunt", "9d6"], ["Shadow Bolt", "4d6"], ["Soulfire", "2d6"]]);

    // Off removes the whole book, markers included. Deleting the book leaves the other table alone.
    const off = await t.send("DELETE", books + "/" + book.id + "/campaign?expectedUpdatedAt=" + t.revision(second), undefined, gm, t.secondUrl);
    expect(off.json(), off.body).toMatchObject({ removed: 3 });
    expect(t.store.state.items.filter((item) => item.campaignId === second && item.data.rulebook)).toEqual([]);
    const latest = (await t.list())[0]!;
    expect((await t.send("DELETE", books + "/" + book.id + "?expectedUpdatedAt=" + latest.updatedAt)).json()).toEqual({ deleted: true });
    expect(t.store.state.rulebookEntries).toEqual([]);
    expect((await t.list())[0]).toMatchObject({ owned: false, deleted: true, campaign: { added: 0, changed: 0, removed: 0 } });
    const left = await t.entries();
    expect(left.some((row) => row.item.name === "Shadow Bolt")).toBe(true);
    // What stayed here can go into a new book, and then the old one is gone for good.
    const rescued = await t.make(left.map((row) => row.item.id));
    expect(rescued).toMatchObject({ owned: true, campaign: { entries: left.length } });
    expect(rescued).not.toHaveProperty("deleted");
    expect((await t.list()).map((row) => row.id)).toEqual([rescued.id]);
  });

  it("lets only the DM add, read or change books", async () => {
    const t = await shelf();
    const id = await t.add("Shadow Bolt");
    const body = { name: "Mine", itemIds: [id], expectedUpdatedAt: t.revision() };
    const book = await t.make([id]);
    t.store.state.members.find((row) => row.campaignId === campaignId && row.userId === peer)!.role = "assistant_gm";
    const at = "?expectedUpdatedAt=" + t.revision();
    for (const user of [player, peer]) {
      for (const [method, url, payload] of [
        ["GET", books], ["POST", books, body], ["GET", books + "/" + book.id], ["PATCH", books + "/" + book.id, { expectedUpdatedAt: book.updatedAt, name: "Taken" }],
        ["DELETE", books + "/" + book.id + at], ["POST", books + "/" + book.id + "/campaign", { expectedUpdatedAt: t.revision() }], ["DELETE", books + "/" + book.id + "/campaign" + at],
      ] as const) expect([method, url, (await t.send(method, url, payload, user)).statusCode]).toEqual([method, url, 403]);
    }
    // Another GM sees that the book is on here, but can't open or change the owner's copy.
    t.store.state.members.find((row) => row.campaignId === campaignId && row.userId === peer)!.role = "gm";
    expect((await t.send("GET", books, undefined, peer)).json<RulebookList>().books).toEqual([
      expect.objectContaining({ id: book.id, owned: false, campaign: expect.objectContaining({ entries: 1 }) })]);
    expect((await t.send("GET", books + "/" + book.id, undefined, peer)).statusCode).toBe(404);
    expect((await t.send("PATCH", books + "/" + book.id, { expectedUpdatedAt: book.updatedAt, name: "Taken" }, peer)).statusCode).toBe(404);
  });

  it("changes nothing after a stale review or for an entry in another book", async () => {
    const t = await shelf();
    const id = await t.add("Shadow Bolt");
    const old = t.revision();
    const book = await t.make([id]);
    const before = structuredClone([t.store.state.rulebooks, t.store.state.rulebookEntries, t.store.state.items]);
    expect((await t.send("POST", books, { name: "Again", itemIds: [id], expectedUpdatedAt: old })).statusCode).toBe(409);
    expect((await t.send("POST", books, { name: "Again", itemIds: [id], expectedUpdatedAt: t.revision() })).statusCode).toBe(409);
    expect((await t.send("PATCH", books + "/" + book.id, { expectedUpdatedAt: old, name: "Late" })).statusCode).toBe(409);
    expect((await t.send("POST", books + "/" + book.id + "/campaign", { expectedUpdatedAt: old })).statusCode).toBe(409);
    expect((await t.send("PATCH", books + "/" + book.id, { expectedUpdatedAt: book.updatedAt, removeEntryIds: ["rbe_other"] })).statusCode).toBe(409);
    // An entry this server no longer accepts stops the whole update.
    const other = structuredClone(t.store.state.rulebookEntries[0]!);
    t.store.state.rulebookEntries.push({ ...createTimestamped("rbe", { bookId: book.id, draft: { ...other.draft, name: "Broken", data: { ...other.draft.data, damageFormula: "lots" } } }) });
    const items = t.store.state.items.length;
    const refused = await t.use(book.id);
    expect([refused.statusCode, refused.json().message]).toEqual([422, expect.stringContaining("Broken needs a fix")]);
    expect(t.store.state.items).toHaveLength(items);
    t.store.state.rulebookEntries.pop();
    expect([t.store.state.rulebooks, t.store.state.rulebookEntries, t.store.state.items]).toEqual(before);
  });
});
