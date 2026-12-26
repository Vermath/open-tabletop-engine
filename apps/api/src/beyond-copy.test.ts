import type { AiProvider, AiProviderEvent, AiProviderRequest } from "@open-tabletop/ai-core";
import type { BeyondCopyFile, BeyondCopyInfo, BookReadingDetails, BookReadingInfo } from "@open-tabletop/api-contracts";
import { makeArchive, seedState } from "@open-tabletop/core";
import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { beyondCookie, beyondSignInWorks, pullBeyond } from "./beyond-client.js";
import { alreadyIncluded, beyondPages, beyondText, plainText } from "./beyond-text.js";
import { bookKindGuides } from "./book-guide.js";
import { campaign, campaignId, gm, player } from "./fixtures/area-spells.js";
import { beyondCookieForTests as cookie, beyondStandIn } from "./fixtures/beyond.js";
import { MemoryStateStore } from "./store.js";

const url = campaign + "/dnd/beyond-copy";
const closing: Array<() => Promise<unknown>> = [];
afterEach(async () => { while (closing.length) await closing.pop()!(); });

/** Builds what it is asked for from the guide's examples, and remembers the requests. */
function builder() {
  const requests: AiProviderRequest[] = [];
  const examples = Object.values(bookKindGuides).map(({ example }) => example);
  const provider: AiProvider = {
    id: "stand-in", label: "Stand-in", signedIn: async () => true,
    async *stream(request): AsyncGenerator<AiProviderEvent> {
      requests.push(request);
      const task = String(request.messages.at(-1)!.content);
      const entries = [...task.matchAll(/^(\d+)\. (?:([a-z]+) )?"([^"]+)"/gm)].map(([, ref, kind, name]) =>
        ({ ref: Number(ref), ok: true, ...(examples.find((row) => row.name === name) ?? (kind && bookKindGuides[kind as "spell"]?.example)), name, byHand: [] }));
      yield { type: "message.completed", content: JSON.stringify({ entries: task.startsWith("You are listing") ? [{ kind: "class", name: "Tidewarden", firstPage: 1, lastPage: 1, pools: ["Tide"] }] : entries }) } as AiProviderEvent;
    },
  };
  return { provider, requests };
}

async function table(beyond = beyondStandIn(), store = new MemoryStateStore(seedState())) {
  const ai = builder(), logs: string[] = [];
  const app = await buildApp({ store, rateLimit: { enabled: false }, aiProvider: ai.provider, bookRetryMs: 0, beyond: { fetch: beyond.fetch, pauseMs: 0 }, requestLogStream: { write: (line: string) => { logs.push(line); } } });
  closing.push(() => app.close());
  await app.ready();
  const send = (method: "GET" | "POST" | "DELETE", path = "", payload?: object, user = gm) => app.inject({
    method, url: path.startsWith("/api") ? path : url + path, headers: { "x-user-id": user, ...(method !== "GET" && { "idempotency-key": randomUUID() }) }, ...(payload && { payload }),
  });
  const info = async () => (await send("GET")).json<BeyondCopyInfo>();
  const copy = async () => {
    const started = await send("POST", "", { cookie });
    expect(started.statusCode, started.body).toBe(202);
    await vi.waitFor(async () => expect((await info()).copying).toBeUndefined(), { timeout: 10_000, interval: 5 });
    return info();
  };
  return { app, store, ai, beyond, logs, send, info, copy };
}

