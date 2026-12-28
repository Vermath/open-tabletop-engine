import { seedState, type Scene } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { adjacentSceneMove, compareScenesForDisplay } from "./scene-payloads.js";
import { MemoryStateStore } from "./store.js";

describe("adjacent scene moves", () => {
  it("swaps existing sparse keys in one durable edit and guards both scenes", async () => {
    const state = seedState();
    const base = state.scenes.find(scene => scene.id === "scn_vault_entry")!;
    const make = (id: string, sortOrder: number): Scene => ({ ...base, id, name: id, sortOrder, active: false });
    const other = { ...make("other", 8), campaignId: "camp_other" };
    const c = make("C", 7);
    const d = make("D", 9);
    d.permissions = { usr_demo_player: ["scene.update", "scene.read"] };
    state.scenes = [base, make("B", 4), c, other, d];
    base.sortOrder = 1;
    const store = new MemoryStateStore(state);
    const app = await buildApp({ store });
    const order = () => store.state.scenes.filter(scene => scene.campaignId === base.campaignId)
      .sort(compareScenesForDisplay).map(scene => [scene.id, scene.sortOrder]);
    const command = { direction: "up", neighborId: c.id, expectedNeighborUpdatedAt: c.updatedAt };
    const revision = d.updatedAt;
    const patch = (key: string, move = command, userId = "usr_demo_gm", expectedUpdatedAt = revision) =>
      app.inject({ method: "PATCH", url: "/api/v1/scenes/D", headers: { "x-user-id": userId, "idempotency-key": key },
        payload: { move, expectedUpdatedAt } });
    try {
      const original = order();
      expect((await patch("order-denied", command, "usr_demo_player")).statusCode).toBe(403);
      expect((await patch("order-changed", { ...command, neighborId: "B" })).statusCode).toBe(409);
      expect((await patch("order-stale", { ...command, expectedNeighborUpdatedAt: "2001-01-01T00:00:00Z" })).statusCode).toBe(409);
      expect(order()).toEqual(original);
      const moved = await patch("order-sparse");
      expect(moved.statusCode, moved.body).toBe(200);
      expect(order()).toEqual([[base.id, 1], ["B", 4], ["D", 7], ["C", 9]]);
      expect((await patch("order-sparse")).headers["idempotency-replayed"]).toBe("true");
      expect(store.state.auditLogs.filter(log => log.action === "scene.reorder")).toHaveLength(2);
      const neighbor = store.state.scenes.find(scene => scene.id === "C")!;
      expect(neighbor.updatedAt).not.toBe(command.expectedNeighborUpdatedAt);
      const restored = await patch("order-back", { ...command, direction: "down", expectedNeighborUpdatedAt: neighbor.updatedAt },
        "usr_demo_gm", moved.json<Scene>().updatedAt);
      expect(restored.statusCode, restored.body).toBe(200);
      expect(order()).toEqual(original);
      expect(store.state.scenes.find(scene => scene.id === other.id)).toEqual(other);
    } finally { await app.close(); }
  });

  it("moves exactly one row even in a block of tied or numerically adjacent ranks", () => {
    for (const ranks of [[1, 1, 1, 1, 2], [2, 2, 4, 4, 6], [0, 1, 1, 1 + Number.EPSILON], [1, Number.MAX_VALUE, Number.MAX_VALUE]]) {
      for (let first = 0; first + 1 < ranks.length; first++) {
        const rows = ranks.map((sortOrder, i) => ({ sortOrder, name: String(i), createdAt: "2026" }) as Scene);
        const expected = rows.map(row => row.name);
        expected.splice(first, 2, expected[first + 1]!, expected[first]!);
        for (const { scene, sortOrder } of adjacentSceneMove(rows, first)) scene.sortOrder = sortOrder;
        expect(rows.sort(compareScenesForDisplay).map(row => row.name)).toEqual(expected);
      }
    }
  });
});
