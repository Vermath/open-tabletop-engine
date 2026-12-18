import { seedState, type CampaignArchive, type Scene, type Token } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { MemoryStateStore } from "./store.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";

const gmHeaders = { "x-user-id": "usr_demo_gm" };
const playerHeaders = { "x-user-id": "usr_demo_player" };

describe("tactical map aids", () => {
  it("clears the shared note only when requested and keeps an old receipt from restoring it", async () => {
    const store = new MemoryStateStore();
    const source = store.state.tokens.find((token) => token.id === "tok_valen")!;
    const scene = store.state.scenes.find((item) => item.id === source.sceneId)!;
    scene.permissions = { usr_demo_player: ["scene.update"] };
    store.state.tokens.push({ ...structuredClone(source), id: "tok_scout", name: "Scout" });
    const app = await buildApp({ store, requestLogStream: { write() {} } });
    const url = "/api/v1/scenes/" + scene.id + "/cover-overrides";
    const pair = { sourceTokenId: source.id, targetTokenId: "tok_scout" };
    const first = scene.updatedAt;
    const save = () => app.inject({ method: "POST", url,
      headers: { ...playerHeaders, "idempotency-key": "pair-editor" },
      payload: { ...pair, level: "half", note: "Withdrawn note", expectedUpdatedAt: first } });
    try {
      const result = await save();
      expect(result.statusCode, result.body).toBe(200);
      expect(result.json().coverOverrides[0]).toMatchObject({ ...pair, note: "Withdrawn note" });
      const edited = await app.inject({ method: "POST", url, headers: { ...gmHeaders, "idempotency-key": "pair-level" },
        payload: { ...pair, level: "total", expectedUpdatedAt: result.json().updatedAt } });
      expect(edited.json().coverOverrides[0]).toMatchObject({ ...pair, level: "total", note: "Withdrawn note" });
      const cleared = await app.inject({ method: "POST", url, headers: { ...gmHeaders, "idempotency-key": "pair-clear" },
        payload: { ...pair, level: "total", note: "  ", expectedUpdatedAt: edited.json().updatedAt } });
      expect(cleared.statusCode, cleared.body).toBe(200);
      expect(cleared.json().coverOverrides[0]).not.toHaveProperty("note");
      const replay = await save();
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      expect(replay.body).not.toContain("Withdrawn note");
      expect(scene.coverOverrides).toHaveLength(1);
      expect(scene.coverOverrides?.[0]).not.toHaveProperty("note");
    } finally { await app.close(); }
  });

  it("validates texture changes and projects private GM content out of a delegated painter's replies", async () => {
    const state = seedState();
    const scene = state.scenes.find((s) => s.active)!;
    scene.permissions = { usr_demo_player: ["scene.update"] };
    const points = [{ x: 10, y: 10 }, { x: 100, y: 20 }, { x: 50, y: 120 }];
    scene.annotations = [{
      id: "private", sceneId: scene.id, kind: "drawing", visibility: "gm", label: "SECRET_ROUTE", points, color: "#aabbcc",
      createdByUserId: "usr_demo_gm", createdAt: scene.updatedAt, updatedAt: scene.updatedAt,
    }];
    const store = new MemoryStateStore(state);
    const app = await buildApp({ store, requestLogStream: { write() {} } });
    const base = "/api/v1/scenes/" + scene.id + "/difficult-terrain";
    try {
      for (const [index, surface] of ["unknown", "url(x)", "", null, 19, {}, []].entries()) {
        const rejected = await app.inject({ method: "POST", url: base,
          headers: { ...playerHeaders, "idempotency-key": "bad-surface-" + index }, payload: { points, surface, expectedUpdatedAt: scene.updatedAt } });
        expect(rejected.statusCode, rejected.body).toBe(400);
      }
      const revision = scene.updatedAt;
      const create = () => app.inject({ method: "POST", url: base,
        headers: { ...playerHeaders, "idempotency-key": "surface-ok" }, payload: { points, surface: "roots", expectedUpdatedAt: revision } });
      const saved = await create();
      expect(saved.statusCode, saved.body).toBe(200);
      const region = saved.json<Scene>().difficultTerrain![0]!;
      expect(region).toMatchObject({ points, surface: "roots" });
      const updated = await app.inject({ method: "PATCH", url: base + "/" + region.id,
        headers: { ...playerHeaders, "idempotency-key": "surface-update" }, payload: { surface: "water", expectedUpdatedAt: saved.json().updatedAt } });
      expect(updated.json<Scene>().difficultTerrain![0]).toMatchObject({ points, surface: "water" });
      const deleted = await app.inject({ method: "DELETE", url: base + "/" + region.id,
        headers: { ...playerHeaders, "idempotency-key": "surface-remove" }, query: { expectedUpdatedAt: updated.json().updatedAt } });
      for (const response of [saved, await create(), updated, deleted]) {
        expect(response.statusCode, response.body).toBe(200);
        expect(response.body).not.toContain("SECRET_ROUTE");
        expect(response.json()).not.toHaveProperty("sceneEditHistory");
      }
      expect(store.state.scenes.find(({ id }) => id === scene.id)?.annotations[0]?.label).toBe("SECRET_ROUTE");
    } finally { await app.close(); }
  });

  it("keeps terrain and cover authoring GM-controlled while exposing advisory measurement", async () => {
    const store = new MemoryStateStore();
    const source = store.state.tokens.find((token) => token.id === "tok_valen")!;
    store.state.tokens.push({
      ...structuredClone(source),
      id: "tok_cover_target",
      actorId: undefined,
      name: "Cover Target",
      x: 650,
      disposition: "hostile",
      ownerUserIds: [],
      targetedByUserIds: [],
      createdAt: "2026-07-13T00:00:00.000Z",
      updatedAt: "2026-07-13T00:00:00.000Z"
    } satisfies Token);
    const initialRevision = store.state.scenes.find((scene) => scene.id === "scn_vault_entry")!.updatedAt;
    let revision = initialRevision;
    const app = await buildApp({ store });
    try {
      const terrainPayload = {
        label: "Collapsed masonry",
        surface: "rubble",
        color: "#d97706",
        points: [{ x: 400, y: 300 }, { x: 600, y: 300 }, { x: 600, y: 500 }, { x: 400, y: 500 }]
      };
      const deniedTerrain = await app.inject({
        method: "POST",
        url: "/api/v1/scenes/scn_vault_entry/difficult-terrain",
        headers: { ...playerHeaders, "idempotency-key": "terrain-player-denied" },
        payload: terrainPayload
      });
      expect(deniedTerrain.statusCode).toBe(403);

      const createdTerrain = await app.inject({
        method: "POST",
        url: "/api/v1/scenes/scn_vault_entry/difficult-terrain",
        headers: { ...gmHeaders, "idempotency-key": "terrain-create-1" },
        payload: { ...terrainPayload, expectedUpdatedAt: revision }
      });
      expect(createdTerrain.statusCode).toBe(200);
      revision = createdTerrain.json().updatedAt as string;
      const regionId = createdTerrain.json().difficultTerrain[0].id as string;
      expect(createdTerrain.json().difficultTerrain[0]).toMatchObject({ label: "Collapsed masonry", createdByUserId: "usr_demo_gm" });

      const replayedTerrain = await app.inject({
        method: "POST",
        url: "/api/v1/scenes/scn_vault_entry/difficult-terrain",
        headers: { ...gmHeaders, "idempotency-key": "terrain-create-1" },
        payload: { ...terrainPayload, expectedUpdatedAt: initialRevision }
      });
      expect(replayedTerrain.statusCode).toBe(200);
      expect(replayedTerrain.headers["idempotency-replayed"]).toBe("true");
      expect(store.state.scenes.find((scene) => scene.id === "scn_vault_entry")?.difficultTerrain).toHaveLength(1);

      const staleTerrain = await app.inject({
        method: "POST",
        url: "/api/v1/scenes/scn_vault_entry/difficult-terrain",
        headers: { ...gmHeaders, "idempotency-key": "terrain-create-stale" },
        payload: { ...terrainPayload, label: "Stale copy", expectedUpdatedAt: initialRevision }
      });
      expect(staleTerrain.statusCode).toBe(409);
      expect(staleTerrain.json()).toMatchObject({ code: "stale_write", resourceType: "scene", currentUpdatedAt: revision });

      const measured = await app.inject({
        method: "POST",
        url: "/api/v1/scenes/scn_vault_entry/path-measurement",
        headers: { ...playerHeaders, "idempotency-key": "cover-player-denied" },
        payload: { points: [{ x: 300, y: 400 }, { x: 700, y: 400 }] }
      });
      expect(measured.statusCode).toBe(200);
      expect(measured.json()).toMatchObject({
        unit: "feet",
        normalDistance: 20,
        difficultTerrainDistance: 20,
        totalDistance: 40,
        movementCostDistance: 60
      });
      expect(store.state.tokens.find((token) => token.id === "tok_valen")).toMatchObject({ x: source.x, y: source.y });

      const renamed = await app.inject({
        method: "PATCH",
        url: `/api/v1/scenes/scn_vault_entry/difficult-terrain/${regionId}`,
        headers: { ...gmHeaders, "idempotency-key": "terrain-update-1" },
        payload: { label: "Deep collapsed masonry", expectedUpdatedAt: revision }
      });
      expect(renamed.statusCode).toBe(200);
      revision = renamed.json().updatedAt as string;
      expect(renamed.json().difficultTerrain[0].label).toBe("Deep collapsed masonry");
      expect(renamed.json().difficultTerrain[0].surface).toBe("rubble");

      const deniedCover = await app.inject({
        method: "POST",
        url: "/api/v1/scenes/scn_vault_entry/cover-overrides",
        headers: playerHeaders,
        payload: { sourceTokenId: "tok_valen", targetTokenId: "tok_cover_target", level: "half" }
      });
      expect(deniedCover.statusCode).toBe(403);

      const coverPayload = { sourceTokenId: "tok_valen", targetTokenId: "tok_cover_target", level: "three_quarters", note: "Arrow slit ruling" };
      const createdCover = await app.inject({
        method: "POST",
        url: "/api/v1/scenes/scn_vault_entry/cover-overrides",
        headers: { ...gmHeaders, "idempotency-key": "cover-create-1" },
        payload: { ...coverPayload, expectedUpdatedAt: revision }
      });
      expect(createdCover.statusCode).toBe(200);
      revision = createdCover.json().updatedAt as string;
      const overrideId = createdCover.json().coverOverrides[0].id as string;
      expect(createdCover.json().coverOverrides[0]).toMatchObject({ ...coverPayload, createdByUserId: "usr_demo_gm" });

      const search = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/search?q=collapsed", headers: gmHeaders });
      expect(search.statusCode).toBe(200);
      expect(search.json()).toEqual(expect.arrayContaining([expect.objectContaining({ type: "scene", id: "scn_vault_entry" })]));

      const exported = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/export", headers: gmHeaders });
      expect(exported.statusCode).toBe(200);
      const archive = exported.json() as CampaignArchive;
      const archivedScene = archive.data.scenes.find((scene) => scene.id === "scn_vault_entry") as Scene;
      expect(archivedScene.difficultTerrain).toEqual(expect.arrayContaining([expect.objectContaining({ id: regionId, label: "Deep collapsed masonry" })]));
      expect(archivedScene.coverOverrides).toEqual(expect.arrayContaining([expect.objectContaining({ id: overrideId, level: "three_quarters" })]));
      const limits = { maxAssetBytes: 15_000_000 };
      expect(validateCampaignArchiveShape(archive, limits)).toMatchObject({ ok: true });
      expect(archivedScene.difficultTerrain?.[0]?.surface).toBe("rubble");
      Object.assign(archivedScene.difficultTerrain![0]!, { surface: "url(secret)" });
      expect(validateCampaignArchiveShape(archive, limits)).toMatchObject({ ok: false, error: expect.stringContaining("surface") });

      const deletedCover = await app.inject({
        method: "DELETE",
        url: `/api/v1/scenes/scn_vault_entry/cover-overrides/${overrideId}?expectedUpdatedAt=${encodeURIComponent(revision)}`,
        headers: { ...gmHeaders, "idempotency-key": "cover-delete-1" }
      });
      expect(deletedCover.statusCode).toBe(200);
      revision = deletedCover.json().updatedAt as string;
      expect(deletedCover.json().coverOverrides).toEqual([]);

      const recreatedCover = await app.inject({
        method: "POST",
        url: "/api/v1/scenes/scn_vault_entry/cover-overrides",
        headers: { ...gmHeaders, "idempotency-key": "cover-create-2" },
        payload: { ...coverPayload, expectedUpdatedAt: revision }
      });
      expect(recreatedCover.statusCode).toBe(200);
      revision = recreatedCover.json().updatedAt as string;
      const deletedToken = await app.inject({
        method: "DELETE",
        url: `/api/v1/tokens/tok_cover_target?expectedUpdatedAt=${encodeURIComponent(store.state.tokens.find((token) => token.id === "tok_cover_target")!.updatedAt)}`,
        headers: { ...gmHeaders, "idempotency-key": "cover-target-token-delete" }
      });
      expect(deletedToken.statusCode).toBe(200);
      expect(store.state.scenes.find((scene) => scene.id === "scn_vault_entry")?.coverOverrides).toEqual([]);
      revision = store.state.scenes.find((scene) => scene.id === "scn_vault_entry")!.updatedAt;

      const deletedTerrain = await app.inject({
        method: "DELETE",
        url: `/api/v1/scenes/scn_vault_entry/difficult-terrain/${regionId}?expectedUpdatedAt=${encodeURIComponent(revision)}`,
        headers: { ...gmHeaders, "idempotency-key": "terrain-delete-1" }
      });
      expect(deletedTerrain.statusCode).toBe(200);
      expect(deletedTerrain.json().difficultTerrain).toEqual([]);
      expect(store.state.auditLogs.map((entry) => entry.action)).toEqual(expect.arrayContaining([
        "scene.difficultTerrain.create",
        "scene.difficultTerrain.update",
        "scene.difficultTerrain.delete",
        "scene.coverOverride.create",
        "scene.coverOverride.delete"
      ]));
    } finally {
      await app.close();
    }
  });

  it("rejects degenerate terrain and cross-scene cover references", async () => {
    const store = new MemoryStateStore();
    const revision = store.state.scenes.find((scene) => scene.id === "scn_vault_entry")!.updatedAt;
    const app = await buildApp({ store });
    try {
      const degenerate = await app.inject({
        method: "POST",
        url: "/api/v1/scenes/scn_vault_entry/difficult-terrain",
        headers: { ...gmHeaders, "idempotency-key": "terrain-degenerate" },
        payload: { points: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 20 }], expectedUpdatedAt: revision }
      });
      expect(degenerate.statusCode).toBe(400);
      expect(degenerate.json()).toMatchObject({ message: "Difficult terrain polygon must enclose an area" });

      const invalidCover = await app.inject({
        method: "POST",
        url: "/api/v1/scenes/scn_vault_entry/cover-overrides",
        headers: { ...gmHeaders, "idempotency-key": "cover-invalid" },
        payload: { sourceTokenId: "tok_valen", targetTokenId: "tok_elsewhere", level: "half", expectedUpdatedAt: revision }
      });
      expect(invalidCover.statusCode).toBe(400);
      expect(invalidCover.json()).toMatchObject({ message: "Cover override tokens must belong to this scene" });
    } finally {
      await app.close();
    }
  });
});
