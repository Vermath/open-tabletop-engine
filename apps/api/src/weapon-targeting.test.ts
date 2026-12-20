import { randomUUID } from "node:crypto";
import { createTimestamped, seedState, type Actor, type CombatAction, type Item, type Token } from "@open-tabletop/core";
import { dnd5eSrdCompendiumEntry, dnd5eSrdNaturalD20FromRollTerms } from "@open-tabletop/system-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import * as dice from "./fair-dice.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player";
const close: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (close.length) await close.pop()!();
});

// Keep the ordinary fair-dice parser and result shape, pinning the natural
// d20 so the exact same strike misses with cover and hits without it.
function chooseNatural(natural: number) {
  const original = dice.rollFormulaWithFairness;
  return vi.spyOn(dice, "rollFormulaWithFairness").mockImplementation(formula => {
    for (let seed = 0; seed < 500; seed++) {
      const value = original(formula, { serverSeed: "target-" + seed });
      if (!formula.includes("d20") || dnd5eSrdNaturalD20FromRollTerms(value.rolled.terms) === natural) return value;
    }
    throw new Error("Expected test roll unavailable");
  });
}

async function duel(feet = 10) {
  const state = seedState();
  const scene = state.scenes[0]!;
  const hero = state.actors[0]!;
  const foe: Actor = { ...structuredClone(hero), id: "foe", name: "Foe", ownerUserId: gm };
  const { campaignId, systemId } = hero;
  const weapon: Item = createTimestamped("item", {
    campaignId, actorId: hero.id, systemId, name: "Javelin", type: "item",
    data: { ...dnd5eSrdCompendiumEntry("javelin")!.data, equipped: true, quantity: 1 },
  });
  Object.assign(scene, { walls: [], lights: [], fog: [], width: 2000, height: 500 });
  const source: Token = { ...state.tokens[0]!, ownerUserIds: [player], x: 100, y: 100, disposition: "friendly" };
  const target: Token = { ...source, id: "foe-piece", actorId: foe.id, name: foe.name, ownerUserIds: [],
    disposition: "hostile", x: source.x + feet * 10 };
  state.tokens = [source, target];
  state.actors = [hero, foe];
  state.items = [weapon];
  const combat = createTimestamped("combat", {
    campaignId, active: true, round: 1, turnIndex: 0,
    combatants: [source, target].map((t, i) => ({
      name: t.name, tokenId: t.id, actorId: t.actorId, initiative: 12 - i, defeated: false, id: "turn-" + i,
    })),
  });
  state.combats = [combat];
  const store = new MemoryStateStore(state);
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  close.push(() => app.close());
  const path = "/api/v1/campaigns/" + campaignId + "/systems/" + systemId + "/actors/" + hero.id + "/roll";
  const aim = {
    sceneId: scene.id, sourceTokenId: source.id, targetTokenId: target.id, mode: "thrown",
    expectedSceneUpdatedAt: scene.updatedAt, expectedSourceUpdatedAt: source.updatedAt, expectedTargetUpdatedAt: target.updatedAt,
  };
  const request = { rollId: "item-" + weapon.id + "-attack", targetActorId: foe.id, expectedUpdatedAt: hero.updatedAt };
  const post = (payload: object, user: string, key: string = randomUUID(), url = path) => app.inject({
    method: "POST", url, payload, headers: { "x-user-id": user, "idempotency-key": key },
  });
  const preview = (weaponTargeting: unknown, user = gm, extra = {}) =>
    post({ ...request, preview: true, weaponTargeting, ...extra }, user);
  const prepare = (user = gm, input = aim, key = "prepare-weapon", rollId = request.rollId) =>
    post({ ...request, rollId, prepare: true, consumeResources: true, strike: true, weaponTargeting: input }, user, key);
  const commit = (user = gm, preparedPreviewKey = "prepare-weapon") =>
    post({ preparedPreviewKey, expectedUpdatedAt: request.expectedUpdatedAt }, user, "commit-" + preparedPreviewKey);
  const confirm = (a: CombatAction) => post({
    expectedUpdatedAt: a.expectedCombatUpdatedAt, expectedActorUpdatedAt: a.expectedActorUpdatedAt,
    expectedItemUpdatedAt: a.expectedItemUpdatedAt,
  }, gm, "confirm-weapon", "/api/v1/combats/" + combat.id + "/actions/" + a.id + "/confirm");
  const defend = (a: CombatAction) => post({
    expectedUpdatedAt: a.expectedCombatUpdatedAt, expectedUserId: gm, choice: "dodge",
  }, gm, "dodge-weapon", "/api/v1/combats/" + combat.id + "/actions/" + a.id + "/defense");
  const cover = (level: "none" | "half" | "three_quarters" | "total") => {
    store.state.scenes[0]!.coverOverrides = [createTimestamped("cover", {
      sourceTokenId: source.id, targetTokenId: target.id, sceneId: scene.id, createdByUserId: gm, level, note: "private note",
    })];
  };
  return { store, aim, preview, prepare, commit, confirm, defend, cover };
}

