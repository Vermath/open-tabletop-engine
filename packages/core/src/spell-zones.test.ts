import { describe, expect, it } from "vitest";
import { areaSpellMap, areaSpellProfile } from "./area-spell-map.js";
import { spellPatternPoint, spellPatternProblem } from "./area-spell-pattern.js";
import { movementGeometry } from "./movement-geometry.js";
import { pushedAway, spellPlacement } from "./spell-movement.js";
import { alliedPieces, crossesZone, spellZoneRegion, stayingSpellProfile, sweptByZone, walkedScene, zoneTerrain } from "./spell-zones.js";
import type { CustomSpellArea } from "@open-tabletop/api-contracts";
import type { Scene, Token, VisionPoint } from "./types.js";

const scene = { id: "map", gridType: "square", gridSize: 50, width: 1200, height: 800, walls: [], updatedAt: "" } as unknown as Scene;
const token = (id: string, x: number, y: number, size = 50, extra: Partial<Token> = {}) =>
  ({ id, sceneId: "map", actorId: id, layer: "player", x, y, width: size, height: size, disposition: "neutral", ...extra }) as Token;
const wall = (x1: number, y1: number, x2: number, y2: number) => ({ id: "w", sceneId: "map", x1, y1, x2, y2, kind: "wall", blocksVision: true, blocksMovement: true }) as unknown as Scene["walls"][number];
const at = (x: number, y: number): VisionPoint => ({ x, y });

const web = { level: 2, range: "60 ft", action: "action", area: "20-foot cube", save: { ability: "dexterity" }, concentration: true };
const fire = { level: 4, range: "120 ft", action: "action", damageFormula: "5d8", damageType: "fire", save: { ability: "dexterity", success: "half" }, concentration: true };
const guardians = { level: 3, range: "self", action: "action", area: "15-foot emanation", damageFormula: "3d8", save: { ability: "wisdom", success: "half" }, concentration: true };

