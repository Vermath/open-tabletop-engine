import { describe, expect, it } from "vitest";
import { checkFoundryDraft, type FoundryActor, type FoundryScene } from "./foundry-world.js";
import { canonicalSceneLight, computeLightVisionPolygons, lightZonesOrdered } from "./vision.js";

const scene: FoundryScene = {
  width: 1000, height: 600, gridType: "square", gridSize: 50, showGrid: true, visibilityMode: "dynamic",
  walls: [{ kind: "door", x1: 5, y1: 50, x2: 500, y2: 50, open: false, locked: true, blocksMovement: true, blocksVision: true }],
  lights: [{ kind: "light", x: 100, y: 100, brightRadius: 50, dimRadius: 125, radius: 125, intensity: 1, color: "#aadd11", shadows: true }],
  tokens: [{ name: "Watch", x: 0, y: 0, width: 50, height: 50, rotation: 0, hidden: true, locked: false, visionEnabled: true, visionRadius: 75, disposition: "hostile" }],
  tiles: [{ label: "Post", x: 20, y: 0, width: 20, height: 25, imageAssetId: "img_post", hidden: false }]
};
const actor: FoundryActor = {
  type: "character", hp: { current: 9, max: 12 }, attributes: { wisdom: 16 },
  spellSlots: { level2: { current: 0, max: 2 } }, items: [{ name: "Lantern", quantity: 1, type: "equipment" }]
};
const validate = (kind: string, data: unknown) => () => checkFoundryDraft({ kind, name: "Draft", data });

describe("Foundry adapter draft boundary", () => {
  it.each([
    [0, 125, ["dim"]], [125, 0, ["bright"]], [125, 50, ["bright"]],
    [125, 125, ["bright"]], [50, 125, ["dim", "bright"]],
  ] as const)("retains the lit area and its exact visible bands for bright %i and dim %i", (brightRadius, dimRadius, levels) => {
    const imported = { ...scene.lights[0]!, id: "source", brightRadius, dimRadius };
    const stored = canonicalSceneLight(imported);
    expect(canonicalSceneLight(stored)).toBe(stored);
    expect(lightZonesOrdered(stored)).toBe(true);
    const map = { ...scene, walls: [{ ...scene.walls[0]!, id: "wall" }] };
    const polygons = computeLightVisionPolygons(map, stored);
    expect(polygons.map(({ lightLevel }) => lightLevel)).toEqual(levels);
    expect(polygons).toEqual(computeLightVisionPolygons(map, imported));
  });

  it("accepts inert plain text and rejects rendered markup, hidden attributes or foreign permissions at any depth", () => {
    expect(validate("journal", { body: "Data: day 7\nStorm and waves." })).not.toThrow();
    for (const body of ["<p>Embedded HTML</p>", "![x](external.png)", "data:image/svg+xml;base64,anything", "javascript:run()", "x\u0007"]) {
      expect(validate("journal", { body })).toThrow();
    }
    expect(validate("actor", actor)).not.toThrow();
    for (const partial of [
      { ownerUserId: "someone" }, { hp: { current: 14, max: 8 } }, { attributes: { wisdom: "16" } },
      { spellSlots: { level10: { current: 2, max: 2 } } }, { items: [{ ...actor.items[0], macro: "untrusted" }] },
    ]) expect(validate("actor", { ...actor, ...partial })).toThrow();
    expect(validate("toString", {})).toThrow();
    expect(validate("rollable_table", { category: "loot", entries: [{ text: "Raft", weight: 3, url: "foreign" }] })).toThrow();
  });

  it("validates geometric relationships and rejects injected scene activation, membership and embedded metadata", () => {
    expect(validate("scene", scene)).not.toThrow();
    for (const partial of [
      { active: true }, { width: 12.5 }, { gridSize: Infinity }, { backgroundAssetId: "../upload" },
      { tokens: [{ ...scene.tokens[0], x: 980 }] }, { tokens: [{ ...scene.tokens[0], metadata: {} }] },
      { tokens: [{ ...scene.tokens[0], ownerUserIds: ["foreign"] }] }, { tiles: [{ ...scene.tiles[0], y: 590 }] },
      { walls: [{ ...scene.walls[0], open: true }] }, { walls: [{ ...scene.walls[0], x1: 500 }] },
      { lights: [{ ...scene.lights[0], x: -2 }] }, { lights: [{ ...scene.lights[0], radius: 750 }] }
    ]) expect(validate("scene", { ...scene, ...partial })).toThrow();
  });

  it("charges combined sight work before scene or token identifiers are assigned", () => {
    const walls = Array.from({ length: 450 }, (_, index) => ({ ...scene.walls[0]!, x1: index / 10 }));
    expect(validate("scene", { ...scene, walls })).toThrow(/vision budget/);
    expect(validate("scene", { ...scene, walls, lights: [], tokens: [] })).not.toThrow();
  });
});
