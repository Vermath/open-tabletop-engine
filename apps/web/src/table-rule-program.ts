import {
  ruleEventNames, ruleTargetNames, type GameRuleTrigger, type RuleDuration,
  type RulePredicate, type RuleProgram, type RuleStep, type TableRuleDraft, type TableRuleTrigger,
} from "@open-tabletop/api-contracts/table-rules";
import type { RuleSources } from "./table-rules-state.js";

export { dndRuleConditions as conditionChoices, dndRuleDamageTypes as damageChoices } from "@open-tabletop/api-contracts/table-rules";
export const tests: Record<RulePredicate["kind"], string> = {
  defense: "Damage defense", condition: "Condition", hp: "HP threshold", resource: "Resource available", area: "Map position",
};
const { area: _area, ...anywhere } = tests;
export const ownTests: Partial<typeof tests> = anywhere;
export const operations: Record<RuleStep["kind"], string> = {
  damage: "Deal damage", heal: "Heal", temporaryHp: "Grant temporary HP", speed: "Change speed",
  resource: "Change resource", condition: "Apply condition", resistance: "Grant resistance",
  advantage: "Grant advantage", disadvantage: "Impose disadvantage",
};
export const intervalNames: Record<RuleProgram["limit"], string> = {
  none: "Every trigger", turn: "Once per turn", round: "Once per round", combat: "Once per combat",
};
export const hasSource = (trigger: TableRuleTrigger) => trigger.kind === "game" || trigger.kind === "area";
export const allowsAction = (trigger: GameRuleTrigger) => !["turnStart", "turnEnd", "shortRest", "longRest"].includes(trigger.event);

export function newTest(kind: RulePredicate["kind"], sources: RuleSources): RulePredicate {
  switch (kind) {
    case "defense": return { kind, defense: "immunity", damageType: "cold", negate: true };
    case "condition": return { kind, condition: "prone", negate: false };
    case "hp": return { kind, atMostPercent: 50 };
    case "resource": return { kind, resource: "", atLeast: 1 };
    case "area": {
      const scene = sources.scenes.find((scene) => scene.active && scene.foregroundTiles?.length) ??
        sources.scenes.find((scene) => scene.foregroundTiles?.length);
      return { kind, sceneId: scene?.id ?? "", tileId: scene?.foregroundTiles?.[0]?.id ?? "", negate: false };
    }
  }
}
export function newStep(kind: RuleStep["kind"], until: RuleDuration = "targetStart"): RuleStep {
  switch (kind) {
    case "damage": return { kind, amount: "1d6", damageType: "cold" };
    case "heal": case "temporaryHp": return { kind, amount: "1d4+2" };
    case "speed": return { kind, delta: -10, until };
    case "condition": return { kind, condition: "poisoned", until };
    case "resource": return { kind, resource: "", delta: 1 };
    case "resistance": return { kind, damageType: "fire", until };
    case "advantage": case "disadvantage": return { kind, roll: "attack", until };
  }
}
export function newProgram(trigger: TableRuleTrigger): RuleProgram {
  return { limit: "none", predicates: [], steps: [newStep("damage")],
    ...(hasSource(trigger) ? { target: "target" } : { target: "actor", actorId: "" }) };
}

export function ruleExamples(sources: RuleSources): TableRuleDraft[] {
  const example = (name: string, trigger: GameRuleTrigger, game: RuleProgram): TableRuleDraft =>
    ({ name, repeat: true, mode: "review", trigger, effects: { game } });
  const frost = example("Frostbite", { kind: "game", event: "weaponHit" }, {
    target: "target", limit: "turn", predicates: [newTest("defense", sources)],
    steps: [newStep("damage"), newStep("speed", "sourceStart")],
  });
  const ward = example("Last stand", { kind: "game", event: "turnStart" }, {
    target: "source", limit: "combat", predicates: [{ kind: "hp", atMostPercent: 25 }],
    steps: [newStep("temporaryHp"), { kind: "advantage", roll: "save", until: "sourceStart" }],
  });
  const hazard = example("Burning floor", { kind: "game", event: "turnStart" }, {
    target: "source", limit: "turn", predicates: [newTest("area", sources)],
    steps: [{ kind: "damage", damageType: "fire", amount: "2d6" }],
  });
  const rest = example("Campfire blessing", { kind: "game", event: "longRest" }, {
    target: "source", limit: "none", predicates: [], steps: [{ kind: "temporaryHp", amount: "5" }],
  });
  return [frost, ward, ...(sources.scenes.some((scene) => scene.foregroundTiles?.length) ? [hazard] : []), rest];
}

export function ruleSourceName(trigger: TableRuleTrigger) {
  return trigger.kind === "game" ? ruleEventNames[trigger.event] : undefined;
}
export function durationChoices(source: boolean) {
  const common = {
    targetStart: "Recipient’s turn starts", targetEnd: "Recipient’s turn ends",
    roundStart: "Next round starts", combatEnd: "Combat ends",
  };
  return source ? { sourceStart: "Source’s next turn", ...common } : common;
}
export function recipientChoices(source: boolean, own = false): Partial<typeof ruleTargetNames> {
  if (own) {
    const { actor: _actor, ...choices } = ruleTargetNames;
    return choices;
  }
  return source ? ruleTargetNames : { actor: ruleTargetNames.actor };
}