describe("optional map checks on D&D weapon attacks", () => {
  it("uses the selected melee or thrown profile, long range, and only visible close threats", async () => {
    const t = await duel(35);
    const melee = await t.preview({ ...t.aim, mode: "melee" });
    expect(melee.statusCode).toBe(400);
    expect(melee.json().message).toContain("5 ft reach");
    const legacy = await t.preview(undefined);
    expect(legacy.statusCode).toBe(200);
    expect(legacy.json().quickRoll.formula).toBe("1d20+4");
    const long = await t.preview(t.aim);
    expect(long.statusCode, long.body.slice(0, 230)).toBe(200);
    expect(long.json().quickRoll.formula).toBe("2d20kl1+4");
    expect(long.json().resolution.warnings).toContain("35 ft · Thrown 30/120 ft · no cover · long range");
    const foe = t.store.state.tokens[1]!;
    foe.x = 1350;
    expect((await t.preview(t.aim)).statusCode).toBe(400);
    foe.x = 350;
    const guard = { ...foe, id: "guard", x: 150, hidden: true };
    t.store.state.tokens.push(guard);
    expect((await t.preview(t.aim, player)).json().quickRoll.formula).toBe("1d20+4");
    expect((await t.preview(t.aim, gm)).json().quickRoll.formula).toBe("2d20kl1+4");
    guard.hidden = false;
    expect((await t.preview(t.aim, player)).json().quickRoll.formula).toBe("2d20kl1+4");
    const combat = t.store.state.combats[0]!;
    const defeated = { ...combat.combatants[1]!, id: "defeated", tokenId: guard.id, defeated: true };
    combat.combatants.push(defeated);
    expect((await t.preview(t.aim, player)).json().quickRoll.formula).toBe("1d20+4");
    defeated.defeated = false;
    t.store.state.actors[1]!.data.conditions = ["incapacitated"];
    expect((await t.preview(t.aim)).json().quickRoll.formula).toBe("1d20+4");
  });

  it("measures the selected monster action from its stat block and rejects ambiguous or restricted profiles", async () => {
    const t = await duel(10);
    const creature = t.store.state.actors[0]!;
    const attack = { name: "Quills", kind: "action", attackBonus: 6, range: "reach 10 ft. or range 20/60 ft.",
      damageFormula: "1d6+2", damageType: "piercing" };
    const actions = [attack];
    creature.type = "monster";
    creature.data.monster = { statBlock: { name: "Quill beast", actions } };
    const cast = (mode: string) => t.preview({ ...t.aim, mode }, gm, { rollId: "monster-quills-attack" });
    const melee = await cast("melee");
    expect(melee.statusCode, melee.body.slice(0, 180)).toBe(200);
    expect(melee.json().quickRoll.formula).toBe("1d20+6");
    expect(melee.json().resolution.warnings).toContain("10 ft · 10 ft reach · no cover");
    expect((await cast("thrown")).statusCode).toBe(400);
    t.store.state.tokens[1]!.x += 150;
    expect((await cast("melee")).statusCode).toBe(400);
    expect((await cast("ranged")).json().quickRoll.formula).toBe("2d20kl1+6");
    actions.push({ ...attack, range: "120 ft." });
    expect((await cast("ranged")).statusCode).toBe(400);
    actions.pop();
    attack.range = "120 ft.; animal form only";
    expect((await cast("ranged")).statusCode).toBe(400);
  });

  it("pairs a simple ranged monster attack with its own damage on the far side of normal range", async () => {
    const t = await duel(35);
    const creature = t.store.state.actors[0]!;
    t.store.state.items = [];
    creature.type = "monster";
    creature.data.monster = { statBlock: { name: "Quill beast", actions: [
      { name: "Spines", kind: "action", attackBonus: 6, range: "20/60 ft.", damageFormula: "1d6+2", damageType: "piercing" },
    ] } };
    const dice = chooseNatural(16);
    const review = await t.prepare(gm, { ...t.aim, mode: "ranged" }, "quill-strike", "monster-spines-attack");
    expect(review.statusCode, review.body.slice(0, 240)).toBe(200);
    expect(review.json().rolls).toMatchObject([{ formula: "2d20kl1+6" }, { formula: "1d6+2" }]);
    const applied = await t.commit(gm, "quill-strike");
    expect(applied.statusCode, applied.body.slice(0, 240)).toBe(200);
    expect(t.store.state.actors[1]!.data.hp).toMatchObject({ current: 18 - review.json().rolls[1].total });
    expect(dice).toHaveBeenCalledTimes(2);
  });

  it("enforces blocking geometry and directional rulings, reserving overrides for the GM", async () => {
    const t = await duel();
    t.store.state.scenes[0]!.walls = [{
      id: "barrier", x1: 175, x2: 175, y1: 10, y2: 280, blocksMovement: true, blocksVision: false,
    }];
    const blocked = await t.preview(t.aim);
    expect(blocked.statusCode).toBe(400);
    expect(blocked.json().message).toContain("Total cover");
    const override = { ...t.aim, ruling: "advantage" };
    expect((await t.preview(override, player)).statusCode).toBe(403);
    const allowed = await t.preview(override);
    expect(allowed.statusCode, allowed.body.slice(0, 190)).toBe(200);
    expect(allowed.json().quickRoll.formula).toBe("2d20kh1+4");
    expect(allowed.json().resolution.warnings[0]).toContain("GM override");
    t.cover("three_quarters");
    const partial = await t.preview(t.aim, player);
    expect(partial.statusCode, partial.body.slice(0, 220)).toBe(200);
    expect(partial.json().resolution.warnings).toContain("10 ft · Thrown 30/120 ft · GM ruling · three-quarters cover (+5 AC)");
    expect(partial.body).not.toContain("private note");
    t.store.state.scenes[0]!.coverOverrides![0]!.sourceTokenId = "unrelated";
    expect((await t.preview(t.aim)).statusCode).toBe(400);
  });

  it("rejects malformed options, invented map facts, other pieces, hidden targets, stale revisions and a second target", async () => {
    const t = await duel();
    const generated = vi.spyOn(dice, "rollFormulaWithFairness");
    for (const value of [null, "attack", [], {}, { ...t.aim, coverBonus: -20 }, { ...t.aim, ruling: "critical" },
      { ...t.aim, mode: ["melee"] }, { ...t.aim, mode: "ranged" }, { ...t.aim, expectedTargetUpdatedAt: "" }]) {
      expect((await t.preview(value)).statusCode).toBe(400);
    }
    expect((await t.preview({ ...t.aim, expectedSourceUpdatedAt: "2030-10-02T02:00:00Z" })).statusCode).toBe(409);
    expect((await t.preview({ ...t.aim, sourceTokenId: t.aim.targetTokenId })).statusCode).toBe(403);
    expect((await t.preview(t.aim, gm, { targetActorIds: t.store.state.actors.map(row => row.id) })).statusCode).toBe(400);
    const token = t.store.state.tokens[1]!;
    token.hidden = true;
    const hidden = await t.preview(t.aim, player);
    expect(hidden.statusCode).toBe(403);
    expect(hidden.body).not.toContain(token.id);
    expect(generated).not.toHaveBeenCalled();
  });

  it("applies cover before the damage decision, with no duplicate damage or re-roll", async () => {
    const t = await duel();
    const generated = chooseNatural(8); // 8 + 4 hits 11 but misses 13
    t.cover("half");
    const blocked = await t.prepare();
    expect(blocked.statusCode, blocked.body.slice(0, 180)).toBe(200);
    expect(blocked.json().rolls).toHaveLength(1);
    expect(blocked.json().resolution.action.metadata.criticalOutcomes[0].outcome).toBe("miss");
    t.cover("none");
    const hit = await t.prepare(gm, t.aim, "uncovered");
    expect(hit.statusCode, hit.body.slice(0, 230)).toBe(200);
    expect(hit.json().rolls).toHaveLength(2);
    const applied = await t.commit(gm, "uncovered");
    expect(applied.statusCode, applied.body.slice(0, 230)).toBe(200);
    expect((await t.commit(gm, "uncovered")).body).toBe(applied.body);
    expect(generated).toHaveBeenCalledTimes(3);
    expect(t.store.state.rolls).toHaveLength(2);
  });

  it("carries a measured hit within five feet through to critical damage on a Paralyzed target", async () => {
    const t = await duel(5);
    t.store.state.actors[1]!.data.conditions = ["paralyzed"];
    chooseNatural(11);
    const prepared = await t.prepare(gm, { ...t.aim, mode: "melee" });
    expect(prepared.statusCode, prepared.body.slice(0, 240)).toBe(200);
    expect(prepared.json().resolution.action.metadata.criticalOutcomes).toMatchObject([
      { naturalD20: 11, criticalMinimum: 20, outcome: "critical-hit", finalCritical: true },
    ]);
    expect(prepared.json().rolls[1].formula).toBe("2d6+2");
    const committed = await t.commit();
    expect(committed.statusCode, committed.body.slice(0, 240)).toBe(200);
    expect(t.store.state.actors[1]!.data.hp).toMatchObject({ current: 18 - prepared.json().rolls[1].total });
  });

  it("retains a GM range exception when a hit pauses for defense and later confirmation", async () => {
    const t = await duel(10);
    chooseNatural(15);
    const defender = t.store.state.actors[1]!;
    Object.assign(defender.data, { class: "Rogue", level: 5, classes: [{ className: "Rogue", level: 5 }] });
    const beyondReach = { ...t.aim, mode: "melee", ruling: "advantage" };
    const attack = await t.prepare(gm, beyondReach);
    expect(attack.statusCode, attack.body.slice(0, 220)).toBe(200);
    const pending = await t.commit();
    expect(pending.statusCode, pending.body.slice(0, 220)).toBe(200);
    const combat = t.store.state.combats[0]!;
    const action = combat.actions![0]!;
    expect(action.defense?.uncannyDodge).toBe(true);
    const defense = await t.defend(action);
    expect(defense.statusCode, defense.body.slice(0, 220)).toBe(200);
    expect(defender.data.hp).toMatchObject({ current: 18 });
    const confirmed = await t.confirm(combat.actions![0]!);
    expect(confirmed.statusCode, confirmed.body.slice(0, 220)).toBe(200);
    expect(t.store.state.actors[1]!.data.hp).toMatchObject({ current: 18 - Math.floor(attack.json().rolls[1].total / 2) });
  });

  it.each([true, false])("uses the defender's own Blindsight for Uncanny Dodge within range (%s)", async inReach => {
    const t = await duel(10);
    chooseNatural(15);
    Object.assign(t.store.state.actors[1]!.data, {
      class: "Rogue", level: 5, classes: [{ className: "Rogue", level: 5 }], conditions: ["blinded"],
    });
    Object.assign(t.store.state.tokens[1]!, {
      visionEnabled: true, visionRadius: 500, senses: [{ type: "blindsight", range: inReach ? 150 : 50 }],
    });
    const attack = await t.prepare();
    expect(attack.statusCode, attack.body.slice(0, 180)).toBe(200);
    const result = await t.commit();
    expect(result.statusCode, result.body.slice(0, 180)).toBe(200);
    if (inReach) expect(result.json().combatAction?.defense?.uncannyDodge).toBe(true);
    else expect(result.json().combatAction).toBeUndefined();
  });

  it("rejects movement after preparation and before GM approval without spending the turn", async () => {
    const t = await duel();
    const generated = chooseNatural(15);
    const prepared = await t.prepare(player);
    expect(prepared.statusCode, prepared.body.slice(0, 220)).toBe(200);
    const move = () => Object.assign(t.store.state.tokens[1]!, {
      x: t.store.state.tokens[1]!.x + 50,
      updatedAt: new Date(Date.parse(t.store.state.tokens[1]!.updatedAt) + 1000).toISOString(),
    });
    move();
    expect((await t.commit(player)).statusCode).toBe(409);
    const fresh = { ...t.aim, expectedTargetUpdatedAt: t.store.state.tokens[1]!.updatedAt };
    expect((await t.prepare(player, fresh, "moved-weapon")).statusCode).toBe(200);
    const pending = await t.commit(player, "moved-weapon");
    expect(pending.statusCode, pending.body.slice(0, 230)).toBe(200);
    expect(pending.json().combatAction.status).toBe("pending_gm");
    move();
    const confirm = await t.confirm(t.store.state.combats[0]!.actions![0]!);
    expect(confirm.statusCode, confirm.body.slice(0, 250)).toBe(409);
    expect(t.store.state.rolls).toHaveLength(0);
    expect(t.store.state.actors[1]!.data.hp).toMatchObject({ current: 18 });
    expect(generated).toHaveBeenCalledTimes(4);
  });

  it("approves a still-valid mapped strike after checking the original player's view", async () => {
    const t = await duel();
    const generated = chooseNatural(15);
    const preview = await t.prepare(player);
    expect(preview.statusCode, preview.body.slice(0, 230)).toBe(200);
    const pending = await t.commit(player);
    expect(pending.statusCode, pending.body.slice(0, 220)).toBe(200);
    const action = t.store.state.combats[0]!.actions![0]!;
    const confirm = await t.confirm(action);
    expect(confirm.statusCode, confirm.body.slice(0, 280)).toBe(200);
    expect((await t.confirm(action)).statusCode).toBe(200);
    expect(generated).toHaveBeenCalledTimes(2);
    expect(t.store.state.rolls).toHaveLength(2);
  });
});
