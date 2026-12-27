import { castFitsScene, parseTableSignal, type Actor, type Scene, type Token } from "@open-tabletop/core";
import { useLayoutEffect, useRef, type RefObject } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { readDevicePreference, writeDevicePreference } from "./device-preference.js";
import { boardCamera, type MapView } from "./map-camera.js";
import { afterMapPan, type MapScroll } from "./map-viewport-gestures.js";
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

/** Only an owned, friendly piece in the seat's visible projection can be a way home. */
export function playerMapHero(scene: Scene, seat: CampaignMemberInfo | undefined,
  tokens: readonly Token[], actors: ReadonlyMap<string, Actor>, selected?: Token): Token | undefined {
  if (seat?.role !== "player" || !seat.permissions.includes("token.read") || !mapPositionKey(seat, scene) || !scene.active) return;
  const owned = (token: Token) => {
    if (token.sceneId !== scene.id || token.hidden || (token.layer ?? "player") !== "player" || token.disposition !== "friendly") return false;
    const actor = token.actorId ? actors.get(token.actorId) : undefined;
    return token.ownerUserIds?.includes(seat.userId) || (actor?.campaignId === scene.campaignId && actor.ownerUserId === seat.userId);
  };
  return selected && tokens.includes(selected) && owned(selected) ? selected : tokens.find(owned);
}

/** A full Vault overview on a phone makes a hero smaller than ten pixels.
 * Keep the southern approach in frame using only this seat's visible pieces. */
export function openingVaultView(scene: Scene, seat: CampaignMemberInfo | undefined, viewport: Size, fit: Size,
  tokens: readonly Token[], actors: ReadonlyMap<string, Actor>, selected?: Token): MapView | undefined {
  if (!scene.backgroundAssetId || viewport.width > 640 || viewport.width < 160 || viewport.height < 160 ||
      (scene.metadata.demoPresentationVersion !== 1 && scene.metadata.starterAdventure !== "ember-vault")) return;
  const hero = playerMapHero(scene, seat, tokens, actors, selected);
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
  layoutRef: RefObject<{ viewport: Size; scroll: MapScroll } | null>;
  table?: TableSignals;
  seat?: CampaignMemberInfo;
  opening?: (size: Size) => MapView | undefined;
  skipTokenRecentreRef: RefObject<boolean>;
  zoom: number;
  zoomRequestRef: RefObject<number>;
  requestZoom: Parameters<typeof boardCamera>[4];
}

/** Named views, GM spotlights and private position recovery use the same board coordinates. */
export function useMapCamera({ scene, viewportRef, boardRef, layoutRef, table, seat, opening, skipTokenRecentreRef, zoom, zoomRequestRef, requestZoom }: Options) {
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
      // A bookmark records what's on screen. Private recovery needs the
      // intended point even if the current viewport is too tall to centre it.
      const personal = { ...camera, read() {
        const layout = layoutRef.current;
        if (!layout || layout.viewport.width !== viewport.clientWidth || layout.viewport.height !== viewport.clientHeight) return;
        const current = { x: viewport.scrollLeft, y: viewport.scrollTop };
        const target = afterMapPan(layout.scroll, current);
        return camera.read({ x: target.x - current.x, y: target.y - current.y });
      } };
      position.current = rememberMapPosition(key, personal, viewport, window, () =>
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

/** A first visit to a large illustrated room on a phone starts near the
 * selected piece. A saved camera (including an explicit Fit) takes priority.
 * Callers pass only the tokens in the current seat's active projection. */
export function openingSelectionView(scene: Scene, seat: CampaignMemberInfo | undefined, viewport: Size,
  fit: Size, visible: readonly Token[], selected?: Token): MapView | undefined {
  if (!seat?.active || !mapPositionKey(seat, scene) || !seat.permissions.includes("token.read") ||
      !scene.backgroundAssetId || viewport.width > 640 || viewport.height < 160 || viewport.width < 160 ||
      viewport.height < viewport.width * .55 || !selected || !visible.includes(selected) ||
      selected.sceneId !== scene.id || selected.hidden || (selected.layer ?? "player") !== "player") return;
  const scale = fit.height / scene.height;
  const size = Math.min(selected.width, selected.height) * scale;
  if (!(size > 0 && size < 22)) return;
  const zoom = Math.min(5, Math.max(1, Math.round(Math.min(40, viewport.height / 7) / size * 4) / 4));
  if (zoom <= 1) return;
  return { at: { x: selected.x + selected.width / 2, y: selected.y + selected.height / 2 }, zoom };
}

/** A deliberate tap on turn order can bring a small battlefield close.
 * Keep the current piece and the chosen combatant together, even when
 * they stand at opposite ends of the room. Never read hidden locations. */
export function combatantView(scene: Scene, visible: readonly Token[], id: string, current: ReadonlySet<string>,
  room: Size, fit: Size): MapView | undefined {
  const allowed = (token: Token) => token.sceneId === scene.id && !token.hidden && (token.layer ?? "player") === "player";
  const target = visible.find((token) => token.id === id && allowed(token));
  if (!target || room.width < 64 || room.height < 64 || (room.width > 640 && room.height > 320)) return;
  const active = visible.find((token) => current.has(token.id) && allowed(token)) ?? target;
  const left = Math.min(active.x, target.x);
  const top = Math.min(active.y, target.y);
  const right = Math.max(active.x + active.width, target.x + target.width);
  const bottom = Math.max(active.y + active.height, target.y + target.height);
  const scale = fit.height / scene.height;
  if (!(scale > 0)) return;
  const detail = 44 / Math.max(1, Math.min(active.width, target.width, active.height, target.height));
  const width = (room.width - 40) / Math.max(1, right - left);
  const height = (room.height - 40) / Math.max(1, bottom - top);
  const zoom = Math.max(1, Math.floor(Math.min(detail, width, height) / scale * 4) / 4);
  return { at: { x: (left + right) / 2, y: (top + bottom) / 2 }, zoom };
}
