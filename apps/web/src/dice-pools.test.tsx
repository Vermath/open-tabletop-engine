import { rollFormula } from "@open-tabletop/dice-engine";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blankCanvasTableRoll } from "./blank-canvas-demo.js";
import { parseChatCommand } from "./chat-command.js";
import { diceFormulaRangeLabel } from "./chat-rail.js";
import { paletteDiceFormula } from "./command-palette.js";
import { diceBoxNotation, diceCastPlan } from "./dice-3d.js";
import { addDieToFormula, rollHighlight, rollTermHighlight } from "./dice-insights.js";
import { d20Choices, suggestedComparison } from "./dice-odds.js";
import DiceOddsDialog from "./dice-odds-dialog.js";
import { validHotbarFormula } from "./personal-hotbar-state.js";
import { keptD20s, recapRollText } from "./session-recap-sources.js";
import { formatRollTermDetail, formatRollTermName, rollTermTotal } from "./sheet-format.js";
import { DiceCastOverlay } from "./tabletop-overlays.js";

const identity = { id: "r", campaignId: "c", userId: "me" };
const record = (formula: string, faces: number[]) => ({
  ...blankCanvasTableRoll(identity, formula, "public", "Private label"),
  ...rollFormula(formula, { rng: () => faces.shift()! }),
});
const odds = (initialFormula: string) => renderToStaticMarkup(<DiceOddsDialog initialFormula={initialFormula} onApply={() => {}} onClose={() => {}} />);

describe("success pools and signed dice at the table", () => {
  it("routes explicit slash shorthand, palette and saved hotbar formulas through the shared grammar", () => {
    for (const formula of ["6d10>=8", "4dF+2", "df", "4dfkh3", "d%<=20"]) {
      expect(parseChatCommand("/" + formula)).toEqual({ kind: "roll", visibility: "public", formula });
      expect(paletteDiceFormula(formula)).toBe(formula);
      expect(validHotbarFormula(formula)).toBe(true);
    }
    expect(parseChatCommand("/dfuture")).toMatchObject({ kind: "error" });
    expect(parseChatCommand("/gmroll 4dF+2")).toEqual({ kind: "roll", visibility: "gm_only", formula: "4dF+2" });
    expect(addDieToFormula("6d10>=8", 10)).toBe("7d10>=8");
  });

  it("scores only retained successes and excludes d20 pools from critical highlights and recaps of natural rolls", () => {
    const pool = record("3d20kh2>=11", [0, 0.5, 0.99]);
    const term = pool.terms[0]!;
    expect(pool.total).toBe(2);
    expect(rollTermTotal(term)).toBe(2);
    expect(formatRollTermName(term, 0)).toBe("3d20 ≥ 11");
    expect(formatRollTermDetail(term)).toContain("2 successes - rolled 1, 11, 20 - kept 20, 11");
    expect(rollHighlight(pool.terms)).toBeNull();
    expect(rollTermHighlight({ ...term, kept: [20] })).toBeNull();
    expect(d20Choices("d20>=11")).toBeUndefined();
    expect(keptD20s(pool)).toEqual([]);
    expect(recapRollText(pool, "public")).toBe("3d20kh2>=11 = 2");
    expect(recapRollText({ ...pool, formula: "3d20>=11+@private" }, "public")).toBe("Roll = 2");
    expect(recapRollText({ ...pool, formula: "<hr>" }, "public")).toBe("Roll = 2");
    const cast = diceCastPlan(pool);
    expect(cast.highlight).toBeNull();
    expect(cast.dice.map((item) => item.success)).toEqual([false, true, true]);
    expect(diceBoxNotation(cast)).toBe("3d20@1,11,20");
    expect(diceFormulaRangeLabel("6d10>=8")).toBe("Possible successes: 0 to 6");
  });

  it("renders signed faces and uses the illustrated dice fallback for Fate", () => {
    const fate = record("4dF", [0, 0.5, 0.99, 0.99]);
    const term = fate.terms[0]!;
    expect(rollTermTotal(term)).toBe(1);
    expect(formatRollTermName(term, 0)).toBe("4dF");
    expect(formatRollTermDetail(term)).toBe("rolled -1, 0, +1, +1");
    expect(rollTermHighlight({ ...term, kept: [1] })).toBeNull();
    expect(recapRollText(fate, "public")).toBe("4dF = 1");
    const cast = diceCastPlan(fate);
    expect(diceBoxNotation(cast)).toBeNull();
    const html = renderToStaticMarkup(<DiceCastOverlay casts={[cast]} />);
    expect(html).toContain("dice-cast-die-d6");
    expect(html).toContain("<strong>−</strong>");
    expect(html).toContain("<strong>+</strong>");
    expect(html).not.toContain("dice-cast-die-fumble");
    expect(diceFormulaRangeLabel("4dF")).toBe("Possible total: -4 to 4");
  });

  it("explains dice targets, offers variants and preserves a private prefix on comparisons", () => {
    expect(odds("d20")).toContain('title="6d10&gt;=8"');
    expect(odds("/gmroll 6d10>=8")).toContain('title="/gmroll 4dF"');
    expect(odds("2d6<=2")).toContain("2 or lower counts as one success");
    expect(odds("2d6<=2")).toContain("5/9 exact chance");
    expect(odds("4dF")).toContain("equal chance");
    expect(odds("4dF")).toContain("50/81 exact chance");
    expect(suggestedComparison("/gmroll 6d10>=8")).toBe("/gmroll 7d10>=8");
    expect(suggestedComparison("4dF")).toBe("4dF+1");
  });
});
