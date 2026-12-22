import { randomUUID } from "node:crypto";
import { createTimestamped, seedState, type Actor, type Item } from "@open-tabletop/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { heldDice, heldDiceConflict, restoreHeldDice, spendHeldDice } from "./held-dice.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player";
const campaignId = "camp_demo", systemId = "dnd-5e-srd";
const base = "/api/v1/campaigns/" + campaignId;
const close: Array<() => Promise<void>> = [];
afterEach(async () => { while (close.length) await close.pop()!(); });

async function table() {
  const state = seedState();
  function fighter(id: string, ownerUserId: string): Actor {
    return createTimestamped("act", { id, campaignId, systemId, ownerUserId, name: id, type: "character", permissions: {},
      data: { class: "Fighter", level: 3, attributes: { strength: 18, constitution: 10, dexterity: 10 }, hp: { current: 9, max: 30 }, hitDice: { current: 3, max: 3, size: "d10" } } });
  }
  function blade(id: string): Item {
    return createTimestamped("itm", { id, campaignId, systemId, actorId: "hero", type: "item", name: id,
      data: { category: "weapon", damage: "1d8", damageType: "slashing", ability: "strength", equipped: true } });
  }
  state.combats = [createTimestamped("cmb", { id: "fight", campaignId, active: true, round: 1, turnIndex: 0,
    combatants: ["hero", "foe", "ogre"].map((id, index) => ({ id: "turn-" + id, name: id, actorId: id, tokenId: "tok-" + id, initiative: 15 - index, defeated: false })) })];
  state.actors.push(fighter("hero", player), fighter("foe", gm), fighter("ogre", gm));
  state.items.push(blade("sword"), blade("axe"));
  const store = new MemoryStateStore(state);
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  close.push(() => app.close());
  const send = async (method: "GET" | "POST", url: string, payload?: object, user = player, key: string = randomUUID()) => {
    const response = await app.inject({ method, url, headers: { "x-user-id": user, "idempotency-key": key }, payload });
    return { status: response.statusCode, body: response.json() };
  };
  const hero = () => store.state.actors.find(row => row.id === "hero")!;
  const review = (rollId = "item-sword-attack", targetActorId = "foe", key: string = randomUUID()) => send("POST",
    base + "/systems/" + systemId + "/actors/hero/roll",
    { rollId, strike: true, consumeResources: true, targetActorId, prepare: true, expectedUpdatedAt: hero().updatedAt }, player, key);
  return { store, send, hero, review };
}

