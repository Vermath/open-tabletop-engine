import { describe, expect, it } from "vitest";
import { areaSpellMap, areaSpellProfile, moonbeamProfile } from "./area-spell-map.js";
import { moonbeamArea, sweepMoonbeam, zoneEntry } from "./combat-zone-geometry.js";
import { gridCellCenter } from "./scene-grid.js";
import type { Token, VisionPoint, Wall } from "./types.js";

const map = { id: "scn", gridSize: 50, gridType: "square" as const, walls: [] as Wall[] };
const p = (x: number, y = 100) => ({ x, y });
const piece = ({ x, y }: VisionPoint, elevation = 0) =>
  ({ sceneId: "scn", id: x + "@" + elevation, actorId: "actor", x: x - 25, y: y - 25, width: 50, height: 50, elevation }) as Token;
const start = p(50);
const end = p(450);
const center = p(250);

describe("ongoing combat areas", () => {
  it("checks altitude inside the full height of the Moonbeam cylinder", () => {
    const spell = areaSpellProfile({ type: "spell", systemId: "dnd-5e-srd", data: {
      compendiumId: "moonbeam", level: 2, damageType: "radiant", action: "action", range: "120 ft",
      area: { shape: "cylinder", radiusFt: 5, heightFt: 40 }, damageFormula: "2d10",
      concentration: true, save: { ability: "constitution", success: "half" },
    } });
    expect(spell).toEqual(moonbeamProfile);
    const tokens = [-5, 0, 25, 40, 45].map(z => piece(center, z));
    const cast = areaSpellMap(map, piece(start), spell!, center, tokens)!;
    expect(cast.targets.map(row => row.token.elevation)).toEqual([0, 25, 40]);
    expect(cast.area).toEqual(moonbeamArea(map, center));
  });

  it("reacts to confirmed legs or a known arrival, never to a shortcut through a hazard", () => {
    const beam = moonbeamArea(map, center);
    const token = piece(end);
    expect(zoneEntry(map, beam, token, start)).toBeUndefined();
    expect(zoneEntry(map, beam, token, start, [start, end])).toMatchObject({ x: 225, y: 75 });
    expect(zoneEntry(map, beam, token, start, [start, p(50, 200), p(450, 200), end])).toBeUndefined();
    expect(zoneEntry(map, beam, piece(center), start)).toMatchObject({ id: "250@0" });
    expect(zoneEntry(map, beam, piece(center), p(240))).toBeUndefined();
    expect(zoneEntry(map, beam, piece(center), p(240), [p(240), end, center])).toBeDefined();
    expect(zoneEntry(map, beam, piece(center, 41), start, undefined, true)).toBeUndefined();
  });

  it.each(["line", "cone"] as const)("covers complete passages through a %s", templateShape => {
    const shape = { points: [p(250, 25), p(250, 175)], radius: 40, templateShape };
    expect(zoneEntry(map, shape, piece(end), start, [start, end])).toBeDefined();
    const from = p(50, 300), to = p(450, 300);
    expect(zoneEntry(map, shape, piece(to), from, [from, to])).toBeUndefined();
  });

  it("sweeps a beam through creatures, omits prior occupants and checks walls and movement range", () => {
    const tokens = [piece(start), piece(end), piece(center), piece(center, 50), piece(p(900))];
    const sweep = sweepMoonbeam(map, start, end, tokens);
    expect(sweep).toMatchObject({ feet: 40, outOfRange: false, blocked: false });
    expect(sweep.targets.map(row => row.token.id)).toEqual(["450@0", "250@0"]);
    expect(sweepMoonbeam(map, start, p(651), tokens).outOfRange).toBe(true);
    const wall: Wall = { id: "wall", kind: "wall", x1: 100, y1: 0, x2: 100, y2: 300, blocksMovement: true, blocksVision: true };
    expect(sweepMoonbeam({ ...map, walls: [wall] }, start, end, []).blocked).toBe(true);
  });

  it.each(["hex-flat", "hex-pointy", "isometric", "dimetric"] as const)("sweeps over intervening %s cells", gridType => {
    const grid = { ...map, gridType };
    const here = (q: number) => gridCellCenter(grid, { q, r: 1 });
    const destination = here(12);
    const sweep = sweepMoonbeam(grid, here(0), destination, [piece(here(6)), piece(here(1)), piece(here(13))]);
    expect(sweep).toMatchObject({ feet: 60, outOfRange: false });
    expect(sweep.targets.map(row => row.token.id)).toEqual([piece(here(6)).id, piece(here(13)).id]);
  });
});
