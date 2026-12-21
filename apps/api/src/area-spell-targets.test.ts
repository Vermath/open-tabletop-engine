import type { AreaSpellSlot } from "@open-tabletop/api-contracts";
import { createTimestamped, tokenCenter, type Token } from "@open-tabletop/core";
import { dnd5eSrdShieldActive } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { resolveShieldSpell } from "./area-spell-actions.js";
import { apply, gm, health, peer, player, roll, table, third, version } from "./fixtures/area-spells.js";

type Table = Awaited<ReturnType<typeof table>>;
function assign(t: Table, spell: string, slot: AreaSpellSlot, ...allocations: [Token, number][]) {
  return {
    ...t.aim(slot, t.learn(t.caster, spell)),
    point: tokenCenter(allocations[0]![0]),
    assignments: allocations.map(([token, count]) => ({ tokenId: token.id, expectedUpdatedAt: token.updatedAt, count })),
  };
}

describe("directed spell targeting", () => {
  it("offers real Shield slots from a prepared reaction and never spends on preview", async () => {
    const t = await table();
    const { actor } = t.guard;
    const item = t.learn(actor, "shield");
    const tracker = t.initiative();
    const before = structuredClone(actor);
    const action = resolveShieldSpell(t.store, actor, [item], item, tracker);
    expect(action.slots).toEqual([3, 4]);
    expect(() => action.use(1, tracker.updatedAt)).toThrow(/available slot/);
    const use = action.use(3, tracker.updatedAt);
    expect(actor).toEqual(before);
    expect(use.actor.data.spellSlots).toMatchObject({ level3: { current: 1 }, level4: { current: 1 } });
    expect(dnd5eSrdShieldActive(use.actor, tracker)).toBe(true);
    expect(resolveShieldSpell(t.store, use.actor, [item], item, tracker).slots).toEqual([]);
    expect(() => resolveShieldSpell(t.store, t.caster, [item], item, tracker)).toThrow(/prepared Shield/);
  });

  it.each([
    ["magic-missile", 4, 6, "dart", "1d4+1"],
    ["scorching-ray", 4, 5, "ray", "2d6"],
    ["eldritch-blast", 0, 2, "beam", "1d10"],
    ["fire-bolt", 0, 1, "attack", "2d10"],
    ["shocking-grasp", 0, 1, "attack", "2d8"],
    ["ray-of-frost", 0, 1, "attack", "2d8"],
  ] as const)("matches the real %s charge to its damage per recipient", async (id, slot, count, unit, formula) => {
    const t = await table();
    t.initiative();
    const cast = await t.start(player, assign(t, id, slot, [t.guard.token, count]));
    expect(cast.review).toMatchObject({ directed: { unit }, formula, targets: [{ actorId: "guard", strike: { count } }] });
    expect(cast.review?.targets[0]?.strike?.formula?.includes("d20") ?? false).toBe(unit !== "dart");
  });
});

