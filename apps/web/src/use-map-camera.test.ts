import { afterEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberInfo } from "./api.js";
import { mapPositionKey, rememberMapPosition } from "./use-map-camera.js";

const scene = { id: "s", campaignId: "c", createdAt: "now", width: 1200, height: 800, backgroundAssetId: "map" };
const seat = { id: "seat", userId: "player", user: { id: "player" }, campaignId: "c", active: true,
  permissions: ["scene.read"], createdAt: "yesterday", role: "player" } as CampaignMemberInfo;
const key = mapPositionKey(seat, scene)!;
const original = { zoom: 2, at: { x: 250, y: 100 } };

function setup(raw?: string) {
  const store = { getItem: vi.fn(() => raw ?? null), setItem: vi.fn() };
  vi.stubGlobal("localStorage", store);
  vi.useFakeTimers();
  const clock = Object.assign(new EventTarget(), { document: new EventTarget(), setTimeout, clearTimeout });
  const viewport = new EventTarget();
  const camera = { scene, show: vi.fn(() => true), read: vi.fn(() => original) };
  const controls = rememberMapPosition(key, camera, viewport as HTMLElement, clock as unknown as Window);
  return { store, clock, viewport, camera, controls };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("camera recovery", () => {
  it("keys saved centres to an authorized seat and specific scene art without an edit revision", () => {
    expect(key).toContain("otte:preference:camera:");
    for (const change of [{ role: "gm" as const }, { id: "other" }, { createdAt: "new" }]) {
      expect(mapPositionKey({ ...seat, ...change }, scene)).not.toBe(key);
    }
    for (const change of [{ backgroundAssetId: "replacement" }, { width: 800 }, { createdAt: "different" }]) {
      expect(mapPositionKey(seat, { ...scene, ...change })).not.toBe(key);
    }
    for (const change of [{ active: false }, { permissions: [] }, { userId: "someone" }, { campaignId: "other" }]) {
      expect(mapPositionKey({ ...seat, ...change }, scene)).toBeUndefined();
    }
    expect(mapPositionKey(undefined, scene)).toBeUndefined();
  });

  it("loads a valid camera, coalesces scroll writes and flushes the last view before leaving", () => {
    const { store, clock, viewport, camera, controls } = setup(JSON.stringify(original));
    expect(camera.show).toHaveBeenCalledWith(original);
    expect(store.setItem).not.toHaveBeenCalled();
    viewport.dispatchEvent(new Event("scroll"));
    controls.moved();
    const last = { ...original, zoom: 1.75 };
    camera.read.mockReturnValue(last);
    viewport.dispatchEvent(new Event("scroll"));
    expect(store.setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(store.setItem).toHaveBeenCalledExactlyOnceWith(key, JSON.stringify(last));
    controls.moved();
    clock.dispatchEvent(new Event("pagehide"));
    controls.close();
    viewport.dispatchEvent(new Event("scroll"));
    vi.runAllTimers();
    expect(store.setItem).toHaveBeenCalledTimes(2);
  });

  it.each(["{}", "bad", '{"zoom":0,"at":{"x":1,"y":1}}', '{"zoom":2,"at":{"x":1800,"y":1}}'])("ignores an unusable position %s", (raw) => {
    const { camera, controls, store } = setup(raw);
    controls.close();
    expect(camera.show).not.toHaveBeenCalled();
    expect(store.setItem).not.toHaveBeenCalled();
  });
});
