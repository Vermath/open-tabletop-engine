import type { MapAsset, SceneForegroundTile, VisionSnapshot } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "./api.js";
import { applySceneVision } from "./player-scene-visibility.js";
import {
  foregroundFrameFromPoint, foregroundFrameValid, initialForegroundFrame, type ForegroundAction,
} from "./scene-foreground-geometry.js";
import { ForegroundMessages, SceneForegroundLayer } from "./scene-foreground-layer.js";

const bounds = { width: 800, height: 600 };
const roof: SceneForegroundTile = {
  id: "atlas", label: "Astronomer's loft", kind: "roof", audience: "players", x: 200, y: 300, width: 100, height: 150,
};
const image: MapAsset = {
  id: "tiles", campaignId: "table", name: "Tiles", url: "https://example.test/roof.png", mimeType: "image/png",
  sizeBytes: 1254, createdAt: "2026-01-01", updatedAt: "2026-01-02",
};
const view: VisionSnapshot = {
  sceneId: "map", userId: "scout", fogActive: false, polygons: [],
  foreground: { raisedTileIds: ["atlas"], entries: [{ tileId: "atlas", label: "Loft", text: "Beware <script> & spells." }] },
};

describe("foreground placement in scene coordinates", () => {
  const origin = initialForegroundFrame(bounds);
  const drag = (action: ForegroundAction, startX: number, startY: number, x: number, y: number) =>
    foregroundFrameFromPoint(bounds, { action, pointerId: 1, origin, start: { x: startX, y: startY } }, { x, y });

  it("draws in any direction, centres a tap and keeps moves inside the scene", () => {
    expect(origin).toEqual({ x: 300, y: 225, width: 200, height: 150 });
    expect(drag("draw", 500, 180, 250, 100)).toEqual({ x: 250, y: 100, width: 250, height: 80 });
    expect(drag("draw", 5, 500, 5, 500)).toEqual({ ...origin, x: 0, y: 425 });
    expect(drag("move", 330, 230, 787, 599)).toEqual({ ...origin, x: 600, y: 450 });
    expect(drag("move", 450, 320, 5, 0)).toEqual({ ...origin, x: 0, y: 0 });
  });

  it("keeps a grabbed corner still on a click and anchors the opposite corner through a crossing", () => {
    expect(drag("se", 497, 381, 497, 381)).toEqual(origin);
    expect(drag("nw", 300, 225, 550, 400)).toEqual({ x: 500, y: 375, width: 50, height: 25 });
    expect(drag("ne", 500, 225, 505, 185)).toEqual({ x: 300, y: 185, width: 205, height: 190 });
    expect(drag("sw", 300, 375, -50, 610)).toEqual({ x: 0, y: 225, width: 500, height: 375 });
    expect(drag("draw", 800, 600, 800, 599)).toEqual({ x: 799, y: 599, width: 1, height: 1 });
  });

  it("guards coordinate fields and tiny maps", () => {
    expect(initialForegroundFrame({ width: 1, height: 1 })).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(foregroundFrameValid(origin, bounds)).toBe(true);
    for (const bad of [{ x: -5 }, { height: 0 }, { y: NaN }, { width: 510 }, { height: Infinity }]) {
      expect(foregroundFrameValid({ ...origin, ...bad }, bounds)).toBe(false);
    }
  });
});

describe("per-seat foreground rendering", () => {
  const props = { ...bounds, editing: false, images: new Map([[image.id, image]]), fog: false };

  it("paints only configured labels and no entry text or actions on the art", () => {
    expect(renderToStaticMarkup(<SceneForegroundLayer {...props} />)).toBe("");
    const html = renderToStaticMarkup(<SceneForegroundLayer {...props} fog tiles={[
      { ...roof, entryText: "Secret" },
      { ...roof, id: "ash", label: "Old ash", kind: "canopy", shape: "ellipse", showLabel: true, tint: "#bb6644" },
      { ...roof, id: "crate", kind: "image", imageAssetId: image.id, lifted: true },
    ]} />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-fog="true"');
    expect(html).toContain("left:25%;top:50%;width:12.5%;height:25%");
    expect(html).toContain("Old ash");
    expect(html).toContain('data-shape="ellipse"');
    expect(html).toContain("color:#bb6644");
    expect(html).toContain(image.url);
    expect(html).not.toMatch(/Astronomer|Secret|<button/);
    expect(html.match(/data-raised="true"/g)).toHaveLength(1);
    const raised = renderToStaticMarkup(<SceneForegroundLayer {...props} tiles={[{ ...roof, showLabel: true }]} raised={["atlas"]} />);
    expect(raised).toContain('data-raised="true"');
    expect(raised).not.toContain("Astronomer");
  });

  it("announces current text safely and keeps read-only surfaces free of controls", () => {
    const html = renderToStaticMarkup(<ForegroundMessages entries={view.foreground?.entries} readOnly={false} />);
    expect(html).toContain('role="status"');
    expect(html).toContain("Beware &lt;script&gt; &amp; spells.");
    expect(html).toContain('aria-label="Collapse Loft"');
    expect(renderToStaticMarkup(<ForegroundMessages entries={view.foreground?.entries} readOnly />)).not.toContain("<button");
    expect(renderToStaticMarkup(<ForegroundMessages entries={[]} readOnly={false} />)).toBe("");
  });

  it("merges newly visible images once, forgets messages on exit and ignores old scene revisions", () => {
    const snapshot = { scenes: [{ id: "map", updatedAt: "2026-01-02" }], tokens: [], assets: [] } as unknown as Snapshot;
    const projection = { ...view, visibleTokens: [], visibleForegroundAssets: [image], sceneUpdatedAt: "2026-01-02" };
    const inside = applySceneVision(snapshot, projection);
    expect(inside.assets).toEqual([image]);
    expect(inside.vision).toEqual(view);
    expect(applySceneVision(inside, projection)).toBe(inside);
    const outside = applySceneVision(inside, { ...projection, foreground: undefined });
    expect(outside.vision?.foreground).toBeUndefined();
    expect(outside.assets).toBe(inside.assets);
    expect(applySceneVision(outside, { ...projection, sceneUpdatedAt: "2026-01-01" })).toBe(outside);
  });
});
