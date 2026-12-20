import { randomUUID } from "node:crypto";
import type { CombatZoneReceipt, DndRulesMutationUndoDescriptor } from "@open-tabletop/api-contracts";
import { createTimestamped, makeArchive, movementRange, seedState, type SceneAnnotation, type Token } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { campaign, campaignId, gm, health, peer, player, reopen, roll, table } from "./fixtures/area-spells.js";

const headers = (user = gm, key: string = randomUUID()) => ({ "x-user-id": user, "idempotency-key": key });
const point = { x: 525, y: 325 };

async function encounter() {
  const t = await table();
  const { app, state, scene, caster, origin, guard } = t;
  caster.data.class = "Druid";
  const moon = t.learn(caster, "moonbeam");
  const tracker = t.initiative();
  const member = (id: string) => tracker.combatants.find(row => row.tokenId === id)!;
  tracker.combatants = [member(origin.id), member(guard.token.id)];
  const zone = () => state.combatZones[0]!;
  const combat = () => state.combats.find(row => row.id === tracker.id)!;
  const revisions = () => ({ expectedCombatUpdatedAt: combat().updatedAt, expectedSceneUpdatedAt: scene.updatedAt });
  const command = (body: object) => ({ id: zone().id, expectedUpdatedAt: zone().updatedAt, ...revisions(), ...body });
  const post = (payload: object, user = gm, key?: string) => app.inject({
    method: "POST", url: campaign + "/combat-zones", headers: headers(user, key), payload: { expectedUserId: user, ...payload },
  });
  const ok = async (payload: object, key?: string) => {
    const response = await post(payload, gm, key);
    expect(response.statusCode, response.body.slice(0, 400)).toBe(200);
    return response.json() as CombatZoneReceipt;
  };
  const advance = async () => {
    const current = combat();
    const turnIndex = (current.turnIndex + 1) % current.combatants.length;
    const response = await app.inject({ method: "PATCH", url: "/api/v1/combats/" + current.id, headers: headers(),
      payload: { turnIndex, round: current.round + Number(turnIndex === 0), expectedUpdatedAt: current.updatedAt } });
    expect(response.statusCode, response.body.slice(0, 400)).toBe(200);
  };
  const walk = async (token: Token, x: number) => {
    const response = await app.inject({ method: "PATCH", url: "/api/v1/tokens/" + token.id, headers: headers(),
      payload: { x, y: token.y, expectedUpdatedAt: token.updatedAt } });
    expect(response.statusCode, response.body.slice(0, 400)).toBe(200);
  };
  const undo = ({ mutationId, ...payload }: DndRulesMutationUndoDescriptor) => app.inject({
    method: "POST", url: campaign + "/dnd/rules-mutations/" + mutationId + "/undo", headers: headers(), payload,
  });
  const cast = async () => {
    const request = await t.start(player, t.aim(3, moon));
    expect(request.review).toMatchObject({ formula: "2d10+1d10", ability: "constitution" });
    return t.success(gm, roll(request, {
      damage: 12, note: "Table saves", targets: [{ actorId: guard.actor.id, save: "failure" }],
    }, true));
  };
  const hazard: SceneAnnotation = createTimestamped("annotation", {
    sceneId: scene.id, kind: "template" as const, createdByUserId: gm, visibility: "gm" as const, label: "Hidden furnace",
    templateShape: "circle" as const, templateSaveAbility: "dexterity", templateSaveDc: 14,
    templateDamageFormula: "3d6", templateDamageType: "fire", color: "#fdca91", points: [point, { ...point, x: 575 }], radius: 50,
  });
  const arm = () => ({ ...revisions(), action: "arm", sceneId: scene.id, combatId: tracker.id, annotationId: hazard.id, timing: "both", half: true });
  return { ...t, combat, zone, castPost: t.post, post, command, ok, advance, walk, undo, moon, cast, hazard, arm };
}

