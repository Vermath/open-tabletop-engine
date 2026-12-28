import { createTimestamped, type Actor, type Combat, type Item } from "@open-tabletop/core";
import { dnd5eSrdCompendiumEntry, grantDnd5eSrdContinuations } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { MemoryStateStore } from "./store.js";

const gm = { "x-user-id": "usr_demo_gm" };

function fixtures(store: MemoryStateStore) {
  const actor = createTimestamped("act", {
    id: "act_action_ledger",
    campaignId: "camp_demo",
    systemId: "dnd-5e-srd",
    ownerUserId: "usr_demo_gm",
    type: "character" as const,
    name: "Ledger Fighter",
    permissions: {},
    data: {
      class: "Fighter",
      level: 5,
      attributes: { strength: 18, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 10, charisma: 10 },
      hp: { current: 44, max: 44 },
      armorClass: 18,
      resources: { secondWind: { current: 2, max: 2, recovery: "short" }, actionSurge: { current: 1, max: 1, recovery: "short" } },
    },
  }) satisfies Actor;
  const weapon = createTimestamped("itm", {
    id: "itm_action_ledger_longsword",
    campaignId: actor.campaignId,
    systemId: actor.systemId,
    actorId: actor.id,
    type: "item" as const,
    name: "Longsword",
    data: { category: "weapon", damage: "1d8", versatileDamage: "1d10", ability: "strength", equipped: true },
  }) satisfies Item;
  const combat = createTimestamped("cmb", {
    id: "cmb_action_ledger",
    campaignId: actor.campaignId,
    active: true,
    round: 1,
    turnIndex: 0,
    combatants: [{ id: "cmbt_action_ledger", tokenId: "tok_action_ledger", actorId: actor.id, name: actor.name, initiative: 20, defeated: false, conditions: [] }],
  }) satisfies Combat;
  store.state.actors.push(actor);
  store.state.items.push(weapon);
  store.state.combats.push(combat);
  return { actor, combat, attackRollId: `item-${weapon.id}-attack` };
}

async function prepare(
  app: Awaited<ReturnType<typeof buildApp>>,
  route: string,
  key: string,
  payload: Record<string, unknown>,
) {
  return app.inject({ method: "POST", url: route, headers: { ...gm, "idempotency-key": `${key}-prepare` }, payload: { ...payload, prepare: true } });
}

type PreparedActionBody = {
  preparation: {
    preparedPreviewKey: string;
    sourceActorId: string;
    revisions: { actorUpdatedAt: Record<string, string> };
  };
};

async function commit(
  app: Awaited<ReturnType<typeof buildApp>>,
  route: string,
  key: string,
  body: PreparedActionBody,
) {
  return app.inject({
    method: "POST",
    url: route,
    headers: { ...gm, "idempotency-key": `${key}-commit` },
    payload: {
      preparedPreviewKey: body.preparation.preparedPreviewKey,
      expectedUpdatedAt: body.preparation.revisions.actorUpdatedAt[body.preparation.sourceActorId],
    },
  });
}

