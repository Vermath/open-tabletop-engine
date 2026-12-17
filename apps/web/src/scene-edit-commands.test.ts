import type { Scene } from "@open-tabletop/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { sceneEditCommands } from "./scene-edit-commands.js";

const original = "2026-07-17T12:00:00.000Z";
const updated = "2026-07-17T12:00:01.000Z";

function sceneFixture(edit = true) {
  const snapshot = createBlankCanvasDemoSnapshot(original);
  const scene = snapshot.scenes[0]!;
  const newer = { ...scene, updatedAt: updated };
  const post = vi.spyOn(api, "apiPost").mockResolvedValue(newer);
  const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(newer);
  const remove = vi.spyOn(api, "apiDelete").mockResolvedValue(newer);
  const applySceneToSnapshot = vi.fn();
  const refresh = vi.fn(async () => snapshot);
  const commands = sceneEditCommands({
    campaignId: scene.campaignId, selectedScene: scene, snapshotRef: { current: snapshot },
    runSharedMutation: (task) => task(), refresh, hasPermission: (permission) => edit && permission === "scene.update",
    applySceneToSnapshot, setQuietStatus: vi.fn(), setStatus: vi.fn(), reportError: vi.fn()
  });
  return { scene, snapshot, newer, post, patch, remove, refresh, applySceneToSnapshot, commands };
}

afterEach(() => vi.restoreAllMocks());

describe("scene object commands", () => {
  it("places distinct barriers at map-relative coordinates and preserves each barrier's initial behavior", async () => {
    const { commands, post, applySceneToSnapshot } = sceneFixture();
    await commands.addWall();
    await commands.addTerrainWall();
    await commands.addDoor();
    await commands.addWindow();
    expect(post.mock.calls.map((call) => call[1])).toEqual([
      { x1: 300, x2: 900, y1: 224, y2: 224, blocksVision: true, expectedUpdatedAt: original },
      { x1: 336, x2: 864, y1: 336, y2: 336, blocksVision: true, blocksMovement: false, kind: "terrain", expectedUpdatedAt: original },
      { x1: 504, x2: 696, y1: 272, y2: 272, kind: "door", open: false, expectedUpdatedAt: original },
      { x1: 504, x2: 696, y1: 400, y2: 400, kind: "window", open: false, expectedUpdatedAt: original }
    ]);
    expect(applySceneToSnapshot).toHaveBeenCalledTimes(4);
  });

  it("uses stable retry keys for identical edits and changes them when the revision changes", async () => {
    const { commands, post, snapshot, newer } = sceneFixture();
    await commands.addLight();
    await commands.addLight();
    snapshot.scenes = [newer];
    await commands.addLight();
    const keys = post.mock.calls.map((call) => call[2]?.idempotencyKey);
    expect(keys[0]).toMatch(/^shared:scene:light:add:/);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(post.mock.calls[2]?.[1]).toMatchObject({ expectedUpdatedAt: updated, x: 600, y: 400, brightRadius: 80, dimRadius: 210 });
  });

  it("chains batch edits against the previous response before the snapshot catches up", async () => {
    const { scene, commands, patch, remove } = sceneFixture();
    const response = await commands.patchSceneChildMutation(scene, "/path/first", { color: "blue" }, "color");
    await commands.deleteSceneChildMutation(response, "/path/second?group=1", "delete");
    expect(patch.mock.calls[0]?.[1]).toEqual({ color: "blue", expectedUpdatedAt: original });
    expect(remove.mock.calls[0]?.[0]).toBe("/path/second?group=1&expectedUpdatedAt=" + encodeURIComponent(updated));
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
