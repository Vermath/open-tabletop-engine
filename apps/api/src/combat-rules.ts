import { type Actor, type Campaign, campaignSurpriseEnabled, type Combat, type CombatAction, type Item, nowIso } from "@open-tabletop/core";
import {
  advanceDnd5eSrdCombatRules, DND_5E_SRD_SYSTEM_ID, type Dnd5eSrdCombatRulesProgressionResult, type RulesSaveOutcome,
  synchronizeDnd5eSrdCombatantActorState,
} from "@open-tabletop/system-sdk";
import type { FastifyReply, FastifyRequest } from "fastify";
import { nestedValueContainsExactString, recordFromUnknown, stringValue, uniqueStrings } from "./app-values.js";
import { canReadActorPrivateDataById } from "./campaign-record-access.js";
import { appendCombatantConditions, combatantConditionBase, normalizeCombatantConditionList } from "./combat-actor-sync.js";
import { dndCharacterIsApproved } from "./dnd-character-review.js";
import { combatActionEffectSummary, type SystemRollEffectResult } from "./pending-combat-action.js";
import { boundedDeathSaveCount, normalizeConditionId } from "./request-patches.js";
import { staleWriteConflict } from "./resource-revision.js";
import { badRequest } from "./route-errors.js";
import { isRecord, normalizeNonEmptyString, opaqueHeaderText, stringArrayValue, stringFromRecord } from "./route-input.js";
import { cloneRecord } from "./stable-json.js";
import type { StateStore } from "./store.js";
import { applySystemCondition } from "./system-catalog.js";

export interface CombatEnvironmentMechanicTriggerBody {
  optionId?: unknown;
  summary?: unknown;
  expectedUpdatedAt?: unknown;
}

export interface CombatStartParticipantBody {
  tokenId?: unknown;
  expectedTokenUpdatedAt?: unknown;
  initiativeMode?: unknown;
  initiative?: unknown;
  surprised?: unknown;
}

export interface CombatStartBody {
  sceneId?: unknown;
  encounterId?: string;
  participants?: unknown;
  manualTurnOrder?: unknown;
  monsterPilot?: unknown;
  expectedUpdatedAt?: unknown;
}

interface SystemRollEffectOptions {
  allowConditionEffects?: boolean;
}

type SystemRollEffectApplication = { data: Record<string, unknown>; effect: SystemRollEffectResult; effects?: SystemRollEffectResult[] } | { error: string; message: string };

export function systemRollEffectTotalForSave(rollDefinition: { id: string; label: string; metadata?: Record<string, unknown> }, total: number, saveOutcome?: RulesSaveOutcome): number | undefined {
  if (saveOutcome !== "success") return total;
  const metadata = isRecord(rollDefinition.metadata) ? rollDefinition.metadata : {};
  const save = isRecord(metadata.save) ? metadata.save : {};
  const success = typeof save.success === "string" ? save.success.toLowerCase() : "";
  if (success.includes("half")) return Math.floor(total / 2);
  // The attack already hit. Its save only wards off what comes with the wound.
  if (metadata.activation === "on-hit") return total;
  if (systemRollEffectType(rollDefinition) === "damage") return 0;
  return undefined;
}

export function syncDnd5eSrdRollConditionToCombat(combat: Combat, targetActorId: string, rollDefinition: { id: string; metadata?: Record<string, unknown> }): boolean {
  const combatant = combat.combatants.find((item) => item.actorId === targetActorId);
  if (!combatant) return false;
  const conditions = systemRollConditionEffects(rollDefinition);
  if (conditions.length === 0) return false;
  const durationRounds = systemRollConditionDurationRounds(rollDefinition);
  const additions = conditions.map((condition) => (durationRounds ? `${condition.id}:${durationRounds}` : condition.id));
  return appendCombatantConditions(combatant, additions);
}