describe("server-owned D&D standard Action ledger", () => {
  it("allows Second Wind and Tactical Mind resource spends before the same-turn Attack", async () => {
    const store = new MemoryStateStore();
    const { actor, attackRollId } = fixtures(store);
    const app = await buildApp({ store });
    const route = `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${actor.id}/roll`;

    try {
      const secondWindPrepared = await prepare(app, route, "action-ledger-second-wind", { rollId: "feature-second-wind-healing", consumeResources: true });
      expect(secondWindPrepared.statusCode).toBe(200);
      expect(secondWindPrepared.json().resolution).toMatchObject({
        action: { kind: "bonusAction", metadata: { action: "Bonus Action" } },
        resourceConsumption: [{ key: "secondWind", amount: 1, remaining: 1 }],
        auditEvents: expect.arrayContaining([expect.objectContaining({ code: "bonus_action.used" })]),
      });
      const secondWindCommitted = await commit(app, route, "action-ledger-second-wind", secondWindPrepared.json() as PreparedActionBody);
      expect(secondWindCommitted.statusCode).toBe(200);
      expect(secondWindCommitted.json().usage.consumed).toContainEqual(expect.objectContaining({ key: "secondWind", amount: 1, remaining: 1 }));

      const failedCheck = await app.inject({ method: "POST", url: route, headers: gm, payload: { rollId: "ability-strength" } });
      expect(failedCheck.statusCode).toBe(200);
      const failedRoll = failedCheck.json().roll as { id: string; total: number };
      const tacticalMindPrepared = await prepare(app, route, "action-ledger-tactical-mind", { rollId: "feature-tactical-mind-bonus", consumeResources: true, tacticalMindCheck: { failedCheckRollId: failedRoll.id, dc: failedRoll.total + 1 } });
      expect(tacticalMindPrepared.statusCode).toBe(200);
      expect(tacticalMindPrepared.json().resolution).toMatchObject({
        action: { kind: "free", metadata: { activation: "free" } },
        resourceConsumption: [{ key: "secondWind", amount: 1, remaining: 0 }],
        tacticalMind: { failedCheckRollId: failedRoll.id, success: true, resourceSpent: true },
      });
      expect(tacticalMindPrepared.json().resolution.auditEvents).not.toContainEqual(expect.objectContaining({ code: "action.used" }));
      expect(tacticalMindPrepared.json().resolution.auditEvents).not.toContainEqual(expect.objectContaining({ code: "bonus_action.used" }));
      const tacticalMindCommitted = await commit(app, route, "action-ledger-tactical-mind", tacticalMindPrepared.json() as PreparedActionBody);
      expect(tacticalMindCommitted.statusCode).toBe(200);
      expect(tacticalMindCommitted.json().usage.consumed).toContainEqual(expect.objectContaining({ key: "secondWind", amount: 1, remaining: 0 }));

      const attackPrepared = await prepare(app, route, "action-ledger-after-features", { rollId: attackRollId });
      expect(attackPrepared.statusCode).toBe(200);
      expect(attackPrepared.json().resolution.action).toMatchObject({ kind: "action", ledger: { actionsUsed: 1, actionSurgeGrants: 0 } });
      const attackCommitted = await commit(app, route, "action-ledger-after-features", attackPrepared.json() as PreparedActionBody);
      expect(attackCommitted.statusCode).toBe(200);
      expect(attackCommitted.json().resolution.action.ledger).toMatchObject({ actionsUsed: 1, actionSurgeGrants: 0 });
    } finally {
      await app.close();
    }
  });

  it("checks an owned character's roll audience again before preparing or spending Tactical Mind", async () => {
    const store = new MemoryStateStore();
    const { actor } = fixtures(store);
    const player = "usr_demo_player";
    actor.ownerUserId = player;
    const app = await buildApp({ store });
    const route = `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${actor.id}/roll`;
    const headers = (key: string) => ({ "x-user-id": player, "idempotency-key": key });
    const review = (failedCheckRollId: string, key: string) => app.inject({
      method: "POST", url: route, headers: headers(key), payload: {
        rollId: "feature-tactical-mind-bonus", consumeResources: true, prepare: true,
        tacticalMindCheck: { failedCheckRollId, dc: 100 },
      },
    });
    try {
      const hidden = await app.inject({ method: "POST", url: route, headers: gm, payload: { rollId: "ability-wisdom", visibility: "gm_only" } });
      expect(hidden.statusCode, hidden.body).toBe(200);
      const missing = await review("unknown-check", "missing-check");
      const denied = await review(hidden.json().roll.id, "private-check");
      expect(denied.statusCode, denied.body).toBe(400);
      expect(denied.json()).toEqual(missing.json());
      expect(denied.json().message).toContain("not found for this actor");

      const shared = await app.inject({ method: "POST", url: route, headers: gm, payload: { rollId: "ability-wisdom", visibility: "public" } });
      expect(shared.statusCode, shared.body).toBe(200);
      const { id, total } = shared.json().roll;
      const ready = await review(id, "visible-check");
      expect(ready.statusCode, ready.body).toBe(200);
      expect(ready.json().resolution.tacticalMind).toMatchObject({ failedCheckRollId: id, failedCheckTotal: total });

      const retry = await review(id, "visible-check");
      expect(retry.headers["idempotency-replayed"]).toBe("true");
      expect(retry.json()).toEqual(ready.json());

      // Stored legacy links can be more restrictive than the roll itself.
      const link = store.state.chat.find((message) => message.rollId === id)!;
      link.visibility = "gm_only";
      store.save();
      store.flush();
      const revoked = await review(id, "visible-check");
      expect(revoked.statusCode, revoked.body).toBe(403);
      expect(revoked.headers["idempotency-replayed"]).toBeUndefined();
      expect(revoked.body).not.toContain("failedCheckTotal");
      const { preparation } = ready.json<PreparedActionBody>();
      const stale = await app.inject({
        method: "POST", url: route, headers: headers("no-longer-visible"),
        payload: { preparedPreviewKey: preparation.preparedPreviewKey, expectedUpdatedAt: preparation.revisions.actorUpdatedAt[actor.id] },
      });
      expect(stale.statusCode, stale.body).toBe(400);
      expect(stale.json()).toEqual(missing.json());
      expect(store.state.rolls.map((roll) => roll.id)).toEqual([hidden.json().roll.id, id]);
      expect(actor.data.resources.secondWind.current).toBe(2);
    } finally {
      await app.close();
    }
  });

  it("replays the same public actor result only while the caller can read the included sheet and roll", async () => {
    const store = new MemoryStateStore();
    const { actor } = fixtures(store);
    actor.ownerUserId = "usr_demo_player";
    const app = await buildApp({ store });
    const request = () => app.inject({
      method: "POST", url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${actor.id}/roll`,
      headers: { "x-user-id": "usr_demo_player", "idempotency-key": "shared-wisdom" },
      payload: { rollId: "ability-wisdom", visibility: "public" },
    });
    try {
      const initial = await request();
      expect(initial.statusCode, initial.body).toBe(200);
      const firstRetry = await request();
      expect(firstRetry.headers["idempotency-replayed"]).toBe("true");
      expect(firstRetry.json()).toEqual(initial.json());
      const roll = store.state.rolls.find((row) => row.id === initial.json().roll.id)!;
      roll.requiresChatModeration = true;
      const guarded = await request();
      expect(guarded.statusCode, guarded.body).toBe(403);
      expect(guarded.body).not.toContain(roll.id);
      delete roll.requiresChatModeration;
      actor.ownerUserId = "usr_demo_gm";
      const revoked = await request();
      expect(revoked.statusCode).toBe(403);
      expect(revoked.json().message).toContain("actor.readPrivate");
      expect(revoked.body).not.toContain("Ledger Fighter");
      expect(store.state.rolls).toHaveLength(1);
      expect(store.state.chat).toHaveLength(1);
    } finally {
      await app.close();
    }
  });

  it("rechecks private target data on a damage retry without spending or rolling again", async () => {
    const store = new MemoryStateStore();
    const { actor, attackRollId } = fixtures(store);
    actor.ownerUserId = "usr_demo_player";
    const target = { ...structuredClone(actor), id: "actor_target", name: "Training partner" };
    store.state.actors.push(target);
    store.state.combats = [];
    const app = await buildApp({ store });
    const url = `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${actor.id}/roll`;
    const headers = (key: string) => ({ "x-user-id": "usr_demo_player", "idempotency-key": key });
    try {
      const review = await app.inject({
        method: "POST", url, headers: headers("target-review"),
        payload: { rollId: attackRollId.replace(/-attack$/, "-damage"), prepare: true, applyEffect: true, targetActorId: target.id },
      });
      expect(review.statusCode, review.body).toBe(200);
      expect(review.json().resolution.actorUpdates).toContainEqual(expect.objectContaining({ actorId: target.id }));
      const { preparation } = review.json<PreparedActionBody>();
      const apply = () => app.inject({
        method: "POST", url, headers: headers("target-commit"),
        payload: { preparedPreviewKey: preparation.preparedPreviewKey, expectedUpdatedAt: preparation.revisions.actorUpdatedAt[actor.id] },
      });
      const applied = await apply();
      expect(applied.statusCode, applied.body).toBe(200);
      expect((await apply()).headers["idempotency-replayed"]).toBe("true");
      const count = store.state.rolls.length;
      const hp = target.data.hp.current;
      target.ownerUserId = "usr_demo_gm";
      const revoked = await apply();
      expect(revoked.statusCode, revoked.body).toBe(403);
      expect(revoked.body).not.toContain(target.name);
      expect(target.data.hp.current).toBe(hp);
      expect(store.state.rolls).toHaveLength(count);
    } finally {
      await app.close();
    }
  });

  it("refunds a failed Tactical Mind attempt, records it once, and spends only on a later success", async () => {
    const store = new MemoryStateStore();
    const { actor } = fixtures(store);
    const app = await buildApp({ store });
    const route = `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${actor.id}/roll`;

    try {
      const withoutResource = await app.inject({ method: "POST", url: route, headers: gm, payload: { rollId: "feature-tactical-mind-bonus" } });
      expect(withoutResource.statusCode).toBe(400);
      expect(withoutResource.json().message).toContain("reviewed Second Wind resource use");
      const withoutContext = await prepare(app, route, "tactical-mind-no-context", { rollId: "feature-tactical-mind-bonus", consumeResources: true });
      expect(withoutContext.statusCode).toBe(400);
      expect(withoutContext.json().message).toContain("failed ability check");
      const savingThrow = await app.inject({ method: "POST", url: route, headers: gm, payload: { rollId: "save-strength" } });
      expect(savingThrow.statusCode).toBe(200);
      const savingThrowRoll = savingThrow.json().roll as { id: string; total: number };
      const nonCheckContext = await prepare(app, route, "tactical-mind-saving-throw", { rollId: "feature-tactical-mind-bonus", consumeResources: true, tacticalMindCheck: { failedCheckRollId: savingThrowRoll.id, dc: savingThrowRoll.total + 1 } });
      expect(nonCheckContext.statusCode).toBe(400);
      expect(nonCheckContext.json().message).toContain("ability, skill, or tool check");

      const earlierCheck = await app.inject({ method: "POST", url: route, headers: gm, payload: { rollId: "ability-dexterity" } });
      const failedCheck = await app.inject({ method: "POST", url: route, headers: gm, payload: { rollId: "skill-athletics" } });
      expect(earlierCheck.statusCode).toBe(200);
      expect(failedCheck.statusCode).toBe(200);
      const earlierRoll = earlierCheck.json().roll as { id: string; total: number };
      const failedRoll = failedCheck.json().roll as { id: string; total: number };
      const staleContext = await prepare(app, route, "tactical-mind-stale-check", { rollId: "feature-tactical-mind-bonus", consumeResources: true, tacticalMindCheck: { failedCheckRollId: earlierRoll.id, dc: earlierRoll.total + 1 } });
      expect(staleContext.statusCode).toBe(409);
      expect(staleContext.json().message).toContain("most recent ability check");

      const failedPrepared = await prepare(app, route, "tactical-mind-refund", { rollId: "feature-tactical-mind-bonus", consumeResources: true, tacticalMindCheck: { failedCheckRollId: failedRoll.id, dc: failedRoll.total + 11 } });
      expect(failedPrepared.statusCode).toBe(200);
      expect(failedPrepared.json().resolution).toMatchObject({
        resourceConsumption: [],
        tacticalMind: { failedCheckRollId: failedRoll.id, success: false, resourceSpent: false },
        auditEvents: expect.arrayContaining([expect.objectContaining({ code: "tactical-mind.failed-refund" })]),
      });
      const failedCommitted = await commit(app, route, "tactical-mind-refund", failedPrepared.json() as PreparedActionBody);
      expect(failedCommitted.statusCode).toBe(200);
      expect(failedCommitted.json().usage.consumed).toEqual([]);
      expect(((store.state.actors.find((candidate) => candidate.id === actor.id)!.data.resources as Record<string, { current: number }>).secondWind?.current)).toBe(2);
      expect((store.state.actors.find((candidate) => candidate.id === actor.id)!.data.rulesEngine as { tacticalMindAttempts: Record<string, unknown> }).tacticalMindAttempts).toHaveProperty(failedRoll.id);
      const retry = await prepare(app, route, "tactical-mind-refund-retry", { rollId: "feature-tactical-mind-bonus", consumeResources: true, tacticalMindCheck: { failedCheckRollId: failedRoll.id, dc: failedRoll.total + 11 } });
      expect(retry.statusCode).toBe(409);
      expect(retry.json().message).toContain("already attempted");

      const nextCheck = await app.inject({ method: "POST", url: route, headers: gm, payload: { rollId: "ability-wisdom" } });
      expect(nextCheck.statusCode).toBe(200);
      const nextRoll = nextCheck.json().roll as { id: string; total: number };
      const successPrepared = await prepare(app, route, "tactical-mind-success", { rollId: "feature-tactical-mind-bonus", consumeResources: true, tacticalMindCheck: { failedCheckRollId: nextRoll.id, dc: nextRoll.total + 1 } });
      expect(successPrepared.statusCode).toBe(200);
      expect(successPrepared.json().resolution).toMatchObject({ resourceConsumption: [{ key: "secondWind", remaining: 1 }], tacticalMind: { success: true, resourceSpent: true } });
      const successCommitted = await commit(app, route, "tactical-mind-success", successPrepared.json() as PreparedActionBody);
      expect(successCommitted.statusCode).toBe(200);
      expect(successCommitted.json().usage.consumed).toEqual([expect.objectContaining({ key: "secondWind", remaining: 1 })]);
      const replayedCommit = await commit(app, route, "tactical-mind-success", successPrepared.json() as PreparedActionBody);
      expect(replayedCommit.statusCode).toBe(200);
      expect(((store.state.actors.find((candidate) => candidate.id === actor.id)!.data.resources as Record<string, { current: number }>).secondWind?.current)).toBe(1);
    } finally {
      await app.close();
    }
  });

  it("spends one slot for a bonus-action spell attack and no second slot for its on-hit damage", async () => {
    const store = new MemoryStateStore();
    const { actor, attackRollId } = fixtures(store);
    Object.assign(actor.data, {
      ...actor.data,
      class: "Cleric",
      attributes: { strength: 18, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 16, charisma: 10 },
      spellSlots: { level2: { current: 2, max: 2, recovery: "long" } },
    });
    const spell = createTimestamped("itm", {
      id: "itm_action_ledger_spiritual_weapon",
      campaignId: actor.campaignId,
      systemId: actor.systemId,
      actorId: actor.id,
      type: "spell" as const,
      name: "Spiritual Weapon",
      data: { level: 2, action: "bonus", damageFormula: "1d8+@spellcasting", damageType: "force", spellAttack: true, spellcastingAbility: "wisdom", prepared: true },
    }) satisfies Item;
    const actionSpell = { ...spell, id: "itm_ledger_second_spell", data: { ...spell.data, action: "Action" } };
    store.state.items.push(spell, actionSpell);
    const app = await buildApp({ store });
    const route = `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${actor.id}/roll`;

    try {
      const spellAttackId = `spell-${spell.id}-attack`;
      const spellDamageId = `spell-${spell.id}-damage`;
      const directDamage = await prepare(app, route, "spell-economy-direct-damage", { rollId: spellDamageId, consumeResources: true });
      expect(directDamage.statusCode).toBe(409);
      expect(directDamage.json().message).toContain("matching predecessor");
      const attackPrepared = await prepare(app, route, "spell-economy-attack", { rollId: spellAttackId, consumeResources: true });
      expect(attackPrepared.statusCode).toBe(200);
      expect(attackPrepared.json().resolution).toMatchObject({
        action: { kind: "bonusAction" },
        resourceConsumption: [{ type: "spellSlot", key: "level2", remaining: 1 }],
      });
      expect((await commit(app, route, "spell-economy-attack", attackPrepared.json() as PreparedActionBody)).statusCode).toBe(200);

      const damagePrepared = await prepare(app, route, "spell-economy-damage", { rollId: spellDamageId, consumeResources: true });
      expect(damagePrepared.statusCode).toBe(200);
      expect(damagePrepared.json().resolution).toMatchObject({ action: { kind: "free", metadata: { activation: "on-hit" } }, resourceConsumption: [], auditEvents: expect.arrayContaining([expect.objectContaining({ code: "continuation.consumed" })]) });
      expect((await commit(app, route, "spell-economy-damage", damagePrepared.json() as PreparedActionBody)).statusCode).toBe(200);
      expect(((store.state.actors.find((candidate) => candidate.id === actor.id)!.data.spellSlots as Record<string, { current: number }>).level2?.current)).toBe(1);
      const damageReplay = await prepare(app, route, "spell-economy-damage-replay", { rollId: spellDamageId, consumeResources: true });
      expect(damageReplay.statusCode).toBe(409);
      expect(damageReplay.json().message).toContain("unused matching predecessor");

      const secondSpell = await prepare(app, route, "spell-economy-second-slot", { rollId: `spell-${actionSpell.id}-attack`, consumeResources: true });
      expect(secondSpell.statusCode).toBe(409);
      expect(secondSpell.json().message).toContain("already cast a spell with a slot");
      const ordinaryAttack = await prepare(app, route, "spell-economy-ordinary-attack", { rollId: attackRollId });
      expect(ordinaryAttack.statusCode).toBe(200);
      expect(ordinaryAttack.json().resolution.action).toMatchObject({ kind: "action", ledger: { actionsUsed: 1 } });
    } finally {
      await app.close();
    }
  });

  it("binds Chromatic Orb damage to one reviewed attack and the attack's spell-slot level", async () => {
    const store = new MemoryStateStore();
    const { actor } = fixtures(store);
    Object.assign(actor.data, { ...actor.data, class: "Wizard", attributes: { strength: 10, dexterity: 12, constitution: 14, intelligence: 16, wisdom: 10, charisma: 10 }, spellSlots: { level1: { current: 2, max: 2, recovery: "long" }, level2: { current: 2, max: 2, recovery: "long" } } });
    const spell = createTimestamped("itm", { id: "itm_action_ledger_chromatic_orb", campaignId: actor.campaignId, systemId: actor.systemId, actorId: actor.id, type: "spell" as const, name: "Chromatic Orb", data: { level: 1, action: "action", damageFormula: "3d8", upcastFormula: "1d8", damageType: "acid", spellAttack: true, spellcastingAbility: "intelligence", prepared: true } }) satisfies Item;
    store.state.items.push(spell);
    const app = await buildApp({ store });
    const route = `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${actor.id}/roll`;
    const attackId = `spell-${spell.id}-attack`;
    const damageId = `spell-${spell.id}-damage`;

    try {
      const attackPrepared = await prepare(app, route, "chromatic-continuation-attack", { rollId: attackId, spellSlotLevel: 2, consumeResources: true });
      expect(attackPrepared.statusCode).toBe(200);
      expect(attackPrepared.json().resolution.resourceConsumption).toEqual([expect.objectContaining({ type: "spellSlot", key: "level2", remaining: 1 })]);
      expect((await commit(app, route, "chromatic-continuation-attack", attackPrepared.json() as PreparedActionBody)).statusCode).toBe(200);

      const wrongSlot = await prepare(app, route, "chromatic-continuation-wrong-slot", { rollId: damageId, spellSlotLevel: 1, consumeResources: true });
      expect(wrongSlot.statusCode).toBe(409);
      expect(wrongSlot.json().message).toContain("matching predecessor");

      const damagePrepared = await prepare(app, route, "chromatic-continuation-damage", { rollId: damageId, spellSlotLevel: 2, consumeResources: true });
      expect(damagePrepared.statusCode).toBe(200);
      expect(damagePrepared.json().resolution).toMatchObject({ action: { kind: "free", metadata: { activation: "on-hit" } }, resourceConsumption: [] });
      expect((await commit(app, route, "chromatic-continuation-damage", damagePrepared.json() as PreparedActionBody)).statusCode).toBe(200);
      expect(((store.state.actors.find((candidate) => candidate.id === actor.id)!.data.spellSlots as Record<string, { current: number }>).level2?.current)).toBe(1);

      const replay = await prepare(app, route, "chromatic-continuation-replay", { rollId: damageId, spellSlotLevel: 2, consumeResources: true });
      expect(replay.statusCode).toBe(409);
      expect(replay.json().message).toContain("unused matching predecessor");
    } finally {
      await app.close();
    }
  });

  it("serializes Action use, Action Surge, replay, exhaustion, and turn reset through prepare/commit", async () => {
    const store = new MemoryStateStore();
    const { actor, combat, attackRollId } = fixtures(store);
    const app = await buildApp({ store });
    const route = `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${actor.id}/roll`;

    try {
      const unprepared = await app.inject({ method: "POST", url: route, headers: gm, payload: { rollId: attackRollId } });
      expect(unprepared.statusCode).toBe(409);
      expect(unprepared.json().message).toContain("prepare");

      const firstPrepared = await prepare(app, route, "action-ledger-first", { rollId: attackRollId });
      expect(firstPrepared.statusCode).toBe(200);
      expect(firstPrepared.json()).toMatchObject({
        status: "ready",
        resolution: { action: { kind: "action", ledger: { actionsUsed: 1, actionSurgeGrants: 0 } } },
      });
      const firstCommitted = await commit(app, route, "action-ledger-first", firstPrepared.json() as PreparedActionBody);
      expect(firstCommitted.statusCode).toBe(200);
      expect(firstCommitted.json().resolution.action.ledger).toMatchObject({ actionsUsed: 1, actionSurgeGrants: 0 });
      const firstRevision = store.state.actors.find((candidate) => candidate.id === actor.id)!.updatedAt;

      const firstReplay = await commit(app, route, "action-ledger-first", firstPrepared.json() as PreparedActionBody);
      expect(firstReplay.statusCode).toBe(200);
      expect(firstReplay.headers["idempotency-replayed"]).toBe("true");
      expect(store.state.actors.find((candidate) => candidate.id === actor.id)!.updatedAt).toBe(firstRevision);

      // At level five a second weapon roll continues the Attack action. Two stale
      // previews cannot both commit that final attack.
      const second = await prepare(app, route, "action-ledger-second", { rollId: attackRollId });
      const concurrent = await prepare(app, route, "action-ledger-tab", { rollId: attackRollId });
      expect(second.statusCode, second.body).toBe(200);
      expect(concurrent.statusCode, concurrent.body).toBe(200);
      expect(second.json().resolution.action.ledger).toMatchObject({ actionsUsed: 1, uses: [{ attack: { used: 2, limit: 2 } }] });
      expect((await commit(app, route, "action-ledger-second", second.json())).statusCode).toBe(200);
      expect((await commit(app, route, "action-ledger-tab", concurrent.json())).statusCode).toBe(409);

      const exhausted = await prepare(app, route, "action-ledger-exhausted", { rollId: attackRollId });
      expect(exhausted.statusCode).toBe(409);
      expect(exhausted.json().message).toContain("Standard Action already used");

      const surgePrepared = await prepare(app, route, "action-ledger-surge", { rollId: "feature-action-surge", consumeResources: true });
      expect(surgePrepared.statusCode).toBe(200);
      expect(surgePrepared.json().resolution.action.ledger).toMatchObject({ actionsUsed: 1, actionSurgeGrants: 1 });
      const surgeCommitted = await commit(app, route, "action-ledger-surge", surgePrepared.json() as PreparedActionBody);
      expect(surgeCommitted.statusCode).toBe(200);
      expect(surgeCommitted.json().usage.consumed).toContainEqual(expect.objectContaining({ key: "actionSurge", amount: 1, remaining: 0 }));
      expect(surgeCommitted.json().resolution.auditEvents).toContainEqual(expect.objectContaining({ code: "action-surge.granted" }));

      const extraPrepared = await prepare(app, route, "action-ledger-extra", { rollId: attackRollId });
      expect(extraPrepared.statusCode).toBe(200);
      expect(extraPrepared.json().resolution.action.ledger).toMatchObject({ actionsUsed: 2, actionSurgeGrants: 1 });
      const extraCommitted = await commit(app, route, "action-ledger-extra", extraPrepared.json() as PreparedActionBody);
      expect(extraCommitted.statusCode).toBe(200);

      const fourthAttack = await prepare(app, route, "action-ledger-fourth", { rollId: attackRollId });
      expect(fourthAttack.statusCode, fourthAttack.body).toBe(200);
      expect(fourthAttack.json().resolution.action.ledger).toMatchObject({
        actionsUsed: 2, actionSurgeGrants: 1, uses: [{ attack: { used: 2, limit: 2 } }, { attack: { used: 2, limit: 2 } }],
      });
      expect((await commit(app, route, "action-ledger-fourth", fourthAttack.json())).statusCode).toBe(200);

      const third = await prepare(app, route, "action-ledger-third", { rollId: attackRollId });
      expect(third.statusCode).toBe(409);
      expect(third.json().message).toContain("Standard Action already used");

      const advanced = await app.inject({
        method: "PATCH",
        url: `/api/v1/combats/${combat.id}`,
        headers: { ...gm, "idempotency-key": "action-ledger-next-round" },
        payload: { round: 2, turnIndex: 0, expectedUpdatedAt: combat.updatedAt },
      });
      expect(advanced.statusCode).toBe(200);
      const afterReset = await prepare(app, route, "action-ledger-next-turn", { rollId: attackRollId });
      expect(afterReset.statusCode).toBe(200);
      expect(afterReset.json().resolution.action.ledger).toMatchObject({ round: 2, actionsUsed: 1, actionSurgeGrants: 0 });
    } finally {
      await app.close();
    }
  });
});

describe("reviewed class actions", () => {
  it("rejects redirecting Second Wind or applying healing without spending the use", async () => {
    const store = new MemoryStateStore();
    const { actor } = fixtures(store);
    const app = await buildApp({ store });
    const route = `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${actor.id}/roll`;
    try {
      const healing = { rollId: "feature-second-wind-healing", applyEffect: true };
      const other = await prepare(app, route, "wind-other", { ...healing, consumeResources: true, targetActorId: "act_valen" });
      expect(other.statusCode).toBe(409);
      expect(other.json().message).toContain("only heal you");
      const unspent = await prepare(app, route, "wind-unspent", { ...healing, targetActorId: actor.id });
      expect(unspent.statusCode).toBe(409);
      expect(unspent.json().message).toContain("spend one use");
      expect(actor.data.resources.secondWind.current).toBe(2);
      expect(actor.data).not.toHaveProperty("rulesEngine");
    } finally {
      await app.close();
    }
  });

  it("can prepare, commit and replay Sneak Attack when the weapon already defeated the target", async () => {
    const store = new MemoryStateStore();
    const { actor, combat } = fixtures(store);
    const target: Actor = {
      ...actor, id: "fallen-goblin", type: "monster", name: "Goblin",
      data: { hp: { current: 0, max: 10 }, defeated: true, lifeState: "defeated", conditions: [{ id: "dead" }] },
    };
    store.state.actors.push(target);
    const before = structuredClone(target);
    const rollId = "feature-sneak-attack-damage";
    const hit = grantDnd5eSrdContinuations({ ...actor.data, class: "Rogue", level: 3 }, actor.id, {
      sourceRollId: "item-dagger-attack", sourceDamageType: "piercing", targetActorIds: [target.id],
      allowances: [{ rollId, oncePerTurn: true, singleTargetIds: [target.id] }],
    }, combat, actor.updatedAt);
    Object.assign(actor.data, hit.data);
    const app = await buildApp({ store });
    const route = `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${actor.id}/roll`;
    try {
      const prepared = await prepare(app, route, "sneak", {
        rollId, applyEffect: true, targetActorId: target.id, expectedUpdatedAt: actor.updatedAt,
      });
      expect(prepared.statusCode, prepared.body).toBe(200);
      const committed = await commit(app, route, "sneak", prepared.json());
      expect(committed.statusCode, committed.body).toBe(200);
      expect(committed.json().resolution).toMatchObject({
        action: { kind: "free", metadata: { damageType: "piercing" } }, effects: [],
      });
      const replay = await commit(app, route, "sneak", prepared.json());
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json().roll.id).toBe(committed.json().roll.id);
      expect(store.state.actors.find(row => row.id === target.id)).toEqual(before);
    } finally {
      await app.close();
    }
  });

  it("spends one Bonus Action for Shining Smite after an unarmed hit, including a replayed commit", async () => {
    const store = new MemoryStateStore();
    const { actor } = fixtures(store);
    const target = { ...actor, id: "target-soldier", name: "Soldier", data: structuredClone(actor.data) };
    store.state.actors.push(target);
    Object.assign(actor.data, { class: "Paladin", spellSlots: { level2: { current: 2, max: 2, recovery: "long" } } });
    const entry = dnd5eSrdCompendiumEntry("shining-smite")!;
    const spell = createTimestamped("itm", {
      campaignId: actor.campaignId, systemId: actor.systemId, actorId: actor.id, type: "spell", name: entry.name,
      data: { ...entry.data, compendiumId: entry.id, prepared: true },
    });
    store.state.items.push(spell);
    const app = await buildApp({ store });
    const route = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/" + actor.id + "/roll";
    try {
      const options = { rollId: "spell-" + spell.id + "-effect", consumeResources: true, spellSlotLevel: 2, targetActorId: target.id };
      expect((await prepare(app, route, "shine-without-hit", options)).statusCode).toBe(409);
      const unarmed = await prepare(app, route, "shine-unarmed", { rollId: "unarmed-strike", targetActorId: target.id });
      expect(unarmed.statusCode, unarmed.body).toBe(200);
      const hit = await commit(app, route, "shine-unarmed", unarmed.json());
      const continuationId = hit.json().resolution.action.metadata.continuationId;
      expect(continuationId).toBeTruthy();
      const prepared = await prepare(app, route, "shine", { ...options, continuationId });
      expect(prepared.statusCode, prepared.body).toBe(200);
      expect(prepared.json().resolution.action.kind).toBe("bonusAction");
      const committed = await commit(app, route, "shine", prepared.json());
      expect(committed.statusCode, committed.body).toBe(200);
      expect(committed.json().resolution.action.kind).toBe("bonusAction");
      expect((await commit(app, route, "shine", prepared.json())).headers["idempotency-replayed"]).toBe("true");
      expect(store.state.actors.find(row => row.id === actor.id)?.data.spellSlots).toMatchObject({ level2: { current: 1 } });
    } finally {
      await app.close();
    }
  });

  it("previews and spends the same upcast Smite on one confirmed hit against a Fiend, even on retry", async () => {
    const store = new MemoryStateStore();
    const { actor } = fixtures(store);
    const fiend = { ...actor, id: "target-fiend", name: "Fiend", data: { ...actor.data, creatureType: "Fiend" } };
    store.state.actors.push(fiend);
    Object.assign(actor.data, { class: "Paladin", spellSlots: { level2: { current: 2, max: 2, recovery: "long" } } });
    const app = await buildApp({ store });
    const route = `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${actor.id}/roll`;
    try {
      const smite = { rollId: "feature-divine-smite-damage", consumeResources: true, applyEffect: true, spellSlotLevel: 2, targetActorId: fiend.id };
      const without = await prepare(app, route, "smite-missing-hit", smite);
      expect(without.statusCode).toBe(409);
      expect(without.json().message).toContain("unused matching predecessor");
      const unarmed = await prepare(app, route, "unarmed-hit", { rollId: "unarmed-strike", targetActorId: fiend.id });
      expect(unarmed.statusCode).toBe(200);
      const hit = await commit(app, route, "unarmed-hit", unarmed.json());
      expect(hit.statusCode).toBe(200);
      const continuationId = hit.json().resolution.action.metadata.continuationId;
      expect(continuationId).toBeTruthy();
      const prepared = await prepare(app, route, "smite", { ...smite, continuationId });
      expect(prepared.statusCode).toBe(200);
      expect(prepared.json().resolution.rolls[0].formula).toBe("3d8+1d8");
      expect(prepared.json().resolution.action.kind).toBe("bonusAction");
      expect(fiend.data.hp.current).toBe(44);
      const used = await commit(app, route, "smite", prepared.json());
      expect(used.statusCode).toBe(200);
      expect(used.json().resolution.effects[0]).toMatchObject({ damageType: "radiant", amount: prepared.json().rolls[0].total });
      expect((await commit(app, route, "smite", prepared.json())).statusCode).toBe(200);
      expect(store.state.actors.find((row) => row.id === actor.id)?.data).toMatchObject({ spellSlots: { level2: { current: 1 } } });
      expect(store.state.actors.find((row) => row.id === fiend.id)?.data).toMatchObject({ hp: { current: 44 - prepared.json().rolls[0].total } });
    } finally {
      await app.close();
    }
  });
});
