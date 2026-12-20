import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Socket } from "node:net";
import type { AreaSpell, AreaSpellAim, AreaSpellReceipt, AreaSpellRulings } from "@open-tabletop/api-contracts";
import { createTimestamped, makeArchive, seedState, type Actor, type Combat, type Item } from "@open-tabletop/core";
import { dnd5eSrdCompendiumEntry } from "@open-tabletop/system-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { verifyDiceRollRecord } from "./fair-dice.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { MemoryStateStore } from "./store.js";
import { SqliteStateStore } from "./sqlite-store.js";

const gm = "usr_demo_gm", player = "usr_demo_player", peer = "counter-player", third = "other-player";
const campaignId = "camp_demo", campaign = "/api/v1/campaigns/" + campaignId;
const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });

async function table() {
  const store = new MemoryStateStore(seedState());
  const { state } = store;
  for (const id of [peer, third]) {
    state.users.push({ ...state.users[1]!, id, displayName: id, email: id + "@example.test" });
    state.members.push({ ...state.members[1]!, id: "member-" + id, userId: id });
    state.organizationMembers.push({ ...state.organizationMembers[1]!, id: "org-" + id, userId: id });
  }
  const scene = state.scenes[0]!;
  scene.walls = [];
  scene.lights = [];
  scene.fog = [];
  const caster = state.actors[0]!;
  const origin = state.tokens[0]!;
  origin.x = 50;
  origin.y = 300;
  const wizard = {
    level: 7, class: "Wizard", proficiencyBonus: 3, hp: { current: 40, max: 40 },
    spellSlots: { level3: { current: 2, max: 3, recovery: "long" }, level4: { current: 1, max: 1, recovery: "long" } },
    attributes: { strength: 10, dexterity: 12, constitution: 14, intelligence: 18, wisdom: 10, charisma: 10 },
  };
  caster.data = structuredClone(wizard);
  function actor(id: string, x: number, data: Actor["data"] = {}, ownerUserId = gm) {
    const entry: Actor = { ...caster, id, ownerUserId, name: id, data: { ...structuredClone(wizard), ...data } };
    state.actors.push(entry);
    const token = { ...origin, x, id: "piece-" + id, name: id, actorId: id };
    state.tokens.push(token);
    return { actor: entry, token };
  }
  function learn(target: Actor, entryId: string) {
    const row = dnd5eSrdCompendiumEntry(entryId)!;
    const item: Item = createTimestamped("item", {
      systemId: target.systemId, campaignId, actorId: target.id, type: "spell", name: row.name,
      data: { ...structuredClone(row.data), compendiumId: entryId, prepared: true },
    });
    state.items.push(item);
    return item;
  }
  const spell = learn(caster, "fireball");
  const guard = actor("guard", 500, { resistance: ["fire"], temporaryHitPoints: 2 });
  const hidden = actor("act_secret", 600, { vulnerability: ["fire"] });
  hidden.token.hidden = true;
  const protectedTarget = actor("immune", 550, { immunity: ["fire"] });
  function initiative() {
    const combat: Combat = createTimestamped("combat", {
      campaignId, active: true, round: 2, turnIndex: 0,
      combatants: state.tokens.map(row => ({ id: "member-" + row.id, tokenId: row.id, actorId: row.actorId, initiative: 10, name: row.name, defeated: false })),
    });
    state.combats.push(combat);
    return combat;
  }
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  cleanups.push(() => app.close());
  const snapshot = async (userId = gm) => {
    const response = await app.inject({ method: "GET", url: campaign + "/snapshot", headers: { "x-user-id": userId } });
    expect(response.statusCode, response.body.slice(0, 256)).toBe(200);
    return response.json() as { areaSpells: AreaSpell[]; tokens: typeof state.tokens; chat: typeof state.chat; rolls: typeof state.rolls };
  };
  const pending = async (userId = gm) => (await snapshot(userId)).areaSpells[0]!;
  const post = (userId: string, payload: object, key: string = randomUUID()) =>
    app.inject({ method: "POST", url: campaign + "/area-spells",
      headers: { "x-user-id": userId, "idempotency-key": key }, payload: { expectedUserId: userId, ...payload } });
  const success = async (userId: string, payload: object, key?: string) => {
    const response = await post(userId, payload, key);
    expect(response.statusCode, response.body).toBe(200);
    return response.json() as AreaSpellReceipt;
  };
  const aim = (slot: AreaSpellAim["slot"] = 4, item = spell): AreaSpellAim => ({
    sceneId: scene.id, casterTokenId: origin.id, spellItemId: item.id, point: { x: 525, y: 325 }, slot,
    expectedSceneUpdatedAt: scene.updatedAt, expectedTokenUpdatedAt: origin.updatedAt,
    expectedActorUpdatedAt: caster.updatedAt, expectedItemUpdatedAt: item.updatedAt,
  });
  const start = async (userId = player, input = aim()) => {
    await success(userId, { action: "aim", aim: input });
    return pending();
  };
  const watch = async (userId: string) => {
    await app.ready();
    const client = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + userId, wsUpgradeContext(client));
    cleanups.push(() => { ws.terminate(); client.destroy(); });
    const events: unknown[] = [];
    ws.on("message", (raw: unknown) => {
      const event = JSON.parse(String(raw));
      if (event.type === "areaSpell.updated") events.push(event.payload);
    });
    return events;
  };
  return { store, state, scene, actor, learn, guard, hidden, protectedTarget, caster, origin, spell, initiative,
    app, snapshot, pending, post, success, aim, start, watch };
}

