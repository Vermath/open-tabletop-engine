import { randomUUID } from "node:crypto";
import { seedState } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

describe("offline table posts", () => {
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
        expect(counts()).toEqual(initial);
      }
    } finally {
      await app.close();
    }
  });
});
