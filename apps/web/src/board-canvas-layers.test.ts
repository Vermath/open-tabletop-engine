import type { LightSource } from "@open-tabletop/core";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { animatedLightAmount, boardCaptureIncludes, canvasColorChannels, drawBoardLightGlows, mapRendererStorageKey, measureCanvasUpdate, preferredMapRenderer, withDomBoardForCapture } from "./board-canvas-layers.js";
import { lightGlow, lightGlowBlur, lightGlowStops } from "./board-canvas-geometry.js";
import { watchBoardImage } from "./board-map-image.js";
import { sceneMapImageKey } from "./scene-canvas.js";

const here = dirname(fileURLToPath(import.meta.url));
const source = (name: string) => readFileSync(resolve(here, name), "utf8");

/** A stand-in for the browser's colour parsing: valid colours are normalised, anything else is ignored. */
function colorParsingContext(normalise: (value: string) => string | undefined) {
  let current = "#000000";
  return {
    get fillStyle() { return current; },
    set fillStyle(value: string | CanvasGradient | CanvasPattern) {
      const parsed = typeof value === "string" ? normalise(value) : undefined;
      if (parsed) current = parsed;
    }
  };
}

function stubBrowser(options: { stored?: string | null; context?: unknown; storageThrows?: boolean }) {
  vi.stubGlobal("document", { createElement: () => ({ getContext: () => options.context ?? null }) });
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => {
        if (options.storageThrows) throw new Error("storage blocked");
        return key === mapRendererStorageKey ? options.stored ?? null : null;
      }
    }
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("measuring a canvas update", () => {
  function rect(left: number, width: number, height: number) {
    return { left, top: 0, width, height, bottom: height, right: left + width } as DOMRect;
  }

  function view() {
    const style = vi.fn(() => ({ borderLeftWidth: "1px", borderRightWidth: "1px" }));
    vi.stubGlobal("window", { devicePixelRatio: 1, getComputedStyle: style });
    const viewport = { getBoundingClientRect: vi.fn(() => rect(0, 600, 400)) };
    const bounds = vi.fn(() => rect(-1, 1202, 900));
    const board = { getBoundingClientRect: bounds } as unknown as HTMLElement;
    const previous = { boardWidth: 1000, rect: { left: 0, top: 0, width: 800, height: 600 } };
    return { style, viewport, bounds, board, previous };
  }

  it("uses the anchored board and viewport measurements once when a zoom needs a full draw", () => {
    const { style, viewport, bounds, board, previous } = view();
    bounds.mockReturnValue(rect(-501, 1202, 900));
    expect(measureCanvasUpdate("resize", viewport, board, 800, previous)).toMatchObject({
      boardBounds: { left: -500, width: 1200 },
      visible: { left: 500, top: 0, width: 600, height: 400 },
      stretched: undefined
    });
    expect(style).toHaveBeenCalledTimes(1);
    expect(bounds).toHaveBeenCalledTimes(1);
    expect(viewport.getBoundingClientRect).toHaveBeenCalledTimes(1);
  });

  it("stretches only a covered window within the backing scale limits and still redraws at settle", () => {
    const { viewport, bounds, board, previous } = view();
    expect(measureCanvasUpdate("resize", viewport, board, 800, previous)?.stretched)
      .toEqual({ left: 0, top: 0, width: 960, height: 720 });
    expect(measureCanvasUpdate("resize", viewport, board, 200, previous)).toMatchObject({ stretched: undefined });
    expect(measureCanvasUpdate("redraw", viewport, board, 800, previous)).toMatchObject({ stretched: undefined });
    expect(measureCanvasUpdate("scroll", viewport, board, 800, previous)).toBeUndefined();
    bounds.mockReturnValue(rect(-151, 1202, 900));
    expect(measureCanvasUpdate("scroll", viewport, board, 800, previous)?.visible.left).toBe(150);
    bounds.mockReturnValue(rect(701, 1202, 900));
    expect(measureCanvasUpdate("resize", viewport, board, 800, previous)).toBeUndefined();
  });
});