describe("single-target saving throws", () => {
  it("uses the visible token and one actual Dexterity save without a partial cover bonus for Sacred Flame", async () => {
    const t = await table();
    t.caster.data.class = "Cleric";
    t.learn(t.guard.actor, "shield");
    t.scene.coverOverrides = [createTimestamped("cover", {
      sourceTokenId: t.origin.id, targetTokenId: t.guard.token.id, sceneId: t.scene.id, createdByUserId: gm, level: "three_quarters" as const,
    })];
    const aim = assign(t, "sacred-flame", 0, [t.guard.token, 1]);
    const cast = await t.start(player, aim);
    expect(cast.review).toMatchObject({
      range: 60, ability: "dexterity", formula: "2d8", damageType: "radiant",
      targets: [{ actorId: "guard", cover: "three-quarters", ignoresPartialCover: true }],
    });
    expect(cast.review?.directed).toBeUndefined();
    const receipt = await t.success(gm, roll(cast, { note: "Rolled 11", damage: 11 }, true));
    const impact = receipt.result!.impacts[0]!;
    const die = t.state.rolls.at(-1)!;
    expect(impact.save!.total).toBe(die.total);
    expect(impact.incoming).toBe(die.total >= cast.review!.dc ? 0 : 11);
    expect(receipt.result!.shieldTargets).toBeUndefined();
    expect(t.guard.actor.data.spellSlots).toMatchObject({ level3: { current: 2 } });
  });

  it("keeps an obscured or fully covered spell pending until the GM adjudicates it", async () => {
    const t = await table();
    t.scene.walls = [{ id: "veil", kind: "wall", x1: 200, y1: 0, x2: 200, y2: 700, blocksVision: true, blocksMovement: false }];
    const cast = await t.start(gm, assign(t, "sacred-flame", 0, [t.guard.token, 1]));
    expect(cast.review).toMatchObject({ blocked: true, obscured: true, targets: [{ visible: false }] });
    expect((await t.post(gm, roll(cast, {}, true))).statusCode).toBe(400);
    const receipt = await t.success(gm, roll(cast, {
      allowPosition: true, note: "Rule solid cover at this angle", targets: [{ actorId: "guard", cover: "total" }],
    }, true));
    expect(receipt.result?.impacts).toEqual([]);
    expect(health(t.guard.actor)).toBe(40);
  });

  it("checks touch range, requires one assignment and revalidates player access before applying", async () => {
    const t = await table();
    t.caster.data.class = "Cleric";
    const aim = assign(t, "inflict-wounds", 3, [t.guard.token, 1]);
    const send = (assignments: typeof aim.assignments) => t.post(player, { action: "aim", aim: { ...aim, assignments } });
    const duplicate = await send([aim.assignments[0]!, aim.assignments[0]!]);
    expect(duplicate.statusCode, duplicate.body).toBe(400);
    const far = await t.start(player, aim);
    expect(far.review).toMatchObject({ range: 5, ability: "constitution", formula: "2d10+2d10" });
    expect((await t.post(gm, roll(far))).statusCode).toBe(400);
    await t.success(player, { ...version(far), action: "cancel" });
    t.guard.token.x = t.origin.x + t.origin.width;
    const cast = await t.start(player, { ...aim, point: tokenCenter(t.guard.token) });
    expect(cast.review!.distance).toBe(5);
    await t.success(gm, roll(cast));
    const prepared = await t.pending();
    t.guard.token.hidden = true;
    expect((await t.post(gm, apply(prepared))).statusCode).toBe(409);
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 2 } });
    expect(health(t.guard.actor)).toBe(40);
    await t.success(player, { ...version(prepared), action: "cancel" });
    // The schema rejects an empty allocation even before the route runs.
    expect((await send([])).statusCode).toBe(400);
  });

  it("makes a Plant automatically fail Blight", async () => {
    const t = await table();
    t.guard.token.x = 250;
    t.guard.actor.data.creatureType = "Plant";
    const cast = await t.start(player, assign(t, "blight", 4, [t.guard.token, 1]));
    expect(cast.review!.targets[0]!.automaticFailure).toBe(true);
    const receipt = await t.success(gm, roll(cast, { damage: 13, note: "Table roll" }, true));
    expect(receipt.result?.impacts).toMatchObject([{ damage: 13, save: { automatic: true, passed: false } }]);
    expect(t.state.rolls).toHaveLength(0);
  });
});

