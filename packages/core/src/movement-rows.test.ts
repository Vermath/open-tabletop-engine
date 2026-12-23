import { describe, expect, it } from "vitest";
import { isPathVisibleInSceneVision, movementGeometry, movementRange, seedState,
  type DifficultTerrainRegion, type Scene, type VisionPoint, type VisionPolygon, type Wall } from "./index.js";
import { segmentRows } from "./segment-rows.js";

const state = seedState();
const scene: Scene = { ...state.scenes[0]!, width: 2000, height: 2000, gridSize: 50, gridType: "square", visibilityMode: "fog",
  walls: [], fog: [], lights: [], foregroundTiles: [], difficultTerrain: [] };
const token = { x: 1000, y: 1000, width: 50, height: 50 };
const options = { via: [], budget: 30, dash: false };
const ring = (count: number, radius: number) => Array.from({ length: count }, (_, i) => ({
  x: 1025 + radius * Math.cos(i * 2 * Math.PI / count), y: 1025 + radius * Math.sin(i * 2 * Math.PI / count),
}));
const wall: Wall = { id: "gate", x1: 1100, x2: 1100, y1: 875, y2: 1050, blocksVision: false };
const mud: DifficultTerrainRegion = {
  id: "pool", label: "Pool", sceneId: scene.id, createdByUserId: "gm", createdAt: scene.createdAt, updatedAt: scene.updatedAt,
  points: [{ x: 875, y: 900 }, { x: 995, y: 975 }, { x: 910, y: 990 }],
};

describe("local movement candidates", () => {
  it("keeps each touching item once and in source order, falling back to a scan on long or overlapping spans", () => {
    const spans = Array.from({ length: 128 }, (_, i) => ({ id: i, y: (i * 17) % 128 }));
    const select = segmentRows(spans, ({ y }) => [y + 0.75, y], 0.25)!;
    for (let i = 0; i < 128; i++) {
      const result = select(i - 0.25, i + 1);
      const needed = spans.filter(({ y }) => y <= i + 1.25 && y + 1 >= i - 0.25);
      expect(result.filter((item) => needed.includes(item))).toEqual(needed);
      expect(result.length).toBeLessThan(spans.length);
    }
    expect(select(127, -5)).toBe(spans);
    expect(select(129, 129)).toEqual([]);
    expect(segmentRows(spans, () => [0, 128], 0)).toBeUndefined();
    expect(segmentRows(spans, () => [42, 42], 0)).toBeUndefined();
  });

  it.each(["square", "hex-pointy", "hex-flat", "isometric", "dimetric", "gridless"] as const)(
    "keeps %s paths, reachable cells, fractional terrain and footprint costs identical to direct checks",
    (gridType) => {
      const map = { ...scene, gridType, gridOrigin: { x: 3.125, y: -4.25 }, walls: [wall, {
        ...wall, id: "diagonal", x1: 980, y1: 1125, x2: 911, y2: 1075,
      }], difficultTerrain: [mud] };
      const remote = Array.from({ length: 95 }, (_, i) => ({ x: 50, y: i * 19 }));
      const dense = { ...map, walls: [...map.walls, ...remote.map(({ x, y }, i) => ({
        ...wall, id: String(i), x1: x, y1: y + 3, x2: x + 8, y2: y,
      }))], difficultTerrain: [mud, ...remote.map(({ x, y }, i) => ({
        ...mud, id: String(i), points: [{ x, y }, { x: x + 10, y }, { x, y: y + 8 }],
      }))] };
      const mover = { ...token, width: 76, height: 91 };
      const settings = { ...options, budget: gridType === "gridless" ? 175 : 30 };
      const direct = movementRange(map, mover, settings);
      const indexed = movementRange(dense, mover, settings);
      expect(direct.reachable.length).toBeGreaterThan(4);
      expect(indexed.reachable).toEqual(direct.reachable);
      for (const { center } of direct.reachable.slice(-12)) expect(indexed.routeTo(center)).toEqual(direct.routeTo(center));
    },
  );

  it("agrees with direct segment checks at row boundaries, in darkness and on very thin strips of fog", () => {
    const map = { ...scene, visibilityMode: "dynamic" as const };
    const eye: VisionPolygon = { id: "eye", source: "token", sourceId: "scout", points: ring(150, 450) };
    const light: VisionPolygon = { ...eye, id: "lantern", source: "light", points: ring(165, 400) };
    const strip = ring(128, 420).map(({ x, y }) => ({ x: 940 + (x - 1025) * 0.001, y }));
    const vision = { fogActive: true, polygons: [eye, light, { ...light, id: "shade", lightingEffect: "darkness", points: ring(96, 90) },
      { ...eye, id: "fog", source: "fog", mode: "hide", points: strip }] as VisionPolygon[] };
    const steps = movementGeometry(map, token, vision);
    const matches = (a: VisionPoint, b: VisionPoint) => {
      steps.beginPreview();
      expect(Boolean(steps.step(a, a) && steps.step(a, b))).toBe(isPathVisibleInSceneVision(map, [a, b], vision));
    };
    for (const radius of [90.5, 91, 350, 400.5, 401]) for (const a of ring(36, radius)) {
      matches(a, { x: a.x + 55, y: a.y - 52 });
      matches(a, { x: a.x - 13, y: a.y });
    }
    matches({ x: 850, y: 1150 }, { x: 1080, y: 1150 });
    expect(steps.step({ x: 850, y: 1150 }, { x: 1080, y: 1150 })).toBeUndefined();
  });

  it("fits a full sixty-foot move under the existing work limit even with detailed light and sight", () => {
    const eye: VisionPolygon = { id: "eye", source: "token", sourceId: "scout", points: ring(750, 905) };
    const light: VisionPolygon = { ...eye, id: "light", source: "light", points: ring(750, 900) };
    const dash = { ...options, dash: true };
    const range = movementRange({ ...scene, visibilityMode: "dynamic" }, token, dash, { fogActive: true, polygons: [eye, light] });
    expect(range.issue).toBeUndefined();
    expect(range.reachable).toEqual(movementRange(scene, token, dash).reachable);
    expect(range.routeTo({ x: 1625, y: 1025 })?.cost).toBe(60);
  });
});
