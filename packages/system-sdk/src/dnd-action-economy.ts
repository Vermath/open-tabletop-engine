import type { Combat, Dnd5eSrdAttackOutcome, Dnd5eSrdCriticalOutcome, Item } from "@open-tabletop/api-contracts";
import { dndSavageAttackerWeapon } from "@open-tabletop/api-contracts/dnd-gear";
import type { Dnd5eSrdActionResolutionInput, RulesResolutionBlocked } from "./index.js";
import {
  multiattackGroupUse, multiattackProgress, resolveMultiattack, restoreMultiattack, type MultiattackProgress,
} from "./dnd-multiattack.js";
import {
  DND_5E_SRD_CONCENTRATION_ROLL_ID,
  DND_5E_SRD_DEVOTION_SACRED_WEAPON_ROLL_ID,
  DND_5E_SRD_DRAGONBORN_BREATH_WEAPON_ROLL_ID,
  DND_5E_SRD_UNARMED_STRIKE_ROLL_ID
} from "./dnd-roll-identifiers.js";
export type { Dnd5eSrdAttackOutcome, Dnd5eSrdCriticalOutcome } from "@open-tabletop/api-contracts";

type JsonRecord = Record<string, unknown>;

export type Dnd5eSrdActionKind = "action" | "bonusAction" | "reaction" | "free";

export interface Dnd5eSrdActionClassificationIssue {
  field: "action" | "activation" | "actionEconomy" | "classification";
  value: string;
}

function supportedActionEconomyValue(field: Dnd5eSrdActionClassificationIssue["field"], value: string): boolean {
  const normalized = value.trim().toLowerCase();
  if (field === "activation") return ["free", "no-action", "on-hit", "follow-up", "bonus", "bonus-action", "reaction"].includes(normalized);
  if (field === "actionEconomy") return ["action", "bonus action", "bonusaction", "reaction", "free"].includes(normalized);
  if (field !== "action") return false;
  if (["action", "magic", "magic action", "hide", "utilize", "study", "search", "action or ritual", "action or 8 hours", "part of the attack action", "replace one attack from the attack action", "no action required"].includes(normalized)) return true;
  if (normalized.includes("bonus") || normalized.includes("reaction")) return true;
  return /^\d+ (?:minute|minutes|hour|hours)(?: or ritual| rite)?$/.test(normalized);
}

/** Strict audit companion to the fail-closed runtime classifier. */
export function dnd5eSrdActionClassificationIssues(roll: { id: string; formula: string; metadata?: Record<string, unknown> }): Dnd5eSrdActionClassificationIssue[] {
  const metadata = record(roll.metadata);
  const fields = ["action", "activation", "actionEconomy"] as const;
  const explicit = fields.flatMap((field) => text(metadata[field]) ? [{ field, value: text(metadata[field])! }] : []);
  const unsupported = explicit.filter(({ field, value }) => !supportedActionEconomyValue(field, value));
  if (unsupported.length > 0) return unsupported;
  if (explicit.length > 0 || metadata.reaction === true || roll.formula === "0" || roll.id.endsWith("-attack") || roll.id === "death-save" || roll.id === "concentration" || roll.id === DND_5E_SRD_CONCENTRATION_ROLL_ID || roll.id === "initiative" || /^(?:ability|save|skill|tool)-/.test(roll.id)) return [];
  return [{ field: "classification", value: "missing" }];
}

/** Classifies only the economy used by the authoritative resolver. */
export function dnd5eSrdActionKind(roll: { id: string; formula: string; metadata?: Record<string, unknown> }): Dnd5eSrdActionKind {
  if (roll.id === "death-save" || roll.id === "concentration" || roll.id === DND_5E_SRD_CONCENTRATION_ROLL_ID || roll.id === "initiative" || /^(?:ability|save|skill|tool)-/.test(roll.id)) return "free";
  const metadata = record(roll.metadata);
  const activations = [metadata.action, metadata.activation, metadata.actionEconomy]
    .map((value) => text(value)?.toLowerCase())
    .filter((value): value is string => Boolean(value));
  const explicitActivation = text(metadata.activation)?.toLowerCase();
  if (explicitActivation === "free" || explicitActivation === "no-action" || explicitActivation === "on-hit" || explicitActivation === "follow-up") return "free";
  if (metadata.reaction === true || activations.some((activation) => activation.includes("reaction")) || roll.id.includes("retaliation") || roll.id.includes("cutting-words")) return "reaction";
  if (activations.some((activation) => activation.includes("bonus"))) return "bonusAction";
  if (activations.some((activation) => activation === "free" || activation === "no action required" || activation === "no-action" || activation === "on-hit" || activation === "follow-up")) return "free";
  if (roll.formula === "0" && activations.length === 0 && roll.id !== DND_5E_SRD_UNARMED_STRIKE_ROLL_ID) return "free";
  return "action";
}