function systemRollConditionDurationRounds(rollDefinition: { metadata?: Record<string, unknown> }): number | undefined {
  const metadata = isRecord(rollDefinition.metadata) ? rollDefinition.metadata : {};
  const duration = stringValue(metadata.conditionDuration) ?? stringValue(metadata.duration);
  if (!duration) return undefined;
  const normalized = duration
    .toLowerCase()
    .replace(/^up to\s+/, "")
    .trim();
  if (normalized.includes("current turn") || normalized.includes("next turn")) return 1;
  const match = normalized.match(/(\d+)\s*(round|minute|hour|day)s?/);
  if (!match) return undefined;
  const amount = Math.max(1, Math.floor(Number(match[1])));
  const unit = match[2];
  if (unit === "round") return amount;
  if (unit === "minute") return amount * 10;
  if (unit === "hour") return amount * 600;
  return amount * 14_400;
}

export function applySystemRollEffect(actor: Actor, rollDefinition: { id: string; label: string; metadata?: Record<string, unknown> }, total: number, options: SystemRollEffectOptions = {}): SystemRollEffectApplication {
  const type = systemRollEffectType(rollDefinition);
  if (!type) {
    const conditions = options.allowConditionEffects ? systemRollConditionEffects(rollDefinition) : [];
    if (conditions.length > 0) return applySystemConditionRollEffects(actor, conditions);
    return { error: "unsupported_effect", message: "Roll is not a damage, healing, or supported condition action" };
  }
  const pool = systemEffectPool(actor);
  if (!pool) return { error: "unsupported_target", message: "Target actor does not expose a supported damage/healing pool" };
  const poolValue = actor.data[pool];
  if (!isRecord(poolValue)) return { error: "unsupported_target", message: `Target actor ${pool} pool is unavailable` };
  const current = typeof poolValue.current === "number" ? poolValue.current : Number.NaN;
  const max = typeof poolValue.max === "number" ? poolValue.max : Number.NaN;
  if (!Number.isFinite(current) || !Number.isFinite(max)) return { error: "unsupported_target", message: `Target actor ${pool} pool is invalid` };
  const amount = Math.max(0, Math.floor(total));
  const after = type === "healing" ? Math.min(max, current + amount) : Math.max(0, current - amount);
  return { data: { ...actor.data, [pool]: { ...poolValue, current: after } }, effect: { type, targetActorId: actor.id, targetActorName: actor.name, pool, amount, before: current, after, max } };
}

function applySystemConditionRollEffects(actor: Actor, conditions: Array<{ id: string; name: string }>): SystemRollEffectApplication {
  let data = actor.data;
  const effects: SystemRollEffectResult[] = [];
  try {
    for (const condition of conditions) {
      const before = systemConditionIds(data.conditions);
      data = applySystemCondition({ ...actor, data }, condition.id, nowIso());
      effects.push({ type: "condition", targetActorId: actor.id, targetActorName: actor.name, conditionId: condition.id, conditionName: condition.name, before, after: systemConditionIds(data.conditions), alreadyPresent: before.includes(condition.id) });
    }
    return { data, effect: effects[0]!, effects };
  } catch (error) {
    return { error: "unsupported_effect", message: error instanceof Error ? error.message : "Unknown condition effect" };
  }
}

function systemRollEffectType(rollDefinition: { id: string; label: string }): "damage" | "healing" | undefined {
  const id = rollDefinition.id.toLowerCase();
  const label = rollDefinition.label.toLowerCase();
  if (id.endsWith("-healing") || /\bhealing\b/.test(label)) return "healing";
  if (id.endsWith("-damage") || /\bdamage\b/.test(label)) return "damage";
  return undefined;
}

function systemRollConditionEffects(rollDefinition: { id: string; metadata?: Record<string, unknown> }): Array<{ id: string; name: string }> {
  const metadata = isRecord(rollDefinition.metadata) ? rollDefinition.metadata : {};
  const failure = isRecord(metadata.failure) ? metadata.failure : {};
  const conditionNames = uniqueStrings([...splitSystemConditionNames(typeof metadata.condition === "string" ? metadata.condition : undefined), ...splitSystemConditionNames(typeof failure.condition === "string" ? failure.condition : undefined), ...stringArrayValue(metadata.conditions).flatMap(splitSystemConditionNames), ...stringArrayValue(metadata.additionalConditions).flatMap(splitSystemConditionNames)]);
  return conditionNames.map((name) => ({ id: slugConditionId(name), name }));
}

function splitSystemConditionNames(value: string | undefined): string[] {
  return value
    ? value
        .split(/[\/,]/)
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
}

