import type { Actor, Combat, CombatLegendaryActionPrompt } from "@open-tabletop/api-contracts";
import type { Dnd5eSrdLegendaryActions } from "./dnd-monster-stat-blocks.js";
import { limitedLegendaryOption } from "./dnd-legendary-strikes.js";
import type { RulesResolutionActorUpdate } from "./dnd-resolution-types.js";

type JsonRecord = Record<string, unknown>;

export interface Dnd5eSrdLegendaryActionLedger {
  maximumUses: number;
  remainingUses: number;
  resetRound: number;
  resetTurnIndex: number;
  inLair?: boolean;
  untilNextTurn?: string[];
  spent: Array<{ optionName: string; cost: number; round: number; afterTurnIndex: number; afterCombatantId?: string; usedAt: string }>;
}

export interface Dnd5eSrdLegendaryActionProgression {
  actorUpdates: RulesResolutionActorUpdate[];
  prompts: CombatLegendaryActionPrompt[];
}

export type Dnd5eSrdLegendaryActionSpendOutcome =
  | { ok: true; data: JsonRecord; remainingUses: number; maximumUses: number }
  | { ok: false; code: "legendary_actions_unavailable" | "legendary_action_incapacitated" | "legendary_action_invalid_cost" | "legendary_action_exhausted" | "legendary_action_already_spent"; reason: string };

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function clone(value: JsonRecord): JsonRecord {
  return JSON.parse(JSON.stringify(value)) as JsonRecord;
}