export interface Dnd5eSrdTurnActionUse {
  rollId: string;
  usedAt: string;
  /** A feature's own action. It is listed like a spell but isn't a Magic action. */
  ability?: true;
  /** A separate stat-block action, never an Attack action or Extra Attack. */
  multiattack?: MultiattackProgress;
  /** One Attack action can be resolved over several reviewed rolls. */
  attack?: {
    limit: number;
    used: number;
    weapon?: true;
    lightWeaponIds?: string[];
    once?: string[];
  };
}

/** Persisted per-combat, per-turn standard-Action ledger. */
export interface Dnd5eSrdTurnActionLedger {
  round: number;
  turnIndex: number;
  actorId: string;
  actionsUsed: number;
  actionSurgeGrants: number;
  uses: Dnd5eSrdTurnActionUse[];
  actionSurgeUsedAt?: string;
  magicActionUsed?: true;
  spellSlotCast?: true;
  lightExtraAttack?: "bonus" | "nick";
  savageAttacker?: true;
}

export interface Dnd5eSrdActionEconomyBlocked {
  code: "action_out_of_turn" | "action_already_used" | "action_surge_out_of_turn" | "action_surge_already_used"
    | "attack_limit" | "attack_once" | "magic_action_used" | "spell_slot_cast"
    | "light_attack_required" | "light_attack_used" | "multiattack_choice";
  reason: string;
}

export interface Dnd5eSrdActionEconomyAuditEvent {
  code: "action.used" | "attack.continued" | "action-surge.granted" | "continuation.armed" | "continuation.consumed";
  actorId: string;
  rollId: string;
  message: string;
  data: Record<string, unknown>;
}

export interface Dnd5eSrdActionEconomyResult {
  data: JsonRecord;
  ledger?: Dnd5eSrdTurnActionLedger;
  blocked?: Dnd5eSrdActionEconomyBlocked;
  auditEvents: Dnd5eSrdActionEconomyAuditEvent[];
}

export interface Dnd5eSrdContinuationAllowance {
  rollId: string;
  exclusiveGroup?: string;
  spellSlotLevel?: number;
  oncePerTurn?: boolean;
  /** Use this allowance against exactly one of these qualifying hits. */
  singleTargetIds?: string[];
  omitPositiveModifier?: true;
}

export interface Dnd5eSrdContinuationGrant {
  sourceRollId: string;
  reaction?: true;
  allowances: Dnd5eSrdContinuationAllowance[];
  targetActorIds: string[];
  criticalOutcomes?: Dnd5eSrdCriticalOutcome[];
  /** Targets for which the source attack was an un-negated critical hit. */
  criticalHitTargetActorIds?: string[];
  sourceDamageType?: string;
}

export interface Dnd5eSrdContinuationResult {
  data: JsonRecord;
  blocked?: { code: "continuation_missing" | "continuation_out_of_turn" | "continuation_ambiguous" | "continuation_pending" | "savage_attacker_hit"; reason: string };
  continuationId?: string;
  criticalOutcomes?: Dnd5eSrdCriticalOutcome[];
  /** Targets whose follow-up damage must use the critical-hit formula. */
  criticalHitTargetActorIds?: string[];
  sourceDamageType?: string;
  omitPositiveModifier?: true;
  auditEvents: Dnd5eSrdActionEconomyAuditEvent[];
}

