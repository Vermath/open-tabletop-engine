import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTimestamped, type Actor, type Combat } from "@open-tabletop/core";
import { dnd5eSrdMonsterActorData } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { buildApp as buildHost } from "./app.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore } from "./store.js";

const gm = { "x-user-id": "usr_demo_gm" };
const observer = { "x-user-id": "usr_demo_observer" };

function monsterActor(): Actor {
  return createTimestamped("act", {
    id: "act_legendary_api",
    campaignId: "camp_demo",
    systemId: "dnd-5e-srd",
    ownerUserId: "usr_demo_gm",
    type: "monster",
    name: "API Aboleth",
    data: dnd5eSrdMonsterActorData("aboleth")!,
    permissions: {}
  }) satisfies Actor;
}

function supportingActor(id: string, name: string): Actor {
  return createTimestamped("act", {
    id,
    campaignId: "camp_demo",
    systemId: "dnd-5e-srd",
    ownerUserId: "usr_demo_gm",
    type: "character",
    name,
    data: { hp: { current: 10, max: 10 }, conditions: [] },
    permissions: {}
  }) satisfies Actor;
}

describe("legendary-action combat API", () => {
  it("persists between-turn prompts, enforces permissions/revisions/idempotency, spends, and resets", async () => {
    const store = new MemoryStateStore();
    const legendary = monsterActor();
    const other = supportingActor("act_legendary_other", "Other");
    const third = supportingActor("act_legendary_third", "Third");
    store.state.users.push(createTimestamped("usr", { id: "usr_demo_observer", displayName: "Demo Observer", email: "observer@example.test" }));
    store.state.organizationMembers.push(createTimestamped("orgmem", { organizationId: "org_demo", userId: "usr_demo_observer", role: "member" as const }));
    store.state.members.push(createTimestamped("mem", { campaignId: "camp_demo", userId: "usr_demo_observer", role: "observer" as const }));
    store.state.actors.push(legendary, other, third);
    const combat = createTimestamped("cmb", {
      id: "cmb_legendary_api",
      campaignId: "camp_demo",
      active: true,
      round: 1,
      turnIndex: 1,
      combatants: [
        { id: "cmbt_legendary_api", tokenId: "tok_legendary_api", actorId: legendary.id, name: legendary.name, initiative: 20, defeated: false },
        { id: "cmbt_legendary_other", tokenId: "tok_legendary_other", actorId: other.id, name: other.name, initiative: 15, defeated: false },
        { id: "cmbt_legendary_third", tokenId: "tok_legendary_third", actorId: third.id, name: third.name, initiative: 10, defeated: false }
      ]
    }) satisfies Combat;
    store.state.combats.push(combat);
    const app = await buildApp({ store });
    try {
      const advanced = await app.inject({ method: "PATCH", url: `/api/v1/combats/${combat.id}`, headers: gm, payload: { turnIndex: 2, expectedUpdatedAt: combat.updatedAt } });
      expect(advanced.statusCode, advanced.body).toBe(200);
      const betweenTurns = advanced.json() as Combat;
      expect(betweenTurns.legendaryActionPrompts).toEqual([expect.objectContaining({ actorId: legendary.id, remainingUses: 3, maximumUses: 3, options: expect.arrayContaining(["Lash", "Psychic Drain"]), resolution: "reviewed-manual" })]);
      const prompt = betweenTurns.legendaryActionPrompts![0]!;
      const currentActor = store.state.actors.find((actor) => actor.id === legendary.id)!;

      const hidden = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/combats", headers: observer });
      expect((hidden.json() as Combat[]).find((candidate) => candidate.id === combat.id)?.legendaryActionPrompts).toEqual([]);
      const denied = await app.inject({
        method: "POST",
        url: `/api/v1/combats/${combat.id}/legendary-actions/${legendary.id}/spend`,
        headers: { ...observer, "idempotency-key": "legendary-denied" },
        payload: { promptId: prompt.id, optionName: "Lash", cost: 1, expectedActorUpdatedAt: currentActor.updatedAt, expectedCombatUpdatedAt: betweenTurns.updatedAt }
      });
      expect(denied.statusCode).toBe(403);

      const request = {
        promptId: prompt.id,
        optionName: "Psychic Drain",
        cost: 2,
        expectedActorUpdatedAt: currentActor.updatedAt,
        expectedCombatUpdatedAt: betweenTurns.updatedAt
      };
      const spent = await app.inject({ method: "POST", url: `/api/v1/combats/${combat.id}/legendary-actions/${legendary.id}/spend`, headers: { ...gm, "idempotency-key": "legendary-spend" }, payload: request });
      expect(spent.statusCode, spent.body).toBe(200);
      expect(spent.json()).toMatchObject({ use: { actorId: legendary.id, optionName: "Psychic Drain", cost: 2, remainingUses: 1, maximumUses: 3 }, combat: { legendaryActionPrompts: [{ id: prompt.id, remainingUses: 1 }] } });
      const replay = await app.inject({ method: "POST", url: `/api/v1/combats/${combat.id}/legendary-actions/${legendary.id}/spend`, headers: { ...gm, "idempotency-key": "legendary-spend" }, payload: request });
      expect(replay.statusCode).toBe(200);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json().use.id).toBe(spent.json().use.id);

      const stale = await app.inject({ method: "POST", url: `/api/v1/combats/${combat.id}/legendary-actions/${legendary.id}/spend`, headers: { ...gm, "idempotency-key": "legendary-stale" }, payload: request });
      expect(stale.statusCode).toBe(409);

      const afterSpendCombat = store.state.combats.find((candidate) => candidate.id === combat.id)!;
      const duplicate = await app.inject({
        method: "POST", url: `/api/v1/combats/${combat.id}/legendary-actions/${legendary.id}/spend`,
        headers: { ...gm, "idempotency-key": "legendary-second-use" },
        payload: { ...request, optionName: "Lash", cost: 1, expectedActorUpdatedAt: currentActor.updatedAt, expectedCombatUpdatedAt: afterSpendCombat.updatedAt },
      });
      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.json().message).toContain("opportunity");
      const ownTurn = await app.inject({ method: "PATCH", url: `/api/v1/combats/${combat.id}`, headers: gm, payload: { round: 2, turnIndex: 0, expectedUpdatedAt: afterSpendCombat.updatedAt } });
      expect(ownTurn.statusCode, ownTurn.body).toBe(200);
      expect(ownTurn.json().legendaryActionPrompts).toEqual([]);
      const afterOwn = ownTurn.json() as Combat;
      const otherTurn = await app.inject({ method: "PATCH", url: `/api/v1/combats/${combat.id}`, headers: gm, payload: { turnIndex: 1, expectedUpdatedAt: afterOwn.updatedAt } });
      expect(otherTurn.statusCode, otherTurn.body).toBe(200);
      const afterOther = otherTurn.json() as Combat;
      const nextBoundary = await app.inject({ method: "PATCH", url: `/api/v1/combats/${combat.id}`, headers: gm, payload: { turnIndex: 2, expectedUpdatedAt: afterOther.updatedAt } });
      expect(nextBoundary.statusCode, nextBoundary.body).toBe(200);
      expect(nextBoundary.json().legendaryActionPrompts).toEqual([expect.objectContaining({ actorId: legendary.id, remainingUses: 3, maximumUses: 3 })]);

      expect(store.state.auditLogs).toContainEqual(expect.objectContaining({ action: "combat.legendaryActionSpent", targetId: combat.id, after: expect.objectContaining({ actorId: legendary.id, cost: 2, remainingUses: 1 }) }));
    } finally {
      await app.close();
    }
  }, 20_000);

  it("keeps a duel's closing strike private, atomic, and retryable after a SQLite restart", async () => {
    const dir = mkdtempSync(join(tmpdir(), "otte-duel-"));
    const file = join(dir, "campaign.sqlite");
    let store = new SqliteStateStore(file);
    let app = await buildHost({ store });
    const player = { "x-user-id": "usr_demo_player" };
    const monster = monsterActor();
    const target = supportingActor("act_hero", "Hero");
    const combat: Combat = createTimestamped("cmb", {
      id: "cmb_duel", campaignId: "camp_demo", active: true, round: 1, turnIndex: 0,
      combatants: [target, monster].map(({ id, name }, i) => ({
        id: "turn-" + id, tokenId: "token-" + id, actorId: id, name, initiative: 18 - i, defeated: false,
      })),
    });
    // A previous reaction still protects the target until their next turn.
    target.data.rulesEngine = { reactions: { [combat.id]: { actorId: target.id, rollId: "spell-protection-effect", shield: true } } };
    const url = "/api/v1/combats/" + combat.id;
    const route = url + "/legendary-actions/" + monster.id + "/spend";
    const get = async (url: string, headers = gm) => {
      const response = await app.inject({ method: "GET", url, headers });
      expect(response.statusCode, response.body).toBe(200);
      return response.json();
    };
    const post = (key: string, payload: object, headers = gm) => app.inject({
      method: "POST", url: route, headers: { ...headers, "idempotency-key": key }, payload,
    });
    try {
      for (const row of store.state.combats) row.active = false;
      store.state.actors.push(monster, target);
      store.state.combats.push(combat);
      store.save();
      const list = "/api/v1/campaigns/camp_demo/combats";
      const snapshot = "/api/v1/campaigns/camp_demo/snapshot";
      const read = async (headers = gm) => (await get(list, headers) as Combat[]).find((row) => row.id === combat.id)!;
      const prompt = (await read()).turnPresentation!.legendaryAction!;
      expect(prompt).toMatchObject({
        actorId: monster.id, atTurnEnd: true, inLairUses: 4, remainingUses: 3,
        strikes: [{ name: "Tentacle", optionName: "Lash", attackBonus: 9 }],
      });
      expect((await read(player)).turnPresentation).not.toHaveProperty("legendaryAction");
      expect(store.state.combats.find((row) => row.id === combat.id)).not.toHaveProperty("turnPresentation");
      const strike = { name: "Tentacle", targetActorId: target.id, expectedTargetUpdatedAt: target.updatedAt, mode: "advantage" };
      const payload = {
        promptId: prompt.id, optionName: "Lash", cost: 1, inLair: true, strike,
        expectedActorUpdatedAt: monster.updatedAt, expectedCombatUpdatedAt: combat.updatedAt,
      };
      expect((await post("duel-denied", payload, player)).statusCode).toBe(403);
      expect((await post("duel-stale", { ...payload, strike: { ...strike, expectedTargetUpdatedAt: "1970-01-01T00:00:00.000Z" } })).statusCode).toBe(409);
      expect((await post("duel-option", { ...payload, optionName: "Unknown option" })).statusCode).toBe(400);
      expect((await post("duel-cost", { ...payload, cost: 2 })).statusCode).toBe(400);
      expect((await post("duel-alter", { ...payload, strike: { ...strike, attackBonus: 200 } })).statusCode).toBe(400);
      expect((await post("duel-self", { ...payload, strike: { ...strike, targetActorId: monster.id } })).statusCode).toBe(404);
      expect((await read()).turnPresentation?.legendaryAction).toEqual(prompt);

      const reply = await post("duel-spend", payload);
      expect(reply.statusCode, reply.body).toBe(200);
      const { use, actor, combat: spent } = reply.json();
      expect(use).toMatchObject({ remainingUses: 3, maximumUses: 4, strike: { ...strike, attackBonus: 9, armorClass: 15 } });
      expect(use.strike.dice).toHaveLength(2);
      expect(use.strike.total).toBe(Math.max(...use.strike.dice) + 9);
      expect(use.strike.components).toEqual(use.strike.hit ? [expect.objectContaining({ damageType: "bludgeoning" })] : []);
      expect(store.state.actors.find((row) => row.id === target.id)?.data.hp).toEqual({ current: 10, max: 10 });
      expect(spent.turnPresentation).not.toHaveProperty("legendaryAction");
      expect((await get(url + "/audit"))[0].after.strike).toEqual(use.strike);
      expect((await get(snapshot)).bundled.combatAudit[0].after.strike).toEqual(use.strike);
      expect(await get(url + "/audit", player)).toEqual([]);
      expect((await get(snapshot, player)).bundled.combatAudit).toEqual([]);
      await app.close();
      store.close();
      store = new SqliteStateStore(file);
      app = await buildHost({ store });
      expect((await read()).turnPresentation).not.toHaveProperty("legendaryAction");
      const replay = await post("duel-spend", payload);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json().use).toEqual(use);
      expect((await post("duel-repeat", {
        ...payload, expectedActorUpdatedAt: actor.updatedAt, expectedCombatUpdatedAt: spent.updatedAt,
      })).statusCode).toBe(409);
      let revision = spent.updatedAt;
      for (const [turnIndex, round] of [[1, 1], [0, 2]] as const) {
        const response = await app.inject({
          method: "PATCH", url, headers: { ...gm, "idempotency-key": "duel-next-" + round },
          payload: { turnIndex, round, expectedUpdatedAt: revision },
        });
        expect(response.statusCode, response.body).toBe(200);
        revision = response.json().updatedAt;
      }
      expect((await read()).turnPresentation?.legendaryAction).toMatchObject({ remainingUses: 4, maximumUses: 4 });
    } finally {
      await app.close();
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);
});
