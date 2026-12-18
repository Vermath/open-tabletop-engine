import { seedState, type Scene } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

describe("public area templates", () => {
  it("rechecks target visibility and later private edits when replaying a scene without pins or foreground", async () => {
    const state = seedState();
    const scene = state.scenes[0]!;
    scene.fog = [];
    const other = { ...state.tokens[0]!, id: "window-watch", name: "Window watch", actorId: undefined,
      x: 425, y: 350, hidden: false, visionEnabled: false };
    state.tokens.push(other);
    const store = new MemoryStateStore(state);
    const app = await buildApp({ store, requestLogStream: { write() {} } });
    const url = "/api/v1/scenes/" + scene.id;
    const gm = (key: string) => ({ "x-user-id": "usr_demo_gm", "idempotency-key": "area-replay-" + key });
    const player = { "x-user-id": "usr_demo_player" };
    try {
      const placed = await app.inject({ method: "POST", url: url + "/annotations", headers: gm("place"),
        payload: { expectedUpdatedAt: scene.updatedAt, kind: "template", groupLabel: "Old survey",
          points: [{ x: 450, y: 375 }, { x: 500, y: 375 }] } });
      expect(placed.statusCode, placed.body).toBe(200);
      const area = placed.json<Scene>().annotations[0]!;
      const ping = { method: "POST" as const, url: url + "/annotations", headers: { ...player, "idempotency-key": "seat-ping" },
        payload: { expectedUpdatedAt: placed.json<Scene>().updatedAt, kind: "ping", points: [{ x: 310, y: 300 }] } };
      const first = await app.inject(ping);
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json<Scene>().annotations[0]?.affectedTokenIds).toEqual([other.id]);
      const hide = await app.inject({ method: "PATCH", url: "/api/v1/tokens/" + other.id, headers: gm("hide"),
        payload: { expectedUpdatedAt: other.updatedAt, hidden: true } });
      expect(hide.statusCode, hide.body).toBe(200);
      const replay = await app.inject(ping);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json<Scene>().annotations[0]).toMatchObject({ affectedTokenIds: [], effectHint: expect.stringContaining("0 affected tokens") });
      expect(replay.body).not.toContain(other.id);
      const editUrl = url + "/annotations/" + area.id;
      const hidden = await app.inject({ method: "PATCH", url: editUrl, headers: gm("make-private"),
        payload: { expectedUpdatedAt: store.state.scenes[0]!.updatedAt, visibility: "gm" } });
      expect(hidden.statusCode, hidden.body).toBe(200);
      expect((await app.inject(ping)).body).not.toContain("Old survey");
      const removed = await app.inject({ method: "DELETE", url: editUrl, headers: gm("remove"),
        query: { expectedUpdatedAt: hidden.json<Scene>().updatedAt } });
      expect(removed.statusCode, removed.body).toBe(200);
      for (const response of [await app.inject(ping), await app.inject({ url, headers: player })]) {
        expect(response.body).not.toContain(area.id);
        expect(response.body).not.toContain("Old survey");
      }
      // Simulate the deletion falling out of the 100-entry history.
      store.state.scenes[0]!.annotationHistory = [];
      expect((await app.inject(ping)).body).not.toContain(area.id);
    } finally { await app.close(); }
  });

  it("keeps target lists, hints, history and replay consistent with a delegated editor's view", async () => {
    const state = seedState();
    const scene = state.scenes[0]!;
    scene.permissions = { usr_demo_player: ["scene.update"] };
    const token = state.tokens[0]!;
    const hidden = { ...token, actorId: undefined, name: "Concealed", id: "private-target", hidden: true, x: token.x + 70 };
    state.tokens.push(hidden);
    const store = new MemoryStateStore(state);
    const app = await buildApp({ store, requestLogStream: { write() {} } });
    const url = "/api/v1/scenes/" + scene.id;
    const read = async (userId: string) => {
      const result = await app.inject({ url, headers: { "x-user-id": userId } });
      expect(result.statusCode, result.body).toBe(200);
      return result.json<Scene>();
    };
    const headers = { "x-user-id": "usr_demo_player", "idempotency-key": "delegated-template" };
    const payload = {
      kind: "template", templateShape: "circle", points: [{ x: 325, y: 375 }, { x: 425, y: 375 }],
      templateSaveAbility: "dexterity", templateSaveDc: 14, templateDamageType: "fire", templateDamageFormula: "3d6",
      expectedUpdatedAt: scene.updatedAt,
    };
    const place = () => app.inject({ method: "POST", url: url + "/annotations", headers, payload });
    const check = (data: Scene, ids: string[]) => {
      const mark = data.annotations[0]!;
      expect(mark.affectedTokenIds).toEqual(ids);
      expect(data.annotationHistory?.[0]?.affectedTokenIds).toEqual(ids);
      expect(mark.effectHint).toContain(ids.length + " affected token");
      expect(mark.effectHint).toContain("Dexterity save DC 14");
      expect(mark.effectHint).toContain("damage 3d6 fire");
    };
    try {
      const result = await place();
      expect(result.statusCode, result.body).toBe(200);
      check(result.json<Scene>(), [token.id]);
      check(await read("usr_demo_gm"), [token.id, hidden.id]);
      check(await read("usr_demo_player"), [token.id]);
      check((await place()).json<Scene>(), [token.id]);
      expect(store.state.scenes[0]!.annotations).toHaveLength(1);
      const current = await read("usr_demo_gm");
      const moved = await app.inject({ method: "PATCH", url: url + "/annotations/" + current.annotations[0]!.id,
        headers: { ...headers, "idempotency-key": "delegated-move" },
        payload: { expectedUpdatedAt: current.updatedAt, points: [{ x: 395, y: 375 }, { x: 418, y: 375 }], radius: 23, templateDamageType: "Fire / Cold" } });
      expect(moved.statusCode, moved.body).toBe(200);
      expect(moved.json<Scene>().annotations[0]?.templateDamageType).toBe("fire / cold");
      expect(moved.json<Scene>().annotations[0]).toMatchObject({ affectedTokenIds: [], effectHint: expect.stringContaining("0 affected tokens") });
      expect(moved.body).not.toContain(hidden.id);
      expect((await read("usr_demo_gm")).annotations[0]!.affectedTokenIds).toEqual([hidden.id]);
    } finally { await app.close(); }
  });
});