describe("copying from D&D Beyond", () => {
  it("copies everything once, sorts it by book and never keeps the sign-in", async () => {
    const t = await table();
    expect(await t.info()).toEqual({ missing: [], books: [] });
    const done = await t.copy();
    expect(done).toMatchObject({ missing: [], copiedAt: expect.any(String) });
    expect(done.problem).toBeUndefined();
    expect(done.books).toEqual([
      { sourceId: 1, name: "Basic Rules", counts: { class: 1, spell: 1, monster: 1 }, included: { class: 1, spell: 1, monster: 1 } },
      { sourceId: 200, name: "Tides of the Harbor", counts: { class: 1, subclass: 1, species: 1, background: 1, feat: 1, spell: 2, item: 2, monster: 1 }, included: { spell: 1, item: 1 } },
      { sourceId: 0, name: "Homebrew and extras", counts: { monster: 1 }, included: {} },
    ]);
    // The cookie went to one address, once, and says nothing about whose server this is.
    const withCookie = t.beyond.calls.filter(({ headers }) => headers.has("cookie"));
    expect(withCookie.map((call) => call.url.href)).toEqual(["https://auth-service.dndbeyond.com/v1/cobalt-token"]);
    expect(new Set(t.beyond.calls.map(({ headers }) => headers.get("user-agent")))).toEqual(new Set(["OpenTabletop"]));
    expect(t.beyond.calls.every(({ url: { protocol, host } }) => protocol === "https:" && host.endsWith(".dndbeyond.com"))).toBe(true);
    for (const kept of [JSON.stringify(t.store.state), t.logs.join("")]) {
      expect(kept).not.toContain(cookie);
      expect(kept).not.toContain("short.lived.token");
    }
    const archive = JSON.stringify(makeArchive(t.store.state, campaignId));
    expect(t.store.state.beyondBooks.some(({ data }) => archive.includes(data))).toBe(false);
  });

  it("belongs to the GM who made it, and players never get near it", async () => {
    const t = await table();
    await t.copy();
    const calls = t.beyond.calls.length;
    for (const [method, path, body] of [
      ["GET", ""], ["POST", "", { cookie }], ["DELETE", ""], ["DELETE", "/run"], ["GET", "/file"], ["POST", "/readings", { sourceId: 200, kinds: ["spell"] }],
    ] as const) expect((await t.send(method, path, body, player)).statusCode, method + path).toBe(403);
    expect(t.beyond.calls).toHaveLength(calls);
    expect((await t.info()).books).toHaveLength(3);
  });

  it("refuses what can't be a cookie, before anything is sent", async () => {
    const t = await table();
    for (const bad of ["short", "one two three four five", "abc\r\nX-Injected: yes-and-more-text", "käse-käse-käse-käse-käse"]) expect((await t.send("POST", "", { cookie: bad })).statusCode, bad).toBe(400);
    expect(t.beyond.calls).toHaveLength(0);
    expect(beyondCookie(`Geo=1; CobaltSession=${cookie}; other=2`)).toBe(cookie);
    expect(beyondCookie(`  "${cookie}"\n`)).toBe(cookie);
  });

  it("tells a real sign-in from a visitor's cookie, and leaves other problems to the copy", async () => {
    const { fetch, calls } = beyondStandIn();
    expect(await beyondSignInWorks(cookie, fetch)).toBe(true);
    expect(await beyondSignInWorks("somebody-who-is-only-visiting", fetch)).toBe(false);
    expect(calls.map((call) => call.url.host)).toEqual(["auth-service.dndbeyond.com", "auth-service.dndbeyond.com"]);
    expect(await beyondSignInWorks("short", fetch)).toBe(false);
    expect(calls).toHaveLength(2);
    const discarded: number[] = [];
    const answers = (status: number) => beyondStandIn(() => new Response(
      new ReadableStream({ cancel() { discarded.push(status); } }), { status },
    )).fetch;
    expect(await beyondSignInWorks(cookie, answers(401))).toBe(false);
    expect(await beyondSignInWorks(cookie, answers(403))).toBe(true);
    expect(discarded).toEqual([401, 403]);
    expect(await beyondSignInWorks(cookie, () => Promise.reject(new Error("offline")))).toBe(true);
  });

  it("says what went wrong with the sign-in and keeps the older copy", async () => {
    let refuse = false;
    const t = await table(beyondStandIn((to) => refuse && to.host.startsWith("auth") ? Response.json({ token: null }) : undefined));
    const first = await t.copy();
    refuse = true;
    const second = await t.copy();
    expect(second.problem).toContain("didn’t accept that sign-in");
    expect(second.books).toEqual(first.books);
    expect(second.copiedAt).toBe(first.copiedAt);
  });

  it("stops when D&D Beyond says no, and keeps the parts that already came", async () => {
    const t = await table(beyondStandIn((to) => to.pathname.endsWith("/items") ? new Response("<html>Are you a person?</html>", { status: 403 }) : undefined));
    const done = await t.copy();
    expect(done.problem).toContain("turned this server away");
    expect(done.missing).toEqual(["item", "monster"]);
    expect(done.books.find((book) => book.sourceId === 200)!.counts).toMatchObject({ class: 1, spell: 2 });
    expect(t.beyond.calls.at(-1)!.url.pathname).toMatch(/\/items$/);
  });

  it("keeps the spells it already has when a later spell request is refused", async () => {
    const t = await table(beyondStandIn((to) => to.pathname.endsWith("/always-known-spells") ? new Response(null, { status: 403 }) : undefined));
    const done = await t.copy();
    expect(done.missing).toEqual(["spell", "item", "monster"]);
    expect(done.books.find((book) => book.sourceId === 200)!.counts).toMatchObject({ spell: 2 });
  });

  it("fills a gap from the older copy", async () => {
    let broken = false;
    const t = await table(beyondStandIn((to) => broken && to.pathname.endsWith("/feats") ? new Response(null, { status: 500 }) : undefined));
    const first = await t.copy();
    broken = true;
    const second = await t.copy();
    expect(second.missing).toEqual(["feat"]);
    expect(second.problem).toBeUndefined();
    expect(second.books).toEqual(first.books);
    // It tried more than once, but not for ever.
    expect(t.beyond.calls.filter((call) => call.url.pathname.endsWith("/feats"))).toHaveLength(1 + 3);
  });

  it("signs in again when the short pass runs out, and waits when asked to", async () => {
    const seen = new Set<string>();
    const once = (key: string, answer: Response) => seen.has(key) ? undefined : (seen.add(key), answer);
    const t = await table(beyondStandIn((to) => to.pathname.endsWith("/races") ? once("races", new Response(null, { status: 401 }))
      : to.pathname.endsWith("/feats") ? once("feats", new Response(null, { status: 429, headers: { "retry-after": "1" } })) : undefined));
    expect((await t.copy()).missing).toEqual([]);
    expect(t.beyond.calls.filter((call) => call.url.host.startsWith("auth"))).toHaveLength(2);
  });

  it.each([
    { statuses: [503, 503, 503], message: "isn’t answering" },
    { statuses: [429, 429], message: "turned this server away" },
    { statuses: [302], message: "turned this server away" },
    { statuses: [401], message: "didn’t accept that sign-in" },
    { statuses: [403], message: "turned this server away" },
  ])("discards every unused response in $statuses even if stream cancellation fails", async ({ statuses, message }) => {
    const cancelled: number[] = [];
    let calls = 0;
    const send: typeof fetch = async () => {
      const id = calls++;
      return new Response(new ReadableStream({ cancel() {
        cancelled.push(id);
        if (id === 0) throw new Error("stream already closed");
      } }), { status: statuses[id] ?? 403 });
    };
    await expect(pullBeyond({ cookie, signal: new AbortController().signal, onStep() {}, pauseMs: 0, fetch: send })).rejects.toThrow(message);
    expect(calls).toBe(statuses.length);
    expect(cancelled).toEqual(statuses.map((_, index) => index));
  });

  it("reads successes once and cancels the discarded responses on a token refresh and refusal", async () => {
    let calls = 0;
    const cancelled: number[] = [], read: number[] = [];
    const send: typeof fetch = async () => {
      const id = calls++;
      if (id === 2 || id === 4) return new Response(new ReadableStream({ cancel() { cancelled.push(id); } }), { status: id === 2 ? 401 : 403 });
      const response = Response.json(id === 1 ? { sources: [] } : { token: "stub" });
      const readBody = response.text.bind(response);
      response.text = () => { read.push(id); return readBody(); };
      return response;
    };
    await expect(pullBeyond({ cookie, signal: new AbortController().signal, onStep() {}, pauseMs: 0, fetch: send })).rejects.toThrow("turned this server away");
    expect(cancelled).toEqual([2, 4]);
    expect(read).toEqual([0, 1, 3]);
  });

  it("can be stopped, and stopping never touches the saved copy", async () => {
    let hold: (() => void) | undefined;
    let held = false;
    const t = await table(beyondStandIn(async (to) => { if (held && to.pathname.endsWith("/races")) await new Promise<void>((resolve) => { hold = resolve; }); return undefined; }));
    const first = await t.copy();
    held = true;
    expect((await t.send("POST", "", { cookie })).statusCode).toBe(202);
    await vi.waitFor(() => expect(hold).toBeDefined());
    expect((await t.info()).copying).toMatchObject({ step: "Species" });
    for (const [method, path, body] of [["POST", "", { cookie }], ["DELETE", ""]] as const) expect((await t.send(method, path, body)).statusCode).toBe(409);
    const stopped = (await t.send("DELETE", "/run")).json<BeyondCopyInfo>();
    hold!();
    expect(stopped).toEqual(first);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(await t.info()).toEqual(first);
    expect((await t.send("DELETE")).json()).toEqual({ missing: [], books: [] });
    expect([t.store.state.beyondCopies, t.store.state.beyondBooks]).toEqual([[], []]);
    expect((await t.send("DELETE")).statusCode).toBe(404);
  });

  it("travels to another server as a file", async () => {
    const from = await table(), to = await table();
    const first = await from.copy();
    const file = (await from.send("GET", "/file")).json<BeyondCopyFile>();
    expect(JSON.stringify(file)).not.toContain(cookie);
    // In two parts, the way a big file goes.
    for (const books of [file.books.slice(0, 1), file.books.slice(1)]) expect((await to.send("POST", "/file", { ...file, books })).statusCode).toBe(200);
    expect(await to.info()).toEqual(first);
    expect(to.beyond.calls).toHaveLength(0);

    const packed = (value: unknown) => gzipSync(JSON.stringify(value)).toString("base64");
    for (const data of ["AAAA", packed({ no: "list" }), packed([{ kind: "potion", name: "X", data: {} }]), packed([{ kind: "spell", name: "", data: {} }]), packed("x".repeat(65 * 1024 * 1024))]) {
      expect((await to.send("POST", "/file", { ...file, books: [{ sourceId: 5, name: "Bad", data }] })).statusCode).toBe(400);
    }
    expect(await to.info()).toEqual(first);
  });
});

