import { randomUUID } from "node:crypto";
import { makeArchive, type ChatMessage, type DiceRoll } from "@open-tabletop/core";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player", owl = "owl", observer = "bystander";
const url = "/api/v1/chat/messages";
const campaignId = "camp_demo";
const prefix = "/api/v1/campaigns/" + campaignId;
const body = "🔥 I light [[2d6 + 3]] lanterns.";

it("rolls only an explicit message, saves and verifies one linked pair, and enforces chat visibility on both records", async () => {
  const store = new MemoryStateStore();
  for (const userId of [owl, observer]) {
    const member = store.state.members[1]!;
    store.state.users.push({ ...store.state.users[1]!, id: userId, email: userId + "@example.test" });
    store.state.members.push({ ...member, id: "mem_" + userId, userId, role: userId === observer ? "observer" : "player" });
    store.state.organizationMembers.push({ ...store.state.organizationMembers[1]!, id: "orgmem_" + userId, userId });
    if (userId === observer) store.state.permissionGrants.push({
      id: "write", campaignId, subjectType: "user", subjectId: observer, permissions: ["chat.write"],
      createdAt: member.createdAt, updatedAt: member.updatedAt,
    });
  }
  store.save();
  store.flush();
  const app = await buildApp({ store });
  const send = (data: Record<string, unknown>, from = player, key: string = randomUUID()) => app.inject({
    method: "POST", url, headers: { "x-user-id": from, "idempotency-key": key }, payload: { campaignId, body, ...data },
  });
  const read = (userId: string, path: string) => app.inject({ method: "GET", url: prefix + path, headers: { "x-user-id": userId } });
  try {
    const initialRolls = store.state.rolls.length;
    const plain = await send({});
    expect(plain.json()).toMatchObject({ body });
    expect(plain.json()).not.toHaveProperty("rollId");
    const count = store.state.chat.length;
    for (const data of [
      { body: "[[1d20]] [[1d8]]" }, { body: "[[/gmroll d20]]" }, { body: "[[d20+@level]]" }, { body: "[[2d0]]" },
      { type: "system" }, { inlineRollAt: 2 }, { inlineRoll: "yes" }, { visibility: "whisper" }, { rollId: "fictional" },
    ]) expect((await send({ inlineRoll: true, ...data })).statusCode, JSON.stringify(data)).toBe(400);
    expect((await send({ inlineRoll: true }, observer)).statusCode).toBe(403);
    expect((await send({ inlineRoll: true, expectedUserId: gm })).statusCode).toBe(403);
    expect(store.state.rolls).toHaveLength(initialRolls);
    expect(store.state.chat).toHaveLength(count);

    const whisper = { inlineRoll: true, visibility: "whisper", recipientUserIds: [owl], replyToMessageId: plain.json().id };
    const attempt = () => send(whisper, player, "inline-roll");
    const first = await attempt();
    expect(first.statusCode, first.body).toBe(200);
    const message = first.json<ChatMessage>();
    const roll = store.state.rolls.at(-1)!;
    expect(roll).toMatchObject({ userId: player, formula: "2d6 + 3", visibility: "whisper", fairness: { serverSeed: expect.any(String) } });
    expect(message).toMatchObject({ rollId: roll.id, visibility: "whisper", recipientUserIds: [owl],
      replyToMessageId: whisper.replyToMessageId, inlineRollAt: "🔥 I light ".length, body: "🔥 I light " + roll.total + " lanterns." });
    const replay = await attempt();
    expect(replay.headers["idempotency-replayed"]).toBe("true");
    expect(replay.json()).toEqual(message);
    expect(store.state.rolls).toHaveLength(initialRolls + 1);
    expect(store.state.chat).toHaveLength(count + 1);

    for (const user of [gm, player, owl, observer]) {
      const visible = user !== observer;
      const snapshot = (await read(user, "/snapshot")).json<{ chat: ChatMessage[]; rolls: DiceRoll[] }>();
      expect(snapshot.chat.some((row) => row.id === message.id)).toBe(visible);
      expect(snapshot.rolls.some((row) => row.id === roll.id)).toBe(visible);
      const list = (await read(user, "/rolls")).json<DiceRoll[]>();
      expect(list.some((row) => row.id === roll.id)).toBe(visible);
      const proof = await read(user, "/rolls/" + roll.id + "/verify");
      expect(proof.statusCode).toBe(visible ? 200 : 404);
      if (visible) expect(proof.json()).toMatchObject({ verified: true, expected: { total: roll.total } });
      else expect(proof.body).not.toContain(roll.fairness!.serverSeed);
    }
    const edit = await app.inject({ method: "PATCH", url: url + "/" + message.id,
      headers: { "x-user-id": player, "idempotency-key": randomUUID() },
      payload: { body: "A different result", expectedUpdatedAt: message.updatedAt } });
    expect(edit.statusCode).toBe(400);
    expect((await send({ inlineRoll: true, replyToMessageId: message.id }, owl)).statusCode).toBe(403);
    const privateRoll = (await send({ inlineRoll: true, visibility: "gm_only" }, gm)).json<ChatMessage>();
    expect((await read(player, "/rolls/" + privateRoll.rollId + "/verify")).statusCode).toBe(404);
    const note = (await send({ inlineRoll: true, visibility: "gm_only" }, player)).json<ChatMessage>();
    for (const user of [player, gm, owl]) {
      expect((await read(user, "/rolls/" + note.rollId + "/verify")).statusCode).toBe(user === owl ? 404 : 200);
    }
    const shared = (await send({ inlineRoll: true, type: "emote", body: "[[1d6]] steps" })).json<ChatMessage>();
    expect(shared.inlineRollAt).toBe(0);
    expect((await read(observer, "/rolls/" + shared.rollId + "/verify")).statusCode).toBe(200);

    const archive = makeArchive(store.state, campaignId);
    const check = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 1_000_000 });
    expect(check()).toMatchObject({ ok: true });
    const archived = archive.data.chat.find((entry) => entry.id === message.id)!;
    for (const change of [{ inlineRollAt: -1 }, { userId: owl }, { visibility: "public" }, { body: "A different result" }]) {
      Object.assign(archived, message, change);
      expect(check()).toMatchObject({ ok: false, error: expect.stringContaining("inline roll") });
    }
  } finally {
    await app.close();
  }
});


it("leaves chat and roll history untouched when ordinary or inline dice are unsafe or ambiguous", async () => {
  const store = new MemoryStateStore();
  const app = await buildApp({ store });
  const counts = () => [store.state.rolls.length, store.state.chat.length];
  const initial = counts();
  const post = (target: string, data: Record<string, unknown>) => app.inject({
    method: "POST", url: target, headers: { "x-user-id": gm, "idempotency-key": randomUUID() },
    payload: { campaignId, ...data },
  });
  try {
    for (const formula of [
      "9007199254740991+2-9007199254740991+1d6", "-9007199254740991-2+9007199254740991+1d6",
      "1d6+1e308+1e308", "1d6 2", "1d6 + 2 3", "1d9007199254740992",
    ]) {
      expect((await post("/api/v1/dice/roll", { formula })).statusCode, formula).toBe(400);
      expect((await post(url, { inlineRoll: true, body: `Check [[${formula}]]` })).statusCode, formula).toBe(400);
      expect(counts()).toEqual(initial);
    }
    const ok = await post("/api/v1/dice/roll", { formula: "  /roll 1 d 6 + 2" });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().total).toBe(ok.json().terms[0].results[0] + 2);
    expect(counts()).toEqual(initial.map(n => n + 1));
  } finally {
    await app.close();
  }
});
