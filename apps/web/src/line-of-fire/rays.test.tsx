import { gridCellCenter, type MapAsset, type Scene, type Token, type Wall } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CampaignMemberInfo } from "../api.js";
import { fireReviewer } from "./control.js";
import { FireDiagram } from "./diagram.js";
import { checkFire, rangeTo } from "./rays.js";

const origin = { x: 125, y: 125 };
const target = { id: "guard", name: "Guard", x: 300, y: 100, width: 50, height: 50 } as Token;
const stone: Wall = { id: "stone", x1: 220, y1: 0, x2: 220, y2: 300, kind: "wall", blocksVision: true, blocksMovement: true };
const glass: Wall = { ...stone, kind: "window", id: "glass", blocksVision: false };
const scene = { id: "scene", campaignId: "camp", width: 800, height: 600, gridType: "square", gridSize: 50, walls: [glass] } as Scene;
const trace = (...walls: Wall[]) => checkFire({ walls }, origin, [target]).lines.get(target.id)!;

describe("line of fire", () => {
  it("samples the center and inset corners while leaving a flush wall beyond the target alone", () => {
    const line = trace({ ...stone, x1: 350, x2: 350 });
    expect(line).toMatchObject({ physical: 5, sight: 5 });
    expect(line.rays.map((ray) => ray.end)).toEqual([
      { x: 325, y: 125 }, { x: 302, y: 102 }, { x: 348, y: 102 }, { x: 348, y: 148 }, { x: 302, y: 148 }
    ]);
  });

  it("finds the first obstacle for each mode independently of wall order", () => {
    const door: Wall = { ...stone, kind: "door", id: "door", x1: 255, x2: 255 };
    for (const walls of [[door, glass], [glass, door]]) {
      const result = trace(...walls);
      expect(result).toMatchObject({ physical: 0, sight: 0 });
      expect(result.rays[0]?.physical).toMatchObject({ wall: glass, point: { x: 220, y: 125 } });
      expect(result.rays[0]?.sight).toMatchObject({ wall: door, point: { x: 255, y: 125 } });
    }
  });

  it("counts an endpoint hit and keeps partial and nearby figures out of the blocked group", () => {
    const partial = { ...stone, y2: 125 };
    const cover = trace(partial);
    expect(cover).toMatchObject({ physical: 2, sight: 2 });
    expect(cover.rays[0]?.physical?.point).toEqual({ x: 220, y: 125 });
    const above = { ...target, id: "above", y: 0 };
    const near = { ...target, id: "near", x: 150 };
    expect(checkFire({ walls: [partial] }, origin, [above, near, target]).blocked).toEqual([above.id]);
  });

  it("withholds automatic exclusions when the origin is exactly on a barrier", () => {
    const start = { ...stone, id: "start", x1: 125, x2: 125, y1: 125 };
    const { lines, blocked, onWall } = checkFire({ walls: [start, stone] }, origin, [target]);
    expect(lines.get(target.id)?.physical).toBe(0);
    expect(onWall).toBe(true);
    expect(blocked).toEqual([]);
  });

  it("matches open, locked, concealed and intangible wall behavior", () => {
    expect(trace(glass)).toMatchObject({ physical: 0, sight: 5 });
    expect(trace({ ...glass, open: true })).toMatchObject({ physical: 5, sight: 5 });
    expect(trace({ ...stone, kind: "door", open: true })).toMatchObject({ physical: 5, sight: 5 });
    expect(trace({ ...stone, kind: "door", open: true, locked: true })).toMatchObject({ physical: 0, sight: 0 });
    expect(trace({ ...glass, kind: "door", concealed: true, blocksMovement: false })).toMatchObject({ physical: 0, sight: 0 });
    expect(trace({ ...stone, blocksMovement: false })).toMatchObject({ physical: 5, sight: 0 });
  });

  it("reverses directional sight independently of movement barriers", () => {
    const mirror: Wall = { ...stone, blocksVisionFrom: "left" };
    expect(trace(mirror)).toMatchObject({ physical: 0, sight: 5 });
    const reverse = checkFire({ walls: [mirror] }, { x: 325, y: 125 }, [{ ...target, x: 100 }]);
    expect(reverse.lines.get(target.id)).toMatchObject({ physical: 0, sight: 0 });
  });

  it("uses the board ruler and shows raw pixels for gridless play", () => {
    expect(rangeTo(scene, origin, target)).toEqual({ distance: 20, unit: "ft" });
    const flying = { ...target, elevation: 15 };
    expect(rangeTo(scene, origin, flying)).toEqual({ distance: 20, unit: "ft" });
    expect(rangeTo({ ...scene, gridType: "gridless" }, origin, target)).toEqual({ distance: 200, unit: "px" });
  });

  it.each(["hex-flat", "hex-pointy", "isometric", "dimetric"] as const)("counts calibrated %s cells", (gridType) => {
    const grid = { gridType, gridSize: 47.5, gridOrigin: { x: 23.5, y: 17 } };
    const start = gridCellCenter(grid, { q: 1, r: 3 });
    const end = gridCellCenter(grid, { q: 4, r: 3 });
    expect(rangeTo(grid, start, { ...target, x: end.x - 25, y: end.y - 25 })).toEqual({ distance: 15, unit: "ft" });
  });

  it("marks interrupted paths and the remaining distance to the destination in both map frames", () => {
    const line = trace(glass);
    for (const wide of [true, false]) {
      const draw = (mode: "sight" | "physical") => renderToStaticMarkup(<FireDiagram scene={scene} origin={origin}
        target={target} targets={[target]} line={line} mode={mode} wide={wide} choose={() => {}} />);
      const blocked = draw("physical");
      expect(blocked).toContain(wide ? 'data-map-view="map"' : 'data-map-view="pair"');
      expect(blocked.match(/data-ray="blocked"/g)).toHaveLength(5);
      expect(blocked.match(/class="fire-behind"/g)).toHaveLength(5);
      expect(blocked).not.toMatch(/NaN|Infinity/);
      expect(draw("sight").match(/data-ray="clear"/g)).toHaveLength(5);
    }
  });
});

