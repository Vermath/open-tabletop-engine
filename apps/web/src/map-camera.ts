import { castFitsScene, parseTableSignal, type MapSpotlight, type Scene } from "@open-tabletop/core";
import { zoomAnchorAt, type ViewportPoint, type ZoomAnchor } from "./map-viewport-gestures.js";
import { tableStorageKey } from "./table-path.js";

type CameraScene = Pick<Scene, "id" | "width" | "height" | "backgroundAssetId">;
export type MapView = Pick<MapSpotlight, "at" | "zoom">;
export type CameraAnchor = Pick<ZoomAnchor, "u" | "v"> & { center: true };
export interface Bookmark extends MapView { name: string }
export const viewLimit = 6;
export const viewNameLimit = 40;

interface Camera {
  scene: CameraScene;
  read(offset?: ViewportPoint): MapView | undefined;
  show(view: MapView): boolean;
}

// A map can be closed independently of the live table on smaller screens.
// Keep imperative camera changes out of the campaign and its board history.
export function cameraLink(apiBase: string, campaignId: string, userId: string) {
  let camera: Camera | undefined;
  const listeners = new Set<() => void>();
  function set(next?: Camera) {
    camera = next;
    for (const notify of listeners) notify();
  }
  return {
    watch(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    current: () => camera,
    storageKey({ id, width, height, backgroundAssetId }: CameraScene) {
      return tableStorageKey("otte:views:" + JSON.stringify([apiBase, userId, campaignId, id, width, height, backgroundAssetId]));
    },
    attach(next: Camera) {
      set(next);
      return () => { if (camera === next) set(); };
    },
  };
}

export function viewportCenter(viewport: HTMLElement) {
  const rect = viewport.getBoundingClientRect();
  return { clientX: rect.left + viewport.clientWidth / 2, clientY: rect.top + viewport.clientHeight / 2 };
}

export function boardCamera(
  { id, width, height, backgroundAssetId }: CameraScene,
  viewport: HTMLElement,
  board: HTMLElement,
  zoom: () => number,
  requestZoom: (level: number, anchor: CameraAnchor) => void,
): Camera {
  const scene = { id, width, height, backgroundAssetId };
  return {
    scene,
    read(offset) {
      if (!viewport.clientWidth || !viewport.clientHeight) return;
      const mid = viewportCenter(viewport);
      const rect = board.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const { u, v } = zoomAnchorAt(rect, mid.clientX + (offset?.x ?? 0), mid.clientY + (offset?.y ?? 0));
      return { at: { x: u * width, y: v * height }, zoom: zoom() };
    },
    show({ at, zoom }) {
      if (!viewport.clientWidth || !viewport.clientHeight || !width || !height || !Number.isFinite(zoom) || !castFitsScene({ kind: "spotlight", sceneId: id, at, zoom }, scene)) return false;
      requestZoom(zoom, { center: true, u: at.x / width, v: at.y / height });
      return true;
    },
  };
}

export function parseBookmarks(raw: string | null, scene: CameraScene): Bookmark[] {
  if (!raw || raw.length > 8192) return [];
  let decoded: unknown;
  try { decoded = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(decoded)) return [];
  const views: Bookmark[] = [];
  for (const row of decoded.slice(0, viewLimit)) {
    const name = typeof row?.name === "string" && row.name.trim();
    if (!name || name.length > viewNameLimit || views.some((entry) => entry.name === name)) continue;
    const view = parseTableSignal({ kind: "spotlight", sceneId: scene.id, at: row.at, zoom: row.zoom });
    if (view?.kind === "spotlight" && castFitsScene(view, scene)) views.push({ name, at: view.at, zoom: view.zoom });
  }
  return views;
}