describe("spells that stay", () => {
  it("recognises only the spell as printed", () => {
    expect(stayingSpellProfile("web", web)).toMatchObject({ shape: "cube", length: 20, harmless: true, condition: "restrained", ability: "dexterity" });
    for (const change of [{ level: 3 }, { range: "90 ft" }, { area: "30-foot cube" }, { concentration: false }, { save: { ability: "strength" } }, { action: "bonus" }]) {
      expect(stayingSpellProfile("web", { ...web, ...change }), JSON.stringify(change)).toBeUndefined();
    }
    expect(stayingSpellProfile("toString", web)).toBeUndefined();
    expect(areaSpellProfile({ systemId: "dnd-5e-srd", type: "spell", data: { ...web, compendiumId: "web", atWill: true } })).toBeUndefined();
  });

  it("fills whole squares with a web and leaves the neighbours alone", () => {
    const { touches } = spellZoneRegion(scene, { id: "web" }, at(500, 300))!;
    expect([350, 400, 550, 600].map(x => touches(token("t", x, 300)))).toEqual([false, true, true, false]);
    expect(touches(token("up", 450, 300, 50, { elevation: 20 }))).toBe(true);
    expect(touches(token("high", 450, 300, 50, { elevation: 25 }))).toBe(false);
    expect(spellZoneRegion(scene, { id: "grease" }, at(500, 300))!.touches(token("flying", 450, 300, 50, { elevation: 5 }))).toBe(false);
  });

  it("measures an emanation from the edge of the creature it surrounds", () => {
    const small = token("cleric", 500, 300), large = token("ogre", 500, 300, 100);
    const reach = (anchor: Token, x: number) =>
      spellZoneRegion(scene, { id: "spirit-guardians" }, at(anchor.x + anchor.width / 2, anchor.y + anchor.width / 2), anchor)!.touches(token("t", x, 300));
    expect([300, 350, 650, 700].map(x => reach(small, x))).toEqual([false, true, true, false]);
    expect([650, 700, 750].map(x => reach(large, x))).toEqual([true, true, false]);
    expect(reach(small, 500)).toBe(true); // Someone sharing the square.
    expect(spellZoneRegion(scene, { id: "spirit-guardians" }, at(0, 0))).toBeUndefined();
  });

  it("leaves the caster's own side alone, and never assumes that a neutral stranger is on it", () => {
    const side = (disposition: Token["disposition"], ownerUserIds: string[] = []) => token(disposition + ownerUserIds, 0, 0, 50, { disposition, ownerUserIds });
    expect(alliedPieces(side("friendly", ["a"]), side("friendly", ["b"]))).toBe(true);
    expect(alliedPieces(side("friendly"), side("hostile"))).toBe(false);
    expect(alliedPieces(side("neutral", ["a"]), side("neutral", ["b"]))).toBe(false);
    expect(alliedPieces(side("neutral", ["a"]), side("neutral", ["a", "b"]))).toBe(true);
    // A GM who runs both sides hasn't made them friends.
    expect(alliedPieces(side("friendly", ["gm"]), side("hostile", ["gm"]))).toBe(false);
  });

  it("burns along the wall and on its hot side only", () => {
    const wallOf = (flip?: true) => spellZoneRegion(scene, { id: "wall-of-fire", end: at(700, 300), ...(flip && { flip }) }, at(400, 300))!;
    const beside = token("t", 500, 300), across = token("t", 500, 275), above = token("t", 500, 250);
    expect([beside, across, above].map(wallOf().touches)).toEqual([false, true, false]);
    expect([beside, across, above].map(wallOf().holds)).toEqual([true, true, false]);
    expect([beside, across, above].map(wallOf(true).holds)).toEqual([false, true, true]);
    expect([350, 400, 450].map(y => wallOf().holds(token("t", 500, y)))).toEqual([true, false, false]);
    expect(wallOf().holds(token("past", 750, 300))).toBe(false);
  });

  it("closes the wall into a ring that is hot inside or out", () => {
    const ring = (flip?: true) => spellZoneRegion(scene, { id: "wall-of-fire", ring: true, ...(flip && { flip }) }, at(500, 300))!;
    const middle = token("m", 475, 275), outside = token("o", 625, 275), far = token("f", 750, 275);
    expect([middle, outside, far].map(ring().holds)).toEqual([true, false, false]);
    expect([middle, outside, far].map(ring(true).holds)).toEqual([false, true, false]);
  });

  it("finds a runner who passed straight through, but only on a checked route", () => {
    const region = spellZoneRegion(scene, { id: "grease" }, at(500, 300))!;
    const runner = token("t", 700, 275);
    expect(crossesZone(scene, region, runner, at(325, 300))).toBe(false);
    expect(crossesZone(scene, region, runner, at(325, 300), [at(400, 300)])).toBe(true);
    expect(crossesZone(scene, region, { ...runner, x: 500 }, at(500, 300))).toBe(false); // Already in it.
  });

  it("reaches whoever the moving area arrives at, once", () => {
    const cleric = token("cleric", 600, 300);
    const regionAt = (center: VisionPoint) => spellZoneRegion(scene, { id: "spirit-guardians" }, center, cleric);
    const pieces = [token("near", 100, 300), token("between", 350, 300), token("ahead", 750, 300)];
    const path = { from: at(125, 325), to: at(625, 325) };
    expect(sweptByZone(scene, regionAt, path, pieces).map(row => row.id)).toEqual(["ahead"]);
    expect(sweptByZone(scene, regionAt, { ...path, checked: [at(125, 325)] }, pieces).map(row => row.id)).toEqual(["between", "ahead"]);
    // Walking together keeps the same distance.
    expect(sweptByZone(scene, regionAt, path, [token("friend", 650, 300)], new Map([["friend", at(175, 325)]]))).toEqual([]);
  });

  it("turns webs into slow ground and leaves fire out of it", () => {
    const zones = [{ id: "a", sceneId: "map", point: at(500, 300), spell: { id: "web" } }, { id: "b", sceneId: "map", point: at(100, 100), spell: { id: "insect-plague" } },
      { id: "c", sceneId: "map", point: at(100, 100), spell: { id: "cloudkill" } }, { id: "d", sceneId: "other", point: at(1, 1), spell: { id: "web" } }];
    const terrain = zoneTerrain(scene, zones);
    expect(terrain.map(row => row.id)).toEqual(["a", "b"]);
    expect(terrain[0]!.points).toEqual([at(400, 200), at(600, 200), at(600, 400), at(400, 400)]);
    expect(terrain[1]!.points.length).toBeLessThanOrEqual(64);
  });

  it("slows the ground around a piece whose aura moves with it, but never that piece", () => {
    const profile: CustomSpellArea = { shape: "emanation", length: 10, rule: { rounds: 10, concentration: true, triggers: ["end"], follows: "caster", terrain: true } };
    const caster = token("caster", 475, 275);
    const zones = [{ id: "aura", sceneId: "map", point: at(100, 100), spell: { id: "custom", custom: profile, anchorTokenId: "caster" } }];
    // It is where the piece is, not where the spell was cast. Nobody learns where a hidden one stands.
    expect(zoneTerrain(scene, zones)).toEqual([]);
    const [region] = zoneTerrain(scene, zones, [caster]);
    const xs = region!.points.map((point) => point.x);
    expect([Math.min(...xs), Math.max(...xs)].map(Math.round)).toEqual([375, 625]);
    const map = walkedScene({ ...scene, walls: [], width: 1000, height: 600 } as unknown as Scene, zones, [caster]);
    const step = (id: string) => movementGeometry(map, token(id, 475, 275)).step(at(500, 300), at(550, 300))?.cost;
    expect([step("caster"), step("other")]).toEqual([5, 10]);
  });
});

