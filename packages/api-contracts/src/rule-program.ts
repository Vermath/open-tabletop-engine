// Shared vocabulary for the table rule editor, hosts and system authors.
// Deliberately bounded. There are no paths into arbitrary actor data, scripts or URLs.
export const gameRuleEvents = [
  "weaponHit", "hit", "criticalHit", "attackMiss", "spellCast", "actionUsed", "damaged", "healed",
  "turnStart", "turnEnd", "shortRest", "longRest",
] as const;
export type GameRuleEvent = typeof gameRuleEvents[number];
export interface GameRuleTrigger {
  kind: "game";
  event: GameRuleEvent;
  /** Optional source, equipment or action filters. All specified filters must match. */
  actorId?: string;
  itemId?: string;
  rollId?: string;
}

export const ruleDurations = ["sourceStart", "targetStart", "targetEnd", "roundStart", "combatEnd"] as const;
export type RuleDuration = typeof ruleDurations[number];
export const ruleLimits = ["none", "turn", "round", "combat"] as const;
export const ruleTargets = ["target", "targets", "source", "actor"] as const;
export const ruleDefenses = ["immunity", "resistance", "vulnerability"] as const;
export const ruleRollKinds = ["attack", "check", "save"] as const;
export const ruleMaxTargets = 24;
export const ruleMaxSteps = 6;
export const ruleMaxTests = 6;

export type RulePredicate =
  | { kind: "defense"; defense: typeof ruleDefenses[number]; damageType: string; negate: boolean }
  | { kind: "condition"; condition: string; negate: boolean }
  | { kind: "hp"; atMostPercent: number }
  | { kind: "resource"; resource: string; atLeast: number }
  | { kind: "area"; sceneId: string; tileId: string; negate: boolean };

export type RuleCost = { kind: "reaction" } | { kind: "resource"; resource: string; amount: number };
export type RuleModifier =
  | { kind: "speed"; delta: number; until: RuleDuration }
  | { kind: "condition"; condition: string; until: RuleDuration }
  | { kind: "resistance"; damageType: string; until: RuleDuration }
  | { kind: "advantage" | "disadvantage"; roll: typeof ruleRollKinds[number]; until: RuleDuration };

export type RuleStep =
  | { kind: "damage"; damageType: string; amount: string }
  | { kind: "heal" | "temporaryHp"; amount: string }
  | { kind: "resource"; resource: string; delta: number }
  | RuleModifier;

export interface RuleProgram {
  target: typeof ruleTargets[number];
  /** Set for a fixed recipient only. */
  actorId?: string;
  /** Per rule and source. "target" selects the first match, "targets" selects every match. */
  limit: typeof ruleLimits[number];
  /** Paid once by the source if a recipient passes all tests. */
  cost?: RuleCost;
  predicates: RulePredicate[];
  steps: RuleStep[];
}

export interface RuleBinding {
  sourceActorId?: string;
  targetActorIds: string[];
  itemId?: string;
  rollId?: string;
}

export interface RuleWindow {
  combatId: string;
  round: number;
  /** Stable participant ID, never the mutable initiative index. */
  turnId: string;
}
export interface StoredRuleUse {
  sourceActorId?: string;
  window: RuleWindow;
  /** The action that spent it. Undoing that action gives the use back. */
  eventId?: string;
}

export interface RuleRollReceipt {
  label: string;
  formula: string;
  total: number;
  /** Original, immutable die faces. A replay never rolls again. */
  faces: number[];
}

/** One pool and a bounded integer adjustment, or one constant. No bindings or exploding dice. */
export const ruleAmountPattern = "^(?:[1-9][0-9]{0,2}|(?:[1-9]|1[0-9]|20)d(?:[2-9]|[1-9][0-9]|100)(?:[+-][1-9][0-9]{0,2})?)$";
const amount = new RegExp(ruleAmountPattern);
const safeName = /^[a-zA-Z][a-zA-Z0-9_ -]{0,63}$/;
const reserved = new Set(["__proto__", "prototype", "constructor"]);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const only = (row: object, ...keys: string[]) => Object.keys(row).every((key) => keys.includes(key));
const oneOf = (v: unknown, list: readonly string[]) => typeof v === "string" && list.includes(v);
const integer = (v: unknown, low: number, high: number) => typeof v === "number" && Number.isInteger(v) && v >= low && v <= high;
const id = (v: unknown, draft: boolean) => typeof v === "string" && v.length <= 160 && !/[\u0000-\u001f\u007f]/.test(v)
  && (draft || (!!v && v.trim() === v));

