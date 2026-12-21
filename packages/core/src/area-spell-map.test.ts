import { describe, expect, it } from "vitest";
import { areaSpellMap, areaSpellProfile, estimateSpellCover, spellMapProblem } from "./area-spell-map.js";
import { gridCellCenter } from "./scene-grid.js";
import type { Scene, Token, Wall } from "./types.js";

function profile(id = "fireball", area = "20-foot-radius sphere", range = "150 ft") {
  return areaSpellProfile({
    type: "spell", systemId: "dnd-5e-srd", data: {
      compendiumEntryId: id, damageType: "fire", area, range, action: "action", damageFormula: "8d6", level: 3,
      save: { ability: "dexterity", success: "half" },
    },
  });
}
const scene = { id: "scn", gridSize: 50, gridType: "square", walls: [] as Wall[] } satisfies Partial<Scene>;
const piece = (id: string, x: number, y: number, elevation = 0) =>
  ({ sceneId: "scn", id, actorId: id, x: x - 25, y: y - 25, width: 50, height: 50, elevation }) as Token;
const caster = piece("caster", 50, 100);
const fireball = profile()!;
const wall: Wall = { id: "wall", kind: "wall", x1: 300, y1: 0, x2: 300, y2: 400, blocksMovement: true, blocksVision: true };
const point = { x: 400, y: 100 };

describe("spell geometry", () => {
  it("recognizes supported sheet spells and rejects uncalibrated game distances", () => {
    expect(profile("spirit-guardians")).toBeUndefined();
    expect(fireball).toMatchObject({ range: 150, length: 20, shape: "circle", half: true });
    expect(spellMapProblem({ gridType: "gridless" }, fireball)).toContain("calibrated");
    expect(areaSpellMap({ ...scene, gridType: "gridless" }, caster, fireball, point, [])).toBeUndefined();
  });

  it("uses the point for cover, treats sight separately, and includes friendly and hidden pieces only when supplied", () => {
    const tokens = [piece("near", 225, 100), { ...piece("hidden", 525, 100), hidden: true },
      piece("outside", 700, 100), { ...piece("other", 250, 100), sceneId: "other" },
      { ...piece("art", 250, 100), layer: "map" as const }];
    const map = areaSpellMap({ ...scene, walls: [{ ...wall, kind: "window", blocksVision: false }] }, caster, fireball, point, tokens)!;
    expect(map).toMatchObject({ distance: 35, blocked: true, obscured: false, outOfRange: false });
    expect(map.targets.map(row => [row.token.id, row.cover, row.visible])).toEqual([["near", "total", true], ["hidden", "none", true]]);
    const sight = areaSpellMap({ ...scene, walls: [{ ...wall, blocksMovement: false }] }, caster, fireball, point, tokens)!;
    expect(sight).toMatchObject({ blocked: false, obscured: true });
    expect(sight.targets[1]).toMatchObject({ cover: "none", visible: false });
    expect(areaSpellMap(scene, caster, fireball, point, tokens.slice(0, 1))!.targets).toHaveLength(1);
    expect([0, 1, 2, 3, 4, 5].map(estimateSpellCover)).toEqual(["total", "three-quarters", "half", "half", "none", "none"]);
  });

  it("uses height in range and blast checks, and flags origins on barriers", () => {
    const aim = { x: 1550, y: 100 };
    expect(areaSpellMap(scene, caster, fireball, aim, [])!.outOfRange).toBe(false);
    const map = areaSpellMap(scene, { ...caster, elevation: 30 }, fireball, aim, [piece("fly", 1550, 100, 25), piece("rise", 1550, 100, 20)])!;
    expect(map.outOfRange).toBe(true);
    expect(map.targets.map(row => row.token.id)).toEqual(["rise"]);
    expect(areaSpellMap({ ...scene, walls: [wall] }, caster, fireball, { x: 300, y: 90 }, [])!.blocked).toBe(true);
  });

  it.each(["hex-flat", "hex-pointy", "dimetric", "isometric"] as const)("uses the map ruler on %s", gridType => {
    const grid = { ...scene, gridType };
    const start = gridCellCenter(grid, { q: 1, r: 0 });
    const end = gridCellCenter(grid, { q: 8, r: 0 });
    const map = areaSpellMap(grid, piece("hero", start.x, start.y), fireball, end, [piece("hero", start.x, start.y), piece("foe", end.x, end.y)])!;
    expect(map.distance).toEqual(35);
    expect(map.targets.map(row => row.token.id)).toEqual(["foe"]);
  });

  it("aims a fixed-width bolt and fixed-length cone away from the caster", () => {
    const cone = profile("burning-hands", "15-foot cone", "self")!;
    const bolt = profile("lightning-bolt", "100-foot line, 5 feet wide", "self")!;
    const tokens = [caster, piece("near", 185, 162), piece("far", 750, 100), piece("behind", 20, 100)];
    expect(areaSpellMap(scene, caster, cone, point, tokens)!.targets.map(row => row.token.id)).toEqual(["near"]);
    expect(areaSpellMap(scene, caster, bolt, point, tokens)!.targets.map(row => row.token.id)).toEqual(["far"]);
    expect(areaSpellMap(scene, caster, bolt, { x: 50, y: 100 }, tokens)).toBeUndefined();
  });
});
