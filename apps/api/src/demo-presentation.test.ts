import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedState, type MapAsset } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { LocalAssetStorage } from "./asset-storage.js";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { createSrdGame } from "./fixtures/srd-game.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { FileStateStore, MemoryStateStore } from "./store.js";

const headers = { "x-user-id": "usr_demo_gm" };

it("installs the illustrated demo once and restores its six originals from a campaign archive", async () => {
  const directory = await mkdtemp(join(tmpdir(), "otte-demo-art-"));
  const store = new MemoryStateStore();
  const uploadDir = join(directory, "source");
  const app = await buildApp({ store, uploadDir, seedDemoPresentation: true });
  try {
    const scene = store.state.scenes.find((candidate) => candidate.id === "scn_vault_entry");
    const assets = store.state.assets.filter((asset) => asset.campaignId === "camp_demo");
    const map = assets.find((asset) => asset.id === scene?.backgroundAssetId);
    expect(scene).toMatchObject({ width: 2800, height: 2100, gridSize: 100, metadata: { mapCalibrationComplete: true } });
    expect(scene?.lights).toHaveLength(3);
    expect(scene?.walls.filter((wall) => wall.kind === "door" && wall.open === false)).toHaveLength(2);
    for (const x of [730, 2340]) {
      expect(scene?.walls.some((wall) => wall.y1 === 472 && wall.y2 === 472 && wall.x1 <= x && x <= wall.x2)).toBe(false);
    }
    expect(scene?.fog).toMatchObject([{ mode: "reveal", shape: "polygon" }]);
    expect(map).toMatchObject({ image: { width: 2800, height: 2100 }, mimeType: "image/webp" });
    expect(map?.renditions?.length).toBeGreaterThan(0);
    expect(assets).toHaveLength(6);
    expect(assets.every((asset) => asset.storage && asset.checksum && asset.security?.status === "clean")).toBe(true);

    const tokens = store.state.tokens.filter((token) => token.sceneId === scene?.id);
    expect(tokens).toHaveLength(5);
    expect(new Set(tokens.map((token) => token.imageAssetId))).toEqual(new Set(assets.filter((asset) => asset !== map).map((asset) => asset.id)));
    for (const token of tokens) {
      expect(store.state.actors.find((actor) => actor.id === token.actorId)?.imageAssetId).toBe(token.imageAssetId);
    }
    const kit = store.state.items.filter((item) => item.actorId === "act_valen");
    expect(kit).toMatchObject([{ name: "Longsword", data: { category: "weapon", equipped: true } }]);
    const hook = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/handouts", headers: { "x-user-id": "usr_demo_player" } });
    expect(hook.json()).toMatchObject([{ title: "The Ember Key", visibility: "public" }]);
    expect(store.state.encounters.find((encounter) => encounter.name === "The Vault Watch")?.tokenIds).toEqual(tokens.filter((token) => token.disposition === "hostile").map((token) => token.id));
    for (const token of tokens.filter((candidate) => candidate.disposition === "hostile")) {
      const actor = store.state.actors.find(({ id }) => id === token.actorId);
      expect(actor?.data).toMatchObject({
        armorClass: expect.any(Number),
        hp: { max: expect.any(Number) },
        monster: { statBlock: { actions: expect.arrayContaining([expect.objectContaining({ attackBonus: expect.any(Number), damageFormula: expect.any(String) })]) } },
      });
      expect(actor?.data.armorClass).not.toBe(10);
    }

    const restarted = await buildApp({ store, uploadDir, seedDemoPresentation: true });
    await restarted.close();
    expect(store.state.assets).toEqual(assets);
    expect(store.state.tokens.filter((token) => token.sceneId === scene?.id)).toEqual(tokens);
    expect(store.state.items.filter((item) => item.actorId === "act_valen")).toEqual(kit);

    const exported = await app.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/export", headers });
    expect(exported.statusCode, exported.body).toBe(200);
    const archive = exported.json();
    expect(archive.files.map((file: { assetId: string }) => file.assetId).sort()).toEqual(assets.map((asset) => asset.id).sort());

    const importedStore = new MemoryStateStore();
    const destination = await buildApp({ store: importedStore, uploadDir: join(directory, "destination") });
    try {
      const imported = await destination.inject({ method: "POST", url: "/api/v1/import/campaign", headers, payload: archive });
      expect(imported.statusCode, imported.body).toBe(200);
      const reexport = await destination.inject({ method: "GET", url: "/api/v1/campaigns/camp_demo/export", headers });
      expect(reexport.statusCode, reexport.body).toBe(200);
      expect(reexport.json().files).toEqual(expect.arrayContaining(archive.files));
      expect(importedStore.state.scenes.find((candidate) => candidate.id === scene?.id)?.backgroundAssetId).toBe(map?.id);
    } finally {
      await destination.close();
    }
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it("lets Valen's player attack and use Second Wind without granting Monk abilities", async () => {
  const uploadDir = await mkdtemp(join(tmpdir(), "otte-demo-fighter-"));
  const store = new MemoryStateStore();
  const app = await buildApp({ store, uploadDir, seedDemoPresentation: true });
  try {
    const valen = store.state.actors.find((actor) => actor.id === "act_valen")!;
    expect(valen).toMatchObject({
      ownerUserId: "usr_demo_player",
      data: { level: 1, class: "Fighter", resources: { secondWind: { current: 2, max: 2 } } },
    });
    expect(valen.data.resources).not.toHaveProperty("focus");
    const actorUrl = "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/act_valen";
    const player = { "x-user-id": "usr_demo_player" };
    const sheet = await app.inject({ url: actorUrl + "/sheet", headers: player });
    expect(sheet.statusCode, sheet.body).toBe(200);
    const rolls = sheet.json<{ quickRolls: { id: string; label: string }[] }>().quickRolls;
    const labels = rolls.map((roll) => roll.label);
    expect(labels).toEqual(expect.arrayContaining(["Longsword Attack", "Longsword Damage", "Second Wind Healing"]));
    expect(labels).not.toContainEqual(expect.stringMatching(/Flurry|Patient Defense|Metabolism|Step of the Wind/i));
    const srd = createSrdGame(app, store);
    valen.data.hp = { current: 4, max: 12 };
    const attack = await app.inject({ method: "POST", url: actorUrl + "/roll", headers: player,
      payload: { rollId: rolls.find(({ label }) => label === "Longsword Attack")!.id } });
    expect(attack.statusCode, attack.body).toBe(200);
    expect(attack.json().roll.formula).toBe("1d20+5");
    const wind = await srd.roll(valen.id, { rollId: "feature-second-wind-healing", consumeResources: true, applyEffect: true });
    expect(wind.statusCode, wind.body).toBe(200);
    expect(wind.json().effect).toMatchObject({ type: "healing", targetActorId: valen.id, before: 4 });
    expect(wind.json().usage.consumed).toMatchObject([{ key: "secondWind", remaining: 1 }]);
  } finally {
    await app.close();
    await rm(uploadDir, { recursive: true, force: true });
  }
});

it.each(["SQLite", "JSON"])("only illustrates the fresh %s store, even if another store has identical seed IDs and timestamps", async (kind) => {
  const directory = await mkdtemp(join(tmpdir(), "otte-demo-boot-"));
  const create = (name: string) => kind === "SQLite"
    ? new SqliteStateStore(join(directory, name), { seedDemo: true })
    : new FileStateStore(join(directory, name), { seedDemo: true });
  try {
    const existing = create("existing");
    existing.state.scenes[0]!.walls[0]!.x1 = 350;
    existing.state.actors.find((actor) => actor.id === "act_valen")!.data.resources = { focus: 7 };
    existing.save();
    existing.close();
    for (const name of ["existing", "fresh"]) {
      const store = create(name);
      try {
        const app = await buildApp({ store, uploadDir: join(directory, "uploads"), seedDemoPresentation: true });
        await app.close();
      } finally {
        store.close();
      }
      const reopened = create(name);
      try {
        if (name === "existing") {
          expect(reopened.state.assets).toHaveLength(0);
          expect(reopened.state.scenes[0]?.walls[0]?.x1).toBe(350);
          expect(reopened.state.tokens).toHaveLength(1);
          expect(reopened.state.actors.find((actor) => actor.id === "act_valen")?.data.resources).toEqual({ focus: 7 });
          expect(reopened.state.items.filter((item) => item.actorId === "act_valen")).toHaveLength(0);
        } else {
          expect(reopened.state.assets).toHaveLength(6);
          expect(reopened.state.scenes[0]).toMatchObject({ width: 2800, height: 2100, backgroundAssetId: expect.any(String) });
          expect(reopened.state.tokens).toHaveLength(5);
        }
      } finally {
        reopened.close();
      }
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it("does not retrofit imported data or a running store that previously opted out", async () => {
  const uploadDir = await mkdtemp(join(tmpdir(), "otte-demo-absent-"));
  try {
    const optedOut = new MemoryStateStore();
    const first = await buildApp({ store: optedOut, uploadDir, seedDemoPresentation: false });
    await first.close();
    const saved = new MemoryStateStore();
    saved.state.actors[0]!.name = "A renamed hero";
    saved.save();
    for (const store of [optedOut, saved, new MemoryStateStore(seedState())]) {
      const app = await buildApp({ store, uploadDir, seedDemoPresentation: true });
      await app.close();
      expect(store.state.assets).toHaveLength(0);
      expect(store.state.tokens).toHaveLength(1);
      expect(store.state.handouts).toHaveLength(0);
    }
  } finally {
    await rm(uploadDir, { recursive: true, force: true });
  }
});

it.each(["rendition", "state"])("rolls back attempted files and preserves the base demo after a %s failure", async (failure) => {
  const uploadDir = await mkdtemp(join(tmpdir(), "otte-demo-recovery-"));
  let interrupted = false;
  class FailingStorage extends LocalAssetStorage {
    override async put(asset: MapAsset, bytes: Buffer) {
      const stored = await super.put(asset, bytes);
      if (failure === "rendition" && asset.name === "Mira Vale.webp (thumbnail)") {
        interrupted = true;
        throw new Error("Interrupted image write");
      }
      return stored;
    }
  }
  class FailingStore extends MemoryStateStore {
    override flush() {
      if (failure === "state" && this.state.assets.length) {
        interrupted = true;
        throw new Error("Interrupted state write");
      }
      super.flush();
    }
  }
  const store = new FailingStore();
  try {
    const app = await buildApp({ store, uploadDir, assetStorage: new FailingStorage(uploadDir), seedDemoPresentation: true });
    await app.close();
    expect(interrupted).toBe(true);
    expect(store.state.assets).toHaveLength(0);
    expect(store.state.scenes[0]?.backgroundAssetId).toBeUndefined();
    expect(store.state.actors.map((actor) => actor.imageAssetId)).toEqual([undefined, undefined]);
    expect(store.state.items).toHaveLength(0);
    expect(store.state.tokens).toHaveLength(1);
    expect((await readdir(uploadDir, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile())).toHaveLength(0);
  } finally {
    await rm(uploadDir, { recursive: true, force: true });
  }
});
