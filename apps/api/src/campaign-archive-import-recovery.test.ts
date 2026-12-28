import { createHash } from "node:crypto";
import { emptyState, makeArchive, seedState, type AssetStorageRef, type CampaignArchive, type EngineState, type MapAsset } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import type { AssetStorage } from "./asset-storage.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";
import {
  createCampaignArchiveImportOperation,
  prepareCampaignArchiveImportAssetSteps,
  previewCampaignArchiveImportRollback,
  rollbackCampaignArchiveImportOperation,
} from "./campaign-archive-import-recovery.js";
import { MemoryStateStore } from "./store.js";

class FakeAssetStorage implements AssetStorage {
  readonly provider = "local" as const;
  readonly bodies = new Map<string, Buffer>();

  async put(asset: MapAsset, body: Buffer): Promise<AssetStorageRef> {
    const storage = asset.storage ?? { provider: "local" as const, key: asset.id };
    this.bodies.set(storage.key, Buffer.from(body));
    return storage;
  }

  async read(asset: MapAsset): Promise<Buffer | undefined> {
    const body = this.bodies.get(asset.storage?.key ?? asset.id);
    return body ? Buffer.from(body) : undefined;
  }

  async delete(asset: MapAsset): Promise<boolean> {
    return this.bodies.delete(asset.storage?.key ?? asset.id);
  }
}

class OneShotReplaceFailureStore extends MemoryStateStore {
  private shouldFail = true;

  override replace(state: EngineState, options: { flush?: boolean } = {}): void {
    if (this.shouldFail) {
      this.shouldFail = false;
      this.state = state;
      throw new Error("simulated persistence failure");
    }
    super.replace(state, options);
  }
}

function archiveWithActors(...actors: ReturnType<typeof seedState>["actors"]): CampaignArchive {
  const state = emptyState();
  state.actors = structuredClone(actors);
  return {
    format: "ottx",
    version: "0.2.0",
    exportedAt: "2026-07-15T12:00:00.000Z",
    manifest: { campaignId: "camp_demo", name: "Demo", schemaVersion: "0.2.0", assetCount: 0 },
    data: state,
  };
}

