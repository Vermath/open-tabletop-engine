import type { TableDisplayBoard, TableDisplayResponse } from "@open-tabletop/api-contracts";
import { sceneGridSize, type Scene } from "@open-tabletop/core";

export interface DisplaySize { width: number; height: number }
export interface DisplayViewport extends DisplaySize { fullscreen: boolean }
export interface DisplayView {
  /** Fractions of scene width and height. */
  x: number;
  y: number;
  /** Relative to fit. Physical scale is independent of the window size. */
  zoom: number | "inch";
  pixelsPerInch: number;
  ruler: boolean;
  turns: boolean;
  reduceMotion: boolean;
  curtain: boolean;
}
export const displayReady = "otte:table-display:ready";
export const calibrationKey = "otte:tableDisplayPixelsPerInch";
export const minimumPpi = 8;
export const maximumPpi = 300;
export const maximumZoom = 12;
export const fitDisplay = { x: 0.5, y: 0.5, zoom: 1, ruler: false } as const;

export function initialDisplayView(): DisplayView {
  let pixelsPerInch = 96;
  try {
    const value = Number(window.localStorage.getItem(calibrationKey));
    if (value >= minimumPpi && value <= maximumPpi) pixelsPerInch = value;
  } catch { /* Calibration also works without browser storage. */ }
  return { ...fitDisplay, pixelsPerInch, turns: true, reduceMotion: false, curtain: false };
}

export type DisplayState =
  | { status: "live"; board: TableDisplayBoard }
  | { status: "waiting" | "loading" | "offline" | "closed"; board?: undefined };
export type DisplayMessage = { type: "state"; state: DisplayState } | { type: "view"; view: DisplayView };
export type DisplayReport = { type: "viewport"; size: DisplayViewport } | { type: "closed" };

/** The active board and its server-computed vision must arrive together. */
export function tableDisplayState(response: TableDisplayResponse, campaignId: string): DisplayState {
  if (response.readOnly !== true || response.campaignId !== campaignId) return { status: "offline" };
  const { board } = response;
  if (board === undefined) return { status: "waiting" };
  if (!board?.scene?.active || board.scene.campaignId !== campaignId || board.vision?.sceneId !== board.scene.id ||
    board.vision.userId !== "table-display" || typeof board.vision.fogActive !== "boolean" || !Array.isArray(board.vision.polygons) ||
    !Array.isArray(board.tokens) || !Array.isArray(board.assets) ||
    board.tokens.some((token) => token.sceneId !== board.scene.id || token.hidden || token.layer === "gm") ||
    board.assets.some((asset) => asset.campaignId !== campaignId)) return { status: "offline" };
  return { status: "live", board };
}

/** CSS pixels, not device pixels. The ruler accounts for OS scaling and browser zoom. */
export function displayFrame(
  scene: Pick<Scene, "gridType" | "gridSize" | "width" | "height">,
  viewport: DisplaySize,
  view: DisplayView,
) {
  const fit = Math.min(viewport.width / scene.width, viewport.height / scene.height);
  const scale = view.zoom === "inch" && scene.gridType !== "gridless"
    ? view.pixelsPerInch / sceneGridSize(scene) : fit * (view.zoom === "inch" ? 1 : view.zoom);
  const width = scene.width * scale;
  const height = scene.height * scale;
  const visibleWidth = Math.min(1, viewport.width / width);
  const visibleHeight = Math.min(1, viewport.height / height);
  const left = Math.min(1 - visibleWidth, Math.max(0, view.x - visibleWidth / 2));
  const top = Math.min(1 - visibleHeight, Math.max(0, view.y - visibleHeight / 2));
  return { width, height, left, top, visibleWidth, visibleHeight, zoom: scale / fit };
}

/** A new scene gets the full frame, unless physical miniatures need a consistent scale. */
export function viewForScene(view: DisplayView, scene: Scene): DisplayView {
  const keepScale = view.zoom === "inch" && scene.gridType !== "gridless";
  return { ...view, ...fitDisplay, zoom: keepScale ? "inch" : 1 };
}

export function zoomDisplay(view: DisplayView, factor: number): DisplayView {
  const zoom = Math.min(maximumZoom, Math.max(1, factor));
  return { ...view, ...(zoom === 1 ? fitDisplay : { zoom, ruler: false }) };
}