describe("building from a D&D Beyond copy", () => {
  it("hands the AI known entries, leaves out what the app has, and ends in the usual review", async () => {
    const t = await table();
    await t.copy();
    const started = await t.send("POST", "/readings", { sourceId: 200, kinds: ["class", "subclass", "spell", "item"] });
    expect(started.statusCode, started.body).toBe(202);
    const reading = started.json<BookReadingInfo>();
    expect(reading).toMatchObject({ name: "Tides of the Harbor", listed: true, counts: { waiting: 4 }, kinds: { class: 1, subclass: 1, spell: 1, item: 1 } });
    const details = async () => (await t.send("GET", `${campaign}/dnd/book-readings/${reading.id}`)).json<BookReadingDetails>();
    await vi.waitFor(async () => expect((await details()).status).toBe("ready"), { timeout: 10_000, interval: 10 });
    const book = await details();
    expect(book.entries.map(({ kind, name, parent }) => [kind, name, parent])).toEqual([["class", "Tidewarden", undefined], ["subclass", "Oath of the Deep", "Tidewarden"], ["spell", "Undertow", undefined], ["item", "Hookblade", undefined]]);
    expect(book.counts).toMatchObject({ waiting: 0, failed: 0 });
    // Only the class pages are looked through first, and nobody asks for a list of headings.
    const tasks = t.ai.requests.map(({ messages }) => String(messages[0]!.content));
    expect(tasks.filter((task) => task.startsWith("You are listing"))).toHaveLength(1);
    expect(tasks.some((task) => task.startsWith("Somebody listed"))).toBe(false);
    const spell = t.ai.requests.find(({ messages }) => /^1\. spell "Undertow"/m.test(String(messages[0]!.content)))!;
    expect(spell.context.contentBlocks).toHaveLength(1);
    expect(spell.context.contentBlocks![0]).toMatchObject({ boundary: "untrusted_data", content: expect.stringContaining("Dark water pulls at everyone in the area & drags them 10 feet.") });
    expect(String(spell.messages[0]!.content)).toContain("Tide = tide");
  });

  it("builds what the app has too when asked, and says so when nothing is left", async () => {
    const t = await table();
    await t.copy();
    expect((await t.send("POST", "/readings", { sourceId: 1, kinds: ["spell"] })).statusCode).toBe(400);
    expect((await t.send("POST", "/readings", { sourceId: 77, kinds: ["spell"] })).statusCode).toBe(404);
    const all = await t.send("POST", "/readings", { sourceId: 1, kinds: ["spell"], withIncluded: true });
    expect(all.json()).toMatchObject({ name: "Basic Rules", kinds: { spell: 1 } });
    Object.assign(t.store.state.campaigns.find((row) => row.id === campaignId)!, { aiPolicy: {
      enabled: false, status: "disabled", contextScopes: ["public", "gm_private"], providerTransmissionDisclosure: "", retentionDays: 30, revision: 1,
    } });
    expect((await t.send("POST", "/readings", { sourceId: 200, kinds: ["spell"] })).statusCode).toBe(403);
  });
});

