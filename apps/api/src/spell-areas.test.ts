import { randomUUID } from "node:crypto";
import type { AreaSpellAim, CombatZoneReceipt, DndRulesMutationUndoDescriptor } from "@open-tabletop/api-contracts";
import type { Actor, Token } from "@open-tabletop/core";
import { dnd5eBlocks, dnd5eSrdActorConditions, endDnd5eSrdConcentration, resolveDnd5eSrdAction, withDnd5eSpellCondition } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { campaign, gm, health, peer, player, roll, table } from "./fixtures/area-spells.js";
import { systemActionFormula } from "./system-catalog.js";

const headers = (user = gm) => ({ "x-user-id": user, "idempotency-key": randomUUID() });
const conditions = (actor: Actor) => dnd5eSrdActorConditions(actor).map(row => row.id);
const effects = (actor: Actor) => ((actor.data.rulesEngine as { activeEffects?: Array<Record<string, unknown>> } | undefined)?.activeEffects ?? []);

/** The caster acts first, then the guard. Both stand in one row of an open map. */
async function fight(className = "Wizard") {
  const t = await table();
  const { state, scene, caster, origin, guard, app } = t;
  caster.data.class = className;
  caster.data.spellSlots = Object.fromEntries([1, 2, 3, 4, 5].map(level => ["level" + level, { current: 2, max: 2, recovery: "long" }]));
  caster.data.level = 9;
  guard.token.disposition = "hostile";
  origin.disposition = "friendly";
  const tracker = t.initiative();
  const member = (id: string) => tracker.combatants.find(row => row.tokenId === id)!;
  tracker.combatants = [member(origin.id), member(guard.token.id)];
  const combat = () => state.combats.find(row => row.id === tracker.id)!;
  const zone = () => state.combatZones[0]!;
  const cast = async (spellId: string, aim: Partial<AreaSpellAim> = {}, user = player) => {
    const item = state.items.find(row => row.actorId === caster.id && row.data.compendiumId === spellId) ?? t.learn(caster, spellId);
    return t.success(user, { action: "aim", aim: { ...t.aim(item.data.level as number, item), ...aim } });
  };
  const advance = async () => {
    const current = combat();
    const turnIndex = (current.turnIndex + 1) % current.combatants.length;
    const response = await app.inject({ method: "PATCH", url: "/api/v1/combats/" + current.id, headers: headers(),
      payload: { turnIndex, round: current.round + Number(turnIndex === 0), expectedUpdatedAt: current.updatedAt } });
    expect(response.statusCode, response.body.slice(0, 400)).toBe(200);
  };
  const walk = async (token: Token, x: number, y = token.y, user = gm) => {
    const response = await app.inject({ method: "PATCH", url: "/api/v1/tokens/" + token.id, headers: headers(user), payload: { x, y, expectedUpdatedAt: token.updatedAt } });
    expect(response.statusCode, response.body.slice(0, 400)).toBe(200);
  };
  const undo = ({ mutationId, ...payload }: DndRulesMutationUndoDescriptor, user = gm) => app.inject({
    method: "POST", url: campaign + "/dnd/rules-mutations/" + mutationId + "/undo", headers: headers(user), payload,
  });
  const area = async (body: object, status = 200) => {
    const response = await app.inject({ method: "POST", url: campaign + "/combat-zones", headers: headers(), payload: {
      expectedUserId: gm, id: zone().id, expectedUpdatedAt: zone().updatedAt,
      expectedCombatUpdatedAt: combat().updatedAt, expectedSceneUpdatedAt: scene.updatedAt, ...body,
    } });
    expect(response.statusCode, response.body.slice(0, 400)).toBe(status);
    return response.json() as CombatZoneReceipt;
  };
  const settle = async (rulings: object) => {
    const triggerId = zone().pending[0]!.id;
    await area({ action: "review", triggerId, rulings });
    return area({ action: "apply", triggerId });
  };
  const endConcentration = async () => {
    const url = "/api/v1/actors/" + caster.id + "/concentration/end";
    const preview = await app.inject({ method: "POST", url, headers: headers(), payload: { prepare: true } });
    expect(preview.statusCode, preview.body.slice(0, 200)).toBe(200);
    const { preparedPreviewKey, revisions } = preview.json().preparation;
    const end = await app.inject({ method: "POST", url, headers: headers(), payload: {
      preparedPreviewKey, expectedActorUpdatedAt: revisions.actorUpdatedAt, expectedCombatUpdatedAt: revisions.combatUpdatedAt,
    } });
    expect(end.statusCode, end.body.slice(0, 200)).toBe(200);
    return end.json() as { undo: DndRulesMutationUndoDescriptor };
  };
  const strike = async (spellId: string, ruling: object = { natural: 15, total: 25, damage: 4 }) => {
    const { token } = guard;
    const targets = [{ tokenId: token.id, count: 1, expectedUpdatedAt: token.updatedAt }];
    await cast(spellId, { point: { x: token.x + 25, y: token.y + 25 }, assignments: targets });
    return t.success(gm, roll(await t.pending(), { note: "Table dice", targets: [{ actorId: "guard", strikes: [{ index: 1, ...ruling }] }] }, true));
  };
  return { ...t, combat, zone, cast, advance, walk, undo, area, settle, endConcentration, strike };
}