describe("aiming them", () => {
  it("snaps a web to the grid and keeps a wall within its length", () => {
    const profile = stayingSpellProfile("web", web)!, flames = stayingSpellProfile("wall-of-fire", fire)!;
    expect(spellPatternPoint(scene, profile, [], at(512, 281))).toEqual(at(500, 300));
    expect(spellPatternProblem(scene, flames, [at(100, 100), at(700, 100)])).toBeUndefined();
    expect(spellPatternProblem(scene, flames, [at(100, 100), at(750, 100)])).toContain("60 ft");
    expect(spellPatternProblem(scene, flames, [at(100, 100), at(100, 100)])).toContain("other end");
  });

  it("shows who a wall burns as it appears and leaves the caster's side out of the guardians' reach", () => {
    const caster = token("caster", 100, 300, 50, { disposition: "friendly" });
    const tokens = [caster, token("in", 500, 275), token("beside", 500, 325), token("friend", 150, 300, 50, { disposition: "friendly" }), token("foe", 200, 300)];
    const map = areaSpellMap(scene, caster, stayingSpellProfile("wall-of-fire", fire)!, at(400, 300), tokens, [at(700, 300)])!;
    expect(map.targets.map(row => row.token.id)).toEqual(["in"]);
    expect(map).toMatchObject({ outOfRange: false, blocked: false });
    const around = areaSpellMap(scene, caster, stayingSpellProfile("spirit-guardians", guardians)!, at(125, 325), tokens)!;
    expect(around.targets.map(row => row.token.id)).toEqual(["foe"]);
  });

  it("only lands a teleport on a free square in sight", () => {
    const profile = stayingSpellProfile("misty-step", { level: 2, range: "self", action: "bonus", teleportsFt: 30 })!;
    const caster = token("caster", 100, 300), other = token("other", 200, 300);
    const place = (x: number, walls: Scene["walls"] = []) => spellPlacement({ ...scene, walls }, caster, profile, at(x, 325), [caster, other]);
    expect(place(160)).toMatchObject({ x: 150, y: 300, distance: 5 });
    expect(place(160).problem).toBeUndefined();
    expect(place(225).problem).toBe("Choose an empty square.");
    expect(place(125).problem).toBe("Choose an empty square.");
    expect(place(500).problem).toBe("Choose a square within 30 ft.");
    expect(place(325, [wall(300, 0, 300, 800)]).problem).toBe("Choose a square the caster can see.");
  });

  it("sets a Large piece down on whole squares inside the map", () => {
    const profile = stayingSpellProfile("conjure-animals", { level: 3, range: "60 ft", action: "action", damageFormula: "3d10", damageType: "slashing",
      save: { ability: "dexterity" }, concentration: true })!;
    const caster = token("caster", 100, 0);
    expect(spellPlacement(scene, caster, profile, at(310, 10), [caster])).toMatchObject({ x: 250, y: 0, width: 100 });
  });
});

describe("pushing", () => {
  const from = at(125, 325);
  it("goes straight or diagonally away, square by square", () => {
    expect(pushedAway(scene, token("t", 150, 300), from, 10, [])).toEqual({ feet: 10, x: 250, y: 300 });
    expect(pushedAway(scene, token("t", 150, 250), from, 10, [])).toEqual({ feet: 10, x: 250, y: 150 });
    expect(pushedAway(scene, token("t", 100, 300), from, 10, [])).toBeUndefined();
  });

  it("stops at the edge, a wall or another creature", () => {
    expect(pushedAway(scene, token("t", 1100, 300), at(1075, 325), 10, [])).toMatchObject({ feet: 5, x: 1150 });
    expect(pushedAway(scene, token("t", 1150, 300), at(1125, 325), 10, [])).toBeUndefined();
    expect(pushedAway({ ...scene, walls: [wall(250, 0, 250, 800)] }, token("t", 150, 300), from, 10, [])).toMatchObject({ feet: 5 });
    expect(pushedAway(scene, token("t", 150, 300), from, 10, [token("blocker", 200, 300)])).toBeUndefined();
    expect(pushedAway(scene, token("t", 150, 300), from, 10, [token("flyer", 200, 300, 50, { elevation: 30 })])).toMatchObject({ feet: 10 });
  });
});