function record(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function finiteInteger(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : fallback;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function parsedCriticalOutcomes(value: unknown, targetActorIds?: string[]): Dnd5eSrdCriticalOutcome[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    const outcome = record(raw);
    const targetActorId = text(outcome.targetActorId);
    const criticalMinimum = typeof outcome.criticalMinimum === "number" && Number.isInteger(outcome.criticalMinimum) && outcome.criticalMinimum >= 1 && outcome.criticalMinimum <= 20
      ? outcome.criticalMinimum
      : undefined;
    const attackOutcome = text(outcome.outcome);
    if (!targetActorId || targetActorIds && !targetActorIds.includes(targetActorId) || criticalMinimum === undefined || !["miss", "hit", "critical-hit", "unresolved"].includes(attackOutcome ?? "")) return [];
    const naturalD20 = typeof outcome.naturalD20 === "number" && Number.isInteger(outcome.naturalD20) && outcome.naturalD20 >= 1 && outcome.naturalD20 <= 20
      ? outcome.naturalD20
      : undefined;
    return [{
      targetActorId,
      ...(naturalD20 !== undefined ? { naturalD20 } : {}),
      criticalMinimum,
      outcome: attackOutcome as Dnd5eSrdAttackOutcome,
      criticalNegated: outcome.criticalNegated === true,
      finalCritical: outcome.finalCritical === true
    }];
  });
}

function currentActorId(combat: Pick<Combat, "turnIndex" | "combatants">): string | undefined {
  return combat.combatants[combat.turnIndex]?.actorId;
}

function parsedUse(entry: unknown, data: JsonRecord, combat: Pick<Combat, "id" | "round">): Dnd5eSrdTurnActionUse[] {
  const value = record(entry);
  const rollId = text(value.rollId);
  const usedAt = text(value.usedAt);
  if (!rollId || !usedAt) return [];
  const use: Dnd5eSrdTurnActionUse = { rollId, usedAt, ...(value.ability === true && { ability: true }) };
  if ("multiattack" in value) {
    const restored = restoreMultiattack(data, combat, rollId, value.multiattack);
    if (restored) use.multiattack = restored;
    return [use];
  }
  const attack = record(value.attack);
  const limit = finiteInteger(attack.limit);
  const used = finiteInteger(attack.used, -1);
  // An older save records only the spent Action. Never infer unused attacks.
  if (limit >= 1 && limit <= 4 && used >= 0 && used <= limit) {
    use.attack = { limit, used };
    if (attack.weapon === true) use.attack.weapon = true;
    if (Array.isArray(attack.lightWeaponIds)) {
      use.attack.lightWeaponIds = attack.lightWeaponIds.filter((id): id is string => Boolean(text(id)));
    }
    if (Array.isArray(attack.once)) use.attack.once = attack.once.filter((id): id is string => typeof id === "string");
  }
  return [use];
}

export function dnd5eSrdTurnActionLedger(data: JsonRecord, combat: Pick<Combat, "id" | "round" | "turnIndex">, actorId: string): Dnd5eSrdTurnActionLedger {
  const rules = record(data.rulesEngine);
  const economy = record(rules.actionEconomy);
  const actions = record(economy.standardActions);
  const stored = record(actions[combat.id]);
  // Actual start_turn progression clears these ledgers. Initiative positions can
  // change during the same turn, so an array index must not restore spent actions.
  const sameTurn = finiteInteger(stored.round, -1) === combat.round
    && text(stored.actorId) === actorId;
  if (!sameTurn) {
    return { round: combat.round, turnIndex: combat.turnIndex, actorId, actionsUsed: 0, actionSurgeGrants: 0, uses: [] };
  }
  const uses = Array.isArray(stored.uses) ? stored.uses.flatMap((entry) => parsedUse(entry, data, combat)) : [];
  return {
    round: combat.round,
    turnIndex: combat.turnIndex,
    actorId,
    actionsUsed: finiteInteger(stored.actionsUsed),
    actionSurgeGrants: Math.min(1, finiteInteger(stored.actionSurgeGrants)),
    uses,
    ...(stored.magicActionUsed === true || uses.some((use) => use.rollId.startsWith("spell-") && !use.ability) ? { magicActionUsed: true } : {}),
    ...(stored.spellSlotCast === true ? { spellSlotCast: true } : {}),
    ...(stored.lightExtraAttack === "bonus" || stored.lightExtraAttack === "nick" ? { lightExtraAttack: stored.lightExtraAttack } : {}),
    ...(stored.savageAttacker === true ? { savageAttacker: true } : {}),
    ...(text(stored.actionSurgeUsedAt) ? { actionSurgeUsedAt: text(stored.actionSurgeUsedAt) } : {})
  };
}

function withLedger(data: JsonRecord, combatId: string, ledger: Dnd5eSrdTurnActionLedger): JsonRecord {
  const rules = { ...record(data.rulesEngine) };
  const economy = { ...record(rules.actionEconomy) };
  const standardActions = { ...record(economy.standardActions), [combatId]: ledger };
  economy.standardActions = standardActions;
  rules.actionEconomy = economy;
  return { ...data, rulesEngine: rules };
}

