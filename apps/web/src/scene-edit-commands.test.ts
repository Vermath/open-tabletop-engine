import type { Scene } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { sceneEditCommands } from "./scene-edit-commands.js";
import { draw } from "./map-geometry/edit.js";
import type { LocalGeometry } from "./map-geometry/use-scene-geometry.js";

const original = "2026-07-17T12:00:00.000Z";
const updated = "2026-07-17T12:00:01.000Z";

function sceneFixture(edit = true, localGeometry?: LocalGeometry, reveal = false) {
  const snapshot = createBlankCanvasDemoSnapshot(original);
  const scene = snapshot.scenes[0]!;
  const newer = { ...scene, updatedAt: updated };
  const post = vi.spyOn(api, "apiPost").mockResolvedValue(newer);
  const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(newer);
  const remove = vi.spyOn(api, "apiDelete").mockResolvedValue(newer);
  const applySceneToSnapshot = vi.fn();
  const refresh = vi.fn(async () => snapshot);
  const commands = sceneEditCommands({
    localGeometry, campaignId: scene.campaignId, selectedScene: scene, snapshotRef: { current: snapshot },
    runSharedMutation: (task) => task(), refresh, hasPermission: (permission) => edit && (permission === "scene.update" || (reveal && permission === "token.reveal")),
    applySceneToSnapshot, setQuietStatus: vi.fn(), setStatus: vi.fn(), reportError: vi.fn()
  });
  return { scene, snapshot, newer, post, patch, remove, refresh, applySceneToSnapshot, commands };
}

afterEach(() => vi.restoreAllMocks());

describe("scene object commands", () => {
  it("stages barriers at the two chosen corners and preserves each barrier's initial behavior", () => {
    const { scene, post, applySceneToSnapshot } = sceneFixture();
    const kinds = ["wall", "terrain", "door", "window"] as const;
    const walls = kinds.map((kind) => draw(scene, scene, kind, { x: 276, y: 18 }, { x: 102, y: 488 }).geometry.walls.at(-1));
    for (const wall of walls) expect(wall).toMatchObject({ x1: 276, y1: 18, x2: 102, y2: 488 });
    expect(walls[0]).toMatchObject({ kind: "wall", blocksMovement: true, blocksVision: true });
    expect(walls[1]).toMatchObject({ kind: "terrain", blocksMovement: false, blocksVision: true });
    expect(walls[2]).toMatchObject({ kind: "door", open: false, blocksMovement: true, blocksVision: true });
    expect(walls[3]).toMatchObject({ kind: "window", open: false, blocksMovement: true, blocksVision: false });
    expect(post).not.toHaveBeenCalled();
    expect(applySceneToSnapshot).not.toHaveBeenCalled();
  });

  it("keeps Blank Canvas lock, light and delete actions local", async () => {
    const commit = vi.fn();
    const { commands, scene, patch, remove, refresh } = sceneFixture(true, { commit, undo: vi.fn() });
    const door = draw(scene, scene, "door", { x: 30, y: 50 }, { x: 60, y: 50 }).geometry.walls.at(-1)!;
    scene.walls = [{ ...door, open: true }];
    scene.lights = [{ id: "sun", x: 32, y: 45, radius: 50, color: "#ff6600" }];
    await commands.toggleScenePortal(scene.walls[0]!, true);
    expect(commit.mock.calls[0]?.[1].walls[0]).toMatchObject({ open: false, locked: true });
    commands.setSceneLightAnimation("sun", "pulse");
    expect(commit.mock.calls[1]?.[1].lights[0]).toMatchObject({ animation: "pulse" });
    await commands.deleteSceneWall(door.id);
    await commands.deleteSceneLight("sun");
    expect(commit.mock.calls[2]?.[1]).toEqual({ walls: [] });
    expect(commit.mock.calls[3]?.[1]).toEqual({ lights: [] });
    expect(patch).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("uses stable retry keys for identical edits and changes them when the revision changes", async () => {
    const { scene, commands, post, snapshot, newer } = sceneFixture();
    const add = () => commands.postSceneMutation(scene, "/lights", { x: 114, y: 180, brightRadius: 80, dimRadius: 210 }, "scene:light:add");
    await add();
    await add();
    snapshot.scenes = [newer];
    await add();
    const keys = post.mock.calls.map((call) => call[2]?.idempotencyKey);
    expect(keys[0]).toMatch(/^shared:scene:light:add:/);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(post.mock.calls[2]?.[1]).toMatchObject({ expectedUpdatedAt: updated, x: 114, y: 180, brightRadius: 80, dimRadius: 210 });
  });

  it("chains batch edits against the previous response before the snapshot catches up", async () => {
    const { scene, commands, patch, remove } = sceneFixture();
    const response = await commands.patchSceneChildMutation(scene, "/path/first", { color: "blue" }, "color");
    await commands.deleteSceneChildMutation(response, "/path/second?group=1", "delete");
    expect(patch.mock.calls[0]?.[1]).toEqual({ color: "blue", expectedUpdatedAt: original });
    expect(remove.mock.calls[0]?.[0]).toBe("/path/second?group=1&expectedUpdatedAt=" + encodeURIComponent(updated));
  });

  it("requires an explicit GM action to reveal a secret door on the original map revision", async () => {
    const secret: Scene["walls"][number] = {
      id: "door", x1: 10, x2: 20, y1: 30, y2: 30, kind: "door", open: false, concealed: true, blocksVision: true, blocksMovement: true
    };
    const delegated = sceneFixture();
    await delegated.commands.toggleScenePortal(secret, "reveal");
    expect(delegated.patch).not.toHaveBeenCalled();
    const { commands, patch, scene, snapshot, newer } = sceneFixture(true, undefined, true);
    scene.walls = [secret];
    await commands.toggleScenePortal(secret);
    await commands.toggleScenePortal(secret, true);
    await commands.toggleScenePortal({ ...secret, concealed: false }, "reveal");
    expect(patch).not.toHaveBeenCalled();
    await commands.toggleScenePortal(secret, "reveal");
    expect(patch.mock.calls[0]?.[1]).toEqual({ concealed: false, expectedUpdatedAt: original });
    snapshot.scenes = [newer];
    await commands.toggleScenePortal(secret, "reveal");
    expect(patch).toHaveBeenCalledTimes(1);
  });

  it("does not open a locked door or let a non-editor toggle a portal", async () => {
    const door: Scene["walls"][number] = {
      id: "door", x1: 10, x2: 20, y1: 30, y2: 30, kind: "door", open: false, locked: true, blocksVision: true
    };
    const reader = sceneFixture(false);
    await reader.commands.toggleScenePortal({ ...door, locked: false });
    expect(reader.patch).not.toHaveBeenCalled();
    const editor = sceneFixture();
    await editor.commands.toggleScenePortal(door);
    expect(editor.patch).not.toHaveBeenCalled();
    await editor.commands.toggleScenePortal(door, true);
    expect(editor.patch.mock.calls[0]?.[1]).toEqual({ locked: false, expectedUpdatedAt: original });
  });
});
