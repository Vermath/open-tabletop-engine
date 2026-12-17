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
});
