import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createTimestamped, makeArchive, movementRange, movementReactions, seedState,
  type Actor, type EngineState, type Item, type OpportunityAttack, type OpportunityReceipt, type Token,
} from "@open-tabletop/core";
import { dnd5eSrdCompendiumEntry, dnd5eSrdNaturalD20FromRollTerms, dnd5eSrdRuleReaction } from "@open-tabletop/system-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import * as dice from "./fair-dice.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player", other = "crew";
const campaignId = "camp_demo", base = "/api/v1/campaigns/" + campaignId;
const url = base + "/opportunity-attacks";
const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (cleanups.length) await cleanups.pop()!();
});

// Roll true fair dice with a known test seed so both a 1 and 20 are
// reproducible independently of runtime scheduling or request retries.
function chooseNatural(natural: number, damageTotal?: number) {
  const original = dice.rollFormulaWithFairness;
  vi.spyOn(dice, "rollFormulaWithFairness").mockImplementation(formula => {
    for (let seed = 0; seed < 10000; seed++) {
      const result = original(formula, { serverSeed: "opportunity-" + seed });
      if (formula.includes("d20") ? dnd5eSrdNaturalD20FromRollTerms(result.rolled.terms) === natural
        : damageTotal === undefined || result.rolled.total === damageTotal) return result;
    }
    throw new Error("No matching test roll");
  });
}

interface Pieces {
  state: EngineState; target: Actor; mover: Token; foe: Actor; observer: Token; weapon: Item;
}

async function crossing(setup?: (pieces: Pieces) => void) {
  const state = seedState();
  state.users.push({ ...state.users[1]!, id: other, displayName: "Crew", email: "crew@example.test" });
  state.members.push({ ...state.members[1]!, userId: other, id: "crew-seat" });
  state.organizationMembers.push({ ...state.organizationMembers[1]!, userId: other, id: "crew-member" });
  const scene = state.scenes[0]!;
  Object.assign(scene, { walls: [], lights: [], fog: [], width: 500, height: 350 });
  const mover = state.tokens[0]!;
  Object.assign(mover, { x: 100, y: 100, ownerUserIds: [player] });
  const target = state.actors[0]!;
  target.data.hp = { current: 30, max: 30 };
  const foe = { ...structuredClone(target), id: "keeper", ownerUserId: gm, name: "Keeper" };
  const observer: Token = { ...mover, id: "hidden-watch", name: foe.name, actorId: foe.id,
    x: 50, disposition: "hostile", ownerUserIds: [] };
  const spear = dnd5eSrdCompendiumEntry("glaive")!;
  const weapon: Item = createTimestamped("item", {
    systemId: foe.systemId, campaignId, actorId: foe.id, type: "item", name: spear.name,
    data: { ...structuredClone(spear.data), compendiumId: spear.id, equipped: true, quantity: 1 },
  });
  state.actors = [target, foe];
  state.items = [weapon];
  state.tokens = [mover, observer];
  setup?.({ state, target, mover, foe, observer, weapon });
  const combat = createTimestamped("combat", {
    campaignId, active: true, round: 2, turnIndex: 0,
    combatants: state.tokens.map((row, i) => ({ id: "fighter-" + i, tokenId: row.id, actorId: row.actorId,
      initiative: 17 - i, name: row.name, defeated: false })),
  });
  state.combats = [combat];
  const store = new MemoryStateStore(state);
  const app = await buildApp({ store, rateLimit: { enabled: false }, requestLogStream: { write() {} } });
  cleanups.push(() => app.close());
  const snapshot = async (user = gm) => {
    const res = await app.inject({ method: "GET", url: base + "/snapshot", headers: { "x-user-id": user } });
    expect(res.statusCode, res.body.slice(0, 256)).toBe(200);
    return res.json() as { opportunityAttacks: OpportunityAttack[]; chat: EngineState["chat"]; rolls: EngineState["rolls"] };
  };
  const pending = async (user = gm) => (await snapshot(user)).opportunityAttacks[0]!;
  const post = (user: string, input: object, key: string = randomUUID()) => app.inject({
    method: "POST", url, headers: { "x-user-id": user, "idempotency-key": key }, payload: { expectedUserId: user, ...input },
  });
  const success = async (user: string, input: object, key?: string) => {
    const response = await post(user, input, key);
    expect(response.statusCode, response.body.slice(0, 280)).toBe(200);
    return response.json() as OpportunityReceipt;
  };
  const review = (user = player) => {
    const settings = { budget: 30, dash: false, via: [] };
    const route = movementRange(scene, mover, settings).routeTo({ x: 275, y: 125 })!;
    const pieces = state.tokens.filter(t => user === gm || !t.hidden);
    const reviewedReactions = movementReactions(scene, mover, route.points, pieces).map(row => row.id);
    return {
      action: "review", expectedCombatUpdatedAt: combat.updatedAt, sceneId: scene.id,
      move: { expectedSceneUpdatedAt: scene.updatedAt, changes: [{ tokenId: mover.id, expectedUpdatedAt: mover.updatedAt, x: 250, y: 100 }],
        movementPlan: { ...settings, cost: route.cost, route: route.points, reviewedReactions } },
    };
  };
  async function request(user = player) {
    const created = await success(user, review(user));
    expect(created).toEqual({ id: expect.any(String), status: "requested" });
    return pending();
  }
  return { app, store, post, success, snapshot, pending, request, review };
}

