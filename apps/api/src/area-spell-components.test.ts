import { areaSpellProfile } from "@open-tabletop/core";
import type { AreaSpellRulings } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import { apply, campaign, gm, health, player, roll, table, version } from "./fixtures/area-spells.js";

type Table = Awaited<ReturnType<typeof table>>;

function highSlots(t: Table) {
  t.caster.data.level = 17;
  t.caster.data.proficiencyBonus = 6;
  t.caster.data.spellSlots = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [
    "level" + (index + 1), { current: 1, max: 1, recovery: "long" },
  ]));
}

async function sunburstSave(t: Table, tracker: ReturnType<Table["initiative"]>, dc: number, outcome: "success" | "failure") {
  tracker.turnIndex = tracker.combatants.findIndex(row => row.actorId === t.guard.actor.id);
  const action = async (key: string, path: string, payload: object) => {
    const res = await t.app.inject({ method: "POST", url: "/api/v1/combats/" + tracker.id + "/effects/" + path,
      headers: { "x-user-id": gm, "idempotency-key": "sunburst-" + tracker.round + "-" + key }, payload });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };
  const phase = { phase: "end_turn", now: new Date().toISOString(), prepare: true };
  const due = await action("due", "preview", phase);
  expect(due.events).toMatchObject([{ actorId: t.guard.actor.id, status: "save_required", saveAbility: "constitution", saveDc: dc }]);
  const checked = await action("check", "preview", { ...phase, saveOutcomes: { [due.unresolvedEventIds[0]]: outcome } });
  const { preparedPreviewKey, revisions } = checked.preparation;
  const applied = await action("advance", "advance", { preparedPreviewKey, expectedUpdatedAt: revisions.combatUpdatedAt });
  expect(applied.evaluation.events).toMatchObject([{ actorId: t.guard.actor.id, outcome }]);
}

