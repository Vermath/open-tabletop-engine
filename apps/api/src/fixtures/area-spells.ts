import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Socket } from "node:net";
import type { AreaSpell, AreaSpellAim, AreaSpellReceipt, AreaSpellRulings, CombatZone } from "@open-tabletop/api-contracts";
import { createTimestamped, seedState, type Actor, type Combat, type EngineState, type Item } from "@open-tabletop/core";
import { dnd5eSrdCompendiumEntry } from "@open-tabletop/system-sdk";
import type { LightMyRequestResponse } from "fastify";
import { afterEach, expect } from "vitest";
import { buildApp } from "../app.js";
import { SqliteStateStore } from "../sqlite-store.js";
import { MemoryStateStore } from "../store.js";
import { wsUpgradeContext } from "./websocket-upgrade.js";

export const gm = "usr_demo_gm", player = "usr_demo_player", peer = "counter-player", third = "other-player";
export const campaignId = "camp_demo", campaign = "/api/v1/campaigns/" + campaignId;
const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });

export async function reopen(state: EngineState) {
  const dir = mkdtempSync(join(tmpdir(), "otte-cast-"));
  const file = join(dir, "campaign.sqlite");
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const first = new SqliteStateStore(file, { seedDemo: false });
  try {
    first.replace(structuredClone(state));
    first.flush();
  } finally { first.close(); }
  const reopened = new SqliteStateStore(file);
  cleanups.push(() => reopened.close());
  const app = await buildApp({ store: reopened });
  cleanups.push(() => app.close());
  return { app, reopened };
}

export async function table() {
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
    return response.json() as { areaSpells: AreaSpell[]; combatZones: CombatZone[]; tokens: typeof state.tokens; chat: typeof state.chat; rolls: typeof state.rolls };
  };
  const pending = async (userId = gm) => (await snapshot(userId)).areaSpells[0]!;
  const post = (userId: string, payload: object, key: string = randomUUID()): Promise<LightMyRequestResponse> =>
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
  const watch = async (userId: string, topic = "areaSpell.updated") => {
    await app.ready();
    const client = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + userId, wsUpgradeContext(client));
    cleanups.push(() => { ws.terminate(); client.destroy(); });
    const events: unknown[] = [];
    ws.on("message", (raw: unknown) => {
      const event = JSON.parse(String(raw));
      if (event.type === topic) events.push(event.payload);
    });
    return events;
  };
  return { store, state, scene, actor, learn, guard, hidden, protectedTarget, caster, origin, spell, initiative,
    app, snapshot, pending, post, success, aim, start, watch };
}

export const version = (entry: AreaSpell) => ({ id: entry.id, expectedUpdatedAt: entry.updatedAt });
export const roll = (entry: AreaSpell, rulings: AreaSpellRulings = {}, applyNow = false) => ({ ...version(entry), action: "roll", rulings, applyNow });
export const apply = (entry: AreaSpell) => ({ ...version(entry), action: "apply" });
export const health = (target: Actor) => (target.data.hp as { current: number }).current;