/** The attack paid for the weapon use. The separate feat cost belongs to the
 * character's turn, even across Extra Attack, Light weapons and Action Surge. */
export function savageAttackerProblem(
  { actor, combat, items = [], options, roll, targets = [] }: Dnd5eSrdActionResolutionInput, item?: Item
): RulesResolutionBlocked | undefined {
  const target = targets[0]?.actor;
  if (!options?.applyEffect || options.reactionUse || options.ignoreSourceActionRestrictions ||
      !combat?.active || combat.campaignId !== actor.campaignId || currentActorId(combat) !== actor.id ||
      targets.length !== 1 || !target || target.id === actor.id || target.campaignId !== actor.campaignId ||
      target.systemId !== actor.systemId || !combat.combatants.some((row) => row.actorId === target.id)) {
    return { code: "savage_attacker_turn", reason: "Apply weapon damage to one other combatant on your own turn to use Savage Attacker." };
  }
  if (!item || item.campaignId !== actor.campaignId || item.systemId !== actor.systemId ||
      dndSavageAttackerWeapon(actor, roll, items) !== item) {
    return { code: "savage_attacker_weapon", reason: "Savage Attacker requires the feat and the normal or Versatile damage of an equipped weapon." };
  }
  if (dnd5eSrdTurnActionLedger(actor.data, combat, actor.id).savageAttacker) {
    return { code: "savage_attacker_used", reason: "Savage Attacker has already been used this turn." };
  }
}

export function spendSavageAttacker(data: JsonRecord, combat: Combat, actorId: string) {
  const ledger = dnd5eSrdTurnActionLedger(data, combat, actorId);
  ledger.savageAttacker = true;
  return { data: withLedger(data, combat.id, ledger), ledger };
}

/** Hasten can be used before, between or after the ordinary Slams. */
export function refreshMultiattack(data: JsonRecord, actorId: string, combat: Combat): JsonRecord {
  const ledger = dnd5eSrdTurnActionLedger(data, combat, actorId);
  return ledger.uses.some((use) => use.multiattack) ? withLedger(data, combat.id, ledger) : data;
}

function continuationLedger(data: JsonRecord, combat: Pick<Combat, "id" | "round" | "turnIndex">, actorId: string): JsonRecord {
  const stored = record(record(record(record(data.rulesEngine).actionEconomy).continuations)[combat.id]);
  return finiteInteger(stored.round, -1) === combat.round && text(stored.actorId) === actorId
    ? stored
    : { round: combat.round, turnIndex: combat.turnIndex, actorId, tickets: [] };
}

function withContinuationLedger(data: JsonRecord, combatId: string, ledger: JsonRecord): JsonRecord {
  const rules = { ...record(data.rulesEngine) };
  const economy = { ...record(rules.actionEconomy) };
  economy.continuations = { ...record(economy.continuations), [combatId]: ledger };
  rules.actionEconomy = economy;
  return { ...data, rulesEngine: rules };
}

/** Arms the exact, same-turn continuations produced by a committed attack or primary damage roll. */
export function grantDnd5eSrdContinuations(
  data: JsonRecord,
  actorId: string,
  grant: Dnd5eSrdContinuationGrant,
  combat: Pick<Combat, "id" | "round" | "turnIndex" | "combatants"> | undefined,
  now: string
): Dnd5eSrdContinuationResult {
  if (!combat || grant.allowances.length === 0 || currentActorId(combat) !== actorId) return { data, auditEvents: [] };
  const ledger = continuationLedger(data, combat, actorId);
  const consumedRollIds = Array.isArray(ledger.consumedRollIds) ? ledger.consumedRollIds.filter((value): value is string => typeof value === "string") : [];
  const availableAllowances = grant.allowances.filter((allowance) => !allowance.oncePerTurn || !consumedRollIds.includes(allowance.rollId));
  if (availableAllowances.length === 0) return { data, auditEvents: [] };
  const tickets = Array.isArray(ledger.tickets) ? ledger.tickets.map(record) : [];
  const sequence = Math.max(0, finiteInteger(ledger.nextSequence, 0)) + 1;
  const continuationId = `${combat.id}:${combat.round}:${combat.turnIndex}:${actorId}:${sequence}`;
  const ticket = {
    continuationId,
    sourceRollId: grant.sourceRollId,
    ...(grant.reaction ? { reaction: true } : {}),
    allowances: availableAllowances.map((allowance) => ({ ...allowance })),
    targetActorIds: [...new Set(grant.targetActorIds)],
    ...(grant.criticalHitTargetActorIds?.length ? { criticalHitTargetActorIds: [...new Set(grant.criticalHitTargetActorIds)] } : {}),
    ...(grant.criticalOutcomes?.length ? { criticalOutcomes: grant.criticalOutcomes.map((outcome) => ({ ...outcome })) } : {}),
    ...(grant.sourceDamageType ? { sourceDamageType: grant.sourceDamageType } : {}),
    armedAt: now
  };
  return {
    data: withContinuationLedger(data, combat.id, { ...ledger, nextSequence: sequence, tickets: [...tickets, ticket] }),
    continuationId,
    ...(grant.criticalOutcomes?.length ? { criticalOutcomes: grant.criticalOutcomes.map((outcome) => ({ ...outcome })) } : {}),
    auditEvents: [{ code: "continuation.armed", actorId, rollId: grant.sourceRollId, message: "Action continuation armed", data: { combatId: combat.id, continuationId, allowedRollIds: availableAllowances.map((allowance) => allowance.rollId), targetActorIds: ticket.targetActorIds, criticalOutcomes: grant.criticalOutcomes?.map((outcome) => ({ ...outcome })) ?? [] } }]
  };
}