function slugConditionId(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function systemConditionIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((condition) => {
    if (typeof condition === "string") return condition;
    if (isRecord(condition) && typeof condition.id === "string") return condition.id;
    return [];
  });
}

function systemEffectPool(actor: Actor): "hp" | "strain" | "composure" | undefined {
  if (isRecord(actor.data.hp)) return "hp";
  if (isRecord(actor.data.strain)) return "strain";
  if (isRecord(actor.data.composure)) return "composure";
  return undefined;
}

export function combatStartResourceForActor(actor: Actor): { key: string; label: string } | undefined {
  if (!isRecord(actor.data.resources)) return undefined;
  for (const [key, value] of Object.entries(actor.data.resources)) {
    const label = key
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[-_]/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
    if (typeof value === "number" && Number.isFinite(value)) return { key, label: `${label} ${value}` };
    if (!isRecord(value)) continue;
    const current = typeof value.current === "number" && Number.isFinite(value.current) ? value.current : undefined;
    const max = typeof value.max === "number" && Number.isFinite(value.max) ? value.max : undefined;
    if (current !== undefined && max !== undefined) return { key, label: `${label} ${current}/${max}` };
  }
  return undefined;
}

export function activeDndLifecycleReferencesActor(actor: Actor, actorId: string): boolean {
  const rules = isRecord(actor.data.rulesEngine) ? actor.data.rulesEngine : undefined;
  if (!rules) return false;
  const concentration = isRecord(rules.concentration) ? rules.concentration : undefined;
  if (concentration && (
    concentration.sourceActorId === actorId
    || (Array.isArray(concentration.targetActorIds) && concentration.targetActorIds.includes(actorId))
  )) return true;
  const activeEffects = Array.isArray(rules.activeEffects) ? rules.activeEffects : [];
  return activeEffects.some((value) => {
    if (!isRecord(value)) return false;
    const schedule = isRecord(value.schedule) ? value.schedule : undefined;
    return value.sourceActorId === actorId || value.targetActorId === actorId || schedule?.anchorActorId === actorId;
  });
}

export function combatActionReferencesActor(action: CombatAction, actorId: string): boolean {
  return action.actorId === actorId
    || action.targetActorIds.includes(actorId)
    || action.actorUpdates.some((update) => update.actorId === actorId)
    || (action.effects ?? []).some((effect) => effect.targetActorId === actorId)
    || action.rolls.some((roll) => roll.targetActorId === actorId)
    || Boolean(action.expectedActorUpdatedAt && Object.prototype.hasOwnProperty.call(action.expectedActorUpdatedAt, actorId))
    || nestedValueContainsExactString(action.resolution, actorId);
}

export function systemRollEffectsPayloadForUser(store: StateStore, userId: string, campaignId: string, effects: SystemRollEffectResult[]): unknown[] {
  return effects.map((effect) => (canReadActorPrivateDataById(store, userId, campaignId, effect.targetActorId) ? effect : combatActionEffectSummary(effect)));
}

export function applyCombatantRulesAutomation(combatant: Combat["combatants"][number], options: { applyConcentrationLifecycle?: boolean } = {}): Combat["combatants"][number] {
  let deathSaveSuccesses = boundedDeathSaveCount(combatant.deathSaveSuccesses);
  let deathSaveFailures = boundedDeathSaveCount(combatant.deathSaveFailures);
  const reachedOutcome = deathSaveFailures >= 3 ? "dead" : deathSaveSuccesses >= 3 ? "stable" : undefined;
  const storedOutcome = combatant.deathSaveOutcome === "dead" || combatant.deathSaveOutcome === "stable" ? combatant.deathSaveOutcome : undefined;
  const deathSaveOutcome = reachedOutcome ?? (deathSaveSuccesses === 0 && deathSaveFailures === 0 ? storedOutcome : undefined);
  if (deathSaveOutcome === "stable") {
    deathSaveSuccesses = 0;
    deathSaveFailures = 0;
  }
  let conditions = normalizeCombatantConditionList(combatant.conditions).filter((condition) => condition !== "dead" && condition !== "stable");
  const hadConcentration = conditions.some(isCombatantConcentrationCondition);
  const concentrationBroken = options.applyConcentrationLifecycle !== false && hadConcentration && (deathSaveOutcome !== undefined || combatant.defeated === true || conditions.some(isCombatantConcentrationBreakingCondition));
  if (concentrationBroken) {
    conditions = conditions.filter((condition) => !isCombatantConcentrationCondition(condition));
    if (!conditions.includes("concentration lost")) conditions.push("concentration lost");
  }
  if (deathSaveOutcome === "dead") conditions.push("dead");
  if (deathSaveOutcome === "stable") conditions.push("stable");
  return { ...combatant, defeated: deathSaveOutcome === "dead" ? true : combatant.defeated, conditions, deathSaveSuccesses, deathSaveFailures, deathSaveOutcome };
}

