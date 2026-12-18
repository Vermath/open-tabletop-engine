import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { diceChance, probabilityDistribution } from "@open-tabletop/dice-engine";
import DiceOddsDialog from "./dice-odds-dialog.js";
import { compareChances, d20Choices, formulaExamples, fraction, histogram, meanLabel, percent, previewDice, readTarget, suggestedComparison, suggestedTarget } from "./dice-odds.js";

describe("dice odds explorer", () => {
  it("offers one-click variants without dropping bonuses or secondary dice", () => {
    expect(d20Choices("/gmroll D20 + 1d4 - 2")).toEqual({
      mode: "normal", normal: "/gmroll 1d20+1d4-2", advantage: "/gmroll adv+1d4-2", disadvantage: "/gmroll dis+1d4-2"
    });
    expect(d20Choices("2d20dh1+6")?.mode).toBe("disadvantage");
    expect(d20Choices("2d20dl+6")?.mode).toBe("advantage");
    expect(suggestedComparison("1d20+5")).toBe("adv+5");
    expect(suggestedComparison("dis-4")).toBe("1d20-4");
    expect(suggestedComparison("2d6")).toBe("1d12");
    expect(suggestedComparison("/gmroll 2D6")).toBe("/gmroll 1d12");
    expect(formulaExamples("/gmroll d6!").every(({ value }) => value.startsWith("/gmroll "))).toBe(true);
    for (const formula of ["2d20", "1d20r1", "-d20", "d20!", "2d20kh0", "bad", "d6+1d20"]) {
      expect(d20Choices(formula)).toBeUndefined();
    }
  });

  it("uses distinct, editable thresholds and whole-number checks", () => {
    expect(suggestedTarget("adv+5", probabilityDistribution("adv+5"))).toBe(15);
    expect(suggestedTarget("2d6", probabilityDistribution("2d6"))).toBe(7);
    expect(suggestedTarget("-2d6", probabilityDistribution("-2d6"))).toBe(-7);
    expect(readTarget("0")).toBe(0);
    expect(readTarget("-9")).toBe(-9);
    for (const input of ["", "  ", "2.1", "NaN", "Infinity", "1e17"]) expect(readTarget(input)).toBeUndefined();
  });

  it("rounds only for display and keeps rare events distinct from impossible or certain ones", () => {
    const d20 = diceChance(probabilityDistribution("1d20+5"), 15);
    const advantage = diceChance(probabilityDistribution("adv+5"), 15);
    expect(percent(advantage)).toBe("79.75%");
    expect(fraction(advantage)).toBe("319/400");
    expect(compareChances(d20, advantage)).toBe("B is 24.75 percentage points higher than A.");
    expect(compareChances(advantage, d20)).toBe("B is 24.75 percentage points lower than A.");
    expect(compareChances(d20, d20)).toMatch(/same chance/);
    expect(meanLabel(probabilityDistribution("4d6dl1"))).toBe("12.24");
    expect(meanLabel(probabilityDistribution("-1d6"))).toBe("−3.5");
    const extreme = probabilityDistribution("128d1000kh");
    expect(percent(diceChance(extreme, 2))).toBe(">99.99%");
    expect(percent(diceChance(extreme, 1, "exactly"))).toBe("<0.01%");
    expect(percent(diceChance(extreme, 1))).toBe("100%");
    expect(percent(diceChance(extreme, 1001))).toBe("0%");
    expect(fraction(diceChance(extreme, 1001))).toBe("0/1");
    expect(fraction(diceChance(extreme, 1))).toBe("1/1");
  });

  it.each(["atLeast", "atMost", "exactly"] as const)("preserves all outcomes when grouping a histogram for %s", (comparison) => {
    const distribution = probabilityDistribution("100d6-1d4");
    const bars = histogram(distribution, 342, comparison);
    expect(bars.length).toBeLessThanOrEqual(60);
    expect(bars[0]?.low).toBe(distribution.min);
    expect(bars.at(-1)?.high).toBe(distribution.max);
    expect(bars.reduce((sum, bar) => sum + bar.mass, 0n)).toBe(distribution.outcomes);
    expect(bars.reduce((sum, bar) => sum + bar.selected, 0n)).toBe(diceChance(distribution, 342, comparison).favorable);
    expect(bars.every((bar) => bar.height >= 0 && bar.height <= 100 && bar.highlight >= 0 && bar.highlight <= 100)).toBe(true);
  });

  it.each(["d%", "1d101", "1d1000"])("keeps %s uniform when binning many totals", (formula) => {
    const distribution = probabilityDistribution(formula);
    const bars = histogram(distribution, 25, "atLeast");
    expect(bars.every((bar) => bar.height === 100)).toBe(true);
    expect(bars.reduce((sum, bar) => sum + bar.width, 0)).toBe(distribution.counts.length);
  });

  it("shows an explicit bounded error and keeps the normal roller outside the dialog", () => {
    expect(previewDice("1d6!").error).toMatch(/Exploding/);
    expect(previewDice("@attack").error).toContain("@attack");
    expect(previewDice("x".repeat(2000)).error?.length).toBeLessThan(190);
    const render = (initialFormula: string) => renderToStaticMarkup(<DiceOddsDialog initialFormula={initialFormula} onApply={() => undefined} onClose={() => undefined} />);
    const html = render("1d20+5");
    expect(html).toContain("55%");
    expect(html).toContain("11/20 exact chance");
    expect(html).toContain('aria-label="Set target on chart A"');
    expect(html).toContain("Roll separately in the tray");
    expect(html).not.toContain('type="submit"');
    expect(render("d6!")).toContain("Remove ! to chart a finite range");
  });
});