const version = (row: OpportunityAttack) => ({ id: row.id, expectedUpdatedAt: row.updatedAt });
const attack = (row: OpportunityAttack, weapon = "Glaive") => ({
  ...version(row), action: "roll", option: row.review!.options.findIndex(o => o.weapon === weapon), mode: "normal",
});
const apply = (row: OpportunityAttack) => ({ ...version(row), action: "apply" });

describe("optional opportunity attacks before movement", () => {
  it("shows and applies Great Weapon Fighting on a critical Glaive strike without altering its fair roll", async () => {
    chooseNatural(20, 5); // 2d10+2 with faces 1 and 2, in either order.
    const t = await crossing(({ foe }) => { foe.data.features = ["Great Weapon Fighting"]; });
    await t.success(gm, attack(await t.request()));
    const rolled = await t.pending();
    expect(rolled.review?.result).toMatchObject({
      outcome: "critical-hit", damageFormula: "2d10+2", raw: 5, greatWeaponBonus: 3, damage: 8, hpAfter: 22,
    });
    await t.success(gm, apply(rolled));
    expect(t.store.state.actors[0]!.data.hp).toMatchObject({ current: 22 });
    expect(t.store.state.rolls.find((row) => row.label === "Opportunity damage")?.total).toBe(5);
  });

  it("uses Shield from this combat for both the displayed AC and the resulting miss", async () => {
    chooseNatural(10); // 14 would hit AC 11 but not a shielded AC 16.
    const t = await crossing();
    const { actors, combats } = t.store.state;
    const target = actors[0]!;
    target.data.rulesEngine = { reactions: { [combats[0]!.id]: {
      actorId: target.id, shield: true, rollId: "spell-ward-effect", round: 2, turnIndex: 0,
    } } };
    await t.success(gm, attack(await t.request()));
    const pending = await t.pending();
    expect(pending.review?.result).toMatchObject({ outcome: "miss", total: 14, ac: 16 });
    expect(pending.review?.result?.damage).toBeUndefined();
    await t.success(gm, apply(pending));
    expect(t.store.state.actors[0]!.data.hp).toMatchObject({ current: 30 });
  });

  it.each([
    ["Unarmed Strike", "2d20kh1"],
    ["Glaive", "2d20kl1"],
  ])("measures Prone at the step before leaving reach for a %s", async (weapon, d20) => {
    const t = await crossing(({ target, state, observer, mover }) => {
      target.data.conditions = ["prone"];
      const scene = state.scenes[0]!;
      scene.coverOverrides = [createTimestamped("cover", {
        sourceTokenId: observer.id, targetTokenId: mover.id, level: "half" as const,
        createdByUserId: gm, sceneId: scene.id,
      })];
    });
    await t.success(gm, attack(await t.request(), weapon));
    const result = (await t.pending()).review!.result!;
    expect(result.formula.startsWith(d20)).toBe(true);
    expect(result.ac).toBe(13); // Dexterity 12 + half cover
  });

  it("hides a foe from the mover, spends one Reaction at the right step and undoes the exact critical hit", async () => {
    chooseNatural(20);
    const t = await crossing(({ observer, target }) => {
      observer.hidden = true;
      Object.assign(target.data, { resistance: ["slashing"], temporaryHitPoints: 2 });
    });
    const before = structuredClone(t.store.state.actors);
    const request = await t.request();
    expect(request.review?.options).toMatchObject([
      { weapon: "Unarmed Strike", step: 1, reach: 5 },
      { weapon: "Glaive", step: 2, reach: 10 },
    ]);
    const mine = await t.pending(player);
    expect(mine.mine).toBe(true);
    expect(JSON.stringify(mine)).not.toMatch(/Keeper|hidden-watch|Glaive|review|roll/);
    expect((await t.snapshot(other)).opportunityAttacks).toEqual([]);
    const input = { ...attack(request), mode: "advantage" };
    expect((await t.post(player, input)).statusCode).toBe(403);
    await t.success(gm, input, "prepare-once");
    const rolled = await t.pending();
    const result = rolled.review!.result!;
    expect(result).toMatchObject({ outcome: "critical-hit", natural: 20, damageFormula: "2d10+2", formula: "2d20kh1+4", absorbed: 2 });
    expect(result.damage).toBe(Math.floor(result.raw! / 2));
    expect(result.hpAfter).toBe(30 - result.damage! + 2);
    expect(t.store.state.actors).toEqual(before);
    expect(t.store.state.rolls).toHaveLength(0);
    expect((await t.pending(player))).toEqual(mine);
    expect(makeArchive(t.store.state, campaignId).data.opportunityAttacks).toEqual([]);
    expect((await t.post(gm, input, "prepare-once")).headers["idempotency-replayed"]).toBe("true");
    expect((await t.post(gm, attack(rolled))).statusCode).toBe(409);
    expect((await t.post(gm, apply(request))).statusCode).toBe(409);
    const receipt = await t.success(gm, apply(rolled), "apply-once");
    expect(receipt.status).toBe("applied");
    const { actors, rolls, combats, tokens } = t.store.state;
    expect(actors[0]!.data).toMatchObject({ hp: { current: result.hpAfter }, temporaryHitPoints: 0 });
    expect(actors[1]!.data.rulesEngine).toMatchObject({ reactions: { [combats[0]!.id]: { round: 2 } } });
    expect(actors[1]!.data.rulesEngine).not.toHaveProperty("actionEconomy");
    expect(tokens[0]!.x).toBe(100);
    expect(rolls).toHaveLength(2);
    expect(rolls.every(row => dice.verifyDiceRollRecord(row).verified)).toBe(true);
    expect((await t.snapshot(player))).toMatchObject({ rolls: [], chat: [], opportunityAttacks: [] });
    expect((await t.post(gm, apply(rolled), "apply-once")).headers["idempotency-replayed"]).toBe("true");
    expect((await t.post(gm, apply(rolled))).statusCode).toBe(404);
    expect(t.store.state.dndRulesMutations).toHaveLength(1);
    const { mutationId, ...payload } = receipt.undo!;
    const undo = await t.app.inject({ method: "POST", url: base + "/dnd/rules-mutations/" + mutationId + "/undo",
      headers: { "x-user-id": gm, "idempotency-key": "undo-reaction" }, payload });
    expect(undo.statusCode, undo.body).toBe(200);
    expect(t.store.state.actors.map(row => row.data)).toEqual(before.map(row => row.data));
  });

  it.each([["fair", 20, "hit", "1d10+2"], ["tough", 20, "critical-hit", "2d10+2"], ["fair", 30, "critical-hit", "2d10+2"]] as const)(
    "in a %s fight, a critical swing at someone with %i hit points is a %s", async (style, hp, outcome, damageFormula) => {
      chooseNatural(20);
      const t = await crossing(({ foe, target }) => {
        foe.type = "monster";
        target.data.hp = { current: hp, max: 30 };
      });
      // Paused, so the test rolls instead of the AI.
      t.store.state.combats[0]!.monsterPilot = { userId: gm, style, problem: "Paused" };
      await t.success(gm, attack(await t.request()));
      const rolled = await t.pending();
      expect(rolled.review!.result).toMatchObject({ natural: 20, outcome, damageFormula });
      expect((await t.success(gm, apply(rolled))).status).toBe("applied");
    });

  it("spends on a miss, prevents a second spend and restores the reaction on the observer’s next turn", async () => {
    chooseNatural(1);
    const t = await crossing();
    const row = await t.request();
    await t.success(gm, attack(row, "Unarmed Strike"));
    const rolled = await t.pending();
    expect(rolled.review!.result).toMatchObject({ outcome: "miss", natural: 1 });
    await t.success(gm, apply(rolled));
    expect(t.store.state.actors[0]!.data.hp).toMatchObject({ current: 30 });
    expect(t.store.state.rolls).toHaveLength(1);
    const combat = t.store.state.combats[0]!;
    expect(dnd5eSrdRuleReaction(t.store.state.actors[1]!, combat, combat.updatedAt).blocked).toBeTruthy();
    const spent = await t.request();
    expect(spent.review?.options).toEqual([]);
    await t.success(gm, { ...version(spent), action: "dismiss", reason: "pass" });
    const next = await t.app.inject({ method: "PATCH", url: "/api/v1/combats/" + combat.id,
      headers: { "x-user-id": gm, "idempotency-key": "new-turn" }, payload: { turnIndex: 1, expectedUpdatedAt: combat.updatedAt } });
    expect(next.statusCode, next.body).toBe(200);
    expect(dnd5eSrdRuleReaction(t.store.state.actors[1]!, t.store.state.combats[0]!, combat.updatedAt).blocked).toBeUndefined();
  });

  it("reviews a knockout without rolling a save and ends linked concentration without undoing the attacker's Reaction", async () => {
    chooseNatural(15);
    const t = await crossing(({ target, foe }) => {
      const concentration = { rollId: "protection", sourceActorId: target.id, targetActorIds: [foe.id], startedAt: target.updatedAt };
      Object.assign(target.data, { hp: { current: 3, max: 30 }, rulesEngine: { concentration } });
      Object.assign(foe.data, {
        conditions: ["blessed"],
        rulesEngine: { activeEffects: [{ ...concentration, id: "effect", ownedConditionIds: ["blessed"] }] },
      });
    });
    await t.success(gm, attack(await t.request(), "Unarmed Strike"));
    const preview = await t.pending();
    expect(preview.review!.result!.concentration).toEqual({ passed: false });
    expect(t.store.state.actors[0]!.data.rulesEngine).toHaveProperty("concentration");
    expect(t.store.state.actors[1]!.data.conditions).toEqual(["blessed"]);
    await t.success(gm, apply(preview));
    expect(t.store.state.rolls.map(row => row.label)).toEqual(["Opportunity attack", "Opportunity damage"]);
    expect(t.store.state.actors[0]!.data.rulesEngine).not.toHaveProperty("concentration");
    expect(t.store.state.actors[1]!.data).toMatchObject({
      conditions: [], rulesEngine: { activeEffects: [], reactions: { [t.store.state.combats[0]!.id]: { round: 2 } } },
    });
  });
});

