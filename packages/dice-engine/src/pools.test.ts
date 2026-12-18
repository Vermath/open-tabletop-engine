import { describe, expect, it } from "vitest";
import {
  diceChance, parseDiceMacro, parseFormula, parseInlineRoll, probabilityDistribution, probabilityRange, resolveDiceMacro,
  rollFormula, scoreKeptDice, seededRng,
} from "./index.js";

describe("success pools and Fate dice", () => {
  it("counts matching kept faces, then applies signs and modifiers", () => {
    const faces = [1, 6, 5, 3, 2, 5, 2, 6];
    const result = rollFormula("4d6kh3>=5-4d6<=2+3", { rng: () => (faces.shift()! - 0.5) / 6 });
    expect(result.total).toBe(3);
    expect(result.terms[0]).toMatchObject({ results: [1, 6, 5, 3], kept: [6, 5, 3], success: { comparison: "atLeast", target: 5 } });
    expect(result.terms[1]).toMatchObject({ sign: -1, results: [2, 5, 2, 6], success: { comparison: "atMost", target: 2 } });
    expect(scoreKeptDice([], { comparison: "atMost", target: 2 }, -1)).toBe(0);
    expect(probabilityRange("4d6kh3>=5-4d6<=2+3")).toEqual({ min: -1, max: 6 });
  });

  it("applies the target after rerolls, explosions and dropping", () => {
    const faces = [1, 6, 5, 3, 6, 1, 4];
    const result = rollFormula("3d6dl1r1!>=5", { rng: () => (faces.shift()! - 0.5) / 6 });
    expect(result.total).toBe(3);
    expect(result.terms[0]).toMatchObject({ results: [6, 5, 3, 6, 4], kept: [6, 6, 5, 4], exploded: [5, 4], rerolled: [1, 1] });
    expect(() => probabilityDistribution("3d6dl1r1!>=5")).toThrow("Exploding dice");
  });

  it("records signed Fate faces directly, including a blank, with exact odds", () => {
    const random = [0, 1 / 3, 2 / 3, 0.99999];
    const result = rollFormula("4dF+2", { rng: () => random.shift()! });
    expect(result.total).toBe(3);
    expect(result.terms[0]).toEqual({ type: "die", sides: 3, count: 4, fate: true, results: [-1, 0, 1, 1], kept: [-1, 0, 1, 1] });
    expect(probabilityDistribution("4df")).toMatchObject({ min: -4, max: 4, outcomes: 81n,
      counts: [1n, 4n, 10n, 16n, 19n, 16n, 10n, 4n, 1n], weightedSum: 0n });
    expect(rollFormula("dF", { rng: () => 0 }).total).toBe(-1);
    expect(rollFormula("d3", { rng: () => 0 }).total).toBe(1);
  });

  it("supports exact probabilities for large pools and a single remaining outcome", () => {
    const distribution = probabilityDistribution("128d1000>=999");
    expect(distribution.max).toBe(128);
    expect(diceChance(distribution, 128)).toEqual({ favorable: 2n ** 128n, outcomes: 1000n ** 128n });
    expect(probabilityDistribution("20d10r1>=2")).toMatchObject({ min: 20, max: 20, counts: [9n ** 20n] });
    expect(probabilityDistribution("20d10r1<=1")).toMatchObject({ min: 0, max: 0, counts: [9n ** 20n] });
    expect(probabilityDistribution("5d%≥97")).toEqual(probabilityDistribution("5d100>=97"));
  });

  it("uses the same formula with macros, inline chat and deterministic replay", () => {
    const plan = parseDiceMacro("6d10>=8+@ask.bonus");
    const { formula } = resolveDiceMacro(plan, { inputs: [{ name: "bonus", value: -1 }] });
    expect(formula).toBe("6d10>=8-1");
    for (const text of [formula, "4dF+1", "4d6<=2"]) {
      expect(parseInlineRoll("My result [[ " + text + " ]]").formula).toBe(text);
      expect(rollFormula(text, { rng: seededRng("fixed") })).toEqual(rollFormula(text, { rng: seededRng("fixed") }));
    }
  });

  it("rejects non-faces, ambiguous comparisons and unsupported Fate modifiers", () => {
    for (const input of ["d6>=0", "3d8<=9", "4d6>3", "d6>=2<=4", "d6+=3", "d6>=3kh1", "dF!", "dFr1", "4dF>=1", "dF<=0", "d999999999999999999>=1"]) {
      expect(() => parseFormula(input), input).toThrow();
    }
  });
});
