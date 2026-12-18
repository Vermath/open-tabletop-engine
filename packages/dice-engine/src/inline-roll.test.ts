import { expect, it } from "vitest";
import { parseInlineRoll, renderInlineRoll } from "./index.js";

it("reads a single numeric roll and preserves the surrounding text, including Unicode and newlines", () => {
  const expression = parseInlineRoll("🦉 6 coins\nI recover [[ 2d20kh1 + 3 ]] HP.");
  expect(expression).toEqual({ before: "🦉 6 coins\nI recover ", formula: "2d20kh1 + 3", after: " HP." });
  expect(renderInlineRoll(expression, 6)).toEqual({ body: "🦉 6 coins\nI recover 6 HP.", inlineRollAt: expression.before.length });
  expect(renderInlineRoll(parseInlineRoll("[[d6 - d8]] to the ward"), -3)).toEqual({ body: "-3 to the ward", inlineRollAt: 0 });
  for (const formula of ["adv", "dis", "d%", "2d6r1!", "3d8+2d4-2"]) expect(parseInlineRoll("[[" + formula + "]]").formula).toBe(formula);
});

it("rejects extra rolls, bindings, commands, malformed and excessive expressions before rolling", () => {
  for (const input of [
    "", "[[ ]]", "[[5]]", "[[[d6]]]", "[[2d8] + d20]]", "[[d6", "]] [[d6]]", "[[d6]] [[d8]]", "[[@dex+1d6]]",
    "[[/gmroll 1d6]]", "[[1d6\n+4]]", "[[1d1]]", "[[1001d6]]", "[[1d6 + 9e99]]", "[[d" + "9".repeat(30) + "]]",
  ]) expect(() => parseInlineRoll(input), input).toThrow();
  expect(() => renderInlineRoll(parseInlineRoll("[[1d6]]"), Infinity)).toThrow("safe integer");
});
