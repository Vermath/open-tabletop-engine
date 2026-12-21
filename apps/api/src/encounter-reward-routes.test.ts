import { randomUUID } from "node:crypto";
import { createTimestamped, seedState, type Actor, type Combat, type EncounterRewardPreview, type EncounterSplit } from "@open-tabletop/core";
import { dnd5eInventoryOwner, dnd5eLootData, dnd5ePartyStashData } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { dndCharacterReviewEntry, readDndCharacterReview } from "./dnd-character-review.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const campaignId = "camp_demo";
const systemId = "dnd-5e-srd";
function hero(id: string, xp: number): Actor {
  return createTimestamped("act", { id, campaignId, systemId, name: id, type: "character", permissions: {},
    ownerUserId: player, data: { class: "Fighter", level: 1, xp, currency: { gp: 10, cp: 2 }, hp: { current: 10, max: 10 } } });
}
function threat(id: string, xp: number): Actor {
  return { ...hero(id, 0), type: "monster", ownerUserId: gm, data: { monster: { statBlock: { xp } } } };
}
async function encounter() {
  const store = new MemoryStateStore(seedState());
  const mira = hero("Mira", 280), bran = hero("Bran", 240), guest = hero("Sage", 0);
  const enemies = [threat("Dragon", 100), threat("Moth", 25), threat("Hawk", 100)];
  store.state.actors.push(mira, bran, guest, ...enemies);
  const combat: Combat = createTimestamped("cmb", {
    active: false, campaignId, round: 3, turnIndex: 1,
    combatants: [mira, bran, ...enemies].map((actor, i) => ({
      id: actor.id, name: actor.name, actorId: actor.id, tokenId: "token-" + actor.id,
      initiative: 19 - i, defeated: i === 1 || i === 2 || i === 3, hidden: i === 2,
    })),
  });
  store.state.combats.push(combat);
  // Invalid bodies restore the last durable snapshot before the next request.
  store.save();
  store.flush();
  const app = await buildApp({ store, rateLimit: { enabled: false } });
  const url = "/api/v1/combats/" + combat.id;
  const post = (payload: object, key = randomUUID(), user = gm, endpoint = "/dnd/settlement") =>
    app.inject({ method: "POST", url: url + endpoint, payload, headers: { "x-user-id": user, "idempotency-key": key } });
  const preview = async (split: EncounterSplit = {}) => {
    const payload = { action: "preview", expectedUserId: gm, expectedUpdatedAt: combat.updatedAt, split };
    const response = await post(payload);
    expect(response.statusCode, response.body.slice(0, 320)).toBe(200);
    const result = response.json<EncounterRewardPreview>();
    return { result, commit: { ...payload, action: "distribute", previewKey: result.previewKey } };
  };
  const review = async (actor: Actor, approve = true) => {
    const url = `/api/v1/campaigns/${campaignId}/dnd/character-reviews/${actor.id}`;
    const owned = store.state.items.filter(item => item.actorId === actor.id);
    const submit = await app.inject({ method: "POST", url: url + "/submit",
      headers: { "x-user-id": player, "idempotency-key": randomUUID() },
      payload: { expectedActorUpdatedAt: actor.updatedAt, expectedItemUpdatedAt: Object.fromEntries(owned.map(item => [item.id, item.updatedAt])) } });
    expect(submit.statusCode, submit.body).toBe(200);
    if (approve) {
      const decision = await app.inject({ method: "POST", url: url + "/decision",
        headers: { "x-user-id": gm, "idempotency-key": randomUUID() },
        payload: { action: "approve", expectedActorUpdatedAt: actor.updatedAt, expectedFingerprint: submit.json().review.fingerprint,
          overrideValidation: true, reason: "Simple encounter character" } });
      expect(decision.statusCode, decision.body).toBe(200);
    }
    return structuredClone(readDndCharacterReview(actor)!);
  };
  const status = (actor: Actor) => dndCharacterReviewEntry(actor, store.state.items).effectiveStatus;
  return { app, combat, mira, bran, guest, enemies, store, post, preview, review, status };
}

