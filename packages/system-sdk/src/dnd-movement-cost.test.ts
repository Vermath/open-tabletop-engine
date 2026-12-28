import { expect, it } from "vitest";
import { dnd5eSrdMovementCost } from "./dnd-rules-completion.js";

it("charges terrain and movement costs independently across a route", () => {
  const cases = [
    [{}, 10], [{ crawl: true }, 20], [{ climb: true }, 20], [{ swim: true }, 20],
    [{ climb: true, hasMatchingSpeed: true }, 10], [{ swim: true, hasMatchingSpeed: true }, 10],
  ] as const;
  for (const [mode, normal] of cases) for (const difficultTerrain of [false, true]) {
    expect(dnd5eSrdMovementCost([{ distanceFt: 10, ...mode, difficultTerrain }]).movementCostFt)
      .toBe(normal + (difficultTerrain ? 10 : 0));
  }
  expect(dnd5eSrdMovementCost([
    { distanceFt: 5 }, { distanceFt: 5, climb: true, difficultTerrain: true },
    { distanceFt: 0, swim: true }, { distanceFt: 5, crawl: true, difficultTerrain: true },
    { distanceFt: 5, swim: true, hasMatchingSpeed: true, difficultTerrain: true },
  ])).toEqual({ distanceFt: 20, movementCostFt: 45 });
});