export function gameRuleTriggerProblem(value: unknown, draft = false): string | undefined {
  if (!object(value) || value.kind !== "game" || !only(value, "kind", "event", "actorId", "itemId", "rollId") ||
      !oneOf(value.event, gameRuleEvents)) return "Choose a gameplay event.";
  if ([value.actorId, value.itemId, value.rollId].some((entry) => entry !== undefined && !id(entry, draft))) return "Choose a valid source.";
  if (!draft && (value.itemId || value.rollId)) {
    if (!value.actorId) return "Choose the actor who uses this action.";
    if (value.itemId && value.rollId) return "Filter by an item or an action, not both.";
    if (oneOf(value.event, ["turnStart", "turnEnd", "shortRest", "longRest"])) return "This event has no action to filter.";
  }
}

/** Allow incomplete device drafts, while bounding and type-checking every nested field. */
export function ruleProgramProblem(input: unknown, draft = false): string | undefined {
  const name = (v: unknown) => typeof v === "string" && v.length <= 64 && (draft || (
    safeName.test(v) && v.trim() === v && !reserved.has(v.toLowerCase())));
  if (!object(input) || !only(input, "target", "actorId", "limit", "cost", "predicates", "steps") ||
    !oneOf(input.target, ruleTargets) || !oneOf(input.limit, ruleLimits)) return "Choose a recipient and a use limit.";
  if (input.target === "actor" ? !id(input.actorId, draft) : input.actorId !== undefined) return "Choose a character to receive the effects.";
  const cost = input.cost;
  if (cost !== undefined && !(object(cost) && ((cost.kind === "reaction" && only(cost, "kind")) ||
      (cost.kind === "resource" && only(cost, "kind", "resource", "amount") && name(cost.resource)
        && integer(cost.amount, draft ? 0 : 1, 999))))) return "Choose a reaction or a resource cost from 1 to 999.";
  if (!Array.isArray(input.predicates) || input.predicates.length > ruleMaxTests) return "Use up to six tests.";
  for (const test of input.predicates) {
    if (!object(test)) return "Choose a test.";
    const flag = typeof test.negate === "boolean";
    if (test.kind === "defense" && only(test, "kind", "defense", "damageType", "negate") &&
        oneOf(test.defense, ruleDefenses) && name(test.damageType) && flag) continue;
    if (test.kind === "condition" && only(test, "kind", "condition", "negate") && name(test.condition) && flag) continue;
    if (test.kind === "hp" && only(test, "kind", "atMostPercent") && integer(test.atMostPercent, 0, 100)) continue;
    if (test.kind === "resource" && only(test, "kind", "resource", "atLeast") && name(test.resource) && integer(test.atLeast, 0, 999)) continue;
    if (test.kind === "area" && only(test, "kind", "sceneId", "tileId", "negate") && id(test.sceneId, draft) && id(test.tileId, draft) && flag) continue;
    return "Complete each test using a valid name, area, amount or percentage.";
  }
  if (!Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > ruleMaxSteps) return "Choose one to six effects.";
  const delta = (v: unknown, max: number) => integer(v, -max, max) && (draft || v !== 0);
  for (const step of input.steps) {
    if (!object(step)) return "Choose an effect.";
    if ((step.kind === "damage" && only(step, "kind", "amount", "damageType") && name(step.damageType)) ||
        (oneOf(step.kind, ["heal", "temporaryHp"]) && only(step, "kind", "amount"))) {
      if (typeof step.amount !== "string" || step.amount.length > 16 || (!draft && !amount.test(step.amount))) {
        return "Enter an amount like 5, 1d6 or 2d8+3. Use up to 20 dice with 2 to 100 sides.";
      }
      continue;
    }
    if (step.kind === "resource" && only(step, "kind", "resource", "delta") && name(step.resource) && delta(step.delta, 999)) continue;
    if (oneOf(step.until, ruleDurations)) {
      if (step.kind === "speed" && only(step, "kind", "delta", "until") && delta(step.delta, 120)) continue;
      if (step.kind === "condition" && only(step, "kind", "condition", "until") && name(step.condition)) continue;
      if (step.kind === "resistance" && only(step, "kind", "damageType", "until") && name(step.damageType)) continue;
      if (oneOf(step.kind, ["advantage", "disadvantage"]) && only(step, "kind", "roll", "until") && oneOf(step.roll, ruleRollKinds)) continue;
    }
    return "Complete each effect. Choose a nonzero change within 120 feet or 999 resource points.";
  }
}


