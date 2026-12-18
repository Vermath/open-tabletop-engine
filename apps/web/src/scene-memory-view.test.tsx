import { seedState, type Scene, type SceneMemoryMask, type VisionSnapshot } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import SceneMemoryDialog from "./scene-memory-dialog.js";
import { memoryShape, useMapMemory } from "./scene-memory-view.js";
import { DynamicVisibilityMask } from "./scene-visibility-mask.js";

const scene: Scene = { ...seedState().scenes[0]!, width: 80, height: 40, visibilityMode: "fog", fog: [] };
const mask: SceneMemoryMask = { columns: 8, rows: 4, cells: btoa(String.fromCharCode(15, 15, 12, 0)) };
const vision: VisionSnapshot = {
  sceneId: scene.id, userId: "player", fogActive: true, strictVisibility: true,
  mapMemory: { generation: "survey", sceneUpdatedAt: scene.updatedAt, mode: "individual", mask },
  polygons: [
    { id: "vision", source: "token", sourceId: "token", points: [{ x: 40, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 35 }] },
    { id: "secret", source: "fog", sourceId: "region", mode: "hide", points: [{ x: 35, y: 10 }, { x: 38, y: 9 }, { x: 37, y: 22 }] },
  ],
};
function Board({ frame = vision, locked = false, art }: { frame?: VisionSnapshot; locked?: boolean; art?: string }) {
  const { ground, button } = useMapMemory(scene, frame, locked);
  return <><DynamicVisibilityMask scene={scene} vision={frame} ground={ground} art={art} />{button}</>;
}

describe("a map without historical tokens", () => {
  it("coalesces chart rows and rejects stale, oversized and malformed masks", () => {
    expect(memoryShape(mask)).toEqual({ columns: 8, rows: 4, percent: "31%", path: "M0 0h4v2h-4ZM2 2h2v1h-2Z" });
    for (const row of [{ columns: 257 }, { rows: 1.5 }, { cells: "bad" }, { cells: "!!!!!!!!" }, { cells: "AAAAAA==" }]) {
      expect(memoryShape({ ...mask, ...row })).toBeUndefined();
    }
    for (const frame of [
      { ...vision, fogActive: false }, { ...vision, strictVisibility: false }, { ...vision, sceneId: "different" },
      { ...vision, mapMemory: { ...vision.mapMemory!, sceneUpdatedAt: "old" } },
    ]) {
      const html = renderToStaticMarkup(<Board frame={frame} />);
      expect(html).not.toContain("remembered-map");
      expect(html).not.toContain("map-memory-key");
    }
  });

  it("backs remembered outlines with an opaque mask and clips only the map image, leaving live detail out", () => {
    const html = renderToStaticMarkup(<Board art="/map.png" />);
    expect(html).toContain('data-visibility-mode="fog"');
    expect(html).toMatch(/<g mask="url\(#dynamic-fog-[^"]+\)"><rect[^>]+fill="#05080c"/);
    expect(html).toContain('class="remembered-map"');
    expect(html).toContain('href="/map.png"');
    expect(html).toContain("grayscale");
    expect(html).toContain("My map · 31%");
    expect(html).toContain('aria-pressed="true"');
    expect(html).not.toContain("data-token-id");
    const preview = renderToStaticMarkup(<Board locked />);
    expect(preview).toContain("remembered-map");
    expect(preview).not.toContain("map-memory-key");
    expect(preview).not.toContain("<image");
  });

  it("gives simultaneous GM and player views independent SVG clip IDs", () => {
    const html = renderToStaticMarkup(<><Board /><Board frame={{ ...vision, mapMemory: { ...vision.mapMemory!, mode: "party" } }} /></>);
    const ids = Array.from(html.matchAll(/ id="([^"]+)"/g), (match) => match[1]);
    expect(ids.length).toBeGreaterThan(4);
    expect(new Set(ids).size).toBe(ids.length);
    expect(html).toContain("Party map · 31%");
  });

  it("labels all sharing choices, explains live sight and only offers a reset when enabled", () => {
    const form = (current: "off" | "individual") => renderToStaticMarkup(
      <SceneMemoryDialog scene={scene} current={current} onSave={async () => {}} onClose={() => {}} />);
    expect(form("off").match(/type="radio"/g)).toHaveLength(3);
    expect(form("off")).toContain("still require live sight");
    expect(form("off")).not.toContain("Clear map");
    expect(form("individual")).toContain("Unvisited ground goes dark");
    expect(form("individual")).toContain("Clear map");
  });
});