describe("what a hit leaves behind", () => {
  it("slows a Ray of Frost target until the caster's next turn, and not on a miss", async () => {
    const t = await fight();
    await t.strike("ray-of-frost", { natural: 2, total: 5 });
    expect(effects(t.guard.actor)).toEqual([]);
    await t.advance(); await t.advance();
    const hit = await t.strike("ray-of-frost");
    expect(hit.result?.impacts[0]?.note).toBe("-10 ft speed until the start of the caster’s next turn");
    expect(effects(t.guard.actor)).toMatchObject([{ boostSpellId: "ray-of-frost", expiresAtRound: 4 }]);
    await t.advance();
    expect(effects(t.guard.actor)).toHaveLength(1);
    await t.advance();
    expect(effects(t.guard.actor)).toEqual([]);
  });

  it("poisons with Ray of Sickness through the caster's next turn, and undoes it with the damage", async () => {
    const t = await fight();
    const first = await t.strike("ray-of-sickness");
    expect(conditions(t.guard.actor)).toContain("poisoned");
    expect(t.combat().combatants[1]!.conditions).toContain("poisoned");
    expect((await t.undo(first.undo!)).statusCode).toBe(200);
    expect(conditions(t.guard.actor)).toEqual([]);
    expect(t.combat().combatants[1]!.conditions ?? []).toEqual([]);
    await t.strike("ray-of-sickness");
    for (let i = 0; i < 2; i++) await t.advance();
    expect(conditions(t.guard.actor)).toContain("poisoned");
    await t.advance();
    expect(conditions(t.guard.actor)).toEqual([]);
    expect(t.combat().combatants[1]!.conditions ?? []).toEqual([]);
  });

  it("gives one attack Advantage after Guiding Bolt", async () => {
    const t = await fight("Cleric");
    await t.strike("guiding-bolt");
    await t.advance(); await t.advance();
    const { token } = t.guard;
    await t.cast("ray-of-frost", { point: { x: token.x + 25, y: token.y + 25 }, assignments: [{ tokenId: token.id, count: 1, expectedUpdatedAt: token.updatedAt }] });
    const review = await t.pending();
    expect(review.review?.targets[0]?.strike?.formula).toMatch(/^2d20kh1/);
    await t.success(gm, roll(review, { note: "Miss", targets: [{ actorId: "guard", strikes: [{ index: 1, natural: 2, total: 4 }] }] }, true));
    expect(effects(t.guard.actor)).toEqual([]);
  });

  it("gives Guiding Bolt's Advantage back when the attack that used it is undone", async () => {
    const t = await fight("Cleric");
    await t.strike("guiding-bolt");
    await t.advance(); await t.advance();
    const lit = effects(t.guard.actor);
    expect(lit).toMatchObject([{ boostSpellId: "guiding-bolt" }]);
    const { id } = t.learn(t.caster, "ray-of-frost");
    // The player may not edit the guard. Their attack still spends the light, and their undo returns it.
    const rolls = campaign + "/systems/dnd-5e-srd/actors/" + t.caster.id + "/roll";
    const send = async (payload: object, key: string = randomUUID()) => {
      const response = await t.app.inject({ method: "POST", url: rolls, headers: { "x-user-id": player, "idempotency-key": key }, payload });
      expect(response.statusCode, response.body.slice(0, 400)).toBe(200);
      return response.json();
    };
    const key = randomUUID();
    await send({ rollId: "spell-" + id + "-attack", targetActorIds: ["guard"], commit: false, prepare: true, consumeResources: true }, key);
    const done = await send({ preparedPreviewKey: key, expectedUpdatedAt: t.caster.updatedAt });
    expect(effects(t.guard.actor)).toEqual([]);
    expect(done.undo).toBeTruthy();
    const undone = await t.undo(done.undo, player);
    expect(undone.statusCode, undone.body.slice(0, 400)).toBe(200);
    expect(effects(t.guard.actor)).toEqual(lit);
    expect(undone.body).not.toContain("guiding-bolt");
  });

  it("stops healing after Chill Touch and marks Shocking Grasp and Starry Wisp on the sheet", async () => {
    const t = await fight();
    t.guard.token.x = 100;
    await t.strike("chill-touch", { natural: 15, total: 25, damage: 10 });
    const target = t.guard.actor;
    expect(health(target)).toBe(32);
    expect(dnd5eBlocks(target, "noHealing")).toBe("Chill Touch");
    const cure = t.learn(t.caster, "cure-wounds");
    const heal = resolveDnd5eSrdAction({ actor: t.caster, items: [cure], now: new Date().toISOString(),
      roll: { id: "spell-" + cure.id + "-healing", label: "Cure Wounds", formula: "8", metadata: { effectType: "healing", action: "action" } },
      targets: [{ actor: target }], options: { commit: true, applyEffect: true, effectTotal: 8 } as never });
    expect(heal.effects.filter(row => row.type === "healing").every(row => !row.amount)).toBe(true);
    await t.advance(); await t.advance();
    await t.strike("shocking-grasp");
    expect(dnd5eBlocks(target, "noOpportunityAttacks")).toBe("Shocking Grasp");
    await t.advance();
    expect(dnd5eBlocks(target, "noOpportunityAttacks")).toBeUndefined();
    await t.advance();
    await t.strike("starry-wisp");
    expect(dnd5eBlocks(target, "noInvisibility")).toBe("Starry Wisp");
  });
});

