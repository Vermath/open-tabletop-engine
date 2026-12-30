import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTimestamped, type Dnd5eShopTerms, type Item } from "@open-tabletop/core";
import { dnd5eMerchantData, dnd5eCurrencyToCopper } from "@open-tabletop/system-sdk";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { verifyDiceRollRecord } from "./fair-dice.js";
import { MemoryStateStore, type StateStore } from "./store.js";
import { SqliteStateStore } from "./sqlite-store.js";

const campaignId = "camp_demo", player = "usr_demo_player", gm = "usr_demo_gm", peer = "usr_merchant_peer";
const base = "/api/v1/campaigns/" + campaignId;
const shops = base + "/dnd/merchants";
const terms = { open: true, dc: 1, discountPercent: 15, allowSales: true };
const goods = [
  { compendiumEntryId: "arrows", availableQuantity: 3 },
  { compendiumEntryId: "torch", availableQuantity: 3 },
  { id: "thread", name: "Red thread", type: "gear", availableQuantity: 2, unitPriceGp: 1.05 },
  { id: "helm", name: "Silver helm", type: "gear", availableQuantity: 1, unitPriceGp: 200 },
];
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => { for (const stop of cleanup.splice(0).reverse()) await stop(); });

async function table(store: StateStore = new MemoryStateStore(), initial: Dnd5eShopTerms = terms) {
  const { state } = store;
  const actor = state.actors.find((row) => row.id === "act_valen")!;
  actor.data.heroicInspiration = true;
  actor.data.skillProficiencies = ["persuasion"];
  actor.data.skillExpertise = ["persuasion"];
  state.users.push(createTimestamped("usr", { id: peer, displayName: "Peer" }));
  state.members.push(createTimestamped("mem", { campaignId, userId: peer, role: "player" as const }));
  state.organizationMembers.push(createTimestamped("orgmem", { organizationId: "org_demo", userId: peer, role: "member" as const }));
  const other = { ...structuredClone(actor), id: "act_peer", ownerUserId: peer };
  const alt = { ...structuredClone(actor), id: "act_alt" };
  state.actors.push(other, alt);
  const campaign = state.campaigns.find((row) => row.id === campaignId)!;
  const app = await buildApp({ store, requestLogStream: { write() {} } });
  let stopped = false;
  const close = async () => { if (!stopped) { stopped = true; await app.close(); } };
  cleanup.push(close);
  let i = 0;
  const post = (url: string, payload: object, user = player, key = "shop-test-" + (++i), method: "POST" | "PATCH" = "POST") =>
    app.inject({ method, url, headers: { "x-user-id": user, ...(key && { "idempotency-key": key }) }, payload });
  const get = async (url: string, user = player) => {
    const res = await app.inject({ url, headers: { "x-user-id": user } });
    expect(res.statusCode, res.body.slice(0, 100)).toBe(200);
    return res.json();
  };
  const input = () => ({ name: "Hawser House", catalog: goods, currency: { gp: 20 }, buybackRate: 1,
    shop: initial, expectedCampaignUpdatedAt: campaign.updatedAt });
  const made = await post(shops, input(), gm);
  expect(made.statusCode, made.body.slice(0, 220)).toBe(201);
  const counter = () => store.state.items.find((row) => row.id === made.json().merchant.id)!;
  const path = shops + "/" + counter().id;
  const patch = (shop: object, user = gm, extra = {}) => post(path,
    { shop, expectedUpdatedAt: counter().updatedAt, expectedCampaignUpdatedAt: store.state.campaigns.find((row) => row.id === campaignId)!.updatedAt, ...extra }, user, undefined, "PATCH");
  const heroNow = () => store.state.actors.find((row) => row.id === actor.id)!;
  const visit = (hero = heroNow()) => ({ actorId: hero.id, expectedActorUpdatedAt: store.state.actors.find((row) => row.id === hero.id)!.updatedAt, expectedMerchantUpdatedAt: counter().updatedAt });
  const overview = (hero = actor, user = player) => get(base + "/dnd/inventory?actorId=" + hero.id, user);
  return { app, close, counter, heroNow, campaign, store, actor, other, alt, post, get, path, patch, visit, overview, input };
}

const line = (catalogEntryId: string, quantity = 1) => ({ catalogEntryId, quantity });
const privateFields = /"(dc|bonusPerPoint|attempts|purchases|currency)"\s*:/;

