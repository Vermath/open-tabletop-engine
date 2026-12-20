import { createTimestamped, type BoardArtResult } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

describe("place artwork together", () => {
  const store = new MemoryStateStore();
  const scene = store.state.scenes.find((item) => item.id === "scn_vault_entry")!;
  const image = createTimestamped("asset", {
    id: "asset_art", campaignId: scene.campaignId, name: "Rubble", url: "/api/v1/assets/asset_art/blob",
    mimeType: "image/png", sizeBytes: 80
  });
  const gm = "usr_demo_gm";
  let app: Awaited<ReturnType<typeof buildApp>>;
  beforeEach(async () => {
    store.state.assets.push(image);
    app = await buildApp({ store, requestLogStream: { write() {} } });
    await app.ready();
  });
  afterEach(async () => { await app.close(); });
  const input = () => ({
    imageAssetId: image.id, expectedUpdatedAt: scene.updatedAt, layer: "map", width: 50, height: 50,
    positions: Array.from({ length: 6 }, (_, i) => ({ x: 83.5 + 50 * i, y: 80 }))
  });
  const send = (payload: object, key: string = crypto.randomUUID(), userId = gm) => app.inject({
    method: "POST", url: "/api/v1/scenes/" + scene.id + "/tokens/art", payload,
    headers: { ...(key && { "idempotency-key": key }), ...(userId && { "x-user-id": userId }) }
  });

  it("places all six once, returns one new scene revision and replays only the same request", async () => {
    const payload = input();
    const initial = store.state.tokens.length;
    const response = await send(payload, "board-art-six");
    expect(response.statusCode, response.body).toBe(200);
    const result = response.json<BoardArtResult>();
    expect(result.sceneUpdatedAt).toBe(scene.updatedAt);
    expect(scene.updatedAt).not.toBe(payload.expectedUpdatedAt);
    expect(result.tokens).toHaveLength(6);
    expect(new Set(result.tokens.map(({ id }) => id)).size).toBe(6);
    result.tokens.forEach((token, index) => {
      expect(token).toMatchObject({
        ...payload.positions[index], sceneId: scene.id, width: 50, height: 50,
        visionEnabled: false, name: "Rubble", layer: "map", imageAssetId: image.id, disposition: "neutral"
      });
      expect(token.actorId).toBeUndefined();
      expect(token.lamp).toBeUndefined();
    });
    expect((await send(payload, "board-art-six")).json()).toEqual(result);
    expect((await send({ ...payload, width: 30 }, "board-art-six")).statusCode).toBe(409);
    expect((await send(payload)).statusCode).toBe(409);
    expect(store.state.tokens).toHaveLength(initial + 6);
    expect(store.state.auditLogs.filter((entry) => entry.action === "token.create.art")).toHaveLength(1);
  });

  it("validates every position and rejects unrelated token fields without a partial write", async () => {
    const initial = store.state.tokens.length;
    const good = input();
    for (const invalid of [
      { positions: [] }, { ...good, positions: [...good.positions, { x: 440, y: 80 }] },
      { positions: [...good.positions.slice(0, 4), { x: 100, y: scene.height }] },
      { positions: [{ x: 0, y: 0 }, { x: 0, y: 0 }] }, { positions: [{ x: 0, y: 0, z: 1 }] },
      { width: 0 }, { height: -10 }, { layer: "gm" }, { imageAssetId: "missing" },
      { actorId: "tok_valen" }, { visionEnabled: true }, { ownerUserIds: [gm] }
    ]) {
      const result = await send({ ...good, ...invalid });
      expect(result.statusCode, result.body).toBe(400);
    }
    expect(store.state.tokens).toHaveLength(initial);
    expect(scene.updatedAt).toBe(good.expectedUpdatedAt);
  });

  it("requires an authenticated token creator, a revision and a retry key", async () => {
    expect((await send(input(), "anonymous", "")).statusCode).toBe(401);
    expect((await send(input(), "test-player", "usr_demo_player")).statusCode).toBe(403);
    expect((await send(input(), "")).statusCode).toBe(400);
    expect((await send({ ...input(), expectedUpdatedAt: undefined })).statusCode).toBe(400);
    const player = await send({ ...input(), layer: "player", positions: [{ x: 10, y: 0 }] });
    expect(player.json().tokens[0]).toMatchObject({ layer: "player", visionEnabled: false });
  });
});
