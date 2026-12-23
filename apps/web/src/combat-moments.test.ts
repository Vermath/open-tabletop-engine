import type { Token } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { healthChanges, turnMoment } from "./combat-moments.js";

const token = {} as Token;
const now = (values: Record<string, number>) => new Map(Object.entries(values).map(([id, current]) => [id, { current, token }]));

describe("hit numbers", () => {
  it("reports damage, healing and the blow that drops someone", () => {
    expect(healthChanges(new Map([["a", 12], ["b", 4], ["c", 7], ["d", 5]]), now({ a: 5, b: 9, c: 0, d: 5 }))).toEqual([
      { tokenId: "a", amount: -7, down: false },
      { tokenId: "b", amount: 5, down: false },
      { tokenId: "c", amount: -7, down: true }
    ]);
  });

  it("says nothing about a token that just came into view or left", () => {
    expect(healthChanges(new Map([["gone", 3]]), now({ arrived: 9 }))).toEqual([]);
  });
});

describe("turn announcements", () => {
  const turn = { scope: "scene:user", key: "one", combatId: "fight", round: 1 };
  it("stays quiet on load, on a new map and between fights", () => {
    expect(turnMoment(undefined, turn)).toBeUndefined();
    expect(turnMoment({ ...turn, scope: "other:user", key: "zero" }, turn)).toBeUndefined();
    expect(turnMoment(turn, turn)).toBeUndefined();
    expect(turnMoment(turn, { scope: turn.scope })).toBeUndefined();
  });

  it("marks the opening turn and each new round", () => {
    expect(turnMoment({ scope: turn.scope }, turn)).toMatchObject({ opening: true, newRound: true });
    expect(turnMoment(turn, { ...turn, key: "two" })).toMatchObject({ opening: false, newRound: false });
    expect(turnMoment(turn, { ...turn, key: "three", round: 2 })).toMatchObject({ opening: false, newRound: true, round: 2 });
  });
});