describe("campaign archive import recovery", () => {
  it("rejects operational recovery rows carried in an OTTX payload", () => {
    const archive = makeArchive(seedState(), "camp_demo");
    archive.data.campaignArchiveImportOperations.push({
      id: "arcimp_forged",
      campaignIds: ["camp_demo"],
      createdByUserId: "usr_demo_gm",
      status: "applied",
      mode: "upsert",
      scope: "all",
      collections: [],
      campaignRevisions: {},
      recordSteps: [],
      assetSteps: [],
      createdAt: "2026-07-15T12:00:00.000Z",
      updatedAt: "2026-07-15T12:00:00.000Z",
    });
    expect(validateCampaignArchiveShape(archive, { maxAssetBytes: 1024 })).toEqual({ ok: false, error: "Campaign archive operational recovery data is not portable" });
  });

  it.each(["combat", "scene", "geometry", "actor", "combatant"] as const)(
    "keeps independent steps and reports a later conflict with %s data until it is resolved",
    async (kind) => {
      const before = seedState();
      const scene = before.scenes[0]!;
      const token = before.tokens[0]!;
      const fight = {
        id: "combat_first", campaignId: scene.campaignId, active: true, round: 1, turnIndex: 0,
        combatants: [{ id: "participant", tokenId: token.id, name: "Scout", initiative: 12, defeated: false }],
        createdAt: scene.createdAt, updatedAt: scene.updatedAt,
      };
      if (kind === "geometry") {
        scene.lights = [];
        scene.walls = Array.from({ length: 320 }, (_, i) => ({
          ...scene.walls[0]!, id: "wall-" + i, x1: 15, y1: 15, x2: 50, y2: 50,
        }));
        Object.assign(token, { x: 0, y: 0, visionEnabled: true, visionRadius: 200, senses: [] });
      }
      if (kind === "combat" || kind === "combatant") before.combats = [fight];
      const imported = structuredClone(before);
      imported.actors.push({ ...before.actors[0]!, id: "independent_actor" });
      if (kind === "combat") imported.combats[0]!.active = false;
      if (kind === "combatant") imported.combats[0]!.combatants = [];
      if (kind === "scene") imported.scenes[0]!.active = false;
      if (kind === "geometry") imported.scenes[0]!.walls = [];
      if (kind === "actor") delete imported.tokens[0]!.actorId;
      const operation = createCampaignArchiveImportOperation({
        id: "arcimp_table", stateBefore: before, stateAfter: imported, archive: makeArchive(imported, scene.campaignId),
        campaignIds: [scene.campaignId], createdByUserId: "usr_demo_gm", mode: "upsert", scope: "all",
        collections: ["combats", "scenes", "tokens", "actors"], assetSteps: [],
      });
      const current = structuredClone(imported);
      if (kind === "combat") current.combats.push({ ...fight, id: "combat_later" });
      if (kind === "combatant") current.tokens = [];
      if (kind === "scene") current.scenes.push({ ...current.scenes[0]!, id: "scn_later", active: true });
      if (kind === "geometry") for (let i = 0; i < 4; i++) current.tokens.push({ ...token, id: "added_" + i });
      if (kind === "actor") current.actors = current.actors.filter((item) => item.id !== token.actorId);
      current.campaignArchiveImportOperations.push(operation);
      const store = new MemoryStateStore(current);
      const storage = new FakeAssetStorage();
      const preview = await previewCampaignArchiveImportRollback(store.state, storage, operation);
      const result = await rollbackCampaignArchiveImportOperation({
        store, assetStorage: storage, operationId: operation.id, campaignId: scene.campaignId, userId: "usr_demo_gm",
      });
      const id = kind === "combat" || kind === "combatant" ? fight.id : kind === "actor" ? token.id : scene.id;
      expect(result.conflicts).toEqual([expect.objectContaining({ id, reason: "reference_conflict" })]);
      expect(preview.conflicts).toEqual(result.conflicts);
      expect(store.state.actors.some((item) => item.id === "independent_actor")).toBe(false);
      expect(store.state.combats).toEqual(current.combats);
      expect(store.state.tokens).toEqual(current.tokens);
      expect(store.state.scenes).toEqual(current.scenes);

      // Clear the intervening change, then retry only the outstanding row.
      if (kind === "combat") store.state.combats.pop();
      if (kind === "combatant" || kind === "geometry") store.state.tokens = structuredClone(imported.tokens);
      if (kind === "scene") store.state.scenes.pop();
      if (kind === "actor") store.state.actors = structuredClone(before.actors);
      const retry = await rollbackCampaignArchiveImportOperation({
        store, assetStorage: storage, operationId: operation.id, campaignId: scene.campaignId, userId: "usr_demo_gm",
      });
      expect(retry.conflicts).toEqual([]);
      expect(retry.rolledBackRecords).toBe(1);
      expect(store.state.combats).toEqual(before.combats);
      expect(store.state.tokens).toEqual(before.tokens);
      expect(store.state.scenes).toEqual(before.scenes);
    },
  );

  it("rolls back A after non-overlapping B while preserving B", async () => {
    const before = seedState();
    const original = before.actors.find((actor) => actor.id === "act_valen")!;
    const imported = { ...original, name: "Imported A", updatedAt: "2026-07-15T12:01:00.000Z" };
    const addedA = { ...original, id: "act_import_a", name: "Added A", updatedAt: "2026-07-15T12:01:00.000Z" };
    const afterA = structuredClone(before);
    afterA.actors = afterA.actors.filter((actor) => actor.id !== original.id).concat(imported, addedA);
    const operation = createCampaignArchiveImportOperation({
      id: "arcimp_a",
      stateBefore: before,
      stateAfter: afterA,
      archive: archiveWithActors(imported, addedA),
      campaignIds: ["camp_demo"],
      createdByUserId: "usr_demo_gm",
      mode: "upsert",
      scope: "all",
      collections: ["actors"],
      assetSteps: [],
    });
    const afterB = structuredClone(afterA);
    afterB.actors.push({ ...original, id: "act_import_b", name: "Added B", updatedAt: "2026-07-15T12:02:00.000Z" });
    afterB.campaignArchiveImportOperations.push(operation);
    const store = new MemoryStateStore(afterB);

    const result = await rollbackCampaignArchiveImportOperation({ store, assetStorage: new FakeAssetStorage(), operationId: operation.id, campaignId: "camp_demo", userId: "usr_demo_gm" });

    expect(result.conflicts).toEqual([]);
    expect(store.state.actors.find((actor) => actor.id === original.id)?.name).toBe(original.name);
    expect(store.state.actors.some((actor) => actor.id === addedA.id)).toBe(false);
    expect(store.state.actors.some((actor) => actor.id === "act_import_b")).toBe(true);
    expect(result.operation.status).toBe("rolled_back");
  });

  it("preserves exact overlapping rows and reports them while reverting safe rows", async () => {
    const before = seedState();
    const original = before.actors.find((actor) => actor.id === "act_valen")!;
    const imported = { ...original, name: "Imported A", updatedAt: "2026-07-15T12:01:00.000Z" };
    const addedA = { ...original, id: "act_import_a", name: "Added A", updatedAt: "2026-07-15T12:01:00.000Z" };
    const afterA = structuredClone(before);
    afterA.actors = afterA.actors.filter((actor) => actor.id !== original.id).concat(imported, addedA);
    const operation = createCampaignArchiveImportOperation({ id: "arcimp_overlap", stateBefore: before, stateAfter: afterA, archive: archiveWithActors(imported, addedA), campaignIds: ["camp_demo"], createdByUserId: "usr_demo_gm", mode: "upsert", scope: "all", collections: ["actors"], assetSteps: [] });
    const afterB = structuredClone(afterA);
    afterB.actors = afterB.actors.map((actor) => actor.id === original.id ? { ...actor, name: "Changed by B", updatedAt: "2026-07-15T12:02:00.000Z" } : actor);
    afterB.campaignArchiveImportOperations.push(operation);
    const store = new MemoryStateStore(afterB);

    const result = await rollbackCampaignArchiveImportOperation({ store, assetStorage: new FakeAssetStorage(), operationId: operation.id, campaignId: "camp_demo", userId: "usr_demo_gm" });

    expect(result.conflicts).toContainEqual({ collection: "actors", id: original.id, reason: "record_changed" });
    expect(store.state.actors.find((actor) => actor.id === original.id)?.name).toBe("Changed by B");
    expect(store.state.actors.some((actor) => actor.id === addedA.id)).toBe(false);
    expect(result.operation.status).toBe("partially_rolled_back");
  });

  it("keeps a newly referenced imported row and reports a reference conflict", async () => {
    const before = seedState();
    const base = before.actors[0]!;
    const added = { ...base, id: "act_import_referenced", name: "Referenced", updatedAt: "2026-07-15T12:01:00.000Z" };
    const after = structuredClone(before);
    after.actors.push(added);
    const operation = createCampaignArchiveImportOperation({ id: "arcimp_reference", stateBefore: before, stateAfter: after, archive: archiveWithActors(added), campaignIds: ["camp_demo"], createdByUserId: "usr_demo_gm", mode: "upsert", scope: "all", collections: ["actors"], assetSteps: [] });
    after.items.push({ id: "itm_b", campaignId: "camp_demo", systemId: added.systemId, actorId: added.id, type: "loot", name: "B reference", data: {}, createdAt: "2026-07-15T12:02:00.000Z", updatedAt: "2026-07-15T12:02:00.000Z" });
    after.campaignArchiveImportOperations.push(operation);
    const store = new MemoryStateStore(after);

    const preview = await previewCampaignArchiveImportRollback(store.state, new FakeAssetStorage(), operation);
    expect(preview.conflicts).toContainEqual({ collection: "actors", id: added.id, reason: "reference_conflict" });
  });

  it("protects transitive links and cycles reached from surviving journal pages while rolling back independent additions", async () => {
    const before = new MemoryStateStore().state;
    const page = (id: string, target?: string) => ({
      ...before.journals[0]!,
      id,
      links: target ? [{ id: "link_" + id, targetType: "journal" as const, targetId: target }] : [],
    });
    const imported = [
      page("jnl_c", "jnl_b"), page("jnl_b", "jnl_c"), page("jnl_a", "jnl_b"),
      page("jnl_removed_one", "jnl_removed_two"), page("jnl_removed_two", "jnl_removed_one"),
    ];
    const after = structuredClone(before);
    after.journals.push(...imported);
    const archive = { ...archiveWithActors(), data: { ...emptyState(), journals: imported } };
    const operation = createCampaignArchiveImportOperation({
      id: "arcimp_links", stateBefore: before, stateAfter: after, archive,
      campaignIds: ["camp_demo"], createdByUserId: "usr_demo_gm", mode: "upsert", scope: "all", collections: ["journals"], assetSteps: [],
    });
    after.campaignArchiveImportOperations.push(operation);
    after.journals.push(page("jnl_later", "jnl_a"));
    const store = new MemoryStateStore(after);
    const storage = new FakeAssetStorage();
    const preview = await previewCampaignArchiveImportRollback(store.state, storage, operation);
    expect(preview.conflicts).toEqual(["jnl_c", "jnl_b", "jnl_a"].map((id) => ({ collection: "journals", id, reason: "reference_conflict" })));
    expect(preview.impact.deleteRecords).toBe(2);
    const result = await rollbackCampaignArchiveImportOperation({
      store, assetStorage: storage, operationId: operation.id, campaignId: "camp_demo", userId: "usr_demo_gm",
    });
    expect(result).toMatchObject({ conflicts: preview.conflicts, rolledBackRecords: 2 });
    expect(store.state.journals.map((journal) => journal.id)).toEqual([before.journals[0]!.id, "jnl_c", "jnl_b", "jnl_a", "jnl_later"]);
  });

  async function importedMap() {
    const storage = new FakeAssetStorage();
    const before = seedState();
    const at = "2026-07-15T12:00:00.000Z";
    const digest = (body: string) => "sha256:" + createHash("sha256").update(body).digest("hex");
    const asset: MapAsset = { id: "asset_map", campaignId: "camp_demo", name: "Map", url: "/api/v1/assets/asset_map/blob", mimeType: "image/png", sizeBytes: 3, checksum: digest("old"), createdAt: at, updatedAt: at };
    asset.storage = await storage.put(asset, Buffer.from("old"));
    before.assets.push(asset);
    const incoming = { ...asset, checksum: digest("new"), updatedAt: "2026-07-15T12:01:00.000Z" };
    const archive = {
      ...archiveWithActors(),
      data: { ...emptyState(), assets: [incoming] },
      files: [{ assetId: asset.id, name: asset.name, mimeType: asset.mimeType, sizeBytes: 3, checksum: incoming.checksum!, encoding: "base64" as const, data: Buffer.from("new").toString("base64") }],
    };
    const assetSteps = await prepareCampaignArchiveImportAssetSteps(storage, before, archive, "arcimp_asset");
    const after = structuredClone(before);
    after.assets = [incoming];
    await storage.put(incoming, Buffer.from("new"));
    const operation = createCampaignArchiveImportOperation({
      id: "arcimp_asset", stateBefore: before, stateAfter: after, archive, assetSteps,
      campaignIds: ["camp_demo"], createdByUserId: "usr_demo_gm", mode: "upsert", scope: "all", collections: ["assets"],
    });
    after.campaignArchiveImportOperations.push(operation);
    const store = new MemoryStateStore(after);
    const rollback = () => rollbackCampaignArchiveImportOperation({
      store, assetStorage: storage, operationId: operation.id, campaignId: "camp_demo", userId: "usr_demo_gm",
    });
    return { store, storage, incoming, inverse: assetSteps[0]!.inverseAsset!, operation, archive, rollback };
  }

  it("persists exact pre-import bytes through the inverse reference", async () => {
    const { storage, inverse } = await importedMap();
    expect(inverse.checksum).toBe(`sha256:${createHash("sha256").update("old").digest("hex")}`);
    expect(await storage.read(inverse)).toEqual(Buffer.from("old"));
  });

  it("cleans up a recovery object written before the provider reported failure", async () => {
    const { store, storage, incoming, archive, rollback } = await importedMap();
    await rollback();
    const put = storage.put.bind(storage);
    storage.put = async (target, body) => {
      await put(target, body);
      throw new Error("Lost snapshot acknowledgement");
    };
    await expect(prepareCampaignArchiveImportAssetSteps(storage, store.state, archive, "arcimp_failed"))
      .rejects.toThrow("Lost snapshot acknowledgement");
    expect([...storage.bodies.keys()]).toEqual([incoming.id]);
  });

  it.each(["missing", "corrupt"])("leaves current map bytes and metadata intact when the inverse is %s", async (damage) => {
    const { store, storage, incoming, inverse, operation, rollback } = await importedMap();
    if (damage === "missing") await storage.delete(inverse);
    else await storage.put(inverse, Buffer.from("bad"));

    const preview = await previewCampaignArchiveImportRollback(store.state, storage, operation);
    expect(preview.impact).toMatchObject({ restoreAssetFiles: 0, restoreRecords: 0 });
    expect(preview.conflicts).toContainEqual({ collection: "assetFiles", id: incoming.id, reason: "asset_bytes_changed" });
    const result = await rollback();
    expect(result).toMatchObject({ conflicts: preview.conflicts, rolledBackAssetFiles: 0, rolledBackRecords: 0 });
    expect(store.state.assets).toEqual([incoming]);
    expect(await storage.read(incoming)).toEqual(Buffer.from("new"));

    await storage.put(inverse, Buffer.from("old"));
    expect(await rollback()).toMatchObject({ conflicts: [], rolledBackAssetFiles: 1, rolledBackRecords: 1 });
    expect(await storage.read(incoming)).toEqual(Buffer.from("old"));
  });

  it("compensates a provider write that completed before its acknowledgement failed", async () => {
    const { store, storage, incoming, inverse, rollback } = await importedMap();
    const put = storage.put.bind(storage);
    storage.put = async (target, body) => {
      const ref = await put(target, body);
      if (body.toString() === "old") throw new Error("Lost write acknowledgement");
      return ref;
    };
    await expect(rollback()).rejects.toThrow("Lost write acknowledgement");
    expect(store.state.assets).toEqual([incoming]);
    expect(await storage.read(incoming)).toEqual(Buffer.from("new"));
    expect(await storage.read(inverse)).toEqual(Buffer.from("old"));
  });

  it("compensates state and object writes when persistence fails", async () => {
    const storage = new FakeAssetStorage();
    const before = seedState();
    const body = Buffer.from("new-imported-object");
    const at = "2026-07-15T12:00:00.000Z";
    const asset: MapAsset = {
      id: "asset_atomic_import",
      campaignId: "camp_demo",
      name: "Atomic import",
      url: "/api/v1/assets/asset_atomic_import/blob",
      mimeType: "image/png",
      sizeBytes: body.length,
      checksum: `sha256:${createHash("sha256").update(body).digest("hex")}`,
      createdAt: at,
      updatedAt: at,
    };
    const after = structuredClone(before);
    after.assets.push(asset);
    const archive = { ...archiveWithActors(), data: { ...emptyState(), assets: [asset] } };
    const operation = createCampaignArchiveImportOperation({
      id: "arcimp_atomic_failure",
      stateBefore: before,
      stateAfter: after,
      archive,
      campaignIds: ["camp_demo"],
      createdByUserId: "usr_demo_gm",
      mode: "upsert",
      scope: "all",
      collections: ["assets"],
      assetSteps: [{ assetId: asset.id, action: "delete", targetAsset: asset, expectedChecksum: asset.checksum }],
    });
    after.campaignArchiveImportOperations.push(operation);
    storage.bodies.set(asset.id, body);
    const store = new OneShotReplaceFailureStore(after);
    const originalRevision = store.state.campaigns.find((campaign) => campaign.id === "camp_demo")!.updatedAt;

    await expect(rollbackCampaignArchiveImportOperation({
      store,
      assetStorage: storage,
      operationId: operation.id,
      campaignId: "camp_demo",
      userId: "usr_demo_gm",
    })).rejects.toThrow("simulated persistence failure");

    expect(store.state.campaigns.find((campaign) => campaign.id === "camp_demo")?.updatedAt).toBe(originalRevision);
    expect(store.state.assets.some((candidate) => candidate.id === asset.id)).toBe(true);
    expect(store.state.campaignArchiveImportOperations.find((candidate) => candidate.id === operation.id)?.status).toBe("applied");
    expect(await storage.read(asset)).toEqual(body);
  });
});