describe("canvas light falloff", () => {
  function capture() {
    const gradients: { radius: number; stops: [number, string][] }[] = [];
    const fills: [number, string][] = [];
    const context = {
      createRadialGradient(_x: number, _y: number, _start: number, _cx: number, _cy: number, radius: number) {
        const stops: [number, string][] = [];
        gradients.push({ radius, stops });
        return { addColorStop: (offset: number, color: string) => stops.push([offset, color]) };
      },
      beginPath() {}, arc() {},
      fill() { fills.push([context.globalAlpha, context.globalCompositeOperation]); },
    } as unknown as CanvasRenderingContext2D;
    return { gradients, fills, context };
  }

  it("samples a single curve for the twelve equal-radius fixture lamps and none for culled or animated bounds", () => {
    const lights = Array.from({ length: 12 }, (_, index) => ({
      id: String(index), x: 300 + (index % 4) * 1024, y: 300 + Math.floor(index / 4) * 1024,
      radius: 420, color: "#ffd27a"
    }));
    const scene = { width: 4096, height: 3072, lights };
    const drawn = { left: 0, top: 0, width: 3400, height: 3000 };
    const { gradients, context } = capture();
    const samples = vi.spyOn(Math, "hypot");
    try {
      lightGlowStops(420, lightGlowBlur.light);
      const oneCurve = samples.mock.calls.length;
      samples.mockClear();
      const offscreen = { ...lights[0]!, x: 3900, radius: 50, id: "far" };
      lightGlow(offscreen, scene, scene.width, scene.height, drawn);
      drawBoardLightGlows(context, { ...scene, lights: [...lights, offscreen] }, scene, drawn);
      expect(samples).toHaveBeenCalledTimes(oneCurve);
      expect(gradients).toHaveLength(12);
    } finally {
      samples.mockRestore();
    }
  });

  it("preserves exact stops, colours, alpha and blend order across different blurs and fractional zooms", () => {
    const first: LightSource = { id: "one", x: 120, y: 70, radius: 123.5, color: "#ff0000" };
    const scene = { width: 800, height: 600, lights: [
      first,
      { ...first, id: "two", color: "#00ff00", intensity: 0.7 },
      { ...first, id: "shade", color: "#000000", intensity: 0.3, kind: "darkness" as const },
      { ...first, id: "edge", radius: 123.501 }
    ] };
    const { gradients, fills, context } = capture();
    for (const scale of [1.25, 1.5]) {
      const bounds = { width: scene.width * scale, height: scene.height * scale };
      drawBoardLightGlows(context, scene, bounds, { ...bounds, left: 0, top: 0 });
      const expected = scene.lights.map(({ radius, color, kind }) => {
        const blur = kind === "darkness" ? lightGlowBlur.darkness : lightGlowBlur.light;
        const channels = color === "#ff0000" ? "255, 0, 0" : color === "#00ff00" ? "0, 255, 0" : "0, 0, 0";
        return {
          radius: radius * scale + blur * 2.5,
          stops: lightGlowStops(radius * scale, blur).map(({ offset, alpha }) => [offset, `rgba(${channels}, ${alpha.toFixed(4)})`])
        };
      });
      expect(gradients.splice(0)).toEqual(expected);
      expect(fills.splice(0)).toEqual([[0.18, "screen"], [0.7, "screen"], [0.3, "multiply"], [0.18, "screen"]]);
    }
  });
});

