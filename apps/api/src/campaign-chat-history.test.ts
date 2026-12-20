import { mkdtempSync, rmSync } from "node:fs";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeArchive, type CampaignArchive, type ChatMessage } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import { canReadDiceRoll, visibleChatHistory } from "./campaign-record-access.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { MemoryStateStore } from "./store.js";
import { makeTableRoll } from "./table-roll.js";

const campaignId = "camp_demo";
const prefix = "/api/v1/campaigns/" + campaignId;
const gm = "usr_demo_gm";
const player = "usr_demo_player";

function linkedPair() {
  const roll = {
    ...makeTableRoll({ campaignId, userId: gm, formula: "1d20", label: "Lanternstone", visibility: "public" }),
    actorId: "act_valen",
  };
  const message: ChatMessage = {
    id: "msg_lantern", campaignId, userId: gm, type: "roll", body: "Lanternstone " + roll.total,
    visibility: "public", recipientUserIds: [], rollId: roll.id, createdAt: roll.createdAt, updatedAt: roll.updatedAt,
  };
  const secret: ChatMessage = { ...message, id: "msg_private", visibility: "gm_only" };
  return { roll, message, secret };
}

describe("campaign chat and roll visibility", () => {
  it("checks grants once per read and observes expiry, revocation and a new recipient on the next read", () => {
    const store = new MemoryStateStore();
    const { roll, secret } = linkedPair();
    const { createdAt, updatedAt } = roll;
    const whisper: ChatMessage = { ...secret, visibility: "whisper", recipientUserIds: [player] };
    store.state.rolls = Array.from({ length: 300 }, (_, i) => ({ ...roll, id: "roll_" + i }));
    store.state.chat = store.state.rolls.map(({ id }) => ({ ...secret, id: "msg_" + id, rollId: id }));
    const read = () => visibleChatHistory(store, player, campaignId);
    const checks = vi.spyOn(store.state.members, "find");
    try {
      expect(read()).toEqual({ chat: [], rolls: [] });
      expect(checks.mock.calls.length).toBeLessThanOrEqual(3);
    } finally {
      checks.mockRestore();
    }
    store.state.permissionGrants.push({
      id: "permission", campaignId, createdAt, updatedAt, subjectType: "user", subjectId: player,
      permissions: ["journal.readSecret"], expiresAt: "2000-01-01T00:00:00.000Z",
    });
    expect(read().rolls).toHaveLength(0);
    store.state.permissionGrants[0]!.expiresAt = undefined;
    expect(read().rolls).toHaveLength(300);
    store.state.permissionGrants = [];
    expect(read().rolls).toHaveLength(0);

    store.state.rolls = [roll];
    store.state.chat = [whisper, { ...whisper, id: "another", recipientUserIds: [] }];
    expect(read()).toEqual({ chat: [], rolls: [] });
    store.state.chat[1]!.recipientUserIds.push(player);
    const restricted = { ...roll, hasPrivateChatLink: true };
    expect(read()).toEqual({ chat: store.state.chat, rolls: [restricted] });
    expect(roll).not.toHaveProperty("hasPrivateChatLink");
    store.state.chat = [{ ...whisper, visibility: "public", recipientUserIds: [] }];
    store.state.chat.push({ ...secret, id: "elsewhere", campaignId: "another_campaign" });
    expect(read().rolls).toEqual([roll]);
  });

  it("marks only a more restrictive live link, keeping ordinary private rolls unchanged", () => {
    const store = new MemoryStateStore();
    const { roll, secret } = linkedPair();
    const gmRoll = { ...roll, visibility: "gm_only" as const };
    const whisper = { ...secret, visibility: "whisper" as const, recipientUserIds: [player] };
    const read = () => visibleChatHistory(store, gm, campaignId).rolls;
    store.state.rolls = [gmRoll];
    store.state.chat = [secret];
    expect(read()).toEqual([gmRoll]);
    store.state.chat = [whisper];
    expect(read()).toEqual([{ ...gmRoll, hasPrivateChatLink: true }]);
    const whisperRoll = { ...roll, visibility: "whisper" as const };
    store.state.rolls = [whisperRoll];
    expect(read()).toEqual([whisperRoll]);
  });

  it.each(["first", "last"])("honors the private imported link when it appears %s", async (order) => {
    const store = new MemoryStateStore();
    const { roll, message, secret } = linkedPair();
    const actor = store.state.actors.find((entry) => entry.id === roll.actorId)!;
    actor.data.heroicInspiration = true;
    store.state.rolls = [roll];
    store.state.chat = order === "first" ? [secret, message] : [message, secret];
    const archive = makeArchive(store.state, campaignId);
    expect(validateCampaignArchiveShape(archive, { maxAssetBytes: 1_000_000 })).toMatchObject({ ok: true });
    store.save();
    store.flush();
    const app = await buildApp({ store, requestLogStream: { write() {} } });
    await app.ready();
    const peers: Array<() => void> = [];
    const listen = async (userId: string) => {
      const socket = new Socket();
      const connection = await app.injectWS("/api/v1/realtime?campaignId=" + campaignId + "&userId=" + userId, wsUpgradeContext(socket));
      peers.push(() => { connection.terminate(); socket.destroy(); });
      const received: string[] = [];
      connection.on("message", (raw: unknown) => received.push(String(raw)));
      return received;
    };
    try {
      for (const userId of [player, gm]) {
        const get = (url: string) => app.inject({ method: "GET", url, headers: { "x-user-id": userId } });
        for (const url of [
          "/api/v1/chat/messages", "/api/v1/chat/messages?campaignId=" + campaignId, prefix + "/chat/export",
          prefix + "/rolls", prefix + "/snapshot", prefix + "/search?q=lanternstone&types=chat,roll",
        ]) {
          const response = await get(url);
          expect(response.statusCode, url).toBe(200);
          expect(response.body.includes(roll.id), url).toBe(userId === gm);
          if (userId === player) expect(response.body, url).not.toContain(message.id);
        }
        expect((await get(prefix + "/rolls/" + roll.id + "/verify")).statusCode).toBe(userId === gm ? 200 : 404);
      }

      const reroll = await app.inject({
        method: "POST", url: prefix + "/systems/dnd-5e-srd/actors/" + actor.id + "/heroic-inspiration/reroll",
        headers: { "x-user-id": player, "idempotency-key": "hero-conflict" },
        payload: { expectedActorUpdatedAt: actor.updatedAt, originalRollId: roll.id, selectedTermIndex: 0, selectedResultIndex: 0 },
      });
      expect(reroll.statusCode, reroll.body).toBe(404);
      expect(actor.data.heroicInspiration).toBe(true);
      expect(store.state.rolls).toHaveLength(1);
      const member = await listen(player);
      const host = await listen(gm);
      const edit = await app.inject({
        method: "PATCH", url: "/api/v1/chat/messages/" + message.id, headers: { "x-user-id": gm, "idempotency-key": "edit-conflict" },
        payload: { body: "Edited lanternstone", expectedUpdatedAt: message.updatedAt },
      });
      expect(edit.statusCode, edit.body).toBe(200);
      await expect.poll(() => host.join("")).toContain("Edited lanternstone");
      expect(member.join("")).not.toContain("Edited lanternstone");
      expect(member.join("")).not.toContain(roll.id);
      if (order === "first") {
        // A reader of GM notes can see both links before deletion. Losing
        // access must trigger a refresh without repeating private text or IDs.
        store.state.permissionGrants.push({
          id: "note-reader", campaignId, subjectType: "user", subjectId: player, permissions: ["journal.readSecret"],
          createdAt: roll.createdAt, updatedAt: roll.updatedAt,
        });
        const restricted = { ...roll, hasPrivateChatLink: true };
        const get = async (url: string) => {
          const response = await app.inject({ method: "GET", url, headers: { "x-user-id": player } });
          expect(response.statusCode, url).toBe(200);
          return response.json();
        };
        const snapshot = await get(prefix + "/snapshot?historyLimit=1");
        expect(snapshot.chat).toEqual([edit.json()]);
        expect(snapshot.rolls).toEqual([restricted]);
        expect(snapshot.history.collections.chat).toEqual({ total: 2, returned: 1, truncated: true });
        expect((await get(prefix + "/rolls?limit=1")).items).toEqual([restricted]);
        expect((await get("/api/v1/chat/messages?campaignId=" + campaignId + "&limit=1&offset=1")).items).toEqual([edit.json()]);
        expect(store.state.rolls[0]).not.toHaveProperty("hasPrivateChatLink");
        const exported = makeArchive(store.state, campaignId);
        expect(exported.data.rolls).toEqual([roll]);
        expect(validateCampaignArchiveShape(exported, { maxAssetBytes: 1_000_000 })).toMatchObject({ ok: true });
        const modified = { ...exported, data: { ...exported.data, rolls: [{ ...roll, hasPrivateChatLink: true }] } };
        expect(validateCampaignArchiveShape(modified, { maxAssetBytes: 1_000_000 })).toMatchObject({
          ok: false, error: expect.stringContaining("hasPrivateChatLink"),
        });
      }
      const deletion = await app.inject({
        method: "DELETE", url: "/api/v1/chat/messages/" + secret.id + "?expectedUpdatedAt=" + encodeURIComponent(secret.updatedAt),
        headers: { "x-user-id": gm, "idempotency-key": "delete-conflict" },
      });
      expect(deletion.statusCode, deletion.body).toBe(200);
      await expect.poll(() => host.join("")).toContain("chat.message.deleted");
      if (order === "first") await expect.poll(() => member.join("")).toContain("refreshRequired");
      else expect(member.join("")).not.toContain("chat.message.deleted");
      expect(member.join("")).not.toContain(roll.id);
      expect(member.join("")).not.toContain(secret.id);
      expect(member.join("")).not.toContain("Lanternstone");
      expect(store.state.chat.map((row) => row.id)).toEqual([message.id]);
      expect(visibleChatHistory(store, player, campaignId)).toEqual({ chat: [], rolls: [] });
      expect(visibleChatHistory(store, gm, campaignId).rolls).toEqual([expect.objectContaining({ requiresChatModeration: true })]);
    } finally {
      for (const close of peers) close();
      await app.close();
    }
  });

  it("keeps private imported links restricted when a moderator deletes all of a scene's messages", async () => {
    const store = new MemoryStateStore();
    const scene = store.state.scenes.find((entry) => entry.campaignId === campaignId)!;
    const { message, roll, secret } = linkedPair();
    const ordinary = linkedPair();
    const removed = { ...ordinary.message, id: "removed", sceneId: scene.id };
    store.state.chat = [message, { ...secret, sceneId: scene.id }, removed];
    store.state.rolls = [roll, ordinary.roll];
    const app = await buildApp({ store, requestLogStream: { write() {} } });
    try {
      const result = await app.inject({
        method: "DELETE", url: "/api/v1/scenes/" + scene.id + "?expectedUpdatedAt=" + encodeURIComponent(scene.updatedAt),
        headers: { "x-user-id": gm, "idempotency-key": "delete-linked-scene" },
      });
      expect(result.statusCode, result.body).toBe(200);
      expect(store.state.chat).toEqual([message]);
      expect(visibleChatHistory(store, player, campaignId)).toEqual({ chat: [], rolls: [ordinary.roll] });
      expect(roll.requiresChatModeration).toBe(true);
      expect(ordinary.roll).not.toHaveProperty("requiresChatModeration");
    } finally {
      await app.close();
    }
  });

  it("preserves a removed private link's restriction across SQLite restart and archive copy, without changing normal deletions", async () => {
    const directory = mkdtempSync(join(tmpdir(), "otte-chat-access-"));
    const file = join(directory, "history.sqlite");
    let store = new SqliteStateStore(file, { seedDemo: true });
    const { roll, secret } = linkedPair();
    const ordinary = linkedPair();
    const normal = { ...ordinary.message, id: "ordinary" };
    store.state.rolls = [roll, ordinary.roll];
    store.state.chat = [secret, normal];
    store.save();
    store.flush();
    const app = await buildApp({ store, uploadDir: directory, requestLogStream: { write() {} } });
    let closed = false;
    const headers = (key: string) => ({ "x-user-id": gm, "idempotency-key": key });
    try {
      for (const message of [normal, secret]) {
        const response = await app.inject({
          method: "DELETE", url: "/api/v1/chat/messages/" + message.id + "?expectedUpdatedAt=" + encodeURIComponent(message.updatedAt),
          headers: headers("delete-" + message.id),
        });
        expect(response.statusCode, response.body).toBe(200);
      }
      expect(store.state.chat).toEqual([]);
      expect(ordinary.roll).not.toHaveProperty("requiresChatModeration");
      expect(roll.requiresChatModeration).toBe(true);
      expect(canReadDiceRoll(store, player, roll)).toBe(false);
      expect(canReadDiceRoll(store, gm, roll)).toBe(true);
      expect(visibleChatHistory(store, player, campaignId).rolls).toEqual([ordinary.roll]);
      const relink = await app.inject({
        method: "POST", url: "/api/v1/chat/messages", headers: headers("attempt-relink"),
        payload: { campaignId, body: "Public again?", visibility: "public", rollId: roll.id },
      });
      expect(relink.statusCode, relink.body).toBe(409);
      const download = await app.inject({ method: "GET", url: prefix + "/export", headers: { "x-user-id": gm } });
      expect(download.statusCode).toBe(200);
      const archive = download.json<CampaignArchive>();
      expect(archive.data.rolls.find((entry) => entry.id === roll.id)).toMatchObject({ requiresChatModeration: true, fairness: roll.fairness });
      const importArchive = (key: string, options: object) => app.inject({
        method: "POST", url: "/api/v1/import/campaign", headers: headers(key),
        payload: { archive, regenerateIds: true, copyName: "Second campaign", ...options },
      });
      const preview = await importArchive("review-copy", { mode: "dry_run", reviewFor: "reject_conflicts" });
      expect(preview.statusCode, preview.body.slice(0, 300)).toBe(200);
      const imported = await importArchive("accept-copy", { mode: "reject_conflicts", expectedReviewFingerprint: preview.json().review.fingerprint });
      expect(imported.statusCode, imported.body.slice(0, 300)).toBe(200);
      const copyId = imported.json().importedCampaignIds[0];
      const copy = store.state.rolls.filter((entry) => entry.campaignId === copyId);
      expect(copy).toHaveLength(2);
      expect(copy.filter((entry) => entry.requiresChatModeration)).toHaveLength(1);
      Object.assign(archive.data.rolls[0]!, { requiresChatModeration: false });
      expect(validateCampaignArchiveShape(archive, { maxAssetBytes: 1_000_000 })).toMatchObject({
        ok: false, error: expect.stringContaining("requiresChatModeration"),
      });
      await app.close();
      closed = true;
      store.close();
      store = new SqliteStateStore(file, { seedDemo: false });
      expect(visibleChatHistory(store, player, campaignId).rolls).toEqual([ordinary.roll]);
      expect(visibleChatHistory(store, gm, campaignId).rolls).toContainEqual(expect.objectContaining({ id: roll.id, requiresChatModeration: true }));
      expect(store.state.rolls.filter((entry) => entry.campaignId === copyId && entry.requiresChatModeration)).toHaveLength(1);
    } finally {
      if (!closed) await app.close();
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
