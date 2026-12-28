import { randomUUID } from "node:crypto";
import { makeArchive, type Actor, type ChatMessage, type ChatSpeaker } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { archiveWithRegeneratedIds } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player", guest = "guest";
const campaignId = "camp_demo", url = "/api/v1/chat/messages";
const headers = (userId: string, key: string = randomUUID()) => ({ "x-user-id": userId, "idempotency-key": key });
const speaker = (actor: Actor): ChatSpeaker => ({ actorId: actor.id, expectedActorUpdatedAt: actor.updatedAt });

function setup() {
  const store = new MemoryStateStore();
  const { state } = store;
  const original = state.actors.find((row) => row.id === "act_valen")!;
  const npc = { ...original, id: "npc", systemId: "generic-fantasy", ownerUserId: undefined,
    name: "The Locksmith", data: { secret: "Forgotten code" } };
  state.actors.push(npc);
  state.users.push({ ...state.users[1]!, id: guest, email: "guest@example.test" });
  state.members.push({ ...state.members[1]!, id: "mem_guest", userId: guest, role: "player" });
  state.organizationMembers.push({ ...state.organizationMembers[1]!, id: "orgmem_guest", userId: guest });
  state.permissionGrants.push({
    id: "grant", campaignId, subjectType: "user", subjectId: guest, permissions: ["actor.readPrivate", "actor.update"],
    createdAt: npc.createdAt, updatedAt: npc.updatedAt,
  });
  store.save();
  store.flush();
  return { store, npc, original };
}

it("requires current ownership or an unassigned GM character and never accepts a supplied byline", async () => {
  const { store, original, npc } = setup();
  const app = await buildApp({ store });
  const post = (from: string, overrides: object = {}) => app.inject({
    method: "POST", url, headers: headers(from),
    payload: { campaignId, body: "We have a bargain.", visibility: "public", expectedUserId: from, speakAs: speaker(original), ...overrides },
  });
  try {
    const count = store.state.chat.length;
    for (const change of [
      { expectedUserId: undefined }, { visibility: undefined }, { speakAs: { actorId: original.id } },
      { speakAs: { ...speaker(original), name: "Someone else" } }, { speakerName: "GM" }, { type: "system" },
      { type: "ooc" }, { type: "whisper", recipientUserIds: [guest] }, { type: "gm" }, { recipientUserIds: [guest] },
      { macroInvite: { macroId: "test", expectedMacroUpdatedAt: original.updatedAt } },
    ]) {
      const response = await post(player, change);
      expect(response.statusCode, JSON.stringify(change)).toBe(400);
    }
    for (const from of [guest, gm]) expect((await post(from)).statusCode).toBe(403);
    for (const from of [player, guest]) {
      const refused = await post(from, { speakAs: speaker(npc) });
      expect(refused.statusCode).toBe(403);
      expect(refused.body).not.toContain(npc.name);
    }
    expect((await post(player, { expectedUserId: gm })).statusCode).toBe(403);
    expect((await post(player, { speakAs: { ...speaker(original), actorId: "missing" } })).statusCode).toBe(403);
    expect(store.state.chat).toHaveLength(count);
    const response = await post(gm, { type: "emote", speakAs: speaker(npc) });
    expect(response.statusCode, response.body).toBe(200);
    const message = response.json<ChatMessage>();
    expect(message).toMatchObject({ userId: gm, speakerName: npc.name, type: "emote" });
    expect(response.body).not.toMatch(/Forgotten code|actorId|speakAs|expectedActorUpdatedAt/);
    const edit = await app.inject({ method: "PATCH", url: url + "/" + message.id, headers: headers(gm),
      payload: { body: "Changed terms.", expectedUpdatedAt: message.updatedAt } });
    expect(edit.statusCode).toBe(400);
    const own = await post(player);
    expect(own.json()).toMatchObject({ userId: player, speakerName: original.name });
    const plain = await post(player, { speakAs: undefined });
    expect(plain.json()).not.toHaveProperty("speakerName");
  } finally { await app.close(); }
});

