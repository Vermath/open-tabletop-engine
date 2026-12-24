import { describe, expect, it } from "vitest";
import { attackApproach, closeDistance, fallBack, gridTravel, nextCombatTurnPosition, recordTurnMovement, turnMovementUsed, type Combat, type Scene, type Token } from "./index.js";

const scene = { id: "scene", campaignId: "camp", gridType: "square", gridSize: 50, width: 1000, height: 500, walls: [], lights: [] } as unknown as Scene;
function piece(id: string, column: number, row: number, disposition: Token["disposition"] = "friendly") {
  return { id, sceneId: "scene", x: column * 50, y: row * 50, width: 50, height: 50, disposition, layer: "player", metadata: {} } as unknown as Token;
}
const melee = [{ mode: "melee" as const, normal: 5, maximum: 5 }];
const bow = [{ mode: "ranged" as const, normal: 80, maximum: 320 }];
const wall = (id: string, x1: number, y1: number, x2: number, y2: number) => ({ id, x1, y1, x2, y2, blocksMovement: true, blocksVision: true });

describe("getting into range", () => {
  it("attacks from here when nothing is in the way", () => {
    const hero = piece("hero", 2, 2), foe = piece("foe", 3, 3, "hostile");
    expect(attackApproach(scene, hero, foe, melee, { budget: 30, tokens: [hero, foe] })).toMatchObject({ distanceFt: 5, coverBonus: 0 });
    expect(attackApproach(scene, hero, foe, melee, { budget: 30, tokens: [hero, foe] })).not.toHaveProperty("move");
  });

  it("walks only as far as it must and stops beside the target", () => {
    const hero = piece("hero", 1, 2), foe = piece("foe", 6, 2, "hostile");
    const found = attackApproach(scene, hero, foe, melee, { budget: 30, tokens: [hero, foe] });
    expect(found?.move?.route.cost).toBe(20);
    expect(found?.move?.position.x).toBe(250);
    expect(found?.move?.plan).toMatchObject({ budget: 30, dash: false, cost: 20 });
  });

  it("never stops on top of somebody, on bad ground, or out of its movement", () => {
    const hero = piece("hero", 1, 2), foe = piece("foe", 5, 2, "hostile");
    const friends = [1, 2, 3].map((row) => piece("friend" + row, 4, row));
    const found = attackApproach(scene, hero, foe, melee, { budget: 60, tokens: [hero, foe, ...friends], hazard: (spot) => spot.y === 150 });
    const spot = found!.move!.position;
    expect(friends.some((row) => row.x === spot.x && row.y === spot.y)).toBe(false);
    expect(spot.y).not.toBe(150);
    expect(attackApproach(scene, hero, foe, melee, { budget: 10, tokens: [hero, foe] })).toBeUndefined();
    expect(attackApproach(scene, hero, foe, melee, { budget: 0, tokens: [hero, foe] })).toBeUndefined();
  });

  it("backs an archer out of a crowd only when that is free, and still shoots otherwise", () => {
    const archer = piece("archer", 3, 3), foe = piece("foe", 4, 3, "hostile"), far = piece("far", 12, 3, "hostile");
    const found = attackApproach(scene, archer, far, bow, { budget: 30, tokens: [archer, foe, far] });
    expect(found).toMatchObject({ crowded: true });
    expect(found?.move).toBeUndefined();
    expect(attackApproach(scene, archer, far, bow, { budget: 30, tokens: [archer, foe, far], down: new Set(["foe"]) })).toMatchObject({ crowded: false });
  });

  it("steps around a wall that would stop the shot", () => {
    const walled = { ...scene, walls: [wall("w", 250, 0, 250, 200)] } as Scene;
    const archer = piece("archer", 2, 1), far = piece("far", 8, 1, "hostile");
    const found = attackApproach(walled, archer, far, bow, { budget: 30, tokens: [archer, far] });
    expect(found?.move).toBeDefined();
    expect(found?.coverBonus).toBeLessThan(5);
  });

  it("closes the distance around a wall and can fall back", () => {
    const walled = { ...scene, walls: [wall("w", 250, 0, 250, 300)] } as Scene;
    const hero = piece("hero", 4, 1), foe = piece("foe", 5, 1, "hostile");
    const near = closeDistance(walled, hero, foe, { budget: 20, tokens: [hero, foe] });
    expect(near!.position.y).toBeGreaterThan(50);
    expect(closeDistance(scene, piece("hero", 1, 1), piece("foe", 18, 1), { budget: 30, tokens: [] })!.position.x).toBe(350);
    const away = fallBack(scene, piece("goblin", 5, 5, "hostile"), [piece("hero", 3, 5)], { budget: 30, tokens: [piece("hero", 3, 5)] });
    expect(away!.position.x).toBe(550);
  });

  it("does nothing without a measured grid", () => {
    const loose = { ...scene, gridType: "gridless" } as Scene;
    const hero = piece("hero", 1, 2), foe = piece("foe", 2, 2, "hostile");
    expect(attackApproach(loose, hero, foe, melee, { budget: 30, tokens: [hero, foe] })).toBeUndefined();
    expect(closeDistance(loose, hero, foe, { budget: 30, tokens: [hero, foe] })).toBeUndefined();
    expect(fallBack(loose, hero, [foe], { budget: 30, tokens: [hero, foe] })).toBeUndefined();
    expect(gridTravel(loose, hero, { x: 500, y: 100 })).toBe(0);
  });
});