const version = (entry: AreaSpell) => ({ id: entry.id, expectedUpdatedAt: entry.updatedAt });
const roll = (entry: AreaSpell, rulings: AreaSpellRulings = {}, applyNow = false) => ({ ...version(entry), action: "roll", rulings, applyNow });
const apply = (entry: AreaSpell) => ({ ...version(entry), action: "apply" });
const health = (target: Actor) => (target.data.hp as { current: number }).current;

describe("area spell adjudication", () => {
  it("commits one upcast across hidden and visible sheets, with an exact retry and one undo", async () => {
    const t = await table();
    const tracker = t.initiative();
    const before = structuredClone(t.state.actors);
    const pending = await t.start();
    expect(pending.review).toMatchObject({ casterId: t.caster.id, level: 4, dc: 15, inCombat: true, distance: 45, blocked: false, obscured: false });
    expect(pending.review?.formula).toMatch(/^(9d6|8d6\+1d6)$/);
    expect(pending.review?.targets).toHaveLength(3);
    expect(await t.pending(player)).not.toHaveProperty("review");
    expect((await t.snapshot(peer)).areaSpells).toEqual([]);
    expect((await t.post(player, roll(pending))).statusCode).toBe(403);
    const rulings: AreaSpellRulings = {
      damage: 30, note: "Physical dice", targets: [{ actorId: "guard", save: "success" }, { actorId: "act_secret", save: "failure" }],
    };
    await t.success(gm, roll(pending, rulings));
    const reviewed = await t.pending();
    expect(reviewed.stage).toBe("rolled");
    expect(reviewed.review?.result).toMatchObject({ damage: 30, countered: false });
    expect(t.state.actors).toEqual(before);
    expect(makeArchive(t.state, campaignId).data.areaSpells).toEqual([]);
    const receipt = await t.success(gm, apply(reviewed), "resolve-once");
    expect(receipt.status).toBe("applied");
    expect(receipt.result).toEqual(reviewed.review?.result);
    expect(receipt.result?.impacts).toEqual(expect.arrayContaining([
      expect.objectContaining({ actorId: "guard", incoming: 15, damage: 7, hpAfter: 35, absorbed: 2, defense: "resistance" }),
      expect.objectContaining({ actorId: "act_secret", damage: 60, hpAfter: 0, lifeState: "unconscious", defense: "vulnerability" }),
      expect.objectContaining({ actorId: "immune", damage: 0, hpAfter: 40, defense: "immunity" }),
    ]));
    expect(t.caster.data.spellSlots).toMatchObject({ level4: { current: 0 }, level3: { current: 2 } });
    expect(health(t.guard.actor)).toBe(35);
    expect(tracker.combatants.find(row => row.actorId === "act_secret")).toMatchObject({ defeated: false, deathSaveSuccesses: 0, deathSaveFailures: 0 });
    expect(t.state.areaSpells).toHaveLength(0);
    const retry = await t.post(gm, apply(reviewed), "resolve-once");
    expect(retry.headers["idempotency-replayed"]).toBe("true");
    expect(retry.json()).toEqual(receipt);
    expect(t.state.dndRulesMutations).toHaveLength(1);
    const playerView = await t.snapshot(player);
    expect(playerView.rolls).toEqual([]);
    expect(playerView.chat.at(-1)?.body).toMatch(/Fireball.*30 fire.*Action spent.*guard/);
    expect(playerView.chat.at(-1)?.body).not.toMatch(/secret|Physical dice|vulnerability|HP/);
    expect((await t.snapshot(peer)).chat).toEqual([]);
    const { mutationId, ...revisions } = receipt.undo!;
    const undone = await t.app.inject({ method: "POST", url: campaign + "/dnd/rules-mutations/" + mutationId + "/undo",
      headers: { "x-user-id": gm, "idempotency-key": "undo-the-blast" }, payload: revisions });
    expect(undone.statusCode, undone.body.slice(0, 250)).toBe(200);
    expect(t.store.state.actors.map(row => row.data)).toEqual(before.map(row => row.data));
    expect(t.store.state.combats[0]!.combatants.some(row => row.defeated)).toBe(false);
  });

  it("rechecks the same edition of every sheet, keeps rolled dice when revising cover and rejects a late change", async () => {
    const t = await table();
    const pending = await t.start(gm, t.aim(3));
    await t.success(gm, roll(pending));
    const initial = await t.pending();
    const original = initial.review!.result!;
    expect(original.damage).toBeGreaterThanOrEqual(8);
    expect(original.damage).toBeLessThanOrEqual(48);
    const first = original.impacts.find(row => row.actorId === "guard")!;
    const raw = t.state.areaSpells[0]!.dice;
    expect(raw).toHaveLength(4);
    for (const { roll: record } of raw) expect(verifyDiceRollRecord(record).verified).toBe(true);
    expect(t.state.rolls).toHaveLength(0);
    await t.success(gm, roll(initial, { targets: [{ actorId: "guard", cover: "half" }], note: "Behind a low parapet" }));
    const revised = await t.pending();
    expect(revised.review?.result?.impacts.find(row => row.actorId === "guard")?.save.total).toBe(first.save.total! + 2);
    expect(t.state.areaSpells[0]!.dice).toEqual(raw);
    expect((await t.post(gm, apply(initial))).statusCode).toBe(409);
    t.guard.actor.updatedAt = "2099-02-01T00:00:00.000Z";
    expect((await t.post(gm, apply(revised))).statusCode).toBe(409);
    expect(health(t.guard.actor)).toBe(40);
    expect(t.state.rolls).toHaveLength(0);
    expect(t.state.dndRulesMutations).toEqual([]);
    await t.success(gm, { ...version(revised), action: "cancel" });
  });
});