describe("reviewed encounter rewards", () => {
  it("carries the same GM approval through a quick XP award and a reviewed gold split into the next combat", async () => {
    const { app, combat, mira, store, post, preview, review, status } = await encounter();
    try {
      const campaign = store.state.campaigns.find(row => row.id === campaignId)!;
      campaign.characterReviewPolicy = { mode: "required", updatedAt: campaign.updatedAt, updatedByUserId: gm };
      store.state.items.push(createTimestamped("itm", { campaignId, systemId, actorId: mira.id,
        type: "weapon", name: "Club", data: { damageFormula: "1d4", quantity: 1 } }));
      const previous = await review(mira);
      const quick = await post({ expectedUpdatedAt: combat.updatedAt, recipientActorIds: [mira.id], totalXp: 1 }, randomUUID(), gm, "/rewards");
      expect(quick.statusCode, quick.body).toBe(200);
      expect(status(mira)).toBe("approved");
      const { commit } = await preview({ totalXp: 0, totalGp: 1, recipientActorIds: [mira.id] });
      expect((await post(commit)).statusCode).toBe(200);
      expect(mira.data).toMatchObject({ xp: 281, currency: { gp: 11, cp: 2 } });
      const current = readDndCharacterReview(mira)!;
      expect(current.fingerprint).not.toBe(previous.fingerprint);
      expect(current).toEqual({ ...previous, fingerprint: current.fingerprint });
      expect(status(mira)).toBe("approved");
      const next = await app.inject({ method: "POST", url: `/api/v1/campaigns/${campaignId}/combats`,
        headers: { "x-user-id": gm, "idempotency-key": randomUUID() },
        payload: { expectedUpdatedAt: campaign.updatedAt, combatants: [combat.combatants[0]] } });
      expect(next.statusCode, next.body).toBe(200);
      mira.data.xp = 282;
      expect(status(mira)).toBe("stale");
      mira.data.xp = 281;
      mira.data.currency = { gp: 12, cp: 2 };
      expect(status(mira)).toBe("stale");
    } finally { await app.close(); }
  });

  it("never refreshes a stale build or inventory, a pending submission or a sheet receiving new gear", async () => {
    const { app, mira, bran, guest, post, preview, review, status, store } = await encounter();
    try {
      const archer = hero("Ash", 0);
      const bow = createTimestamped("itm", { campaignId, systemId, actorId: archer.id,
        type: "weapon", name: "Longbow", data: { damageFormula: "1d8", quantity: 1 } });
      store.state.actors.push(archer);
      store.state.items.push(bow);
      const party = [mira, bran, guest, archer];
      const before = [await review(mira), await review(bran), await review(guest, false), await review(archer)];
      mira.data.hp = { current: 10, max: 20 };
      bow.data.damageFormula = "2d8";
      const { commit } = await preview({ recipientActorIds: party.map(actor => actor.id), totalXp: 4,
        items: [{ name: "Brass key", quantity: 1, weightLb: 1, recipientActorId: bran.id }] });
      expect((await post(commit)).statusCode).toBe(200);
      expect(party.map(actor => actor.data.xp)).toEqual([281, 241, 1, 1]);
      expect(party.map(readDndCharacterReview)).toEqual(before);
      expect(party.map(status)).toEqual(["stale", "stale", "stale", "stale"]);
    } finally { await app.close(); }
  });

  it("lets a delegated player award gold without renewing a GM decision", async () => {
    const { app, combat, mira, store, post, review, status } = await encounter();
    try {
      const previous = await review(mira);
      store.state.permissionGrants.push(createTimestamped("grant", {
        subjectType: "user" as const, subjectId: player, campaignId, permissions: ["combat.manage"],
      }));
      const quick = await post({ expectedUpdatedAt: combat.updatedAt, recipientActorIds: [mira.id], totalGp: 2 }, randomUUID(), player, "/rewards");
      expect(quick.statusCode, quick.body).toBe(200);
      expect(mira.data.currency).toEqual({ gp: 12, cp: 2 });
      expect(readDndCharacterReview(mira)).toEqual(previous);
      expect(status(mira)).toBe("stale");
    } finally { await app.close(); }
  });

  it("suggests XP for defeated opponents, includes downed PCs, assigns treasure and only pays once after a lost response", async () => {
    const { app, combat, post, preview, mira, bran, guest, store } = await encounter();
    try {
      const old = structuredClone(combat);
      const split = {
        totalGp: 9, note: "A cold night", items: [
          { name: "Silver lens", quantity: 1, weightLb: 2, recipientActorId: mira.id },
          { name: "Moon pearl", quantity: 3, weightLb: 0.5 },
        ],
      };
      const { result, commit } = await preview(split);
      expect(combat).toEqual(old);
      expect(result).toMatchObject({ suggestedXp: 125, xpPerActor: 62, gpPerActor: 4, unallocatedGp: 1, unallocatedXp: 1, newStash: true, blockers: [] });
      expect(result.threats.map((row) => row.name)).toEqual(["Dragon", "Moth"]);
      expect(result.party.find((row) => row.actorId === bran.id)).toMatchObject({ included: true, afterXp: 302, readyToLevel: true });
      expect(result.party.find((row) => row.actorId === guest.id)).toMatchObject({ included: false });
      expect(mira.data.xp).toBe(280);
      const key = randomUUID();
      const sent = await post(commit, key);
      expect(sent.statusCode, sent.body.slice(0, 260)).toBe(200);
      expect(sent.json()).toMatchObject({ status: "distributed", rewardId: combat.rewards![0]!.id });
      expect(mira.data).toMatchObject({ xp: 342, currency: { gp: 14, cp: 2 } });
      expect(bran.data.xp).toBe(302);
      expect(guest.data.xp).toBe(0);
      expect(JSON.stringify(combat.rewards)).not.toContain("Dragon");
      expect((await post(commit, key)).headers["idempotency-replayed"]).toBe("true");
      expect((await post(commit)).statusCode).toBe(409);
      expect((await post({ ...commit, expectedUpdatedAt: combat.updatedAt })).statusCode).toBe(409);
      expect(mira.data.xp).toBe(342);
      const items = store.state.items.filter((item) => item.campaignId === campaignId);
      const lens = items.filter((item) => item.name === "Silver lens");
      expect(lens).toHaveLength(1);
      expect(dnd5eLootData(lens[0]!)).toMatchObject({ status: "assigned", assignedToActorId: mira.id });
      expect(dnd5eInventoryOwner(lens[0]!)).toEqual({ kind: "actor", actorId: mira.id });
      const stash = items.find((row) => dnd5ePartyStashData(row))!;
      expect(dnd5eInventoryOwner(items.find((row) => row.name === "Moon pearl")!)).toEqual({ kind: "party_stash", stashId: stash.id });
      expect(combat.rewards).toHaveLength(1);
    } finally { await app.close(); }
  });

  it("subtracts earlier awards, permits an explicit override and refuses a changed roster or treasure destination", async () => {
    const { app, combat, mira, bran, post, preview } = await encounter();
    try {
      const award = await post({ expectedUpdatedAt: combat.updatedAt, expectedActorUpdatedAt: { Mira: mira.updatedAt },
        totalXp: 25, recipientActorIds: [mira.id] }, randomUUID(), gm, "/rewards");
      expect(award.statusCode, award.body.slice(0, 240)).toBe(200);
      expect((await preview()).result).toMatchObject({ suggestedXp: 100, priorXp: 25 });
      const { result, commit } = await preview({ recipientActorIds: [bran.id], omitCombatantIds: ["Moth"], totalXp: 80 });
      expect(result).toMatchObject({ priorXp: 25, suggestedXp: 75, xpPerActor: 80 });
      expect((await post({ ...commit, split: { ...commit.split, totalXp: 900 } })).statusCode).toBe(409);
      bran.updatedAt = "2040-10-10T00:00:00.000Z";
      expect((await post(commit)).statusCode).toBe(409);
      const invalid = await preview({ recipientActorIds: [bran.id], items: [
        { name: "Ribbon", quantity: 1, weightLb: 1, recipientActorId: mira.id },
      ] });
      expect(invalid.result.blockers.length).toBeGreaterThan(0);
      expect((await post(invalid.commit)).statusCode).toBe(409);
      expect(bran.data.xp).toBe(240);
      expect(mira.data.xp).toBe(305);
      expect(combat.rewards).toHaveLength(1);
    } finally { await app.close(); }
  });

  it("protects private monster XP, rejects extra data and keeps changes scoped to a reviewed request", async () => {
    const { app, combat, post, preview, store } = await encounter();
    try {
      const input = { action: "preview", expectedUserId: player, expectedUpdatedAt: combat.updatedAt, split: {} };
      const denied = await post(input, randomUUID(), player);
      expect(denied.statusCode).toBe(403);
      expect(denied.body).not.toContain("Dragon");
      expect((await post(input)).statusCode).toBe(403);
      const { commit } = await preview();
      expect((await post({ ...commit, split: { totalXp: -1 } })).statusCode).toBe(400);
      expect((await post({ ...commit, split: { items: [{ name: "Bad", weightLb: 1, quantity: 1, data: {} }] } })).statusCode).toBe(400);
      expect((await post({ ...commit, expectedUpdatedAt: "2025-01-01T00:00:00.000Z" })).statusCode).toBe(409);
      const live = store.state.combats.find((row) => row.id === combat.id)!;
      expect(live.rewards).toBeUndefined();
      expect(store.state.actors.find((actor) => actor.id === "Mira")!.data.xp).toBe(280);
    } finally { await app.close(); }
  });
});
