import { mapVideoLimits, sceneWeatherKinds, type MapAsset, type Scene } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnimatedMap, MapThumbnail } from "./animated-map.js";
import { assetFileType, isMapBackground, isTableDisplayVideo, isVideoMap, readLocalMapVideo } from "./map-media.js";
import { SceneAtmosphere } from "./scene-atmosphere.js";
import { DaylightControls, DaylightTint } from "./scene-daylight.js";
import { mapHasMotion, mapMotionMode, setMapMotionPaused } from "./scene-motion.js";
import { weatherPainter, weatherSurfaceSize } from "./scene-weather.js";

const video = {
  id: "map", campaignId: "camp", name: "River", mimeType: "video/webm", url: "/api/v1/assets/map/blob",
  createdAt: "", updatedAt: "", sizeBytes: 5000, video: { width: 256, height: 144, durationMs: 2000 },
} satisfies MapAsset;
const empty = { id: "a", lights: [] } as unknown as Scene;

afterEach(() => vi.unstubAllGlobals());

describe("animated map selection", () => {
  it("limits file types and accepts inspected managed maps, local maps and table display URLs", () => {
    expect(assetFileType({ name: "River.MP4", type: "", size: 24 })).toBe("video/mp4");
    expect(assetFileType({ name: "River", type: "video/webm; codecs=vp9", size: 24 })).toBe("video/webm");
    expect(assetFileType({ name: "River.webm", type: "application/octet-stream", size: 24 })).toBe("video/webm");
    expect(() => assetFileType({ name: "River.mov", type: "video/quicktime", size: 24 })).toThrow("WebM");
    expect(() => assetFileType({ name: "River.mp4", type: "video/mp4", size: mapVideoLimits.bytes + 1 })).toThrow("25 MiB");
    expect(isVideoMap(video)).toBe(true);
    expect(isMapBackground({ ...video, url: "blob:1234" })).toBe(true);
    const display = { ...video, url: video.url + "?tableDisplay=true" };
    expect(isVideoMap(display)).toBe(true);
    expect(isTableDisplayVideo(display)).toBe(true);
    expect(isTableDisplayVideo(video)).toBe(false);
    for (const invalid of [
      { ...video, video: undefined },
      { ...video, url: "https://example.test/river.webm" },
      { ...video, url: display.url + "&scope=other" },
      { ...video, lifecycle: { status: "deleted" as const } },
      { ...video, sizeBytes: mapVideoLimits.bytes + 1 },
    ]) expect(isMapBackground(invalid)).toBe(false);
  });

  it("extracts local demo metadata and releases the temporary decoder without starting playback", async () => {
    const source = {
      videoWidth: 256, videoHeight: 144, duration: 2, src: "", muted: false,
      onloadedmetadata: null as (() => void) | null, removeAttribute: vi.fn(), load: vi.fn(),
    };
    vi.stubGlobal("window", { setTimeout, clearTimeout });
    vi.stubGlobal("document", { createElement: () => source });
    const dimensions = readLocalMapVideo("blob:map");
    expect(source.src).toBe("blob:map");
    expect(source.muted).toBe(true);
    source.onloadedmetadata!();
    expect(await dimensions).toEqual(video.video);
    expect(source.removeAttribute).toHaveBeenCalledWith("src");
    expect(source.load).toHaveBeenCalledOnce();
    source.videoWidth = 8000;
    const large = readLocalMapVideo("blob:large");
    source.onloadedmetadata!();
    await expect(large).rejects.toThrow("4K");
  });

  it("uses a lightweight video marker for tabs and a muted, non-interactive player on the board", () => {
    const tab = renderToStaticMarkup(<MapThumbnail asset={video} />);
    expect(tab).toContain("Video map");
    expect(tab).not.toContain(video.url);
    const board = renderToStaticMarkup(<AnimatedMap asset={video} paused />);
    expect(board).toContain("<video");
    expect(board).toContain("muted");
    expect(board).toContain("loop");
    expect(board).toContain('data-map-motion="paused"');
    expect(board).not.toContain("autoPlay");
    const fallback = renderToStaticMarkup(<AnimatedMap asset={{ ...video, url: "https://example.test/file.mp4" }} paused />);
    expect(fallback).toContain("Map video unavailable");
    expect(fallback).not.toContain("example.test");
  });
});