/** Requires and atomically consumes one matching same-turn continuation allowance. */
export function consumeDnd5eSrdContinuation(
  data: JsonRecord,
  actorId: string,
  rollId: string,
  targetActorIds: string[],
  combat: Pick<Combat, "id" | "round" | "turnIndex" | "combatants"> & Partial<Pick<Combat, "active" | "updatedAt" | "actions">> | undefined,
  spellSlotLevel?: number,
  continuationId?: string,
  requiredWeaponAttackId?: string
): Dnd5eSrdContinuationResult {
  if (!combat) return { data, blocked: { code: "continuation_missing", reason: `${rollId} requires a matching committed predecessor.` }, auditEvents: [] };
  if (currentActorId(combat) !== actorId) return { data, blocked: { code: "continuation_out_of_turn", reason: `${rollId} can be continued only on this actor's turn.` }, auditEvents: [] };
  const ledger = continuationLedger(data, combat, actorId);
  const tickets = Array.isArray(ledger.tickets) ? ledger.tickets.map(record) : [];
  const requestedTargets = [...new Set(targetActorIds)];
  const matches = (allowance: JsonRecord) =>
    text(allowance.rollId) === rollId
    && (typeof allowance.spellSlotLevel !== "number" || allowance.spellSlotLevel === spellSlotLevel)
    && (allowance.singleTargetIds === undefined || (Array.isArray(allowance.singleTargetIds)
      && requestedTargets.length === 1 && allowance.singleTargetIds.includes(requestedTargets[0])));
  const matchingTicketIndexes: number[] = [];
  for (let index = tickets.length - 1; index >= 0; index -= 1) {
    const ticket = tickets[index]!;
    if (continuationId && text(ticket.continuationId) !== continuationId) continue;
    const storedTargets = Array.isArray(ticket.targetActorIds) ? ticket.targetActorIds.filter((value): value is string => typeof value === "string") : [];
    const allowances = Array.isArray(ticket.allowances) ? ticket.allowances.map(record) : [];
    if (allowances.some(matches)
      && (storedTargets.length === 0 ? requestedTargets.length === 0 : requestedTargets.length > 0 && requestedTargets.every((targetId) => storedTargets.includes(targetId)))) matchingTicketIndexes.push(index);
  }
  if (!continuationId && matchingTicketIndexes.length > 1) return { data, blocked: { code: "continuation_ambiguous", reason: `${rollId} matches more than one predecessor; choose the exact continuation.` }, auditEvents: [] };
  const ticketIndex = matchingTicketIndexes[0] ?? -1;
  if (ticketIndex < 0) return { data, blocked: { code: "continuation_missing", reason: `${rollId} requires an unused matching predecessor from this turn and target.` }, auditEvents: [] };
  const ticket = tickets[ticketIndex]!;
  const matchedContinuationId = text(ticket.continuationId);
  if (requiredWeaponAttackId) {
    const outcomes = parsedCriticalOutcomes(ticket.criticalOutcomes, requestedTargets);
    const outcome = outcomes[0]?.outcome;
    // The primary allowance is shared by all hits on the ticket. Spending it
    // on a single Savage Attacker roll would discard the other hits.
    if (!matchedContinuationId || ticket.sourceRollId !== requiredWeaponAttackId || ticket.reaction ||
        !Array.isArray(ticket.targetActorIds) || ticket.targetActorIds.length !== 1 || ticket.targetActorIds[0] !== requestedTargets[0] ||
        requestedTargets.length !== 1 || outcomes.length !== 1 || (outcome !== "hit" && outcome !== "critical-hit")) {
      return { data, blocked: { code: "savage_attacker_hit", reason: "Savage Attacker requires a confirmed hit on a single target with this weapon on your turn." }, auditEvents: [] };
    }
  }
  const allowances = Array.isArray(ticket.allowances) ? ticket.allowances.map(record) : [];
  const matched = allowances.find(matches)!;
  const exclusiveGroup = text(matched.exclusiveGroup);
  const spends = (allowance: JsonRecord) => exclusiveGroup ? text(allowance.exclusiveGroup) === exclusiveGroup : text(allowance.rollId) === rollId;
  // A pending effect hasn't changed the actor's ledger yet. Reserve only the
  // allowance it would spend, including alternatives such as Versatile damage.
  if (matchedContinuationId && combat.active && combat.updatedAt && combat.actions?.some(action =>
    action.combatId === combat.id && action.status === "pending_gm" && action.expectedCombatUpdatedAt === combat.updatedAt &&
    action.actorId === actorId && action.continuationId === matchedContinuationId && action.preparedPreviewKey &&
    allowances.some(allowance => text(allowance.rollId) === action.rollId && spends(allowance))
  )) {
    return { data, blocked: { code: "continuation_pending", reason: "This follow-up is awaiting GM confirmation. Ask the GM to reject it before rolling again." }, auditEvents: [] };
  }
  const remaining = allowances.filter(allowance => !spends(allowance));
  if (remaining.length > 0) tickets[ticketIndex] = { ...ticket, allowances: remaining };
  else tickets.splice(ticketIndex, 1);
  if (matched.oncePerTurn === true) {
    for (let index = tickets.length - 1; index >= 0; index -= 1) {
      const currentTicket = tickets[index]!;
      const ticketAllowances = Array.isArray(currentTicket.allowances) ? currentTicket.allowances.map(record).filter((allowance) => text(allowance.rollId) !== rollId) : [];
      if (ticketAllowances.length > 0) tickets[index] = { ...currentTicket, allowances: ticketAllowances };
      else tickets.splice(index, 1);
    }
  }
  return {
    data: withContinuationLedger(data, combat.id, { ...ledger, tickets, consumedRollIds: matched.oncePerTurn === true ? [...new Set([...(Array.isArray(ledger.consumedRollIds) ? ledger.consumedRollIds.filter((value): value is string => typeof value === "string") : []), rollId])] : ledger.consumedRollIds ?? [] }),
    ...(matchedContinuationId ? { continuationId: matchedContinuationId } : {}),
    ...(Array.isArray(ticket.criticalOutcomes) ? { criticalOutcomes: parsedCriticalOutcomes(ticket.criticalOutcomes, requestedTargets) } : {}),
    ...(Array.isArray(ticket.criticalHitTargetActorIds) ? { criticalHitTargetActorIds: ticket.criticalHitTargetActorIds.filter((value): value is string => typeof value === "string" && requestedTargets.includes(value)) } : {}),
    ...(text(ticket.sourceDamageType) ? { sourceDamageType: text(ticket.sourceDamageType) } : {}),
    ...(matched.omitPositiveModifier === true ? { omitPositiveModifier: true } : {}),
    auditEvents: [{ code: "continuation.consumed", actorId, rollId, message: "Action continuation consumed", data: { combatId: combat.id, continuationId: matchedContinuationId, sourceRollId: text(ticket.sourceRollId), targetActorIds: requestedTargets, criticalOutcomes: parsedCriticalOutcomes(ticket.criticalOutcomes, requestedTargets) } }]
  };
}

