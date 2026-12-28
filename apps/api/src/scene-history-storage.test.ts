import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_SCENE_WALLS, makeArchive, seedState, type Scene } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { sceneForStorage, readStoredScene } from "./scene-history-storage.js";
import { captureSceneEditSnapshot, undoSceneEdit } from "./scene-payloads.js";
import { SqliteStateStore } from "./sqlite-store.js";
import { FileStateStore } from "./store.js";

function edits(count: number, walls = MAX_SCENE_WALLS) {
  const state = seedState();
  const scene = state.scenes[0]!;
  scene.lights = [];
  scene.walls = Array.from({ length: walls }, (_, x) => ({
    id: "wall" + x, x1: x, y1: 0, x2: x, y2: 20, blocksVision: true, blocksMovement: true, kind: "wall" as const,
  }));
  for (let i = 0; i < count; i++) {
    scene.name = "Version " + i;
    if (i === 10) scene.walls[10]!.y2++;
    if (i === 15) scene.walls.splice(100, 1);
    if (i === 20) scene.walls.push({ ...scene.walls[0]!, id: "new" });
    if (i === 26) scene.metadata = { changed: true };
    captureSceneEditSnapshot(scene, "usr_demo_gm", "scene.update");
  }
  scene.name = "Latest";
  return state;
}

it.each(["sqlite", "file"])("keeps 50 undos compact in %s, through rollback and reopen", (kind) => {
  const dir = mkdtempSync(join(tmpdir(), "otte-history-"));
  const path = join(dir, "scene." + kind);
  const open = () => kind === "file" ? new FileStateStore(path) : new SqliteStateStore(path);
  let store = open();
  try {
    const state = edits(55);
    const original = state.scenes[0]!;
    const expected = JSON.parse(JSON.stringify(original.sceneEditHistory));
    store.replace(state);
    const stored = store instanceof SqliteStateStore
      ? (store.db.prepare("select data from engine_records where collection='scenes' and id=?").get(original.id) as { data: string }).data
      : JSON.stringify(JSON.parse(readFileSync(path, "utf8")).scenes[0]);
    expect(stored.length).toBeLessThan(JSON.stringify(original).length / 10);
    expect(stored).toContain("previousEditsV1");
    store.state.scenes[0]!.walls[10]!.y2 = 999;
    store.restoreDurableState();
    expect(store.state.scenes[0]!.walls[10]!.y2).toEqual(21);
    store.close();
    store = open();
    const scene = store.state.scenes[0]!;
    expect(scene.sceneEditHistory).toHaveLength(50);
    expect(JSON.stringify(scene.sceneEditHistory)).not.toContain("previousEditsV1");
    expect(JSON.parse(JSON.stringify(scene.sceneEditHistory))).toEqual(expected);
    expect(makeArchive(store.state, scene.campaignId).data.scenes[0]?.sceneEditHistory).toBeUndefined();
    for (let i = 54; i >= 5; i--) {
      undoSceneEdit(scene, scene.sceneEditHistory!.at(-1)!, [], true);
      expect(scene.name).toBe("Version " + i);
      expect(scene.walls[10]!.y2).toBe(i < 10 ? 20 : 21);
      expect(scene.walls.length).toBe(i >= 15 && i < 20 ? MAX_SCENE_WALLS - 1 : MAX_SCENE_WALLS);
      expect(Boolean(scene.metadata.changed)).toBe(i >= 26);
      scene.walls[10]!.y2 = 999; // A later live edit must not mutate earlier snapshots.
    }
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

it("converts full legacy histories on save without dropping over-budget geometry or hiding it from repair", () => {
  const scene = edits(50, 800).scenes[0]!;
  const legacy = JSON.stringify(scene);
  const loaded = readStoredScene(JSON.parse(legacy) as Scene);
  const packed = JSON.stringify(sceneForStorage(loaded));
  expect(packed.length).toBeLessThan(legacy.length / 10);
  const restored = readStoredScene(JSON.parse(packed) as Scene);
  expect(restored.sceneEditHistory?.map(({ state }) => state.walls.length)).toEqual(
    loaded.sceneEditHistory?.map(({ state }) => state.walls.length));
  expect(() => undoSceneEdit(restored, restored.sceneEditHistory!.at(-1)!, [], true)).toThrow();
  expect(restored.sceneEditHistory).toHaveLength(50);
});