describe("shop opening", () => {
  it("only confirms a saved trade for its original customer, never placing a missing order", async () => {
    const { app, post, visit, path, heroNow, counter } = await table();
    const url = path + "/checkout";
    const payload = { ...visit(), lines: [line("torch")] };
    const lookup = (body = payload, user = player, key = "lost-receipt", check = "1") =>
      app.inject({ method: "POST", url, payload: body, headers: {
        "x-user-id": user, "x-otte-replay-only": check, ...(key && { "idempotency-key": key }),
      } });
    const missing = await lookup();
    expect(missing.statusCode, missing.body).toBe(409);
    expect((await lookup(payload, player, "")).statusCode).toBe(400);
    expect((await lookup(payload, player, "lost-receipt", "0")).statusCode).toBe(400);
    expect(visit()).toEqual(expect.objectContaining({ expectedActorUpdatedAt: payload.expectedActorUpdatedAt,
      expectedMerchantUpdatedAt: payload.expectedMerchantUpdatedAt }));
    const paid = await post(url, payload, player, "lost-receipt");
    expect(paid.statusCode).toBe(200);
    const after = structuredClone([heroNow(), counter()]);
    const receipt = await lookup();
    expect(receipt.statusCode).toBe(200);
    expect(receipt.headers["idempotency-replayed"]).toBe("true");
    expect(receipt.json()).toEqual(paid.json());
    expect((await lookup({ ...payload, lines: [line("torch", 2)] })).statusCode).toBe(409);
    expect((await lookup(payload, peer)).statusCode).toBe(409);
    expect((await lookup(payload, player, "different")).statusCode).toBe(409);
    expect([heroNow(), counter()]).toEqual(after);
    heroNow().ownerUserId = peer;
    expect((await lookup()).statusCode).toBe(409);
  });

  it("keeps preparation, DC, ledger and till private across item reads, conflicts, snapshots and closing", async () => {
    const { app, get, counter, post, input, patch, path, visit, overview, actor, other } = await table(undefined, { ...terms, open: false });
    const merchant = counter();
    const detail = "/api/v1/items/" + merchant.id;
    const hidden = async () => {
      expect((await overview()).merchants).toEqual([]);
      expect((await get(base + "/snapshot")).items.some((i: Item) => i.id === merchant.id)).toBe(false);
      expect((await app.inject({ url: detail, headers: { "x-user-id": player } })).statusCode).toBe(404);
    };
    await hidden();
    expect((await post(shops, input())).statusCode).toBe(403);
    expect((await patch(terms, player)).statusCode).toBe(403);
    expect((await post(path + "/haggle", visit())).statusCode).toBe(409);
    for (const invalid of [{ dc: 0 }, { dc: 41 }, { dc: 12.5 }, { dc: "15" }, { discountPercent: 51 }, { attempts: [] }, { open: 1 }]) {
      expect((await patch({ ...terms, ...invalid })).statusCode).toBe(400);
    }
    expect((await patch(terms)).statusCode).toBe(200);
    const stale = visit();
    expect((await post(path + "/haggle", visit())).statusCode).toBe(200);
    const first = dnd5eMerchantData(counter())!.shop!;
    expect(first.attempts).toHaveLength(1);
    expect((await patch({ ...terms, dc: 18 })).statusCode).toBe(400);
    expect((await patch(terms, gm, { description: "New sign" })).statusCode).toBe(200);
    expect(dnd5eMerchantData(counter())!.shop).toEqual(first);
    const conflict = await post(path + "/buy", { ...stale, ...line("torch") });
    expect(conflict.statusCode).toBe(409);
    for (const projected of [await get(detail), (await get(base + "/items")).find((i: Item) => i.id === merchant.id),
      (await overview()).merchants[0], (await get(base + "/snapshot", peer)).items.find((i: Item) => i.id === merchant.id), conflict.json().current]) {
      expect(projected.data.dnd5eMerchant.shop.open).toBe(true);
      expect(JSON.stringify(projected)).not.toMatch(privateFields);
    }
    expect((await overview(other, peer)).shopOffers[0]).not.toHaveProperty("result");
    expect((await get(detail, gm)).data.dnd5eMerchant.shop.attempts[0].actorId).toBe(actor.id);
    expect((await post(detail, { actorId: actor.id, expectedUpdatedAt: counter().updatedAt, data: {}, manualOverrideReason: "Free" }, player, undefined, "PATCH")).statusCode).toBe(403);
    expect((await patch({ ...terms, open: false })).statusCode).toBe(200);
    await hidden();
    for (const [op, args] of [["buy", line("torch")], ["checkout", { lines: [line("torch")] }], ["haggle", {}]] as const)
      expect((await post(path + "/" + op, { ...visit(), ...args })).statusCode).toBe(409);
    expect((await patch(terms)).statusCode).toBe(200);
    expect(dnd5eMerchantData(counter())!.shop!.openingId).not.toBe(first.openingId);
    expect((await overview()).shopOffers[0]).not.toHaveProperty("result");
    expect((await post(path + "/haggle", visit())).statusCode).toBe(200);
  });

  it("uses the hero’s private sheet once, including expertise, and rejects alternate sheets, foreign heroes and rerolls", async () => {
    const { post, actor, other, alt, visit, path, store, overview } = await table();
    const initial = visit();
    expect((await post(path + "/haggle", visit(other))).statusCode).toBe(403);
    expect((await post(path + "/haggle", { ...initial, total: 40, dc: 1, formula: "20" })).statusCode).toBe(400);
    expect((await post(path + "/haggle", initial, player, "")).statusCode).toBe(400);
    expect((await post(path + "/haggle", { ...initial, expectedActorUpdatedAt: "2020-01-01T00:00:00Z" })).statusCode).toBe(409);
    const [a, b] = await Promise.all([post(path + "/haggle", initial, player, "first-haggle"), post(path + "/haggle", initial, player, "race-haggle")]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    const { roll, offer } = (a.statusCode === 200 ? a : b).json();
    expect(roll).toMatchObject({ actorId: actor.id, visibility: "whisper", formula: "1d20+6", settledHaggle: true });
    expect(verifyDiceRollRecord(roll).verified).toBe(true);
    expect(offer).toMatchObject({ discountPercent: 15, result: { success: true, total: roll.total } });
    const retry = await post(path + "/haggle", initial, player, a.statusCode === 200 ? "first-haggle" : "race-haggle");
    expect(retry.headers["idempotency-replayed"]).toBe("true");
    expect(retry.json().roll).toEqual(roll);
    const reroll = await post(base + "/systems/dnd-5e-srd/actors/" + actor.id + "/heroic-inspiration/reroll", {
      originalRollId: roll.id, selectedTermIndex: 0, selectedResultIndex: 0, expectedActorUpdatedAt: actor.updatedAt,
    });
    expect(reroll.statusCode).toBe(409);
    expect(reroll.body).toContain("shopkeeper");
    expect(store.state.actors.find((row) => row.id === actor.id)!.data.heroicInspiration).toBe(true);
    expect((await post(path + "/haggle", visit())).statusCode).toBe(409);
    expect((await post(path + "/haggle", visit(alt))).statusCode).toBe(409);
    expect((await post(path + "/haggle", visit(), gm)).statusCode).toBe(409);
    expect((await overview(alt)).shopOffers[0].discountPercent).toBe(0);
    expect(store.state.rolls.filter((r) => r.settledHaggle)).toHaveLength(1);
    expect((await post(path + "/haggle", visit(other), peer)).statusCode).toBe(200);
    expect(store.state.rolls.filter((r) => r.settledHaggle)).toHaveLength(2);
  });

  it("uses the same private margin for the offer, stock, single buys, checkout and returns", async () => {
    const rules = { ...terms, dc: 6, discountPercent: 10, bonusPerPoint: 2, maxDiscountPercent: 30 };
    const { post, patch, visit, overview, counter, path, store, alt, other } = await table(undefined, rules);
    const before = await overview();
    const publicTerms = before.merchants[0].data.dnd5eMerchant.shop;
    expect(publicTerms).toMatchObject({ discountPercent: 10, maxDiscountPercent: 30 });
    expect(JSON.stringify(publicTerms)).not.toMatch(privateFields);
    expect(before.shopOffers[0].discountPercent).toBe(0);
    expect((await post(path + "/haggle", { ...visit(), bonusPerPoint: 20 })).statusCode).toBe(400);
    const haggle = await post(path + "/haggle", visit());
    expect(haggle.statusCode).toBe(200);
    const { roll, offer } = haggle.json();
    // The fixture has Persuasion +6, so every possible d20 earns a bonus.
    const percent = Math.min(30, 10 + 2 * (roll.total - 6));
    expect(percent).toBeGreaterThan(10);
    expect(offer.discountPercent).toBe(percent);
    expect((await overview()).shopOffers[0]).toEqual(offer);
    expect((await overview(alt)).shopOffers[0].discountPercent).toBe(0);
    expect((await overview(other, peer)).shopOffers[0].discountPercent).toBe(0);
    for (const update of [{ ...rules, bonusPerPoint: 3 }, { ...rules, maxDiscountPercent: 25 }, terms])
      expect((await patch(update)).statusCode).toBe(400);
    expect((await post(path + "/haggle", visit())).statusCode).toBe(409);
    const forged = { ...visit(), lines: [line("arrows")], discountPercent: 50 };
    expect((await post(path + "/checkout", forged)).statusCode).toBe(400);
    const first = (await post(path + "/buy", { ...visit(), ...line("arrows") })).json();
    expect(first.purchase.totalPriceGp).toBe((100 - percent) / 100);
    const paid = await post(path + "/checkout", { ...visit(), lines: [line("arrows", 2), line("torch")] });
    expect(paid.json()).toMatchObject({ totalCopper: 2 * (100 - percent) + 1, discountPercent: percent });
    const arrows = paid.json().items[0];
    expect(arrows.data.quantity).toBe(60);
    const returned = await post(path + "/sell", { ...visit(), itemId: arrows.id, quantity: 60, expectedItemUpdatedAt: arrows.updatedAt });
    expect(returned.json().sale.totalPriceGp).toBe(2.1);
    expect(dnd5eMerchantData(counter())!.shop).toMatchObject(rules);
    expect(store.state.rolls.filter((r) => r.settledHaggle)).toHaveLength(1);
    expect((await patch({ ...rules, open: false })).statusCode).toBe(200);
    for (const invalid of [{ bonusPerPoint: 0 }, { bonusPerPoint: 1.1 }, { maxDiscountPercent: 10 }, { maxDiscountPercent: 51 },
      { discountPercent: 0 }, { maxDiscountPercent: undefined }, { bonusPerPoint: undefined }])
      expect((await patch({ ...rules, ...invalid })).statusCode).toBe(400);
    expect((await patch(terms)).statusCode).toBe(200);
    expect((await overview()).shopOffers[0].discountPercent).toBe(0);
    expect((await post(path + "/haggle", visit())).json().offer.discountPercent).toBe(15);
  });

  it("keeps a failed check spent after restarting SQLite and charges the unchanged price", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "otte-shops-"));
    const file = join(tmp, "campaign.db");
    const store = new SqliteStateStore(file, { seedDemo: true });
    try {
      const t = await table(store, { ...terms, dc: 40, bonusPerPoint: 2, maxDiscountPercent: 30 });
      const attempt = await t.post(t.path + "/haggle", t.visit());
      expect(attempt.json().offer).toMatchObject({ discountPercent: 0, result: { success: false } });
      const body = t.visit();
      await t.close();
      store.close();
      const persisted = new SqliteStateStore(file);
      const app = await buildApp({ store: persisted, requestLogStream: { write() {} } });
      try {
        const send = (op: string, payload: object) => app.inject({ method: "POST", url: t.path + "/" + op,
          headers: { "x-user-id": player, "idempotency-key": "again-" + op }, payload });
        expect((await send("haggle", body)).statusCode).toBe(409);
        expect((await send("buy", { ...body, ...line("arrows") })).json().purchase.totalPriceGp).toBe(1);
      } finally { await app.close(); persisted.close(); }
    } finally { store.close(); rmSync(tmp, { recursive: true, force: true }); }
  });

  it("commits a whole basket once, caps returns and never creates money from rounding or edited quantities", async () => {
    const { post, heroNow, counter, visit, path, patch, store } = await table();
    await post(path + "/haggle", visit());
    const current = () => ({ actor: heroNow(), merchant: counter(), items: store.state.items });
    const snapshot = structuredClone(current());
    for (const [lines, status] of [
      [[line("arrows"), line("thread", 3)], 409], [[line("torch"), line("helm")], 409],
      [[line("thread"), line("unknown")], 404], [[line("arrows"), line("arrows")], 400],
      [[line("arrows", 1.5)], 400], [[line("thread", -2)], 400], [[{ ...line("arrows"), price: 0 }], 400], [[], 400],
    ] as const) {
      expect((await post(path + "/checkout", { ...visit(), lines })).statusCode).toBe(status);
      expect(current()).toEqual(snapshot);
    }
    const basket = { ...visit(), lines: [line("arrows", 2), line("torch"), line("thread", 2)] };
    const paid = await post(path + "/checkout", basket, player, "one-basket");
    expect(paid.statusCode, paid.body.slice(0, 120)).toBe(200);
    expect(paid.json()).toMatchObject({ totalCopper: 349, discountPercent: 15,
      items: [{ data: { quantity: 40, purchasedForGp: 1.7 } }, { data: { quantity: 1 } }, { data: { quantity: 2 } }] });
    expect(dnd5eCurrencyToCopper(heroNow().data.currency)).toBe(4651);
    expect(dnd5eCurrencyToCopper(dnd5eMerchantData(counter())!.currency)).toBe(2349);
    expect((await post(path + "/checkout", basket, player, "one-basket")).headers["idempotency-replayed"]).toBe("true");
    expect((await post(path + "/checkout", basket)).statusCode).toBe(409);
    expect(store.state.auditLogs.filter((row) => row.action === "dnd.merchantPurchase")).toHaveLength(1);
    const arrows = paid.json().items[0];
    const sell = () => post(path + "/sell", { ...visit(), itemId: arrows.id, quantity: 40,
      expectedItemUpdatedAt: store.state.items.find((row) => row.id === arrows.id)!.updatedAt });
    expect((await sell()).json().sale.totalPriceGp).toBe(1.7);
    expect((await post(base + "/dnd/inventory/items/" + arrows.id,
      { quantity: 40, expectedUpdatedAt: store.state.items.find((row) => row.id === arrows.id)!.updatedAt,
        expectedOwnerUpdatedAt: heroNow().updatedAt }, player, undefined, "PATCH")).statusCode).toBe(200);
    expect((await sell()).statusCode).toBe(409);
    const single = await post(path + "/buy", { ...visit(), ...line("arrows") });
    expect(single.json().purchase.totalPriceGp).toBe(0.85);
    await patch({ ...terms, open: false });
    expect((await sell()).statusCode).toBe(409);
  });

  it("keeps separate kits and containers, closes returns before checking stale revisions and honors the GM’s buyback switch", async () => {
    const { post, path, visit, patch, heroNow } = await table(undefined, { ...terms, open: false });
    const catalog = ["healers-kit", "backpack", "rope"].map((compendiumEntryId) => ({ compendiumEntryId, availableQuantity: 3 }));
    expect((await patch({ ...terms, allowSales: false }, gm, { catalog })).statusCode).toBe(200);
    const bought = await post(path + "/checkout", { ...visit(), lines: [line("healers-kit", 2), line("backpack", 2), line("rope", 2)] });
    expect(bought.statusCode, bought.body.slice(0, 100)).toBe(200);
    const { items } = bought.json();
    expect(items.map((item: Item) => item.data.quantity)).toEqual([1, 1, 1, 1, 2]);
    expect(items[0].data.uses).toBe(10);
    expect(items[1].data.uses).toBe(10);
    const balance = heroNow().data.currency;
    const stale = { ...visit(), itemId: items[4].id, quantity: 1, expectedItemUpdatedAt: items[4].updatedAt };
    expect((await post(path + "/sell", stale)).statusCode).toBe(409);
    expect((await patch({ ...terms, open: false })).statusCode).toBe(200);
    const closed = await post(path + "/sell", stale);
    expect(closed.statusCode).toBe(409);
    expect(closed.json()).not.toHaveProperty("current");
    expect(heroNow().data.currency).toEqual(balance);
  });

  it("resolves the last item once between two players and permits a fixed-price shop", async () => {
    const { post, actor, other, path, visit, counter, heroNow, store } = await table(undefined, { ...terms, discountPercent: 0 });
    expect((await post(path + "/haggle", visit())).statusCode).toBe(409);
    const results = await Promise.all([actor, other].map((hero) =>
      post(path + "/checkout", { ...visit(hero), lines: [line("thread", 2)] }, hero.ownerUserId)));
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(dnd5eMerchantData(counter())!.catalog[2]!.availableQuantity).toBe(0);
    expect(dnd5eCurrencyToCopper(heroNow().data.currency) + dnd5eCurrencyToCopper(store.state.actors.find((row) => row.id === other.id)!.data.currency)).toBe(9790);
  });
});
