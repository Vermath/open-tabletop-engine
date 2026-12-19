import type { MapAsset, PermissionName } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { resolveSceneBackground } from "./scene-manager-fields.js";
import { useSceneCreation, type DemoSceneInput } from "./use-scene-creation.js";
import { useSceneEditor } from "./use-scene-editor.js";
import { useSceneLibrary } from "./use-scene-library.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";

function managerFixture(permissions: PermissionName[], mode: "prep" | "manage" = "manage", sceneEditDirty = false, backgroundAssetId?: string) {
  const snapshot = createBlankCanvasDemoSnapshot();
  const activeScene = { ...snapshot.scenes[0]!, name: "Village", worldId: "world-one" };
  const selectedScene = { ...activeScene, id: "other", name: "Castle", worldId: "world-two", active: false, sortOrder: 7 };
  if (backgroundAssetId) selectedScene.backgroundAssetId = backgroundAssetId;
  snapshot.scenes = [activeScene, selectedScene];
  const campaignId = activeScene.campaignId;
  const sceneId = selectedScene.id;
  const snapshotRef = { current: snapshot };
  const selection = { current: { campaignId, sceneId, userId: "gm" } };
  const refresh = vi.fn(async () => snapshot);
  const setStatus = vi.fn();
  const setSceneId = vi.fn();
  const reportError = vi.fn();
  const onCreated = vi.fn();
  const createDemoScene = (input: DemoSceneInput) => ({ ...activeScene, ...input, id: "draft" });
  const hasPermission = (permission: PermissionName) => permissions.includes(permission);
  let creation!: ReturnType<typeof useSceneCreation>;

  function Panels() {
    const requests = useWorkspaceRequests(selection, snapshotRef, refresh);
    const shared = {
      campaignId, sceneId, selectedScene, orderedScenes: snapshot.scenes, accessibleScenes: snapshot.scenes,
      snapshotRef, refresh, hasPermission, setStatus, setSceneId
    };
    const library = useSceneLibrary({
      ...shared, workspaceMode: mode, selectedWorldId: "world-two", runSharedMutation: requests.runSharedMutation,
      selectCreatedScene: vi.fn(() => true)
    });
    const editor = useSceneEditor({
      ...shared, requests, library, blankCanvasDemoOpen: true, sceneMapPreparation: { review: vi.fn() },
      createDemoScene, applySceneToSnapshot: vi.fn(), finishSceneBackgroundChange: vi.fn(), onGridless: vi.fn()
    });
    creation = useSceneCreation({
      selectedCampaignId: campaignId, sceneId, orderedScenes: snapshot.scenes, snapshotRef,
      sceneEditDirty, requests, refresh, blankCanvasDemoOpen: true, createDemoScene, onCreated, setStatus
    });
    return (
      <>
        {mode === "prep"
          ? library.renderSceneFilters({ mode, sceneEditDirty, reportError })
          : library.renderSceneFilters({ mode, sceneEditDirty, reportError, selectScene: setSceneId, canSelectPrepScenes: hasPermission("scene.update"), assets: [] })}
        {mode === "manage" && editor.renderSceneEditor({ snapshot, activeScene, campaignMapAssets: [], annotationExpiryNow: Date.now(), reportError })}
      </>
    );
  }

  const html = renderToStaticMarkup(<Panels />);
  return { html, campaignId, selectedScene, creation, setStatus, refresh, onCreated };
}

describe("scene management", () => {
  it("keeps an unavailable background selected and prevents saving a silent removal", () => {
    const { html } = managerFixture(["scene.update"], "manage", false, "unavailable");
    expect(html).toMatch(/<option(?=[^>]*disabled)(?=[^>]*selected)[^>]*value="unavailable"[^>]*>Unavailable background/);
    expect(html).toContain("Choose another background or select No background.");
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });

  it("rechecks the campaign and available maps at submission while allowing an explicit empty choice", () => {
    const asset = { id: "art", campaignId: "table", mimeType: "image/webp" } as MapAsset;
    expect(resolveSceneBackground([asset], "table", "art")).toBe(asset);
    expect(resolveSceneBackground([asset], "table", "")).toBeUndefined();
    expect(() => resolveSceneBackground([], "table", "art")).toThrow("Choose another background");
    expect(() => resolveSceneBackground([asset], "other", "art")).toThrow("Choose another background");
    expect(() => resolveSceneBackground([{ ...asset, lifecycle: { status: "deleted" } }], "table", "art")).toThrow("Choose another background");
  });

  it("applies the world filter only in Prep and exposes scene tabs only in Manage", () => {
    const prep = managerFixture(["scene.update"], "prep");
    expect(prep.html).toContain("1 of 2 scenes");
    expect(prep.html).toContain('id="scene-management-tools"');
    expect(prep.html).not.toContain('aria-label="Manage scenes"');
    const manager = managerFixture(["scene.update"]);
    expect(manager.html).toContain("2 of 2 scenes");
    expect(manager.html).toContain('aria-label="Manage scenes"');
    expect(manager.html).toContain('aria-label="Edit scene Castle"');
    expect(manager.html).toContain("Selected scene is prep-only until activated");
    expect(manager.html).not.toContain("Duplicate Scene");
    expect(manager.html).not.toContain("Confirm scene delete");
  });

  it("keeps deletion and editing behind their own grants", () => {
    const reader = managerFixture(["scene.read"]);
    expect(reader.html).not.toContain('aria-label="Edit scene Castle"');
    expect(reader.html).not.toContain("Move selected scenes");
    const owner = managerFixture(["scene.create", "scene.update", "scene.delete"]);
    expect(owner.html).toContain("Duplicate Scene");
    expect(owner.html).toContain('aria-label="Confirm scene delete"');
    expect(owner.html).toMatch(/<button[^>]+danger-button[^>]+disabled/);
  });

  it("inserts a draft between its neighbors without taking the live scene away from players", async () => {
    const { creation, selectedScene, onCreated, refresh, campaignId } = managerFixture(["scene.create"], "prep");
    await creation.createScene({ insertBeforeScene: selectedScene, active: false });
    expect(onCreated).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      name: "Scene 3", active: false, sortOrder: 4, gridType: "square", visibilityMode: "fog"
    }));
    expect(refresh).toHaveBeenCalledExactlyOnceWith(campaignId, "draft", { syncStatus: false });
  });

  it("keeps the named confirmation when refreshing after Add Scene", async () => {
    const { creation, setStatus, refresh, campaignId } = managerFixture(["scene.create"]);
    await creation.createScene({ source: "form" });
    expect(setStatus).toHaveBeenCalledExactlyOnceWith("Scene 3 created");
    expect(refresh).toHaveBeenCalledExactlyOnceWith(campaignId, "draft", { syncStatus: false });
  });

  it("blocks every create path while edits remain unsaved", async () => {
    const { creation, selectedScene, onCreated, refresh, setStatus } = managerFixture(["scene.create"], "manage", true);
    await creation.createScene();
    await creation.createScene({ insertBeforeScene: selectedScene, active: false });
    expect(onCreated).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(setStatus).toHaveBeenCalledTimes(2);
    expect(setStatus).toHaveBeenCalledWith("Save or discard scene changes before creating another scene");
  });
});
