import { randomUUID } from "node:crypto";
import type { LightMyRequestResponse } from "fastify";
import { afterEach, vi } from "vitest";
import { createTimestamped, seedState, type Actor, type Item, type Combat, type CombatAction } from "@open-tabletop/core";
import { dnd5eSrdNaturalD20FromRollTerms } from "@open-tabletop/system-sdk";
import * as dice from "../fair-dice.js";
import { buildApp } from "../app.js";
import { MemoryStateStore } from "../store.js";

export const gm = "usr_demo_gm", player = "usr_demo_player";
export const campaignId = "camp_demo", systemId = "dnd-5e-srd";
export const base = "/api/v1/campaigns/" + campaignId;
export const route = base + "/systems/" + systemId + "/actors/hero/roll";
export const request = { rollId: "item-sword-attack", strike: true, consumeResources: true, targetActorId: "foe" };
const close: Array<() => Promise<void>> = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (close.length) await close.pop()!();
});

export async function duel(...rolls: number[]) {
  const fair = dice.rollFormulaWithFairness;
  const generated = vi.spyOn(dice, "rollFormulaWithFairness").mockImplementation((formula) => {
    const desired = formula.includes("d20") ? rolls.shift() : undefined;
    for (let i = 0; i < 500; i++) {
      const result = fair(formula, { serverSeed: "strike-" + i });
      if (!desired || dnd5eSrdNaturalD20FromRollTerms(result.rolled.terms) === desired) return result;
    }
    throw new Error("Test roll unavailable");
  });
  const state = seedState();
  function fighter(id: string, ownerUserId: string): Actor {
    return createTimestamped("act", { id, campaignId, systemId, ownerUserId, name: id, type: "character", permissions: {},
      data: { class: "Fighter", level: 1, attributes: { strength: 18, constitution: 10, dexterity: 10 }, hp: { current: 30, max: 30 } },
    });
  }
  const hero = fighter("hero", player);
  const foe = fighter("foe", gm);
  const blade: Item = createTimestamped("itm", { id: "sword", campaignId, systemId, actorId: hero.id, type: "item",
    name: "Moonblade", data: { category: "weapon", damage: "1d8", damageType: "slashing", ability: "strength", equipped: true } });
  const combat: Combat = createTimestamped("cmb", { id: "fight", campaignId, active: true, round: 1, turnIndex: 0,
    combatants: [hero, foe].map(({ id, name }, index) => ({ id: "turn-" + id, name, actorId: id, tokenId: "tok-" + id, initiative: 15 - index, defeated: false })) });
  state.combats = [combat];
  state.actors.push(hero, foe);
  state.items.push(blade);
  const store = new MemoryStateStore(state);
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  close.push(() => app.close());
  const post = (url: string, payload: object, user = gm, key: string = randomUUID()): Promise<LightMyRequestResponse> =>
    app.inject({ method: "POST", url, headers: { "x-user-id": user, "idempotency-key": key }, payload });
  const expectedUpdatedAt = hero.updatedAt;
  const key = randomUUID();
  function review(user = gm, options = {}) { return post(route, { ...request, ...options, prepare: true, expectedUpdatedAt }, user, key); }
  function apply(user = gm) { return post(route, { preparedPreviewKey: key, expectedUpdatedAt }, user, "commit-strike"); }
  function confirm(action: CombatAction) {
    return post("/api/v1/combats/fight/actions/" + action.id + "/confirm", {
      expectedUpdatedAt: action.expectedCombatUpdatedAt,
      expectedActorUpdatedAt: action.expectedActorUpdatedAt,
      expectedItemUpdatedAt: action.expectedItemUpdatedAt,
    }, gm, "confirm-strike");
  }
  function actor(id: string) { return store.state.actors.find((entry) => entry.id === id)!; }
  return { store, generated, actor, app, post, review, apply, confirm, key, expectedUpdatedAt };
}
