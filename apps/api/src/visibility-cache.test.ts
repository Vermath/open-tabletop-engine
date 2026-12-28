import { Socket } from "node:net";
import { seedState, type Token } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";

const visibilityComputationCounts = vi.hoisted(() => ({
  fog: 0,
  tokenVision: 0,
  sceneLights: 0,
  positions: 0,
}));

vi.mock("@open-tabletop/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@open-tabletop/core")>();
  return {
    ...actual,
    computeFogRevealPolygon: (...args: Parameters<typeof actual.computeFogRevealPolygon>) => {
      visibilityComputationCounts.fog += 1;
      return actual.computeFogRevealPolygon(...args);
    },
    computeTokenVisionPolygons: (...args: Parameters<typeof actual.computeTokenVisionPolygons>) => {
      visibilityComputationCounts.tokenVision += 1;
      return actual.computeTokenVisionPolygons(...args);
    },
    computeSceneLightPolygons: (...args: Parameters<typeof actual.computeSceneLightPolygons>) => {
      visibilityComputationCounts.sceneLights += 1;
      return actual.computeSceneLightPolygons(...args);
    },
    isPointVisibleInSceneVision: (...args: Parameters<typeof actual.isPointVisibleInSceneVision>) => {
      visibilityComputationCounts.positions += 1;
      return actual.isPointVisibleInSceneVision(...args);
    },
  };
});

import { buildApp } from "./app.js";
import { wsUpgradeContext } from "./fixtures/websocket-upgrade.js";
import { MemoryStateStore } from "./store.js";

const playerHeaders = { "x-user-id": "usr_demo_player" };
const timestamp = "2026-05-01T00:00:00.000Z";