describe("moving pieces with a spell", () => {
  it("lets a player step through the mist at once, and only onto a free square in range", async () => {
    const t = await fight();
    for (const point of [{ x: 525, y: 325 }, { x: 75, y: 325 }]) {
      const item = t.state.items.find(row => row.data.compendiumId === "misty-step") ?? t.learn(t.caster, "misty-step");
      expect((await t.post(player, { action: "aim", aim: { ...t.aim(2, item), point } })).statusCode).toBe(400);
    }
    t.guard.token.x = 200;
    expect((await t.post(player, { action: "aim", aim: { ...t.aim(2, t.state.items.at(-1)), point: { x: 230, y: 330 } } })).statusCode).toBe(400);
    const receipt = await t.cast("misty-step", { point: { x: 290, y: 410 } });
    expect(receipt.status).toBe("applied");
    expect({ x: t.origin.x, y: t.origin.y }).toEqual({ x: 250, y: 400 });
    expect(t.caster.data.spellSlots).toMatchObject({ level2: { current: 1 } });
    expect((await t.snapshot(player)).areaSpells).toEqual([]);
    expect((await t.undo(receipt.undo!, player)).statusCode).toBe(200);
    expect({ x: t.origin.x, y: t.origin.y }).toEqual({ x: 50, y: 300 });
    expect(t.caster.data.spellSlots).toMatchObject({ level2: { current: 2 } });
  });

  it("refuses to drag back a piece that has walked on, and refuses a stranger", async () => {
    const t = await fight();
    const item = t.learn(t.caster, "misty-step");
    expect((await t.post(peer, { action: "aim", aim: { ...t.aim(2, item), point: { x: 175, y: 325 } } })).statusCode).toBe(403);
    const receipt = await t.cast("misty-step", { point: { x: 175, y: 325 } });
    await t.walk(t.origin, 300);
    expect((await t.undo(receipt.undo!)).statusCode).toBe(409);
    expect(t.origin.x).toBe(300);
    expect(t.caster.data.spellSlots).toMatchObject({ level2: { current: 1 } });
  });

  it("won't teleport a piece its player may not move", async () => {
    const t = await fight();
    const item = t.learn(t.caster, "misty-step");
    const step = (user: string) => t.post(user, { action: "aim", aim: { ...t.aim(2, item), point: { x: 175, y: 325 } } });
    t.origin.locked = true;
    expect((await step(player)).statusCode).toBe(403);
    t.origin.locked = false;
    t.origin.layer = "gm";
    expect((await step(player)).statusCode).toBe(403);
    t.origin.layer = "player";
    expect(t.origin.x).toBe(50);
    expect(t.caster.data.spellSlots).toMatchObject({ level2: { current: 2 } });
    t.origin.locked = true;
    expect((await step(gm)).statusCode).toBe(200);
    expect(t.origin.x).toBe(150);
  });

  it("still waits for the GM when someone could Counterspell", async () => {
    const t = await fight();
    t.guard.token.x = 200;
    t.learn(t.guard.actor, "counterspell");
    expect((await t.cast("misty-step", { point: { x: 75, y: 475 } })).status).toBe("aimed");
    expect(t.origin.y).toBe(300);
    const receipt = await t.success(gm, roll(await t.pending(), { note: "They let it go" }, true));
    expect(receipt.status).toBe("applied");
    expect(t.origin.y).toBe(450);
  });
});

