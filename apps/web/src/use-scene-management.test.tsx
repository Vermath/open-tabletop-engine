import type { MapAsset, PermissionName } from "@open-tabletop/core";
import { Children, isValidElement, type ReactElement, type ReactNode, type SetStateAction } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as api from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { resolveSceneBackground } from "./scene-manager-fields.js";
import { staleDraftPreservedMessage } from "./shared-mutation.js";
import { useSceneCreation, type DemoSceneInput } from "./use-scene-creation.js";
import { useSceneEditor } from "./use-scene-editor.js";
import { useSceneLibrary } from "./use-scene-library.js";
import { useWorkspaceRequests } from "./use-workspace-requests.js";

function clickButton(root: ReactNode, label: string) {
  let action: (() => Promise<void>) | undefined;
  function visit(children: ReactNode) {
    Children.forEach(children, (child) => {
      if (!isValidElement<{ children?: ReactNode; disabled?: boolean; onClick?: () => Promise<void> }>(child)) return;
      if (child.type === "button" && !child.props.disabled && Children.toArray(child.props.children).some((part) => typeof part === "string" && part.trim() === label)) {
        action = child.props.onClick;
      } else visit(child.props.children);
    });
  }
  visit(root);
  if (!action) throw new Error(`No enabled scene action named ${label}`);
  return action();
}

function managerFixture(permissions: PermissionName[], mode: "prep" | "manage" = "manage", sceneEditDirty = false, backgroundAssetId?: string, selectedWorldId = "world-two") {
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
  const setSceneId = vi.fn((next: SetStateAction<string>) => {
    selection.current.sceneId = typeof next === "function" ? next(selection.current.sceneId) : next;
  });
  const applySceneToSnapshot = vi.fn();
  const reportError = vi.fn();
  const onCreated = vi.fn();
  const createDemoScene = (input: DemoSceneInput) => ({ ...activeScene, ...input, id: "draft" });
  const hasPermission = (permission: PermissionName) => permissions.includes(permission);
  let creation!: ReturnType<typeof useSceneCreation>;
  let controls!: ReactElement;
  let requests!: ReturnType<typeof useWorkspaceRequests>;

  function Panels() {
    requests = useWorkspaceRequests(selection, snapshotRef, refresh);
    const shared = {
      campaignId, sceneId, selectedScene, orderedScenes: snapshot.scenes, accessibleScenes: snapshot.scenes,
      snapshotRef, refresh, hasPermission, setStatus, setSceneId
    };
    const library = useSceneLibrary({
      ...shared, workspaceMode: mode, selectedWorldId, requests,
      selectCreatedScene: vi.fn(() => true)
    });
    const editor = useSceneEditor({
      ...shared, requests, library, blankCanvasDemoOpen: true, sceneMapPreparation: { review: vi.fn() },
      createDemoScene, applySceneToSnapshot, finishSceneBackgroundChange: vi.fn(), onGridless: vi.fn()
    });
    creation = useSceneCreation({
      selectedCampaignId: campaignId, sceneId, orderedScenes: snapshot.scenes, snapshotRef,
      sceneEditDirty, canActivate: hasPermission("scene.activate"), requests, refresh, blankCanvasDemoOpen: true, createDemoScene, onCreated, setStatus
    });
    controls = (
      <>
        {mode === "prep"
          ? library.renderSceneFilters({ mode, sceneEditDirty, reportError })
          : library.renderSceneFilters({ mode, sceneEditDirty, reportError, selectScene: setSceneId, canSelectPrepScenes: hasPermission("scene.update"), assets: [] })}
        {mode === "manage" && editor.renderSceneEditor({ snapshot, activeScene, campaignMapAssets: [], annotationExpiryNow: Date.now(), reportError })}
      </>
    );
    return controls;
  }

  const html = renderToStaticMarkup(<Panels />);
  return { html, campaignId, activeScene, selectedScene, creation, setStatus, refresh, onCreated,
    click: (label: string) => clickButton(controls, label), selection, requests, setSceneId, applySceneToSnapshot, reportError };
}

