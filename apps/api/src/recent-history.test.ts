import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  emptyState,
  seedState,
  type Dnd5eSrdPendingAdvancement,
  type DndRulesMutation,
  type EngineState,
  type IdempotencyRecord,
} from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { rememberAdvancement, rememberIdempotencyRecord, rememberRulesMutation } from "./recent-history.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { FileStateStore } from "./store.js";

const gm = "usr_demo_gm";
const campaignId = "camp_demo";
const tiedAt = "2099-01-01T00:00:00.000Z";
const times = { createdAt: tiedAt, updatedAt: tiedAt };

function mutation(key: string): DndRulesMutation {
  return {
    id: "mutation-" + key, campaignId, kind: "action", preparedPreviewKey: key, committedByUserId: gm,
    roots: { actors: [], items: [] }, status: "applied", ...times,
  };
}

function draft(key: string): Dnd5eSrdPendingAdvancement {
  return {
    id: "draft-" + key, campaignId, actorId: key, systemId: "dnd-5e-srd", status: "draft", request: {},
    actorUpdatedAt: tiedAt, createdByUserId: gm, ...times,
  };
}

function receipt(key: string): IdempotencyRecord {
  return {
    key, userId: gm, method: "POST", path: "/api/v1/chat/messages", requestHash: "hash",
    authorizationHash: "auth", statusCode: 200, responseBody: "{}", ...times,
  };
}

function fill(state: EngineState, extra = 0): void {
  state.dndRulesMutations = Array.from({ length: 1_000 + extra }, (_, index) => mutation(String(index)));
  state.pendingAdvancements = Array.from({ length: 500 + extra }, (_, index) => draft(String(index)));
  state.idempotencyRecords = Array.from({ length: 1_000 + extra }, (_, index) => receipt(String(index)));
}

function append(state: EngineState, key: string): void {
  const { kind, preparedPreviewKey, roots, committedByUserId } = mutation(key);
  rememberRulesMutation(state, { kind, campaignId, preparedPreviewKey, roots, committedByUserId }, tiedAt);
  rememberAdvancement(state, draft(key));
  rememberIdempotencyRecord(state, receipt(key));
}

function expectNewest(state: EngineState, keys: string[]): void {
  expect(state.dndRulesMutations).toHaveLength(1_000);
  expect(state.pendingAdvancements).toHaveLength(500);
  expect(state.idempotencyRecords).toHaveLength(1_000);
  expect(state.dndRulesMutations.slice(0, keys.length).map((row) => row.preparedPreviewKey)).toEqual(keys);
  expect(state.pendingAdvancements.slice(0, keys.length).map((row) => row.actorId)).toEqual(keys);
  expect(state.idempotencyRecords.slice(0, keys.length).map((row) => row.key)).toEqual(keys);
}

