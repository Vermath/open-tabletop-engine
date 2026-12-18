import { randomUUID } from "node:crypto";
import { makeArchive, type ChatMessage, type DiceMacro, type DiceRoll, type PermissionName } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { MemoryStateStore } from "./store.js";

const campaignId = "camp_demo";
const campaign = "/api/v1/campaigns/" + campaignId;
const chat = "/api/v1/chat/messages";
const gm = "usr_demo_gm", player = "usr_demo_player", observer = "reader";
const headers = (userId: string, key: string = randomUUID()) => ({ "x-user-id": userId, "idempotency-key": key });
const reference = (macro: DiceMacro) => ({ macroId: macro.id, expectedMacroUpdatedAt: macro.updatedAt });

async function setup() {
  const store = new MemoryStateStore();
  const member = store.state.members[1]!;
  store.state.users.push({ ...store.state.users[1]!, id: observer, email: "reader@example.test" });
  store.state.members.push({ ...member, id: "reader-seat", userId: observer, role: "observer" });
  store.state.organizationMembers.push({ ...store.state.organizationMembers[1]!, id: "org-reader", userId: observer });
  const grant = (permissions: PermissionName[]) => {
    store.state.permissionGrants = store.state.permissionGrants.filter((item) => item.subjectId !== observer);
    store.state.permissionGrants.push({
      id: "reader-permissions", subjectType: "user", subjectId: observer, campaignId, permissions,
      createdAt: member.createdAt, updatedAt: member.updatedAt,
    });
    store.save();
    store.flush();
  };
  grant([]);
  const app = await buildApp({ store });
  async function create(name: string, visibility = "public") {
    const response = await app.inject({ method: "POST", url: campaign + "/dice-macros", headers: headers(gm),
      payload: { name, formula: "{@attributes.strength}d10>={@ask.mark}", visibility } });
    expect(response.statusCode, response.body).toBe(200);
    return response.json<DiceMacro>();
  }
  const saved = await create("Hold the lantern");
  const state = store.state;
  const actor = state.actors.find((item) => item.id === "act_valen")!;
  const invite = (overrides: object = {}, userId = gm, key?: string) => app.inject({
    method: "POST", url: chat, headers: headers(userId, key), payload: {
      campaignId, expectedUserId: userId, visibility: "public", body: "Who guards the rear?", macroInvite: reference(saved), ...overrides,
    },
  });
  const roll = (messageId: string, review: object = {}, overrides: object = {}, userId = player, key?: string) => app.inject({
    method: "POST", url: "/api/v1/dice/roll", headers: headers(userId, key), payload: {
      campaignId, expectedUserId: userId, formula: "2d10>=8", visibility: "public",
      macro: { ...reference(saved), inviteMessageId: messageId, inputs: [{ name: "mark", value: 8 }],
        actorId: actor.id, expectedActorUpdatedAt: actor.updatedAt, visibility: "public", ...review },
      ...overrides,
    },
  });
  return { app, store, create, saved, grant, invite, roll, actor };
}

