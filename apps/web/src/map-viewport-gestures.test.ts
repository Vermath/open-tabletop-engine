import { describe, expect, it, vi } from "vitest";
import { afterMapPan, anchorScrollDelta, createMapTouches, exceedsPanThreshold, scrollKeepingViewCentre, pinchZoom, pointerDistance, pointerMidpoint, wheelEventZoomsMap, wheelZoomFactor, zoomAnchorAt } from "./map-viewport-gestures.js";

describe("wheel zoom", () => {
  it("zooms in when scrolling up and out when scrolling down, symmetrically", () => {
    const zoomIn = wheelZoomFactor(-100);
    const zoomOut = wheelZoomFactor(100);
    expect(zoomIn).toBeGreaterThan(1);
    expect(zoomOut).toBeLessThan(1);
    expect(zoomIn * zoomOut).toBeCloseTo(1, 10);
  });

  it("limits a single event to a 25% change and ignores empty or invalid deltas", () => {
    expect(wheelZoomFactor(-100_000)).toBe(1.25);
    expect(wheelZoomFactor(100_000)).toBe(0.8);
    expect(wheelZoomFactor(0)).toBe(1);
    expect(wheelZoomFactor(Number.NaN)).toBe(1);
  });

  it("treats line and page deltas as larger steps than pixel deltas", () => {
    expect(wheelZoomFactor(-3, 1)).toBeCloseTo(wheelZoomFactor(-48, 0), 10);
    expect(wheelZoomFactor(-1, 2)).toBe(1.25);
  });

  it("zooms on vertical wheel and pinch, but leaves sideways scrolling to the viewport", () => {
    const base = { deltaX: 0, deltaY: -100, shiftKey: false, ctrlKey: false, metaKey: false };
    expect(wheelEventZoomsMap(base)).toBe(true);
    expect(wheelEventZoomsMap({ ...base, shiftKey: true })).toBe(false);
    expect(wheelEventZoomsMap({ ...base, deltaX: 240, deltaY: 10 })).toBe(false);
    expect(wheelEventZoomsMap({ ...base, deltaX: 240, deltaY: 10, ctrlKey: true })).toBe(true);
    expect(wheelEventZoomsMap({ ...base, shiftKey: true, metaKey: true })).toBe(true);
  });
});

describe("zoom anchoring", () => {
  it("records the board fraction under the pointer, clamped to the board", () => {
    const board = { left: 100, top: 50, width: 800, height: 400 };
    expect(zoomAnchorAt(board, 300, 150)).toEqual({ u: 0.25, v: 0.25, clientX: 300, clientY: 150 });
    expect(zoomAnchorAt(board, 0, 9_999)).toMatchObject({ u: 0, v: 1 });
    expect(zoomAnchorAt({ ...board, width: 0, height: 0 }, 300, 150)).toMatchObject({ u: 0.5, v: 0.5 });
  });

  it("scrolls so the anchored point returns to the pointer after the board doubles in size", () => {
    const anchor = zoomAnchorAt({ left: 100, top: 50, width: 800, height: 400 }, 300, 150);
    // The board grew from its top-left corner; the anchored point is now further right and down.
    const delta = anchorScrollDelta({ left: 100, top: 50, width: 1600, height: 800 }, anchor);
    expect(delta).toEqual({ x: 200, y: 100 });
    // After scrolling by that delta the board has moved left/up by the same amount.
    expect(anchorScrollDelta({ left: 100 - delta.x, top: 50 - delta.y, width: 1600, height: 800 }, anchor)).toEqual({ x: 0, y: 0 });
  });

  it("keeps the centre of the view fixed when the toolbar doubles the zoom", () => {
    const viewport = { width: 800, height: 600 };
    // A 1000x800 board at offset 10,10 scrolled so its centre (510,410) is mid-view.
    const next = scrollKeepingViewCentre({ left: 10, top: 10, width: 1000, height: 800 }, { left: 10, top: 10, width: 2000, height: 1600 }, { x: 110, y: 110 }, viewport);
    expect(next).toEqual({ x: 610, y: 510 }); // the doubled board's centre (1010,810) is mid-view again
    expect(scrollKeepingViewCentre({ left: 0, top: 0, width: 0, height: 0 }, { left: 0, top: 0, width: 500, height: 500 }, { x: 5, y: 6 }, viewport)).toEqual({ x: 5, y: 6 });
  });

  it("keeps the same map point at the centre when a landscape viewport rotates to portrait", () => {
    const before = { left: 12, top: 12, width: 1800, height: 1350 };
    const after = { left: 12, top: 12, width: 1440, height: 1080 };
    const landscape = { width: 880, height: 620 };
    const portrait = { width: 620, height: 880 };
    const scroll = { x: 742, y: 377 };
    const rotated = scrollKeepingViewCentre(before, after, scroll, landscape, portrait);
    expect(rotated).toEqual({ x: 638, y: 112 });
    expect(scrollKeepingViewCentre(after, before, rotated, portrait, landscape)).toEqual(scroll);
  });

  it("needs no scroll when nothing changed", () => {
    const board = { left: 12, top: 34, width: 640, height: 480 };
    expect(anchorScrollDelta(board, zoomAnchorAt(board, 200, 200))).toEqual({ x: 0, y: 0 });
  });

  it("keeps a clamped focus view through scroll events without undoing a deliberate pan", () => {
    const split = { width: 374, height: 253 };
    const focus = { width: 374, height: 824 };
    const small = { left: 12, top: 12, width: 916, height: 687 };
    const large = { left: 12, top: 18, width: 1050, height: 788 };
    const initial = { x: 267, y: 395 };
    const target = scrollKeepingViewCentre(small, large, initial, split, focus);
    expect(target.y).toBeGreaterThan(0);
    // In focus the entire board fits vertically, so scrolling down is impossible.
    const applied = { x: Math.round(target.x), y: 0 };
    const unchanged = afterMapPan({ target, applied }, applied);
    expect(scrollKeepingViewCentre(large, small, unchanged, focus, split)).toEqual(initial);
    const moved = afterMapPan({ target, applied }, { x: 93, y: 0 });
    expect(moved).toEqual({ x: 93, y: target.y });
    expect(scrollKeepingViewCentre(large, small, moved, focus, split).y).toBe(initial.y);
    expect(afterMapPan({ target, applied }, { x: 93, y: 75 })).toEqual({ x: 93, y: 75 });
  });
});