describe("map bitmap lifetime", () => {
  function map() {
    return Object.assign(new EventTarget(), {
      src: "https://media.test/map?first", complete: true, naturalWidth: 4096, naturalHeight: 3072, decode: async () => {}
    }) as unknown as HTMLImageElement;
  }

  it("only ignores renewed links for the same checksummed map, session and authorized seat", () => {
    const scene = { id: "room", campaignId: "table" };
    const seat = { id: "seat", campaignId: "table", userId: "gm", role: "owner" as const, createdAt: "1", updatedAt: "1",
      user: { id: "gm", displayName: "GM", email: "gm@example.test" }, active: true, permissions: [] };
    const asset = { id: "map", campaignId: "table", createdAt: "1", updatedAt: "1", checksum: "hash",
      name: "Vault", mimeType: "image/jpeg", sizeBytes: 123, url: "/api/v1/assets/map/blob", deliveryUrl: map().src };
    const renewed = { ...asset, deliveryUrl: "https://media.test/map?next" };
    const key = sceneMapImageKey(asset, scene, "gm", 1, seat);
    expect(sceneMapImageKey(renewed, scene, "gm", 1, seat)).toBe(key);
    expect(sceneMapImageKey(renewed, scene, "gm", 2, seat)).not.toBe(key);
    expect(sceneMapImageKey(renewed, scene, "player", 1, seat)).not.toBe(key);
    expect(sceneMapImageKey(renewed, scene, "gm", 1, { ...seat, id: "new" })).not.toBe(key);
    expect(sceneMapImageKey(renewed, scene, "gm", 1, { ...seat, updatedAt: "2" })).not.toBe(key);
    expect(sceneMapImageKey(renewed, { ...scene, campaignId: "other" }, "gm", 1, seat)).not.toBe(key);
    expect(sceneMapImageKey({ ...renewed, checksum: "new" }, scene, "gm", 1, seat)).not.toBe(key);
    expect(sceneMapImageKey({ ...renewed, updatedAt: "2" }, scene, "gm", 1, seat)).not.toBe(key);
    expect(sceneMapImageKey(asset, scene, "gm", 1)).not.toBe(sceneMapImageKey(renewed, scene, "gm", 1));
    expect(sceneMapImageKey({ ...asset, checksum: undefined }, scene, "gm", 1, seat))
      .not.toBe(sceneMapImageKey({ ...renewed, checksum: undefined }, scene, "gm", 1, seat));
  });

  it("pins once despite load, decode and renewed URLs, redrawing after a pending load", async () => {
    const bitmap = { close: vi.fn() };
    const create = vi.fn().mockResolvedValue(bitmap);
    vi.stubGlobal("createImageBitmap", create);
    const image = map(), pinned = { current: null }, redraw = vi.fn();
    const dispose = watchBoardImage(image, pinned, redraw);
    image.dispatchEvent(new Event("load"));
    await Promise.resolve();
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(pinned.current).toEqual({ bitmap });
    image.src += "-renewed";
    image.dispatchEvent(new Event("load"));
    expect(redraw).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenCalledTimes(1);
    dispose();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    expect(pinned.current).toBeNull();
  });

  it("ignores stale decodes and closes a bitmap that arrives after a map switch", async () => {
    const bitmap = { close: vi.fn() };
    const create = vi.fn().mockResolvedValue(bitmap);
    vi.stubGlobal("createImageBitmap", create);
    const image = map(), pinned = { current: null }, redraw = vi.fn();
    watchBoardImage(image, pinned, redraw)();
    await Promise.resolve();
    expect(redraw).not.toHaveBeenCalled();
    const dispose = watchBoardImage(image, pinned, redraw);
    image.dispatchEvent(new Event("load"));
    dispose();
    await Promise.resolve();
    expect(create).toHaveBeenCalledTimes(1);
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    expect(pinned.current).toBeNull();
  });
});

describe("animated lights", () => {
  it("varies flicker and pulse within the original glow radius", () => {
    expect(animatedLightAmount("none", 50, 0)).toBe(0);
    for (const style of ["flicker", "pulse"] as const) {
      const values = Array.from({ length: 300 }, (_, step) => animatedLightAmount(style, step * 11, 2));
      expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...values)).toBeLessThanOrEqual(1);
      expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.5);
    }
  });
});

describe("renderer choice", () => {
  it("is the DOM renderer where there is no document", () => {
    expect(preferredMapRenderer()).toBe("dom");
  });

  it("is the canvas renderer when the browser can draw and filter on a canvas", () => {
    stubBrowser({ context: { filter: "none" } });
    expect(preferredMapRenderer()).toBe("canvas");
  });

  it("honours the opt-out stored under the documented key", () => {
    expect(mapRendererStorageKey).toBe("otte:boardRenderer");
    stubBrowser({ stored: "dom", context: { filter: "none" } });
    expect(preferredMapRenderer()).toBe("dom");
    stubBrowser({ stored: "something-else", context: { filter: "none" } });
    expect(preferredMapRenderer()).toBe("canvas");
  });

  it("falls back to the DOM renderer without a 2D context or without canvas filters", () => {
    stubBrowser({ context: null });
    expect(preferredMapRenderer()).toBe("dom");
    stubBrowser({ context: {} });
    expect(preferredMapRenderer()).toBe("dom");
  });

  it("still chooses a renderer when storage is blocked", () => {
    stubBrowser({ storageThrows: true, context: { filter: "none" } });
    expect(preferredMapRenderer()).toBe("canvas");
  });
});