describe("directed spell adjudication", () => {
  it("accepts only a current visible token once per actor and accounts for every dart", async () => {
    const t = await table();
    const aim = assign(t, "magic-missile", 3, [t.guard.token, 5]);
    const stealth = { tokenId: t.hidden.token.id, expectedUpdatedAt: t.hidden.token.updatedAt, count: 1 };
    const send = (assignments: typeof aim.assignments) => t.post(player, { action: "aim", aim: { ...aim, assignments } });
    const first = aim.assignments[0]!;
    const four = { ...first, count: 4 };
    expect((await send([four])).statusCode).toBe(400);
    const secret = await send([four, stealth]);
    expect(secret.statusCode).toBe(409);
    expect(secret.body).not.toContain(t.hidden.actor.id);
    expect((await send([four, { ...stealth, tokenId: "missing" }])).json().error).toEqual(secret.json().error);
    expect((await send([four, { ...first, count: 1 }])).statusCode).toBe(409);
    expect((await send([{ ...first, expectedUpdatedAt: "2022-03-12T01:02:03.000Z" }])).statusCode).toBe(409);
    expect((await t.post(player, { action: "aim", aim: { ...t.aim(3), assignments: [first] } })).statusCode).toBe(400);
    const active = await t.start(player, aim);
    t.guard.token.updatedAt = "2028-01-01T01:01:01.002Z";
    expect((await t.post(gm, roll(active, {}, true))).statusCode).toBe(409);
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 2 } });
  });

  it("pauses a fast cast for private Shield responses even against an unseen caster, then commits once", async () => {
    const t = await table();
    const defender = t.actor("ward", 200, {}, peer);
    t.origin.hidden = true;
    t.learn(defender.actor, "shield");
    const tracker = t.initiative();
    const aim = assign(t, "magic-missile", 3, [defender.token, 3], [t.guard.token, 2]);
    const first = await t.start(gm, aim);
    expect((await t.post(gm, { ...version(first), action: "invite", reaction: "shield", actorIds: ["ward"] })).statusCode).toBe(409);
    const pause = await t.success(gm, roll(first, {}, true));
    expect(pause.status).toBe("rolled");
    const rolled = await t.pending();
    expect(rolled.review?.result).toMatchObject({
      shieldTargets: ["ward"],
      strikes: [
        { actorId: "ward", count: 3, outcome: "hit", damageFormula: "3d4+3" },
        { actorId: "guard", count: 2, outcome: "hit", damageFormula: "2d4+2" },
      ],
    });
    const guardHit = rolled.review!.result!.impacts[1]!;
    expect((await t.post(gm, apply(rolled))).statusCode).toBe(400);
    await t.success(gm, { ...version(rolled), action: "invite", reaction: "shield", actorIds: ["ward"] });
    expect((await t.snapshot(third)).areaSpells).toEqual([]);
    const invitation = await t.pending(peer);
    expect(invitation.offers).toEqual([{ reaction: "shield", actorId: "ward", slots: [3, 4], invited: true, invitedAt: invitation.updatedAt }]);
    expect(JSON.stringify(invitation)).not.toMatch(/magic missile|guard|caster|targets|review|actorId.*piece|damage|shieldTargets/i);
    const shield = { action: "react", reaction: "shield", ...version(invitation), actorId: "ward", choice: 3 };
    expect((await t.post(peer, { ...shield, reaction: undefined })).statusCode).toBe(403);
    expect((await t.post(third, shield)).statusCode).toBe(404);
    await t.success(peer, shield);
    const answer = await t.pending();
    expect((await t.post(gm, roll(answer, { shields: [{ actorId: "ward", slot: 4 }] }))).statusCode).toBe(400);
    await t.success(gm, roll(answer, { shields: [{ actorId: "ward", slot: 3 }] }));
    const review = await t.pending();
    expect(review.review!.result!.impacts).toEqual([guardHit]);
    expect(review.review!.result!.strikes![0]!.outcome).toBe("shielded");
    expect(dnd5eSrdShieldActive(defender.actor, tracker)).toBe(false);
    const command = apply(review);
    const applied = await t.success(gm, command, "defend-once");
    expect(await t.success(gm, command, "defend-once")).toEqual(applied);
    expect(health(defender.actor)).toBe(40);
    expect(health(t.guard.actor)).toBe(40 - guardHit.damage + guardHit.absorbed);
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    expect(defender.actor.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    expect(dnd5eSrdShieldActive(defender.actor, tracker)).toBe(true);
    expect((await t.snapshot(peer)).chat.at(-1)?.body).toMatch(/Shield.*Reaction spent.*\+5 AC/);
    expect(t.state.rolls).toHaveLength(1);
  });

  it("rolls rays separately, including a critical, an automatic miss, defenses and an independent concentration check", async () => {
    const t = await table();
    const focus = { rollId: "focus", sourceActorId: "guard", targetActorIds: [], startedAt: t.guard.actor.updatedAt };
    t.guard.actor.data.rulesEngine = { concentration: focus };
    t.initiative();
    const cast = await t.start(player, assign(t, "scorching-ray", 3, [t.guard.token, 3], [t.protectedTarget.token, 1]));
    const target = { actorId: "guard", strikes: [
      { index: 1, natural: 20, total: 1, concentration: "success" as const },
      { index: 2, natural: 1, total: 99 },
      { index: 3, natural: 13, total: 25, damage: 10, concentration: "failure" as const },
    ] };
    const immune = { actorId: "immune", strikes: [{ index: 1, natural: 16, total: 22 }] };
    expect((await t.post(gm, roll(cast, { targets: [target] }))).statusCode).toBe(400);
    const result = await t.success(gm, roll(cast, { targets: [target, immune], note: "Table dice" }, true));
    expect(result.result?.strikes).toMatchObject([
      { outcome: "critical-hit", damageFormula: "4d6", total: 1, natural: 20 }, { outcome: "miss", natural: 1 },
      { outcome: "hit" }, { outcome: "hit", damageFormula: "2d6" },
    ]);
    expect(result.result?.impacts).toMatchObject([
      { actorId: "guard", strikeIndex: 1, defense: "resistance", absorbed: 2, concentration: { passed: true } },
      { actorId: "guard", strikeIndex: 3, defense: "resistance", damage: 5, concentration: { passed: false } },
      { actorId: "immune", defense: "immunity", damage: 0 },
    ]);
    expect(t.guard.actor.data.rulesEngine).not.toHaveProperty("concentration");
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    expect((await t.snapshot(player)).chat.at(-1)?.body).toMatch(/Scorching Ray.*3 hits.*Action spent.*guard, immune/);
  });

  it("uses Shield from the first connecting ray, retains natural criticals and never charges again", async () => {
    const t = await table();
    t.learn(t.guard.actor, "shield");
    t.initiative();
    const cast = await t.start(player, assign(t, "scorching-ray", 3, [t.guard.token, 4]));
    const ac = cast.review!.targets[0]!.strike!.ac!;
    const targets = [{ actorId: "guard", strikes: [
      { index: 1, natural: 3, total: ac - 1 }, { index: 2, natural: 7, total: ac },
      { index: 3, natural: 20, total: ac + 2 }, { index: 4, natural: 10, total: ac + 3 },
    ] }];
    const rulings = { note: "Physical dice", targets };
    await t.success(gm, roll(cast, rulings));
    const rolled = await t.pending();
    expect(rolled.review!.result!.shieldTargets).toEqual(["guard"]);
    const critical = rolled.review!.result!.impacts[1]!;
    await t.success(gm, roll(rolled, { ...rulings, shields: [{ actorId: "guard", slot: 3 }] }));
    const result = await t.success(gm, apply(await t.pending()));
    expect(result.result?.strikes).toMatchObject([
      { outcome: "miss", ac }, { outcome: "shielded", ac: ac + 5 },
      { outcome: "critical-hit", ac: ac + 5 }, { outcome: "shielded", ac: ac + 5 },
    ]);
    expect(result.result?.impacts[0]?.damage).toBe(critical.damage);
    expect(t.guard.actor.data.spellSlots).toMatchObject({ level3: { current: 1 } });
  });

  it("retains the actual d20 and charge across repeated cover reviews", async () => {
    const t = await table();
    t.initiative();
    t.guard.actor.data.conditions = ["prone"];
    const cast = await t.start(player, assign(t, "fire-bolt", 0, [t.guard.token, 1]));
    expect(cast.review!.targets[0]?.strike?.formula).toContain("2d20kl1");
    await t.success(gm, roll(cast));
    const pending = await t.pending();
    const strike = pending.review!.result!.strikes![0]!;
    expect(strike.natural).toBeGreaterThan(0);
    await t.success(gm, roll(pending, { note: "Arrow slit", targets: [{ actorId: "guard", cover: "three-quarters" }] }));
    const review = await t.pending();
    expect(review.review!.result!.strikes![0]).toMatchObject({ total: strike.total, natural: strike.natural, ac: strike.ac! + 5 });
    await t.success(gm, apply(review));
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 2 } });
    expect((await t.snapshot(player)).chat.at(-1)?.body).toMatch(/Fire Bolt.*No spell slot spent.*Action spent/);
  });
});