interface StandardActionCost {
  /** Derived from class levels, equipped item and resolved targets, never request fields. */
  attacksPerAction: number;
  attempts: number;
  weapon: boolean;
  lightWeaponId?: string;
  loading: boolean;
  magic: boolean;
}

/** An earlier hit is unnecessary. Only a recorded attack with a different
 * Light weapon qualifies, even when initiative or equipment later changes. */
export function hasOtherLightAttack(ledger: Dnd5eSrdTurnActionLedger, weaponId: string): boolean {
  return ledger.uses.some(({ attack }) => attack && attack.used > 0 && attack.lightWeaponIds?.some((id) => id !== weaponId));
}

export function applyLightExtraAttack(
  data: JsonRecord, actorId: string, combat: Pick<Combat, "id" | "round" | "turnIndex" | "combatants">,
  weaponId: string, method: "bonus" | "nick"
): Dnd5eSrdActionEconomyResult {
  const ledger = dnd5eSrdTurnActionLedger(data, combat, actorId);
  if (currentActorId(combat) !== actorId || !hasOtherLightAttack(ledger, weaponId)) {
    return { data, ledger, blocked: { code: "light_attack_required", reason: "Attack with a different Light weapon first on your turn." }, auditEvents: [] };
  }
  if (ledger.lightExtraAttack) {
    return { data, ledger, blocked: { code: "light_attack_used", reason: "The Light extra attack was already used this turn." }, auditEvents: [] };
  }
  ledger.lightExtraAttack = method;
  return { data: withLedger(data, combat.id, ledger), ledger, auditEvents: [] };
}

