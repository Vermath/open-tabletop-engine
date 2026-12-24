import { describe, expect, it } from "vitest";
import { damageLook, maxMomentMarks, momentAreaOutline, momentImpactMs, parseMapMoment, type MapMoment } from "./map-moments.js";

const mark = { at: { x: 50, y: 60 }, size: 50, result: "hit" as const };
const moment: MapMoment = { kind: "bolt", look: "fire", sceneId: "scene", from: { x: 10, y: 10 }, marks: [mark] };

describe("map moments", () => {
  it("keeps only known fields", () => {
    const area = { shape: "circle" as const, points: [{ x: 1, y: 2 }, { x: 3, y: 2 }], radius: 2 };
    expect(parseMapMoment({ ...moment, actorName: "Secret", marks: [{ ...mark, hp: 4, down: true }], areas: [{ ...area, note: "x" }] }))
      .toEqual({ ...moment, marks: [{ ...mark, down: true }], areas: [area] });
    expect(parseMapMoment({ kind: "fizzle", look: "arcane", sceneId: "scene", from: { x: 1, y: 1 }, marks: [] })).toBeDefined();
  });

  it.each([
    null, [], {}, { ...moment, kind: "laser" }, { ...moment, look: "__proto__" }, { ...moment, sceneId: "" }, { ...moment, marks: [] },
    { ...moment, from: { x: "1", y: 2 } }, { ...moment, from: null }, { ...moment, marks: [{ ...mark, size: 0 }] },
    { ...moment, marks: [{ ...mark, at: { x: Infinity, y: 1 } }] }, { ...moment, marks: [{ ...mark, result: "saved" }] },
    { ...moment, marks: Array.from({ length: maxMomentMarks + 1 }, () => mark) },
    { ...moment, areas: [{ shape: "polygon", points: [{ x: 1, y: 1 }, { x: 2, y: 2 }], radius: 1 }] }, { ...moment, areas: {} },
  ])("drops a malformed moment %#", (input) => expect(parseMapMoment(input)).toBeUndefined());

  it("chooses a look from the damage and lands ranged blows after their flight", () => {
    expect(["Cold", "piercing/poison", "slashing", "constructor", undefined].map((type) => damageLook(type))).toEqual(["frost", "poison", "steel", "steel", "steel"]);
    expect(damageLook("slashing", "arcane")).toBe("arcane");
    expect(momentImpactMs(moment)).toBeGreaterThan(momentImpactMs({ ...moment, from: undefined }));
  });

  it("outlines cones and lines", () => {
    const points = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    expect(momentAreaOutline({ shape: "cone", points, radius: 10 })).toEqual([points[0], { x: 10, y: 5 }, { x: 10, y: -5 }]);
    expect(momentAreaOutline({ shape: "line", points, radius: 2 })).toEqual([{ x: 0, y: 2 }, { x: 10, y: 2 }, { x: 10, y: -2 }, { x: 0, y: -2 }]);
    expect(momentAreaOutline({ shape: "circle", points, radius: 10 })).toEqual([]);
  });
});