describe("Evoker attack spells", () => {
  it("halves a missed cantrip before resistance, without prompting Shield or treating it as a hit", async () => {
    const t = await table();
    Object.assign(t.caster.data, { level: 10, subclass: "evoker" });
    t.learn(t.guard.actor, "shield");
    t.initiative();
    const cast = await t.start(player, assign(t, "fire-bolt", 0, [t.guard.token, 1]));
    expect(cast.review).toMatchObject({ formula: "2d10+4", potent: true });
    const targets = [{ actorId: "guard", strikes: [{ index: 1, total: 5, natural: 1, damage: 19 }] }];
    const receipt = await t.success(gm, roll(cast, { targets, note: "Table roll including modifier" }, true));
    expect(receipt.result).toMatchObject({
      strikes: [{ outcome: "miss" }], shieldTargets: [], impacts: [{ incoming: 9, damage: 4, absorbed: 2, hpAfter: 38 }],
    });
    expect(t.guard.actor.data.spellSlots).toMatchObject({ level3: { current: 2 } });
    expect((await t.snapshot(player)).chat.at(-1)?.body).toMatch(/0 hits in view.*Potent Cantrip/);
  });

  it("retains the original damage die when Shield changes an Evoker's hit into a miss", async () => {
    const t = await table();
    Object.assign(t.caster.data, { level: 10, subclass: "evoker" });
    t.learn(t.guard.actor, "shield");
    t.initiative();
    const cast = await t.start(player, assign(t, "fire-bolt", 0, [t.guard.token, 1]));
    const ac = cast.review!.targets[0]!.strike!.ac!;
    const ruling = { targets: [{ actorId: "guard", strikes: [{ index: 1, total: ac, natural: 10 }] }], note: "Table d20" };
    await t.success(gm, roll(cast, ruling));
    const rolled = await t.pending();
    const first = rolled.review!.result!.impacts[0]!.incoming;
    expect(first).toBeGreaterThanOrEqual(6);
    await t.success(gm, roll(rolled, { ...ruling, shields: [{ actorId: "guard", slot: 3 }] }));
    const applied = await t.success(gm, apply(await t.pending()));
    expect(applied.result).toMatchObject({
      strikes: [{ outcome: "shielded" }], impacts: [{ incoming: Math.floor(first / 2), damage: Math.floor(first / 4) }],
    });
    expect(t.state.rolls.filter(row => row.formula === "2d10+4")).toHaveLength(1);
  });

  it("adds the Wizard bonus to one damaging ray, even when Shield redirects the modifier to a critical", async () => {
    const t = await table();
    Object.assign(t.caster.data, { level: 10, subclass: "evoker" });
    t.learn(t.guard.actor, "shield");
    t.initiative();
    const cast = await t.start(player, assign(t, "scorching-ray", 3, [t.guard.token, 4]));
    expect(cast.review).toMatchObject({ formula: "2d6", empoweredBonus: 4 });
    const ac = cast.review!.targets[0]!.strike!.ac!;
    const targets = [{ actorId: "guard", strikes: [
      { index: 1, natural: 1, total: 5 }, { index: 2, natural: 10, total: ac },
      { index: 3, natural: 20, total: ac + 10 }, { index: 4, natural: 19, total: ac + 10 },
    ] }];
    await t.success(gm, roll(cast, { note: "Table dice", targets }));
    const rolled = await t.pending();
    const first = rolled.review!.result!;
    expect(first.strikes?.map(row => row.damageFormula)).toEqual([undefined, "2d6+4", "4d6", "2d6"]);
    await t.success(gm, roll(rolled, { note: "Table dice", targets, shields: [{ actorId: "guard", slot: 3 }] }));
    const result = (await t.success(gm, apply(await t.pending()))).result!;
    expect(result.strikes?.map(row => row.damageFormula)).toEqual([undefined, undefined, "4d6+4", "2d6"]);
    expect(result.impacts[0]!.incoming).toBe(first.impacts[1]!.incoming + 4);
    expect(result.impacts[1]!.incoming).toBe(first.impacts[2]!.incoming);
  });

  it("adds one bonus to the first damage roll of a split Magic Missile", async () => {
    const t = await table();
    Object.assign(t.caster.data, { level: 10, subclass: "evoker" });
    const cast = await t.start(player, assign(t, "magic-missile", 3, [t.guard.token, 2], [t.protectedTarget.token, 3]));
    const receipt = await t.success(gm, roll(cast, {}, true));
    expect(receipt.result?.strikes?.map(row => row.damageFormula)).toEqual(["2d4+2+4", "3d4+3"]);
    const raw = t.state.rolls.find(row => row.formula === "2d4+2")!;
    expect(receipt.result?.impacts[0]?.incoming).toBe(raw.total + 4);
  });
});

