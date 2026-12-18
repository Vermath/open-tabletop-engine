import { computeVisibilityPolygon, isPointInsideVisionPolygon, seedState, type Scene, type Wall } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BoardWallLayer } from "../board-layers.js";
import { Drawing } from "./drawing.js";
import { fitPortal, problem, setBarrierKind, splitBarrier, update } from "./edit.js";
import { reviewGeometry } from "./review.js";
import { setWallSight, sightTestPoint, wallSideNames, WallSightSettings, wallSightSetting } from "./wall-sight.js";

const wall: Wall = { id: "balcony", kind: "wall", x1: 400, x2: 400, y1: 100, y2: 500, blocksVision: true, blocksMovement: true };
const balcony = setWallSight(wall, "left");
const scene: Scene = { ...seedState().scenes[0]!, gridSize: 50, width: 800, height: 600, walls: [balcony], lights: [] };
const noop = () => {};

describe("wall sight inspector", () => {
  it("gives compass directions for axis-aligned and oblique walls and leaves movement unchanged", () => {
    expect(wallSideNames(balcony)).toEqual({ left: "East", right: "West" });
    const horizontal = { ...wall, x1: 200, x2: 600, y1: 300, y2: 300 };
    expect(wallSideNames(horizontal)).toEqual({ left: "North", right: "South" });
    expect(wallSideNames({ ...wall, x1: 200, x2: 600 })).toEqual({ left: "Northeast", right: "Southwest" });
    expect(wallSightSetting({ ...balcony, blocksVisionFrom: "legacy" as never })).toBe("both");
    for (const setting of ["both", "clear", "left", "right"] as const) {
      const result = setWallSight(balcony, setting);
      expect(wallSightSetting(result)).toBe(setting);
      expect(result.blocksMovement).toBe(true);
      if (setting === "clear" || setting === "both") expect(result).not.toHaveProperty("blocksVisionFrom");
    }
    expect(setBarrierKind(balcony, "window")).not.toHaveProperty("blocksVisionFrom");
  });

  it("tests both sides inside the map and skips an inaccessible outside edge", () => {
    const left = sightTestPoint(scene, balcony, "left")!;
    const right = sightTestPoint(scene, balcony, "right")!;
    expect(left.x).toBeGreaterThan(400);
    expect(right.x).toBeLessThan(400);
    const sees = (source: typeof left, target: typeof left) =>
      isPointInsideVisionPolygon(target, computeVisibilityPolygon(scene, source, 800));
    expect(sees(left, right)).toBe(false);
    expect(sees(right, left)).toBe(true);
    expect(sightTestPoint(scene, { ...balcony, x1: 800, x2: 800 }, "left")).toBeUndefined();
    const nearEdge = sightTestPoint(scene, { ...balcony, x1: 790, x2: 790 }, "left")!;
    expect(nearEdge.x).toBeGreaterThan(790);
    expect(nearEdge.x).toBeLessThan(800);
  });

  it("keeps arrows on the draft and the editing board, and hides them for an open door or a shared display", () => {
    const markup = renderToStaticMarkup(<WallSightSettings scene={scene} wall={balcony}
      probe={{ id: balcony.id, side: "left" }} onProbe={noop} onChange={noop} />);
    expect(markup).toContain("West → East only");
    expect(markup).toContain("East → West only");
    expect(markup).toContain("Flip direction");
    expect(markup).toContain("Test west");
    expect(markup).toContain("From the east, this barrier blocks sight");
    const draft = renderToStaticMarkup(<svg><Drawing geometry={scene} unit={1} /></svg>);
    expect(draft).toContain('data-sight-arrow="left"');
    const props = { width: scene.width, height: scene.height, walls: scene.walls };
    expect(renderToStaticMarkup(<BoardWallLayer {...props} />)).not.toContain("data-sight-arrow");
    expect(renderToStaticMarkup(<BoardWallLayer {...props} showSightDirections />)).toContain('data-sight-arrow="left"');
    const open = { ...balcony, kind: "door" as const, open: true };
    expect(renderToStaticMarkup(<BoardWallLayer {...props} walls={[open]} showSightDirections />)).not.toContain("data-sight-arrow");
  });

  it("preserves both halves around an inserted doorway and rejects conflicts on a modified direction", () => {
    const point = { x: 400, y: 300 };
    const split = splitBarrier(scene, balcony, point).geometry;
    expect(split.walls.map((piece) => piece.blocksVisionFrom)).toEqual(["left", "left"]);
    const opened = fitPortal(scene, balcony, point, "door", 50);
    expect(opened.geometry.walls.map((piece) => piece.blocksVisionFrom)).toEqual(["left", undefined, "left"]);
    const reversed = update(scene, setWallSight(balcony, "right"), false).geometry;
    expect(reviewGeometry(scene, scene, reversed, []).patch?.walls?.[0]).toMatchObject({ blocksVisionFrom: "right", blocksMovement: true });
    const remote = { ...scene, walls: [wall], updatedAt: "2026-12-18T01:00:00Z" };
    expect(reviewGeometry(scene, remote, reversed, []).merged).toBeUndefined();
    expect(problem(scene, { ...scene, walls: [{ ...balcony, blocksVision: false }] })).toMatch(/sight/);
  });
});
