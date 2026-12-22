import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  emptyState,
  seedState,
  type Combat,
  type CombatAction,
  type Dnd5eSrdPendingAdvancement,
  type DndRulesMutation,
  type EngineState,
  type IdempotencyRecord,
} from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { packReceiptBody, receiptBody } from "./receipt-body.js";
import { combatBeforeMutation, rememberAdvancement, rememberIdempotencyRecord, rememberRulesMutation, settleCombatActions } from "./recent-history.js";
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
  state.dndRulesMutations = Array.from({ length: 250 + extra }, (_, index) => mutation(String(index)));
  state.pendingAdvancements = Array.from({ length: 500 + extra }, (_, index) => draft(String(index)));
  state.idempotencyRecords = Array.from({ length: 500 + extra }, (_, index) => receipt(String(index)));
}

function append(state: EngineState, key: string): void {
  const { kind, preparedPreviewKey, roots, committedByUserId } = mutation(key);
  rememberRulesMutation(state, { kind, campaignId, preparedPreviewKey, roots, committedByUserId }, tiedAt);
  rememberAdvancement(state, draft(key));
  rememberIdempotencyRecord(state, receipt(key));
}

function expectNewest(state: EngineState, keys: string[]): void {
  expect(state.dndRulesMutations).toHaveLength(250);
  expect(state.pendingAdvancements).toHaveLength(500);
  expect(state.idempotencyRecords).toHaveLength(500);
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
    expect(state.dndRulesMutations.at(-1)?.preparedPreviewKey).toBe("247");
    expect(state.pendingAdvancements.at(-1)?.actorId).toBe("497");
    expect(state.idempotencyRecords.at(-1)?.key).toBe("497");
  });

  it("keeps a busy table from pushing out another table's undo or receipts", () => {
    const state = emptyState();
    const quiet = { ...mutation("quiet"), campaignId: "quiet" };
    state.dndRulesMutations = [quiet];
    const kept = { ...receipt("quiet"), path: "/api/v1/campaigns/quiet/table" };
    const oldest = { ...receipt("busy"), path: "/api/v1/campaigns/busy/table" };
    state.idempotencyRecords = [oldest, kept];
    for (let index = 0; index < 501; index += 1) {
      append(state, "row-" + index);
      rememberIdempotencyRecord(state, { ...oldest, key: "busy-" + index });
    }
    expect(state.dndRulesMutations).toContainEqual(quiet);
    expect(state.dndRulesMutations).toHaveLength(251);
    expect(state.idempotencyRecords).toContainEqual(kept);
    expect(state.idempotencyRecords).not.toContainEqual(oldest);
  });

  it("stores large receipts compactly and returns the same bytes", () => {
    const body = JSON.stringify({ rows: Array.from({ length: 400 }, (_, id) => ({ id, name: "Vael’s blade" })) });
    const packed = packReceiptBody(body);
    expect(packed.responseEncoding).toBe("deflate");
    expect(packed.responseBody.length).toBeLessThan(body.length / 3);
    expect(receiptBody(packed)).toBe(body);
    expect(packReceiptBody("{}")).toEqual({ responseBody: "{}" });
  });

  it("keeps a long fight small and still restores the request an undo touched", () => {
    const sheet = { notes: "x".repeat(5_000) };
    const action = (id: string, status: CombatAction["status"] = "pending_gm"): CombatAction => ({
      id, campaignId, combatId: "fight", actorId: "hero", actorName: "Hero", requestedByUserId: gm, status, rollId: "roll", actionLabel: "Strike",
      targetActorIds: ["foe"], applyEffect: true, consumeResources: true, expectedActorUpdatedAt: { hero: tiedAt }, rolls: [],
      resolution: { action: { metadata: { strike: true } }, usage: sheet, actorUpdates: [{ actorId: "hero", before: sheet, after: sheet }], itemUpdates: [] },
      actorUpdates: [{ actorId: "hero", before: sheet, after: sheet }], itemUpdates: [], ...times,
    });
    const state = emptyState();
    const combat: Combat = { id: "fight", campaignId, active: true, round: 1, turnIndex: 0, combatants: [], actions: [action("waiting")], ...times };
    state.combats = [combat];
    let undone: Combat | undefined;
    for (let index = 0; index < 60; index += 1) {
      const pending = action("strike-" + index);
      combat.actions = [...combat.actions!, pending];
      const before = structuredClone(combat);
      pending.status = "confirmed";
      const saved = rememberRulesMutation(state, {
        kind: "action", campaignId, preparedPreviewKey: "strike", committedByUserId: gm,
        roots: { actors: [], items: [], combat: { combatId: combat.id, before, afterRevision: tiedAt } },
      });
      settleCombatActions(combat);
      expect(saved.roots.combat!.before.actions?.map((row) => row.id)).toEqual([pending.id]);
      undone = combatBeforeMutation(saved.roots.combat!, combat);
    }
    expect(combat.actions).toHaveLength(26);
    expect(combat.olderConfirmedActions).toBe(35);
    expect(combat.actions![0]).toEqual(action("waiting"));
    expect(JSON.stringify(combat).length).toBeLessThan(60_000);
    expect(undone!.actions).toHaveLength(26);
    expect(undone!.actions!.at(-1)).toEqual(action("strike-59"));

    // A submitted request disappears when its submission is undone.
    const before = structuredClone(combat);
    combat.actions = [...combat.actions!, action("late")];
    const submitted = rememberRulesMutation(state, {
      kind: "action", campaignId, preparedPreviewKey: "late", committedByUserId: gm,
      roots: { actors: [], items: [], combat: { combatId: combat.id, before, afterRevision: tiedAt } },
    });
    expect(submitted.roots.combat!.before.actions).toEqual([]);
    expect(combatBeforeMutation(submitted.roots.combat!, combat)).toEqual(before);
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
      const refreshed = { ...receipt("499"), responseBody: '{"revision":2}' };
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
      expect(store.state.dndRulesMutations.at(-1)?.preparedPreviewKey).toBe("249");
      expect(store.state.pendingAdvancements.at(-1)?.actorId).toBe("499");
      expect(store.state.idempotencyRecords.at(-1)?.key).toBe("499");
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
