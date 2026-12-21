import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTimestamped, type Actor, type Combat } from "@open-tabletop/core";
import { dnd5eSrdMonsterActorData, dnd5eSrdTurnActionLedger } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { base, campaignId, duel, gm, player, route, systemId } from "./fixtures/strike-duel.js";
import { SqliteStateStore } from "./sqlite-store.js";

const bite = "monster-bite-attack";
const claw = "monster-claw-attack";

describe("reviewed monster turns", () => {
  it.each(["confirm", "reject"])("holds a player's separate Bite damage roll until the GM can %s it", async (decision) => {
    const t = await duel(16);
    Object.assign(t.actor("hero"), { type: "monster", data: dnd5eSrdMonsterActorData("giant-spider")! });
    expect((await t.review(player, { rollId: bite, strike: false })).statusCode).toBe(200);
    const hit = await t.apply(player);
    expect(hit.statusCode, hit.body.slice(0, 220)).toBe(200);
    const continuationId = hit.json().resolution.action.metadata.continuationId;
    expect(continuationId).toBeTruthy();
    const damage = {
      expectedUpdatedAt: t.actor("hero").updatedAt, rollId: "monster-bite-damage", targetActorId: "foe",
      applyEffect: true, consumeResources: true, commit: false,
    };
    const review = { ...damage, prepare: true };
    const prepared = await t.post(route, review, player, "review-damage");
    expect(prepared.statusCode, prepared.body.slice(0, 220)).toBe(200);
    const commit = { expectedUpdatedAt: damage.expectedUpdatedAt, preparedPreviewKey: "review-damage" };
    const pending = await t.post(route, commit, player, "send-damage");
    expect(pending.statusCode, pending.body.slice(0, 220)).toBe(200);
    const combat = t.store.state.combats[0]!;
    const action = combat.actions![0]!;
    expect(action).toMatchObject({ status: "pending_gm", continuationId, rollId: damage.rollId, expectedCombatUpdatedAt: combat.updatedAt });
    expect((await t.post(route, commit, player, "send-damage")).body).toBe(pending.body);
    // The player's preview masks details about a privately controlled target.
    expect((await t.post(route, damage, player)).json().resolution.blocked).toMatchObject({ code: "resolution_blocked" });
    expect((await t.post(route, damage, gm)).json().resolution.blocked).toMatchObject({ code: "continuation_pending" });
    const second = await t.post(route, { ...review, continuationId }, player);
    expect(second.statusCode).toBe(409);
    expect(second.json().message).toContain("awaiting GM confirmation");
    expect(combat.actions).toHaveLength(1);
    expect(combat.updatedAt).toBe(action.expectedCombatUpdatedAt);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
    expect(t.generated).toHaveBeenCalledTimes(2);
    if (decision === "reject") {
      expect((await t.post("/api/v1/combats/fight/actions/" + action.id + "/reject", { expectedUpdatedAt: combat.updatedAt })).statusCode).toBe(200);
      expect((await t.post(route, review, player)).statusCode).toBe(200);
      expect(t.generated).toHaveBeenCalledTimes(3);
    } else {
      expect((await t.confirm(action)).statusCode).toBe(200);
      expect((await t.confirm(action)).statusCode).toBe(200);
      expect(t.actor("foe").data.hp).toMatchObject({ current: 30 - prepared.json().rolls[0].total });
      expect(t.generated).toHaveBeenCalledTimes(2);
    }
  });

  it("defers the player's combined Bite, including its Multiattack cost, to GM approval", async () => {
    const t = await duel(20);
    const bear = t.actor("hero");
    Object.assign(bear, { type: "monster", data: dnd5eSrdMonsterActorData("brown-bear")! });
    const review = await t.review(player, { rollId: bite });
    expect(review.statusCode, review.body.slice(0, 220)).toBe(200);
    expect(review.json().resolution.action.ledger).toMatchObject({ actionsUsed: 1, uses: [
      { multiattack: { picks: [bite], next: [claw], remaining: 1 } },
    ] });
    const pending = await t.apply(player);
    expect(pending.statusCode, pending.body.slice(0, 200)).toBe(200);
    expect(pending.json().combatAction.status).toBe("pending_gm");
    const combat = t.store.state.combats[0]!;
    const used = () => dnd5eSrdTurnActionLedger(t.actor("hero").data, combat, "hero");
    expect(used().actionsUsed).toBe(0);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
    const action = combat.actions![0]!;
    expect((await t.confirm(action)).statusCode).toBe(200);
    expect((await t.confirm(action)).statusCode).toBe(200);
    expect(used()).toMatchObject({ actionsUsed: 1, uses: [{ multiattack: { picks: [bite], next: [claw] } }] });
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 - review.json().rolls[1].total });
    const repeat = await t.post(route, {
      prepare: true, rollId: bite, targetActorId: "foe", expectedUpdatedAt: t.actor("hero").updatedAt,
    }, player);
    expect(repeat.statusCode).toBe(409);
    expect(repeat.json().message).toMatch(/Multiattack/);
    expect(t.generated).toHaveBeenCalledTimes(2);
  });

  it("persists the exact remaining choices through SQLite reopen, replay and competing reviews", async () => {
    const dir = mkdtempSync(join(tmpdir(), "otte-multiattack-"));
    const file = join(dir, "campaign.sqlite");
    let store = new SqliteStateStore(file);
    let app = await buildApp({ store });
    try {
      const members = ["bear", "west", "east"].map((id, i): Actor => createTimestamped("act", {
        id, campaignId, systemId, ownerUserId: gm, name: id, type: "monster", permissions: {},
        data: dnd5eSrdMonsterActorData(i ? "ape" : "brown-bear")!,
      }));
      const combat: Combat = createTimestamped("cmb", {
        id: "forest", campaignId, active: true, round: 1, turnIndex: 0,
        combatants: members.map(({ id }, i) => ({
          id: "turn-" + id, tokenId: "token-" + id, actorId: id, name: id, initiative: 15 - i, defeated: false,
        })),
      });
      for (const previous of store.state.combats) previous.active = false;
      store.state.actors.push(...members);
      store.state.combats.push(combat);
      store.save();
      const bear = () => store.state.actors.find((row) => row.id === "bear")!;
      const used = () => dnd5eSrdTurnActionLedger(bear().data, combat, "bear");
      const post = (payload: object, key: string = randomUUID(), user = gm) => app.inject({
        method: "POST", url: base + "/systems/" + systemId + "/actors/bear/roll",
        headers: { "x-user-id": user, "idempotency-key": key }, payload,
      });
      const prepare = (rollId: string, targetActorId: string, user = gm) => post({
        rollId, targetActorId, prepare: true, expectedUpdatedAt: bear().updatedAt,
      }, randomUUID(), user);
      const plan = async (rollId: string, targetActorId: string) => {
        const prepared = await prepare(rollId, targetActorId);
        expect(prepared.statusCode, prepared.body.slice(0, 240)).toBe(200);
        return { preparedPreviewKey: prepared.json().preparation.preparedPreviewKey, expectedUpdatedAt: bear().updatedAt };
      };
      expect((await prepare(bite, "west", player)).statusCode).toBe(403);
      const first = await plan(bite, "west");
      expect(used().actionsUsed).toBe(0);
      const receipt = await post(first, "bite-once");
      expect(receipt.statusCode, receipt.body.slice(0, 240)).toBe(200);
      expect(used().uses[0]?.multiattack).toMatchObject({ picks: [bite], next: [claw] });

      await app.close();
      store.close();
      store = new SqliteStateStore(file);
      app = await buildApp({ store });
      expect(used().uses[0]?.multiattack).toMatchObject({ picks: [bite], next: [claw] });
      const replay = await post(first, "bite-once");
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect((await prepare(bite, "east")).statusCode).toBe(409);
      const tabA = await plan(claw, "east");
      const tabB = await plan(claw, "west");
      expect((await post(tabA)).statusCode).toBe(200);
      expect((await post(tabB)).statusCode).toBe(409);
      expect(used()).toMatchObject({ actionsUsed: 1, uses: [{ multiattack: { picks: [bite, claw], next: [], remaining: 0 } }] });
      expect((await prepare(claw, "west")).statusCode).toBe(409);
      expect(store.state.rolls.filter((row) => row.actorId === "bear")).toHaveLength(2);
    } finally {
      await app.close();
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);
});
