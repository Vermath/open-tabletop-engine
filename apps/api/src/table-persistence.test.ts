import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ChatMessage, DiceMacro, DiceRoll, RollableTable } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { buildApp } from "./app.js";
import { SqliteStateStore } from "./sqlite-store.js";

const campaignId = "camp_demo";
const campaign = "/api/v1/campaigns/" + campaignId;
const player = "usr_demo_player";
const gm = "usr_demo_gm";

it("recovers chat, rolls, macro revisions and drawn results from SQLite without widening their audience", async () => {
  const directory = mkdtempSync(join(tmpdir(), "otte-table-"));
  const path = join(directory, "table.sqlite");
  let store = new SqliteStateStore(path, { seedDemo: true });
  let app = await buildApp({ store });
  async function post<T>(url: string, userId: string, payload: object, key: string = randomUUID()) {
    const response = await app.inject({ method: "POST", url, headers: { "x-user-id": userId, "idempotency-key": key }, payload });
    expect(response.statusCode, response.body).toBe(200);
    return response.json<T>();
  }
  async function view(userId: string) {
    const response = await app.inject({ method: "GET", url: campaign + "/snapshot", headers: { "x-user-id": userId } });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(200);
    return response.json<{ chat: ChatMessage[]; rolls: DiceRoll[]; diceMacros: DiceMacro[]; rollableTables: RollableTable[] }>();
  }
  try {
    const saved = await post<DiceMacro>(campaign + "/dice-macros", gm, {
      name: "Weather a storm", visibility: "public", formula: "{@ask.pool}d10>=8",
    });
    const table = await post<RollableTable>(campaign + "/rollable-tables", gm, {
      name: "Hidden cargo", category: "loot", visibility: "gm_only", entries: [{ text: "Gilt fiddle", weight: 1 }],
    });
    const draw = await post<ChatMessage>(campaign + "/rollable-tables/" + table.id + "/draw", gm, { visibility: "gm_only" });
    const chatKey = randomUUID();
    const scout = () => post<ChatMessage>("/api/v1/chat/messages", player, {
      campaignId, body: "I scout [[2d6]] streets.", inlineRoll: true, visibility: "public",
    }, chatKey);
    const chat = await scout();
    const invite = await post<ChatMessage>("/api/v1/chat/messages", gm, {
      campaignId, expectedUserId: gm, body: "Who takes the lead?", visibility: "public",
      macroInvite: { macroId: saved.id, expectedMacroUpdatedAt: saved.updatedAt },
    });
    const key = randomUUID();
    const submit = () => post<DiceRoll>("/api/v1/dice/roll", player, {
      campaignId, expectedUserId: player, formula: "4d10>=8", visibility: "public",
      macro: { macroId: saved.id, expectedMacroUpdatedAt: saved.updatedAt, inviteMessageId: invite.id,
        inputs: [{ name: "pool", value: 4 }], visibility: "public" },
    }, key);
    const roll = await submit();
    // The short HTTP response cache has rotated before this device reconnects.
    store.state.idempotencyRecords = [];
    store.save();
    store.flush();
    await app.close();
    store.close();
    store = new SqliteStateStore(path, { seedDemo: false });
    app = await buildApp({ store });

    expect(store.state.idempotencyRecords).toHaveLength(0);
    expect(await scout()).toEqual(chat);
    expect(await submit()).toEqual(roll);
    const everyone = await view(player);
    const manager = await view(gm);
    for (const snapshot of [everyone, manager]) {
      expect(snapshot.diceMacros).toContainEqual(saved);
      expect(snapshot.chat).toContainEqual(chat);
      expect(snapshot.chat).toContainEqual(invite);
      expect(snapshot.chat.find((entry) => entry.rollId === roll.id)?.replyToMessageId).toBe(invite.id);
      expect(snapshot.chat.filter((entry) => entry.rollId === roll.id)).toHaveLength(1);
      expect(snapshot.rolls.filter((entry) => entry.id === roll.id)).toEqual([roll]);
      expect(snapshot.rolls.some((entry) => entry.id === chat.rollId)).toBe(true);
    }
    expect(manager.rollableTables).toContainEqual(table);
    expect(manager.chat).toContainEqual(draw);
    expect(JSON.stringify(everyone)).not.toMatch(/Hidden cargo|Gilt fiddle/);
    expect(everyone.chat.some((entry) => entry.id === draw.id)).toBe(false);
    expect(everyone.rollableTables.some((entry) => entry.id === table.id)).toBe(false);
  } finally {
    await app.close();
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
}, 45_000);
