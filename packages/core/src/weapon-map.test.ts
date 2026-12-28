import { describe, expect, it } from "vitest";
import { gridCellCenter } from "./scene-grid.js";
import type { Scene, Token, Wall } from "./types.js";
import { describeWeaponPath, monsterAttackRanges, weaponCover, weaponDistance, weaponRanges } from "./weapon-map.js";

const grid = { gridType: "square", gridSize: 50 } as const;
const piece = (id: string, x: number, y: number) => ({ id, x: x - 25, y: y - 25, width: 50, height: 50 }) as Token;

describe("measuring weapon attacks", () => {
  it("allows melee or thrown, measures Reach, and does not guess at unsupported ranges", () => {
    expect(weaponRanges({ data: { weaponKind: "melee", range: "30/120", properties: ["Thrown"] } })).toEqual([
      { mode: "melee", normal: 5, maximum: 5 }, { mode: "thrown", normal: 30, maximum: 120 },
    ]);
    expect(weaponRanges({ data: { weaponKind: "melee", properties: ["reach"] } })).toEqual([{ mode: "melee", normal: 10, maximum: 10 }]);
    expect(weaponRanges({ data: { weaponKind: "ranged", range: "Range 80 / 320 ft." } })).toEqual([
      { mode: "ranged", normal: 80, maximum: 320 },
    ]);
    for (const range of ["0/90", "40/20", "-12", "80/240 miles", "up to 30", 80, null]) {
      expect(weaponRanges({ data: { weaponKind: "ranged", range } })).toEqual([]);
    }
  });

  it("uses measured monster reach and range without guessing through form or target restrictions", () => {
    const melee = { mode: "melee", normal: 15, maximum: 15 };
    const ranged = { mode: "ranged", normal: 20, maximum: 60 };
    expect(monsterAttackRanges("reach 15 ft.")).toEqual([melee]);
    expect(monsterAttackRanges("20/60 ft.")).toEqual([ranged]);
    expect(monsterAttackRanges("reach 15 ft. or range 20/60 ft.")).toEqual([melee, ranged]);
    expect(monsterAttackRanges("REACH 15 feet or 20/60 ft")).toEqual([melee, ranged]);
    expect(monsterAttackRanges("90 ft.")).toEqual([{ mode: "ranged", normal: 90, maximum: 90 }]);
    for (const invalid of ["reach 5 ft.; bear form only", "reach 5 ft. or special", "5 ft.", "40/20 ft.", "10 ft. cone", 5, null]) {
      expect(monsterAttackRanges(invalid)).toEqual([]);
    }
  });

  it("counts diagonal neighbors, occupied squares, elevation and the exact step of an opportunity", () => {
    const small = piece("a", 75, 75), other = piece("b", 125, 125);
    expect(weaponDistance(grid, small, other)).toBe(5);
    expect(weaponDistance(grid, small, { ...other, elevation: 15 })).toBe(15);
    const large = { ...small, width: 100, height: 100 };
    expect(weaponDistance(grid, large, piece("b", 175, 175))).toBe(5);
    expect(weaponDistance(grid, piece("b", 175, 175), large)).toBe(5);
    expect(weaponDistance(grid, large, other, { x: 225, y: 175 })).toBe(10);
  });

  it.each(["hex-flat", "hex-pointy", "dimetric", "isometric"] as const)("uses calibrated %s cells", gridType => {
    const map = { ...grid, gridType, gridOrigin: { x: 38, y: 13 } };
    const start = gridCellCenter(map, { q: 1, r: 0 }), end = gridCellCenter(map, { q: 8, r: 0 });
    expect(weaponDistance(map, piece("a", start.x, start.y), piece("b", end.x, end.y))).toBe(35);
    const giant = { ...piece("a", start.x, start.y), x: start.x - 75, y: start.y - 75, width: 150, height: 150 };
    const small = piece("b", end.x, end.y);
    expect(weaponDistance(map, giant, small)).toBe(30);
    expect(weaponDistance(map, small, giant)).toBe(30);
    expect(weaponDistance(map, giant, { ...giant, x: end.x - 75, y: end.y - 75 })).toBe(25);
    const adjacent = gridCellCenter(map, { q: 3, r: 0 });
    expect(weaponDistance(map, giant, small, adjacent)).toBe(5);
    expect(weaponDistance(map, giant, { ...small, elevation: 15 }, adjacent)).toBe(15);
    expect(weaponDistance(map, giant, small, start)).toBe(0);
  });

  it("derives AC from unobstructed paths, distinguishing transparent walls, fog walls and pair-specific rulings", () => {
    const a = piece("a", 100, 100), b = piece("b", 200, 100);
    const wall: Wall = { id: "w", x1: 150, y1: 0, x2: 150, y2: 200, blocksVision: true, blocksMovement: true };
    const level = (details: Partial<Wall>) => weaponCover({ walls: [{ ...wall, ...details }] }, a, b);
    expect(level({ blocksVision: false })).toMatchObject({ level: "total", bonus: 0 });
    expect(level({ blocksMovement: false })).toMatchObject({ level: "none", lineOfSight: false });
    expect(level({ x1: 100, x2: 100 }).onWall).toBe(true);
    expect(level({ y2: 100 })).toMatchObject({ level: "half", bonus: 2 });
    expect(level({ y2: 112 })).toMatchObject({ level: "three_quarters", bonus: 5 });
    const scene = { walls: [wall], coverOverrides: [{ sourceTokenId: a.id, targetTokenId: b.id, level: "half" }] } as Scene;
    const ruling = weaponCover(scene, a, b);
    expect(ruling).toMatchObject({ level: "half", manual: true, lineOfSight: false });
    expect(describeWeaponPath({ mode: "melee", normal: 10, maximum: 10 }, 10, ruling)).toBe("10 ft · 10 ft reach · GM ruling · half cover (+2 AC)");
    expect(weaponCover(scene, b, a)).toMatchObject({ level: "total", manual: false });
  });
});