describe("map spell patterns", () => {
  it("requires every Meteor Swarm point to be distinct and in sight unless the GM records a ruling", async () => {
    const t = await table();
    highSlots(t);
    t.scene.walls = [{ id: "curtain", kind: "wall", blocksMovement: false, blocksVision: true, x1: 750, y1: 0, x2: 750, y2: 800 }];
    const aim = t.aim(9, t.learn(t.caster, "meteor-swarm"));
    const morePoints = [{ x: 625, y: 325 }, { x: 675, y: 325 }, { x: 820, y: 325 }];
    for (const points of [morePoints.slice(1), [...morePoints, aim.point], [aim.point, ...morePoints.slice(1)], [...morePoints.slice(1), { x: -10, y: 500 }]]) {
      expect((await t.post(player, { action: "aim", aim: { ...aim, morePoints: points } })).statusCode).toBe(400);
    }
    expect(t.state.areaSpells).toHaveLength(0);
    const cast = await t.start(player, { ...aim, morePoints });
    expect(cast.review).toMatchObject({ range: 5280, blocked: true, obscured: true, formula: "20d6+20d6" });
    expect(cast.review!.targets.map(row => row.actorId).sort()).toEqual(["act_secret", "guard", "immune"]);
    expect(await t.pending(player)).not.toHaveProperty("review");
    expect((await t.post(gm, roll(cast))).statusCode).toBe(400);
    expect((await t.post(gm, roll(cast, { allowPosition: true }))).statusCode).toBe(400);
    const note = "The curtain is an illusion.";
    const tiers: AreaSpellRulings = {
      allowPosition: true, note, components: [{ damageType: "fire", amount: 24 }, { damageType: "bludgeoning", amount: 28 }],
      targets: cast.review!.targets.map(row => ({ actorId: row.actorId, save: "success" })),
    };
    const receipt = await t.success(gm, roll(cast, tiers, true));
    expect(receipt.result?.impacts).toHaveLength(3);
    expect(health(t.guard.actor)).toBe(22);
    expect(health(t.hidden.actor)).toBe(2);
    expect(t.caster.data.spellSlots).toMatchObject({ level9: { current: 0 } });
    const message = (await t.snapshot(player)).chat.at(-1)!.body;
    expect(message).toMatch(/Meteor Swarm.*24 fire.*28 bludgeoning/);
    expect(message).not.toMatch(/curtain|act_secret|hp/i);
  });

  it("rejects isolated Fire Storm cubes, recomputes recipients and guards the approved scene revision", async () => {
    const t = await table();
    highSlots(t);
    const aim = { ...t.aim(7, t.learn(t.caster, "fire-storm")), point: { x: 500, y: 300 } };
    for (const morePoints of [undefined, [{ x: 550, y: 300 }], [{ x: 600, y: 400 }]]) {
      expect((await t.post(gm, { action: "aim", aim: { ...aim, morePoints } })).statusCode).toBe(400);
    }
    const cast = await t.start(gm, { ...aim, morePoints: [{ x: 600, y: 300 }] });
    expect(cast.review).toMatchObject({ formula: "7d10", level: 7, damageType: "fire" });
    expect(cast.review!.targets.map(row => row.actorId).sort()).toEqual(["act_secret", "guard", "immune"]);
    await t.success(gm, roll(cast));
    const preview = await t.pending();
    t.scene.updatedAt = new Date(Date.parse(t.scene.updatedAt) + 1).toISOString();
    expect((await t.post(gm, apply(preview))).statusCode).toBe(409);
    expect(t.caster.data.spellSlots).toMatchObject({ level7: { current: 1 } });
    expect(health(t.guard.actor)).toBe(40);
  });

  it("charges the Thunderwave upcast once, pushes failed targets and stops them at a wall", async () => {
    const t = await table();
    const spell = t.learn(t.caster, "thunderwave");
    t.guard.token.x = 100;
    t.hidden.token.x = 200;
    const cast = await t.start(player, t.aim(3, spell));
    expect(cast.review).toMatchObject({ formula: "2d8+2d8", range: 0, ability: "constitution" });
    expect(cast.review!.targets.map(row => row.actorId).sort()).toEqual(["act_secret", "guard"]);
    t.scene.walls = [{ id: "stop", sceneId: t.scene.id, x1: 300, y1: 0, x2: 300, y2: 800, blocksVision: true, blocksMovement: true, kind: "wall" } as never];
    const targets = cast.review!.targets.map(row => ({ actorId: row.actorId, save: "failure" as const }));
    const receipt = await t.success(gm, roll(cast, { damage: 11, targets, note: "Table dice" }, true));
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    expect(health(t.guard.actor)).toBe(31);
    // Two squares of open floor for one, a single square before the wall for the other.
    expect(receipt.result?.impacts.map(row => [row.actorId, row.pushed?.feet]).sort()).toEqual([["act_secret", 5], ["guard", 10]]);
    expect([t.guard.token, t.hidden.token].map(({ x, y }) => ({ x, y }))).toEqual([{ x: 200, y: 300 }, { x: 250, y: 300 }]);
    expect(t.origin.x).toBe(50);
  });
});