describe("personal motion preferences", () => {
  it("isolates personal choices and respects OS, application and document visibility changes", () => {
    const choices = new Map<string, string>();
    const storage = {
      getItem: (key: string) => choices.get(key), setItem: (key: string, value: string) => choices.set(key, value),
      removeItem: (key: string) => choices.delete(key),
    };
    const media = { matches: false };
    const doc = { hidden: false, documentElement: { dataset: { reducedMotion: "false" } } };
    vi.stubGlobal("document", doc);
    vi.stubGlobal("window", { localStorage: storage, matchMedia: () => media, dispatchEvent: vi.fn() });
    expect(mapMotionMode("personal")).toBe("playing");
    setMapMotionPaused("personal", true);
    expect(mapMotionMode("personal")).toBe("paused");
    expect(mapMotionMode("other")).toBe("playing");
    doc.hidden = true;
    expect(mapMotionMode("other")).toBe("hidden");
    doc.hidden = false;
    doc.documentElement.dataset.reducedMotion = "true";
    setMapMotionPaused("personal", false);
    expect(mapMotionMode("personal")).toBe("reduced");
    doc.documentElement.dataset.reducedMotion = "false";
    media.matches = true;
    expect(mapMotionMode("personal")).toBe("reduced");
    media.matches = false;
    expect(mapMotionMode("personal")).toBe("playing");
    vi.stubGlobal("window", { get localStorage() { throw new Error("blocked"); }, matchMedia: () => media, dispatchEvent: vi.fn() });
    setMapMotionPaused("private", true);
    expect(mapMotionMode("private")).toBe("paused");
    setMapMotionPaused("private", false);
    expect(mapMotionMode("private")).toBe("playing");
  });

  it("shows scene editing only to an editor, and offers a personal control whenever the viewer sees motion", () => {
    const player = (scene: Scene, asset?: MapAsset) => renderToStaticMarkup(<SceneAtmosphere userId="player" scene={scene} asset={asset} />);
    expect(player(empty)).toBe("");
    expect(player(empty, video)).toContain("map motion for me");
    expect(player(empty, video)).not.toContain("Scene weather and motion");
    expect(player({ ...empty, weather: { kind: "snow", intensity: 14 } })).toContain("map motion for me");
    const editor = renderToStaticMarkup(<SceneAtmosphere userId="gm" scene={empty} onSave={vi.fn()} />);
    expect(editor).toContain("Scene weather and motion");
    expect(editor).not.toContain("disabled");
    const switching = renderToStaticMarkup(<SceneAtmosphere userId="gm" scene={empty} onSave={vi.fn()} switching />);
    expect(switching).toContain("Scene weather and motion");
    expect(switching).toContain('disabled=""');
    const local = renderToStaticMarkup(<SceneAtmosphere userId="player" scene={empty} asset={video} switching />);
    expect(local).toBe(player(empty, video));
    expect(mapHasMotion({ lights: [{ animation: "pulse" }] as Scene["lights"] })).toBe(true);
    expect(mapHasMotion({ lights: [{ animation: "flicker", kind: "darkness" }] as Scene["lights"] })).toBe(false);
  });
});

describe("outdoor lighting", () => {
  it("renders a static tint without establishing visibility, map motion or permission to make changes", () => {
    const scene = { ...empty, daylight: "dusk" as const };
    expect(renderToStaticMarkup(<DaylightTint />)).toBe("");
    expect(renderToStaticMarkup(<DaylightTint daylight={scene.daylight} />)).toContain('data-daylight="dusk"');
    expect(renderToStaticMarkup(<SceneAtmosphere scene={scene} userId="player" />)).toBe("");
    expect(mapHasMotion(scene)).toBe(false);
    const editor = renderToStaticMarkup(<SceneAtmosphere scene={scene} userId="gm" onSave={vi.fn()} />);
    expect(editor).toContain('data-active="true"');
    expect(editor).toContain("dusk");
  });

  it("explains the actual effect of the preview in both visibility modes", () => {
    const controls = (dynamic: boolean, current?: Scene["daylight"]) =>
      renderToStaticMarkup(<DaylightControls current={current} dynamic={dynamic} pending={false} onChange={vi.fn()} />);
    expect(controls(true, "dusk")).toContain("including interiors");
    expect(controls(true, "night")).toContain("need a nearby light");
    expect(controls(false, "day")).toContain("manual fog");
    expect(controls(true).match(/aria-pressed="true"/g)).toHaveLength(1);
  });
});

describe("bounded weather surfaces", () => {
  it("uses a fixed budget across wide, tall and large boards", () => {
    for (const [w, h] of [[100, 100], [5120, 2160], [2048, 4096], [1, 1e7], [1e8, 50]] as const) {
      const { width, height } = weatherSurfaceSize(w, h);
      expect(Math.max(width, height)).toBeLessThanOrEqual(1360);
      expect(Math.min(width, height)).toBeGreaterThan(0);
      expect(width * height).toBeLessThanOrEqual(960_000);
      const preview = weatherSurfaceSize(w, h, true);
      expect(preview.width * preview.height).toBeLessThanOrEqual(120_000);
    }
  });

  it.each(sceneWeatherKinds)("paints repeatable %s stills and finite, moving frames", (kind) => {
    let calls: number[][] = [];
    const draw = (...args: number[]) => calls.push(args);
    const c = {
      canvas: { width: 1360, height: 704, ownerDocument: { createElement: () => ({ getContext: () => c }) } },
      arc: draw, moveTo: draw, ellipse: draw, lineTo: draw,
      drawImage: (_image: unknown, ...args: number[]) => draw(...args),
      clearRect: () => { calls = []; }, beginPath: vi.fn(), fill: vi.fn(), fillRect: vi.fn(),
      stroke: vi.fn(), createRadialGradient: () => ({ addColorStop: vi.fn() }),
    };
    const paint = weatherPainter(c as unknown as CanvasRenderingContext2D, kind);
    paint(0, 100);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.length).toBeLessThan(1300);
    expect(calls.flat().every(Number.isFinite)).toBe(true);
    const still = calls;
    paint(0, 100);
    expect(calls).toEqual(still);
    paint(2.5, 100);
    expect(calls).not.toEqual(still);
    paint(100_000, 1);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.flat().every(Number.isFinite)).toBe(true);
  });
});