describe("scene management", () => {
  afterEach(() => { vi.restoreAllMocks(); });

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
    expect(prep.html).not.toContain('aria-label="Scenes"');
    const manager = managerFixture(["scene.update"]);
    expect(manager.html).toContain("2 of 2 scenes");
    expect(manager.html).toContain('aria-label="Scenes"');
    expect(manager.html).toContain('aria-label="Edit scene Castle"');
    expect(manager.html).toContain("Selected scene is prep-only until activated");
    // Bulk actions wait for a selection. A map already chosen for players has nothing to show.
    expect(manager.html).toContain('aria-label="Select visible scenes"');
    expect(manager.html).not.toContain('aria-label="Move selected scenes"');
    expect(manager.html).not.toContain("Show to players");
    expect(manager.html).not.toContain("Activate for players on save");
    const authorized = managerFixture(["scene.update", "scene.activate"]);
    expect(authorized.html).toContain("Show to players");
    expect(authorized.html).toContain("Activate for players on save");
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

  it("keeps new scenes in prep when the creator cannot activate scenes", async () => {
    const { creation, onCreated, selectedScene } = managerFixture(["scene.create"]);
    await creation.createScene({ active: true });
    expect(onCreated).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ active: false }));
    expect(renderToStaticMarkup(creation.renderSceneCreation([], vi.fn()))).not.toContain("Activate for players");
    expect(selectedScene.active).toBe(false);
  });

  it("keeps the named confirmation when refreshing after Add Scene", async () => {
    const { creation, setStatus, refresh, campaignId } = managerFixture(["scene.create"]);
    await creation.createScene({ source: "form" });
    expect(setStatus).toHaveBeenCalledExactlyOnceWith("Scene 3 created");
    expect(refresh).toHaveBeenCalledExactlyOnceWith(campaignId, "draft", { syncStatus: false });
  });

  it("ignores a late activation after switching accounts in the same campaign", async () => {
    const manager = managerFixture(["scene.update", "scene.activate"]);
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue({ ...manager.selectedScene, active: true });
    const pending = manager.click("Show to players");
    manager.selection.current.userId = "another-gm";
    await pending;
    expect(patch).toHaveBeenCalledTimes(1);
    expect(manager.applySceneToSnapshot).not.toHaveBeenCalled();
    expect(manager.setSceneId).not.toHaveBeenCalled();
    expect(manager.setStatus).not.toHaveBeenCalled();
    expect(manager.refresh).not.toHaveBeenCalled();
    expect(manager.reportError).not.toHaveBeenCalled();
  });

  it("applies activation in the current campaign without taking back a newer scene selection", async () => {
    const manager = managerFixture(["scene.update", "scene.activate"]);
    const activated = { ...manager.selectedScene, active: true };
    vi.spyOn(api, "apiPatch").mockResolvedValue(activated);
    const pending = manager.click("Show to players");
    manager.selection.current.sceneId = manager.activeScene.id;
    await pending;
    expect(manager.applySceneToSnapshot).toHaveBeenCalledExactlyOnceWith(activated);
    expect(manager.selection.current.sceneId).toBe(manager.activeScene.id);
    expect(manager.setStatus).toHaveBeenCalledExactlyOnceWith("Castle activated");
    expect(manager.refresh).toHaveBeenCalledExactlyOnceWith(manager.campaignId, activated.id, { syncStatus: false });
  });

  it.each(["Move Up", "Move visible scenes"])("cancels %s when the workspace resets", async (button) => {
    const manager = managerFixture(["scene.update"], button === "Move Up" ? "manage" : "prep", false, undefined, "all");
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(manager.activeScene);
    const pending = manager.click(button);
    manager.requests.abortWorkspaceRequests();
    await pending;
    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch.mock.calls[0]?.[2]?.signal?.aborted).toBe(true);
    expect(manager.refresh).not.toHaveBeenCalled();
    expect(manager.setStatus).not.toHaveBeenCalled();
    expect(manager.reportError).not.toHaveBeenCalled();
  });

  it("submits one conditional move and respects a newer scene selection", async () => {
    const manager = managerFixture(["scene.update"], "manage", false, undefined, "all");
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValue(manager.selectedScene);
    const pending = manager.click("Move Up");
    manager.selection.current.sceneId = manager.activeScene.id;
    await pending;
    expect(patch).toHaveBeenCalledExactlyOnceWith(`/api/v1/scenes/${manager.selectedScene.id}`, {
      expectedUpdatedAt: manager.selectedScene.updatedAt,
      move: { direction: "up", neighborId: manager.activeScene.id, expectedNeighborUpdatedAt: manager.activeScene.updatedAt }
    }, expect.objectContaining({ signal: expect.any(AbortSignal), idempotencyKey: expect.any(String) }));
    expect(manager.setSceneId).not.toHaveBeenCalled();
    expect(manager.setStatus).toHaveBeenCalledExactlyOnceWith("Castle moved up");
    expect(manager.refresh).toHaveBeenCalledExactlyOnceWith(manager.campaignId, manager.selectedScene.id, { syncStatus: false });
  });

  it("finishes both folder moves when only the selected scene changes", async () => {
    const manager = managerFixture(["scene.update"], "prep", false, undefined, "all");
    const patch = vi.spyOn(api, "apiPatch").mockResolvedValueOnce(manager.activeScene).mockResolvedValueOnce(manager.selectedScene);
    const pending = manager.click("Move visible scenes");
    manager.selection.current.sceneId = manager.activeScene.id;
    await pending;
    expect(patch.mock.calls.map(([path]) => path)).toEqual([manager.activeScene, manager.selectedScene].map((scene) => `/api/v1/scenes/${scene.id}`));
    expect(manager.setSceneId).not.toHaveBeenCalled();
    expect(manager.setStatus).toHaveBeenCalledExactlyOnceWith("Moved 2 visible scenes to Unfiled");
    expect(manager.refresh).toHaveBeenCalledExactlyOnceWith(manager.campaignId, manager.selectedScene.id, { syncStatus: false });
  });

  it("reports and refreshes a stale write only in its originating workspace", async () => {
    const manager = managerFixture(["scene.update"]);
    vi.spyOn(api, "apiPatch").mockRejectedValue(new api.ApiError("Outdated", 409, { code: "stale_write" }, ""));
    await manager.click("Move Up");
    expect(manager.refresh).toHaveBeenCalledExactlyOnceWith(manager.campaignId, manager.selectedScene.id, { syncStatus: false });
    expect(manager.reportError).toHaveBeenCalledExactlyOnceWith(new Error(staleDraftPreservedMessage));
    const pending = manager.click("Move Up");
    manager.selection.current.campaignId = "another-table";
    await pending;
    expect(manager.refresh).toHaveBeenCalledTimes(1);
    expect(manager.reportError).toHaveBeenCalledTimes(1);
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
