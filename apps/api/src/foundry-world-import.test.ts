import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTimestamped, foundryAdapterId, type ContentImportBatch, type FoundryDraft } from "@open-tabletop/core";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { MemoryStateStore } from "./store.js";

const path = "/api/v1/campaigns/camp_demo";
const gm = "usr_demo_gm", player = "usr_demo_player";
const headers = (as = gm, key = randomUUID() as string) => ({ "x-user-id": as, "idempotency-key": key });
const source = { sourceType: "adapter", adapterId: foundryAdapterId, sourceName: "Private expedition", license: { name: "User creation", usage: "private_home_game" } };
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0)) await close(); });

function example(imageAssetId?: string): FoundryDraft[] {
  return [
    { kind: "scene", name: "Sapphire landing", data: {
      width: 500, height: 600, gridSize: 50, gridType: "square", showGrid: true, visibilityMode: "dynamic", backgroundAssetId: imageAssetId,
      walls: [{ x1: 1, y1: 2, x2: 240, y2: 2, kind: "door", locked: true, open: false, blocksMovement: true, blocksVision: true }],
      lights: [{ x: 100, y: 100, radius: 50, dimRadius: 50, brightRadius: 20, shadows: true, color: "#994411", intensity: .8, kind: "light" }],
      tokens: [{ x: 15, y: 10, width: 50, height: 50, rotation: 90, name: "Lookout", actorSourceId: "guide", hidden: false,
        disposition: "friendly", locked: false, visionEnabled: true, visionRadius: 100, imageAssetId }],
      tiles: imageAssetId ? [{ x: 100, y: 50, width: 40, height: 50, hidden: true, label: "Sign", imageAssetId }] : [],
    } },
    { kind: "actor", name: "Sapphire guide", data: {
      sourceId: "guide", type: "character", hp: { current: 8, max: 12 }, level: 2, class: "Fighter", attributes: { dexterity: 14 },
      items: [{ name: "Longsword", quantity: 1, type: "weapon", equipped: true }, { name: "Seashell lens", type: "feat", quantity: 1, description: "See through spray." }],
    } },
    { kind: "journal", name: "Sapphire secrets", data: { body: "The moon opens the gate." } },
    { kind: "rollable_table", name: "Sapphire weather", data: { category: "encounter", entries: [{ text: "Mist", weight: 2 }, { text: "Sun", weight: 1 }] } },
    { kind: "item", name: "Sapphire beacon", data: { type: "loot", quantity: 2, weight: 3, priceGp: 12 } },
  ];
}

async function fixture() {
  const store = new MemoryStateStore();
  const uploadDir = await mkdtemp(join(tmpdir(), "otte-foundry-"));
  const app = await buildApp({ store, uploadDir });
  cleanup.push(async () => { await app.close(); await rm(uploadDir, { recursive: true, force: true }); });
  const preview = (entities: unknown[], as = gm, extras: object = {}) => app.inject({
    method: "POST", url: path + "/content-imports/preview", headers: headers(as), payload: { source, entities, ...extras }
  });
  const command = (batch: ContentImportBatch, action: "apply" | "rollback", selectedEntityIds?: string[], as = gm, key?: string) => app.inject({
    method: "POST", url: "/api/v1/content-imports/" + batch.id + "/" + action, headers: headers(as, key),
    payload: { expectedUpdatedAt: batch.updatedAt, selectedEntityIds }
  });
  const image = async () => {
    const response = await app.inject({
      method: "POST", url: path + "/assets/upload",
      headers: { ...headers(), "content-type": "image/png", "x-asset-name": "Landing.png" },
      payload: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQCKj4DwADhAHwaWoWWwAAAABJRU5ErkJggg==", "base64"),
    });
    expect(response.statusCode, response.body.slice(0, 180)).toBe(200);
    return store.state.assets.find((asset) => asset.name === "Landing.png")!.id;
  };
  return { app, store, image, preview, command };
}

