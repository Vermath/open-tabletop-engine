import type { AreaSpellRulings } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import { apply, gm, health, player, roll, table, version } from "./fixtures/area-spells.js";

type Table = Awaited<ReturnType<typeof table>>;

function highSlots(t: Table) {
  t.caster.data.level = 17;
  t.caster.data.proficiencyBonus = 6;
  t.caster.data.spellSlots = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [
    "level" + (index + 1), { current: 1, max: 1, recovery: "long" },
  ]));
}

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

    tracker.turnIndex = guardIndex;
    const action = async (key: string, path: string, payload: object) => {
      const res = await t.app.inject({ method: "POST", url: "/api/v1/combats/" + tracker.id + "/effects/" + path,
        headers: { "x-user-id": gm, "idempotency-key": key }, payload });
      expect(res.statusCode, res.body).toBe(200);
      return res.json();
    };
    const phase = { phase: "end_turn", now: new Date().toISOString(), prepare: true };
    const due = await action("sunburst-due", "preview", phase);
    expect(due.events).toMatchObject([{ actorId: "guard", status: "save_required", saveDc: dc }]);
    const checked = await action("sunburst-check", "preview", { ...phase, saveOutcomes: { [due.unresolvedEventIds[0]]: "success" } });
    const { preparedPreviewKey, revisions } = checked.preparation;
    await action("sunburst-advance", "advance", { preparedPreviewKey, expectedUpdatedAt: revisions.combatUpdatedAt });
    expect(t.guard.actor.data.conditions ?? []).toEqual([]);
    expect(tracker.combatants[guardIndex]!.conditions ?? []).toEqual([]);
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