it("binds a queued private reply to the reviewed revision and preserves only the posted name on retry, export and copy", async () => {
  const { store, original } = setup();
  const app = await buildApp({ store });
  const send = (speakAs: ChatSpeaker, replyToMessageId: string, key: string) => app.inject({
    method: "POST", url, headers: headers(player, key), payload: {
      campaignId, expectedUserId: player, visibility: "whisper", recipientUserIds: [gm], type: "emote",
      body: "lights [[1d6]] candles", inlineRoll: true, speakAs, replyToMessageId,
    },
  });
  const rename = (name: string, updatedAt: string) => {
    const actor = store.state.actors.find((item) => item.id === original.id)!;
    Object.assign(actor, { name, updatedAt });
    store.save();
    store.flush();
    return speaker(actor);
  };
  try {
    const reply = await app.inject({ method: "POST", url, headers: headers(gm),
      payload: { campaignId, body: "How many candles?", visibility: "whisper", recipientUserIds: [player] } });
    const parent = reply.json<ChatMessage>().id;
    const before = speaker(original);
    const approved = rename(campaignId, "2030-01-01T00:00:00.000Z");
    const count = store.state.rolls.length;
    const stale = await send(before, parent, "stale-speaker");
    expect(stale.statusCode, stale.body).toBe(409);
    expect(store.state.rolls).toHaveLength(count);
    const result = await send(approved, parent, "approved");
    expect(result.statusCode, result.body).toBe(200);
    const message = result.json<ChatMessage>();
    expect(message).toMatchObject({ speakerName: campaignId, userId: player, replyToMessageId: parent, recipientUserIds: [gm],
      visibility: "whisper", type: "emote", rollId: store.state.rolls.at(-1)!.id });
    const replacement = rename("An unrevealed alias", "2031-01-01T00:00:00.000Z");
    const replay = await send(approved, parent, "approved");
    expect(replay.headers["idempotency-replayed"]).toBe("true");
    expect(replay.json()).toEqual(message);
    expect(store.state.rolls).toHaveLength(count + 1);
    for (const path of [url + "?campaignId=" + campaignId, "/api/v1/campaigns/" + campaignId + "/chat/export"]) {
      const read = (user: string) => app.inject({ method: "GET", url: path, headers: headers(user) });
      const author = await read(player), recipient = await read(gm), excluded = await read(guest);
      expect(author.body).toContain(message.id);
      expect(recipient.body).toContain(message.id);
      expect(recipient.body).not.toMatch(/An unrevealed alias|act_valen|expectedActorUpdatedAt/);
      expect(excluded.body).not.toContain(message.id);
    }
    const search = (userId: string) => app.inject({
      method: "GET", url: "/api/v1/campaigns/" + campaignId + "/search?types=chat&q=" + campaignId, headers: headers(userId),
    });
    const found = await search(gm);
    expect(found.statusCode, found.body).toBe(200);
    expect(found.body).toContain(message.id);
    expect(found.body).toContain("Demo Player as " + campaignId);
    expect((await search(guest)).body).not.toContain(message.id);
    const actor = store.state.actors.find((item) => item.id === original.id)!;
    actor.ownerUserId = guest;
    store.save();
    store.flush();
    expect((await send(replacement, parent, "transferred")).statusCode).toBe(403);
    const archive = makeArchive(store.state, campaignId);
    const check = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 1_000_000 });
    const checked = check();
    expect(checked.ok, checked.ok ? "" : checked.error).toBe(true);
    const copy = archiveWithRegeneratedIds(archive, { userId: gm, organizationId: "org_demo" });
    expect(copy.data.chat.find((entry) => entry.body === message.body)?.speakerName).toBe(campaignId);
    const saved = archive.data.chat.find((entry) => entry.id === message.id)!;
    for (const patch of [{ type: "system" }, { speakerName: "GM\nA fake message" }, { speakerName: "\u202Erev" },
      { speakerName: "a".repeat(121) }, { speakAs: replacement }]) {
      Object.assign(saved, message, patch);
      expect(check()).toMatchObject({ ok: false, error: expect.stringContaining("Character chat") });
    }
  } finally { await app.close(); }
});

it("keeps server-authored message types out of ordinary chat and limits /gm to private messages", async () => {
  const { store } = setup();
  const app = await buildApp({ store });
  try {
    const send = (type: string, visibility = "public") => app.inject({
      method: "POST", url, headers: headers(player), payload: { campaignId, body: "Test post", type, visibility },
    });
    const count = store.state.chat.length;
    for (const type of ["system", "ai", "plugin", "roll", "gm"]) {
      expect((await send(type)).statusCode, type).toBe(400);
    }
    expect(store.state.chat).toHaveLength(count);
    const gmMessage = await send("gm", "gm_only");
    expect(gmMessage.statusCode).toBe(200);
    expect(gmMessage.json()).toMatchObject({ type: "gm", visibility: "gm_only", userId: player });
  } finally {
    await app.close();
  }
});