/** Affected sheets carry only a mechanical modifier, never a GM's rule or narration. */
export function activeRuleModifiers(data: Record<string, unknown>): RuleModifier[] {
  const rules = data.rulesEngine;
  if (!object(rules) || !Array.isArray(rules.activeEffects)) return [];
  return rules.activeEffects.flatMap((entry) => {
    if (!object(entry) || entry.kind !== "tableModifier" || !object(entry.modifier) || !("until" in entry.modifier)) return [];
    if (ruleProgramProblem({ target: "target", limit: "none", predicates: [], steps: [entry.modifier] })) return [];
    return [entry.modifier as RuleModifier];
  });
}

export function tableRuleSpeedDelta(data: Record<string, unknown>): number {
  return activeRuleModifiers(data).reduce((total, effect) => total + (effect.kind === "speed" ? effect.delta : 0), 0);
}


export const ruleEventNames: Record<GameRuleEvent, string> = {
  weaponHit: "A weapon attack hits", hit: "An attack hits", criticalHit: "An attack scores a critical hit",
  attackMiss: "An attack misses", spellCast: "A spell is cast", actionUsed: "An action resolves",
  turnStart: "A turn begins", turnEnd: "A turn ends", shortRest: "A short rest ends", longRest: "A long rest ends",
  damaged: "An action deals damage", healed: "An action restores HP",
};
export const ruleDurationNames: Record<RuleDuration, string> = {
  sourceStart: "the start of the source’s next turn", targetStart: "the start of the recipient’s next turn",
  targetEnd: "the end of the recipient’s turn", roundStart: "the next round", combatEnd: "combat ends",
};
export const ruleTargetNames: Record<RuleProgram["target"], string> = {
  source: "Acting character", target: "First matching target", targets: "All matching targets", actor: "Specific character",
};

export function ruleTestLabel(test: RulePredicate, area?: string): string {
  switch (test.kind) {
    case "defense": return (test.negate ? "No " : "Has ") + test.defense + " to " + test.damageType;
    case "condition": return (test.negate ? "Does not have " : "Has ") + test.condition;
    case "hp": return "HP at or below " + test.atMostPercent + "%";
    case "resource": return test.resource + " at least " + test.atLeast;
    case "area": return (test.negate ? "Outside " : "Inside ") + (area ?? "the chosen area");
  }
}

export function ruleStepLabel(step: RuleStep): string {
  const change = (n: number) => (n > 0 ? "+" : "") + n;
  const duration = "until" in step ? " until " + ruleDurationNames[step.until] : "";
  switch (step.kind) {
    case "damage": return "Deal " + step.amount + " " + step.damageType + " damage";
    case "heal": return "Restore " + step.amount + " HP";
    case "temporaryHp": return "Grant " + step.amount + " temporary HP";
    case "resource": return step.resource + " " + change(step.delta);
    case "speed": return "Speed " + change(step.delta) + " ft" + duration;
    case "condition": return "Apply " + step.condition + duration;
    case "resistance": return "Resist " + step.damageType + " damage" + duration;
    case "advantage": case "disadvantage":
      return (step.kind === "advantage" ? "Advantage" : "Disadvantage") + " on " + step.roll + " rolls" + duration;
  }
}