describe("movement this turn", () => {
  const combat = { id: "fight", round: 1, turnIndex: 0, active: true, combatants: [{ id: "c1", tokenId: "hero" }, { id: "c2", tokenId: "foe", defeated: true }, { id: "c3", tokenId: "ally" }] } as unknown as Combat;

  it("adds up steps, gives an undone step back and starts fresh next turn", () => {
    const hero = piece("hero", 1, 1);
    const first = { ...hero, x: 150, metadata: recordTurnMovement(combat, hero, { x: 150, y: 50 }, 10)! };
    expect(turnMovementUsed(combat, first)).toBe(10);
    const second = { ...first, x: 250, metadata: recordTurnMovement(combat, first, { x: 250, y: 50 }, 10)! };
    expect(turnMovementUsed(combat, second)).toBe(20);
    const back = { x: 150, y: 50 };
    // Stepping back is still walking. Undo isn't, however many steps it takes back.
    expect(turnMovementUsed(combat, { ...second, metadata: recordTurnMovement(combat, second, back, 10)! })).toBe(30);
    const undone = { ...second, x: 150, metadata: recordTurnMovement(combat, second, back, 10, true)! };
    expect(turnMovementUsed(combat, undone)).toBe(10);
    expect(turnMovementUsed(combat, { ...undone, metadata: recordTurnMovement(combat, undone, hero, 10, true)! })).toBe(0);
    // An "undo" to somewhere farther than the step it takes back is a walk.
    expect(turnMovementUsed(combat, { ...first, metadata: recordTurnMovement(combat, first, { x: 400, y: 50 }, 25, true)! })).toBe(35);
    expect(JSON.stringify(second.metadata)).not.toMatch(/"[xy]"/);
    expect(turnMovementUsed({ ...combat, round: 2 }, second)).toBe(0);
    expect(recordTurnMovement(combat, piece("ally", 1, 1), { x: 0, y: 0 }, 5)).toBeUndefined();
    expect(gridTravel(scene, hero, { x: 200, y: 150 })).toBe(15);
  });

  it("skips the fallen when the turn moves on", () => {
    expect(nextCombatTurnPosition(combat, 1)).toEqual({ turnIndex: 2, round: 1 });
    expect(nextCombatTurnPosition({ ...combat, turnIndex: 2 }, 1)).toEqual({ turnIndex: 0, round: 2 });
    expect(nextCombatTurnPosition(combat, -1)).toEqual({ turnIndex: 0, round: 1 });
  });
});
