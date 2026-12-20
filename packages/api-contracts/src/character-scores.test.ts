import { describe, expect, it } from "vitest";
import { openApiSpec } from "./index.js";
import { characterScoreIssue, pointBuyCost, rolledScore, validAbilityScores, validScoreRoll } from "./character-scores.js";

const scores = { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 };
const roll = { rollId: "roll-1", dice: [[6,6,6,1], [6,5,6,2], [6,6,6,3], [4,3,3,2], [1,1,1,1], [4,4,4,4]] };

describe("guided character ability scores", () => {
  it("publishes each method without widening the standard array choices", () => {
    const fields = openApiSpec.components.schemas.SystemCharacterCreateRequest.properties;
    expect(fields.abilityScoreMethod.enum).toEqual(["standard-array", "point-buy", "rolled", "manual"]);
    expect(fields.abilityScores.required).toEqual(fields.standardArrayAssignment.required);
    expect(fields.scoreRoll.properties.dice).toMatchObject({ minItems: 6, maxItems: 6, items: { minItems: 4, maxItems: 4 } });
  });

  it("prices base scores before increases and rejects only spending beyond the budget", () => {
    const costFor = (strength: number) => pointBuyCost({ strength, dexterity: 8, constitution: 8, intelligence: 8, wisdom: 8, charisma: 8 });
    expect([8, 9, 10, 11, 12, 13, 14, 15].map(costFor)).toEqual([0, 1, 2, 3, 4, 5, 7, 9]);
    expect(pointBuyCost(scores)).toBe(27);
    for (const strength of [8, 14, 15]) {
      expect(characterScoreIssue({ abilityScoreMethod: "point-buy", abilityScores: { ...scores, strength } })).toBeUndefined();
    }
    for (const strength of [7, 14.5, 16]) {
      expect(characterScoreIssue({ abilityScoreMethod: "point-buy", abilityScores: { ...scores, strength } })?.code).toBe("range");
    }
    expect(characterScoreIssue({ abilityScoreMethod: "point-buy", abilityScores: { ...scores, charisma: 9 } })?.code).toBe("over_budget");
  });

  it("keeps exactly three dice per result and all six results even with ties", () => {
    expect(validScoreRoll(roll)).toBe(true);
    expect(roll.dice.map(rolledScore)).toEqual([18, 17, 18, 10, 3, 12]);
    const rolled = { abilityScoreMethod: "rolled", scoreRoll: roll, abilityScores: { strength: 10, dexterity: 17, constitution: 3, intelligence: 18, wisdom: 12, charisma: 18 } };
    expect(characterScoreIssue(rolled)).toBeUndefined();
    expect(characterScoreIssue({ ...rolled, abilityScores: { ...rolled.abilityScores, charisma: 17 } })?.code).toBe("roll_mismatch");
    for (const invalid of [null, [], { ...roll, rollId: " " }, { ...roll, extra: "unexpected" }, { ...roll, dice: roll.dice.slice(1) },
      ...[[6,6,6], [6,6,6,7], [1,0,1,1], [3,3,3,3.1]].map((group) => ({ ...roll, dice: [group, ...roll.dice.slice(1)] }))]) {
      expect(validScoreRoll(invalid)).toBe(false);
      expect(characterScoreIssue({ ...rolled, scoreRoll: invalid })?.field).toBe("scoreRoll");
    }
  });

  it("requires the exact six integer scores and never accepts conflicting methods", () => {
    for (const bad of [null, {}, [], { ...scores, luck: 9 }, ...[2, 19, 12.75, "13", NaN, undefined].map((strength) => ({ ...scores, strength }))]) {
      expect(validAbilityScores(bad)).toBe(false);
      expect(characterScoreIssue({ abilityScoreMethod: "manual", abilityScores: bad })?.field).toBe("abilityScores");
    }
    expect(characterScoreIssue({})).toBeUndefined();
    expect(characterScoreIssue({ abilityScoreMethod: "manual", abilityScores: { ...scores, wisdom: 3, strength: 18 } })).toBeUndefined();
    for (const invalid of [
      { abilityScores: scores }, { scoreRoll: roll }, { standardArrayAssignment: scores },
      { abilityScoreMethod: "unknown", abilityScores: scores },
      { abilityScoreMethod: "standard-array", standardArrayAssignment: scores, abilityScores: scores },
      { abilityScoreMethod: "manual", standardArrayAssignment: scores, abilityScores: scores },
      { abilityScoreMethod: "manual", abilityScores: scores, scoreRoll: roll }
    ]) expect(characterScoreIssue(invalid)?.field).toBe("abilityScoreMethod");
  });
});
