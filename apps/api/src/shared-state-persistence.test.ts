import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Actor, ChatMessage, DiceRoll } from "@open-tabletop/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { FileStateStore } from "./store.js";
import { makeTableRoll } from "./table-roll.js";

const gm = "usr_demo_gm";
const player = "usr_demo_player";
const campaignId = "camp_demo";
const actorId = "act_valen";
const durableStores = [
  { name: "JSON", filename: "table.json", Store: FileStateStore },
  { name: "SQLite", filename: "table.sqlite", Store: SqliteStateStore },
];
const headers = (userId: string, key: string) => ({ "x-user-id": userId, "idempotency-key": key });

describe("shared state across restarts", () => {
  let directory: string;
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it.each(durableStores)("$name retains the winning revision and both seats' independent writes", async ({ filename, Store }) => {
    directory = mkdtempSync(join(tmpdir(), "otte-concurrent-"));
    const path = join(directory, filename);
    let store = new Store(path, { seedDemo: true });
    let app = await buildApp({ store });
    const expectedUpdatedAt = store.state.actors.find((actor) => actor.id === actorId)!.updatedAt;
    const rename = (userId: string) => app.inject({
      method: "PATCH", url: "/api/v1/actors/" + actorId, headers: headers(userId, "rename-" + userId),
      payload: { name: userId === player ? "Valen Ashwind" : "Valen, the Wanderer", expectedUpdatedAt },
    });
    const send = (userId: string) => app.inject({
      method: "POST", url: "/api/v1/chat/messages", headers: headers(userId, "seat-message"),
      payload: { campaignId, body: userId === player ? "I check the door." : "The vault is trapped.", visibility: userId === player ? "public" : "gm_only" },
    });
    try {
      const [first, second, shared, privateNote] = await Promise.all([rename(gm), rename(player), send(player), send(gm)]);
      expect([first.statusCode, second.statusCode].sort()).toEqual([200, 409]);
      const winner = (first.statusCode === 200 ? first : second).json<Actor>();
      expect(winner.updatedAt).not.toBe(expectedUpdatedAt);
      expect(shared.statusCode, shared.body).toBe(200);
      expect(privateNote.statusCode, privateNote.body).toBe(200);
      const message = shared.json<ChatMessage>();
      const note = privateNote.json<ChatMessage>();
      await app.close();
      store.close();
      store = new Store(path, { seedDemo: false });
      app = await buildApp({ store });

      for (const userId of [player, gm]) {
        const retry = await send(userId);
        expect(retry.headers["idempotency-replayed"]).toBe("true");
        expect(retry.json()).toEqual(userId === gm ? note : message);
        const response = await app.inject({
          method: "GET", url: "/api/v1/campaigns/" + campaignId + "/snapshot", headers: { "x-user-id": userId },
        });
        expect(response.statusCode, response.body.slice(0, 250)).toBe(200);
        const { actors, chat } = response.json<{ actors: Actor[]; chat: ChatMessage[] }>();
        expect(actors.find((actor) => actor.id === actorId)).toMatchObject({ name: winner.name, updatedAt: winner.updatedAt });
        expect(chat.filter((entry) => entry.id === message.id)).toEqual([message]);
        expect(chat.filter((entry) => entry.id === note.id)).toEqual(userId === gm ? [note] : []);
      }
    } finally {
      await app.close();
      store.close();
    }
  });

  it.each([
    ...durableStores.map((store) => ({ ...store, fromBackup: false })),
    { name: "SQLite snapshot", filename: "table.sqlite", Store: SqliteStateStore, fromBackup: true },
  ])("$name preserves chat order and the actor's last roll across same-time writes and edits", async ({ filename, Store, fromBackup }) => {
    directory = mkdtempSync(join(tmpdir(), "otte-history-"));
    let path = join(directory, filename);
    const store = new Store(path, { seedDemo: true });
    const at = "2026-12-18T00:00:00.000Z";
    const actor = store.state.actors.find((entry) => entry.id === actorId)!;
    actor.data.heroicInspiration = true;
    try {
      // A single action can append multiple rolls in one millisecond. Their
      // random ID suffix is unrelated to the order in which they were rolled.
      for (const id of ["zz", "removed", "aa"]) {
        const roll: DiceRoll = {
          ...makeTableRoll({ campaignId, userId: player, formula: "1d20", label: "Strength", visibility: "public" }),
          id: "roll_" + id, actorId, createdAt: at, updatedAt: at,
        };
        store.state.rolls.push(roll);
        store.state.chat.push({
          id: "msg_" + id, campaignId, userId: player, type: "roll", body: id, visibility: "public",
          rollId: roll.id, recipientUserIds: [], createdAt: at, updatedAt: at,
        });
      }
      store.save();
      store.flush();
      const replacement = structuredClone(store.state);
      replacement.chat = replacement.chat.filter((message) => message.id !== "msg_removed");
      replacement.rolls = replacement.rolls.filter((roll) => roll.id !== "roll_removed");
      replacement.chat.find((message) => message.id === "msg_zz")!.body = "First result, annotated";
      replacement.rolls.find((roll) => roll.id === "roll_zz")!.label = "First check";
      store.replace(replacement);
      if (fromBackup && store instanceof SqliteStateStore) {
        const backup = store.createBackup();
        path = join(directory, "recovered.sqlite");
        copyFileSync(join(store.backupArtifactDirectory(), backup.fileName), path);
      }
    } finally {
      store.close();
    }
    const restarted = new Store(path, { seedDemo: false });
    const app = await buildApp({ store: restarted });
    const spend = (originalRollId: string) => app.inject({
      method: "POST", url: "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/act_valen/heroic-inspiration/reroll",
      headers: headers(player, "spend-" + originalRollId),
      payload: { originalRollId, selectedTermIndex: 0, selectedResultIndex: 0, expectedActorUpdatedAt: actor.updatedAt },
    });
    try {
      const response = await app.inject({ method: "GET", url: "/api/v1/chat/messages?campaignId=" + campaignId, headers: { "x-user-id": player } });
      expect(response.statusCode).toBe(200);
      expect(response.json<ChatMessage[]>().map((message) => message.body)).toEqual(["First result, annotated", "aa"]);
      expect(restarted.state.rolls.map((roll) => roll.label)).toEqual(["First check", "Strength"]);
      const stale = await spend("roll_zz");
      expect(stale.statusCode, stale.body).toBe(409);
      expect(stale.json().message).toContain("immediately");
      const current = await spend("roll_aa");
      expect(current.statusCode, current.body).toBe(200);
      expect(current.json().originalRoll.id).toBe("roll_aa");
    } finally {
      await app.close();
      restarted.close();
    }
  });
});