describe("touch gestures", () => {
  it("measures the distance and midpoint between two pointers", () => {
    expect(pointerDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(pointerMidpoint({ x: 0, y: 10 }, { x: 20, y: 30 })).toEqual({ x: 10, y: 20 });
  });

  it("scales zoom by how far the fingers have spread and survives degenerate input", () => {
    expect(pinchZoom(1, 100, 250)).toBe(2.5);
    expect(pinchZoom(2, 200, 100)).toBe(1);
    expect(pinchZoom(1.5, 0, 100)).toBe(1.5);
    expect(pinchZoom(1.5, 100, 0)).toBe(1.5);
  });

  it("treats small pointer movement as a click, not a drag", () => {
    expect(exceedsPanThreshold({ x: 10, y: 10 }, { x: 12, y: 12 })).toBe(false);
    expect(exceedsPanThreshold({ x: 10, y: 10 }, { x: 16, y: 10 })).toBe(true);
  });
});

describe("touch sequence ownership", () => {
  const a = { x: 100, y: 200 }, b = { x: 200, y: 200 };
  const board = { width: 600, height: 400, left: 0, top: 0 };

  it("defers a ping and discards it when pinching", () => {
    const contacts = createMapTouches();
    const tap = { x: 800, y: 465 };
    contacts.begin(1, a);
    contacts.defer(1, tap);
    contacts.begin(2, b);
    expect(contacts.shared).toBe(true);
    expect([...contacts.ids()]).toEqual([1, 2]);
    expect(contacts.end(2, b, false)).toBeUndefined();
    expect(contacts.move(1, b)).toBe(true);
    expect(contacts.end(1, a, false)).toBeUndefined();
    expect(contacts.shared).toBe(true);
    // A new tap can immediately follow a pinch. It fires only once.
    contacts.begin(3, a);
    expect(contacts.shared).toBe(false);
    contacts.defer(3, tap);
    expect(contacts.end(3, a, false)).toEqual(tap);
    expect(contacts.end(3, a, false)).toBeUndefined();
  });

  it("drops interrupted and drifting taps, and accepts two distinct quick taps", () => {
    const contacts = createMapTouches();
    const tap = a;
    contacts.begin(1, a);
    contacts.defer(1, tap);
    contacts.move(1, b);
    expect(contacts.end(1, a, false)).toBeUndefined();
    contacts.begin(2, b);
    contacts.defer(2, tap);
    expect(contacts.end(2, b, true)).toBeUndefined();
    for (const id of [3, 4]) {
      contacts.begin(id, a);
      contacts.defer(id, tap);
      expect(contacts.end(id, { x: a.x + 5, y: a.y + 3 }, false)).toEqual(tap);
    }
  });

  it("samples the latest positions together without measuring layout on each pointer move", () => {
    const contacts = createMapTouches();
    const read = vi.fn(() => board);
    contacts.begin(1, a);
    contacts.begin(2, b);
    expect(contacts.sample(read, 1)).toBeUndefined();
    for (let i = 1; i <= 32; i++) {
      contacts.move(1, { x: 100 - i, y: 200 + i });
      contacts.move(2, { x: 200 + i, y: 200 + i });
    }
    expect(contacts.sample(read, 1)).toEqual({ zoom: 1.64, anchor: { u: .25, v: .5, clientX: 150, clientY: 232 } });
    contacts.move(2, { x: 268, y: 232 });
    expect(contacts.sample(read, 1.64)?.zoom).toBe(2);
    expect(read).toHaveBeenCalledOnce();
  });

  it("survives coincident points, a third contact and loss of window focus", () => {
    const contacts = createMapTouches();
    contacts.begin(3, a);
    contacts.begin(4, a);
    expect(contacts.shared).toBe(true);
    expect(contacts.sample(() => board, 2)).toBeUndefined();
    contacts.move(4, b);
    expect(contacts.sample(() => board, 2)).toBeUndefined();
    contacts.move(4, { x: 250, y: 200 });
    expect(contacts.sample(() => board, 2)?.zoom).toBe(3);
    contacts.begin(5, b);
    expect(contacts.sample(() => board, 3)).toBeUndefined();
    contacts.reset();
    expect([...contacts.ids()]).toEqual([]);
    expect(contacts.move(4, b)).toBe(false);
    contacts.begin(6, a);
    expect(contacts.shared).toBe(false);
  });
});
