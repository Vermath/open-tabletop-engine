import { randomUUID } from "node:crypto";
import { Socket } from "node:net";
import { seedState, type Scene, type SceneAnnotation } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { MemoryStateStore } from "./store.js";

const gm = "usr_demo_gm", player = "usr_demo_player";
const headers = (user = gm, key: string = randomUUID()) => ({ "x-user-id": user, "idempotency-key": key });
const ordered = ["path", "area"];
const move = { annotationIds: ordered, action: "move", delta: { x: 100, y: 0 } };
const sensitive = /secret-sigil|Hidden ambush|concealed-target|sceneEditHistory/;

async function fixture(options: { delegated?: boolean; quantity?: number } = {}) {
  const state = seedState();
  const scene = state.scenes[0]!;
  const drawing: SceneAnnotation = {
    id: "path", sceneId: scene.id, kind: "drawing", createdByUserId: gm, color: "#55aabb",
    points: [{ x: 200, y: 100 }, { x: 350, y: 145 }], groupLabel: "Trail",
    createdAt: scene.createdAt, updatedAt: scene.updatedAt,
  };
  scene.annotations = options.quantity ? Array.from({ length: options.quantity }, (_, i) => ({ ...drawing, id: "path-" + i })) : [
    drawing,
    { ...drawing, id: "secret-sigil", visibility: "gm", label: "Hidden ambush" },
    { ...drawing, id: "area", kind: "template", label: "Area title", templateShape: "circle", radius: 35,
      points: [{ x: 225, y: 375 }, { x: 260, y: 375 }], affectedTokenIds: [] },
  ];
  scene.fog = [];
  scene.annotationHistory = [];
  scene.sceneEditHistory = [];
  if (options.delegated) scene.permissions = { [player]: ["scene.update"] };
  state.tokens.push({ ...state.tokens[0]!, id: "concealed-target", actorId: undefined, hidden: true, x: 300, y: 350 });
  const store = new MemoryStateStore(state);
  const app = await buildApp({ store, rateLimit: { enabled: false }, requestLogStream: { write() {} } });
  const url = "/api/v1/scenes/" + scene.id;
  const current = () => store.state.scenes[0]!;
  const patch = (data: object, auth = headers()) => app.inject({ method: "PATCH", url: url + "/annotations", headers: auth,
    payload: { expectedUpdatedAt: current().updatedAt, ...data } });
  return { app, current, patch, url };
}