describe("Moonbeam through a combat", () => {
  it("applies on appearance, shares only the point, then checks once at the target's turn end", async () => {
    const t = await encounter();
    const { guard, caster } = t;
    const watchers = await t.watch(peer, "combatZone.updated");
    const result = await t.cast();
    expect(result.status).toBe("applied");
    expect(health(guard.actor)).toBe(30);
    expect(caster.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    expect(t.zone().source).toMatchObject({ kind: "moonbeam", castRound: 2, expiresAtRound: 12, shared: false });
    expect((await t.snapshot(player)).combatZones).toEqual([]);
    expect(watchers).toEqual([]);
    await t.ok(t.command({ action: "share", shared: true }));
    const marks = (await t.snapshot(peer)).combatZones;
    expect(marks).toEqual([{ id: t.zone().id, sceneId: t.scene.id, point }]);
    await vi.waitFor(() => expect(watchers).toHaveLength(1));
    await t.walk(guard.token, 850);
    await t.walk(guard.token, 500);
    expect(t.zone().pending).toEqual([]); // Already saved when the spell appeared.
    await t.advance();
    expect(t.zone().pending).toEqual([]); // No start-of-turn Moonbeam damage.
    await t.advance();
    expect(t.zone().pending).toMatchObject([{ cause: "end", round: 2, targets: [{ actorId: "guard" }] }]);
    expect(health(guard.actor)).toBe(30);
    expect((await t.snapshot(peer)).combatZones).toEqual(marks);
    expect(watchers).toHaveLength(1);
    const triggerId = t.zone().pending[0]!.id;
    const review = await t.ok(t.command({ triggerId, action: "review", rulings: { damage: 12, note: "On the table",
      targets: [{ actorId: "guard", save: "success" }] } }));
    expect(review.result?.impacts[0]).toMatchObject({ hpBefore: 30, hpAfter: 24, damage: 6 });
    const body = t.command({ triggerId, action: "apply" });
    const applied = await t.ok(body, "end-turn");
    expect(applied.result).toEqual(review.result);
    expect((await t.post(body, gm, "end-turn")).headers["idempotency-replayed"]).toBe("true");
    expect(health(guard.actor)).toBe(24);
    expect(t.zone().pending).toHaveLength(0);
    const undone = await t.undo(applied.undo!);
    expect(undone.statusCode, undone.body.slice(0, 300)).toBe(200);
    expect(health(guard.actor)).toBe(30);
    expect(t.zone().pending[0]?.id).toBe(triggerId);
  });

  it("charges exactly a later Magic action, catches a passed-over creature, then reverses the move with its prompts", async () => {
    const t = await encounter();
    await t.cast();
    const shift = (x = 950) => t.command({ action: "move", expectedActorUpdatedAt: t.caster.updatedAt, point: { ...point, x } });
    expect((await t.post(shift())).statusCode).toBe(400);
    await t.advance();
    await t.advance();
    expect((await t.post(shift(1150))).statusCode).toBe(400);
    const moved = await t.ok(shift());
    expect(t.zone().point).toEqual({ x: 950, y: 325 });
    expect(t.zone().pending.at(-1)).toMatchObject({ cause: "beam", round: 3, targets: [{ actorId: "act_secret" }] });
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    expect((await t.post(shift(900))).statusCode).toBe(400);
    expect((await t.undo(moved.undo!)).statusCode).toBe(200);
    expect(t.zone().point).toEqual(point);
    expect(t.zone().pending.map(entry => entry.cause)).toEqual(["end"]);
  });

  it("reverses a new area with its cast and does not start a zone for an interrupted cast", async () => {
    const t = await encounter();
    const cast = await t.cast();
    expect((await t.undo(cast.undo!)).statusCode).toBe(200);
    expect(t.state.combatZones).toHaveLength(0);
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 2 } });
    expect(health(t.guard.actor)).toBe(40);
    t.learn(t.guard.actor, "counterspell");
    const pending = await t.start(player, t.aim(3, t.moon));
    const blocked = await t.success(gm, roll(pending, { note: "Table save",
      counters: [{ actorId: t.guard.actor.id, slot: 3, save: "failure" }] }, true));
    expect(blocked.status).toBe("countered");
    expect(t.caster.data.rulesEngine).not.toHaveProperty("concentration");
    expect(t.state.combatZones).toEqual([]);
  });
});