/** Only a spell cast on the actor's own turn can compete with a second cast.
 * Other turns already allow at most one Reaction. Never store a hidden turn's identity. */
export function applyDnd5eSrdSlotCast(
  data: JsonRecord,
  actorId: string,
  combat: Pick<Combat, "id" | "round" | "turnIndex" | "combatants"> | undefined
): Dnd5eSrdActionEconomyResult {
  if (!combat || currentActorId(combat) !== actorId) return { data, auditEvents: [] };
  const ledger = dnd5eSrdTurnActionLedger(data, combat, actorId);
  if (ledger.spellSlotCast) {
    return { data, ledger, blocked: { code: "spell_slot_cast", reason: "You already cast a spell with a slot this turn. Choose a cantrip or an available free cast, or wait until another turn." }, auditEvents: [] };
  }
  ledger.spellSlotCast = true;
  return { data: withLedger(data, combat.id, ledger), ledger, auditEvents: [] };
}

/** Spend a standard Action or continue an Attack action that still has attacks. */
export function applyDnd5eSrdStandardActionUse(
  data: JsonRecord,
  actorId: string,
  rollId: string,
  combat: Pick<Combat, "id" | "round" | "turnIndex" | "combatants"> | undefined,
  now: string,
  cost?: StandardActionCost
): Dnd5eSrdActionEconomyResult {
  if (!combat) return { data, auditEvents: [] };
  if (currentActorId(combat) !== actorId) {
    return { data, blocked: { code: "action_out_of_turn", reason: "A standard Action can be taken only on this actor's turn." }, auditEvents: [] };
  }
  const ledger = dnd5eSrdTurnActionLedger(data, combat, actorId);
  const maximumActions = 1 + ledger.actionSurgeGrants;
  const deny = (code: Dnd5eSrdActionEconomyBlocked["code"], reason: string): Dnd5eSrdActionEconomyResult =>
    ({ data, ledger, blocked: { code, reason }, auditEvents: [] });
  const sacredWeapon = rollId === DND_5E_SRD_DEVOTION_SACRED_WEAPON_ROLL_ID;
  const breath = rollId === DND_5E_SRD_DRAGONBORN_BREATH_WEAPON_ROLL_ID;
  const attack = cost && (cost.weapon || rollId === DND_5E_SRD_UNARMED_STRIKE_ROLL_ID || breath || sacredWeapon);
  const count = sacredWeapon ? 0 : breath ? 1 : cost?.attempts ?? 1;
  const once = cost?.loading || breath || sacredWeapon;
  const limit = cost?.attacksPerAction ?? 1;
  const profile = rollId.startsWith("monster-") ? resolveMultiattack(data, combat) : undefined;
  const routine = profile && multiattackProgress(profile, [rollId]) ? profile : undefined;
  if (count > 1 && ((rollId.startsWith("monster-") && rollId.endsWith("-attack")) ||
      (routine && !multiattackGroupUse(routine, rollId)))) {
    return deny("attack_limit", "Choose one target per attack. Review the next Multiattack choice separately.");
  }
  if (attack && count > limit) return deny("attack_limit", `This Attack action allows ${limit} attack${limit === 1 ? "" : "s"}. Choose fewer targets.`);
  if (cost?.loading && count > 1) return deny("attack_once", "A Loading weapon can fire only once per Attack action. Choose one target.");
  // Keep separate allowances if Action Surge starts a second Attack action.
  const available = routine
    ? ledger.uses.find(({ multiattack }) => multiattack?.source === routine.source && multiattack.next.includes(rollId))
    : attack && ledger.uses.find(({ attack }) => attack && attack.used < attack.limit &&
      attack.used + count <= Math.min(limit, attack.limit) && !attack.once?.includes(rollId));
  if (!available && ledger.actionsUsed >= maximumActions) {
    if (ledger.uses.some(({ multiattack }) => multiattack?.next.length)) {
      return deny("multiattack_choice", "That action does not fit the remaining Multiattack choices. Select a listed follow-up or end the turn.");
    }
    if (attack && ledger.uses.some(({ attack }) => attack && attack.used < attack.limit)) {
      if (once) return deny("attack_once", "You can use this only once per Attack action. Choose another weapon or an Unarmed Strike.");
      return deny("attack_limit", "Too few attacks remain in this Attack action. Choose fewer targets.");
    }
    return deny("action_already_used", "Standard Action already used on this turn.");
  }
  if (cost?.magic && ledger.magicActionUsed) {
    return deny("magic_action_used", "Action Surge cannot grant a second Magic action. Choose a non-Magic action, such as Attack.");
  }
  const use: Dnd5eSrdTurnActionUse = available || { rollId, usedAt: now, ...(cost && !cost.magic && rollId.startsWith("spell-") && { ability: true }) };
  if (!available) {
    ledger.actionsUsed += 1;
    ledger.uses.push(use);
  }
  if (cost?.magic) ledger.magicActionUsed = true;
  if (routine) {
    use.multiattack = multiattackProgress(routine, [...(use.multiattack?.picks ?? []), rollId]);
  }
  if (attack) {
    use.attack ??= { limit, used: 0 };
    use.attack.used += count;
    if (cost.weapon) use.attack.weapon = true;
    if (cost.weapon && cost.lightWeaponId && !use.attack.lightWeaponIds?.includes(cost.lightWeaponId)) {
      (use.attack.lightWeaponIds ??= []).push(cost.lightWeaponId);
    }
    if (once) (use.attack.once ??= []).push(rollId);
  }
  return {
    data: withLedger(data, combat.id, ledger),
    ledger,
    auditEvents: [{
      code: available ? "attack.continued" : "action.used",
      actorId,
      rollId,
      message: routine ? (available ? "Multiattack continued" : "Multiattack started") : available ? "Attack action continued" : "Standard Action used",
      data: { combatId: combat.id, round: combat.round, turnIndex: combat.turnIndex, actionsUsed: ledger.actionsUsed, maximumActions,
        ...(use.multiattack ? { multiattackChoices: use.multiattack.picks.length, multiattackRemaining: use.multiattack.remaining } : {}),
        ...(use.attack ? { attacksUsed: use.attack.used, attacksPerAction: use.attack.limit } : {}) }
    }]
  };
}

