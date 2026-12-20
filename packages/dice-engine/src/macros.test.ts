import { describe, expect, it, vi } from "vitest";
import { macroSheetFields, parseDiceMacro, resolveDiceMacro, rollFormula } from "./index.js";

const data = {
  attributes: { strength: 16, dexterity: 9 }, aptitudes: { pilot: 2 }, skills: { resolve: 0 }, proficiencyBonus: 3, level: 7,
  notes: { hidden: 900 }, hp: { current: 55 },
};

describe("reviewable macros", () => {
  it("derives modifiers from actual sheet fields and supports the engine's historical aliases", () => {
    const plan = parseDiceMacro("/roll 1d20 + @attributes.strength + @str-mod + @abilities.str.mod + @attributes.dexterity");
    expect(plan.fields).toEqual([
      { path: "attributes.strength", label: "Strength modifier" },
      { path: "attributes.dexterity", label: "Dexterity modifier" },
    ]);
    expect(resolveDiceMacro(plan, { data }).formula).toBe("1d20+3+3+3-1");
    expect(macroSheetFields(data).map((field) => field.value)).toEqual([3, 7, 3, -1, 2, 0]);
    const other = parseDiceMacro("@aptitudes.pilot+@skills.resolve+@level-@proficiencyBonus");
    expect(resolveDiceMacro(other, { data }).formula).toBe("2+0+7-3");
  });

  it("asks once per name, distinguishes negative terms and resolves to a normal replayable formula", () => {
    const plan = parseDiceMacro("/gmroll d20+@ask.edge-@attributes.dexterity-@ask.edge-2");
    expect(plan).toMatchObject({ d20: "normal", prompts: ["edge"], gmOnly: true });
    const resolved = resolveDiceMacro(plan, { data, inputs: [{ name: "edge", value: -4 }], d20: "advantage" });
    expect(resolved.formula).toBe("2d20kh1-4+1+4-2");
    expect(rollFormula(resolved.formula, { rng: () => 0.5 }).total).toBe(10);
    expect(resolveDiceMacro(parseDiceMacro("adv + d4"), { d20: "disadvantage" }).formula).toBe("2d20kl1+d4");
    expect(resolveDiceMacro(parseDiceMacro("2d20kl1+2"), { d20: "normal" }).formula).toBe("1d20+2");
    expect(() => resolveDiceMacro(parseDiceMacro("2d20+2"), { d20: "normal" })).toThrow("leading d20");
  });

  it("retains ordinary dice notation and validates limits without consuming random values", () => {
    const random = vi.spyOn(Math, "random");
    try {
      const base = "2d6r1!+4d6dl1-d%+dis-1";
      expect(resolveDiceMacro(parseDiceMacro(base)).formula).toBe(base);
      expect(() => parseDiceMacro("1001d20+@ask.modifier")).toThrow();
      expect(() => resolveDiceMacro(parseDiceMacro("1d20+" + "1000d8+".repeat(9) + "999d6"), { d20: "advantage" })).toThrow("10000 dice");
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
    }
  });

  it("rejects missing or nonnumeric sheet values, unresolved paths and invalid prompt values", () => {
    const plan = parseDiceMacro("d20+@attributes.strength");
    for (const attributes of [{}, Object.create({ strength: 18 }), { strength: "18" }, { strength: Infinity }, { strength: null }]) {
      expect(() => resolveDiceMacro(plan, { data: { attributes } })).toThrow("unavailable");
    }
    for (const bad of ["", "@ask.", "@ask.x.y", "d20+@notes.hidden", "@hp.current", "@attributes.constructor", "@__proto__.a",
      "1d20 + @skills.x.y", "1d20+@ask.x++3", "@ask.a+@ask.b+@ask.c+@ask.d+@ask.e+@ask.f+@ask.g", "d20-+5", "d20+"]) {
      expect(() => parseDiceMacro(bad)).toThrow();
    }
    const ask = parseDiceMacro("d6+@ask.bonus");
    for (const inputs of [[], [{ name: "x", value: 0 }], [{ name: "bonus", value: 1.2 }], [{ name: "bonus", value: 10_000 }],
      [{ name: "bonus", value: 1 }, { name: "bonus", value: 2 }]]) {
      expect(() => resolveDiceMacro(ask, { inputs })).toThrow();
    }
  });
});
