import { describe, expect, it } from "vitest";
import {
  createTimestamped, followerRanges, followerRoutes, gridCellAt, gridCellCenter, movementRange,
  seedState, tokenCenter, type MovementGroupMode, type Scene, type Token, type VisionPoint,
} from "./index.js";

const state = seedState();
const scene: Scene = { ...state.scenes[0]!, width: 650, height: 550, gridType: "square", gridSize: 50,
  walls: [], fog: [], lights: [], difficultTerrain: [], visibilityMode: "fog" };
const leader: Token = { ...state.tokens[0]!, x: 100, y: 100, width: 50, height: 50 };
const ally = { ...leader, y: 150, id: "second" };
const rear = { ...leader, y: 200, id: "rear" };
const settings = { budget: 30, dash: false, via: [] };
const end = { x: 275, y: 125 };
const landing = (point: VisionPoint, token: Token) => ({ ...token, x: point.x - token.width / 2, y: point.y - token.height / 2 });

function plan(mode: MovementGroupMode, party = [ally, rear], target = end, map = scene, budget = 30) {
  const route = movementRange(map, leader, { ...settings, budget }).routeTo(target)!;
  const fields = followerRanges(map, party, budget, false);
  return followerRoutes(map, leader, route, mode, fields);
}

describe("marching order", () => {
  it("keeps relative positions or fits each follower into the trail in order", () => {
    const group = plan("formation");
    expect(group.map(({ route }) => route?.points.at(-1))).toEqual([{ x: 275, y: 175 }, { x: 275, y: 225 }]);
    expect(group.map(({ route }) => route?.cost)).toEqual([15, 15]);
    const line = plan("single-file");
    expect(line.map(({ route }) => route?.points.at(-1))).toEqual([{ x: 225, y: 125 }, { x: 175, y: 125 }]);
    expect(line.map(({ route }) => route?.cost)).toEqual([12.07, 12.07]);
    const short = plan("single-file", [ally, rear], { x: 175, y: 125 });
    expect(short.map(({ route }) => route?.points.at(-1))).toEqual([tokenCenter(leader), tokenCenter(ally)]);
    expect(() => followerRanges(scene, Array(6).fill(ally), 20, false)).toThrow();
  });

  it("prices each member's terrain independently and denies a formation that cannot fit through a gate", () => {
    const walls = [{ id: "gate", x1: 200, x2: 200, y1: 150, y2: 550, blocksVision: true }];
    const map = { ...scene, walls };
    expect(plan("formation", [ally], end, map, 15)[0]?.issue).toBe("unavailable");
    expect(plan("formation", [ally], end, map, 30)[0]?.route!.cost).toBeGreaterThan(15);
    expect(plan("single-file", [ally], end, map, 15)[0]?.route!.cost).toBeLessThanOrEqual(15);
    const mud = createTimestamped("mud", { sceneId: scene.id, createdByUserId: "gm", label: "Ditch",
      points: [{ x: 150, y: 150 }, { x: 250, y: 150 }, { x: 250, y: 200 }, { x: 150, y: 200 }] });
    const detour = plan("formation", [ally, { ...rear, y: 250 }], end, { ...scene, difficultTerrain: [mud] });
    expect(detour[0]?.route!.cost).toBeGreaterThan(15);
    expect(detour[1]?.route!.cost).toBe(15);
  });

  it("distinguishes holding in place from an occupied slot and does not infer hidden occupancy", () => {
    const first = landing({ x: 225, y: 125 }, ally);
    expect(plan("single-file", [first])[0]?.route).toMatchObject({ points: [tokenCenter(first)], cost: 0 });
    expect(plan("formation", [{ ...ally, y: leader.y }])[0]?.issue).toBe("overlap");
    const huge = { ...ally, y: 250, width: 200, height: 200 };
    expect(plan("single-file", [huge], { x: 175, y: 125 })[0]?.issue).toBe("space");
  });

  it.each(["square", "hex-flat", "hex-pointy", "dimetric", "isometric"] as const)("respects fractional %s calibration", (gridType) => {
    const map = { ...scene, gridType, gridSize: 39.5, gridOrigin: { x: 7.25, y: 5.5 } };
    const cell = gridCellAt(map, { x: 300, y: 250 });
    const center = (q: number, r: number) => gridCellCenter(map, { q: cell.q + q, r: cell.r + r });
    const piece = { ...leader, width: map.gridSize, height: map.gridSize };
    const guide = landing(center(0, 0), piece);
    const scout = landing(center(0, 1), { ...piece, id: "scout" });
    const route = movementRange(map, guide, settings).routeTo(center(3, 0))!;
    const fields = followerRanges(map, [scout], 30, false);
    expect(followerRoutes(map, guide, route, "formation", fields)[0]?.route?.points.at(-1)).toEqual(center(3, 1));
    expect(followerRoutes(map, guide, route, "single-file", fields)[0]?.route?.points.at(-1)).toEqual(center(2, 0));
  });

  it("spaces gridless bodies continuously along a long segment and retains exact fractional endpoints", () => {
    const map = { ...scene, gridType: "gridless" as const };
    const target = { x: 351.75, y: 125 };
    const second = { ...ally, width: 100 };
    const line = plan("single-file", [second, rear], target, map, 350);
    expect(line.map(({ route }) => route?.points.at(-1))).toEqual([{ x: 276.75, y: 125 }, { x: 201.75, y: 125 }]);
    const shape = plan("formation", [ally], target, map, 350);
    expect(shape[0]?.route?.points.at(-1)).toEqual({ x: 351.75, y: 175 });
  });

  it("fails closed if a follower would cross an unseen strip even with a legal leader path", () => {
    const route = movementRange(scene, leader, settings).routeTo(end)!;
    const limits = { fogActive: true, polygons: [] };
    const fields = followerRanges(scene, [ally], 30, false, limits);
    expect(followerRoutes(scene, leader, route, "formation", fields)[0]).toEqual({ token: ally, issue: "unavailable" });
  });
});