/** Grant the one additional Action supplied by a successfully spent Action Surge on this turn. */
export function grantDnd5eSrdActionSurge(
  data: JsonRecord,
  actorId: string,
  rollId: string,
  combat: Pick<Combat, "id" | "round" | "turnIndex" | "combatants"> | undefined,
  now: string
): Dnd5eSrdActionEconomyResult {
  if (!combat) return { data, auditEvents: [] };
  if (currentActorId(combat) !== actorId) {
    return { data, blocked: { code: "action_surge_out_of_turn", reason: "Action Surge can be used only on this actor's turn." }, auditEvents: [] };
  }
  const ledger = dnd5eSrdTurnActionLedger(data, combat, actorId);
  if (ledger.actionSurgeGrants >= 1) {
    return { data, ledger, blocked: { code: "action_surge_already_used", reason: "Action Surge already granted an additional Action on this turn." }, auditEvents: [] };
  }
  const nextLedger: Dnd5eSrdTurnActionLedger = { ...ledger, actionSurgeGrants: 1, actionSurgeUsedAt: now };
  return {
    data: withLedger(data, combat.id, nextLedger),
    ledger: nextLedger,
    auditEvents: [{
      code: "action-surge.granted",
      actorId,
      rollId,
      message: "Action Surge granted one additional Action",
      data: { combatId: combat.id, round: combat.round, turnIndex: combat.turnIndex, maximumActions: 2 }
    }]
  };
}
