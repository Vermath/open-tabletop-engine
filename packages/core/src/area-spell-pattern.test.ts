import { describe, expect, it } from "vitest";
import { areaSpellMap, spellMapProblem, spellPatternPoint, spellPatternProblem, type AreaSpellProfile } from "./area-spell-map.js";
import type { Scene, Token, VisionPoint, Wall } from "./types.js";

const scene = {
  id: "court", width: 2000, height: 1200, gridSize: 50, gridType: "square", walls: [] as Wall[],
} satisfies Partial<Scene>;
const piece = (id: string, x: number, y: number, elevation = 0) =>
  ({ id, actorId: id, sceneId: "court", x: x - 25, y: y - 25, width: 50, height: 50, elevation }) as Token;
const caster = piece("caster", 175, 375);
const storm: AreaSpellProfile = {
  id: "fire-storm", shape: "cube", range: 150, length: 10, level: 7, pointLimit: 10,
  ability: "dexterity", damageType: "fire", evocation: true, half: true,
};
const swarm: AreaSpellProfile = { ...storm, shape: "circle", range: 5280, length: 40, level: 9, id: "meteor-swarm", pointLimit: 4 };
const wave: AreaSpellProfile = { ...storm, pointLimit: undefined, range: 0, length: 15, level: 1, id: "thunderwave" };

describe("spell pattern geometry", () => {
  it("fits the first cube to this grid and later cubes to adjacent ten-foot faces", () => {
    const shifted = { ...scene, gridOrigin: { x: -11, y: 19 } };
    const first = spellPatternPoint(shifted, storm, [], { x: 542, y: 471 });
    expect(first).toEqual({ x: 539, y: 469 });
    const east = spellPatternPoint(shifted, storm, [first], { x: 610, y: 459 });
    const south = spellPatternPoint(shifted, storm, [first, east], { x: 557, y: 550 });
    expect(east).toEqual({ x: 639, y: 469 });
    expect(south).toEqual({ x: 539, y: 569 });
    const beyond = spellPatternPoint(shifted, storm, [first], { x: -10, y: 9999 });
    expect(beyond).toEqual({ x: 39, y: 1169 });
    expect(spellPatternProblem(scene, storm, [first, east, south])).toBeUndefined();
  });

  it("requires a face partner for each Fire Storm cube and never accepts overlaps or a lone corner", () => {
    const row = (x: number, y = 350) => ({ x, y });
    expect(spellPatternProblem(scene, storm, [row(250)])).toContain("two to ten");
    expect(spellPatternProblem(scene, storm, [row(250), row(300)])).toContain("overlap");
    expect(spellPatternProblem(scene, storm, [row(250), row(350, 450)])).toContain("face");
    expect(spellPatternProblem(scene, storm, [row(250), row(350), row(650)])).toContain("face");
    expect(spellPatternProblem(scene, storm, [row(250), row(350), row(650), row(750)])).toBeUndefined();
    const ten = Array.from({ length: 10 }, (_, index) => row(100 + index * 100));
    expect(spellPatternProblem(scene, storm, ten)).toBeUndefined();
    expect(spellPatternProblem(scene, storm, [...ten, row(1100)])).toContain("two to ten");
    expect(spellPatternProblem(scene, wave, ten)).toContain("single");
  });

  it("targets four interior cells per cube, skipping boundaries, height and other scenes", () => {
    const first = { x: 500, y: 300 };
    const second = { x: 600, y: 300 };
    const inside = [475, 525, 575, 625].flatMap(x => [275, 325].map(y => piece(x + "/" + y, x, y)));
    const tokens = [...inside, piece("south", 525, 375), piece("west", 425, 325), piece("flying", 525, 325, 11),
      { ...piece("elsewhere", 525, 325), sceneId: "other" }];
    const estimate = areaSpellMap(scene, caster, storm, first, tokens, [second])!;
    expect(estimate.footprints.map(row => row.polygon?.length)).toEqual([4, 4]);
    expect(estimate.targets.map(row => row.token.id)).toEqual(inside.map(row => row.id));
    expect(spellMapProblem({ gridType: "hex-flat" }, storm)).toContain("manual template");
  });

  it("uses the facing edge of Thunderwave and keeps side contacts outside its three by three footprint", () => {
    const point = { x: 600, y: 375 };
    const inside = [225, 275, 325].flatMap(x => [325, 375, 425].map(y => piece(x + "/" + y, x, y)));
    const estimate = areaSpellMap(scene, caster, wave, point, [...inside, caster, piece("left", 125, 375),
      piece("south", 275, 475), piece("past", 375, 375), piece("high", 225, 375, 16)])!;
    expect(estimate.area.polygon).toEqual([{ x: 200, y: 300 }, { x: 350, y: 300 }, { x: 350, y: 450 }, { x: 200, y: 450 }]);
    expect(estimate.targets.map(row => row.token.id)).toEqual(inside.map(row => row.id));
    const diagonal = areaSpellMap(scene, caster, wave, { x: 225, y: 425 }, [piece("close", 225, 425), piece("back", 125, 325)])!;
    expect(diagonal.targets.map(row => row.token.id)).toEqual(["close"]);
    expect(areaSpellMap(scene, caster, wave, { x: 175, y: 375 }, inside)).toBeUndefined();
  });

  it("validates four distinct Meteor Swarm centers and uses the clearest overlapping path once", () => {
    const left = { x: 500, y: 375 };
    const more = [{ x: 700, y: 375 }, { x: 700, y: 425 }, { x: 500, y: 425 }];
    expect(spellPatternProblem(scene, swarm, [left, ...more])).toBeUndefined();
    expect(spellPatternProblem(scene, swarm, [left, ...more, left])).toContain("distinct");
    expect(spellPatternProblem(scene, swarm, [more[0]!, ...more])).toContain("distinct");
    expect(spellPatternProblem(scene, swarm, [{ x: Infinity, y: 0 }, ...more])).toContain("inside");
    const divided = { ...scene, walls: [{ id: "barrier", kind: "wall", x1: 550, x2: 550,
      y1: 0, y2: 1200, blocksMovement: true, blocksVision: false } satisfies Wall] };
    const tokens = [piece("foe", 650, 375)];
    const map = areaSpellMap(divided, caster, swarm, left, tokens, more)!;
    expect(map.footprints).toHaveLength(4);
    expect(map.targets).toMatchObject([{ token: { id: "foe" }, cover: "none" }]);
    expect(map.blocked).toBe(true);
    expect(map.obscured).toBe(false);
    const tooFar: VisionPoint = { x: 60000, y: 425 };
    expect(areaSpellMap(scene, caster, swarm, left, tokens, [tooFar])!.outOfRange).toBe(true);
  });
});
