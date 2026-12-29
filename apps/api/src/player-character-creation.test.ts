import { randomUUID } from "node:crypto";
import { createTimestamped, type Actor, type DndPlayerCreationPolicy } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { campaignId, endpoint, fighter, gm, guidedCreator, player } from "./fixtures/guided-character.js";
import { canCampaign, canUpdateActorForUser } from "./campaign-record-access.js";
import { isTokenOwnedByUser } from "./board-seat.js";

const base = "/api/v1/campaigns/" + campaignId;
const review = base + "/dnd/character-review-policy";
const peer = "usr_second_player";
const options = { startingLevel: 3, useOfferedPositions: true };

async function table() {
  const creator = await guidedCreator();
  const { store, app, post } = creator;
  const state = store.state;
  const member = (userId: string) => store.state.members.find(m => m.userId === userId && m.campaignId === campaignId)!;
  const campaign = () => store.state.campaigns.find(c => c.id === campaignId)!;
  campaign().defaultSystemId = "dnd-5e-srd";
  for (const a of state.actors.filter(a => a.ownerUserId === player && a.type === "character")) a.ownerUserId = gm;
  state.users.push({ ...state.users.find(u => u.id === player)!, id: peer, email: "other@example.test" });
  state.organizationMembers.push({ ...state.organizationMembers.find(m => m.userId === player)!, id: "orgmem_second", userId: peer });
  state.members.push({ ...member(player), userId: peer, id: "member_second" });
  const reserve = () => store.state.actors.find(a => a.id === "act_valen")!;
  Object.assign(reserve(), { systemId: "dnd-5e-srd", ownerUserId: gm, type: "character" });
  const source = state.tokens.find(t => t.actorId === reserve().id)!;
  source.ownerUserIds = [];
  for (const fight of state.combats) fight.active = false;
  const first = state.scenes.find(s => s.id === source.sceneId)!;
  state.scenes.push({ ...structuredClone(first), active: false, id: "scn_next" });
  state.tokens.push({ ...structuredClone(source), sceneId: "scn_next", id: "tok_next", x: 340 });
  state.encounters.push(createTimestamped("enc", {
    campaignId, id: "enc_later", name: "Bridge", summary: "Later", tokenIds: ["tok_next"], partyActorIds: [reserve().id],
  }));
  store.save(); store.flush();
  const policy = (playerCreation: DndPlayerCreationPolicy | null | undefined, mode = "optional", userId = gm, revision = campaign().updatedAt) =>
    app.inject({ method: "PATCH", url: review, headers: { "x-user-id": userId, "idempotency-key": randomUUID() },
      payload: { mode, expectedCampaignUpdatedAt: revision, playerCreation } });
  const offer = async () => {
    const res = await post(base + "/actors/" + reserve().id + "/claim-offer", { offered: true, expectedUpdatedAt: reserve().updatedAt });
    expect(res.statusCode, res.body).toBe(200);
    return { actorId: reserve().id, expectedUpdatedAt: res.json().updatedAt as string };
  };
  const build = (userId: string, position?: { actorId: string; expectedUpdatedAt: string }) => ({
    ...fighter, ownerUserId: userId, playerCreation: {
      memberId: member(userId).id, memberUpdatedAt: member(userId).updatedAt,
      policyUpdatedAt: campaign().characterReviewPolicy?.updatedAt ?? campaign().updatedAt, position,
    },
  });
  return { ...creator, campaign, policy, reserve, member, offer, build };
}

it("keeps direct creation off by default, binds the choice to GM policy and disables it for required review", async () => {
  const { app, post, build, policy, campaign, store } = await table();
  try {
    const revision = campaign().updatedAt;
    expect((await post(endpoint, build(player), player)).statusCode).toBe(403);
    expect((await policy(options, "optional", player)).statusCode).toBe(403);
    for (const startingLevel of [-1, 0, 1.5, 21]) expect((await policy({ ...options, startingLevel })).statusCode).toBe(400);
    expect((await policy(options, "required")).statusCode).toBe(400);
    const open = { ...options, useOfferedPositions: false };
    const response = await policy(open);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().policy.playerCreation).toEqual(open);
    expect((await policy(null, "optional", gm, revision)).statusCode).toBe(409);
    const hero = build(player);
    expect((await policy(undefined)).json().policy.playerCreation).toEqual(open);
    expect((await post(endpoint, hero, player)).statusCode).toBe(409);
    const made = await post(endpoint, build(player), player);
    expect(made.statusCode, made.body).toBe(200);
    expect(made.json().actor).toMatchObject({ ownerUserId: player, data: { xp: 900, level: 1 } });
    expect(made.json().sheet).toBeTruthy();
    expect(store.state.characterPlans).toHaveLength(0);
    expect((await policy(undefined, "required")).json().policy).toEqual({ mode: "required", configured: true });
    expect((await post(endpoint, build(peer), peer)).statusCode).toBe(403);
    expect((await policy(undefined)).json().policy.playerCreation).toBeUndefined();
    await policy(open);
    expect((await policy(null)).json().policy.playerCreation).toBeUndefined();
  } finally { await app.close(); }
});