describe("private geometry access", () => {
  const member = { active: true, userId: "gm", campaignId: "camp", role: "gm", permissions: ["scene.update", "token.reveal"] } as CampaignMemberInfo;
  const asset = { id: "map", campaignId: "camp", mimeType: "image/png" } as MapAsset;
  const room = { ...scene, backgroundAssetId: asset.id };

  it("only uses a matching still image for an eligible editor", () => {
    for (const role of ["owner", "gm", "assistant_gm"] as const) {
      expect(fireReviewer({ ...member, role }, "gm", room, asset)).toEqual({ userId: "gm", sceneId: room.id, map: asset });
    }
    expect(fireReviewer(member, "gm", scene, asset)?.map).toBeUndefined();
    expect(fireReviewer(member, "gm", room, { ...asset, mimeType: "video/mp4" })?.map).toBeUndefined();
    expect(fireReviewer(member, "gm", room, { ...asset, campaignId: "other" })?.map).toBeUndefined();
  });

  it("does not issue a preview for delegated players, partial grants, stale seats or another campaign", () => {
    for (const role of ["player", "observer", "plugin", "ai_assistant"] as const) {
      expect(fireReviewer({ ...member, role }, "gm", room)).toBeUndefined();
    }
    expect(fireReviewer({ ...member, permissions: ["scene.update"] }, "gm", room)).toBeUndefined();
    expect(fireReviewer({ ...member, permissions: ["token.reveal"] }, "gm", room)).toBeUndefined();
    expect(fireReviewer({ ...member, active: false }, "gm", room)).toBeUndefined();
    expect(fireReviewer(member, "other", room)).toBeUndefined();
    expect(fireReviewer(member, "gm", { ...room, campaignId: "other" })).toBeUndefined();
    expect(fireReviewer(undefined, undefined, room)).toBeUndefined();
  });
});