describe("zone lifecycle and approvals", () => {
  it("retires a public marker on a separately committed concentration end and restores it on undo", async () => {
    const t = await encounter();
    await t.cast();
    await t.ok(t.command({ action: "share", shared: true }));
    const events = await t.watch(peer, "combatZone.updated");
    const marker = (await t.snapshot(peer)).combatZones;
    const url = "/api/v1/actors/" + t.caster.id + "/concentration/end";
    const preview = await t.app.inject({ method: "POST", url, headers: headers(), payload: { prepare: true } });
    expect(preview.statusCode, preview.body.slice(0, 200)).toBe(200);
    const { preparedPreviewKey, revisions } = preview.json().preparation;
    const end = await t.app.inject({ method: "POST", url, headers: headers(), payload: {
      preparedPreviewKey, expectedActorUpdatedAt: revisions.actorUpdatedAt, expectedCombatUpdatedAt: revisions.combatUpdatedAt,
    } });
    expect(end.statusCode, end.body.slice(0, 200)).toBe(200);
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect((await t.snapshot(peer)).combatZones).toEqual([]);
    expect((await t.snapshot(gm)).combatZones).toEqual([]);
    expect((await t.post(t.command({ action: "share", shared: false }))).statusCode).toBe(404);
    const undo = await t.undo(end.json().undo);
    expect(undo.statusCode, undo.body.slice(0, 300)).toBe(200);
    await vi.waitFor(() => expect(events).toHaveLength(2));
    expect((await t.snapshot(peer)).combatZones).toEqual(marker);
  });

  it("restores a beam and its reviewed save when that same hit broke concentration", async () => {
    const t = await encounter();
    await t.cast();
    await t.walk(t.origin, 450);
    const triggerId = t.zone().pending[0]!.id;
    const rulings = { damage: 6, note: "Table rolls", targets: [
      { actorId: t.caster.id, save: "failure", concentration: "failure" },
    ] };
    await t.ok(t.command({ action: "review", triggerId, rulings }));
    const applied = await t.ok(t.command({ action: "apply", triggerId }));
    expect(applied.result?.impacts[0]?.concentration?.passed).toBe(false);
    expect((await t.snapshot()).combatZones).toEqual([]);
    expect(health(t.caster)).toBe(34);
    const undone = await t.undo(applied.undo!);
    expect(undone.statusCode, undone.body.slice(0, 320)).toBe(200);
    expect(health(t.caster)).toBe(40);
    expect((await t.snapshot()).combatZones[0]?.review?.pending[0]).toMatchObject({ id: triggerId, rulings });
    // Restoring the sheet changes its revision. Do not apply the stale preview.
    expect((await t.post(t.command({ action: "apply", triggerId }))).statusCode).toBe(409);
  });

  it("forbids an inverse after another turn, even if the beam and recipients did not change", async () => {
    const t = await encounter();
    const initial = await t.cast();
    const zoneRevision = t.zone().updatedAt;
    t.combat().turnIndex = 1;
    t.combat().updatedAt = new Date(Date.parse(t.combat().updatedAt) + 1).toISOString();
    expect(t.zone().updatedAt).toBe(zoneRevision);
    const denied = await t.undo(initial.undo!);
    expect(denied.statusCode).toBe(409);
    expect(health(t.guard.actor)).toBe(30);
    expect((await t.snapshot()).combatZones[0]?.point).toEqual(point);
  });

  it("requires a live turn, stops on expiry and refuses to drop an altered area's sheets alone", async () => {
    const t = await encounter();
    t.combat().active = false;
    const denied = await t.castPost(player, { action: "aim", aim: t.aim(3, t.moon) });
    expect(denied.statusCode).toBe(400);
    expect(denied.json().message).toMatch(/Start initiative/);
    t.combat().active = true;
    t.combat().turnIndex = 1;
    const outOfTurn = await t.castPost(player, { action: "aim", aim: t.aim(3, t.moon) });
    expect(outOfTurn.statusCode).toBe(400);
    expect(outOfTurn.json().message).toContain("caster's turn");
    t.combat().turnIndex = 0;
    const cast = await t.cast();
    await t.walk(t.hidden.token, 450);
    expect(t.zone().pending).toHaveLength(1);
    expect((await t.undo(cast.undo!)).statusCode).toBe(409);
    expect(health(t.guard.actor)).toBe(30);
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    t.combat().round += 10;
    expect((await t.snapshot(gm)).combatZones).toEqual([]);
    expect((await t.post(t.command({ action: "share", shared: true }))).statusCode).toBe(404);
  });
});