it("limits player creation to their own first guided hero, with no new authoring grants", async () => {
  const { app, store, post, policy, build, member } = await table();
  try {
    await policy({ ...options, useOfferedPositions: false });
    const before = store.state.actors.length;
    const input = build(player);
    expect((await post(endpoint, fighter, player)).statusCode).toBe(403);
    expect((await post(endpoint, { ...input, ownerUserId: gm }, player)).statusCode).toBe(403);
    expect((await post(endpoint, { ...input, sourcePlanId: "other" }, player)).statusCode).toBe(403);
    expect((await post(endpoint, { ...input, creationMode: undefined }, player)).statusCode).toBe(403);
    expect((await post(endpoint, { ...input, xp: 9000 }, player)).statusCode).toBe(400);
    expect((await post(endpoint, { ...input, speciesId: "no-such-species" }, player)).statusCode).toBe(400);
    expect((await post(endpoint, { ...input, playerCreation: build(peer).playerCreation }, player)).statusCode).toBe(409);
    expect((await post(endpoint, build(gm), gm)).statusCode).toBe(403);
    member(peer).role = "observer";
    store.save(); store.flush();
    expect((await post(endpoint, build(peer), peer)).statusCode).toBe(403);
    expect(store.state.actors).toHaveLength(before);
    const made = await post(endpoint, input, player);
    expect(made.statusCode, made.body).toBe(200);
    expect((await post(endpoint, input, player)).statusCode).toBe(409);
    for (const p of ["actor.create", "token.create", "actor.update", "journal.create", "campaign.update"] as const)
      expect(canCampaign(store, player, campaignId, p)).toBe(false);
    expect(store.state.actors).toHaveLength(before + 1);
  } finally { await app.close(); }
});

it("assigns a contested spot once, replays the identical build, keeps GM backups, tokens and encounters in place", async () => {
  const { app, store, post, policy, offer, reserve, build } = await table();
  try {
    await policy(options);
    const position = await offer();
    const before = store.state.actors.length;
    const backup = structuredClone(reserve());
    const input = build(player, position);
    expect((await post(endpoint, build(player), player)).statusCode).toBe(409);
    expect((await post(endpoint, build(player, { ...position, expectedUpdatedAt: "2020-01-01T00:00:00.000Z" }), player)).statusCode).toBe(409);
    const candidates = [player, peer].map(user => ({ user, input: build(user, position), key: randomUUID() }));
    const attempts = await Promise.all(candidates.map(c => post(endpoint, c.input, c.user, c.key)));
    expect(attempts.map(a => a.statusCode).sort(), attempts.map(a => a.body.slice(0, 120)).join(" ")).toEqual([200, 409]);
    const idx = attempts.findIndex(a => a.statusCode === 200);
    const { user, input: winner, key } = candidates[idx]!;
    const hero: Actor = attempts[idx]!.json().actor;
    const replay = await post(endpoint, winner, user, key);
    expect(replay.statusCode, replay.body).toBe(200);
    expect(replay.json().actor.id).toBe(hero.id);
    expect(store.state.actors).toHaveLength(before + 1);
    expect(hero.ownerUserId).toBe(user);
    expect(canUpdateActorForUser(store, user, hero)).toBe(true);
    expect(canUpdateActorForUser(store, user === peer ? player : peer, hero)).toBe(false);
    expect(reserve().characterClaimOffered).toBeFalsy();
    expect(reserve().data).toEqual(backup.data);
    expect(reserve().ownerUserId).toBe(gm);
    const tokens = store.state.tokens.filter(t => t.actorId === hero.id);
    expect(tokens).toHaveLength(2);
    for (const token of tokens) {
      expect(isTokenOwnedByUser(store, user, token)).toBe(true);
      expect(token.name).toBe(input.name);
      expect(token.imageAssetId).toBeUndefined();
    }
    expect(tokens.find(t => t.id === "tok_next")?.x).toBe(340);
    expect(store.state.encounters.find(e => e.id === "enc_later")).toMatchObject({ tokenIds: ["tok_next"], partyActorIds: [hero.id] });
  } finally { await app.close(); }
});

it("leaves unrelated, hidden and withdrawn positions unchanged", async () => {
  const { app, store, post, build, policy, offer, reserve } = await table();
  try {
    await policy(options);
    const position = await offer();
    const before = store.state.actors.length;
    const input = build(player, position);
    expect((await post(endpoint, build(player, { ...position, actorId: "other" }), player)).statusCode).toBe(409);
    store.state.tokens.find(t => t.id === "tok_next")!.hidden = true;
    store.save(); store.flush();
    expect((await post(endpoint, input, player)).statusCode).toBe(409);
    store.state.tokens.find(t => t.id === "tok_next")!.hidden = false;
    store.save(); store.flush();
    await post(base + "/actors/" + position.actorId + "/claim-offer", { offered: false, expectedUpdatedAt: position.expectedUpdatedAt });
    expect((await post(endpoint, input, player)).statusCode).toBe(409);
    expect(store.state.actors).toHaveLength(before);
    expect(reserve().ownerUserId).toBe(gm);
    expect(store.state.tokens.find(t => t.id === "tok_next")?.actorId).toBe(position.actorId);
  } finally { await app.close(); }
});
