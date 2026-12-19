import type { MapAsset, Token } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiPatch, apiUploadAsset } from "./api.js";
import { createBlankCanvasDemoSnapshot } from "./blank-canvas-demo.js";
import { useTableAssets } from "./use-table-assets.js";
import { useWorkspaceRequests, type RefreshWorkspace, type WorkspaceRequests } from "./use-workspace-requests.js";

vi.mock("./api.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./api.js")>(),
  apiUploadAsset: vi.fn(), apiPatch: vi.fn(), apiGet: vi.fn(), apiPost: vi.fn(),
  assetBlobUrl: (asset: MapAsset) => asset.url, baseUrl: ""
}));

function table(demo = true) {
  const snapshotRef = { current: createBlankCanvasDemoSnapshot() };
  const scene = snapshotRef.current.scenes[0]!;
  const selectedToken = { id: "tok_drum", sceneId: scene.id, name: "Drum", updatedAt: scene.updatedAt } as Token;
  snapshotRef.current.tokens = [selectedToken];
  const current = { campaignId: scene.campaignId, sceneId: scene.id, userId: "gm" };
  const refresh = vi.fn<RefreshWorkspace>(async () => snapshotRef.current);
  const applyTokensToSnapshot = vi.fn();
  const finishSceneBackgroundChange = vi.fn();
  const setSceneId = vi.fn();
  const setStatus = vi.fn();
  const review = vi.fn(async () => "keep-canvas" as const);
  const localUrls = new Set<string>();
  let assets!: ReturnType<typeof useTableAssets>;
  let requests!: WorkspaceRequests;
  function Probe() {
    const realtimeSelectionRef = { current };
    requests = useWorkspaceRequests(realtimeSelectionRef, snapshotRef, refresh);
    assets = useTableAssets({
      campaignId: scene.campaignId, sceneId: scene.id, currentUserId: "gm", selectedScene: scene,
      selectedToken, active: true, requests, refresh, snapshotRef, realtimeSelectionRef,
      setSnapshot(next) { snapshotRef.current = typeof next === "function" ? next(snapshotRef.current) : next; },
      blankCanvasDemoOpen: demo, localUrls, nextBlankCanvasDemoId: () => "asset_drum",
      createDemoScene: () => scene, hasPermission: () => true, currentSceneForMutation: (value) => value,
      finishSceneBackgroundChange, setSceneId, setStatus, setCanvasAssetId: vi.fn(),
      sceneMapPreparation: { review }, applyTokensToSnapshot
    });
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { assets, requests, current, refresh, applyTokensToSnapshot, finishSceneBackgroundChange, setSceneId, setStatus, review, localUrls, snapshotRef };
}

const image = new File(["sample"], "drum.png", { type: "image/png" });
const decode = vi.fn();
beforeEach(() => {
  vi.stubGlobal("window", { crypto: { randomUUID: () => "attempt-1" } });
  vi.stubGlobal("Image", class { decode = decode; naturalWidth = 50; naturalHeight = 60; });
  decode.mockResolvedValue(undefined);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:drum");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("asset operations", () => {
  it("keeps the result of an edit or archive visible after refreshing the library", async () => {
    const { assets, current, refresh, setStatus } = table(false);
    const asset = { id: "drum", name: "Drum", updatedAt: "2026-12-19T00:00:00.000Z" } as MapAsset;
    vi.mocked(apiPatch).mockResolvedValue(asset);
    await assets.library.onUpdateAssetMetadata(asset, { name: "Drum", folder: "Music", tags: "" });
    expect(setStatus).toHaveBeenLastCalledWith("Asset metadata updated");
    await assets.library.onUpdateAssetLifecycle(asset, "archived");
    expect(setStatus).toHaveBeenLastCalledWith("Asset lifecycle updated");
    const quiet = [current.campaignId, current.sceneId, { syncStatus: false }];
    expect(refresh.mock.calls).toEqual([quiet, quiet]);
  });

  it("changes a local portrait with a single object URL and no server requests", async () => {
    const state = table();
    await state.assets.uploadSelectedTokenImage(image);
    expect(state.applyTokensToSnapshot).toHaveBeenCalledWith([expect.objectContaining({ id: "tok_drum", imageAssetId: "asset_drum" })]);
    expect(state.snapshotRef.current.assets).toContainEqual(expect.objectContaining({ folder: "tokens", url: "blob:drum", image: { width: 50, height: 60 } }));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(state.localUrls.has("blob:drum")).toBe(true);
    expect(state.refresh).not.toHaveBeenCalled();
    expect(apiUploadAsset).not.toHaveBeenCalled();
    expect(apiPatch).not.toHaveBeenCalled();
  });

  it("revokes unreadable images and abandoned previews without touching the next table", async () => {
    const state = table();
    decode.mockRejectedValueOnce(new Error("bad bytes"));
    await state.assets.uploadMap(image);
    expect(state.setStatus).toHaveBeenLastCalledWith(expect.stringContaining("could not be opened"));
    const pending = state.assets.uploadMap(image);
    state.requests.abortWorkspaceRequests();
    state.current.campaignId = "other";
    await pending;
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(state.snapshotRef.current.assets).toHaveLength(0);
    expect(state.finishSceneBackgroundChange).not.toHaveBeenCalled();
    expect(state.localUrls.size).toBe(0);
  });

  it("keeps preparation review and calibration on the local map path without a refresh", async () => {
    const state = table();
    await state.assets.uploadMap(image);
    expect(state.review).toHaveBeenCalledOnce();
    expect(state.finishSceneBackgroundChange).toHaveBeenCalledWith(
      expect.objectContaining({ backgroundAssetId: "asset_drum" }), image.name, { selected: true }
    );
    expect(state.refresh).not.toHaveBeenCalled();
    expect(apiUploadAsset).not.toHaveBeenCalled();
  });

  it("does not decode library documents as images", async () => {
    const state = table();
    await state.assets.library.onUploadAsset(new File(["data"], "note.pdf", { type: "application/pdf" }), false);
    expect(decode).not.toHaveBeenCalled();
    expect(state.snapshotRef.current.assets[0]?.mimeType).toBe("application/pdf");
  });

  it("preserves the active scene if the GM moved on during an upload", async () => {
    const state = table(false);
    const asset = { id: "asset_drum", name: "Drum" } as MapAsset;
    vi.mocked(apiUploadAsset).mockResolvedValue({ asset });
    const pending = state.assets.uploadAssetToLibrary(image, false);
    state.current.sceneId = "next";
    await expect(pending).resolves.toBe(asset);
    expect(state.refresh).toHaveBeenCalledWith(state.current.campaignId, "next", { syncStatus: false });
    expect(state.setSceneId).not.toHaveBeenCalled();
  });

  it("can immediately render uploaded art when token events supersede the library refresh", async () => {
    const state = table(false);
    const asset = { id: "new-art", name: image.name, mimeType: image.type } as MapAsset;
    vi.mocked(apiUploadAsset).mockResolvedValue({ asset });
    await state.assets.uploadAssetToLibrary(image, false);
    expect(state.snapshotRef.current.assets).toEqual([asset]);
    const loaded = { ...asset, deliveryUrl: "blob:signed" };
    state.snapshotRef.current.assets = [loaded];
    await state.assets.uploadAssetToLibrary(image, false);
    expect(state.snapshotRef.current.assets).toEqual([loaded]);
  });

  it("reports accepted bytes if the subsequent refresh fails", async () => {
    const state = table(false);
    vi.mocked(apiUploadAsset).mockResolvedValue({ asset: { id: "stored", name: image.name } as MapAsset });
    state.refresh.mockRejectedValueOnce(new Error("offline"));
    await state.assets.library.onUploadAsset(image, false);
    expect(state.setStatus).toHaveBeenLastCalledWith("Saved drum.png to Assets. offline");
    expect(apiUploadAsset).toHaveBeenCalledOnce();
  });
});