describe("editing a scene annotation group", () => {
  it("commits 100 marks as one broadcast and undo frame, including on retry", async () => {
    const { app, patch, current, url } = await fixture({ quantity: 100 });
    await app.ready();
    const socket = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + gm, wsUpgradeContext(socket));
    const events: string[] = [];
    ws.on("message", (raw: unknown) => { if (JSON.parse(String(raw)).type === "scene.updated") events.push(String(raw)); });
    try {
      const before = structuredClone(current());
      const selection = { annotationIds: before.annotations.map((item) => item.id), expectedUpdatedAt: before.updatedAt };
      const auth = headers();
      const command = { ...selection, action: "recolor", color: "#bada55" };
      const saved = await patch(command, auth);
      expect(saved.statusCode, saved.body).toBe(200);
      const replay = await patch(command, auth);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.json()).toEqual(saved.json());
      const after = current();
      expect(after.updatedAt > before.updatedAt).toBe(true);
      expect(after.sceneEditHistory).toHaveLength(1);
      expect(after.annotationHistory).toHaveLength(100);
      expect(after.annotations.every((mark) => mark.color === command.color && mark.updatedAt === after.updatedAt)).toBe(true);
      await expect.poll(() => events.length).toBe(1);
      expect(events[0]).not.toContain("sceneEditHistory");
      const undo = async () => app.inject({ method: "POST", url: url + "/undo", headers: headers(), payload: { expectedUpdatedAt: current().updatedAt } });
      expect((await undo()).statusCode).toBe(200);
      expect(current().annotations).toEqual(before.annotations);
      const removed = await patch({ annotationIds: selection.annotationIds, action: "delete" });
      expect(removed.statusCode, removed.body).toBe(200);
      expect(current().annotations).toEqual([]);
      expect(current().sceneEditHistory).toHaveLength(1);
      expect((await undo()).statusCode).toBe(200);
      expect(current().annotations).toEqual(before.annotations);
    } finally { ws.terminate(); socket.destroy(); await app.close(); }
  });

  it("projects delegated moves, history, stale errors and replays without private areas or hidden tokens", async () => {
    const { app, current, patch, url } = await fixture({ delegated: true });
    await app.ready();
    const socket = new Socket();
    const ws = await app.injectWS("/api/v1/realtime?campaignId=camp_demo&userId=" + player, wsUpgradeContext(socket));
    const events: string[] = [];
    ws.on("message", (raw: unknown) => { if (JSON.parse(String(raw)).type === "scene.updated") events.push(String(raw)); });
    try {
      const before = structuredClone(current());
      const auth = headers(player);
      const payload = { ...move, expectedUpdatedAt: before.updatedAt };
      const saved = await patch(payload, auth);
      expect(saved.statusCode, saved.body).toBe(200);
      const area = saved.json<Scene>().annotations.find((mark) => mark.id === "area")!;
      expect(area.points[0]).toEqual({ x: 325, y: 375 });
      expect(area.effectHint).toContain("1 affected token");
      expect(current().annotations[2]?.affectedTokenIds).toContain("concealed-target");
      expect(current().annotations[1]).toEqual(before.annotations[1]);
      const stale = await patch(payload, headers(player));
      expect(stale.statusCode).toBe(409);
      expect(stale.json()).toMatchObject({ code: "stale_write", current: { id: before.id, updatedAt: current().updatedAt } });
      await expect.poll(() => events.length).toBe(1);
      for (const raw of [events[0]!, saved.body, stale.body, (await patch(payload, auth)).body]) expect(raw).not.toMatch(sensitive);
      const hide = await app.inject({ method: "PATCH", url: url + "/annotations/area", headers: headers(),
        payload: { visibility: "gm", expectedUpdatedAt: current().updatedAt } });
      expect(hide.statusCode, hide.body).toBe(200);
      const replay = await patch(payload, auth);
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.body).not.toMatch(sensitive);
      expect(replay.body).not.toContain("Area title");
      current().permissions = {};
      const revoked = await patch(payload, auth);
      expect(revoked.statusCode).toBe(403);
      expect(revoked.body).not.toMatch(sensitive);
    } finally { ws.terminate(); socket.destroy(); await app.close(); }
  });

  it("rejects guests and unreadable scenes without exposing the revision", async () => {
    const { app, current, patch, url } = await fixture();
    try {
      const revision = current().updatedAt;
      const unauthenticated = await app.inject({ method: "PATCH", url: url + "/annotations", payload: { ...move, expectedUpdatedAt: revision } });
      expect(unauthenticated.statusCode).toBe(401);
      const denied = await patch({ ...move, expectedUpdatedAt: "2019-01-01T00:00:00Z" }, headers(player));
      expect(denied.statusCode).toBe(403);
      expect(denied.body).not.toContain(revision);
      current().permissions = { [player]: ["scene.update"] };
      current().active = false;
      const inactive = await patch({ ...move, expectedUpdatedAt: "2019-01-01T00:00:00Z" }, headers(player));
      expect(inactive.statusCode).toBe(404);
      expect(inactive.body).not.toContain(revision);
    } finally { await app.close(); }
  });

  it("rejects stale sets, partial selections and unrecognized fields before any edit", async () => {
    const { app, current, patch, url } = await fixture({ delegated: true });
    try {
      const before = structuredClone(current());
      const missingKey = await app.inject({ method: "PATCH", url: url + "/annotations", headers: { "x-user-id": gm },
        payload: { ...move, expectedUpdatedAt: before.updatedAt } });
      expect(missingKey.statusCode).toBe(400);
      for (const bad of [
        { ...move, delta: { x: 1 } }, { ...move, delta: { x: 0, y: 1, visibility: "public" } }, { ...move, visibility: "gm" },
        { ...move, action: "delete" }, { ...move, annotationIds: [] }, { ...move, annotationIds: ["area", "area"] },
        { ...move, annotationIds: Array.from({ length: 101 }, (_, i) => "id-" + i) },
        { ...move, action: "recolor" }, { action: "recolor", color: "red", annotationIds: ordered },
      ]) {
        const response = await patch(bad);
        expect(response.statusCode, response.body).toBe(400);
      }
      const errors = new Set<string>();
      for (const ids of [["area"], ["secret-sigil"], ["unknown"], [...ordered, "secret-sigil"]]) {
        const response = await patch({ action: "delete", annotationIds: ids }, headers(player));
        expect(response.statusCode, response.body).toBe(404);
        expect(response.body).not.toMatch(sensitive);
        errors.add(response.body);
      }
      expect(errors.size).toBe(1);
      expect(current()).toEqual(before);
    } finally { await app.close(); }
  });
});
