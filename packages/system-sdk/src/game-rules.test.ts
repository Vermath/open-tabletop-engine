import { describe, expect, it, vi } from "vitest";
import { type RuleProgram, type RuleBinding, ruleProgramProblem } from "@open-tabletop/api-contracts/table-rules";
import { gameRuleMatches, planRuleProgram, resolveRuleSteps, ruleExpiry, type RuleWorld } from "./game-rules.js";

const frost: RuleProgram = {
  target: "target", limit: "turn",
  predicates: [{ kind: "defense", defense: "immunity", damageType: "cold", negate: true }],
  steps: [{ kind: "damage", damageType: "cold", amount: "1d6" }, { kind: "speed", delta: -10, until: "sourceStart" }],
};
const event: RuleBinding = { sourceActorId: "hero", targetActorIds: ["ice", "wolf", "wolf", "scout"], itemId: "sword", rollId: "swing" };
const world: RuleWorld = {
  window: { combatId: "fight", round: 2, turnId: "c1" },
  turns: [{ id: "c1", actorId: "hero" }, { id: "c2", actorId: "wolf" }, { id: "c3", actorId: "scout" }],
  facts: (id) => ({
    hp: { current: 4, max: 8 },
    defenses: { immunity: id === "ice" ? ["COLD"] : [] },
    resources: { charges: id === "hero" ? 1 : 0 }, conditions: ["prone"], reactionAvailable: id === "hero",
  }),
  inside: (actorId, sceneId, tileId) => actorId === "scout" && sceneId === "scene" && tileId === "pit",
};

describe("system-neutral rule planning", () => {
  it("matches the resolved action, never its prose or an unrelated ability", () => {
    const trigger = { kind: "game", event: "weaponHit", actorId: "hero", itemId: "sword" } as const;
    expect(gameRuleMatches(trigger, "weaponHit", event)).toBe(true);
    expect(gameRuleMatches(trigger, "attackMiss", event)).toBe(false);
    expect(gameRuleMatches(trigger, "weaponHit", { ...event, itemId: "blade" })).toBe(false);
    expect(gameRuleMatches(trigger, "weaponHit", { ...event, sourceActorId: "someone" })).toBe(false);
  });

  it("applies Frostbite to the first non-immune recipient until the source's next turn", () => {
    const plan = planRuleProgram(frost, event, world);
    if (plan.status !== "ready") throw new Error(plan.reason);
    expect(plan.recipients).toEqual(["wolf"]);
    const dice = vi.fn(() => 4);
    const commands = resolveRuleSteps(frost, event, world, plan, dice);
    expect(dice).toHaveBeenCalledExactlyOnceWith("1d6", "wolf", "damage");
    expect(commands).toEqual([
      { actorId: "wolf", effect: frost.steps[0], amount: 4 },
      { actorId: "wolf", effect: frost.steps[1], expiry: { combatId: "fight", timing: "start_turn", anchorActorId: "hero", round: 3 } },
    ]);
    expect(resolveRuleSteps(frost, event, world, plan, () => 4)).toEqual(commands);
    expect(planRuleProgram(frost, event, world, plan.uses)).toMatchObject({ status: "skip" });
    const next: RuleWorld = { ...world, window: { ...world.window!, turnId: "c2" } };
    expect(planRuleProgram(frost, event, next, plan.uses).status).toBe("ready");
    expect(planRuleProgram({ ...frost, limit: "round" }, event, next, plan.uses).status).toBe("skip");
    expect(ruleExpiry("targetEnd", "hero", "wolf", next)).toMatchObject({ round: 2, timing: "end_turn" });
    expect(ruleExpiry("targetStart", "hero", "wolf", next)).toMatchObject({ round: 3, timing: "start_turn" });
    expect(ruleExpiry("sourceStart", "scout", "wolf", next)).toMatchObject({ round: 2, timing: "start_turn" });
  });

  it("does not infer an absent immunity, missing geometry or an unbound combat turn", () => {
    expect(planRuleProgram(frost, event, { ...world, facts: () => ({}) }).status).toBe("skip");
    expect(planRuleProgram(frost, event, { ...world, window: undefined }).status).toBe("skip");
    const area: RuleProgram = { ...frost, predicates: [{ kind: "area", sceneId: "scene", tileId: "pit", negate: true }] };
    expect(planRuleProgram(area, event, { ...world, inside: undefined }).status).toBe("skip");
    expect(planRuleProgram(frost, event, { ...world, facts: () => undefined }).status).toBe("blocked");
  });

  it("pays once for a group, filters overlapping tests and refuses unavailable resources", () => {
    const rule: RuleProgram = { ...frost, target: "targets",
      predicates: [...frost.predicates, { kind: "hp", atMostPercent: 50 }, { kind: "resource", resource: "charges", atLeast: 0 },
        { kind: "condition", condition: "prone", negate: false }],
      cost: { kind: "resource", resource: "charges", amount: 1 },
    };
    const result = planRuleProgram(rule, event, world);
    expect(result).toMatchObject({ status: "ready", recipients: ["wolf", "scout"], cost: { actorId: "hero", cost: rule.cost } });
    expect(planRuleProgram(rule, { ...event, sourceActorId: "scout" }, world).status).toBe("skip");
    expect(planRuleProgram({ ...rule, cost: { kind: "reaction" } }, { ...event, sourceActorId: "scout" }, world).status).toBe("skip");
    expect(planRuleProgram({ ...rule, target: "source", steps: [{ kind: "resource", resource: "charges", delta: 1 }] },
      event, world)).toMatchObject({ status: "ready", recipients: ["hero"] });
  });

  it("rejects invalid dice, extra keys, unbounded arrays, empty modifiers and path-like names", () => {
    for (const amount of ["1d1", "21d6", "1d0", "1d6!", "@private", "1d6+foo()", "2d6+7-3", "1d6\n", "2d8+0", "NaN", "9999"]) {
      expect(ruleProgramProblem({ ...frost, steps: [{ kind: "heal", amount }] }), amount).toBeTruthy();
    }
    for (const amount of ["20d100+999", "1d2", "1d6-2", "1", "90"]) {
      expect(ruleProgramProblem({ ...frost, steps: [{ kind: "heal", amount }] }), amount).toBeUndefined();
    }
    for (const patch of [
      { code: "..." }, { steps: [] }, { predicates: [{ ...frost.predicates[0], path: "/data" }] },
      { steps: Array(7).fill(frost.steps[1]) }, { steps: [{ ...frost.steps[1], delta: 0 }] },
      { steps: [{ kind: "resource", resource: "constructor", delta: 1 }] }, { cost: { kind: "resource", resource: "a.b", amount: 1 } },
    ]) expect(ruleProgramProblem({ ...frost, ...patch })).toBeTruthy();
  });
});
