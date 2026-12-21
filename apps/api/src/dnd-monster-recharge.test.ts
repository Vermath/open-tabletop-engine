import { randomUUID } from "node:crypto";
import { dnd5eSrdMonsterActorData } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { rollFormulaWithFairness } from "./fair-dice.js";
import { base, campaignId, duel, gm, player, route } from "./fixtures/strike-duel.js";

const fair = rollFormulaWithFairness;
const rock = "monster-rock-damage";
const attack = "monster-rock-attack";
const postRock = route.replace("/hero/", "/foe/");
const spent = { [rock]: { available: false, recharge: "6" } };

async function encounter(recharge: Record<string, unknown> = spent) {
  const t = await duel(1);
  const combat = t.store.state.combats[0]!;
  const ape = t.actor("foe");
  Object.assign(ape, {
    name: "Crag watcher", type: "monster",
    data: { ...dnd5eSrdMonsterActorData("ape")!, rulesEngine: { recharge: structuredClone(recharge) } },
  });
  const advance = (turnIndex: number, round = combat.round, key: string = randomUUID(), expectedUpdatedAt = combat.updatedAt, user = gm) =>
    t.app.inject({
      method: "PATCH", url: "/api/v1/combats/" + combat.id,
      headers: { "x-user-id": user, "idempotency-key": "recharge-" + key }, payload: { expectedUpdatedAt, turnIndex, round },
    });
  const read = (user: string, path: string) => t.app.inject({
    method: "GET", url: base + path, headers: { "x-user-id": user },
  });
  const prepare = () => t.post(postRock, {
    prepare: true, rollId: attack, targetActorId: "hero", expectedUpdatedAt: ape.updatedAt,
  });
  return { ...t, ape, combat, advance, read, prepare };
}

