import { createTimestamped, type Actor } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RuleProgramEditor } from "./table-rule-blocks.js";
import { validDeviceRuleDraft } from "./table-rule-device.js";
import { durationChoices, newProgram, ruleExamples } from "./table-rule-program.js";
import { ruleProblem, type RuleSources } from "./table-rules-state.js";

const hero: Actor = createTimestamped("act", { campaignId: "winter", name: "Mira", type: "character",
  systemId: "dnd-5e-srd", permissions: {}, data: { resources: { focus: { current: 1, max: 2 } } } });
const sources: RuleSources = { scenes: [], clocks: [], actors: [hero], items: [] };
const frost = ruleExamples(sources)[0]!;
const game = frost.effects.game!;

describe("character rule blocks", () => {
  it("names ordered controls for keyboards, and explains an active initiative requirement", () => {
    const html = renderToStaticMarkup(<RuleProgramEditor trigger={frost.trigger} sources={sources}
      change={() => {}} game={{ ...game, cost: { kind: "resource", resource: "focus", amount: 1 } }} />);
    for (const name of ["Character effects", "Test 1", "Effect 1", "Effect 2", "Move effect 2 up", "Remove effect 1"]) {
      expect(html).toContain('aria-label="' + name + '"');
    }
    expect(html).toContain("This rule needs an active combat turn");
    expect(html).toContain("Source’s next turn");
    expect(html).toContain('option value="focus"');
    expect(ruleProblem(frost, sources)).toBeUndefined();
    expect(newProgram({ kind: "manual" })).toMatchObject({ target: "actor", actorId: "" });
    expect(durationChoices(false)).not.toHaveProperty("sourceStart");
  });

  it("keeps incomplete work locally while requiring a supported, fully specified rule for the table", () => {
    const draft = { ...frost, sourceVersion: null };
    const withSteps = (...steps: unknown[]) => ({ ...draft, effects: { game: { ...game, steps } } });
    const incomplete = { ...draft, effects: { game: { ...game, steps: [{ kind: "heal" as const, amount: "2d" }] } } };
    expect(validDeviceRuleDraft(incomplete)).toBe(true);
    expect(ruleProblem(incomplete, sources)).toMatch(/dice/);
    expect(validDeviceRuleDraft(withSteps({ kind: "damage", damageType: "fire", amount: "1d6", extra: "no" }))).toBe(false);
    expect(validDeviceRuleDraft(withSteps(...Array(7).fill(game.steps[0])))).toBe(false);
    expect(validDeviceRuleDraft({ ...draft, approved: true })).toBe(false);
    expect(ruleProblem({ ...frost, effects: { game: { ...game, steps: [
      { kind: "condition", condition: "dead", until: "combatEnd" },
    ] } } }, sources)).toMatch(/temporary condition/);
    expect(ruleProblem({ ...frost, effects: { game: { ...game, steps: [
      { kind: "resistance", damageType: "coal", until: "combatEnd" },
    ] } } }, sources)).toMatch(/damage type/);
    expect(ruleProblem({ ...frost, trigger: { kind: "manual" } }, sources)).toMatch(/fixed/);
  });
});