describe("opportunity permissions, geometry and recovery", () => {
  it("keeps unseen, elevated, stunned, inactive and unready threats out of the offer", async () => {
    const t = await crossing(({ state, observer, foe, weapon }) => {
      weapon.data.equipped = false;
      const add = (id: string, data: Record<string, unknown>, position: Partial<Token>) => {
        state.actors.push({ ...foe, id, data: { ...foe.data, ...data } });
        state.tokens.push({ ...observer, ...position, id: "token-" + id, actorId: id, name: id });
      };
      add("blind", { conditions: ["blinded"] }, {});
      add("high", {}, { elevation: 15 });
      add("stunned", { conditions: ["stunned"] }, {});
      add("fallen", { hp: { current: 0, max: 8 } }, {});
      add("ally", {}, { disposition: "friendly" });
      add("behind-glass", {}, { x: 100, y: 50 });
      state.scenes[0]!.walls = [{ id: "glass", x1: 100, x2: 200, y1: 98, y2: 98,
        blocksVision: false, blocksMovement: true, kind: "wall" }];
      state.tokens.push({ ...observer, id: "no-actor", actorId: undefined });
    });
    const ready = await t.request();
    expect(ready.review?.options).toEqual([expect.objectContaining({ name: "Keeper", weapon: "Unarmed Strike" })]);
  });

  it("uses a stat block's actual reach, skips ranged, restricted and recharge actions and spends nothing on Disengage", async () => {
    const t = await crossing(({ foe, weapon }) => {
      weapon.data.equipped = false;
      foe.type = "monster";
      const action = { name: "Coil", kind: "action", range: "reach 10 ft. or range 20/60 ft.", attackBonus: 6, damageFormula: "2d6+3",
        damageType: "piercing", condition: "Grappled" };
      foe.data.monster = { statBlock: { actions: [action, { ...action, name: "Spit", range: "30 ft." },
        { ...action, name: "Claw", range: "reach 10 ft.; animal form only" },
        { ...action, name: "Burst", recharge: "5-6" }] } };
    });
    const request = await t.request(gm);
    expect(request.review?.options).toEqual([expect.objectContaining({
      weapon: "Coil", reach: 10, step: 2, extra: true, formula: "1d20+6", damage: "2d6+3",
    })]);
    await t.success(gm, { ...version(request), action: "dismiss", reason: "disengage" });
    expect(t.store.state.opportunityAttacks).toHaveLength(0);
    expect(t.store.state.actors[1]!.data.rulesEngine).toBeUndefined();
    expect(t.store.state.rolls).toEqual([]);
  });

  it("will not accept a forged path, removed weapon, stale turn, switched seat or a player's attack attempt", async () => {
    const t = await crossing(({ foe }) => { foe.ownerUserId = other; });
    const forged = t.review();
    forged.move.movementPlan.route[1]!.x++;
    expect((await t.post(player, forged)).statusCode).toBe(409);
    expect((await t.post(other, t.review())).statusCode).toBeGreaterThanOrEqual(400);
    expect((await t.post(player, { ...t.review(), expectedUserId: gm })).statusCode).toBe(403);
    expect((await t.post(player, { ...t.review(), expectedCombatUpdatedAt: "2024-05-01T00:00:00.000Z" })).statusCode).toBe(409);
    const request = await t.request();
    expect((await t.post(player, t.review())).statusCode).toBe(409);
    expect(request.review?.options[0]?.player).toBe(true);
    expect((await t.post(other, { ...version(request), action: "dismiss", reason: "cancel" })).statusCode).toBe(404);
    expect((await t.post(other, attack(request))).statusCode).toBe(403);
    expect((await t.post(gm, attack(request))).statusCode).toBe(400);
    await t.success(gm, { ...attack(request), ownerAgreed: true });
    const rolled = await t.pending();
    const mine = await t.pending(player);
    const before = structuredClone(t.store.state.actors);
    t.store.state.items = [];
    t.store.save();
    expect((await t.post(gm, apply(rolled))).statusCode).toBe(409);
    expect(t.store.state.rolls).toEqual([]);
    expect(t.store.state.actors).toEqual(before);
    // The mover can withdraw even after the GM rolled privately.
    await t.success(player, { ...version(mine), action: "dismiss", reason: "cancel" });
    const again = await t.request();
    t.store.state.members.find(row => row.userId === player)!.id = "new-seat";
    t.store.save();
    expect((await t.snapshot(player)).opportunityAttacks).toEqual([]);
    expect((await t.post(gm, { ...attack(again, "Unarmed Strike"), ownerAgreed: true })).statusCode).toBe(409);
    await t.success(gm, { ...version(again), action: "dismiss", reason: "manual" });
  });

  it("lets distinct creatures react at the same step and stops offering attacks when the mover falls", async () => {
    chooseNatural(15);
    const t = await crossing(({ state, foe, observer, target }) => {
      target.data.hp = { current: 5, max: 30 };
      for (const id of ["B", "C"]) {
        state.actors.push({ ...structuredClone(foe), id, name: id });
        state.tokens.push({ ...observer, id: "piece-" + id, name: id, actorId: id, y: id === "B" ? 50 : 150 });
      }
    });
    const first = await t.request();
    const use = async (proposal: OpportunityAttack) => {
      await t.success(gm, attack(proposal, "Unarmed Strike"));
      return t.success(gm, apply(await t.pending()));
    };
    expect(first.review?.options.filter(row => row.step === 1)).toHaveLength(3);
    const result = await use(first);
    expect(t.store.state.actors[0]!.data.hp).toMatchObject({ current: 2 });
    expect(result.status).toBe("remaining");
    const next = await t.pending();
    expect(next.review?.options.map(row => row.name)).toEqual(["B", "C"]);
    expect((await use(next)).status).toBe("applied");
    expect(t.store.state.opportunityAttacks).toEqual([]);
    expect(t.store.state.tokens[0]!.x).toBe(100);
    expect(t.store.state.actors[0]!.data.hp).toMatchObject({ current: 0 });
    expect(t.store.state.actors[0]!.data.lifeState).toBe("unconscious");
    expect(t.store.state.combats[0]!.combatants[0]).toMatchObject({
      defeated: false, conditions: ["unconscious"], deathSaveSuccesses: 0, deathSaveFailures: 0,
    });
    expect(t.store.state.dndRulesMutations).toHaveLength(2);
    expect(t.store.state.actors[3]!.data.rulesEngine).toBeUndefined();
  });

  it("retains the exact fair roll over a SQLite restart and releases expired holds without spending", async () => {
    const t = await crossing();
    await t.success(gm, attack(await t.request()));
    const reviewed = await t.pending();
    const dir = mkdtempSync(join(tmpdir(), "otte-reaction-"));
    const file = join(dir, "host.sqlite");
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const first = new SqliteStateStore(file, { seedDemo: false });
    try { first.replace(structuredClone(t.store.state)); first.flush(); } finally { first.close(); }
    const reopened = new SqliteStateStore(file);
    cleanups.push(() => reopened.close());
    const app = await buildApp({ store: reopened, requestLogStream: { write() {} } });
    cleanups.push(() => app.close());
    const result = await app.inject({ method: "POST", url, headers: { "x-user-id": gm, "idempotency-key": "resume-attack" },
      payload: { ...apply(reviewed), expectedUserId: gm } });
    expect(result.statusCode, result.body).toBe(200);
    expect(reopened.state.rolls).toEqual(t.store.state.opportunityAttacks[0]!.dice);
    expect(reopened.state.dndRulesMutations).toHaveLength(1);
    t.store.state.opportunityAttacks[0]!.createdAt = new Date(Date.now() - 31 * 60_000).toISOString();
    t.store.save();
    expect((await t.snapshot(gm)).opportunityAttacks).toEqual([]);
    expect((await t.snapshot(player)).opportunityAttacks).toEqual([]);
    expect((await t.post(gm, apply(reviewed))).statusCode).toBe(404);
    expect(t.store.state.rolls).toEqual([]);
    await t.request();
  });
});