describe("held dice", () => {
  it("shows the same dice for every new review, whatever changes", async () => {
    const { review } = await table();
    const first = await review();
    expect(first.body).toMatchObject({ status: "ready" });
    expect(first.body.heldDice).toBeUndefined();
    const natural = first.body.rolls[0].terms[0].results;
    for (const [rollId, target] of [["item-sword-attack", "foe"], ["item-axe-attack", "ogre"], ["item-sword-attack", "ogre"]]) {
      const next = await review(rollId, target);
      expect(next.body.rolls[0].terms[0].results).toEqual(natural);
      expect(next.body.heldDice.reviews).toBeGreaterThan(1);
    }
  });

  it("holds short-rest Hit Dice through cancel and preview", async () => {
    const { send } = await table();
    const rest = (count: number) => send("POST", base + "/systems/" + systemId + "/actors/hero/rules-preview",
      { operation: "rest", restType: "short", hitDice: Array.from({ length: count }, () => ({})), prepare: true });
    const one = await rest(1);
    expect(one.status).toBe(200);
    const rolled = one.body.preparation.request.hitDice[0].roll;
    const two = await rest(2);
    expect(two.body.preparation.request.hitDice[0].roll).toBe(rolled);
  });

  it("spends one set of dice once, and returns it on undo", async () => {
    const { store, hero } = await table();
    const holder = { actor: hero(), purpose: "action" as const };
    function prepare(key: string) {
      const dice = heldDice(store, holder);
      const total = dice.roll("1d20").rolled.total;
      dice.keep(player, key, "Attack");
      return total;
    }
    const total = prepare("one");
    expect(prepare("two")).toBe(total);
    spendHeldDice(store, campaignId, player, "one");
    expect(heldDiceConflict(store, campaignId, player, "two")).toMatch(/already used/);
    restoreHeldDice(store, campaignId, "one");
    expect(prepare("three")).toBe(total);
    expect(store.state.diceReviews).toHaveLength(1);
    expect(store.state.diceReviews[0]).toMatchObject({ status: "held", returned: 1, reviewCount: 3 });
    spendHeldDice(store, campaignId, player, "three");
    prepare("four");
    expect(store.state.diceReviews.map(row => row.status)).toEqual(["used", "held"]);
  });

  it("still settles an early review after many more, and forgets it with its receipt", async () => {
    const { store, review, send, hero } = await table();
    const keys = Array.from({ length: 53 }, (_, index) => "review-" + index);
    const prepared = [];
    for (const key of keys) prepared.push((await review("item-sword-attack", "foe", key)).body.preparation);
    const [row] = store.state.diceReviews;
    expect(row).toMatchObject({ status: "held", reviewCount: 53, olderReviews: [1, 2, 3].map(index => ({ userId: player, key: "review-" + index })) });
    expect(row!.reviews).toHaveLength(50);

    const early = prepared[1];
    const commit = await send("POST", base + "/systems/" + systemId + "/actors/hero/roll",
      { ...early.request, preparedPreviewKey: early.preparedPreviewKey, expectedUpdatedAt: hero().updatedAt });
    expect(commit.status, JSON.stringify(commit.body)).toBe(200);
    expect(store.state.diceReviews[0]).toMatchObject({ status: "used", usedKey: "review-1" });
    expect(heldDiceConflict(store, campaignId, player, "review-2")).toMatch(/already used/);
    const report = await send("GET", base + "/dice-fairness", undefined, gm);
    expect(JSON.stringify(report.body)).not.toContain("review-3");

    restoreHeldDice(store, campaignId, "review-1");
    store.state.idempotencyRecords = [];
    const dice = heldDice(store, { actor: hero(), purpose: "action" });
    dice.roll("1d20");
    dice.keep(player, "latest", "Attack");
    expect(store.state.diceReviews[0]!.olderReviews).toEqual([]);
  });

  it("shows repeated reviews to the GM only, without seeds, and lets the GM release them", async () => {
    const { store, review, send } = await table();
    await review();
    await review("item-axe-attack");
    expect((await send("GET", base + "/dice-fairness")).status).toBe(403);
    const report = await send("GET", base + "/dice-fairness", undefined, gm);
    expect(report.status).toBe(200);
    expect(report.body.reviews).toHaveLength(1);
    const [row] = report.body.reviews;
    expect(row).toMatchObject({ actorName: "hero", status: "held", reviewCount: 2 });
    expect(row.reviews).toHaveLength(2);
    expect(JSON.stringify(report.body)).not.toContain(store.state.diceReviews[0]!.seeds[0]);
    expect(JSON.stringify(report.body)).not.toContain(store.state.diceReviews[0]!.reviews[0]!.key);
    expect(report.body.people[player]).toBeTruthy();

    const release = base + "/dice-fairness/" + row.id + "/release";
    expect((await send("POST", release, { expectedUpdatedAt: row.updatedAt })).status).toBe(403);
    expect((await send("POST", release, { expectedUpdatedAt: "2020-01-01T00:00:00.000Z" }, gm)).status).toBe(409);
    expect((await send("POST", release, { expectedUpdatedAt: row.updatedAt }, gm)).body.status).toBe("released");
    const fresh = await review();
    expect(fresh.body.heldDice).toBeUndefined();
    expect(store.state.diceReviews.map(entry => entry.status)).toEqual(["released", "held"]);
  });

  it("keeps the log bounded for each table", async () => {
    const { store, hero } = await table();
    for (let i = 0; i < 320; i++) {
      const dice = heldDice(store, { actor: hero(), purpose: "action" });
      dice.roll("1d20");
      dice.keep(player, "key-" + i, "Attack");
      spendHeldDice(store, campaignId, player, "key-" + i);
    }
    expect(store.state.diceReviews.length).toBeLessThanOrEqual(300);
    expect(heldDiceConflict(store, campaignId, player, "key-319")).toBeTruthy();
  });
});
