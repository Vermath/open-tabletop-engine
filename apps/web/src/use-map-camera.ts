import { castFitsScene, parseTableSignal, type Scene } from "@open-tabletop/core";
import { useLayoutEffect, useRef, type RefObject } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { devicePreferenceKey, readDevicePreference, writeDevicePreference } from "./device-preference.js";
import { boardCamera, type MapView } from "./map-camera.js";
import { seatStorageScope } from "./table-seat.js";
import type { TableSignals } from "./table-signals.js";

type MapIdentity = Pick<Scene, "id" | "campaignId" | "createdAt" | "backgroundAssetId" | "width" | "height">;
type Camera = ReturnType<typeof boardCamera>;

export function mapPositionKey(seat: CampaignMemberInfo | undefined, scene: MapIdentity) {
  if (!seat?.active || seat.userId !== seat.user.id || seat.campaignId !== scene.campaignId || !seat.permissions.includes("scene.read")) return;
  return devicePreferenceKey("camera", ...seatStorageScope(seat), scene.id, scene.createdAt,
    scene.backgroundAssetId ?? "", String(scene.width), String(scene.height));
}

/** Only the point and magnification travel between visits. A saved view never moves a piece. */
export function rememberMapPosition(key: string, camera: Camera, viewport: HTMLElement, clock: Window) {
  const valid = (value: unknown): value is MapView => {
    const view = value as MapView | null;
    const cast = parseTableSignal({ kind: "spotlight", sceneId: camera.scene.id, at: view?.at, zoom: view?.zoom });
    return cast?.kind === "spotlight" && castFitsScene(cast, camera.scene);
  };
  const previous = readDevicePreference(key, valid);
  const restored = previous && camera.show(previous);
  let pending: MapView | undefined;
  let timer: number | undefined;
  function flush() {
    clock.clearTimeout(timer);
    if (pending) writeDevicePreference(key, pending);
    pending = undefined;
  }
  function moved() {
    const view = camera.read();
    if (!view || !valid(view)) return;
    pending = view;
    clock.clearTimeout(timer);
    timer = clock.setTimeout(flush, 180);
  }
  const hide = () => { if (clock.document.hidden) flush(); };
  viewport.addEventListener("scroll", moved, { passive: true });
  clock.addEventListener("pagehide", flush);
  clock.document.addEventListener("visibilitychange", hide);
  return {
    restored, moved,
    close() {
      viewport.removeEventListener("scroll", moved);
      clock.removeEventListener("pagehide", flush);
      clock.document.removeEventListener("visibilitychange", hide);
      flush();
    },
  };
}

interface Options {
  scene: Scene;
  viewportRef: RefObject<HTMLElement | null>;
  boardRef: RefObject<HTMLElement | null>;
  table?: TableSignals;
  seat?: CampaignMemberInfo;
  skipTokenRecentreRef: RefObject<boolean>;
  zoom: number;
  zoomRequestRef: RefObject<number>;
  requestZoom: Parameters<typeof boardCamera>[4];
}

/** Named views, GM spotlights and private position recovery use the same board coordinates. */
export function useMapCamera({ scene, viewportRef, boardRef, table, seat, skipTokenRecentreRef, zoom, zoomRequestRef, requestZoom }: Options) {
  const position = useRef<ReturnType<typeof rememberMapPosition> | undefined>(undefined);
  const key = mapPositionKey(seat, scene);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const board = boardRef.current;
    if (!viewport || !board || (!table && !key)) return;
    const camera = boardCamera(scene, viewport, board, () => zoomRequestRef.current, requestZoom);
    const detach = table?.camera.attach(camera);
    const saved = key ? rememberMapPosition(key, camera, viewport, window) : undefined;
    if (saved?.restored) skipTokenRecentreRef.current = true;
    position.current = saved;
    return () => {
      position.current = undefined;
      detach?.();
      saved?.close();
    };
  }, [key, table, scene.id, scene.width, scene.height, scene.backgroundAssetId]);

  const last = useRef({ zoom, key });
  useLayoutEffect(() => {
    if (last.current.key === key && last.current.zoom !== zoom) position.current?.moved();
    last.current = { key, zoom };
  }, [key, zoom]);
}