describe("dart rulings", () => {
  it("uses the caster's actual sight, the active brooch and a separate outcome per dart on request", async () => {
    const t = await table();
    const brooch = t.learn(t.guard.actor, "brooch-of-shielding");
    brooch.type = "equipment";
    brooch.data.equipped = true;
    t.guard.actor.data.rulesEngine = { attunedItemIds: [brooch.id] };
    t.scene.walls = [{ id: "veil", kind: "wall", x1: 200, y1: 0, x2: 200, y2: 700, blocksVision: true, blocksMovement: false }];
    const cast = await t.start(gm, assign(t, "magic-missile", 3, [t.guard.token, 3], [t.protectedTarget.token, 2]));
    expect(cast.review).toMatchObject({ blocked: true, obscured: true });
    expect((await t.post(gm, roll(cast))).statusCode).toBe(400);
    const rulings = { allowPosition: true, separateDarts: true, note: "See through the curtain" };
    await t.success(gm, roll(cast, rulings));
    const rolled = await t.pending();
    expect(rolled.review!.result!.strikes?.map(row => row.outcome)).toEqual(["immune", "immune", "immune", "hit", "hit"]);
    expect(rolled.review!.result!.impacts).toHaveLength(2);
    expect((await t.post(gm, roll(rolled, { ...rulings, separateDarts: false }))).statusCode).toBe(400);
    await t.success(gm, apply(rolled));
    expect(health(t.guard.actor)).toBe(40);
    expect(health(t.protectedTarget.actor)).toBeLessThan(40);
  });

  it("never offers a second reaction after Counterspell and does not spend on a failed player approval", async () => {
    const t = await table();
    const { actor, token } = t.actor("defender", 250, {}, peer);
    t.learn(actor, "shield");
    t.learn(actor, "counterspell");
    t.initiative();
    const cast = await t.start(player, assign(t, "magic-missile", 3, [token, 5]));
    await t.success(gm, { ...version(cast), action: "invite", actorIds: [actor.id] });
    await t.success(peer, { ...version(await t.pending(peer)), action: "react", actorId: actor.id, choice: 3 });
    const rulings = { counters: [{ actorId: actor.id, slot: 3, save: "success" as const }], note: "Table save" };
    const rolled = await t.success(gm, roll(await t.pending(), rulings));
    expect(rolled.status).toBe("rolled");
    const preview = await t.pending();
    expect(preview.review?.result?.shieldTargets).toEqual([]);
    expect((await t.post(gm, { ...version(preview), action: "invite", reaction: "shield", actorIds: [actor.id] })).statusCode).toBe(409);
    expect(actor.data.spellSlots).toMatchObject({ level3: { current: 2 } });
    const applied = await t.success(gm, apply(preview));
    expect(applied.result?.attempts).toHaveLength(1);
    expect(actor.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    expect(health(actor)).toBeLessThan(40);
  });
});

it("checks the actual target distance before upgrading a hit against a paralyzed creature", async () => {
  const t = await table();
  t.guard.actor.data.conditions = ["paralyzed"];
  t.guard.token.x = 100;
  const action = await t.start(player, assign(t, "chill-touch", 0, [t.guard.token, 1]));
  const receipt = await t.success(gm, roll(action, {
    note: "Physical d20", targets: [{ actorId: "guard", strikes: [{ index: 1, total: 18, natural: 11 }] }],
  }, true));
  expect(receipt.result?.strikes).toMatchObject([{ outcome: "critical-hit", damageFormula: "4d10" }]);
});