describe("typed spell areas", () => {
  it.each([
    ["circle-of-death", 7, /^(10d8|8d8\+2d8)$/],
    ["freezing-sphere", 8, /^(12d6|10d6\+2d6|10d6\+1d6\+1d6)$/],
    ["ice-storm", 6, /^4d10\+4d6$/],
    ["flame-strike", 7, /^7d6\+7d6$/],
  ] as const)("derives the real upcast formula and cost for %s", async (id, level, formula) => {
    const t = await table();
    highSlots(t);
    const cast = await t.start(player, t.aim(level, t.learn(t.caster, id)));
    expect(cast.review?.formula).toMatch(formula);
    const receipt = await t.success(gm, roll(cast, {}, true));
    expect(receipt.result!.damage).toBeGreaterThan(0);
    const slots = t.caster.data.spellSlots as Record<string, { current: number }>;
    expect(slots["level" + level]!.current).toBe(0);
    expect(Object.values(slots).filter(row => row.current === 0)).toHaveLength(1);
  });

  it.each([
    ["ice-storm", "1d10 bludgeoning", 6, "4d10+4d6"],
    ["flame-strike", "1d6 fire + 1d6 radiant", 7, "7d6+7d6"],
  ] as const)("accepts existing %s sheets without trusting incorrect typed increments", async (id, legacy, level, formula) => {
    const t = await table();
    highSlots(t);
    const item = t.learn(t.caster, id);
    const modern = areaSpellProfile(item);
    expect(modern).toBeDefined();
    item.data.upcastDamageBreakdown = { cold: item.data.upcastFormula };
    expect(areaSpellProfile(item)).toBeUndefined();
    delete item.data.upcastDamageBreakdown;
    item.data.upcastFormula = legacy;
    expect(areaSpellProfile(item)).toEqual(modern);
    expect((await t.start(player, t.aim(level, item))).review?.formula).toBe(formula);
  });

  it("applies one Intelligence modifier across shared types only for a Wizard Evocation", async () => {
    const t = await table();
    highSlots(t);
    t.caster.data.subclass = "evoker";
    const ice = await t.start(player, t.aim(4, t.learn(t.caster, "ice-storm")));
    expect(ice.review).toMatchObject({
      empoweredBonus: 4,
      components: [{ damageType: "bludgeoning", formula: "2d10+4" }, { damageType: "cold", formula: "4d6" }],
    });
    await t.success(gm, { ...version(ice), action: "cancel" });
    const flame = await t.start(player, t.aim(5, t.learn(t.caster, "flame-strike")));
    expect(flame.review?.empoweredBonus).toBeUndefined();
    expect(flame.review?.formula).toBe("5d6+5d6");
  });

  it("anchors Sunburst on the recipient and ends only the scheduled blindness on a reviewed save", async () => {
    const t = await table();
    highSlots(t);
    const tracker = t.initiative();
    t.guard.actor.data.immunity = ["radiant"];
    t.protectedTarget.actor.data.conditionImmunities = ["blinded"];
    const cast = await t.start(player, t.aim(8, t.learn(t.caster, "sunburst")));
    const targets = cast.review!.targets.map(({ actorId }) => ({
      actorId, save: actorId === t.caster.id || actorId === t.hidden.actor.id ? "success" as const : "failure" as const,
    }));
    await t.success(gm, roll(cast, { targets, damage: 10, note: "Table saves" }));
    const preview = await t.pending();
    const impacts = preview.review!.result!.impacts;
    expect(impacts.find(row => row.actorId === "guard")).toMatchObject({ damage: 0, condition: "blinded" });
    expect(impacts.find(row => row.actorId === "immune")).toMatchObject({ damage: 10, condition: "immune" });
    expect(impacts.find(row => row.actorId === t.hidden.actor.id)).toMatchObject({ damage: 5 });
    expect(impacts.filter(row => row.condition)).toHaveLength(2);
    expect(t.guard.actor.data.rulesEngine).toBeUndefined();
    await t.success(gm, apply(preview));
    const dc = cast.review!.dc;
    const effects = (t.guard.actor.data.rulesEngine as { activeEffects: unknown[] }).activeEffects;
    expect(effects).toMatchObject([{
      sourceActorId: "guard", targetActorId: "guard", ownedConditionIds: ["blinded"], managedLifecycle: "end-turn-repeat-save-v1",
      schedule: { timing: "end_turn", anchorActorId: "guard", expiresAtRound: tracker.round + 10,
        repeatSave: { ability: "constitution", dc, endsOn: "success" } },
    }]);
    expect(JSON.stringify(effects)).not.toContain(t.caster.id);
    expect(JSON.stringify(effects)).not.toContain(cast.review!.aim.spellItemId);
    const guardIndex = tracker.combatants.findIndex(row => row.actorId === "guard");
    expect(tracker.combatants[guardIndex]!.conditions).toContain("blinded:10");

    await sunburstSave(t, tracker, dc, "success");
    expect(t.guard.actor.data.conditions ?? []).toEqual([]);
    expect(tracker.combatants[guardIndex]!.conditions ?? []).toEqual([]);
  });

  it("keeps Sunburst saves at zero HP and after healing until expiry, without blinding a dead target", async () => {
    const t = await table();
    highSlots(t);
    const tracker = t.initiative();
    const guard = t.guard.actor, other = t.protectedTarget.actor;
    guard.data.hp = { current: 18, max: 40 }; // Two temporary HP absorb the first two points.
    other.data.hp = { current: 10, max: 10 };
    const cast = await t.start(player, t.aim(8, t.learn(t.caster, "sunburst")));
    const targets = cast.review!.targets.map(({ actorId }) =>
      actorId === guard.id || actorId === other.id ? { actorId, save: "failure" as const } : { actorId, exclude: true });
    await t.success(gm, roll(cast, { targets, damage: 20, note: "Table saves" }));
    const preview = await t.pending();
    const impacts = preview.review!.result!.impacts;
    expect(impacts.find(hit => hit.actorId === guard.id)).toMatchObject({
      hpAfter: 0, absorbed: 2, lifeState: "unconscious", condition: "blinded",
    });
    const fatal = impacts.find(hit => hit.actorId === other.id);
    expect(fatal).toMatchObject({ hpAfter: 0, massiveDamage: true, lifeState: "dead" });
    expect(fatal).not.toHaveProperty("condition");
    expect(health(guard)).toBe(18);
    await t.success(gm, apply(preview));
    const combatant = (id: string) => tracker.combatants.find(row => row.actorId === id)!;
    expect(combatant(guard.id)).toMatchObject({ defeated: false, conditions: expect.arrayContaining(["unconscious", "blinded:10"]) });
    expect(combatant(other.id)).toMatchObject({ defeated: true, conditions: ["dead"] });
    expect(other.data.rulesEngine).toBeUndefined();
    const dc = cast.review!.dc;
    await sunburstSave(t, tracker, dc, "failure");
    expect(guard.data).toMatchObject({ lifeState: "unconscious", rulesEngine: { activeEffects: [{
      ownedConditionIds: ["blinded"], schedule: { nextRound: tracker.round + 1, expiresAtRound: tracker.round + 10 },
    }] } });

    const recovery = await t.app.inject({ method: "POST", url: campaign + "/systems/dnd-5e-srd/actors/" + guard.id + "/combat-vitals",
      headers: { "x-user-id": gm, "idempotency-key": "sunburst-heal" },
      payload: { kind: "healing", amount: 4, expectedActorUpdatedAt: guard.updatedAt, expectedCombatUpdatedAt: tracker.updatedAt } });
    expect(recovery.statusCode, recovery.body).toBe(200);
    expect(guard.data).toMatchObject({ hp: { current: 4 }, lifeState: "conscious", conditions: [{ id: "blinded" }] });
    expect(combatant(guard.id).conditions).toEqual(["blinded:10"]);
    tracker.round += 10;
    await sunburstSave(t, tracker, dc, "failure");
    expect(guard.data.conditions ?? []).toEqual([]);
    expect(combatant(guard.id).conditions ?? []).toEqual([]);
    expect(guard.data.rulesEngine).toMatchObject({ activeEffects: [] });
  });

  it("flags failed Sunburst saves outside initiative for manual timing instead of leaving a permanent condition", async () => {
    const t = await table();
    highSlots(t);
    const cast = await t.start(player, t.aim(8, t.learn(t.caster, "sunburst")));
    const targets = [{ actorId: "guard", save: "failure" as const }];
    const receipt = await t.success(gm, roll(cast, { targets, damage: 14, note: "Table saves" }, true));
    expect(receipt.result?.impacts.find(row => row.actorId === "guard")).toMatchObject({ damage: 14, condition: "manual" });
    expect(t.guard.actor.data.conditions ?? []).toEqual([]);
  });

  it("rolls split damage once and reuses each die when revising a single type or save", async () => {
    const t = await table();
    const spell = t.learn(t.caster, "ice-storm");
    const cast = await t.start(player, t.aim(4, spell));
    await t.success(gm, roll(cast));
    const first = await t.pending();
    const initial = first.review!.result!.components!;
    expect(initial).toHaveLength(2);
    const frozen = initial.find(row => row.damageType === "cold")!;
    const firstRolls = t.state.areaSpells[0]!.dice;
    const rulings: AreaSpellRulings = {
      note: "Hail from table dice", components: [{ damageType: "bludgeoning", amount: 11 }],
      targets: [{ actorId: "guard", save: "failure" }],
    };
    await t.success(gm, roll(first, rulings));
    const revised = await t.pending();
    expect(revised.review!.result!.components).toEqual([rulings.components![0], frozen]);
    const hit = revised.review!.result!.impacts.find(row => row.actorId === "guard")!;
    expect(hit.damage).toBe(11 + frozen.amount);
    expect(t.state.areaSpells[0]!.dice).toEqual(firstRolls);
    const receipt = await t.success(gm, apply(revised));
    expect(receipt.result).toEqual(revised.review!.result);
    expect(t.state.rolls.filter(row => row.formula === "4d6")).toHaveLength(1);
    expect(t.state.rolls.some(row => row.formula === "2d10")).toBe(false);
  });

  it("halves per type before defenses and checks concentration only once across the entire hit", async () => {
    const t = await table();
    highSlots(t);
    t.guard.actor.data.vulnerability = ["radiant"];
    t.guard.actor.data.rulesEngine = { concentration: {
      rollId: "ward", sourceActorId: t.guard.actor.id, targetActorIds: [], startedAt: t.guard.actor.updatedAt,
    } };
    t.hidden.token.elevation = 45;
    const cast = await t.start(player, t.aim(5, t.learn(t.caster, "flame-strike")));
    expect(cast.review?.targets.map(row => row.actorId)).not.toContain(t.hidden.actor.id);
    expect(cast.review?.components).toEqual([
      { damageType: "fire", formula: "5d6" }, { damageType: "radiant", formula: "5d6" },
    ]);
    const rulings: AreaSpellRulings = {
      note: "Table dice", components: [{ damageType: "fire", amount: 19 }, { damageType: "radiant", amount: 23 }],
      targets: [
        { actorId: "guard", save: "success" },
        { actorId: "immune", save: "failure", components: [{ damageType: "radiant", amount: 6 }] },
      ],
    };
    const receipt = await t.success(gm, roll(cast, rulings, true));
    expect(receipt.result?.impacts.find(row => row.actorId === "guard")).toMatchObject({
      incoming: 20, damage: 26, absorbed: 2, hpAfter: 16, concentration: { dc: 13 },
      components: [
        { damageType: "fire", amount: 9, adjustedAmount: 4, defense: "resistance" },
        { damageType: "radiant", amount: 11, adjustedAmount: 22, defense: "vulnerability" },
      ],
    });
    expect(t.state.rolls).toHaveLength(1);
    expect(health(t.protectedTarget.actor)).toBe(34);
    expect((await t.snapshot(player)).chat.at(-1)?.body).toContain("19 fire + 23 radiant");
  });

  it("never substitutes a guessed total or unlisted damage type for the actual components", async () => {
    const t = await table();
    const cast = await t.start(player, t.aim(4, t.learn(t.caster, "ice-storm")));
    const cold = { damageType: "cold", amount: 4 };
    for (const wrong of [
      { damage: 50 }, { targets: [{ actorId: "guard", damage: 1 }] },
      { components: [cold, cold] }, { components: [{ damageType: "psychic", amount: 50 }] },
      { targets: [{ actorId: "guard", cover: "total" as const, components: [cold] }] },
    ]) {
      expect((await t.post(gm, roll(cast, { note: "Table dice", ...wrong }, true))).statusCode).toBe(400);
    }
    expect(t.state.rolls).toEqual([]);
    await t.success(gm, { action: "cancel", ...version(cast) });
    const single = await t.start();
    expect((await t.post(gm, roll(single, { note: "Table dice", components: [cold] }, true))).statusCode).toBe(400);
    expect(t.state.dndRulesMutations).toHaveLength(0);
  });
});
