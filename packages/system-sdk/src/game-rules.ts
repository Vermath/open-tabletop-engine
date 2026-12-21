import {
  gameRuleTriggerProblem, ruleMaxTargets, ruleProgramProblem, type GameRuleEvent, type GameRuleTrigger,
  type RuleBinding, type RuleCost, type RuleModifier, type RulePredicate, type RuleProgram, type RuleStep,
  type RuleWindow, type StoredRuleUse,
} from "@open-tabletop/api-contracts/table-rules";

/**
 * Host-independent. An adapter supplies entitled facts and applies all commands
 * transactionally. Missing evidence never satisfies a negative predicate.
 */
export interface RuleFacts {
  hp?: { current: number; max: number };
  conditions?: readonly string[];
  defenses?: Partial<Record<"resistance" | "immunity" | "vulnerability", readonly string[]>>;
  resources?: Readonly<Record<string, number>>;
  reactionAvailable?: boolean;
}

export interface RuleWorld {
  window?: RuleWindow;
  /** Preserve initiative order. A missing character means a turn without an actor. */
  turns?: ReadonlyArray<{ id: string; actorId?: string }>;
  facts(actorId: string): RuleFacts | undefined;
  inside?(actorId: string, sceneId: string, tileId: string): boolean | undefined;
}

export interface RuleExpiry {
  combatId: string;
  timing: "start_turn" | "end_turn" | "start_round" | "combat_end";
  round?: number;
  anchorActorId?: string;
}

export type RuleInstruction =
  | { actorId: string; effect: Extract<RuleStep, { amount: string }>; amount: number }
  | { actorId: string; effect: RuleModifier; expiry: RuleExpiry }
  | { actorId: string; effect: Extract<RuleStep, { kind: "resource" }> };

export type RulePlan = { status: "ready"; recipients: string[]; uses: StoredRuleUse[]; cost?: { actorId: string; cost: RuleCost } }
  | { status: "skip" | "blocked"; reason: string };

export function gameRuleMatches(trigger: GameRuleTrigger, event: GameRuleEvent, binding: RuleBinding): boolean {
  return !gameRuleTriggerProblem(trigger) && trigger.event === event &&
    (!trigger.actorId || trigger.actorId === binding.sourceActorId) &&
    (!trigger.itemId || trigger.itemId === binding.itemId) &&
    (!trigger.rollId || trigger.rollId === binding.rollId);
}

function has(values: readonly string[] | undefined, name: string, negate: boolean): boolean {
  return !!values && values.some((value) => value.trim().toLowerCase() === name.toLowerCase()) !== negate;
}

function pool(facts: RuleFacts, resource: string, amount: number): boolean {
  const pools = facts.resources;
  if (!pools || !Object.hasOwn(pools, resource)) return false;
  const current = pools[resource];
  return current !== undefined && Number.isSafeInteger(current) && current >= amount;
}

function passes(test: RulePredicate, actorId: string, facts: RuleFacts, world: RuleWorld): boolean {
  switch (test.kind) {
    case "defense": return has(facts.defenses?.[test.defense], test.damageType, test.negate);
    case "condition": return has(facts.conditions, test.condition, test.negate);
    case "resource": return pool(facts, test.resource, test.atLeast);
    case "hp": return !!facts.hp && Number.isFinite(facts.hp.max) && facts.hp.max > 0 && facts.hp.current >= 0 &&
      100 * facts.hp.current <= test.atMostPercent * facts.hp.max;
    case "area": return world.inside?.(actorId, test.sceneId, test.tileId) === !test.negate;
  }
}

export function ruleExpiry(until: RuleModifier["until"], source: string | undefined, target: string, world: RuleWorld): RuleExpiry | undefined {
  const { window: turn, turns } = world;
  if (!turn) return;
  const { combatId, round, turnId } = turn;
  if (until === "combatEnd") return { combatId, timing: "combat_end" };
  if (until === "roundStart") return { combatId, timing: "start_round", round: round + 1 };
  if (!turns) return;
  const anchorActorId = until === "sourceStart" ? source : target;
  if (!anchorActorId) return;
  const current = turns.findIndex((seat) => seat.id === turnId);
  const anchor = turns.findIndex((seat) => seat.actorId === anchorActorId);
  if (current < 0 || anchor < 0) return;
  const end = until === "targetEnd";
  return {
    combatId, timing: end ? "end_turn" : "start_turn", anchorActorId,
    round: round + (anchor < current || (!end && anchor === current) ? 1 : 0),
  };
}