function isCombatantConcentrationCondition(condition: string): boolean {
  const base = combatantConditionBase(condition);
  return base === "concentration" || base === "concentrating";
}

function isCombatantConcentrationBreakingCondition(condition: string): boolean {
  return ["incapacitated", "stunned", "unconscious", "paralyzed", "petrified", "dead"].includes(combatantConditionBase(condition));
}

export function syncCombatantToActorSheet(actor: Actor, previousCombatant: Combat["combatants"][number], combatant: Combat["combatants"][number], syncedAt: string): { combatant: Combat["combatants"][number]; error?: string } {
  const data = cloneRecord(actor.data);
  const resourceResult = applyCombatantResourceUsage(data, previousCombatant, combatant);
  if (resourceResult.error) return { combatant, error: resourceResult.error };
  let synchronizedCombatant = combatant;
  let synchronizedData = data;
  if (actor.systemId === DND_5E_SRD_SYSTEM_ID) {
    const synchronization = synchronizeDnd5eSrdCombatantActorState({ ...actor, data }, combatant, syncedAt, previousCombatant);
    if (!synchronization.ok) return { combatant, error: synchronization.error };
    synchronizedCombatant = synchronization.combatant;
    synchronizedData = synchronization.actorData;
  } else {
    synchronizedData.conditions = (combatant.conditions ?? []).map((condition) => ({ id: condition, appliedAt: syncedAt }));
    synchronizedData.deathSaves = { successes: boundedDeathSaveCount(combatant.deathSaveSuccesses), failures: boundedDeathSaveCount(combatant.deathSaveFailures) };
  }
  synchronizedData.combatState = { combatantId: synchronizedCombatant.id, tokenId: synchronizedCombatant.tokenId, readiness: synchronizedCombatant.readiness ?? "normal", defeated: Boolean(synchronizedCombatant.defeated), deathSaveOutcome: synchronizedCombatant.deathSaveOutcome, resourceKey: synchronizedCombatant.resourceKey, resourceLabel: synchronizedCombatant.resourceLabel, resourceUsed: Boolean(synchronizedCombatant.resourceUsed), resourceSpent: resourceResult.spent, syncedAt };
  actor.data = synchronizedData;
  actor.updatedAt = syncedAt;
  return { combatant: synchronizedCombatant };
}

function applyCombatantResourceUsage(data: Record<string, unknown>, previousCombatant: Combat["combatants"][number], combatant: Combat["combatants"][number]): { spent: boolean; error?: string } {
  const resourceKey = typeof combatant.resourceKey === "string" ? combatant.resourceKey : undefined;
  if (!resourceKey || previousCombatant.resourceUsed === combatant.resourceUsed) return { spent: Boolean(combatant.resourceUsed) };
  const resources = isRecord(data.resources) ? { ...data.resources } : {};
  const currentResource = resources[resourceKey];
  if (combatant.resourceUsed) {
    const spent = spendActorResource(resources, resourceKey, currentResource);
    if (!spent) return { spent: false, error: `Resource unavailable: ${combatant.resourceLabel ?? resourceKey}` };
    data.resources = resources;
    combatant.resourceSpent = true;
    return { spent: true };
  }
  restoreActorResource(resources, resourceKey, currentResource);
  data.resources = resources;
  combatant.resourceSpent = false;
  return { spent: false };
}

