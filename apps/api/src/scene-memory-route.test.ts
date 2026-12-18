import { seedState, tokenCenter, type Token, type VisionPoint } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { memoryRouteFrames, type VerifiedPath } from "./scene-memory-route.js";

const base = seedState();
const scene = { ...base.scenes[0]!, lights: [], fog: [], walls: [] };
const leader = { ...base.tokens[0]!, x: 50, y: 100, visionRadius: 45 };
const follower = { ...leader, id: "other", x: 200, y: 200, width: 100, height: 50 };
const path = (route: VisionPoint[]): VerifiedPath => ({ budget: 30, dash: false, cost: 30, via: [], route });
const straight = (x: number, y: number, count: number) => Array.from({ length: count }, (_, step) => ({ x: x + step * 50, y }));
const single = path(straight(75, 125, 7));
const frames = (pieces: Token[], checked: VerifiedPath, observers = 1) =>
  memoryRouteFrames(scene, pieces, [leader], checked, observers);

describe("host movement discovery frames", () => {
  it("uses checked cell centers and keeps other visible occupants for roof and lamp checks", () => {
    const pieces = [leader, follower, { ...leader, id: "secret", hidden: true },
      { ...leader, id: "private", layer: "gm" as const }, { ...leader, id: "away", sceneId: "roof" }];
    const copy = structuredClone(pieces);
    const samples = frames(pieces, single);
    expect(samples.map(([piece]) => tokenCenter(piece!))).toEqual(single.route.slice(1, -1));
    for (const sample of samples) {
      expect(sample.map((piece) => piece.id)).toEqual([leader.id, follower.id]);
      expect(sample[1]).toBe(follower);
      expect(sample[0]).not.toBe(leader);
    }
    expect(pieces).toEqual(copy);
  });

  it("follows each confirmed group path by ID even when the leader moves second", () => {
    const checked = { ...single, group: { leaderTokenId: leader.id, mode: "formation" as const, followers: [
      { tokenId: follower.id, route: straight(250, 225, 5), cost: 20 },
    ] } };
    const samples = memoryRouteFrames(scene, [leader, follower], [follower, leader], checked, 2);
    expect(samples[2]?.map(tokenCenter)).toEqual([{ x: 225, y: 125 }, { x: 350, y: 225 }]);
    expect(memoryRouteFrames(scene, [leader, follower], [leader, follower], single, 2)).toEqual([]);
  });

  it("samples a gridless elbow along its legs, with no diagonal interpolation", () => {
    const start = tokenCenter(leader);
    const turn = { x: 275, y: start.y };
    const checked = path([start, turn, { ...turn, y: 300 }]);
    const samples = memoryRouteFrames({ ...scene, gridType: "gridless" }, [leader], [leader], checked, 1);
    const centers = samples.map(([piece]) => tokenCenter(piece!));
    expect(centers).toContainEqual(turn);
    expect(centers.every((point) => point.y === start.y || point.x === turn.x)).toBe(true);
    expect(centers.length).toBeGreaterThan(2);
    expect(centers.length).toBeLessThanOrEqual(11);
  });

  it("caps the whole traversal, falling back to endpoint-only discovery for expensive sight", () => {
    expect(frames([leader], path(single.route.slice(0, 2)))).toEqual([]);
    expect(frames([leader], path(straight(75, 125, 20)))).toHaveLength(11);
    expect(frames([leader], single, 8)).toHaveLength(2);
    expect(frames([leader], single, 17)).toEqual([]);
    expect(frames([leader], single, 0)).toEqual([]);
    const walls = Array.from({ length: 512 }, (_, i) => ({ id: String(i), x1: 230, x2: 230, y1: 10, y2: 250, blocksVision: true }));
    expect(memoryRouteFrames({ ...scene, walls }, [leader], [leader], single, 1)).toEqual([]);
  });
});
