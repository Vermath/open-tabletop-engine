import type { MapAsset, Scene } from "@open-tabletop/core";
import { Check, Map as MapIcon } from "lucide-react";
import { MapThumbnail } from "./animated-map.js";
import { t } from "./i18n.js";
import { isMapBackground } from "./map-media.js";
import { sceneGridFormSummary } from "./scene-grid-fields.js";
import "./scene-gallery.css";

export interface SceneGalleryProps {
  assets: MapAsset[];
  canSelectScenes: boolean;
  scenes: Scene[];
  selectedSceneId: string;
  selectedSceneIds: string[];
  onSelectScene: (sceneId: string) => unknown;
  onToggleSceneSelection: (sceneId: string, selected: boolean) => void;
}

/** Every map in the campaign as a picture. Choosing one opens its settings
 * beside the gallery without leaving Manage. */
export function SceneGallery(props: SceneGalleryProps) {
  if (!props.scenes.length) return <p className="empty-state compact">{t("No scenes match that.")}</p>;
  return (
    <ul className="scene-gallery" aria-label={t("Scenes")} data-selecting={props.selectedSceneIds.length ? "true" : undefined}>
      {props.scenes.map((scene) => {
        const map = props.assets.find((asset) => asset.id === scene.backgroundAssetId && isMapBackground(asset));
        const picked = props.canSelectScenes && props.selectedSceneIds.includes(scene.id);
        return (
          <li key={scene.id} data-current={scene.id === props.selectedSceneId || undefined} data-picked={picked || undefined}>
            <button className="scene-card" type="button" onClick={(event) => { void props.onSelectScene(scene.id); revealSettings(event.currentTarget); }} aria-pressed={scene.id === props.selectedSceneId}>
              <span className="scene-card-map">{map ? <MapThumbnail asset={map} lazy /> : <MapIcon size={34} aria-hidden="true" />}</span>
              {scene.active && <span className="scene-card-live">{t("Live now")}</span>}
              <span className="scene-card-label">
                <strong>{scene.name}</strong>
                <small>{[scene.folder, sceneGridFormSummary(scene.gridType, scene.width, scene.height, scene.gridSize)].filter(Boolean).join(" · ")}</small>
              </span>
            </button>
            {props.canSelectScenes && <label className="scene-card-pick">
              <input type="checkbox" checked={picked} aria-label={t("Select scene {0}", scene.name)} onChange={(event) => props.onToggleSceneSelection(scene.id, event.target.checked)} />
              <Check size={16} aria-hidden="true" />
            </label>}
          </li>
        );
      })}
    </ul>
  );
}

/** Where the settings sit under the gallery instead of beside it, go to them. */
function revealSettings(card: HTMLElement) {
  const settings = card.closest(".manage-scene-layout")?.querySelector<HTMLElement>(".manage-scene-side");
  if (settings && settings.offsetLeft <= card.offsetWidth / 2) window.requestAnimationFrame(() => settings.scrollIntoView({ block: "start" }));
}
