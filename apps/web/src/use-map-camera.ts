import { castFitsScene, parseTableSignal, type Actor, type Scene, type Token } from "@open-tabletop/core";
import { useLayoutEffect, useRef, type RefObject } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { readDevicePreference, writeDevicePreference } from "./device-preference.js";
import { boardCamera, type MapView } from "./map-camera.js";
import { devicePreferenceKeyForSeat } from "./table-seat.js";
import type { TableSignals } from "./table-signals.js";

type MapIdentity = Pick<Scene, "id" | "campaignId" | "createdAt" | "backgroundAssetId" | "width" | "height">;
type Camera = ReturnType<typeof boardCamera>;
type Size = { width: number; height: number };

export function mapPositionKey(seat: CampaignMemberInfo | undefined, scene: MapIdentity) {
  if (seat?.campaignId !== scene.campaignId || !seat.permissions.includes("scene.read")) return;
  return devicePreferenceKeyForSeat("camera", seat, scene.id, scene.createdAt,
    scene.backgroundAssetId ?? "", String(scene.width), String(scene.height));
}

/** A full Vault overview on a phone makes a hero smaller than ten pixels.
 * Keep the southern approach in frame using only this seat's visible pieces. */
export function openingVaultView(scene: Scene, seat: CampaignMemberInfo | undefined, viewport: Size, fit: Size,
  tokens: readonly Token[], actors: ReadonlyMap<string, Actor>, selected?: Token): MapView | undefined {
  if (seat?.role !== "player" || !seat.permissions.includes("token.read") || !mapPositionKey(seat, scene) ||
      !scene.active || !scene.backgroundAssetId || viewport.width > 640 || viewport.width < 160 || viewport.height < 160 ||
      (scene.metadata.demoPresentationVersion !== 1 && scene.metadata.starterAdventure !== "ember-vault")) return;
  const owned = (token: Token) => {
    if (token.sceneId !== scene.id || token.hidden || (token.layer ?? "player") !== "player" || token.disposition !== "friendly") return false;
    const actor = token.actorId ? actors.get(token.actorId) : undefined;
    return token.ownerUserIds?.includes(seat.userId) || (actor?.campaignId === scene.campaignId && actor.ownerUserId === seat.userId);
  };
  const hero = selected && tokens.includes(selected) && owned(selected) ? selected : tokens.find(owned);
  if (!hero) return;
  const scale = fit.height / scene.height;
  const size = hero.height * scale;
  if (!(size > 0 && size < 20)) return;
  // Show about seven rows, keeping the whole piece clear of edge controls.
  const zoom = Math.min(4, Math.round(Math.min(40, viewport.height / 7.5) / size * 4) / 4);
  if (zoom <= 1) return;
  const x = hero.x + hero.width / 2;
  const y = hero.y + hero.height / 2;
  const approach = y > scene.height * .7 ? Math.min(hero.height * 2, viewport.height * .25 / (scale * zoom)) : 0;
  return { at: { x, y: y - approach }, zoom };
}

/** Only the point and magnification travel between visits. A saved view never moves a piece. */
export function rememberMapPosition(key: string, camera: Camera, viewport: HTMLElement, clock: Window, opening?: () => MapView | undefined) {
  const valid = (value: unknown): value is MapView => {
    const view = value as MapView | null;
    const cast = parseTableSignal({ kind: "spotlight", sceneId: camera.scene.id, at: view?.at, zoom: view?.zoom });
    return cast?.kind === "spotlight" && castFitsScene(cast, camera.scene);
  };
  const view = readDevicePreference(key, valid) ?? opening?.();
  const restored = view && camera.show(view);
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
  opening?: (size: Size) => MapView | undefined;
  skipTokenRecentreRef: RefObject<boolean>;
  zoom: number;
  zoomRequestRef: RefObject<number>;
  requestZoom: Parameters<typeof boardCamera>[4];
}

/** Named views, GM spotlights and private position recovery use the same board coordinates. */
export function useMapCamera({ scene, viewportRef, boardRef, table, seat, opening, skipTokenRecentreRef, zoom, zoomRequestRef, requestZoom }: Options) {
  const position = useRef<ReturnType<typeof rememberMapPosition> | undefined>(undefined);
  const openingRef = useRef(opening);
  openingRef.current = opening;
  const key = mapPositionKey(seat, scene);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const board = boardRef.current;
    if (!viewport || !board || (!table && !key)) return;
    const camera = boardCamera(scene, viewport, board, () => zoomRequestRef.current, requestZoom);
    const detach = table?.camera.attach(camera);
    // On a small screen the inspector can hide the map at first render.
    // Wait for a visible viewport once, never reframe on later resizes.
    let observer: ResizeObserver | undefined;
    const restore = () => {
      const size = { width: viewport.clientWidth, height: viewport.clientHeight };
      if (!key || !size.width || !size.height) return;
      observer?.disconnect();
      position.current = rememberMapPosition(key, camera, viewport, window, () =>
        zoomRequestRef.current === 1 ? openingRef.current?.(size) : undefined);
      if (position.current.restored) skipTokenRecentreRef.current = true;
    };
    if (key && (!viewport.clientWidth || !viewport.clientHeight)) {
      observer = new ResizeObserver(restore);
      observer.observe(viewport);
    } else restore();
    return () => {
      observer?.disconnect();
      position.current?.close();
      position.current = undefined;
      detach?.();
    };
  }, [key, table, scene.id, scene.width, scene.height, scene.backgroundAssetId]);

  const last = useRef({ zoom, key });
  useLayoutEffect(() => {
    if (last.current.key === key && last.current.zoom !== zoom) position.current?.moved();
    last.current = { key, zoom };
  }, [key, zoom]);
}