function spendActorResource(resources: Record<string, unknown>, resourceKey: string, currentResource: unknown): boolean {
  if (typeof currentResource === "number") {
    if (currentResource <= 0) return false;
    resources[resourceKey] = currentResource - 1;
    return true;
  }
  if (!isRecord(currentResource)) return false;
  const current = Number(currentResource.current ?? 0);
  if (!Number.isFinite(current) || current <= 0) return false;
  resources[resourceKey] = { ...currentResource, current: current - 1 };
  return true;
}

function restoreActorResource(resources: Record<string, unknown>, resourceKey: string, currentResource: unknown): void {
  if (typeof currentResource === "number") {
    resources[resourceKey] = currentResource + 1;
    return;
  }
  if (!isRecord(currentResource)) return;
  const current = Number(currentResource.current ?? 0);
  const max = Number(currentResource.max ?? Number.POSITIVE_INFINITY);
  const nextCurrent = Number.isFinite(max) ? Math.min(max, current + 1) : current + 1;
  resources[resourceKey] = { ...currentResource, current: nextCurrent };
}

export function requireCombatMechanicMutationGuard(request: FastifyRequest, reply: FastifyReply, combat: Combat, expectedUpdatedAtValue: unknown, operation: string): true | FastifyReply {
  if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, `${operation} requires an Idempotency-Key header`);
  const expectedUpdatedAt = normalizeNonEmptyString(expectedUpdatedAtValue);
  if (!expectedUpdatedAt || !Number.isFinite(Date.parse(expectedUpdatedAt))) return badRequest(reply, "expectedUpdatedAt must be a valid combat date-time");
  if (expectedUpdatedAt !== combat.updatedAt) {
    return staleWriteConflict(reply, { resourceType: "combat", resourceId: combat.id, expectedUpdatedAt, currentUpdatedAt: combat.updatedAt, current: combat });
  }
  return true;
}

export function combatDndActors(store: StateStore, combat: Combat): Actor[] {
  const actorIds = new Set(combat.combatants.map((combatant) => combatant.actorId).filter((actorId): actorId is string => Boolean(actorId)));
  return store.state.actors.filter((actor) => actor.campaignId === combat.campaignId && actor.systemId === DND_5E_SRD_SYSTEM_ID && actorIds.has(actor.id));
}

export interface DndCombatTurnProgression {
  canApply: boolean;
  combat: Combat;
  actors: Actor[];
  results: Dnd5eSrdCombatRulesProgressionResult[];
}

export function validateCombatantSurpriseInputs(campaign: Pick<Campaign, "rulesProfile">, combatants: readonly unknown[]): string | undefined {
  for (const rawCombatant of combatants) {
    if (!isRecord(rawCombatant)) return "Each combatant must be an object";
    if (rawCombatant.surprised !== undefined && typeof rawCombatant.surprised !== "boolean") return "combatant surprised must be a boolean";
    if (rawCombatant.surprised === true && !campaignSurpriseEnabled(campaign)) {
      return "Surprise initiative is disabled by this campaign's rules profile";
    }
  }
  return undefined;
}

export function isForwardCombatTurnProgression(before: Combat, after: Combat): boolean {
  if (!before.active || !after.active) return false;
  return after.round > before.round || (after.round === before.round && after.turnIndex > before.turnIndex
    && after.combatants[after.turnIndex]?.id !== before.combatants[before.turnIndex]?.id);
}

