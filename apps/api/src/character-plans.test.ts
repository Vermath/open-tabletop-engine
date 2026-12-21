import { randomUUID } from "node:crypto";
import { makeArchive, type Actor } from "@open-tabletop/core";
import type { CharacterPlan } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { campaignId, endpoint, fighter, gm, guidedCreator, player, scores } from "./fixtures/guided-character.js";
import { characterPlanEvent, characterPlanEventForReader } from "./character-plan-routes.js";

const base = "/api/v1/campaigns/" + campaignId;
const route = base + "/character-plans";
const peer = "usr_peer";
const { ownerUserId: _owner, creationMode: _mode, ...origin } = fighter;
const choices = { ...origin, abilityScoreMethod: "point-buy", abilityScores: scores };

async function harness() {
  const creator = await guidedCreator();
  const { app, store, post } = creator;
  const state = store.state;
  state.campaigns.find((row) => row.id === campaignId)!.defaultSystemId = "dnd-5e-srd";
  const member = state.members.find((row) => row.userId === player && row.campaignId === campaignId)!;
  state.users.push({ ...state.users.find((row) => row.id === player)!, id: peer, email: "peer@example.test" });
  state.organizationMembers.push({ ...state.organizationMembers.find((row) => row.userId === player)!, id: "orgmem_peer", userId: peer });
  state.members.push({ ...member, id: "mem_peer", userId: peer });
  store.save();
  store.flush();
  // An unsuccessful mutation can restore a fresh durable state object.
  const seat = (userId: string) => store.state.members.find((row) => row.campaignId === campaignId && row.userId === userId)!;
  const read = async (id: string) => {
    const response = await app.inject({ method: "GET", url: base + "/snapshot", headers: { "x-user-id": id } });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(200);
    return response.json<{ characterPlans: CharacterPlan[] }>().characterPlans;
  };
  const send = { action: "send", memberId: member.id, memberUpdatedAt: member.updatedAt, expectedUpdatedAt: null, choices };
  const submit = async (build: object = choices) => {
    const result = await post(route, { ...send, choices: build }, player);
    expect(result.statusCode, result.body).toBe(200);
    return (await read(player))[0]!;
  };
  return { ...creator, read, seat, send, submit };
}

it("stores a player plan only after explicit send, scoped to that seat and the GMs", async () => {
  const { app, post, read, send, store, seat } = await harness();
  try {
    const before = store.state.actors.length;
    const messages = store.state.chat.length;
    expect((await post(endpoint + "/preview", choices, player)).json().preview.ok).toBe(true);
    expect(store.state.characterPlans).toEqual([]);
    expect((await post(endpoint, { ...fighter, ...choices }, player)).statusCode).toBe(403);
    expect((await post(route, send, gm)).statusCode).toBe(403);
    expect((await post(route, send, peer)).statusCode).toBe(409);
    expect((await post(route, send, player, "")).statusCode).toBe(400);
    for (const extra of [
      { data: { level: 20 } }, { ownerUserId: gm }, { derived: { hitPoints: 500 } }, { templateId: "unknown" },
      { classSkillProficiencies: ["perception", "perception"] }, { weaponMasteryChoices: [] },
      { originLanguageChoices: [null] }, { name: "  " }, { abilityScores: { ...scores, wisdom: 15 } },
    ]) {
      const response = await post(route, { ...send, choices: { ...choices, ...extra } }, player);
      expect(response.statusCode, response.body).toBe(400);
    }
    const key = randomUUID();
    const [first, replay] = await Promise.all([post(route, send, player, key), post(route, send, player, key)]);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json()).toEqual({ updated: true });
    expect(replay.json()).toEqual(first.json());
    expect(store.state.actors).toHaveLength(before);
    expect(store.state.chat).toHaveLength(messages);
    expect(store.state.characterPlans).toHaveLength(1);
    const plans = await read(player);
    expect(plans).toEqual([{ id: expect.any(String), userId: player, status: "sent", choices, updatedAt: expect.any(String) }]);
    expect(await read(gm)).toEqual(plans);
    expect(await read(peer)).toEqual([]);
    const event = characterPlanEvent(store.state.characterPlans[0]!, "send");
    expect(JSON.stringify(event)).not.toContain(choices.name);
    expect(characterPlanEventForReader(store, event, peer)).toBeUndefined();
    expect(characterPlanEventForReader(store, event, player)?.payload).toEqual({ refreshRequired: true });
    expect(characterPlanEventForReader(store, event, gm)?.payload).toEqual({ refreshRequired: true, notice: "plan" });
    const feedback = characterPlanEvent(store.state.characterPlans[0]!, "return");
    expect(characterPlanEventForReader(store, feedback, player)?.payload).toEqual({ refreshRequired: true, notice: "feedback" });
    expect(characterPlanEventForReader(store, feedback, gm)?.payload).toEqual({ refreshRequired: true });
    seat(peer).role = "observer";
    expect(await read(peer)).toEqual([]);
    expect((await post(route, { ...send, memberId: seat(peer).id }, peer)).statusCode).toBe(403);
    seat(peer).role = "assistant_gm";
    expect(await read(peer)).toEqual(plans);
    expect(makeArchive(store.state, campaignId).data.characterPlans).toEqual([]);
  } finally { await app.close(); }
});

