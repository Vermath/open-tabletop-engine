import type { GridType, MapAsset, PermissionName, Scene } from "@open-tabletop/core";
import { Upload } from "lucide-react";
import { sceneSizePresets, type SceneSizePreset } from "./scene-size.js";
import { isMapBackground, mapAccept } from "./map-media.js";
import { sceneGridFormSummary } from "./scene-grid-fields.js";
import { errorMessage } from "./sheet-format.js";

const missingBackgroundMessage = "Choose another background or select No background.";

export function resolveSceneBackground(assets: MapAsset[], campaignId: string, id: string) {
  if (!id) return;
  const selected = assets.find((asset) => asset.id === id && asset.campaignId === campaignId && isMapBackground(asset));
  if (!selected) throw new Error(missingBackgroundMessage);
  return selected;
}

/** Keep a missing choice selected so the browser never substitutes the first option. */
export function SceneBackgroundField({ mode, assets, value, missing, onChange }: {
  mode: "create" | "edit";
  assets: MapAsset[];
  value: string;
  missing: boolean;
  onChange(id: string): void;
}) {
  return <label className="span-full">
    <span>Background</span>
    <select aria-label={mode === "edit" ? "Edit scene background asset" : "Scene background asset"}
      name={mode === "edit" ? "sceneEditBackgroundAssetId" : undefined}
      value={value} onChange={(event) => onChange(event.target.value)}>
      {missing && <option disabled value={value}>Unavailable background</option>}
      <option value="">No background</option>
      {assets.map((asset) => (
        <option key={asset.id} value={asset.id}>
          {asset.name}{asset.video ? " · Video" : ""}
        </option>
      ))}
    </select>
    {missing && <small role="alert">{missingBackgroundMessage}</small>}
  </label>;
}

interface SceneSizePresetsProps {
  mode: "create" | "edit";
  gridType: GridType;
  gridSize: number;
  width: number;
  height: number;
  onSelect(preset: SceneSizePreset): void;
}

export function SceneSizePresets({ mode, gridType, gridSize, width, height, onSelect }: SceneSizePresetsProps) {
  return (
    <div className="scene-size-panel" aria-label={mode === "create" ? "Scene size presets" : "Edit scene size presets"}>
      <div className="scene-size-summary">
        <span>Map size</span>
        <strong>{sceneGridFormSummary(gridType, width, height, gridSize)}</strong>
      </div>
      {gridType === "square" && (
        <div className="scene-size-presets">
          {sceneSizePresets.map((preset) => (
            <button className="ghost-button" type="button" key={preset.id} onClick={() => onSelect(preset)}>
              {preset.description} {preset.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface SceneMapUploadProps {
  selectedScene?: Scene;
  hasPermission(permission: PermissionName): boolean;
  uploadMap(file: File): Promise<void>;
  setStatus(message: string): void;
}

export function SceneMapUpload({ selectedScene, hasPermission, uploadMap, setStatus }: SceneMapUploadProps) {
  return (
    <>
      <button className="ghost-button" type="button" aria-label={selectedScene ? `Upload map to ${selectedScene.name} and calibrate` : "Upload map and calibrate"} onClick={() => document.getElementById("map-upload-file")?.click()} disabled={!selectedScene || !hasPermission("scene.create") || !hasPermission("scene.update")} title={!selectedScene ? "Select a scene before uploading a map" : hasPermission("scene.create") && hasPermission("scene.update") ? `Upload a map to ${selectedScene.name}, set it as the background, and calibrate its grid` : "Requires scene.create and scene.update"}>
        <Upload size={16} /> {selectedScene ? `Upload map to ${selectedScene.name} & calibrate` : "Upload map & calibrate"}
      </button>
      <small className="map-upload-hint">Choose an image or a muted MP4 or WebM loop up to 25 MiB and 5 minutes.</small>
      <input
        key={`map-upload-file:${selectedScene?.id ?? "none"}`}
        id="map-upload-file"
        type="file"
        aria-label={selectedScene ? `Choose map file for ${selectedScene.name}` : "Choose map file for selected scene"}
        data-scene-id={selectedScene?.id}
        disabled={!selectedScene || !hasPermission("scene.create") || !hasPermission("scene.update")}
        accept={mapAccept}
        hidden
        onChange={(event) => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          if (!file) return;
          void uploadMap(file)
            .catch((error) => setStatus(`Map upload failed: ${errorMessage(error)}`))
            .finally(() => { input.value = ""; });
        }}
      />
    </>
  );
}
