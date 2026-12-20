import { describe, expect, it } from "vitest";
import { diceChance, parseFormula, probabilityDistribution, probabilityRange, rollFormula } from "./index.js";

// Enumerate small samples through the actual roller. For rN, feed two rejected
// faces before every legal face, exercising the repeated-reroll semantics.
function exhaustive(formula: string) {
  const dice = parseFormula(formula).flatMap((term) => term.type === "die" ? Array(term.count).fill(term) as typeof term[] : []);
  const samples: number[] = [];
  const outcomes = new Map<number, bigint>();
  function visit(index: number) {
    const die = dice[index];
    if (!die) {
      let cursor = 0;
      const { total } = rollFormula(formula, { rng: () => samples[cursor++]! });
      outcomes.set(total, (outcomes.get(total) ?? 0n) + 1n);
      return;
    }
    for (let face = 1; face <= die.sides; face++) {
      if (die.reroll === face) continue;
      const count = samples.length;
      if (die.reroll) samples.push((die.reroll - 0.5) / die.sides, (die.reroll - 0.5) / die.sides);
      samples.push((face - 0.5) / die.sides);
      visit(index + 1);
      samples.length = count;
    }
  }
  visit(0);
  return outcomes;
}

describe("exact dice probabilities", () => {
  it.each([
    "4d6dl1", "4d6dh1", "3d4kh2", "4d4kl2", "4d4kh2r2", "3d4dl1r3", "3d4dh1r1", "-3d4kh2+8",
    "2d4kh + d3 - 1", "2d4klr2", "3d4-2d3+1", "d6r1-2d4r2", "1d6r6!", "d2r1", "1d2r2",
    "2d3kh0+4", "2d3kl9-1", "2d3dh10", "4d3dl0", "/gmroll ADV + 3", "dis - 7", "/r d%", "-8",
    "4dF", "3dfkh2", "3dFdl1-2dF+2", "-2dFkl1", "4d6>=5", "3d6≤2", "4d4kh2>=3", "4d4kl2>=3",
    "3d4dl1<=2", "4d4dh2<=2", "3d4r1>=2", "3d4r2>=2", "d6r6!>=6", "2d4dh9<=2", "-3d6≥4+2d4<=1+1",
    "2d3<=3-2d4>=1", "3d3kh0>=2", "2dF+2d4r4<=2"
  ])("agrees with all completed combinations of %s", (formula) => {
    const values = exhaustive(formula);
    const actual = probabilityDistribution(formula);
    expect({ min: actual.min, max: actual.max }).toEqual(probabilityRange(formula));
    expect(actual.counts).toEqual(Array.from({ length: actual.max - actual.min + 1 }, (_, i) => values.get(i + actual.min) ?? 0n));
    expect(actual.outcomes).toBe([...values.values()].reduce((sum, count) => sum + count, 0n));
    expect(actual.weightedSum).toBe([...values].reduce((sum, [total, count]) => sum + BigInt(total) * count, 0n));
  });

  it("counts ties once and includes targets at both ends", () => {
    expect(diceChance(probabilityDistribution("d20+5"), 15)).toEqual({ favorable: 11n, outcomes: 20n });
    expect(diceChance(probabilityDistribution("adv+5"), 15)).toEqual({ favorable: 319n, outcomes: 400n });
    expect(diceChance(probabilityDistribution("dis+5"), 15)).toEqual({ favorable: 121n, outcomes: 400n });
    const distribution = probabilityDistribution("4d6dl1");
    expect(distribution.weightedSum).toBe(15869n);
    expect(diceChance(distribution, 18, "exactly")).toEqual({ favorable: 21n, outcomes: 1296n });
    expect(diceChance(distribution, 3, "atMost").favorable).toBe(1n);
    expect(diceChance(distribution, 3, "atLeast").favorable).toBe(1296n);
    expect(diceChance(distribution, 19).favorable).toBe(0n);
    expect(diceChance(distribution, -1, "exactly").favorable).toBe(0n);
    expect(diceChance(probabilityDistribution("1d6r3"), 3, "exactly")).toEqual({ favorable: 0n, outcomes: 5n });
    expect(() => diceChance(distribution, 1.25)).toThrow(/whole number/);
  });

  it("retains exact counts beyond floating point precision", () => {
    const many = probabilityDistribution("100d6+100");
    expect(many.outcomes).toBe(6n ** 100n);
    expect(many.weightedSum).toBe(many.outcomes * 450n);
    expect(diceChance(many, 700)).toEqual({ favorable: 1n, outcomes: many.outcomes });
    const maximum = probabilityDistribution("128d1000kh");
    expect(maximum.outcomes).toBe(1000n ** 128n);
    expect(maximum.counts[999]).toBe(maximum.outcomes - 999n ** 128n);
  });

  it.each([
    ["", /empty/], ["d0", /at least 2/], ["d6r8", /Reroll face/], ["d4!", /Exploding/],
    ["d6+@level", /Replace @level/], ["d6+1.25", /whole-number/], ["d4+9007199254740991", /integer range/],
    ["d10000000000", /1000 sides/], ["120d4+10d4", /128 dice/], ["3d1000", /2048 totals/],
    ["128d20kh64", /too many steps/]
  ])("fails explicitly for %s", (formula, reason) => {
    expect(() => probabilityDistribution(formula)).toThrow(reason);
  });
});