describe("bounded durable histories", () => {
  it.each([0, 3])("keeps every fresh record with tied clocks and %i excess rows", (extra) => {
    const state = emptyState();
    fill(state, extra);
    append(state, "a");
    append(state, "b");
    expectNewest(state, ["b", "a", "0", "1"]);
    expect(state.dndRulesMutations.at(-1)?.preparedPreviewKey).toBe("997");
    expect(state.pendingAdvancements.at(-1)?.actorId).toBe("497");
    expect(state.idempotencyRecords.at(-1)?.key).toBe("997");
  });

  it("supersedes a receipt only for the original caller, method and key", () => {
    const state = emptyState();
    const original = receipt("same");
    const otherUser = { ...original, userId: "usr_demo_player" };
    const otherMethod = { ...original, method: "PATCH" };
    state.idempotencyRecords = [original, otherUser, otherMethod];
    const replacement = { ...original, responseBody: '{"revision":2}' };
    rememberIdempotencyRecord(state, replacement);
    expect(state.idempotencyRecords).toEqual([replacement, otherUser, otherMethod]);
  });

  it.each([
    { name: "JSON", Store: FileStateStore },
    { name: "SQLite", Store: SqliteStateStore },
  ])("keeps coalesced histories and revised drafts through $name restarts", ({ Store }) => {
    const directory = mkdtempSync(join(tmpdir(), "otte-history-"));
    const path = join(directory, "state");
    let store = new Store(path, { seedDemo: false });
    try {
      fill(store.state);
      store.save();
      store.flush();
      const revised = { ...draft("499"), request: { className: "Wizard" } };
      rememberAdvancement(store.state, revised);
      const nextDraft = { ...draft("498"), request: { className: "Paladin" } };
      rememberAdvancement(store.state, nextDraft);
      const refreshed = { ...receipt("999"), responseBody: '{"revision":2}' };
      rememberIdempotencyRecord(store.state, refreshed);
      store.save();
      append(store.state, "a");
      append(store.state, "b");
      store.save();
      store.close();
      store = new Store(path, { seedDemo: false });
      expectNewest(store.state, ["b", "a"]);
      expect(store.state.pendingAdvancements.slice(2, 4)).toEqual([nextDraft, revised]);
      expect(store.state.idempotencyRecords[2]).toEqual(refreshed);
      expect(store.state.pendingAdvancements.filter((row) => row.actorId === "499")).toHaveLength(1);
      append(store.state, "c");
      store.save();
      store.close();
      store = new Store(path, { seedDemo: false });
      expectNewest(store.state, ["c", "b", "a"]);
      expect(store.state.pendingAdvancements.slice(3, 5)).toEqual([nextDraft, revised]);
      expect(store.state.idempotencyRecords[3]).toEqual(refreshed);
    } finally {
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("restores evicted rows and order when a later SQLite write aborts the transaction", () => {
    const directory = mkdtempSync(join(tmpdir(), "otte-undo-rollback-"));
    const store = new SqliteStateStore(join(directory, "state.sqlite"), { seedDemo: false });
    try {
      fill(store.state);
      store.save();
      store.flush();
      store.db.exec(`
        create trigger refuse_receipt before insert on engine_records when new.collection = 'idempotencyRecords'
        begin select raise(abort, 'receipt failed'); end;
      `);
      append(store.state, "rejected");
      store.save();
      expect(() => store.flush()).toThrow(/receipt failed/);
      store.restoreDurableState();
      expectNewest(store.state, ["0", "1"]);
      expect(store.state.dndRulesMutations.at(-1)?.preparedPreviewKey).toBe("999");
      expect(store.state.pendingAdvancements.at(-1)?.actorId).toBe("499");
      expect(store.state.idempotencyRecords.at(-1)?.key).toBe("999");
    } finally {
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("can replay and undo after a clock rollback, a restart and another write at capacity", async () => {
    const directory = mkdtempSync(join(tmpdir(), "otte-history-replay-"));
    const path = join(directory, "state.sqlite");
    let store = new SqliteStateStore(path, { seedDemo: false });
    store.state = seedState();
    fill(store.state);
    store.save();
    store.flush();
    let app = await buildApp({ store });
    const expectedActorUpdatedAt = store.state.actors.find((row) => row.id === "act_valen")!.updatedAt;
    const headers = (key: string) => ({ "x-user-id": gm, "idempotency-key": key });
    const adjust = () => app.inject({
      method: "POST", url: "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/act_valen/combat-vitals",
      headers: headers("history:heal"), payload: { kind: "healing", amount: 1, expectedActorUpdatedAt },
    });
    try {
      const result = await adjust();
      expect(result.statusCode, result.body).toBe(200);
      const { rulesMutationId, undo } = result.json();
      expect(store.state.dndRulesMutations[0]?.id).toBe(rulesMutationId);
      expect(store.state.idempotencyRecords[0]?.key).toBe("history:heal");
      await app.close();
      store.close();
      store = new SqliteStateStore(path, { seedDemo: false });
      app = await buildApp({ store });
      const chat = await app.inject({
        method: "POST", url: "/api/v1/chat/messages", headers: headers("follow-up"),
        payload: { campaignId, body: "Recovered.", visibility: "public" },
      });
      expect(chat.statusCode, chat.body).toBe(200);
      const replay = await adjust();
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json()).toEqual(result.json());
      const undone = await app.inject({
        method: "POST", url: "/api/v1/campaigns/camp_demo/dnd/rules-mutations/" + rulesMutationId + "/undo",
        headers: headers("history:undo"),
        payload: { expectedActorUpdatedAt: undo.expectedActorUpdatedAt, expectedItemUpdatedAt: undo.expectedItemUpdatedAt },
      });
      expect(undone.statusCode, undone.body).toBe(200);
      expect(undone.json()).toMatchObject({ undone: true, mutation: { id: rulesMutationId, status: "undone" } });
    } finally {
      await app.close();
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