describe("Counterspell", () => {
  it("invites current owners privately, accepts concurrent replies and spends the reaction but preserves an interrupted spell slot", async () => {
    const t = await table();
    const a = t.actor("first", 150, {}, peer);
    const b = t.actor("second", 200, {}, third);
    t.learn(a.actor, "counterspell");
    t.learn(b.actor, "counterspell");
    t.initiative();
    const gms = await t.watch(gm), peers = await t.watch(peer);
    const initial = await t.start();
    await vi.waitFor(() => expect(gms).toEqual([{ refreshRequired: true }]));
    expect(peers).toEqual([]);
    expect(initial.review?.counters.map(row => row.actorId)).toEqual(["first", "second"]);
    expect((await t.post(gm, roll(initial, {}, true))).statusCode).toBe(400);
    await t.success(gm, { ...version(initial), action: "invite", actorIds: ["first", "second"] });
    await vi.waitFor(() => expect(peers).toEqual([{ refreshRequired: true }]));
    const invitation = await t.pending(peer);
    expect(invitation.offers).toEqual([{ actorId: "first", slots: [3, 4], dc: 15, invited: true, invitedAt: invitation.updatedAt }]);
    expect(JSON.stringify(invitation)).not.toMatch(/Valen|Fireball|second|secret|review|dice|token|userId|revision/);
    const answer = { ...version(invitation), action: "react", actorId: "first", choice: 3 };
    expect((await t.post(third, answer)).statusCode).toBe(403);
    expect((await t.post(peer, { ...answer, choice: 5 })).statusCode).toBe(400);
    await t.success(peer, answer);
    await t.success(third, { ...answer, actorId: "second", choice: "pass" });
    expect((await t.post(peer, answer)).statusCode).toBe(409);
    expect(a.actor.data.spellSlots).toMatchObject({ level3: { current: 2 } });
    const ready = await t.pending();
    expect(ready.review?.counters.map(row => row.choice)).toEqual([3, "pass"]);
    expect((await t.post(gm, roll(ready, { counters: [{ actorId: "first", slot: 4 }] }, true))).statusCode).toBe(400);
    const receipt = await t.success(gm, roll(ready, {
      counters: [{ actorId: "first", slot: 3, save: "failure" }], note: "Rolled on the table",
    }, true));
    expect(receipt).toMatchObject({ status: "countered", result: { countered: true, impacts: [] } });
    expect(t.caster.data.spellSlots).toMatchObject({ level4: { current: 1 } });
    expect(a.actor.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    expect(b.actor.data.spellSlots).toMatchObject({ level3: { current: 2 } });
    expect(JSON.stringify(a.actor.data.rulesEngine)).toContain("reactions");
    expect(health(t.guard.actor)).toBe(40);
    expect((await t.snapshot(player)).chat.at(-1)?.body).toMatch(/interrupted.*No spell slot spent.*Action spent/);
    expect((await t.snapshot(peer)).chat.at(-1)?.body).toMatch(/Counterspell.*interrupted.*Reaction spent/);
    expect((await t.snapshot(third)).chat).toEqual([]);
    expect((await t.snapshot(peer)).areaSpells).toEqual([]);
    const second = await t.post(player, { action: "aim", aim: t.aim(3) });
    expect(second.statusCode, second.body).toBe(400);
    expect(second.json().message).toMatch(/Action already used/);
  });

  it("lets the author answer for another eligible character on the same seat, never the caster", async () => {
    const t = await table();
    t.learn(t.caster, "counterspell");
    t.learn(t.actor("second-hero", 150, {}, player).actor, "counterspell");
    const cast = await t.start();
    expect(cast.review!.counters.map(row => row.actorId)).toEqual(["second-hero"]);
    await t.success(gm, { ...version(cast), action: "invite", actorIds: ["second-hero"] });
    const invitation = await t.pending(player);
    expect(invitation).toMatchObject({ mine: true, spellName: "Fireball", offers: [{ actorId: "second-hero" }] });
    expect(invitation.review).toBeUndefined();
    await t.success(player, { ...version(invitation), action: "react", actorId: "second-hero", choice: "pass" });
    const answered = await t.pending(player);
    expect(answered.offers?.[0]?.choice).toBe("pass");
    await t.success(player, { ...version(answered), action: "cancel" });
    expect((await t.snapshot(player)).areaSpells).toEqual([]);
  });

  it("does not reveal a hidden caster, or transfer a player's invitation with their sheet", async () => {
    const t = await table();
    const a = t.actor("first", 150, {}, peer);
    t.learn(a.actor, "counterspell");
    t.origin.hidden = true;
    const hidden = await t.start(gm);
    expect(hidden.review!.counters).toEqual([]);
    await t.success(gm, { ...version(hidden), action: "cancel" });
    t.origin.hidden = false;
    const initial = await t.start(gm);
    await t.success(gm, { ...version(initial), action: "invite", actorIds: ["first"] });
    const invitation = await t.pending(peer);
    a.actor.ownerUserId = third;
    expect((await t.snapshot(peer)).areaSpells).toEqual([]);
    expect((await t.snapshot(third)).areaSpells).toEqual([]);
    const answer = { ...version(invitation), action: "react", actorId: "first", choice: 3 };
    expect((await t.post(third, answer)).statusCode).toBe(404);
    expect((await t.post(peer, answer)).statusCode).toBe(404);
    expect((await t.post(gm, roll(invitation, { note: "No reaction" }, true))).statusCode).toBe(409);
    expect(t.state.rolls).toEqual([]);
  });

  it("charges each acting creature once on a successful defense, even if a reactor takes the blast", async () => {
    const t = await table();
    const receiver = t.actor("reactor", 450);
    t.learn(receiver.actor, "counterspell");
    const active = await t.start();
    expect(active.review!.counters).toContainEqual(expect.objectContaining({ actorId: "reactor", player: false, dc: 15 }));
    const receipt = await t.success(gm, roll(active, {
      note: "Physical dice", counters: [{ actorId: "reactor", slot: 3, save: "success" }],
      damage: 20, targets: [{ actorId: "reactor", save: "failure" }],
    }, true));
    expect(receipt.status).toBe("applied");
    expect(receipt.result?.attempts).toEqual([{ actorId: "reactor", slot: 3, save: { dc: 15, passed: true } }]);
    expect(t.caster.data.spellSlots).toMatchObject({ level4: { current: 0 } });
    expect(receiver.actor.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    expect(health(receiver.actor)).toEqual(20);
    expect(t.state.dndRulesMutations[0]!.roots.actors.filter(row => row.actorId === "reactor")).toHaveLength(1);
  });
});

describe("spell geometry, character rules and durability", () => {
  it("rejects blind, spent, out-of-range and wall-blocked reactions, and ignores an unprepared duplicate", async () => {
    const t = await table();
    const watcher = t.actor("watcher", 200, {}, peer);
    const ally = t.actor("scout", 125, {}, peer);
    const distant = t.actor("distant", 750);
    const behindWall = t.actor("wall-guard", 450);
    const spent = t.actor("spent", 250, { spellSlots: { level3: { current: 0, max: 3, recovery: "long" } } });
    const blind = t.actor("blinded", 275, { conditions: ["blinded"] });
    const inactive = t.learn(watcher.actor, "counterspell");
    inactive.data.prepared = false;
    for (const row of [watcher, distant, behindWall, spent, blind]) t.learn(row.actor, "counterspell");
    t.scene.walls.push({ id: "wall", x1: 350, y1: 0, x2: 350, y2: 600, blocksMovement: true, blocksVision: true });
    const initial = await t.start(gm);
    expect(initial.review?.counters.map(row => row.actorId)).toEqual(["watcher"]);
    await t.success(gm, { ...version(initial), action: "cancel" });

    // Both characters belong to the same player but only the scout can see.
    t.scene.visibilityMode = "dynamic";
    for (const token of t.state.tokens) {
      token.visionEnabled = true;
      token.visionRadius = 500;
      token.senses = token === ally.token ? [{ type: "darkvision", range: 500 }] : [];
      delete token.lamp;
    }
    const dark = await t.start(gm);
    expect((await t.snapshot(peer)).tokens.some(row => row.id === t.origin.id)).toBe(true);
    expect(dark.review?.counters).toEqual([]);
    expect(dark.review).toMatchObject({ blocked: true, obscured: true });
    await t.success(gm, { ...version(dark), action: "cancel" });
    watcher.token.senses = [{ type: "blindsight", range: 220 }];
    const seen = await t.start(gm);
    expect(seen.review?.counters.map(row => row.actorId)).toEqual(["watcher"]);
  });

  it("requires a deliberate GM ruling for blocked or distant points and honors total cover independently", async () => {
    const t = await table();
    t.scene.width = 2500;
    const far = await t.start(player, { ...t.aim(), point: { x: 2200, y: 325 } });
    expect(far.review!.distance).toBeGreaterThan(far.review!.range);
    expect((await t.post(gm, roll(far, {}, true))).statusCode).toBe(400);
    expect((await t.post(gm, roll(far, { allowPosition: true }, true))).statusCode).toBe(400);
    await t.success(gm, { ...version(far), action: "cancel" });
    t.scene.walls.push({ id: "wall", x1: 480, y1: 0, x2: 480, y2: 680, blocksMovement: true, blocksVision: false });
    t.actor("safe", 350);
    const blocked = await t.start(player);
    expect(blocked.review).toMatchObject({ blocked: true, obscured: false });
    expect(blocked.review!.targets.find(target => target.actorId === "safe")?.cover).toBe("total");
    expect((await t.post(gm, roll(blocked, { note: "Check" }, true))).statusCode).toBe(400);
    expect(t.state.rolls).toHaveLength(0);
    const applied = await t.success(gm, roll(blocked, { allowPosition: true, note: "Window open at the chosen point" }, true));
    expect(applied.result!.impacts.map(result => result.actorId)).not.toContain("safe");
  });

  it("automatically applies class features and never spends a slot on Acid Splash", async () => {
    const t = await table();
    t.caster.data.features = ["Sculpt Spells", "Potent Cantrip"];
    const acid = t.learn(t.caster, "acid-splash");
    const slots = structuredClone(t.caster.data.spellSlots);
    const splash = await t.start(player, t.aim(0, acid));
    expect(splash.review).toMatchObject({ level: 0, formula: "2d6", damageType: "acid" });
    expect(splash.review?.targets.find(target => target.actorId === "guard")?.sculpt).toBe(true);
    const result = await t.success(gm, roll(splash, {
      damage: 9, note: "Table dice", targets: [{ actorId: "guard", save: "success" }, { actorId: "immune", save: "sculpt" }],
    }, true));
    expect(result.result?.impacts.find(row => row.actorId === "guard")).toMatchObject({ incoming: 4, hpAfter: 38 });
    expect(result.result?.impacts.find(row => row.actorId === "immune")).toMatchObject({ incoming: 0, hpAfter: 40 });
    expect(t.caster.data.spellSlots).toEqual(slots);

    const rogue = t.actor("rogue", 450, { class: "Rogue" });
    const monk = t.actor("monk", 400, { class: "Monk", conditions: ["incapacitated"] });
    const fireball = await t.start(player);
    expect(fireball.review?.targets.find(row => row.actorId === rogue.actor.id)?.evasion).toBe(true);
    expect(fireball.review?.targets.find(row => row.actorId === monk.actor.id)?.evasion).toBeUndefined();
    await t.success(gm, roll(fireball, {
      damage: 19, note: "Table dice", targets: [{ actorId: "rogue", save: "failure" }, { actorId: "monk", save: "success" }],
    }, true));
    expect(health(rogue.actor)).toBe(31);
    expect(health(monk.actor)).toBe(31);
  });

  it("uses only the multiclass Pact Magic pool on an upcast and refuses a depleted slot", async () => {
    const t = await table();
    t.caster.data.classes = [{ className: "Wizard", level: 5 }, { className: "Warlock", level: 7 }];
    t.caster.data.level = 12;
    t.caster.data.pactSlots = { level4: { current: 1, max: 2, recovery: "short" } };
    const normal = structuredClone(t.caster.data.spellSlots);
    const pending = await t.start(player, t.aim("pact"));
    expect(pending.review).toMatchObject({ level: 4, formula: "8d6+1d6" });
    await t.success(gm, roll(pending, {}, true));
    expect(t.caster.data.spellSlots).toEqual(normal);
    expect(t.caster.data.pactSlots).toMatchObject({ level4: { current: 0 } });
    const retry = await t.post(player, { action: "aim", aim: t.aim("pact") });
    expect(retry.statusCode, retry.body).toBe(400);
    expect(t.state.areaSpells).toHaveLength(0);
  });

  it("resumes a reviewed cast on disk, commits the original fair dice once and retires an expired request", async () => {
    const t = await table();
    const pending = await t.start();
    await t.success(gm, roll(pending));
    const reviewed = await t.pending();
    const dir = mkdtempSync(join(tmpdir(), "otte-cast-"));
    const file = join(dir, "campaign.sqlite");
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const first = new SqliteStateStore(file, { seedDemo: false });
    try {
      first.replace(structuredClone(t.state));
      first.flush();
    } finally { first.close(); }
    const reopened = new SqliteStateStore(file);
    cleanups.push(() => reopened.close());
    const app = await buildApp({ store: reopened });
    cleanups.push(() => app.close());
    const command = () => app.inject({ method: "POST", url: campaign + "/area-spells",
      headers: { "x-user-id": gm, "idempotency-key": "restored" }, payload: { ...apply(reviewed), expectedUserId: gm } });
    const result = await command();
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().result).toEqual(reviewed.review!.result);
    expect(reopened.state.rolls.map(row => row.id)).toEqual(t.state.areaSpells[0]!.dice.map(item => item.roll.id));
    expect((await command()).headers["idempotency-replayed"]).toBe("true");
    expect(reopened.state.areaSpells).toHaveLength(0);
    expect(reopened.state.dndRulesMutations).toHaveLength(1);
    t.state.areaSpells[0]!.createdAt = new Date(Date.now() - 31 * 60_000).toISOString();
    expect((await t.snapshot(gm)).areaSpells).toEqual([]);
    expect((await t.snapshot(player)).areaSpells).toEqual([]);
    expect((await t.post(gm, apply(reviewed))).statusCode).toBe(404);
    expect(t.state.rolls).toEqual([]);
  });
});