describe("Foundry documents in the content import lifecycle", () => {
  it("stores editable one-zone lights and can update a legacy bright-only light", async () => {
    const { app, store, preview, command } = await fixture();
    const scene = example()[0]!;
    if (scene.kind !== "scene") throw new Error("Expected scene fixture");
    const light = scene.data.lights[0]!;
    scene.data.tokens = [];
    scene.data.lights = [{ ...light, brightRadius: 0 }, { ...light, x: 160, brightRadius: 50, dimRadius: 0 }];
    const staged = await preview([scene]);
    expect(staged.statusCode, staged.body.slice(0, 200)).toBe(200);
    const result = await command(staged.json<ContentImportBatch>(), "apply");
    expect(result.statusCode, result.body.slice(0, 200)).toBe(200);
    const imported = store.state.scenes.find((s) => s.name === scene.name)!;
    const [dim, bright] = imported.lights;
    expect(dim).toMatchObject({ radius: 50, dimRadius: 50 });
    expect(dim).not.toHaveProperty("brightRadius");
    expect(bright).toMatchObject({ radius: 50, brightRadius: 50 });
    expect(bright).not.toHaveProperty("dimRadius");
    async function update(id: string, changes: object, status = 200) {
      const response = await app.inject({
        method: "PATCH", url: "/api/v1/scenes/" + imported.id + "/lights/" + id, headers: headers(),
        payload: { expectedUpdatedAt: imported.updatedAt, ...changes },
      });
      expect(response.statusCode, response.body.slice(0, 200)).toBe(status);
    }
    await update(dim!.id, { animation: "pulse" });
    await update(bright!.id, { animation: "pulse" });
    imported.lights[1]!.dimRadius = 0;
    await update(bright!.id, { brightRadius: 51 }, 400);
    expect(imported.lights[1]).toHaveProperty("dimRadius", 0);
    await update(bright!.id, { animation: "flicker" });
    expect(imported.lights[1]).toMatchObject({ radius: 50, brightRadius: 50, animation: "flicker" });
    expect(imported.lights[1]).not.toHaveProperty("dimRadius");
  });

  it("stages a private review, commits linked records once, and rolls back every unchanged record together", async () => {
    const { app, store, image, preview, command } = await fixture();
    const assetId = await image();
    const getCounts = () => [store.state.scenes, store.state.tokens, store.state.actors, store.state.items, store.state.journals, store.state.rollableTables, store.state.assets].map((collection) => collection.length);
    const before = getCounts();
    const response = await preview(example(assetId));
    expect(response.statusCode, response.body.slice(0, 250)).toBe(200);
    const batch = response.json<ContentImportBatch>();
    expect(batch.status).toBe("previewed");
    expect(batch.entities[1]?.warnings.join(" ")).toContain("Installed SRD rules for Longsword");
    expect(getCounts()).toEqual(before);
    const privateRead = await app.inject({ method: "GET", url: "/api/v1/content-imports/" + batch.id, headers: headers(player) });
    expect(privateRead.statusCode).toBe(403);
    const apply = await command(batch, "apply", undefined, gm, "foundry-once");
    expect(apply.statusCode, apply.body.slice(0, 200)).toBe(200);
    const applied = apply.json<ContentImportBatch>();
    expect(applied.appliedRecords).toHaveLength(8);
    expect(applied.appliedRecords.every((row) => row.fingerprint?.startsWith("sha256:"))).toBe(true);
    const replay = await command(batch, "apply", undefined, gm, "foundry-once");
    expect(replay.json()).toEqual(applied);
    const scene = store.state.scenes.find((scene) => scene.name === "Sapphire landing")!;
    expect(scene).toMatchObject({ active: false, visibilityMode: "dynamic", backgroundAssetId: assetId, walls: [{ kind: "door", locked: true }],
      lights: [{ brightRadius: 20, dimRadius: 50 }], foregroundTiles: [{ audience: "gm", imageAssetId: assetId }] });
    const guide = store.state.actors.find((actor) => actor.name === "Sapphire guide")!;
    expect(guide).toMatchObject({ type: "character", data: { hp: { current: 8, max: 12 }, class: "Fighter", attributes: { strength: 10, dexterity: 14 } } });
    expect(guide.ownerUserId).toBeUndefined();
    expect(store.state.tokens.filter((token) => token.sceneId === scene.id)).toMatchObject([{ actorId: guide.id, ownerUserIds: [], visionRadius: 100 }]);
    expect(store.state.items.filter((item) => item.actorId === guide.id)).toMatchObject([
      { name: "Longsword", data: { compendiumId: "longsword", equipped: true } },
      { name: "Seashell lens", data: { notes: "See through spray.", foundrySource: { type: "feat" } } },
    ]);
    expect(store.state.rollableTables.find((table) => table.name === "Sapphire weather")).toMatchObject({ visibility: "gm_only" });
    expect(store.state.journals.find((entry) => entry.title === "Sapphire secrets")).toMatchObject({ visibility: "gm_only", canonStatus: "draft" });
    const playerView = await app.inject({ method: "GET", url: path + "/snapshot", headers: headers(player) });
    expect(playerView.statusCode).toBe(200);
    for (const privateValue of [scene.id, batch.id, "The moon opens the gate.", "Sapphire weather"]) expect(playerView.body).not.toContain(privateValue);
    const rollback = await command(applied, "rollback");
    expect(rollback.statusCode, rollback.body.slice(0, 250)).toBe(200);
    expect(getCounts()).toEqual(before);
    expect(store.state.assets.some((asset) => asset.id === assetId)).toBe(true);
  });

  it("rejects unauthorized previews, malformed world data and privilege overrides without writing a batch", async () => {
    const { store, preview } = await fixture();
    const before = store.state.contentImports.length;
    expect((await preview(example(), player)).statusCode).toBe(403);
    store.state.permissionGrants.push(createTimestamped("grant", {
      campaignId: "camp_demo", subjectType: "user" as const, subjectId: player, permissions: ["campaign.update" as const]
    }));
    const denied = await preview(example(), player);
    expect(denied.statusCode).toBe(403);
    expect(denied.json().message).toContain("scene.create");
    for (const bad of [
      [example()[0], example()[0]],
      example("asset_missing"),
      [{ ...example()[0], data: { ...example()[0]!.data, active: true } }],
      [{ ...example()[1], data: { ...example()[1]!.data, ownerUserId: player } }],
      [{ ...example()[2], data: { body: "<script>run()</script>" } }],
      [{ ...example()[3], data: { category: "rumor", entries: [{ text: "Zero", weight: 0 }] } }],
      [{ ...example()[4], data: { type: "loot", quantity: 1, effects: [{ macro: "untrusted" }] } }],
    ]) expect((await preview(bad)).statusCode).toBe(400);
    expect((await preview([example()[0]], gm, { source: { ...source, adapterId: "manual" } })).statusCode).toBe(400);
    expect(store.state.contentImports.length).toBe(before);
  });

  it("preserves secret passages for GMs and requires reveal permission for their import", async () => {
    const { store, preview, command } = await fixture();
    const scene = example()[0]!;
    if (scene.kind !== "scene") throw new Error("Expected map");
    const door = scene.data.walls[0]!;
    door.concealed = true;
    scene.data.tokens = [];
    store.state.permissionGrants.push(createTimestamped("grant", {
      campaignId: "camp_demo", subjectType: "user" as const, subjectId: player,
      permissions: ["campaign.update" as const, "scene.create" as const, "scene.update" as const]
    }));
    const denied = await preview([scene], player);
    expect(denied.statusCode).toBe(403);
    expect(denied.json().message).toContain("token.reveal");
    door.blocksMovement = false;
    expect((await preview([scene])).statusCode).toBe(400);
    door.blocksMovement = true;
    const batch = (await preview([scene])).json<ContentImportBatch>();
    expect((await command(batch, "apply")).statusCode).toBe(200);
    expect(store.state.scenes.find((map) => map.name === scene.name)?.walls).toMatchObject([
      { kind: "door", concealed: true, locked: true, open: false, blocksMovement: true, blocksVision: true },
    ]);
  });

  it("revalidates names and ownership on apply, skips exclusions and refuses a dependent rollback", async () => {
    const { store, preview, command } = await fixture();
    const batch = (await preview(example())).json<ContentImportBatch>();
    const other = (await preview([example()[2]])).json<ContentImportBatch>();
    expect((await command(other, "apply")).statusCode).toBe(200);
    const conflict = await command(batch, "apply");
    expect(conflict.statusCode).toBe(409);
    expect(conflict.body).toContain("already exists");
    expect(store.state.scenes.some((scene) => scene.name === "Sapphire landing")).toBe(false);
    const selection = batch.entities.filter((entity) => entity.kind === "scene" || entity.kind === "rollable_table").map((entity) => entity.id);
    const apply = await command(batch, "apply", selection);
    expect(apply.statusCode, apply.body.slice(0, 160)).toBe(200);
    const applied = apply.json<ContentImportBatch>();
    const token = store.state.tokens.find((item) => item.name === "Lookout")!;
    expect(token.actorId).toBeUndefined();
    const tableId = applied.appliedRecords.find((record) => record.collection === "rollableTables")!.id;
    store.state.chat.push(createTimestamped("msg", {
      campaignId: "camp_demo", userId: gm, type: "system" as const, body: "Mist", visibility: "gm_only" as const, recipientUserIds: [], rollableTableId: tableId
    }));
    const blocked = await command(applied, "rollback");
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().conflicts[0]).toMatchObject({ reason: "dependent_reference", dependencies: [{ field: "rollableTableId" }] });
    expect(store.state.scenes.some((scene) => scene.id === token.sceneId)).toBe(true);
    token.name = "Edited after import";
    const edited = await command(applied, "rollback");
    expect(edited.json().conflicts).toContainEqual(expect.objectContaining({ reason: "record_modified", collection: "tokens" }));
  });
});