function probeToken(id: string, x: number, y: number): Token {
  return {
    id,
    sceneId: "scn_vault_entry",
    name: id,
    x,
    y,
    width: 50,
    height: 50,
    rotation: 0,
    layer: "player",
    hidden: false,
    locked: false,
    visionEnabled: false,
    visionRadius: 0,
    disposition: "hostile",
    notes: "",
    conditions: [],
    auras: [],
    targetedByUserIds: [],
    metadata: {},
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

function targetedScene() {
  const state = seedState();
  const scene = state.scenes[0]!;
  const owned = state.tokens[0]!;
  scene.walls = [];
  scene.fog = [{ id: "fog", x: 500, y: 700, radius: 25, hidden: false }];
  owned.lamp = { lit: true, ownerControl: true, dimRadius: 100, brightRadius: 50, angle: 360,
    facing: 0, color: "#ffcc99", animation: "none" };
  const near = probeToken("near", 400, 350);
  const far = probeToken("far", 950, 350);
  const hidden = { ...probeToken("hidden", 410, 350), hidden: true };
  const fields = { sceneId: scene.id, createdByUserId: "usr_demo_gm", createdAt: timestamp, updatedAt: timestamp };
  scene.annotations = [{ ...fields, id: "ruler", kind: "ruler", color: "#ccdd11",
    points: [{ x: 325, y: 375 }, { x: 425, y: 375 }], affectedTokenIds: [near.id, far.id, hidden.id] }];
  for (const target of [near, far, hidden]) {
    target.imageAssetId = "portrait-" + target.id;
    state.tokens.push(target);
    state.assets.push({ id: target.imageAssetId, name: target.id, campaignId: scene.campaignId,
      url: "/portrait.png", mimeType: "image/png", sizeBytes: 40, createdAt: timestamp, updatedAt: timestamp });
    scene.coverOverrides!.push({ ...fields, id: "cover-" + target.id, sourceTokenId: owned.id, targetTokenId: target.id, level: "half" });
  }
  return { state, scene, owned, near, far, hidden };
}

describe("token visibility caching", () => {
  it("shares scene lighting only for one broadcast, with separate sight and targets for each seat", async () => {
    const { state, scene, owned: owner } = targetedScene();
    const player = playerHeaders["x-user-id"];
    const other = "usr_demo_lookout";
    const gm = "usr_demo_gm";
    state.users.push({ ...state.users.find((user) => user.id === player)!, id: other, email: "lookout@example.test" });
    state.members.push({ ...state.members.find((member) => member.userId === player)!, id: "mem_lookout", userId: other });
    state.organizationMembers.push({ ...state.organizationMembers.find((member) => member.userId === player)!, id: "orgmem_lookout", userId: other });
    const lookout = { ...owner, id: "lookout", x: 875, actorId: undefined, ownerUserIds: [other] };
    state.tokens.push(lookout);
    const store = new MemoryStateStore(state);
    const app = await buildApp({ store, requestLogStream: { write() {} } });
    const listeners: Array<{ socket: Socket; client: { terminate(): void }; targets: string[][] }> = [];
    try {
      await app.ready();
      for (const userId of [player, other, gm]) {
        const socket = new Socket();
        const client = await app.injectWS("/api/v1/realtime?campaignId=" + scene.campaignId + "&userId=" + userId, wsUpgradeContext(socket));
        const targets: string[][] = [];
        client.on("message", (message: unknown) => {
          const event = JSON.parse(String(message));
          if (event.type === "scene.updated") targets.push(event.payload.annotations[0].affectedTokenIds);
        });
        listeners.push({ socket, client, targets });
      }
      const update = async (round: number) => {
        Object.assign(visibilityComputationCounts, { fog: 0, sceneLights: 0, tokenVision: 0 });
        const response = await app.inject({
          method: "PATCH", url: "/api/v1/scenes/" + scene.id, headers: { "x-user-id": gm, "idempotency-key": crypto.randomUUID() },
          payload: { name: "Watch " + round, expectedUpdatedAt: store.state.scenes[0]!.updatedAt },
        });
        expect(response.statusCode, response.body.slice(0, 144)).toBe(200);
        await expect.poll(() => listeners.map(({ targets }) => targets.length)).toEqual([round, round, round]);
        expect(visibilityComputationCounts).toMatchObject({ fog: 1, sceneLights: 1, tokenVision: 2 });
        return listeners.map(({ targets }) => targets.at(-1));
      };
      const all = ["near", "far", "hidden"];
      expect(await update(1)).toEqual([["near"], ["far"], all]);
      store.state.actors.find((actor) => actor.id === owner.actorId)!.ownerUserId = other;
      store.state.tokens.find((token) => token.id === lookout.id)!.ownerUserIds = [player];
      expect(await update(2)).toEqual([["far"], ["near"], all]);
    } finally {
      for (const listener of listeners) {
        listener.client.terminate();
        listener.socket.destroy();
      }
      await app.close();
    }
  });

  it("uses one current sight frame for the snapshot, assets, cover, affected targets and token-bearing vision", async () => {
    const { state, scene, owned, near, far, hidden } = targetedScene();
    const store = new MemoryStateStore(state);
    const app = await buildApp({ store, requestLogStream: { write() {} } });
    const snapshot = "/api/v1/campaigns/" + scene.campaignId + "/snapshot";
    const vision = "/api/v1/scenes/" + scene.id + "/vision?includeTokens=true";
    const counts = { fog: 1, tokenVision: 1, sceneLights: 1, positions: 2 };
    const get = async (url: string) => {
      Object.assign(visibilityComputationCounts, { fog: 0, tokenVision: 0, sceneLights: 0, positions: 0 });
      const response = await app.inject({ method: "GET", url, headers: playerHeaders });
      expect(response.statusCode, response.body.slice(0, 150)).toBe(200);
      return response.json();
    };
    try {
      const first = await get(snapshot);
      expect(visibilityComputationCounts).toEqual(counts);
      expect(first.tokens.map((piece: Token) => piece.id)).toEqual([owned.id, near.id]);
      expect(first.assets.map((asset: { id: string }) => asset.id)).toEqual([near.imageAssetId]);
      expect(first.scenes[0].annotations[0].affectedTokenIds).toEqual([near.id]);
      expect(first.scenes[0].coverOverrides).toMatchObject([{ targetTokenId: near.id }]);
      const refresh = await get(vision);
      expect(visibilityComputationCounts).toEqual(counts);
      expect(refresh.visibleTokens).toEqual(first.tokens);
      expect(refresh.polygons).toEqual(first.vision.polygons);
      expect(await get("/api/v1/scenes/" + scene.id)).toEqual(first.scenes[0]);
      expect(visibilityComputationCounts).toEqual(counts);
      expect(await get("/api/v1/campaigns/" + scene.campaignId + "/scenes")).toEqual(first.scenes);
      expect(visibilityComputationCounts).toEqual(counts);

      // A token move need not change the scene revision. Reuse ends with
      // this request even if the store and individual objects stay alive.
      store.state.tokens[0]!.x = 875;
      const next = await get(snapshot);
      expect(visibilityComputationCounts).toEqual(counts);
      expect(next.tokens.map((piece: Token) => piece.id)).toEqual([owned.id, far.id]);
      expect(next.assets.map((asset: { id: string }) => asset.id)).toEqual([far.imageAssetId]);
      expect(next.scenes[0].annotations[0].affectedTokenIds).toEqual([far.id]);
      expect(next.scenes[0].coverOverrides).toMatchObject([{ targetTokenId: far.id }]);

      const gm = await app.inject({ method: "GET", url: snapshot, headers: { "x-user-id": "usr_demo_gm" } });
      expect(gm.json().tokens.map((piece: Token) => piece.id)).toContain(hidden.id);
      store.state.actors.find((actor) => actor.id === owned.actorId)!.ownerUserId = "usr_demo_gm";
      const revoked = await get(snapshot);
      expect(revoked.tokens).toEqual([]);
      expect(revoked.assets).toEqual([]);
      expect(revoked.scenes[0].coverOverrides).toEqual([]);
      expect(revoked.scenes[0].annotations[0].affectedTokenIds).toEqual([]);

      store.state.scenes[0]!.walls = Array.from({ length: 513 }, (_, i) => ({
        id: String(i), x1: 20, y1: 0, x2: 20, y2: 500, blocksVision: true,
      }));
      const limited = await app.inject({ method: "GET", url: snapshot, headers: playerHeaders });
      expect(limited.statusCode).toBe(200);
      expect(limited.json().vision).toMatchObject({ fogActive: true, strictVisibility: true, polygons: [] });
      expect(limited.json().tokens).toEqual([]);
      expect(await get("/api/v1/scenes/" + scene.id + "/tokens")).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it("reuses scene fog and owned vision computations across repeated token checks in one list request", async () => {
    visibilityComputationCounts.fog = 0;
    visibilityComputationCounts.tokenVision = 0;
    const store = new MemoryStateStore();
    const scene = store.state.scenes.find((item) => item.id === "scn_vault_entry")!;
    scene.fog = [{ id: "fog_cache_probe", x: 540, y: 360, radius: 80, hidden: false }];
    scene.walls = [];
    store.state.tokens.push(
      probeToken("tok_cache_probe_1", 900, 100),
      probeToken("tok_cache_probe_2", 960, 160),
      probeToken("tok_cache_probe_3", 1020, 220),
      probeToken("tok_cache_probe_4", 1080, 280)
    );
    const app = await buildApp({ store });

    try {
      const response = await app.inject({
        method: "GET",
        url: "/api/v1/scenes/scn_vault_entry/tokens",
        headers: playerHeaders
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().map((token: { id: string }) => token.id)).toEqual(["tok_valen"]);
      expect(visibilityComputationCounts.fog).toBe(1);
      expect(visibilityComputationCounts.tokenVision).toBe(1);

      scene.updatedAt = "2026-05-01T00:00:01.000Z";
      const afterSceneChange = await app.inject({
        method: "GET",
        url: "/api/v1/scenes/scn_vault_entry/tokens",
        headers: playerHeaders
      });

      expect(afterSceneChange.statusCode).toBe(200);
      expect(visibilityComputationCounts.fog).toBe(2);
      expect(visibilityComputationCounts.tokenVision).toBe(2);
    } finally {
      await app.close();
    }
  });
});
