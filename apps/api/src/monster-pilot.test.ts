import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Actor, type Combat, createTimestamped, type PermissionName, type Scene, seedState, type Token, turnMovementUsed } from "@open-tabletop/core";
import type { AiProvider, AiProviderEvent } from "@open-tabletop/ai-core";
import { dnd5eSrdCompendiumEntry, dnd5eSrdMonsterActorData, dnd5eSrdNaturalD20FromRollTerms } from "@open-tabletop/system-sdk";
import { buildApp } from "./app.js";
import { zoneMapStamp } from "./combat-zone-state.js";
import * as dice from "./fair-dice.js";
import { createUserSession } from "./request-access.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player", campaignId = "camp_demo", systemId = "dnd-5e-srd";
const close: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (close.length) await close.pop()!();
});

interface Piece { id: string; at: [number, number]; monster?: string; hp?: number; maxHp?: number }

/** A flat 20 by 10 square room. Every d20 shows the same face. */
async function table(pieces: Piece[], options: { d20?: number; aiProvider?: AiProvider; turn?: number; beatMs?: number } = {}) {
  const fair = dice.rollFormulaWithFairness;
  vi.spyOn(dice, "rollFormulaWithFairness").mockImplementation((formula) => {
    for (let i = 0; i < 900; i++) {
      const result = fair(formula, { serverSeed: "monster-" + i });
      if (!formula.includes("d20") || !options.d20 || dnd5eSrdNaturalD20FromRollTerms(result.rolled.terms) === options.d20) return result;
    }
    throw new Error("No such roll");
  });
  const state = seedState();
  const scene = createTimestamped("scn", { id: "room", campaignId, name: "Room", active: true, width: 1000, height: 500, gridType: "square", gridSize: 50, walls: [], lights: [], fog: [], annotations: [], sortOrder: 0 }) as unknown as Scene;
  for (const row of state.scenes) row.active = false;
  state.scenes.push(scene);
  state.campaigns.find((row) => row.id === campaignId)!.defaultSystemId = systemId;
  for (const piece of pieces) {
    const data = piece.monster ? structuredClone(dnd5eSrdMonsterActorData(piece.monster)!) : { class: "Fighter", level: 3, armorClass: 14, attributes: { strength: 14, constitution: 12, dexterity: 12 }, hp: { current: 30, max: 30 } };
    if (piece.hp !== undefined) Object.assign(data.hp as object, { current: piece.hp });
    if (piece.maxHp !== undefined) Object.assign(data.hp as object, { max: piece.maxHp });
    state.actors.push(createTimestamped("act", { id: piece.id, campaignId, systemId, name: piece.id, ownerUserId: piece.monster ? gm : player, type: piece.monster ? "monster" : "character", permissions: {}, data }) as Actor);
    state.tokens.push(createTimestamped("tok", { id: "tok-" + piece.id, sceneId: scene.id, actorId: piece.id, name: piece.id, x: piece.at[0] * 50, y: piece.at[1] * 50, width: 50, height: 50, rotation: 0, layer: "player", hidden: false, locked: false, visionEnabled: true, visionRadius: 600, disposition: piece.monster ? "hostile" : "friendly", ownerUserIds: piece.monster ? [] : [player] }) as unknown as Token);
  }
  const fight: Combat = createTimestamped("cmb", { id: "fight", campaignId, active: true, round: 1, turnIndex: options.turn ?? 0,
    combatants: pieces.map((piece, index) => ({ id: "turn-" + piece.id, name: piece.id, actorId: piece.id, tokenId: "tok-" + piece.id, initiative: 20 - index, defeated: (piece.hp ?? 1) <= 0 && Boolean(piece.monster) })) });
  state.combats = [fight];
  const store = new MemoryStateStore(state);
  const app = await buildApp({ store, rateLimit: { enabled: false }, monsterBeatMs: options.beatMs ?? 0, ...(options.aiProvider && { aiProvider: options.aiProvider }) });
  await app.ready();
  close.push(() => app.close());
  const post = (url: string, payload: object, user = gm) => app.inject({ method: "POST", url: "/api/v1" + url, headers: { "x-user-id": user, "idempotency-key": randomUUID() }, payload });
  const combat = () => store.state.combats.find((row) => row.id === "fight")!;
  const actor = (id: string) => store.state.actors.find((row) => row.id === id)!;
  const token = (id: string) => store.state.tokens.find((row) => row.id === "tok-" + id)!;
  const hp = (id: string) => (actor(id).data.hp as { current: number }).current;
  async function until(check: () => unknown, why: string) {
    const end = Date.now() + 6_000;
    while (!check()) {
      if (Date.now() > end || combat().monsterPilot?.problem) throw new Error(`${why}: ${JSON.stringify({ pilot: combat().monsterPilot, round: combat().round, turn: combat().turnIndex, actions: combat().actions?.map((row) => row.status) })}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  async function settles(check: () => unknown, why: string) {
    const end = Date.now() + 6_000;
    while (!check()) {
      if (Date.now() > end) throw new Error(why);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  const hand = (style = "fair", user = gm) => post("/combats/fight/monster-pilot", { enabled: true, style }, user);
  return { store, app, post, combat, actor, token, hp, until, settles, hand };
}

function planner(answer: string): AiProvider {
  return { id: "fake", capabilities: {}, async *stream(): AsyncIterable<AiProviderEvent> {
    yield { type: "message.completed", content: answer } as AiProviderEvent;
  } } as unknown as AiProvider;
}

describe("the server playing the monsters", () => {
  it("retires a temporary GM session before shutdown, even during a long turn", async () => {
    const t = await table([{ id: "ogre", at: [2, 4], monster: "ogre" }, { id: "hero", at: [8, 4] }], { beatMs: 60_000 });
    const sessions = t.store.state.sessions.map((row) => row.id);
    expect((await t.hand()).statusCode).toBe(200);
    await t.until(() => t.store.state.sessions.length > sessions.length, "no temporary GM session");
    await t.app.close();
    expect(t.store.state.sessions.map((row) => row.id)).toEqual(sessions);
  });

  it("walks a monster into reach, attacks, and hands the turn to the player", async () => {
    const t = await table([{ id: "ogre", at: [2, 4], monster: "ogre" }, { id: "hero", at: [8, 4] }], { d20: 15 });
    expect((await t.hand()).statusCode).toBe(200);
    await t.until(() => t.combat().turnIndex === 1, "the ogre never finished");
    expect(t.combat().monsterPilot).toEqual({ userId: gm, style: "fair" });
    expect(t.hp("hero")).toBeLessThan(30);
    expect(t.token("ogre").x).toBeGreaterThan(2 * 50);
    expect(turnMovementUsed({ ...t.combat(), turnIndex: 0 }, t.token("ogre"))).toBeLessThanOrEqual(40);
    // Its signed-in visit doesn't outlive the turn.
    await t.until(() => !t.store.state.sessions.some((row) => row.userId === gm && row.expiresAt < new Date(Date.now() + 11 * 60_000).toISOString()), "a session was left behind");
  });

  it("plays monsters the GM owns, but not a creature a player controls", async () => {
    const t = await table([{ id: "ogre", at: [5, 4], monster: "ogre" }, { id: "wolf", at: [15, 4], monster: "wolf" }, { id: "hero", at: [6, 4] }], { d20: 15 });
    t.token("ogre").ownerUserIds = [gm];
    t.token("wolf").ownerUserIds = [player];
    expect((await t.hand()).statusCode).toBe(200);
    await t.until(() => t.combat().turnIndex === 1, "the ogre never finished");
    expect(t.hp("hero")).toBeLessThan(30);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(t.combat().turnIndex).toBe(1);
  });

  it("still goes for someone who is stunned", async () => {
    const t = await table([{ id: "ogre", at: [5, 4], monster: "ogre" }, { id: "hero", at: [6, 4] }], { d20: 15 });
    t.actor("hero").data.conditions = ["stunned"];
    await t.hand();
    await t.until(() => t.combat().turnIndex === 1, "the ogre never finished");
    expect(t.hp("hero")).toBeLessThan(30);
  });

  it("says it needs a grid", async () => {
    const t = await table([{ id: "ogre", at: [5, 4], monster: "ogre" }, { id: "hero", at: [6, 4] }]);
    t.store.state.scenes.find((row) => row.id === "room")!.gridType = "gridless";
    await t.hand();
    await t.settles(() => /no grid/.test(t.combat().monsterPilot?.problem ?? ""), "it never explained itself");
  });

  it("runs a whole routine of attacks", async () => {
    const t = await table([{ id: "bear", at: [4, 4], monster: "brown-bear" }, { id: "hero", at: [5, 4] }], { d20: 15 });
    await t.hand();
    await t.until(() => t.combat().turnIndex === 1, "the bear never finished");
    expect(t.combat().monsterPilot?.problem).toBeUndefined();
    const attacks = t.store.state.rolls.filter((row) => row.actorId === "bear" && row.formula.includes("d20"));
    expect(attacks.length).toBeGreaterThanOrEqual(2);
  });

  it("settles a bite that needs more than one step", async () => {
    const t = await table([{ id: "wolf", at: [4, 4], monster: "wolf" }, { id: "hero", at: [5, 4] }], { d20: 15 });
    await t.hand();
    await t.until(() => t.combat().turnIndex === 1, "the wolf never finished");
    expect(t.combat().monsterPilot?.problem).toBeUndefined();
    expect(t.hp("hero")).toBeLessThan(30);
  });

  it("runs when nothing is in reach, and never hits anyone who is down", async () => {
    const t = await table([{ id: "bear", at: [1, 4], monster: "brown-bear" }, { id: "fallen", at: [2, 4], hp: 0 }, { id: "hero", at: [19, 4] }], { d20: 15 });
    await t.hand();
    await t.until(() => t.combat().turnIndex !== 0, "the bear never finished");
    expect(t.store.state.rolls.some((row) => row.actorId === "bear")).toBe(false);
    expect(t.token("bear").x).toBeGreaterThan(9 * 50);
  });

  it("throws from afar, then keeps coming", async () => {
    const t = await table([{ id: "ogre", at: [1, 4], monster: "ogre" }, { id: "hero", at: [15, 4] }], { d20: 15 });
    await t.hand();
    await t.until(() => t.combat().turnIndex === 1, "the ogre never finished");
    expect(t.hp("hero")).toBeLessThan(30);
    expect(t.token("ogre").x).toBe(9 * 50);
  });

  it("spreads out instead of finishing someone who is nearly down", async () => {
    const t = await table([{ id: "ogre", at: [4, 4], monster: "ogre" }, { id: "weak", at: [5, 4], hp: 4 }, { id: "strong", at: [3, 4] }], { d20: 15 });
    await t.hand();
    await t.until(() => t.combat().turnIndex !== 0, "the ogre never finished");
    expect(t.hp("weak")).toBe(4);
    expect(t.hp("strong")).toBeLessThan(30);
  });

  it("follows the game master's plan for the round and says its line", async () => {
    const t = await table([{ id: "ogre", at: [4, 4], monster: "ogre" }, { id: "near", at: [5, 4] }, { id: "other", at: [4, 6] }], {
      d20: 15, aiProvider: planner('{"orders":[{"creature":1,"target":3,"line":"You look tasty!"}]}'),
    });
    await t.hand();
    await t.until(() => t.combat().turnIndex !== 0, "the ogre never finished");
    expect(t.hp("near")).toBe(30);
    expect(t.hp("other")).toBeLessThan(30);
    expect(t.store.state.chat.some((row) => row.body === "ogre: You look tasty!")).toBe(true);
  });

  it("accepts a player's hit, lets a beaten creature give up, and ends the fight", async () => {
    const t = await table([{ id: "hero", at: [4, 4] }, { id: "bandit", at: [5, 4], monster: "bandit", hp: 2 }, { id: "gone", at: [9, 4], monster: "bandit", hp: 0 }, { id: "gone2", at: [9, 5], monster: "bandit", hp: 0 }]);
    await t.hand();
    const ended = await t.post("/combats/fight/end-turn", { expectedCombatantId: "turn-hero" }, player);
    expect(ended.statusCode, ended.body.slice(0, 200)).toBe(200);
    await t.until(() => !t.combat().active, "the fight never ended");
    expect(t.store.state.chat.some((row) => /surrenders/.test(row.body))).toBe(true);
    expect(t.hp("hero")).toBe(30);
  });

  it("lets one creature run without ending the fight for the rest", async () => {
    const t = await table([{ id: "rat", at: [5, 4], monster: "giant-rat", hp: 2 }, { id: "hero", at: [4, 4] }, { id: "wolf", at: [18, 4], monster: "wolf" }, ...["a", "b", "c", "d"].map((id, index): Piece => ({ id, at: [10 + index, 8], monster: "wolf", hp: 0 }))], { d20: 2 });
    await t.hand();
    await t.until(() => t.combat().combatants[t.combat().turnIndex]?.id === "turn-hero" && !t.combat().combatants.some((row) => row.id === "turn-rat"), "the rat never left");
    expect(t.combat().active).toBe(true);
    expect(t.token("rat").x).toBeGreaterThan(5 * 50);
    expect(t.store.state.chat.some((row) => /rat has had enough and flees/.test(row.body))).toBe(true);
  });

  it("never walks out of a hero's reach while that hero can still strike", async () => {
    const round = async (spent: boolean) => {
      const t = await table([{ id: "wolf", at: [4, 4], monster: "wolf" }, { id: "guard", at: [5, 4] }, { id: "mage", at: [11, 4] }], {
        d20: 15, aiProvider: planner('{"orders":[{"creature":1,"target":3}]}'),
      });
      if (spent) t.actor("guard").data.rulesEngine = { reactions: { fight: { round: 1, turnIndex: 0, actorId: "guard", rollId: "opportunity" } } };
      await t.hand();
      await t.until(() => t.combat().turnIndex === 1, "the wolf never finished");
      return { x: t.token("wolf").x, guard: t.hp("guard"), mage: t.hp("mage"), asked: t.store.state.opportunityAttacks.length };
    };
    const held = await round(false);
    expect(held).toMatchObject({ x: 200, mage: 30, asked: 0 });
    expect(held.guard).toBeLessThan(30);
    vi.restoreAllMocks();
    // With that Reaction gone, the wolf goes where it was told.
    const free = await round(true);
    expect(free).toMatchObject({ guard: 30, asked: 0 });
    expect(free.mage).toBeLessThan(30);
  });

  it("respects a longer reach, and disengages instead of running when it is caught", async () => {
    const fallen = ["a", "b", "c", "d"].map((id, index): Piece => ({ id, at: [10 + index, 8], monster: "wolf", hp: 0 }));
    const t = await table([{ id: "rat", at: [3, 4], monster: "giant-rat", hp: 2 }, { id: "hero", at: [1, 4] }, { id: "wolf", at: [18, 4], monster: "wolf" }, ...fallen], { d20: 2 });
    const glaive = dnd5eSrdCompendiumEntry("glaive")!;
    t.store.state.items.push(createTimestamped("itm", { campaignId, systemId, actorId: "hero", type: "item", name: glaive.name, data: { ...structuredClone(glaive.data), compendiumId: glaive.id, equipped: true, quantity: 1 } }) as never);
    await t.hand();
    await t.until(() => !t.combat().combatants.some((row) => row.id === "turn-rat"), "the rat never left");
    // A walk of 30 feet, not a dash of 60.
    expect(t.token("rat").x).toBeGreaterThan(3 * 50);
    expect(Math.max(Math.abs(t.token("rat").x - 150), Math.abs(t.token("rat").y - 200))).toBeLessThanOrEqual(6 * 50);
    expect(t.store.state.opportunityAttacks).toEqual([]);
  });

  it("rolls to keep a spell going when a breath weapon hurts whoever holds it", async () => {
    const breathe = async (d20: number, unseen?: "dragon" | "both") => {
      const t = await table([{ id: "dragon", at: [4, 4], monster: "red-dragon-wyrmling" }, { id: "mage", at: [5, 4], hp: 100, maxHp: 100 }], { d20 });
      t.actor("mage").data.rulesEngine = { concentration: { rollId: "ward", sourceActorId: "mage", targetActorIds: [], startedAt: t.actor("mage").updatedAt } };
      if (unseen === "dragon") t.token("dragon").hidden = true;
      if (unseen === "both") {
        // Another player's hero is on a different floor, so they see nobody here.
        Object.assign(t.store.state.scenes.find((row) => row.id === "room")!, { levels: { links: [] }, visibilityMode: "dynamic" });
        t.store.state.members.push(createTimestamped("mem", { campaignId, userId: "usr_upstairs", role: "player" as const }));
      }
      await t.hand();
      await t.until(() => t.combat().turnIndex === 1, "the dragon never finished");
      expect(t.hp("mage")).toBeLessThan(100);
      const checks = t.store.state.rolls.filter((row) => row.actorId === "mage" && /concentration/i.test(row.label ?? ""));
      return { checks: checks.length, open: t.store.state.rolls.some((row) => row.visibility === "public"), holding: Boolean((t.actor("mage").data.rulesEngine as Record<string, unknown>).concentration), said: t.store.state.chat.filter((row) => row.visibility === "public").map((row) => row.body).join("\n") };
    };
    const lost = await breathe(2);
    expect(lost).toMatchObject({ checks: 1, holding: false });
    expect(lost.said).toContain("dragon uses Fire Breath!");
    vi.restoreAllMocks();
    expect(await breathe(20)).toMatchObject({ checks: 1, holding: true });
    vi.restoreAllMocks();
    // Nobody is told about a dragon they can't see.
    expect((await breathe(2, "dragon")).said).not.toMatch(/dragon|Fire Breath/);
    vi.restoreAllMocks();
    // Nor about a mage's saving throws on a floor they aren't on.
    const elsewhere = await breathe(2, "both");
    expect(elsewhere).toMatchObject({ checks: 1, holding: false, open: false });
    expect(elsewhere.said).not.toMatch(/mage|dragon/);
  });

  it("stops and says why when everyone is down", async () => {
    const t = await table([{ id: "ogre", at: [4, 4], monster: "ogre" }, { id: "hero", at: [5, 4], hp: 0 }]);
    await t.hand();
    await t.until(() => t.combat().monsterPilot?.problem, "it never stopped");
    expect(t.combat().monsterPilot?.problem).toMatch(/Everyone in the party is down/);
    expect(t.combat().active).toBe(true);
  });

  it("belongs to the GM", async () => {
    const t = await table([{ id: "hero", at: [4, 4] }, { id: "ogre", at: [9, 4], monster: "ogre" }]);
    expect((await t.hand("fair", player)).statusCode).toBe(403);
    expect((await t.hand("cruel")).statusCode).toBe(400);
    expect(t.combat().monsterPilot).toBeUndefined();
    await t.hand("tough");
    expect((await t.post("/combats/fight/monster-pilot", { enabled: false })).json().monsterPilot).toBeUndefined();
  });
});

describe("the assistant running a fight", () => {
  /** Calls run_combat once, then says what it got back. */
  function agent(input: object): AiProvider {
    let called = false;
    return { id: "fake", capabilities: { toolCalls: true }, async *stream(request: { surface?: string }): AsyncIterable<AiProviderEvent> {
      if (request.surface !== "agent_panel" || called) { yield { type: "message.completed", content: "{}" } as AiProviderEvent; return; }
      called = true;
      yield { type: "tool.started", toolName: "run_combat", input };
    } } as unknown as AiProvider;
  }
  const ask = (t: Awaited<ReturnType<typeof table>>, approvalMode: string) => t.post(`/campaigns/${campaignId}/ai/threads`, { prompt: "Start the fight and run the monsters", surface: "agent_panel", approvalMode, expectedUpdatedAt: t.store.state.campaigns.find((row) => row.id === campaignId)!.updatedAt });
  const pieces: Piece[] = [{ id: "ogre", at: [4, 4], monster: "ogre" }, { id: "hero", at: [5, 4] }];

  it("starts it with everyone on the scene, and the monsters play themselves", async () => {
    const t = await table(pieces, { aiProvider: agent({ action: "start", style: "gentle" }) });
    t.store.state.combats = [];
    t.store.save();
    t.store.flush();
    const answer = await ask(t, "auto");
    expect(answer.statusCode, answer.body.slice(0, 300)).toBeLessThan(300);
    const fight = () => t.store.state.combats.find((row) => row.active);
    expect(fight()?.monsterPilot).toMatchObject({ userId: gm, style: "gentle" });
    expect(fight()?.combatants.map((row) => row.actorId).sort()).toEqual(["hero", "ogre"]);
    await t.settles(() => fight()?.combatants[fight()!.turnIndex]?.actorId === "hero", "the ogre never passed the turn");
  });

  it("leaves starting a fight to someone who reviews every change", async () => {
    const t = await table(pieces, { aiProvider: agent({ action: "start" }) });
    t.store.state.combats = [];
    t.store.save();
    t.store.flush();
    const answer = await ask(t, "manual");
    expect(answer.body).toContain("approval_required");
    expect(t.store.state.combats).toHaveLength(0);
  });

  it("honors revoked auto-approval without taking away direct control of the monsters", async () => {
    const aiProvider: AiProvider = {
      id: "revoked-fight", label: "Revoked fight",
      async *stream() {
        const active = t.store.state.permissionGrants.find((row) => row.id === grant.id)!;
        active.permissions = active.permissions.filter((permission) => permission !== "ai.applyChanges");
        yield { type: "tool.started", toolName: "run_combat", input: { action: "monsters_on" } };
        yield { type: "message.completed", content: "Done" };
      },
    };
    const t = await table(pieces, { aiProvider, turn: 1 });
    const permissions: PermissionName[] = ["ai.use", "ai.proposeChanges", "ai.applyChanges", "combat.manage", "actor.update", "actor.readPrivate", "token.move", "dice.roll", "chat.write"];
    const grant = createTimestamped("grant", { campaignId, subjectType: "user" as const, subjectId: player, permissions });
    t.store.state.permissionGrants.push(grant);
    const answer = await t.post(`/campaigns/${campaignId}/ai/threads`, { prompt: "Run the monsters", surface: "agent_panel", approvalMode: "auto",
      expectedUpdatedAt: t.store.state.campaigns.find((row) => row.id === campaignId)!.updatedAt }, player);
    expect(answer.statusCode, answer.body).toBe(200);
    expect(t.store.state.aiToolCalls.find((call) => call.threadId === answer.json().thread.id)?.output).toMatchObject({ error: "missing_permission", permission: "ai.applyChanges" });
    expect(t.combat().monsterPilot).toBeUndefined();
    expect((await t.hand("gentle", player)).statusCode).toBe(200);
    expect(t.combat().monsterPilot).toEqual({ userId: player, style: "gentle" });
  });
});

describe("the ground monsters walk on", () => {
  it("counts the webs in the way, as the move itself will", async () => {
    const t = await table([{ id: "ogre", at: [1, 4], monster: "ogre" }, { id: "hero", at: [10, 4] }]);
    const scene = t.store.state.scenes.find((row) => row.id === "room")!;
    // Ice Storm leaves its ground slow until the next turn, without concentration to look after.
    t.store.state.combatZones.push(createTimestamped("zone", { id: "ice", campaignId, sceneId: "room", combatId: "fight", name: "Ice Storm", mapStamp: zoneMapStamp(scene), sourceStamp: "now",
      point: { x: 300, y: 225 }, spell: { id: "ice-storm" }, pending: [], seen: [], source: { kind: "spell", casterId: "hero", itemId: "storm", expiresAtRound: 3 } }) as never);
    const start = t.token("ogre").x;
    await t.hand();
    await t.until(() => t.combat().turnIndex === 1, "the ogre never passed the turn");
    expect(t.combat().monsterPilot?.problem).toBeUndefined();
    const moved = t.token("ogre").x - start;
    // Eight open squares would be 40 feet. The storm makes that impossible.
    expect(moved).toBeGreaterThan(0);
    expect(turnMovementUsed({ ...t.combat(), turnIndex: 0 }, t.token("ogre"))).toBeGreaterThan(moved / 10);
  });

  it("keeps a monster's rolls and lines from people who can't see its floor", async () => {
    const t = await table([{ id: "ogre", at: [4, 4], monster: "ogre" }, { id: "hero", at: [5, 4] }]);
    const scene = t.store.state.scenes.find((row) => row.id === "room")!;
    scene.levels = { links: [] };
    scene.visibilityMode = "dynamic";
    scene.walls = [{ id: "ceiling", kind: "wall", x1: 250, x2: 250, y1: 0, y2: 500, blocksVision: true, blocksMovement: false }];
    const before = { rolls: t.store.state.rolls.length, chat: t.store.state.chat.length };
    await t.hand();
    await t.until(() => t.combat().turnIndex === 1, "the ogre never passed the turn");
    expect(t.store.state.rolls.slice(before.rolls).filter((row) => row.visibility === "public")).toEqual([]);
    expect(t.store.state.chat.slice(before.chat).filter((row) => row.visibility === "public" && row.body.includes("ogre"))).toEqual([]);
  });

  it("gives distance back for an undo, not for walking home", async () => {
    const t = await table([{ id: "hero", at: [4, 4] }, { id: "ogre", at: [12, 4], monster: "ogre" }]);
    const scene = t.store.state.scenes.find((row) => row.id === "room")!;
    const used = () => turnMovementUsed(t.combat(), t.token("hero"));
    const walk = (x: number) => t.post("/scenes/room/tokens/move", { expectedSceneUpdatedAt: scene.updatedAt, changes: [{ tokenId: "tok-hero", x, y: 200, expectedUpdatedAt: t.token("hero").updatedAt }] }, player);
    await walk(300);
    expect(used()).toBe(10);
    const home = await walk(200);
    expect(used()).toBe(20);
    expect((await t.post("/scenes/room/tokens/move", home.json().undo, player)).statusCode).toBe(200);
    expect(t.token("hero").x).toBe(300);
    expect(used()).toBe(10);
    // A plain drag is undone with an ordinary token change.
    const undone = await t.app.inject({ method: "PATCH", url: "/api/v1/tokens/tok-hero", headers: { "x-user-id": player, "idempotency-key": randomUUID() },
      payload: { x: 200, y: 200, undo: true, expectedUpdatedAt: t.token("hero").updatedAt } });
    expect(undone.statusCode, undone.body).toBe(200);
    expect(undone.json()).not.toHaveProperty("undo");
    expect(used()).toBe(0);
  });
});

describe("ending a turn", () => {
  it.each(["seen", "on the GM layer", "hidden", "on another floor", "in sight on a map with floors"])("rolls the save of a creature %s for the right people", async (place) => {
    const t = await table([{ id: "ogre", at: [9, 4], monster: "ogre" }, { id: "hero", at: [4, 4] }]);
    t.actor("ogre").data.rulesEngine = { activeEffects: [{ id: "poison", label: "Poison", ownedConditionIds: ["poisoned"],
      schedule: { timing: "end_turn", anchorActorId: "ogre", nextRound: 1, repeatSave: { ability: "constitution", dc: 15, endsOn: "success" } } }] };
    if (place === "on the GM layer") t.token("ogre").layer = "gm";
    if (place === "hidden") t.token("ogre").hidden = true;
    const room = t.store.state.scenes.find((row) => row.id === "room")!;
    if (place.includes("floor")) room.levels = { links: [] };
    // Whoever is upstairs can't see down here.
    if (place === "on another floor") Object.assign(room, { visibilityMode: "dynamic", walls: [{ id: "ceiling", kind: "wall", x1: 350, x2: 350, y1: 0, y2: 500, blocksVision: true, blocksMovement: true }] });
    const before = { rolls: t.store.state.rolls.length, chat: t.store.state.chat.length };
    const ended = await t.post("/combats/fight/end-turn", { expectedCombatantId: "turn-ogre" });
    expect(ended.statusCode, ended.body).toBe(200);
    const visibility = place === "seen" || place.startsWith("in sight") ? "public" : "gm_only";
    expect(t.store.state.rolls.slice(before.rolls).map((row) => row.visibility)).toEqual([visibility]);
    expect(t.store.state.chat.slice(before.chat).map((row) => row.visibility)).toEqual([visibility]);
  });

  it("is refused from another workspace", async () => {
    const t = await table([{ id: "hero", at: [4, 4] }, { id: "ogre", at: [9, 4], monster: "ogre" }]);
    const { state } = t.store;
    state.organizations.push({ ...structuredClone(state.organizations[0]!), id: "org_second", name: "Second Tables" });
    state.organizationMembers.push({ ...structuredClone(state.organizationMembers.find((row) => row.userId === gm)!), id: "orgmem_second", organizationId: "org_second" });
    const { token, session } = createUserSession(t.store, gm);
    const end = () => t.app.inject({ method: "POST", url: "/api/v1/combats/fight/end-turn", headers: { "x-session-token": token, "idempotency-key": randomUUID() }, payload: { expectedCombatantId: "turn-hero" } });
    session.activeOrganizationId = "org_second";
    const refused = await end();
    expect(refused.statusCode, refused.body).toBe(403);
    expect(refused.json().message).toBe("Campaign belongs to a different active organization");
    expect(t.combat().turnIndex).toBe(0);
    session.activeOrganizationId = "org_demo";
    expect((await end()).statusCode).toBe(200);
  });

  it("is for whoever plays the creature, once", async () => {
    const t = await table([{ id: "hero", at: [4, 4] }, { id: "ogre", at: [9, 4], monster: "ogre" }]);
    expect((await t.post("/combats/fight/end-turn", { expectedCombatantId: "turn-ogre" }, player)).statusCode).toBe(409);
    expect((await t.post("/combats/fight/end-turn", { expectedCombatantId: "turn-hero" }, player)).statusCode).toBe(200);
    expect(t.combat().turnIndex).toBe(1);
    expect((await t.post("/combats/fight/end-turn", { expectedCombatantId: "turn-hero" }, player)).statusCode).toBe(409);
    expect((await t.post("/combats/fight/end-turn", { expectedCombatantId: "turn-ogre" }, player)).statusCode).toBe(403);
  });
});
