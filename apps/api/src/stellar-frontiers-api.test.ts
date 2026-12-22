import { randomUUID } from "node:crypto";
import { seedState } from "@open-tabletop/core";
import * as sdk from "@open-tabletop/system-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import * as dice from "./fair-dice.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player";
const base = "/api/v1/campaigns/camp_demo/systems/stellar-frontiers";
const close: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (close.length) await close.pop()!();
});

async function table() {
  const store = new MemoryStateStore(seedState());
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  close.push(() => app.close());
  const send = async (url: string, payload: object, user = gm) => {
    const response = await app.inject({ method: "POST", url, headers: { "x-user-id": user, "idempotency-key": randomUUID() }, payload });
    return { status: response.statusCode, body: response.json() };
  };
  const create = async (templateId: string, ownerUserId: string) => {
    const { status, body } = await send(`${base}/characters`, { templateId, name: templateId, ownerUserId });
    expect(status, JSON.stringify(body)).toBe(200);
    return { id: body.actor.id as string, item: (name: string) => (body.items as Array<{ id: string; name: string }>).find((item) => item.name === name)!.id };
  };
  const marine = await create("breach-marine", player), raider = await create("void-raider", gm);
  const actor = (id: string) => store.state.actors.find((row) => row.id === id)!;
  const roll = (rollId: string, options = {}, user = gm) => send(`${base}/actors/${marine.id}/roll`, { rollId, ...options }, user);
  return { store, send, marine, raider, actor, roll };
}

const fair = dice.rollFormulaWithFairness;
/** Keep real dice, but wait for the wanted natural d20. */
function nextD20(wanted: number) {
  vi.spyOn(dice, "rollFormulaWithFairness").mockImplementation((formula) => {
    for (let index = 0; index < 2_000; index++) {
      const result = fair(formula, { serverSeed: "stellar-" + index });
      if (sdk.dnd5eSrdNaturalD20FromRollTerms(result.rolled.terms) === wanted) return result;
    }
    throw new Error("Test roll unavailable");
  });
}

describe("Stellar Frontiers at the table", () => {
  it("reports a hit or miss without giving away the target's Defense", async () => {
    const { marine, raider, roll } = await table();
    const attack = `gear-${marine.item("Rail Rifle")}-attack`;
    nextD20(20);
    const hit = await roll(attack, { targetActorId: raider.id });
    expect(hit.body.attack).toEqual([{ targetActorId: raider.id, hit: true }]);
    expect(hit.body.chat.body).toMatch(/ · Hits void-raider$/);
    nextD20(2);
    const miss = await roll(attack, { targetActorId: raider.id });
    expect(miss.body.attack).toEqual([{ targetActorId: raider.id, hit: false }]);
    expect(miss.body.chat.body).toMatch(/ · Misses void-raider$/);
    expect(JSON.stringify(miss.body.attack) + miss.body.chat.body).not.toMatch(/defense/i);
    expect((await roll(attack)).body.attack).toBeUndefined();
  });

  it("doesn't let a player probe a creature they can't see", async () => {
    const { marine, raider, roll, store } = await table();
    const rolls = store.state.rolls.length;
    expect((await roll(`gear-${marine.item("Rail Rifle")}-attack`, { targetActorId: raider.id }, player)).status).toBe(404);
    expect(store.state.rolls).toHaveLength(rolls);
  });

  it("pins a target only when the contest lands", async () => {
    const { marine, raider, roll, actor } = await table();
    const suppress = `talent-${marine.item("Suppressing Fire")}-effect`;
    const options = { targetActorId: raider.id, applyEffect: true, consumeResources: true };
    nextD20(2);
    expect((await roll(suppress, options)).status).toBe(200);
    expect(actor(raider.id).data.conditions).toEqual([]);
    nextD20(19);
    expect((await roll(suppress, options)).status).toBe(200);
    expect(actor(raider.id).data.conditions).toEqual([expect.objectContaining({ id: "pinned" })]);
    expect(actor(marine.id).data.strain).toEqual({ current: 0, max: 5 });
    expect((await roll(suppress, options)).status).toBe(409);
  });

  it("takes damage from vitality and leaves strain to spend", async () => {
    const { marine, raider, roll, actor } = await table();
    const hurt = await roll(`gear-${marine.item("Rail Rifle")}-damage`, { targetActorId: raider.id, applyEffect: true });
    expect(hurt.body.effect).toMatchObject({ type: "damage", pool: "hp", before: 14 });
    expect(actor(raider.id).data).toMatchObject({ hp: { current: hurt.body.effect.after, max: 14 }, strain: { current: 3, max: 3 } });
  });
});
