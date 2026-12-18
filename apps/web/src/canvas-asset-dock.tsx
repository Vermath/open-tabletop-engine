import type { MapAsset, PermissionName, Scene } from "@open-tabletop/core";
import { Eye, MapPin, Upload } from "lucide-react";
import { useMemo, useState } from "react";
import { assetBlobUrl, assetThumbnailUrl } from "./api.js";
import { assetMatchesFolderFilter, normalizeAssetFolderPath } from "./content-import-data.js";
import { isMapBackground } from "./map-media.js";
import { isUsableImageAsset } from "./scene-canvas.js";
import { formatStorageBytes } from "./sheet-format.js";
import { setTokenDropPreview, writeTokenDropData } from "./token-drag.js";

export function useAssetPicker(assets: MapAsset[]) {
  const [canvasAssetId, setCanvasAssetId] = useState("");
  const [canvasAssetFolder, setCanvasAssetFolder] = useState("all");
  const [canvasAssetSearch, setCanvasAssetSearch] = useState("");
  const [canvasAssetPlacementCount, setCanvasAssetPlacementCount] = useState(1);
  const [canvasAssetDragging, setCanvasAssetDragging] = useState(false);
  const campaignMapAssets = useMemo(() => assets.filter(isMapBackground).sort((left, right) => left.name.localeCompare(right.name)), [assets]);
  const images = useMemo(() => campaignMapAssets.filter(isUsableImageAsset), [campaignMapAssets]);
  const canvasAssetFolderOptions = useMemo(() => [...new Set(images.map((asset) => normalizeAssetFolderPath(asset.folder)).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [images]);
  const query = canvasAssetSearch.trim().toLocaleLowerCase();
  const visibleCanvasImageAssets = useMemo(() => images
    .filter((asset) => assetMatchesFolderFilter(asset, canvasAssetFolder))
    .filter((asset) => !query || [asset.name, asset.folder ?? "", ...(asset.tags ?? [])].some((value) => value.toLocaleLowerCase().includes(query))), [images, canvasAssetFolder, query]);
  const selectedCanvasAsset = visibleCanvasImageAssets.find((asset) => asset.id === canvasAssetId);
  return {
    campaignMapAssets, selectedCanvasAsset, setCanvasAssetId, canvasAssetDragging, setCanvasAssetDragging,
    canvasAssetFolder, setCanvasAssetFolder, canvasAssetFolderOptions, visibleCanvasImageAssets,
    canvasAssetSearch, setCanvasAssetSearch, canvasAssetPlacementCount, setCanvasAssetPlacementCount,
  };
}

interface DockProps {
  picker: ReturnType<typeof useAssetPicker>;
  selectedScene?: Scene;
  hasPermission(permission: PermissionName): boolean;
  onDragStart(): void;
  onDragEnd(asset: MapAsset, clientX: number, clientY: number): Promise<void>;
  runAction(label: string, action: () => Promise<void>): Promise<void>;
  onPlace(asset: MapAsset, count: number): Promise<void>;
  onBackground(asset: MapAsset): Promise<void>;
}

export function CanvasAssetDock({ picker, selectedScene, hasPermission, onDragStart, onDragEnd, runAction, onPlace, onBackground }: DockProps) {
  const {
    selectedCanvasAsset, setCanvasAssetId, setCanvasAssetDragging, canvasAssetFolder, setCanvasAssetFolder,
    canvasAssetFolderOptions, visibleCanvasImageAssets, canvasAssetSearch, setCanvasAssetSearch,
    canvasAssetPlacementCount, setCanvasAssetPlacementCount
  } = picker;
  return (
    <section className="table-tool-panel canvas-asset-dock" aria-label="Canvas asset picker">
      <details>
        <summary>
          <Upload size={15} /> Assets
        </summary>
        <div className="canvas-asset-dock-body">
          <select aria-label="Canvas asset folder" value={canvasAssetFolder} onChange={(event) => { setCanvasAssetFolder(event.target.value); setCanvasAssetId(""); }}>
            <option value="all">All asset folders</option>
            {canvasAssetFolderOptions.map((folder) => (
              <option key={folder} value={folder}>
                {folder}
              </option>
            ))}
          </select>
          <select aria-label="Canvas asset picker" value={selectedCanvasAsset?.id ?? ""} onChange={(event) => setCanvasAssetId(event.target.value)}>
            <option value="">Select image asset</option>
            {visibleCanvasImageAssets.map((asset) => (
              <option key={asset.id} value={asset.id}>
                {asset.name}
              </option>
            ))}
          </select>
          <input aria-label="Canvas image search" value={canvasAssetSearch} placeholder="Search assets" onChange={(event) => { setCanvasAssetSearch(event.target.value); setCanvasAssetId(""); }} />
          <div className="canvas-asset-grid" role="region" aria-label="Canvas asset thumbnail grid">
            {visibleCanvasImageAssets.length === 0 ? (
              <span>No image assets in this folder</span>
            ) : (
              visibleCanvasImageAssets.map((asset) => (
                <button
                  key={asset.id}
                  className="canvas-asset-tile"
                  type="button"
                  draggable={hasPermission("token.create")}
                  aria-pressed={asset.id === selectedCanvasAsset?.id}
                  aria-label={`Select canvas asset ${asset.name}`}
                  title={hasPermission("token.create") ? "Drag asset to the scene" : "Requires token.create"}
                  onClick={() => setCanvasAssetId(asset.id)}
                  onDragStart={(event) => {
                    const imageUrl = assetThumbnailUrl(asset);
                    event.currentTarget.closest(".table-area")?.classList.add("canvas-asset-dragging");
                    setCanvasAssetDragging(true);
                    onDragStart();
                    writeTokenDropData(event.dataTransfer, { type: "asset", id: asset.id, imageAssetId: asset.id, name: asset.name, layer: "map", disposition: "neutral" });
                    setTokenDropPreview(event.dataTransfer, asset.name, imageUrl);
                  }}
                  onDragEnd={(event) => {
                    event.currentTarget.closest(".table-area")?.classList.remove("canvas-asset-dragging");
                    setCanvasAssetDragging(false);
                    void runAction(`Place ${asset.name}`, () => onDragEnd(asset, event.clientX, event.clientY));
                  }}
                >
                  <img src={assetThumbnailUrl(asset)} alt="" />
                  <span>{asset.name}</span>
                </button>
              ))
            )}
          </div>
          {selectedCanvasAsset && (
            <article className="asset-card" aria-label="Selected canvas asset preview">
              <div className="asset-thumb">
                <img src={assetBlobUrl(selectedCanvasAsset)} alt="" />
              </div>
              <div className="asset-detail">
                <strong>{selectedCanvasAsset.name}</strong>
                <span>{selectedCanvasAsset.folder ?? "No folder"} - {formatStorageBytes(selectedCanvasAsset.sizeBytes)}</span>
                <span>{selectedCanvasAsset.tags?.join(", ") || "No tags"}</span>
              </div>
            </article>
          )}
          <label className="compact-field">
            <span>Count</span>
            <input aria-label="Canvas asset placement count" type="number" min={1} max={6} value={canvasAssetPlacementCount} onChange={(event) => setCanvasAssetPlacementCount(Math.max(1, Math.min(6, Number(event.target.value) || 1)))} />
          </label>
          <button className="ghost-button" type="button" disabled={!selectedCanvasAsset || !selectedScene || !hasPermission("token.create")} onClick={() => selectedCanvasAsset && void runAction(`Place ${selectedCanvasAsset.name}`, () => onPlace(selectedCanvasAsset, canvasAssetPlacementCount))}>
            <MapPin size={16} /> Place selected canvas asset
          </button>
          <button className="ghost-button" type="button" disabled={!selectedCanvasAsset || !selectedScene || !hasPermission("scene.update")} onClick={() => selectedCanvasAsset && void runAction(`Set ${selectedCanvasAsset.name} as the scene background`, () => onBackground(selectedCanvasAsset))}>
            <Eye size={16} /> Set selected canvas background
          </button>
        </div>
      </details>
    </section>
  );
}