function integer(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.floor(value) : fallback;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function conditionId(value: unknown): string | undefined {
  const raw = typeof value === "string" ? value : text(record(value).id);
  return raw?.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function incapacitated(actor: Actor): boolean {
  const hp = record(actor.data.hp);
  if (typeof hp.current === "number" && hp.current <= 0) return true;
  if (actor.data.lifeState === "dead" || actor.data.lifeState === "defeated") return true;
  return (Array.isArray(actor.data.conditions) ? actor.data.conditions : []).some((condition) => ["incapacitated", "unconscious", "paralyzed", "petrified", "stunned", "dead"].includes(conditionId(condition) ?? ""));
}

/** Returns only fully structured source metadata; arbitrary prose is never executed. */
export function dnd5eSrdLegendaryActionsForActor(actor: Actor): Dnd5eSrdLegendaryActions | undefined {
  const raw = record(record(record(actor.data.monster).statBlock).legendaryActions);
  const uses = integer(raw.uses, 0);
  if (uses < 1) return undefined;
  const inLairUses = integer(raw.inLairUses, 0);
  const options = Array.isArray(raw.options) ? raw.options.filter((option): option is string => typeof option === "string" && option.trim().length > 0).map((option) => option.trim()) : [];
  return {
    uses,
    ...(inLairUses > 0 ? { inLairUses } : {}),
    options,
    resolution: "reviewed-manual"
  };
}

function maximumUses(actor: Actor, combatId: string, profile: Dnd5eSrdLegendaryActions): number {
  const stored = record(record(record(actor.data.rulesEngine).legendaryActions)[combatId]);
  return (record(actor.data.monster).inLair === true || stored.inLair === true) && profile.inLairUses ? profile.inLairUses : profile.uses;
}

function storedLedger(data: JsonRecord, combatId: string, maximum: number): Dnd5eSrdLegendaryActionLedger | undefined {
  const stored = record(record(record(data.rulesEngine).legendaryActions)[combatId]);
  if (Object.keys(stored).length === 0) return undefined;
  return {
    maximumUses: maximum,
    ...(stored.inLair === true ? { inLair: true } : {}),
    ...(Array.isArray(stored.untilNextTurn) ? { untilNextTurn: stored.untilNextTurn.filter((name): name is string => typeof name === "string") } : {}),
    remainingUses: Math.max(0, Math.min(maximum, integer(stored.remainingUses, maximum))),
    resetRound: Math.max(0, integer(stored.resetRound, 0)),
    resetTurnIndex: Math.max(0, integer(stored.resetTurnIndex, 0)),
    spent: Array.isArray(stored.spent) ? stored.spent.flatMap((raw) => {
      const use = record(raw);
      const optionName = text(use.optionName);
      const cost = integer(use.cost, 0);
      const usedAt = text(use.usedAt);
      return optionName && cost > 0 && usedAt ? [{ optionName, cost, round: Math.max(0, integer(use.round, 0)), afterTurnIndex: Math.max(0, integer(use.afterTurnIndex, 0)), ...(text(use.afterCombatantId) ? { afterCombatantId: text(use.afterCombatantId) } : {}), usedAt }] : [];
    }).slice(-100) : []
  };
}

function withLedger(data: JsonRecord, combatId: string, ledger: Dnd5eSrdLegendaryActionLedger): JsonRecord {
  const next = clone(data);
  const rulesEngine = { ...record(next.rulesEngine) };
  rulesEngine.legendaryActions = { ...record(rulesEngine.legendaryActions), [combatId]: ledger };
  next.rulesEngine = rulesEngine;
  return next;
}

function ensuredLedger(actor: Actor, combat: Pick<Combat, "id" | "round" | "turnIndex">, reset: boolean): Dnd5eSrdLegendaryActionLedger | undefined {
  const profile = dnd5eSrdLegendaryActionsForActor(actor);
  if (!profile) return undefined;
  const maximum = maximumUses(actor, combat.id, profile);
  const current = storedLedger(actor.data, combat.id, maximum);
  // A first window can open before this monster's first turn. A stepped-back
  // initiative pointer must not recharge a second time in the same round.
  if (!current || (reset && combat.round > current.resetRound)) return {
    maximumUses: maximum, remainingUses: maximum, resetRound: reset ? combat.round : 0, resetTurnIndex: combat.turnIndex,
    ...(current?.inLair ? { inLair: true } : {}), spent: current?.spent ?? [],
  };
  return { ...current, maximumUses: maximum, remainingUses: Math.min(maximum, current.remainingUses) };
}

type Window = Pick<Combat, "id" | "round" | "turnIndex"> & Partial<Pick<Combat, "combatants">>;

function spentHere(ledger: Dnd5eSrdLegendaryActionLedger, combat: Window) {
  const currentId = combat.combatants?.[combat.turnIndex]?.id;
  return ledger.spent.find((use) => use.round === combat.round &&
    (currentId && use.afterCombatantId ? use.afterCombatantId === currentId : use.afterTurnIndex === combat.turnIndex));
}

function promptFor(actor: Actor, combatantId: string, combat: Window, ledger: Dnd5eSrdLegendaryActionLedger, now: string): CombatLegendaryActionPrompt {
  const profile = dnd5eSrdLegendaryActionsForActor(actor)!;
  const spent = spentHere(ledger, combat);
  return {
    id: `legendary:${combat.id}:${combat.round}:${combat.turnIndex}:${actor.id}`,
    actorId: actor.id,
    combatantId,
    actorName: actor.name,
    round: combat.round,
    afterTurnIndex: combat.turnIndex,
    remainingUses: ledger.remainingUses,
    maximumUses: ledger.maximumUses,
    options: profile.options.filter((name) => !ledger.untilNextTurn?.includes(name)),
    ...(spent ? { spentOption: spent.optionName } : {}),
    ...(profile.inLairUses && !ledger.spent.length && profile.inLairUses > ledger.maximumUses ? { inLairUses: profile.inLairUses } : {}),
    resolution: "reviewed-manual",
    createdAt: now,
    updatedAt: now
  };
}

/** The normal post-turn prompt is removed when this monster's turn starts.
 * Surface its final chance before that reset, including in one-on-one fights. */
export function closingLegendaryActionPrompt(actor: Actor, combat: Combat, next: Combat["combatants"][number]): CombatLegendaryActionPrompt | undefined {
  const active = combat.combatants[combat.turnIndex];
  if (!combat.active || !active || active.actorId === actor.id || next.actorId !== actor.id || next.defeated || incapacitated(actor)) return;
  const ledger = ensuredLedger(actor, combat, false);
  if (!ledger || !ledger.remainingUses || spentHere(ledger, combat)) return;
  const prompt = promptFor(actor, next.id, combat, ledger, combat.updatedAt);
  if (prompt.options.length) return { ...prompt, atTurnEnd: true };
}

/** Resets on the legendary creature's own turn and emits prompts only at another creature's end-turn boundary. */
export function advanceDnd5eSrdLegendaryActions(
  actors: Actor[],
  combat: Pick<Combat, "id" | "round" | "turnIndex" | "combatants">,
  phase: "start_turn" | "end_turn",
  now: string
): Dnd5eSrdLegendaryActionProgression {
  const activeActorId = combat.combatants[combat.turnIndex]?.actorId;
  const actorUpdates: RulesResolutionActorUpdate[] = [];
  const prompts: CombatLegendaryActionPrompt[] = [];
  for (const actor of actors) {
    const combatant = combat.combatants.find((candidate) => candidate.actorId === actor.id);
    if (!combatant || combatant.defeated) continue;
    const profile = dnd5eSrdLegendaryActionsForActor(actor);
    if (!profile) continue;
    const reset = phase === "start_turn" && activeActorId === actor.id;
    const shouldOffer = phase === "end_turn" && activeActorId !== actor.id && !incapacitated(actor);
    if (!reset && !shouldOffer) continue;
    const ledger = ensuredLedger(actor, combat, reset);
    if (!ledger) continue;
    const previous = storedLedger(actor.data, combat.id, ledger.maximumUses);
    if (!previous || previous.resetRound !== ledger.resetRound) {
      actorUpdates.push({ actorId: actor.id, before: clone(actor.data), after: withLedger(actor.data, combat.id, ledger),
        reason: reset ? "legendary-actions-reset" : "legendary-actions-initialized" });
    }
    if (shouldOffer && ledger.remainingUses > 0) prompts.push(promptFor(actor, combatant.id, combat, ledger, now));
  }
  return { actorUpdates, prompts };
}

/** Pure reviewed spend; selection/targeting/effects are intentionally not auto-resolved. */
export function spendDnd5eSrdLegendaryAction(
  actor: Actor,
  combat: Window,
  input: { optionName: string; cost: number; usedAt: string; inLair?: boolean; atTurnEnd?: boolean }
): Dnd5eSrdLegendaryActionSpendOutcome {
  const profile = dnd5eSrdLegendaryActionsForActor(actor);
  if (!profile) return { ok: false, code: "legendary_actions_unavailable", reason: `${actor.name} has no structured legendary-action economy.` };
  if (incapacitated(actor)) return { ok: false, code: "legendary_action_incapacitated", reason: `${actor.name} cannot use legendary actions while incapacitated.` };
  const maximum = maximumUses(actor, combat.id, profile);
  const ledger = input.atTurnEnd ? ensuredLedger(actor, combat, false) : storedLedger(actor.data, combat.id, maximum);
  if (!ledger) return { ok: false, code: "legendary_actions_unavailable", reason: "Legendary actions have not been initialized for this combat." };
  if (!Number.isInteger(input.cost) || input.cost < 1 || input.cost > maximum) return { ok: false, code: "legendary_action_invalid_cost", reason: `Legendary-action cost must be an integer from 1 to ${maximum}.` };
  if (ledger.remainingUses < input.cost) return { ok: false, code: "legendary_action_exhausted", reason: `${actor.name} has ${ledger.remainingUses} legendary action use${ledger.remainingUses === 1 ? "" : "s"} remaining.` };
  const optionName = input.optionName.trim();
  if (!optionName || optionName.length > 120) return { ok: false, code: "legendary_actions_unavailable", reason: "A reviewed legendary-action option name is required." };
  if (!profile.options.includes(optionName)) return { ok: false, code: "legendary_actions_unavailable", reason: "Choose an option on this monster’s stat block." };
  if (spentHere(ledger, combat)) return { ok: false, code: "legendary_action_already_spent", reason: "This monster already took a legendary action after that turn." };
  if (ledger.untilNextTurn?.includes(optionName)) return { ok: false, code: "legendary_action_already_spent", reason: optionName + " can be used again at the start of the monster’s next turn." };
  if (input.inLair && (!profile.inLairUses || ledger.spent.length || profile.inLairUses <= maximum)) {
    return { ok: false, code: "legendary_actions_unavailable", reason: "Choose the lair pool only on the first use of this encounter." };
  }
  const adjusted = input.inLair ? profile.inLairUses! : maximum;
  const remainingUses = ledger.remainingUses + adjusted - maximum - input.cost;
  const afterCombatantId = combat.combatants?.[combat.turnIndex]?.id;
  const nextLedger = {
    ...ledger, maximumUses: adjusted, remainingUses,
    ...(input.inLair ? { inLair: true } : {}),
    ...(limitedLegendaryOption(actor, optionName) ? { untilNextTurn: [...(ledger.untilNextTurn ?? []), optionName] } : {}),
    spent: [...ledger.spent, { optionName, cost: input.cost, round: combat.round, afterTurnIndex: combat.turnIndex, ...(afterCombatantId ? { afterCombatantId } : {}), usedAt: input.usedAt }].slice(-100)
  };
  return { ok: true, data: withLedger(actor.data, combat.id, nextLedger), remainingUses, maximumUses: adjusted };
}