export function previewDndCombatTurnProgression(store: StateStore, before: Combat, after: Combat, now: string, saveOutcomes?: Record<string, "success" | "failure">): DndCombatTurnProgression {
  const actorIds = new Set([...before.combatants, ...after.combatants].map((combatant) => combatant.actorId).filter((actorId): actorId is string => Boolean(actorId)));
  let actors = structuredClone(store.state.actors.filter((actor) => actor.campaignId === before.campaignId && actor.systemId === DND_5E_SRD_SYSTEM_ID && actorIds.has(actor.id)));
  const items = structuredClone(store.state.items.filter((item) => item.campaignId === before.campaignId && item.systemId === DND_5E_SRD_SYSTEM_ID && Boolean(item.actorId && actorIds.has(item.actorId))));
  let combat = structuredClone(after);
  const results: Dnd5eSrdCombatRulesProgressionResult[] = [];
  const phases: Array<{ phase: "end_turn" | "end_round" | "start_round" | "start_turn"; round: number; turnIndex: number }> = [
    { phase: "end_turn", round: before.round, turnIndex: before.turnIndex },
    ...(after.round > before.round
      ? [
          { phase: "end_round" as const, round: before.round, turnIndex: before.turnIndex },
          { phase: "start_round" as const, round: after.round, turnIndex: after.turnIndex },
        ]
      : []),
    { phase: "start_turn", round: after.round, turnIndex: after.turnIndex },
  ];

  for (const timing of phases) {
    const result = advanceDnd5eSrdCombatRules({ actors, items, combat: { id: combat.id, round: timing.round, turnIndex: timing.turnIndex, combatants: combat.combatants }, phase: timing.phase, now, ...(saveOutcomes ? { saveOutcomes } : {}) });
    results.push(result);
    if (!result.canApply) return { canApply: false, combat, actors, results };

    const actorDataPatches = new Map(result.actorDataPatches.map((patch) => [patch.actorId, patch.data]));
    actors = actors.map((actor) => {
      const data = actorDataPatches.get(actor.id);
      return data ? { ...actor, data: structuredClone(data) } : actor;
    });
    const combatantUpdates = new Map(result.combatantUpdates.map((update) => [update.combatantId, update.after]));
    const removedConditionsByActor = new Map(
      result.actorUpdates.map((update) => {
        const beforeConditions = actorConditionIdSet(update.before);
        const afterConditions = actorConditionIdSet(update.after);
        return [update.actorId, [...beforeConditions].filter((conditionId) => !afterConditions.has(conditionId))] as const;
      }),
    );
    combat.combatants = combat.combatants.map((combatant) => {
      const nextCombatant = structuredClone(combatantUpdates.get(combatant.id) ?? combatant);
      const removedConditions = combatant.actorId ? removedConditionsByActor.get(combatant.actorId) : undefined;
      if (removedConditions?.length) {
        nextCombatant.conditions = (nextCombatant.conditions ?? []).filter((condition) => !removedConditions.includes(normalizeConditionId(condition.split(":")[0] ?? "")));
      }
      return nextCombatant;
    });
    if (result.events.length > 0) {
      combat.effectScheduleEvents = [...(combat.effectScheduleEvents ?? []), ...result.events.map((event) => ({ ...event, createdAt: now, updatedAt: now }))].slice(-100);
    }
    if (timing.phase === "end_turn") combat.legendaryActionPrompts = result.legendaryActionPrompts.map((prompt) => ({ ...prompt, options: [...prompt.options] }));
    if (timing.phase === "start_turn") {
      const activeActorId = combat.combatants[timing.turnIndex]?.actorId;
      if (activeActorId) combat.legendaryActionPrompts = (combat.legendaryActionPrompts ?? []).filter((prompt) => prompt.actorId !== activeActorId);
    }
  }

  return { canApply: true, combat, actors, results };
}

export function actorConditionIdSet(data: Record<string, unknown>): Set<string> {
  const conditions = Array.isArray(data.conditions) ? data.conditions : [];
  return new Set(conditions.map((condition) => normalizeConditionId(typeof condition === "string" ? condition : (stringFromRecord(recordFromUnknown(condition), "id") ?? ""))).filter(Boolean));
}

export function actorForCombatant(store: StateStore, campaignId: string, combatant: Pick<Combat["combatants"][number], "actorId" | "tokenId">): Actor | undefined {
  const actorId = combatant.actorId ?? store.state.tokens.find((token) => token.id === combatant.tokenId)?.actorId;
  return actorId ? store.state.actors.find((actor) => actor.id === actorId && actor.campaignId === campaignId) : undefined;
}

export function dndCharacterApprovalConflict(campaign: Campaign, actor: Actor, items: Item[], action: string): { error: "conflict"; code: "character_approval_required"; message: string; actorId: string } | undefined {
  if (dndCharacterIsApproved(campaign, actor, items)) return undefined;
  return { error: "conflict", code: "character_approval_required", message: `${actor.name} must have a current DM approval before ${action} while character approval is required.`, actorId: actor.id };
}