describe("template hazards", () => {
  it("prompts only GMs, tracks each creature once on entry or end, validates revisions and keeps watches off portable archives", async () => {
    const t = await encounter();
    const gmUpdates = await t.watch(gm, "combatZone.updated"), peerUpdates = await t.watch(peer, "combatZone.updated");
    t.scene.annotations.push(t.hazard);
    expect((await t.post(t.arm(), player)).statusCode).toBe(403);
    expect((await t.post({ ...t.arm(), expectedUserId: peer })).statusCode).toBe(403);
    const initial = await t.ok(t.arm());
    expect(initial.status).toBe("armed");
    expect((await t.post(t.arm())).statusCode).toBe(409);
    expect(t.zone().pending).toEqual([]); // Never trigger merely by arming.
    await t.advance();
    expect(t.zone().pending).toEqual([]);
    await t.walk(t.guard.token, 750);
    const old = t.command({ action: "disarm" });
    await t.walk(t.guard.token, 500);
    expect((await t.post(old)).statusCode).toBe(409);
    expect(t.zone().pending.map(row => row.cause)).toEqual(["entry"]);
    const event = t.zone().pending[0]!;
    const review = t.command({ action: "review", triggerId: event.id, rulings: {} });
    expect((await t.post(review, peer)).statusCode).toBe(403);
    await t.advance();
    expect(t.zone().pending).toHaveLength(1);
    expect((await t.post(review)).statusCode).toBe(409);
    await t.ok(t.command({ action: "review", triggerId: event.id, rulings: {} }));
    expect(t.zone().pending[0]!.dice).toHaveLength(2);
    const view = (await t.snapshot()).combatZones[0]!.review!;
    expect(view.pending[0]?.result).toMatchObject({ impacts: [{ actorId: "guard", defense: "resistance" }] });
    expect(view.pending[0]).not.toHaveProperty("dice");
    expect(view.pending[0]).not.toHaveProperty("revision");
    expect((await t.snapshot(player)).combatZones).toEqual([]);
    expect((await t.snapshot(peer)).combatZones).toEqual([]);
    await vi.waitFor(() => expect(gmUpdates.length).toBeGreaterThanOrEqual(3));
    expect(peerUpdates).toEqual([]);
    const archive = makeArchive(t.state, campaignId);
    expect(archive.data.combatZones).toEqual([]);
    expect(archive.data.scenes[0]!.annotations.some(row => row.id === t.hazard.id)).toBe(true);
    const original = makeArchive(seedState(), campaignId);
    expect(validateCampaignArchiveShape(original, { maxAssetBytes: 1_000_000 })).toMatchObject({ ok: true });
    original.data.combatZones = [t.zone()];
    expect(validateCampaignArchiveShape(original, { maxAssetBytes: 1_000_000 })).toMatchObject({ ok: false,
      error: expect.stringContaining("original combat") });
    await t.ok(t.command({ action: "skip", triggerId: event.id }));
    expect(health(t.guard.actor)).toBe(40);
    expect(t.state.rolls).toEqual([]);
    await t.ok(t.command({ action: "disarm" }));
    expect(t.state.combatZones).toEqual([]);
    expect(t.scene.annotations.at(-1)?.id).toBe(t.hazard.id);
  });

  it("does not apply a stale sheet or turn, keeps original dice for unchanged formulas and rechecks linked effects", async () => {
    const t = await encounter();
    t.scene.annotations.push(t.hazard);
    await t.ok(t.arm());
    await t.walk(t.guard.token, 750);
    await t.walk(t.guard.token, 500);
    const triggerId = t.zone().pending[0]!.id;
    const review = () => t.command({ action: "review", triggerId, rulings: {} });
    const apply = () => t.command({ action: "apply", triggerId });
    expect((await t.post(apply())).statusCode).toBe(409);
    const result = await t.ok(review());
    const stale = apply();
    await t.advance();
    expect((await t.post(stale)).statusCode).toBe(409);
    expect((await t.post(apply())).statusCode).toBe(409);
    expect((await t.ok(review())).result).toEqual(result.result);
    const row = t.guard.actor;
    row.data.hp = { current: 29, max: 40 };
    row.updatedAt = new Date(Date.parse(row.updatedAt) + 1).toISOString();
    expect((await t.post(apply())).statusCode).toBe(409);
    expect(t.state.rolls).toEqual([]);
    const next = await t.ok(review());
    expect(next.result?.impacts[0]?.hpBefore).toBe(29);
    expect(next.result?.damage).toEqual(result.result?.damage);
    expect(next.result?.impacts[0]?.save).toEqual(result.result?.impacts[0]?.save);
    expect((await t.ok(apply())).result).toEqual(next.result);
    expect(t.state.rolls).toHaveLength(2);
    expect(t.zone().pending).toHaveLength(0);
  });

  it("catches a pass-through on a verified route and preserves its exact review across a database restart", async () => {
    const t = await encounter();
    const { scene, origin } = t;
    t.hazard.points = [{ x: 225, y: 325 }, { x: 275, y: 325 }];
    scene.annotations.push(t.hazard);
    await t.ok({ ...t.arm(), timing: "enter" });
    const options = { budget: 30, dash: false, via: [] };
    const route = movementRange(scene, origin, options).routeTo({ x: 375, y: 325 })!;
    const move = await t.app.inject({ method: "POST", url: "/api/v1/scenes/" + scene.id + "/tokens/move",
      headers: headers(player), payload: {
        expectedSceneUpdatedAt: scene.updatedAt,
        changes: [{ tokenId: origin.id, expectedUpdatedAt: origin.updatedAt, x: 350, y: 300 }],
        movementPlan: { ...options, cost: route.cost, route: route.points },
      } });
    expect(move.statusCode, move.body.slice(0, 320)).toBe(200);
    expect(t.zone().pending[0]).toMatchObject({ cause: "entry", targets: [{ actorId: t.caster.id }] });
    const triggerId = t.zone().pending[0]!.id;
    const review = await t.ok(t.command({ action: "review", triggerId, rulings: {} }));
    const { app, reopened } = await reopen(t.state);
    const command = () => app.inject({ method: "POST", url: campaign + "/combat-zones",
      headers: headers(gm, "resumed-zone"), payload: t.command({ expectedUserId: gm, action: "apply", triggerId }) });
    const result = await command();
    expect(result.statusCode, result.body.slice(0, 320)).toBe(200);
    expect(result.json().result).toEqual(review.result);
    expect(reopened.state.combatZones[0]?.pending).toHaveLength(0);
    expect((await command()).headers["idempotency-replayed"]).toBe("true");
    expect(reopened.state.rolls.map(row => row.id)).toEqual(t.zone().pending[0]!.dice?.map(row => row.roll.id));
  });

  it("requires a real single-type save template and retires a watch when the template changes", async () => {
    const t = await encounter();
    t.scene.annotations.push(t.hazard);
    for (const templateDamageType of ["ice", "fire / cold"]) {
      t.hazard.templateDamageType = templateDamageType;
      expect((await t.post(t.arm())).statusCode).toBe(400);
    }
    t.hazard.templateDamageType = "cold";
    t.hazard.templateDamageFormula = "4d";
    expect((await t.post(t.arm())).statusCode).toBe(400);
    t.hazard.templateDamageFormula = "2d8";
    await t.ok({ ...t.arm(), timing: "end" });
    await t.walk(t.guard.token, 850);
    await t.walk(t.guard.token, 500);
    expect(t.zone().pending).toEqual([]);
    await t.advance();
    await t.advance();
    expect(t.zone().pending.map(row => row.cause)).toEqual(["end"]);
    t.hazard.updatedAt = new Date(Date.parse(t.hazard.updatedAt) + 1).toISOString();
    expect((await t.snapshot(gm)).combatZones).toEqual([]);
    expect((await t.post(t.command({ action: "skip", triggerId: t.zone().pending[0]!.id }))).statusCode).toBe(404);
  });
});