describe("light colours", () => {
  const hexOnly = (value: string) => (/^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined);

  it("reads the channels of an opaque colour", () => {
    expect(canvasColorChannels(colorParsingContext(hexOnly), "#7AD1FF")).toEqual({ red: 122, green: 209, blue: 255, alpha: 1 });
  });

  it("keeps the alpha of a translucent colour", () => {
    const context = colorParsingContext((value) => (value.startsWith("rgb") ? value : hexOnly(value)));
    expect(canvasColorChannels(context, "rgba(10, 20, 30, 0.5)")).toEqual({ red: 10, green: 20, blue: 30, alpha: 0.5 });
    expect(canvasColorChannels(context, "rgb(10, 20, 30)")).toEqual({ red: 10, green: 20, blue: 30, alpha: 1 });
  });

  it("uses the default light colour for anything the canvas does not accept", () => {
    expect(canvasColorChannels(colorParsingContext(hexOnly), "url(javascript:alert(1))")).toEqual({ red: 250, green: 204, blue: 21, alpha: 1 });
    expect(canvasColorChannels(colorParsingContext(hexOnly), "")).toEqual({ red: 250, green: 204, blue: 21, alpha: 1 });
  });
});

describe("AI board capture", () => {
  it("shows the DOM map for the capture and restores the canvas afterwards", async () => {
    const board = { dataset: {} as Record<string, string> } as unknown as HTMLElement;
    const during = await withDomBoardForCapture(board, async (filter) => {
      expect(filter).toBe(boardCaptureIncludes);
      return board.dataset.boardCapture;
    });
    expect(during).toBe("true");
    expect(board.dataset.boardCapture).toBeUndefined();
  });

  it("restores the canvas when the capture fails", async () => {
    const board = { dataset: {} as Record<string, string> } as unknown as HTMLElement;
    await expect(withDomBoardForCapture(board, async () => { throw new Error("capture failed"); })).rejects.toThrow("capture failed");
    expect(board.dataset.boardCapture).toBeUndefined();
  });

  it("leaves the renderer's canvas out of the snapshot and keeps every other node", () => {
    const node = (classes: string[]) => ({ classList: { contains: (name: string) => classes.includes(name) } }) as unknown as Node;
    expect(boardCaptureIncludes(node(["board-map-canvas"]))).toBe(false);
    expect(boardCaptureIncludes(node(["scene-map"]))).toBe(true);
    expect(boardCaptureIncludes(node(["token"]))).toBe(true);
    expect(boardCaptureIncludes({} as Node)).toBe(true);
  });

  it("is used by the board capture in the app, with the filter passed to the snapshot", () => {
    expect(source("App.tsx")).toMatch(/withDomBoardForCapture\(board, \(filter\) => toPng\(board, \{[^}]*\bfilter\b[^}]*\}\)\)/);
  });
});

describe("what stays in the DOM", () => {
  const sceneCanvas = source("scene-canvas.tsx");
  const styles = source("board-canvas-layers.css");

  it("keeps the map image, the light elements and the token buttons as elements", () => {
    expect(sceneCanvas).toContain('<img ref={mapImageRef} className="scene-map"');
    expect(sceneCanvas).toContain("className={`light-source ${light.kind ?? \"light\"}`}");
    expect(sceneCanvas).toContain("<BoardToken");
    expect(source("board-token.tsx")).toMatch(/<button\n\s+className=\{`token /);
    expect(sceneCanvas).toContain("data-map-renderer={mapRenderer}");
  });

  it("hides the replaced elements only under the canvas renderer and never during a capture", () => {
    expect(styles).toContain('.scene-board[data-map-renderer="canvas"]:not([data-board-capture="true"]) > .scene-map');
    expect(styles).toContain('.scene-board[data-map-renderer="canvas"]:not([data-board-capture="true"]) > .board-map-canvas[data-draws-lights] ~ .light-source');
    expect(styles).toContain('.scene-board[data-board-capture="true"] > .board-map-canvas');
  });

  it("clips the map image rather than changing its opacity or filter, which the canvas reads", () => {
    const rule = /> \.scene-map \{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(rule).toContain("clip-path: inset(100%)");
    expect(rule).not.toMatch(/opacity|filter|display|visibility/);
    expect(source("board-canvas-layers.tsx")).toContain("window.getComputedStyle(image)");
  });

  it("never lets the canvas take pointer input from the board", () => {
    const rule = /\.board-map-canvas \{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(rule).toContain("pointer-events: none");
    expect(sceneCanvas).toContain("{canvasLayers.mapCanvas}");
    expect(source("board-canvas-layers.tsx")).toContain('className="board-map-canvas" aria-hidden="true"');
  });
});