describe("areas that stay on the map", () => {
  it("puts up a web, asks at the start of a turn, holds the creature and lets go with the caster's focus", async () => {
    const t = await fight();
    const receipt = await t.cast("web", { point: { x: 500, y: 300 } });
    expect(receipt).toMatchObject({ status: "applied", result: { impacts: [] } });
    expect(t.zone()).toMatchObject({ spell: { id: "web" }, ability: "dexterity", formula: "0", condition: "restrained", pending: [] });
    expect((await t.snapshot(peer)).combatZones).toEqual([{ id: t.zone().id, sceneId: t.scene.id, point: { x: 500, y: 300 }, spell: { id: "web" } }]);
    await t.advance();
    expect(t.zone().pending).toMatchObject([{ cause: "start", targets: [{ actorId: "guard" }] }]);
    const applied = await t.settle({ note: "Table save", targets: [{ actorId: "guard", save: "failure" }] });
    expect(applied.result?.impacts[0]).toMatchObject({ damage: 0, condition: "restrained", note: expect.stringContaining("Athletics") });
    expect(health(t.guard.actor)).toBe(40);
    expect(conditions(t.guard.actor)).toContain("restrained");
    // Held creatures aren't asked again.
    await t.advance(); await t.advance();
    expect(t.zone().pending).toEqual([]);
    const end = await t.endConcentration();
    expect(conditions(t.guard.actor)).toEqual([]);
    expect((await t.snapshot(peer)).combatZones).toEqual([]);
    expect((await t.undo(end.undo)).statusCode).toBe(200);
    expect(conditions(t.guard.actor)).toContain("restrained");
    expect((await t.snapshot(peer)).combatZones).toHaveLength(1);
  });

  it("asks for a save in a second caster's web, so the first one ending frees nobody", async () => {
    const t = await fight();
    await t.cast("web", { point: { x: 500, y: 300 } });
    const other = { rollId: "spell-other-effect", spellId: "web", name: "Web", casterId: "other", startedAt: "2026-01-01T00:00:00.000Z" };
    t.guard.actor.data = withDnd5eSpellCondition(t.guard.actor, other, "restrained", [], other.startedAt).data;
    await t.advance();
    expect(t.zone().pending).toMatchObject([{ cause: "start", targets: [{ actorId: "guard" }] }]);
    await t.settle({ note: "Table save", targets: [{ actorId: "guard", save: "failure" }] });
    expect(effects(t.guard.actor)).toMatchObject([{ ownedConditionIds: ["restrained"] }, { ownedConditionIds: ["restrained"] }]);
    await t.advance(); await t.advance();
    expect(t.zone().pending).toEqual([]);
  });

  it("withdraws the save when the push that asked for it is undone", async () => {
    const t = await fight();
    t.guard.token.x = 100;
    await t.cast("web", { point: { x: 250, y: 300 } });
    await t.advance(); await t.advance();
    const spell = t.learn(t.caster, "thunderwave");
    await t.success(player, { action: "aim", aim: { ...t.aim(1, spell), point: { x: 125, y: 325 } } });
    const receipt = await t.success(gm, roll(await t.pending(), { note: "Table dice", damage: 6, targets: [{ actorId: "guard", save: "failure" }] }, true));
    expect(t.guard.token.x).toBe(200);
    expect(t.zone()).toMatchObject({ pending: [{ cause: "entry", targets: [{ actorId: "guard" }] }], seen: [{ actorId: "guard" }] });
    expect((await t.undo(receipt.undo!)).statusCode).toBe(200);
    expect(t.guard.token.x).toBe(100);
    expect(t.zone()).toMatchObject({ pending: [], seen: [] });
  });

  it("slows planned moves through a web and accepts only the slower price", async () => {
    const t = await fight();
    const { movementRange, zoneTerrain } = await import("@open-tabletop/core");
    await t.cast("web", { point: { x: 500, y: 300 } });
    const { token } = t.guard;
    token.x = 350;
    const plan = { budget: 60, dash: false, via: [] };
    const terrain = zoneTerrain(t.scene, (await t.snapshot()).combatZones);
    const move = (scene: typeof t.scene) => {
      const route = movementRange(scene, token, plan).routeTo({ x: 525, y: 325 })!;
      return { cost: route.cost, payload: { expectedSceneUpdatedAt: t.scene.updatedAt,
        changes: [{ tokenId: token.id, x: 500, y: 300, expectedUpdatedAt: token.updatedAt }],
        movementPlan: { ...plan, cost: route.cost, route: route.points, reviewedReactions: [] } } };
    };
    const quick = move(t.scene), slow = move({ ...t.scene, difficultTerrain: terrain });
    expect([quick.cost, slow.cost]).toEqual([15, 27.5]);
    const send = (payload: object) => t.app.inject({ method: "POST", url: "/api/v1/scenes/" + t.scene.id + "/tokens/move", headers: headers(), payload });
    expect((await send(quick.payload)).statusCode).toBe(400);
    const moved = await send(slow.payload);
    expect(moved.statusCode, moved.body).toBe(200);
    expect(t.zone().pending).toMatchObject([{ cause: "entry", targets: [{ actorId: "guard" }] }]);
  });

  it("holds with Entangle on the cast itself and spares its caster", async () => {
    const t = await fight("Druid");
    await t.cast("entangle", { point: { x: 100, y: 350 } }, gm);
    t.guard.token.x = 100;
    await t.success(gm, { action: "cancel", id: (await t.pending()).id, expectedUpdatedAt: (await t.pending()).updatedAt });
    await t.cast("entangle", { point: { x: 100, y: 350 } }, gm);
    const pending = await t.pending();
    expect(pending.review?.targets.map(row => row.actorId)).toEqual(["guard"]);
    const receipt = await t.success(gm, roll(pending, { note: "Table save", targets: [{ actorId: "guard", save: "failure" }] }, true));
    expect(receipt.result?.impacts[0]).toMatchObject({ condition: "restrained", damage: 0 });
    expect(conditions(t.guard.actor)).toEqual(["restrained"]);
    await t.advance(); await t.advance();
    expect(t.zone().pending).toEqual([]);
    expect((await t.undo(receipt.undo!)).statusCode).toBe(409); // Turns have passed.
    await t.endConcentration();
    expect(conditions(t.guard.actor)).toEqual([]);
  });

  it("keeps a creature held until the last of two Entangles ends", async () => {
    const cast = (casterId: string) => ({ spellId: "entangle", name: "Entangle", rollId: "spell-" + casterId + "-damage", casterId, startedAt: "2026-01-01T00:00:00.000Z" });
    const t = await fight("Druid");
    const now = new Date().toISOString();
    const hold = (casterId: string) => {
      const held = withDnd5eSpellCondition(t.guard.actor, cast(casterId), "restrained", [], now);
      t.guard.actor.data = held.data;
      return held.added;
    };
    expect([hold("one"), hold("two")]).toEqual([true, false]);
    const release = (casterId: string) => {
      const { rollId, startedAt } = cast(casterId);
      const source = { ...t.caster, id: casterId, data: { rulesEngine: { concentration: { rollId, startedAt, sourceActorId: casterId, targetActorIds: ["guard"] } } } };
      const ended = endDnd5eSrdConcentration([source, t.guard.actor], casterId);
      const update = ended.actorUpdates.find(row => row.actorId === "guard")!;
      t.guard.actor.data = update.after;
      return conditions(t.guard.actor);
    };
    expect(release("one")).toEqual(["restrained"]);
    expect(release("two")).toEqual([]);
  });

  it("knocks creatures over in Grease without needing concentration", async () => {
    const t = await fight();
    await t.cast("grease", { point: { x: 550, y: 350 } });
    const receipt = await t.success(gm, roll(await t.pending(), { note: "Table saves", targets: [
      { actorId: "guard", save: "failure" }, { actorId: "immune", save: "success" },
    ] }, true));
    expect(receipt.result?.impacts.find(row => row.actorId === "guard")).toMatchObject({ condition: "prone" });
    expect(conditions(t.guard.actor)).toEqual(["prone"]);
    expect(t.combat().combatants[1]!.conditions).toContain("prone");
    expect(t.caster.data.rulesEngine).not.toHaveProperty("concentration");
    await t.area({ action: "disarm" });
    expect(t.state.combatZones).toEqual([]);
  });

  it("asks again when a turn ends in Grease, even after a save on the way in", async () => {
    const t = await fight();
    for (const token of t.state.tokens) if (token.id !== t.origin.id && token.id !== t.guard.token.id) token.x = 1100;
    await t.cast("grease", { point: { x: 600, y: 350 } });
    await t.success(gm, roll(await t.pending(), { note: "Nobody inside" }, true));
    await t.advance();
    const causes = () => t.zone().pending.map(({ cause }) => cause);
    const [out, inside] = [t.guard.token.x, 600];
    const safe = { note: "Dice", targets: [{ actorId: "guard", save: "success" as const }] };
    await t.walk(t.guard.token, inside);
    expect(causes()).toEqual(["entry"]);
    await t.settle(safe);
    // Out and back in is another entry.
    await t.walk(t.guard.token, out);
    await t.walk(t.guard.token, inside);
    expect(causes()).toEqual(["entry"]);
    await t.settle(safe);
    await t.advance();
    expect(causes()).toEqual(["end"]);
    await t.settle({ note: "Dice", targets: [{ actorId: "guard", save: "failure" }] });
    expect(conditions(t.guard.actor)).toEqual(["prone"]);
  });

  it("carries Spirit Guardians along, spares friends and asks once per turn", async () => {
    const t = await fight("Cleric");
    t.protectedTarget.token.disposition = "friendly";
    t.protectedTarget.token.x = 150;
    t.hidden.token.x = 1000;
    const receipt = await t.cast("spirit-guardians", { point: { x: 75, y: 325 } });
    expect(receipt.status).toBe("applied");
    expect(t.zone()).toMatchObject({ formula: "3d8", damageType: "radiant", half: true, spell: { anchorTokenId: t.origin.id } });
    await t.walk(t.origin, 300); // Three whole squares between them: exactly out of reach.
    expect(t.zone().pending).toEqual([]);
    await t.walk(t.origin, 350);
    expect(t.zone().pending).toMatchObject([{ cause: "beam", targets: [{ actorId: "guard" }] }]);
    await t.walk(t.origin, 50);
    await t.walk(t.origin, 350);
    expect(t.zone().pending).toHaveLength(1);
    const applied = await t.settle({ damage: 13, note: "Dice", targets: [{ actorId: "guard", save: "success" }] });
    expect(applied.result?.impacts[0]).toMatchObject({ incoming: 6 });
    await t.advance();
    expect(t.zone().pending).toEqual([]);
    await t.advance();
    expect(t.zone().pending).toMatchObject([{ cause: "end", targets: [{ actorId: "guard" }] }]);
    t.origin.hidden = true;
    expect((await t.snapshot(peer)).combatZones).toEqual([]);
  });

  it("burns in and beside a Wall of Fire, without a save after it is up", async () => {
    const t = await fight();
    const item = t.learn(t.caster, "wall-of-fire");
    const bad = [{ morePoints: undefined }, { morePoints: [{ x: 1150, y: 200 }] }];
    for (const extra of bad) expect((await t.post(gm, { action: "aim", aim: { ...t.aim(4, item), point: { x: 400, y: 200 }, ...extra } })).statusCode).toBe(400);
    t.hidden.token.x = t.protectedTarget.token.x = 1100;
    await t.cast("wall-of-fire", { point: { x: 400, y: 250 }, morePoints: [{ x: 700, y: 250 }] }, gm);
    const pending = await t.pending();
    expect(pending.review?.targets).toEqual([]); // The guard stands beside it.
    await t.success(gm, roll(pending, {}, true));
    expect(t.zone()).toMatchObject({ ability: "automatic", formula: "5d8", spell: { id: "wall-of-fire", end: { x: 700, y: 250 } } });
    await t.advance(); await t.advance();
    expect(t.zone().pending).toMatchObject([{ cause: "end", targets: [{ actorId: "guard" }] }]);
    const burnt = await t.settle({ damage: 20, note: "Dice" });
    expect(burnt.result?.impacts[0]).toMatchObject({ actorId: "guard", incoming: 20, damage: 10 });
    expect(burnt.result?.impacts[0]?.save).toBeUndefined();
    // The other side of the wall stays cool.
    await t.advance();
    await t.walk(t.guard.token, 500, 150);
    await t.advance();
    expect(t.zone().pending).toEqual([]);
  });

  it("rolls Cloudkill away from its caster and catches whoever it reaches", async () => {
    const t = await fight();
    t.hidden.token.x = t.protectedTarget.token.x = 1100;
    t.guard.token.x = 650;
    await t.cast("cloudkill", { point: { x: 375, y: 325 } }, gm);
    expect((await t.pending()).review?.targets).toEqual([]);
    await t.success(gm, roll(await t.pending(), {}, true));
    await t.advance();
    expect(t.zone().point).toEqual({ x: 375, y: 325 });
    await t.advance();
    expect(t.zone().point).toEqual({ x: 475, y: 325 });
    expect(t.zone().pending).toMatchObject([{ cause: "beam", targets: [{ actorId: "guard" }] }]);
  });

  it("melts Ice Storm at the end of the caster's next turn", async () => {
    const t = await fight();
    await t.cast("ice-storm", { point: { x: 525, y: 325 } }, gm);
    await t.success(gm, roll(await t.pending(), {}, true));
    expect(t.zone().spell).toEqual({ id: "ice-storm" });
    await t.advance(); await t.advance();
    expect(t.state.combatZones).toHaveLength(1);
    await t.advance();
    expect(t.state.combatZones).toEqual([]);
  });

  it("needs initiative, the caster's turn and free concentration", async () => {
    const t = await fight();
    const web = t.learn(t.caster, "web");
    const attempt = () => t.post(player, { action: "aim", aim: { ...t.aim(2, web), point: { x: 500, y: 300 } } });
    t.combat().turnIndex = 1;
    expect((await attempt()).statusCode).toBe(400);
    t.combat().turnIndex = 0;
    t.combat().active = false;
    expect((await attempt()).json().message).toContain("Start initiative to keep Web");
    t.combat().active = true;
    expect((await attempt()).statusCode).toBe(200);
    expect((await attempt()).statusCode).toBe(400);
  });
});