it("returns a private note, requires an exact revision for resubmission, and invalidates open reviews after withdrawal", async () => {
  const { app, post, read, submit, send, store } = await harness();
  try {
    const plan = await submit();
    const review = { ...fighter, ...choices, sourcePlanId: plan.id };
    const ref = { id: plan.id, expectedUpdatedAt: plan.updatedAt };
    const ask = { action: "return", ...ref, feedback: "Please change the name." };
    expect((await post(route, ask, player)).statusCode).toBe(403);
    expect((await post(route, ask, peer)).statusCode).toBe(403);
    expect((await post(route, { ...ask, feedback: "" })).statusCode).toBe(400);
    expect((await post(route, ask)).statusCode).toBe(200);
    expect((await post(route, ask)).statusCode).toBe(409);
    expect((await post(endpoint, review)).statusCode).toBe(409);
    const returned = (await read(player))[0]!;
    expect(returned).toMatchObject({ status: "returned", feedback: ask.feedback });
    expect(await read(peer)).toEqual([]);
    const resend = { ...send, replaces: plan.id, expectedUpdatedAt: returned.updatedAt, choices: { ...choices, name: "New Moon" } };
    expect((await post(route, send, player)).statusCode).toBe(409);
    expect((await post(route, { ...resend, expectedUpdatedAt: plan.updatedAt }, player)).statusCode).toBe(409);
    expect((await post(route, resend, player)).statusCode).toBe(200);
    const updated = (await read(gm))[0]!;
    expect(updated.id).not.toBe(plan.id);
    expect(updated.feedback).toBeUndefined();
    expect(updated.choices.name).toBe("New Moon");
    expect((await post(endpoint + "/preview", review)).statusCode).toBe(409);
    expect((await post(endpoint, review)).statusCode).toBe(409);
    const withdraw = { action: "withdraw", id: updated.id, expectedUpdatedAt: updated.updatedAt };
    expect((await post(route, withdraw, peer)).statusCode).toBe(409);
    expect((await post(route, withdraw, gm)).statusCode).toBe(403);
    expect((await post(route, withdraw, player)).statusCode).toBe(200);
    expect(store.state.characterPlans).toEqual([]);
    expect((await post(endpoint, { ...review, sourcePlanId: updated.id })).statusCode).toBe(409);
  } finally { await app.close(); }
});

it("binds the sender's exact dice to GM preview and approval and consumes the plan once", async () => {
  const { app, post, read, submit, send, store, draw } = await harness();
  try {
    const rolls = await draw(player);
    const first = { ...origin, ...rolls };
    const foreign = await draw(gm);
    expect((await post(route, { ...send, choices: { ...origin, ...foreign } }, player)).statusCode).toBe(400);
    const plan = await submit(first);
    const input = { ...fighter, ...first, name: "Moss, edited", sourcePlanId: plan.id };
    const before = store.state.actors.length;
    expect((await post(endpoint + "/preview", input, peer)).statusCode).toBe(409);
    expect((await post(endpoint, input, player)).statusCode).toBe(403);
    expect((await post(endpoint, { ...input, sourcePlanId: undefined })).statusCode).toBe(400);
    expect((await post(endpoint, { ...input, ownerUserId: peer })).statusCode).toBe(409);
    expect((await post(endpoint, { ...input, creationMode: undefined })).statusCode).toBe(409);
    const anotherRoll = { ...input, ...await draw(player) };
    expect((await post(endpoint + "/preview", anotherRoll)).json().preview.ok).toBe(false);
    expect((await post(endpoint, anotherRoll)).statusCode).toBe(400);
    expect((await post(endpoint, { ...input, weaponMasteryChoices: [] })).statusCode).toBe(400);
    expect(await read(player)).toEqual([plan]);
    const derived = (await post(endpoint + "/preview", input)).json().preview.derived;
    const key = randomUUID();
    const reply = await post(endpoint, { ...input, data: { level: 20 } }, gm, key);
    expect(reply.statusCode, reply.body).toBe(200);
    const { actor } = reply.json<{ actor: Actor }>();
    expect(actor).toMatchObject({ name: input.name, ownerUserId: player, data: {
      level: 1, attributes: derived.abilityScores, dnd5eCharacterCreation: { options: rolls },
    } });
    expect(store.state.actors).toHaveLength(before + 1);
    expect(store.state.characterPlans).toEqual([]);
    expect((await post(endpoint, input)).statusCode).toBe(409);
    const replay = await post(endpoint, { ...input, data: { level: 20 } }, gm, key);
    expect(replay.json().actor.id).toBe(actor.id);
    expect(store.state.actors).toHaveLength(before + 1);
  } finally { await app.close(); }
});

