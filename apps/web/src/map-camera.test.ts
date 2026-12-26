import { describe, expect, it, vi } from "vitest";
import { boardCamera, cameraLink, parseBookmarks, viewLimit } from "./map-camera.js";

const scene = { id: "s", width: 1200, height: 800, backgroundAssetId: "art" };
const view = { name: "North hall", at: { x: 400, y: 200 }, zoom: 2.5 };
function box(left: number, top: number, width: number, height: number) {
  return { clientWidth: width, clientHeight: height, getBoundingClientRect: () => ({ left, top, width, height }) } as HTMLElement;
}

describe("personal map views", () => {
  it("captures the visible centre and recalls it at a new screen size", () => {
    const move = vi.fn();
    const viewport = box(30, 60, 400, 300);
    const camera = boardCamera(scene, viewport, box(-170, 10, 1200, 800), () => 2.5, move);
    expect(camera.read()).toEqual({ at: view.at, zoom: view.zoom });
    Object.assign(viewport, box(30, 60, 800, 400));
    expect(camera.show(view)).toBe(true);
    expect(move).toHaveBeenCalledExactlyOnceWith(2.5, { clientX: 430, clientY: 260, u: 1 / 3, v: .25 });
    expect(camera.show({ ...view, at: { x: 1, y: 801 } })).toBe(false);
    Object.assign(viewport, box(0, 0, 0, 0));
    expect(camera.show(view)).toBe(false);
    expect(camera.read()).toBeUndefined();
    expect(move).toHaveBeenCalledTimes(1);
  });

  it("can save a temporarily clamped centre without shifting shared bookmarks", () => {
    const camera = boardCamera(scene, box(10, 20, 400, 860), box(-190, 50, 1200, 800), () => 2, vi.fn());
    expect(camera.read({ x: 0, y: 190 })).toEqual({ at: { x: 400, y: 590 }, zoom: 2 });
    expect(camera.read()).toEqual({ at: { x: 400, y: 400 }, zoom: 2 });
  });

  it("isolates bookmarks across accounts, servers, campaigns, scenes and replacement maps", () => {
    const link = cameraLink("host", "camp", "player");
    const key = link.storageKey(scene);
    for (const other of [cameraLink("host", "camp", "dm"), cameraLink("host2", "camp", "player"), cameraLink("host", "other", "player")]) {
      expect(other.storageKey(scene)).not.toBe(key);
    }
    for (const change of [{ id: "s2" }, { backgroundAssetId: "replacement" }, { width: 400 }]) {
      expect(link.storageKey({ ...scene, ...change })).not.toBe(key);
    }
    const camera = { scene, read: () => view, show: () => true };
    const notify = vi.fn();
    const stop = link.watch(notify);
    const remove = link.attach(camera);
    const current = { ...camera };
    const detach = link.attach(current);
    remove();
    expect(link.current()).toBe(current);
    detach();
    expect(link.current()).toBeUndefined();
    stop();
    link.attach(camera);
    expect(notify).toHaveBeenCalledTimes(3);
  });

  it("rejects corrupt or out-of-bounds records and limits retained local data", () => {
    for (const raw of [null, "{}", "{", " ".repeat(8193), "[null, 4]"]) expect(parseBookmarks(raw, scene)).toEqual([]);
    const values = [{ ...view, zoom: 7 }, { ...view, at: { x: 1201, y: 800 } }, { ...view, name: " " }, { ...view, private: true }, view];
    expect(parseBookmarks(JSON.stringify(values), scene)).toEqual([view]);
    expect(parseBookmarks(JSON.stringify(Array.from({ length: 10 }, (_, i) => ({ ...view, name: String(i) }))), scene)).toHaveLength(viewLimit);
  });
});