describe("summoned pieces", () => {
  it("puts the caster's pack on the map, bites whoever it runs into and leaves with the spell", async () => {
    const t = await fight("Druid");
    t.hidden.token.x = t.protectedTarget.token.x = 1100;
    const receipt = await t.cast("conjure-animals", { point: { x: 250, y: 350 } });
    expect(receipt.status).toBe("applied");
    const id = t.zone().spell!.anchorTokenId!;
    const pack = () => t.state.tokens.find(row => row.id === id);
    expect(pack()).toMatchObject({ x: 200, y: 300, width: 100, height: 100, disposition: "friendly", ownerUserIds: [player] });
    await t.walk(pack()!, 350, 300, player);
    expect(t.zone().pending).toMatchObject([{ cause: "beam", targets: [{ actorId: "guard" }] }]);
    const refused = await t.app.inject({ method: "PATCH", url: "/api/v1/tokens/" + id, headers: headers(peer), payload: { x: 0, y: 0, expectedUpdatedAt: pack()!.updatedAt } });
    expect(refused.statusCode).toBe(403);
    const end = await t.endConcentration();
    expect(pack()).toBeUndefined();
    expect((await t.undo(end.undo)).statusCode).toBe(200);
    expect(pack()).toMatchObject({ x: 350 });
    expect((await t.snapshot()).combatZones).toHaveLength(1);
  });

  it("spends one slot on a Spiritual Weapon and takes the piece back with an undo", async () => {
    const t = await fight("Cleric");
    const receipt = await t.cast("spiritual-weapon", { point: { x: 425, y: 325 } });
    expect(t.caster.data.spellSlots).toMatchObject({ level2: { current: 1 } });
    const piece = t.state.tokens.at(-1)!;
    expect(piece).toMatchObject({ name: "Spiritual Weapon", x: 400, width: 50 });
    // The weapon and its caster's focus run out in the same round.
    const { source } = t.zone();
    expect(t.caster.data.rulesEngine).toMatchObject({ concentration: { durationRounds: 10, expiresAtRound: "expiresAtRound" in source && source.expiresAtRound } });
    const item = t.state.items.find(row => row.data.compendiumId === "spiritual-weapon")!;
    const now = new Date().toISOString();
    // A level 5 pick can't make a level 2 weapon hit harder.
    const damage = (spellSlotLevel?: number) => systemActionFormula(t.caster, [item], "spell-" + item.id + "-damage", { spellSlotLevel });
    expect(damage(5)).toBe(damage());
    expect(damage(5)).toMatch(/^1d8/);
    const attack = resolveDnd5eSrdAction({ actor: t.caster, items: [item], combat: t.combat(), now,
      roll: { id: "spell-" + item.id + "-attack", label: "Spiritual Weapon", formula: "1d20+7", metadata: { attackType: "spell", effectKind: "attack", action: "bonus" } },
      targets: [{ actor: t.guard.actor }], options: { commit: true, consumeResources: true } });
    expect(attack.blocked).toBeUndefined();
    expect(attack.action.kind).toBe("bonusAction");
    expect(attack.resourceConsumption).toEqual([]);
    expect((await t.undo(receipt.undo!)).statusCode).toBe(200);
    expect(t.state.tokens.some(row => row.id === piece.id)).toBe(false);
    expect(t.state.combatZones).toEqual([]);
  });

  it("keeps the level an upcast Spiritual Weapon was called up with", async () => {
    const t = await fight("Cleric");
    await t.cast("spiritual-weapon", { point: { x: 425, y: 325 }, slot: 4 });
    const item = t.state.items.find(row => row.data.compendiumId === "spiritual-weapon")!;
    expect(systemActionFormula(t.caster, [item], "spell-" + item.id + "-damage", {})).toMatch(/2d8$|1d8.*\+\s*2d8/);
  });

  it("bites only creatures its caster can see when the pack moves", async () => {
    const t = await fight("Druid");
    t.hidden.token.x = t.protectedTarget.token.x = 1100;
    await t.cast("conjure-animals", { point: { x: 250, y: 350 } });
    const pack = t.state.tokens.at(-1)!;
    t.guard.actor.data.conditions = [{ id: "invisible" }];
    await t.walk(pack, 350, 300, player);
    expect(t.zone().pending).toEqual([]);
    // Ending a turn beside it needs nobody's eyes.
    await t.advance(); await t.advance();
    expect(t.zone().pending).toMatchObject([{ cause: "end", targets: [{ actorId: "guard" }] }]);
  });

  it("takes the Bonus Action when Spiritual Weapon is countered, and needs one to cast it", async () => {
    const t = await fight("Cleric");
    t.guard.token.x = 200;
    t.learn(t.guard.actor, "counterspell");
    const aim = { point: { x: 125, y: 425 } };
    expect((await t.cast("spiritual-weapon", aim)).status).toBe("aimed");
    const receipt = await t.success(gm, roll(await t.pending(), { note: "Interrupted", counters: [{ actorId: "guard", slot: 3, save: "failure" }] }, true));
    expect(receipt).toMatchObject({ status: "countered", result: { countered: true } });
    expect(t.caster.data.spellSlots).toMatchObject({ level2: { current: 2 } });
    expect(t.state.combatZones).toEqual([]);
    const item = t.state.items.find(row => row.data.compendiumId === "spiritual-weapon")!;
    const again = await t.post(player, { action: "aim", aim: { ...t.aim(2, item), ...aim } });
    expect(again.statusCode).toBe(400);
    expect(again.json().message).toMatch(/Bonus Action already used/);
    expect((await t.snapshot(player)).chat.at(-1)?.body).toMatch(/interrupted.*Bonus Action spent/);
    await t.advance(); await t.advance();
    expect((await t.post(player, { action: "aim", aim: { ...t.aim(2, item), ...aim } })).statusCode).toBe(200);
  });

  it("takes the piece away when the fight ends, and not when the GM already removed it", async () => {
    const t = await fight("Cleric");
    await t.cast("spiritual-weapon", { point: { x: 425, y: 325 } });
    const id = t.state.tokens.at(-1)!.id;
    const response = await t.app.inject({ method: "PATCH", url: "/api/v1/combats/" + t.combat().id, headers: headers(),
      payload: { active: false, expectedUpdatedAt: t.combat().updatedAt } });
    expect(response.statusCode).toBe(200);
    expect(t.state.tokens.some(row => row.id === id)).toBe(false);
  });
});