describe("monster recharge at the start of a turn", () => {
  it("records a private verifiable failure, never retries within a round, then unlocks the next success", async () => {
    const t = await encounter();
    const initial = t.combat.updatedAt;
    t.ape.updatedAt = new Date(Date.now() + 10_000).toISOString();
    const actorBefore = t.ape.updatedAt;
    const rolls = () => t.store.state.rolls.filter(row => row.actorId === t.ape.id);
    // Real deterministic fairness records for 2 then 6.
    t.generated.mockImplementationOnce(formula => fair(formula, { serverSeed: "recharge-0" }))
      .mockImplementationOnce(formula => fair(formula, { serverSeed: "recharge-2" }));
    expect((await t.advance(1, 1, "denied", initial, player)).statusCode).toBe(403);
    expect((await t.advance(1, 1, "stale", "2020-01-01T00:00:00.000Z")).statusCode).toBe(409);
    expect(t.generated).not.toHaveBeenCalled();
    const first = await t.advance(1, 1, "forward", initial);
    expect(first.statusCode, first.body.slice(0, 220)).toBe(200);
    expect(Date.parse(t.ape.updatedAt)).toBeGreaterThan(Date.parse(actorBefore));
    expect(rolls()).toMatchObject([{ formula: "1d6", visibility: "gm_only", total: 2 }]);
    const rollId = rolls()[0]!.id;
    expect(t.ape.data.rulesEngine).toMatchObject({ recharge: { [rock]: {
      available: false, lastCheck: 2, turnCheck: { combatId: "fight", round: 1, rollId, total: 2, succeeded: false },
    } } });
    const proof = "/rolls/" + rollId + "/verify";
    expect((await t.read(gm, proof)).json()).toMatchObject({ verified: true, expected: { total: 2 } });
    expect((await t.read(player, proof)).statusCode).toBe(404);
    expect((await t.read(player, "")).body).not.toContain(rollId);
    expect((await t.advance(1, 1, "forward", initial)).headers["idempotency-replayed"]).toBe("true");
    expect((await t.advance(1)).statusCode).toBe(200);
    expect((await t.advance(0)).statusCode).toBe(200);
    expect((await t.advance(1)).statusCode).toBe(200);
    expect(t.generated).toHaveBeenCalledTimes(1);
    expect((await t.prepare()).json().message).toMatch(/not recharged/);
    expect((await t.advance(0, 2)).statusCode).toBe(200);
    expect(rolls()).toHaveLength(1);
    expect((await t.advance(1)).statusCode).toBe(200);
    expect(rolls().map(row => row.total)).toEqual([2, 6]);
    expect(t.ape.data.rulesEngine).toMatchObject({ recharge: { [rock]: {
      available: true, lastCheck: 6, turnCheck: { round: 2, succeeded: true },
    } } });
    const action = await t.prepare();
    expect(action.statusCode, action.body.slice(0, 200)).toBe(200);
    expect((await t.advance(0, 3)).statusCode).toBe(200);
    expect((await t.advance(1)).statusCode).toBe(200);
    expect(rolls()).toHaveLength(2);
  });

  it("does not refresh a fresh Rock after a miss by stepping backward and forward", async () => {
    const t = await encounter({});
    expect((await t.advance(1)).statusCode).toBe(200);
    const prepared = await t.prepare();
    expect(prepared.statusCode, prepared.body.slice(0, 220)).toBe(200);
    const posted = await t.post(postRock, {
      preparedPreviewKey: prepared.json().preparation.preparedPreviewKey, expectedUpdatedAt: t.ape.updatedAt,
    });
    expect(posted.statusCode, posted.body.slice(0, 220)).toBe(200);
    expect(t.ape.data.rulesEngine).toMatchObject({ recharge: { [rock]: { spentRound: 1, available: false } } });
    expect((await t.advance(0)).statusCode).toBe(200);
    expect((await t.advance(1)).statusCode).toBe(200);
    expect(t.generated).toHaveBeenCalledTimes(1);
    expect((await t.prepare()).json().message).toMatch(/not recharged/);
    const forced = await t.post(postRock, {
      prepare: true, rollId: attack, targetActorId: "hero", rechargeCheck: 6, expectedUpdatedAt: t.ape.updatedAt,
    });
    expect(forced.statusCode).toBe(409);
    expect(forced.json().message).toMatch(/already spent this turn/);
  });

  it("reviews a GM table die without changing the original check or spending it twice", async () => {
    const t = await encounter();
    t.generated.mockImplementationOnce(formula => fair(formula, { serverSeed: "recharge-0" }));
    expect((await t.advance(1)).statusCode).toBe(200);
    const original = t.store.state.rolls.find(row => row.actorId === t.ape.id)!;
    const expectedUpdatedAt = t.ape.updatedAt;
    const tableDie = (rechargeCheck: number) => t.post(postRock, {
      prepare: true, rollId: attack, targetActorId: "hero", expectedUpdatedAt, rechargeCheck,
    });
    expect((await tableDie(3)).statusCode).toBe(409);
    const review = await tableDie(6);
    expect(review.statusCode, review.body.slice(0, 200)).toBe(200);
    expect(review.json().resolution.warnings).toContainEqual(expect.stringContaining("6 on 1d6 replaces the host’s 2"));
    expect(t.ape.updatedAt).toBe(expectedUpdatedAt);
    expect(t.ape.data.rulesEngine).toMatchObject({ recharge: { [rock]: { available: false, lastCheck: 2 } } });
    const approval = { preparedPreviewKey: review.json().preparation.preparedPreviewKey, expectedUpdatedAt };
    const receipt = await t.post(postRock, approval, gm, "physical-die");
    expect(receipt.statusCode, receipt.body.slice(0, 200)).toBe(200);
    expect((await t.post(postRock, approval, gm, "physical-die")).headers["idempotency-replayed"]).toBe("true");
    expect(t.ape.data.rulesEngine).toMatchObject({ recharge: { [rock]: {
      available: false, spentRound: 1, lastCheck: 6, turnCheck: { total: 2, rollId: original.id, succeeded: false, tableRoll: 6 },
    } } });
    expect((await t.read(gm, "/rolls/" + original.id + "/verify")).json()).toMatchObject({ verified: true, expected: { total: 2 } });
    expect(t.store.state.rolls.filter(row => row.actorId === t.ape.id && row.formula === "1d6")).toHaveLength(1);
  });

  it.each([false, true])("checks an opening turn once without adding a false initiative roll (token start %s)", async fromTokens => {
    const t = await encounter();
    t.combat.active = false;
    const token = t.store.state.tokens.find(row => row.id === "tok_valen")!;
    token.actorId = t.ape.id;
    const url = base + (fromTokens ? "/combats/start" : "/combats");
    const expectedUpdatedAt = t.store.state.campaigns.find(row => row.id === campaignId)!.updatedAt;
    const payload = fromTokens
      ? { expectedUpdatedAt, sceneId: token.sceneId, participants: [{ tokenId: token.id, initiativeMode: "manual", initiative: 14 }] }
      : { expectedUpdatedAt, combatants: [t.combat.combatants[1]] };
    const response = await t.post(url, payload, gm, "start-recharge");
    expect(response.statusCode, response.body.slice(0, 220)).toBe(200);
    if (fromTokens) expect(response.json().rolls).toEqual([]);
    expect((await t.post(url, payload, gm, "start-recharge")).headers["idempotency-replayed"]).toBe("true");
    expect(t.generated).toHaveBeenCalledTimes(1);
    expect(t.ape.data.rulesEngine).toMatchObject({
      recharge: { [rock]: { turnCheck: { combatId: (fromTokens ? response.json().combat : response.json()).id } } },
    });
  });

  it("skips obsolete keys and limited-use powers, and reserves physical dice for a manager", async () => {
    const t = await encounter();
    const daily = { "monster-dominate-mind-effect": { available: false, recharge: "2/day", remaining: 0 }, ...spent };
    t.ape.data = { ...dnd5eSrdMonsterActorData("aboleth")!, rulesEngine: { recharge: structuredClone(daily) } };
    expect((await t.advance(1)).statusCode).toBe(200);
    expect(t.ape.data.rulesEngine).toMatchObject({ recharge: daily });
    expect((await t.advance(0, 2)).statusCode).toBe(200);
    Object.assign(t.actor("hero"), { type: "monster", data: { ...dnd5eSrdMonsterActorData("ape")!, rulesEngine: { recharge: spent } } });
    const action = { prepare: true, rollId: attack, targetActorId: "foe", expectedUpdatedAt: t.actor("hero").updatedAt };
    expect((await t.post(route, { ...action, rechargeCheck: 6 }, player)).statusCode).toBe(403);
    expect((await t.post(route, { ...action, rechargeCheck: 6.1 })).statusCode).toBe(400);
    expect(t.generated).not.toHaveBeenCalled();
    const reviewed = await t.post(route, { ...action, rechargeCheck: 6 });
    expect(reviewed.statusCode, reviewed.body.slice(0, 220)).toBe(200);
  });
});