it("keeps a plan across a same-role refresh without reviving it after a role change", async () => {
  const { app, post, read, submit, send, seat } = await harness();
  const setRole = async (role: "player" | "observer") => {
    const { id, updatedAt } = seat(player);
    const reply = await app.inject({
      method: "PATCH", url: base + "/members/" + id,
      headers: { "x-user-id": gm, "idempotency-key": randomUUID() },
      payload: { role, expectedUpdatedAt: updatedAt }
    });
    expect(reply.statusCode, reply.body).toBe(200);
    expect(seat(player).updatedAt).not.toBe(updatedAt);
  };
  try {
    const plan = await submit();
    const review = { ...fighter, ...choices, sourcePlanId: plan.id };
    await setRole("player");
    expect(await read(player)).toEqual([plan]);
    expect(await read(gm)).toEqual([plan]);
    expect(await read(peer)).toEqual([]);
    expect((await post(endpoint + "/preview", review)).statusCode).toBe(200);
    const stale = { ...send, replaces: plan.id, expectedUpdatedAt: plan.updatedAt };
    expect((await post(route, stale, player)).statusCode).toBe(409);
    await setRole("observer");
    await setRole("player");
    await setRole("player");
    expect(await read(player)).toEqual([]);
    expect(await read(gm)).toEqual([]);
    expect((await post(endpoint, review)).statusCode).toBe(409);
  } finally { await app.close(); }
});

it("does not recover a hidden plan when a new invitation restores access to the workspace", async () => {
  const { app, store, post, read, submit, seat } = await harness();
  try {
    const plan = await submit();
    const login = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email: "player@example.test" } });
    expect(login.statusCode).toBe(200);
    const created = await post(base + "/invites", { role: "player" });
    expect(created.statusCode, created.body).toBe(200);
    const { token, invite } = created.json();
    const memberId = seat(player).id;
    const org = store.state.campaigns.find((entry) => entry.id === campaignId)!.organizationId;
    store.state.organizationMembers = store.state.organizationMembers.filter((row) =>
      row.organizationId !== org || row.userId !== player);
    store.save();
    store.flush();
    expect(await read(gm)).toEqual([]);
    const accepted = await app.inject({
      method: "POST", url: "/api/v1/invites/accept",
      headers: { authorization: "Bearer " + login.json().token, "idempotency-key": randomUUID() },
      payload: { token, expectedUpdatedAt: invite.updatedAt },
    });
    expect(accepted.statusCode, accepted.body).toBe(200);
    expect(accepted.json().membership).toMatchObject({ id: memberId, role: "player" });
    expect(await read(gm)).toEqual([]);
    expect(await read(player)).toEqual([]);
    expect((await post(endpoint, { ...fighter, ...choices, sourcePlanId: plan.id })).statusCode).toBe(409);
  } finally { await app.close(); }
});

it("checks the sender's current membership and seat revision even during an open review", async () => {
  const { app, post, read, submit, seat, store } = await harness();
  try {
    const plan = await submit();
    const review = { ...fighter, ...choices, sourcePlanId: plan.id };
    const owner = () => store.state.users.find((row) => row.id === player)!;
    owner().disabledAt = new Date().toISOString();
    expect(await read(gm)).toEqual([]);
    expect((await post(endpoint, review)).statusCode).toBe(409);
    delete owner().disabledAt;
    seat(player).role = "observer";
    expect(await read(gm)).toEqual([]);
    expect((await post(endpoint + "/preview", review)).statusCode).toBe(409);
    seat(player).role = "player";
    seat(player).id = "new-seat";
    expect(await read(player)).toEqual([]);
    expect((await post(endpoint, review)).statusCode).toBe(409);
  } finally { await app.close(); }
});