describe("public macro invitations", () => {
  it("separates publishing, reading and rolling and never posts formula, prompt answers or sheet data with an invitation", async () => {
    const { app, store, saved, grant, invite, create, roll } = await setup();
    try {
      const hidden = await create("Secret signal", "gm_only");
      const before = store.state.chat.length;
      const rolls = store.state.rolls.length;
      expect((await invite({}, player)).statusCode).toBe(403);
      for (const permissions of [["campaign.update", "dice.roll"], ["campaign.update", "chat.write"], ["chat.write", "dice.roll"]] as PermissionName[][]) {
        grant(permissions);
        expect((await invite({}, observer)).statusCode).toBe(403);
      }
      grant([]);
      const privateAttempt = await invite({ macroInvite: reference(hidden) });
      expect(privateAttempt.statusCode).toBe(404);
      expect(privateAttempt.body).not.toContain(hidden.name);
      expect((await invite({ expectedUserId: player })).statusCode).toBe(403);
      expect((await invite({ macroInvite: { ...reference(saved), expectedMacroUpdatedAt: "2024-01-01T00:00:00.000Z" } })).statusCode).toBe(409);
      for (const overrides of [
        { expectedUserId: undefined }, { visibility: undefined }, { visibility: "gm_only" }, { visibility: "whisper", recipientUserIds: [player] },
        { inlineRoll: true }, { recipientUserIds: [player] }, { replyToMessageId: "parent" }, { sceneId: "scene" }, { type: "emote" }, { type: "system" },
        { body: "/gm secret" }, { body: "Try [[d20]]" }, { body: "a".repeat(241) }, { macroInvite: null }, { macroInvite: {} },
        { macroInvite: { ...reference(saved), formula: "d20" } }, { macroInvite: { ...reference(saved), actorId: "act_valen" } },
      ]) expect((await invite(overrides)).statusCode, JSON.stringify(overrides)).toBe(400);
      expect(store.state.chat).toHaveLength(before);
      const sent = await invite({}, gm, "share-once");
      expect(sent.statusCode, sent.body).toBe(200);
      const message = sent.json<ChatMessage>();
      expect(message).toMatchObject({ visibility: "public", type: "plain", macroInvite: reference(saved), body: "Who guards the rear?" });
      expect(sent.body).not.toMatch(/strength|@ask|Hold the lantern|Secret signal|act_valen|rollId/);
      expect((await invite({}, gm, "share-once")).json()).toEqual(message);
      expect(store.state.chat).toHaveLength(before + 1);
      expect(store.state.rolls).toHaveLength(rolls);
      const edit = await app.inject({ method: "PATCH", url: chat + "/" + message.id, headers: headers(gm),
        payload: { expectedUpdatedAt: message.updatedAt, body: "Altered after review" } });
      expect(edit.statusCode).toBe(400);

      const view = await app.inject({ method: "GET", url: campaign + "/snapshot", headers: headers(observer) });
      expect(view.statusCode).toBe(200);
      expect(view.body).toContain(message.body);
      expect(view.body).not.toContain(saved.formula);
      expect(view.body).not.toContain(saved.name);
      expect((await roll(message.id, {}, {}, observer)).statusCode).toBe(403);

      const archive = makeArchive(store.state, campaignId);
      const check = () => validateCampaignArchiveShape(archive, { maxAssetBytes: 1_000_000 });
      expect(check().ok).toBe(true);
      const archived = archive.data.chat.find((entry) => entry.id === message.id)!;
      for (const change of [{ visibility: "whisper" }, { body: "/r 1d6" }, { macroInvite: { ...reference(saved), name: "Secret" } }]) {
        Object.assign(archived, message, change);
        expect(check().ok).toBe(false);
      }
    } finally { await app.close(); }
  });

  it("answers the exact prompt with the reader's own sheet and idempotency key, rejecting stale, removed and substituted requests", async () => {
    const { app, store, invite, roll, actor, saved, create } = await setup();
    try {
      const sent = await invite();
      expect(sent.statusCode, sent.body).toBe(200);
      const message = sent.json<ChatMessage>();
      const other = await create("Other challenge");
      const before = store.state.rolls.length;
      expect((await roll(message.id, reference(other))).statusCode).toBe(404);
      expect((await roll("missing")).statusCode).toBe(404);
      expect((await roll(message.id, {}, { expectedUserId: undefined })).statusCode).toBe(400);
      expect((await roll(message.id, {}, { formula: "3d10>=8" })).statusCode).toBe(409);
      expect((await roll(message.id, {}, { macro: {
        template: "2d10>=8", inviteMessageId: message.id, inputs: [], visibility: "public",
      } })).statusCode).toBe(400);
      actor.ownerUserId = gm;
      expect((await roll(message.id)).statusCode).toBe(404);
      actor.ownerUserId = player;
      expect(store.state.rolls).toHaveLength(before);

      const submit = () => roll(message.id, {}, {}, player, "answer-once");
      const accepted = await submit();
      expect(accepted.statusCode, accepted.body).toBe(200);
      const recorded = accepted.json<DiceRoll>();
      expect(recorded).toMatchObject({ formula: "2d10>=8", label: saved.name, userId: player });
      expect((await submit()).json()).toEqual(recorded);
      const replies = store.state.chat.filter((item) => item.replyToMessageId === message.id);
      expect(replies).toHaveLength(1);
      expect(replies[0]).toMatchObject({ visibility: "public", rollId: recorded.id, userId: player });
      expect(JSON.stringify([replies, recorded])).not.toMatch(/act_valen|@ask|strength|mark|actorId|macroInvite/);
      const quiet = await roll(message.id, { visibility: "gm_only" }, { visibility: "gm_only" });
      expect(quiet.statusCode, quiet.body).toBe(200);
      const observerView = await app.inject({ method: "GET", url: campaign + "/snapshot", headers: headers(observer) });
      expect(observerView.body).not.toContain(quiet.json<DiceRoll>().id);
      expect(store.state.rolls).toHaveLength(before + 2);

      const removed = await app.inject({ method: "DELETE", url: chat + "/" + message.id + "?expectedUpdatedAt=" +
        encodeURIComponent(message.updatedAt), headers: headers(gm) });
      expect(removed.statusCode, removed.body).toBe(200);
      expect((await roll(message.id)).statusCode).toBe(404);
      const second = (await invite()).json<ChatMessage>();
      const changed = await app.inject({ method: "PATCH", url: "/api/v1/dice-macros/" + saved.id, headers: headers(gm),
        payload: { expectedUpdatedAt: saved.updatedAt, formula: "2d10>=8" } });
      expect(changed.statusCode, changed.body).toBe(200);
      expect((await roll(second.id)).statusCode).toBe(409);
      expect((await roll(second.id, reference(changed.json<DiceMacro>()))).statusCode).toBe(404);
      expect(store.state.rolls).toHaveLength(before + 2);
    } finally { await app.close(); }
  });
});
