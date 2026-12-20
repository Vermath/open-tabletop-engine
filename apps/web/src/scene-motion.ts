import { tableStorageKey } from "./table-path.js";
import { isSceneWeather, type MapAsset, type Scene, type VisionPolygon } from "@open-tabletop/core";
import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { interfaceMotionReduced } from "./interface-presence.js";
import { watchTableVisibility } from "./page-visibility.js";
import { isVideoMap } from "./map-media.js";

export function hasAnimatedLights(scene: Pick<Scene, "lights">) {
  return scene.lights.some((light) => light.kind !== "darkness" && (light.animation === "flicker" || light.animation === "pulse"));
}

export function hasLampMotion(polygons: readonly VisionPolygon[] | undefined) {
  return Boolean(polygons?.some((polygon) => polygon.lamp && polygon.lamp.animation !== "none"));
}

export function mapHasMotion(scene: Pick<Scene, "lights" | "weather">, asset?: MapAsset) {
  return isVideoMap(asset) || isSceneWeather(scene.weather) || hasAnimatedLights(scene);
}

const motionChange = "otte:map-motion";
const temporaryChoices = new Map<string, boolean>();

function motionKey(userId: string): string {
  return tableStorageKey(`otte:pause-map-motion:${userId}`);
}

export function setMapMotionPaused(userId: string, paused: boolean): void {
  const key = motionKey(userId);
  try {
    if (paused) window.localStorage.setItem(key, "true");
    else window.localStorage.removeItem(key);
    temporaryChoices.delete(key);
  } catch {
    temporaryChoices.set(key, paused);
  }
  window.dispatchEvent(new Event(motionChange));
}

/** A personal pause never changes the campaign or overrides a reduced-motion setting. */
export function mapMotionMode(userId: string): "reduced" | "paused" | "hidden" | "playing" {
  if (interfaceMotionReduced()) return "reduced";
  if (document.hidden) return "hidden";
  const key = motionKey(userId);
  let paused = temporaryChoices.get(key);
  try { paused ??= window.localStorage.getItem(key) === "true"; } catch { /* tab-only mode */ }
  return paused ? "paused" : "playing";
}

function subscribe(listener: () => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  const preferences = new MutationObserver(listener);
  preferences.observe(document.documentElement, { attributes: true, attributeFilter: ["data-reduced-motion"] });
  media.addEventListener("change", listener);
  const unwatch = watchTableVisibility(listener);
  window.addEventListener(motionChange, listener);
  window.addEventListener("storage", listener);
  return () => {
    preferences.disconnect();
    media.removeEventListener("change", listener);
    unwatch();
    window.removeEventListener(motionChange, listener);
    window.removeEventListener("storage", listener);
  };
}

function idle() { return () => {}; }
const still = () => "paused" as const;

export function useMapMotion(userId: string, enabled = true) {
  return useSyncExternalStore(enabled ? subscribe : idle, enabled ? () => mapMotionMode(userId) : still, still);
}

/** A workspace may keep the board mounted behind a sheet or a phone tab. */
export function useBoardMotionPaused(userId: string, board: RefObject<HTMLElement | null>, enabled: boolean) {
  const mode = useMapMotion(userId, enabled);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!enabled || !board.current) return;
    if (typeof IntersectionObserver === "undefined") { setInView(true); return; }
    const observer = new IntersectionObserver(([entry]) => setInView(!!entry?.isIntersecting && entry.intersectionRatio > 0));
    observer.observe(board.current);
    return () => observer.disconnect();
  }, [board, enabled]);
  return mode !== "playing" || !inView;
}
