import { gridCellAt, gridCellCenter, seedState, tokenCenter, type Scene, type Token } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { planLanding } from "./scene-level-landing.js";

const state = seedState();
const scene: Scene = { ...state.scenes[0]!, id: "top", width: 800, height: 600, gridSize: 50, gridOrigin: { x: 7.25, y: 12.5 }, walls: [] };
const token: Token = { ...state.tokens[0]!, width: 50, height: 50 };
const area = { label: "Stair", x: 80, y: 60, width: 240, height: 200 };

describe("level landing placement", () => {
  it.each(["square", "hex-flat", "hex-pointy", "isometric", "dimetric"] as const)("uses the destination %s grid while staying in the landing", (gridType) => {
    const destination = { ...scene, gridType };
    const [moved] = planLanding(destination, area, [token], [])!;
    const center = tokenCenter(moved!);
    expect(center).toEqual(gridCellCenter(destination, gridCellAt(destination, center)));
    expect(moved!.x).toBeGreaterThanOrEqual(area.x);
    expect(moved!.y).toBeGreaterThanOrEqual(area.y);
    expect(moved!.x + token.width).toBeLessThanOrEqual(area.x + area.width);
    expect(moved!.y + token.height).toBeLessThanOrEqual(area.y + area.height);
  });

  it("fits a narrow freeform landing and uses the exact recorded coordinates for undo", () => {
    const tight = { ...area, width: 51, height: 51 };
    expect(planLanding(scene, tight, [token], [])?.[0]).toMatchObject({ x: 80.5, y: 60.5 });
    const restore = new Map([[token.id, { x: 312.5, y: 191.25 }]]);
    expect(planLanding(scene, undefined, [token], [], restore)?.[0]).toMatchObject({ x: 312.5, y: 191.25 });
    const hidden = { ...token, id: "other", sceneId: scene.id, x: 315, y: 200, hidden: true };
    expect(planLanding(scene, undefined, [token], [hidden], restore)).toBeUndefined();
  });
});
