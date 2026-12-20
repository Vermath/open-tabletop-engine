import { describe, expect, it, vi } from "vitest";
import { macroPromptName, macroPromptRange, parseDiceMacro, resolveDiceMacro } from "./index.js";

const data = { level: 3, attributes: { strength: 16, dexterity: 9 }, skills: { aim: 7, stealth: 0 } };
const prompts = (values: Record<string, number>) => Object.entries(values).map(([name, value]) => ({ name, value }));

describe("variable dice macros", () => {
  it("resolves only the count and target slots, preserving modifiers, signs and GM audience", () => {
    const plan = parseDiceMacro("/gmroll {@ask.pool}d10kh3r1! >= {@ask.target} - {@level}dF + @ask.bonus");
    expect(plan.gmOnly).toBe(true);
    expect(plan.prompts).toEqual(["pool", "target", "bonus"]);
    expect(plan.fields).toEqual([{ path: "level", label: "Level" }]);
    expect(macroPromptRange(plan, "pool")).toEqual({ min: 1, max: 1000, initial: "" });
    expect(macroPromptRange(plan, "target")).toEqual({ min: 1, max: 10, initial: "" });
    expect(macroPromptRange(plan, "bonus")).toEqual({ min: -9999, max: 9999, initial: "0" });
    const inputs = prompts({ pool: 5, target: 8, bonus: -2 });
    expect(resolveDiceMacro(plan, { data, inputs }).formula).toBe("5d10kh3r1!>=8-3dF-2");
    expect(resolveDiceMacro(parseDiceMacro("{@str-mod}d%≤{@skills.aim}"), { data }).formula).toBe("3d%≤7");
  });

  it("prompts once per name using the strictest applicable bound", () => {
    const plan = parseDiceMacro("{@ask.size}d12-4d6>={@ask.size}+@ask.size");
    expect(plan.prompts).toEqual(["size"]);
    expect(macroPromptRange(plan, "size")).toEqual({ min: 1, max: 6, initial: "" });
    expect(resolveDiceMacro(plan, { inputs: prompts({ size: 5 }) }).formula).toBe("5d12-4d6>=5+5");
    expect(() => resolveDiceMacro(plan, { inputs: prompts({ size: 7 }) })).toThrow("1 to 6");
    expect(macroPromptName("  Extra dice   count ")).toBe("Extra_dice_count");
    expect(macroPromptName("constructor")).toBeUndefined();
    expect(macroPromptName("nested.key")).toBeUndefined();
  });

  it("requires positive counts, legal faces and current sheet numbers without rolling", () => {
    const random = vi.spyOn(Math, "random");
    try {
      for (const [formula, name, invalid] of [
        ["{@ask.count}d20", "count", [-1, 0, 1.5, 1001]],
        ["d20>={@ask.goal}", "goal", [0, 21, Infinity]],
      ] as const) {
        const plan = parseDiceMacro(formula);
        expect(plan.d20).toBeUndefined();
        for (const value of invalid) expect(() => resolveDiceMacro(plan, { inputs: prompts({ [name]: value }) })).toThrow();
      }
      for (const formula of ["{@skills.stealth}d20", "d6>={@skills.aim}", "{@attributes.dexterity}d10"]) {
        expect(() => resolveDiceMacro(parseDiceMacro(formula), { data })).toThrow("whole number");
      }
      expect(() => resolveDiceMacro(parseDiceMacro("{@level}d6"))).toThrow("unavailable");
      const large = parseDiceMacro(Array(11).fill("{@ask.n}d6").join("+"));
      expect(() => resolveDiceMacro(large, { inputs: prompts({ n: 1000 }) })).toThrow("10000 dice");
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
    }
  });

  it("rejects interpolation in sides, operators, commands and unsupported data paths", () => {
    for (const value of [
      "d{@ask.sides}", "d6kh{@ask.n}", "1{@ask.n}d10", "d10>=2{@ask.x}", "d6>={@ask.x}0",
      "1d6r{@ask.face}", "{2d6}d20", "{@ask.n}", "@ask.xd6>={@ask.y}", "{@ask.n+2}d20",
      "{@notes.hidden}d8", "d10>={@hp.current}", "{@ask.constructor}d4", "{@ask.n}{@ask.m}d6",
      "{@ask.n}dF>={@ask.face}", "{/gmroll d6}d8", "{@ask.x}d{@ask.y}",
      "{@ask.a}d8>={@ask.b}+@ask.c+@ask.d+@ask.e+@ask.f+@ask.g",
    ]) expect(() => parseDiceMacro(value), value).toThrow();
  });
});