describe("the text of a D&D Beyond record", () => {
  it("reads the way a book does", async () => {
    const { books, names } = await pullBeyond({ cookie, signal: new AbortController().signal, onStep: () => undefined, fetch: beyondStandIn().fetch, pauseMs: 0 });
    const records = books.get(200)!.records;
    const text = (name: string) => beyondText(records.find((record) => record.name === name)!, names);
    expect(text("Undertow")).toBe(`# Undertow
Level 1 Conjuration spell
Classes: Tidewarden
Casting time: Action
Range: 60 feet, 20-foot Sphere
Components: V, S, M (a shell)
Duration: Concentration, up to 1 minute(s)
Saving throw: Strength
damage: 2d8 cold. Growth: level 1 1d8

Dark water pulls at everyone in the area & drags them 10 feet.`);
    expect(text("Brine Hulk")).toBe(`# Brine Hulk
Large Elemental, Neutral
Armor class: 14 (natural armor)
Hit points: 60 (8d10 + 16)
Speed: Walk 30 ft., Swim 40 ft.
Strength 18 (+4), Dexterity 9 (−1), Constitution 14 (+2), Intelligence 5 (−3), Wisdom 10 (+0), Charisma 6 (−2)
Saving throws: Strength +6
Resistances: Cold
Immunities: Poison
Condition immunities: Grappled
Senses: Darkvision 60 ft., passive Perception 10
Challenge rating: 3 (proficiency bonus +2)

## Traits
Kelp Cloak. It puts out torches.

## Actions
Slam. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 13 (2d8 + 4) bludgeoning damage.`);
    expect(text("Tidewarden")).toContain("- Level 2: 3, 0");
    expect(text("Tidewarden")).toContain("## Level 1: Tide\nYou have a pool of Tide.");
    // Only its own features. D&D Beyond sends those of the class along.
    expect(text("Oath of the Deep")).toBe("# Oath of the Deep\nSubclass of Tidewarden\n\nSworn to the deep.\n\n## Level 3: Undertow Strike\nSpend 1 Tide to pull.");
    expect(text("Hookblade")).toContain("Damage: 1d8 Slashing\nProperty Versatile (1d10)\n\nPrice | 15 gp");
    expect(text("Tidefolk")).toContain("Speed: walk 30 ft., swim 30 ft.");
    expect(text("Dockhand")).toContain("Feat: Tough");
    expect(text("Sea Legs")).toContain("Category: Origin\nPrerequisites: Level 4+");
  });

  it("matches the first row per ID, with the same names and sections for a single monster or a whole book", () => {
    const record = { kind: "monster" as const, name: "First", data: {
      sizeId: 3, typeId: 4, subTypes: [2, "2", 9, 2], specialTraitsDescription: "<b>One</b>", actionsDescription: "<br>",
    } };
    const names = {
      monsterSubTypes: [null, { id: 2, name: "First" }, { id: "2", name: "Second" }, { id: 2, name: "Duplicate" }],
      creatureSizes: [{ id: 3, name: "Small" }], monsterTypes: [{ id: 4, name: "Beast" }],
    };
    const text = beyondText(record, names);
    expect(text).toContain("Small Beast (First, Second, First), any alignment");
    expect(text).toContain("## Traits\nOne");
    expect(text).not.toContain("## Actions");
    const records = [record, { ...record, name: "Second" }];
    const book = () => beyondPages(records, names).pages[0]!.text;
    expect(book()).toBe(text + "\n\n" + text.replace("# First", "# Second"));
    names.creatureSizes[0]!.name = "Large";
    expect(book()).toContain("Large Beast");
  });

  it("turns markup into plain words", () => {
    expect(plainText("<script>alert(1)</script><!-- x --><h3>One</h3><p>A&#8217;s &lt;b&gt; &unknown;<br/>two</p>")).toBe("## One\n\nA’s <b> &unknown;\ntwo");
    expect(plainText("[condition]Prone[/condition] and [rollable]2d6;{\"a\":1}[/rollable]")).toBe("Prone and 2d6");
    expect(plainText(null)).toBe("");
  });

  it("packs short entries together, splits long ones and joins two versions of one thing", () => {
    const record = (name: string, length: number, kind: "spell" | "item" = "spell") => ({ kind, name, data: { description: "word ".repeat(length / 5) } });
    const { pages, entries } = beyondPages([record("A", 1_000), record("B", 1_000), record("C", 45_000), record("D", 1_000), record("a", 1_000), record("E", 1_000, "item")], {});
    expect(entries.map(({ name, pages: own }) => [name, own])).toEqual([["A", [1, 5]], ["B", [1]], ["C", [2, 3, 4]], ["D", [5]], ["E", [6]]]);
    expect(pages.every((page) => page.text.length < 20_000)).toBe(true);
    expect(pages.map((page) => page.page)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("knows what the app already has", () => {
    for (const [kind, name] of [["spell", "Fireball"], ["monster", "Aboleth"], ["class", "Wizard"], ["subclass", "Champion"], ["species", "Elf"], ["background", "Acolyte"], ["feat", "Grappler"], ["item", "Longsword"]] as const) expect(alreadyIncluded({ kind, name }), name).toBe(true);
    expect(alreadyIncluded({ kind: "item", name: "Fireball" })).toBe(false);
  });
});