function sameWindow(limit: RuleProgram["limit"], previous: RuleWindow, current: RuleWindow) {
  if (previous.combatId !== current.combatId) return false;
  if (limit === "combat") return true;
  if (previous.round !== current.round) return false;
  return limit === "round" || (limit === "turn" && previous.turnId === current.turnId);
}

/** Previewing or skipping a rule does not spend a use. Save uses only after a successful batch. */
export function planRuleProgram(program: RuleProgram, binding: RuleBinding, world: RuleWorld, previous: readonly StoredRuleUse[] = []): RulePlan {
  const issue = ruleProgramProblem(program);
  if (issue) return { status: "blocked", reason: issue };
  const { sourceActorId: source } = binding;
  const { window } = world;
  const { limit, cost } = program;
  if (!window && (limit !== "none" || cost?.kind === "reaction" || program.steps.some((step) => "until" in step))) {
    return { status: "skip", reason: "This rule needs an active combat turn." };
  }
  const uses = window && limit !== "none" ? previous.filter((use) => sameWindow(limit, use.window, window)) : [];
  if (uses.some((use) => use.sourceActorId === source)) return { status: "skip", reason: "Already used this " + limit + "." };
  const candidates = program.target === "source" ? [source] : program.target === "actor" ? [program.actorId] : binding.targetActorIds;
  if (candidates.length > ruleMaxTargets) return { status: "blocked", reason: "Too many targets for one rule." };
  const recipients: string[] = [];
  for (const actorId of new Set(candidates)) {
    if (!actorId) continue;
    const facts = world.facts(actorId);
    if (!facts) return { status: "blocked", reason: "A linked character is unavailable." };
    if (!program.predicates.every((test) => passes(test, actorId, facts, world))) continue;
    if (program.steps.some((step) => "until" in step && !ruleExpiry(step.until, source, actorId, world))) {
      return { status: "skip", reason: "The character anchoring this duration needs a turn in combat." };
    }
    recipients.push(actorId);
    if (program.target === "target") break;
  }
  if (!recipients.length) return { status: "skip", reason: "No recipient meets every test." };
  if (cost) {
    const sourceFacts = source && world.facts(source);
    if (!sourceFacts) return { status: "blocked", reason: "Choose a source to pay this cost." };
    if (cost.kind === "reaction" ? !sourceFacts.reactionAvailable : !pool(sourceFacts, cost.resource, cost.amount)) {
      return { status: "skip", reason: "The source cannot pay this cost." };
    }
  }
  if (window && limit !== "none") {
    if (uses.length >= 256) return { status: "blocked", reason: "This rule reached its source limit for this interval." };
    uses.push({ sourceActorId: source, window: { ...window } });
  }
  return { status: "ready", recipients, uses, ...(source && cost ? { cost: { actorId: source, cost } } : {}) };
}

/**
 * Resolve in author order, using a supplied die roller or a recorded roll tape.
 * Numbers stay literal, rolls are never evaluated as code. Hosts may combine
 * consecutive damage instructions into a single multi-component hit.
 */
export function resolveRuleSteps(
  program: RuleProgram, binding: RuleBinding, world: RuleWorld, plan: Extract<RulePlan, { status: "ready" }>,
  roll: (formula: string, actorId: string, step: RuleStep["kind"]) => number,
): RuleInstruction[] {
  const issue = ruleProgramProblem(program);
  if (issue || !plan.recipients.length || plan.recipients.length > ruleMaxTargets) throw new Error(issue ?? "Choose eligible targets.");
  return program.steps.flatMap((effect) => plan.recipients.map((actorId): RuleInstruction => {
    if ("amount" in effect) {
      const amount = effect.amount.includes("d") ? roll(effect.amount, actorId, effect.kind) : Number(effect.amount);
      if (!Number.isSafeInteger(amount) || Math.abs(amount) > 2999) throw new Error("Invalid rule roll.");
      return { actorId, effect, amount: Math.max(0, amount) };
    }
    if ("until" in effect) {
      const expiry = ruleExpiry(effect.until, binding.sourceActorId, actorId, world);
      if (!expiry) throw new Error("The turn order changed while resolving this effect.");
      return { actorId, effect, expiry };
    }
    return { actorId, effect };
  }));
}
