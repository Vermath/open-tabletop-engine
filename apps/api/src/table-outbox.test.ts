import { randomUUID } from "node:crypto";
import { seedState } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

describe("offline table posts", () => {
  it("recovers a filtered whisper and its inline roll without caching its text or rolling again", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const campaignId = "camp_demo", player = "usr_demo_player";
    const initial = [store.state.chat.length, store.state.rolls.length] as const;
    const post = (key: string, patch: object = {}) => app.inject({
      method: "POST", url: "/api/v1/chat/messages", headers: { "x-user-id": player, "idempotency-key": key },
      payload: { campaignId, expectedUserId: player, type: "whisper", recipientUserIds: ["usr_demo_gm"],
        body: "Map ?code=north · I look around [[1d20]]", inlineRoll: true, ...patch },
    });
    try {
      const key = randomUUID();
      const first = await post(key);
      expect(first.statusCode, first.body).toBe(200);
      expect(store.state.idempotencyRecords.some((row) => row.key === key)).toBe(false);
      const replay = await post(key);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json()).toEqual(first.json());
      expect((await post(key, { body: "Another [[1d20]]" })).statusCode).toBe(409);
      expect((await post(key, { type: "plain", recipientUserIds: [] })).statusCode).toBe(409);
      expect(store.state.chat).toHaveLength(initial[0] + 1);
      expect(store.state.rolls).toHaveLength(initial[1] + 1);
      expect(store.state.idempotencyRecords.some((row) => row.key === key)).toBe(false);
      const fresh = await post(randomUUID());
      expect(fresh.statusCode).toBe(200);
      expect(fresh.json().id).not.toBe(first.json().id);
      expect(fresh.json().rollId).not.toBe(first.json().rollId);
      store.state.rolls = store.state.rolls.filter((roll) => roll.id !== first.json().rollId);
      expect((await post(key)).statusCode).toBe(409);
      expect(store.state.rolls).toHaveLength(initial[1] + 1);
    } finally { await app.close(); }
  });

  it("returns live edits and never revives a deleted message, before and after receipt rotation", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const player = "usr_demo_player", url = "/api/v1/chat/messages", key = randomUUID();
    const post = () => app.inject({
      method: "POST", url, headers: { "x-user-id": player, "idempotency-key": key },
      payload: { campaignId: "camp_demo", body: "North road" },
    });
    try {
      const first = await post();
      expect(first.statusCode).toBe(200);
      const target = url + "/" + first.json().id;
      const edited = await app.inject({
        method: "PATCH", url: target, headers: { "x-user-id": player, "idempotency-key": randomUUID() },
        payload: { body: "South road", expectedUpdatedAt: first.json().updatedAt },
      });
      expect(edited.statusCode, edited.body).toBe(200);
      expect((await post()).json()).toEqual(edited.json());
      store.state.idempotencyRecords = [];
      expect((await post()).json()).toEqual(edited.json());
      const removed = await app.inject({
        method: "DELETE", url: target + "?expectedUpdatedAt=" + encodeURIComponent(edited.json().updatedAt),
        headers: { "x-user-id": "usr_demo_gm", "idempotency-key": randomUUID() },
      });
      expect(removed.statusCode).toBe(200);
      expect((await post()).statusCode).toBe(409);
      store.state.idempotencyRecords = [];
      expect((await post()).statusCode).toBe(409);
      expect(store.state.chat.some((row) => row.id === first.json().id || row.body === "North road")).toBe(false);
    } finally { await app.close(); }
  });

  it("keeps the original direct dice result when the response is filtered and blocks an orphaned retry", async () => {
    const store = new MemoryStateStore();
    const app = await buildApp({ store });
    const key = randomUUID(), headers = { "x-user-id": "usr_demo_player", "idempotency-key": key };
    const post = (formula = "2d6") => app.inject({
      method: "POST", url: "/api/v1/dice/roll", headers,
      payload: { campaignId: "camp_demo", formula, label: "Map ?code=north" },
    });
    try {
      const first = await post();
      expect(first.statusCode, first.body).toBe(200);
      expect(store.state.idempotencyRecords.some((row) => row.key === key)).toBe(false);
      const replay = await post();
      expect(replay.json()).toEqual(first.json());
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect((await post("3d6")).statusCode).toBe(409);
      const crossRoute = await app.inject({
        method: "POST", url: "/api/v1/chat/messages", headers, payload: { campaignId: "camp_demo", body: "Another message" },
      });
      expect(crossRoute.statusCode).toBe(409);
      const count = store.state.rolls.length;
      store.state.chat = store.state.chat.filter((item) => item.rollId !== first.json().id);
      expect((await post()).statusCode).toBe(409);
      expect(store.state.rolls).toHaveLength(count);
    } finally { await app.close(); }
  });

  it("binds a delayed post to the original seat and replays a lost receipt only once", async () => {
    const store = new MemoryStateStore(seedState());
    const app = await buildApp({ store });
    try {
      const player = "usr_demo_player";
      const messageCount = store.state.chat.length;
      const rollCount = store.state.rolls.length;
      for (const [key, url, input] of [
        ["chat", "/api/v1/chat/messages", { body: "I climb the ladder", type: "plain" }],
        ["roll", "/api/v1/dice/roll", { formula: "1d20+4", label: "Climb" }],
      ] as const) {
        const post = (seat: string) => app.inject({
          method: "POST", url,
          payload: { campaignId: "camp_demo", expectedUserId: player, ...input },
          headers: { "x-user-id": seat, "idempotency-key": "offline-" + key },
        });
        expect((await post("usr_demo_gm")).statusCode).toBe(403);
        const first = await post(player);
        expect(first.statusCode).toBe(200);
        expect(first.json().userId).toBe(player);
        const replay = await post(player);
        expect(replay.json()).toEqual(first.json());
        expect((await post("usr_demo_gm")).statusCode).toBe(403);
      }
      expect(store.state.chat).toHaveLength(messageCount + 2);
      expect(store.state.rolls).toHaveLength(rollCount + 1);
    } finally { await app.close(); }
  });

  it("checks the original seat before chat and dice writes, including old and current receipt retries", async () => {
    const store = new MemoryStateStore();
    const campaignId = "camp_demo", expectedUserId = "usr_demo_player";
    const member = store.state.members.find((row) => row.campaignId === campaignId && row.userId === expectedUserId)!;
    const { id, role, createdAt } = member;
    const expectedSeat = { id, role, createdAt };
    const app = await buildApp({ store });
    const counts = () => [store.state.chat.length, store.state.rolls.length];
    try {
      for (const [url, action] of [
        ["/api/v1/chat/messages", { body: "We take the eastern road." }],
        ["/api/v1/dice/roll", { formula: "2d6+2" }],
      ] as const) {
        const post = (patch: object, key: string = randomUUID()) => app.inject({
          method: "POST", url, headers: { "x-user-id": expectedUserId, "idempotency-key": key },
          payload: { campaignId, expectedUserId, visibility: "public", ...action, ...patch },
        });
        const legacyKey = randomUUID(), key = randomUUID();
        const legacy = await post({}, legacyKey);
        const guarded = await post({ expectedSeat }, key);
        expect(guarded.statusCode, guarded.body).toBe(200);
        expect(guarded.body).not.toContain("expectedSeat");
        const initial = counts();
        for (const [receipt, original] of [[key, guarded], [legacyKey, legacy]] as const) {
          const replay = await post({ expectedSeat }, receipt);
          expect(replay.headers["idempotency-replayed"]).toBe("true");
          expect(replay.json()).toEqual(original.json());
          expect((await post({ expectedSeat, visibility: "gm_only" }, receipt)).statusCode).toBe(409);
        }
        for (const stale of [
          { ...expectedSeat, id: "another" }, { ...expectedSeat, role: "gm" },
          { ...expectedSeat, createdAt: "2026-06-02T00:00:00Z" },
        ]) expect((await post({ expectedSeat: stale })).statusCode).toBe(403);
        expect((await post({ expectedSeat, expectedUserId: undefined })).statusCode).toBe(403);

        // A user may rejoin in the same role before a disconnected tab refreshes.
        member.id = "replacement";
        expect((await post({ expectedSeat }, key)).statusCode).toBe(403);
        expect((await post({ expectedSeat })).statusCode).toBe(403);
        member.id = id;
        const record = store.state.idempotencyRecords.find((entry) => entry.key === key)!;
        record.authorizationHash = "earlier-session";
        expect((await post({ expectedSeat }, key)).statusCode).toBe(409);
        store.state.idempotencyRecords = [];
        member.id = "replacement";
        expect((await post({ expectedSeat }, legacyKey)).statusCode).toBe(403);
        member.id = id;
        expect((await post({ expectedSeat, visibility: "gm_only" }, legacyKey)).statusCode).toBe(409);
        expect((await post({ expectedSeat }, legacyKey)).json()).toEqual(legacy.json());
        expect((await post({ expectedSeat }, key)).json()).toEqual(guarded.json());
        // A changed authorization context must not turn a retry into a fresh action.
        store.state.idempotencyRecords = [];
        member.role = "assistant_gm";
        expect((await post({ expectedSeat: { ...expectedSeat, role: member.role } }, key)).statusCode).toBe(409);
        member.role = role;
        expect(counts()).toEqual(initial);
      }
    } finally {
      await app.close();
    }
  });
});
