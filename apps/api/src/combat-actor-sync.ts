import { isRecord } from "./route-input.js";
import type { Actor, Combat } from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID, synchronizeDnd5eSrdActorCombatState, type Dnd5eSrdEffectLifecycleResult } from "@open-tabletop/system-sdk";
import { campaignActorsById } from "./system-actor-access.js";

export function appendCombatantConditions(combatant: Combat["combatants"][number], additions: string[]): boolean {
  const before = normalizeCombatantConditionList(combatant.conditions);
  const after = normalizeCombatantConditionList([...before, ...additions]);
  if (after.length === before.length) return false;
  combatant.conditions = after;
  return true;
}

export function normalizeCombatantConditionList(conditions: string[] | undefined): string[] {
  return [...new Set((conditions ?? []).map((condition) => condition.trim().toLowerCase()).filter(Boolean))];
}

export function combatantConditionBase(condition: string): string {
  return condition.split(":")[0]?.trim() ?? condition.trim();
}

export function syncDnd5eSrdResolvedConditionToCombat(
  combat: Combat,
  condition: { actorId: string; operation: string; conditionId?: string; durationRounds?: number },
): boolean {
  if (condition.operation !== "apply" || !condition.conditionId) return false;
  const combatant = combat.combatants.find((item) => item.actorId === condition.actorId);
  if (!combatant) return false;
  const addition = condition.durationRounds ? `${condition.conditionId}:${condition.durationRounds}` : condition.conditionId;
  return appendCombatantConditions(combatant, [addition]);
}

export function syncDnd5eSrdEffectLifecycleToCombat(combat: Combat, lifecycle: Dnd5eSrdEffectLifecycleResult): boolean {
  const removedByActorId = new Map<string, Set<string>>();
  const removalsFor = (actorId: string): Set<string> => {
    const existing = removedByActorId.get(actorId);
    if (existing) return existing;
    const created = new Set<string>();
    removedByActorId.set(actorId, created);
    return created;
  };
  for (const change of lifecycle.changes) {
    const removals = removalsFor(change.actorId);
    for (const conditionId of change.removedConditionIds) removals.add(conditionId.toLowerCase());
  }
  for (const cleanup of lifecycle.concentrationCleanups) {
    const removals = removalsFor(cleanup.sourceActorId);
    removals.add("concentration");
    removals.add("concentrating");
  }

  let changed = false;
  for (const combatant of combat.combatants) {
    if (!combatant.actorId) continue;
    const removals = removedByActorId.get(combatant.actorId);
    if (!removals || removals.size === 0) continue;
    const before = normalizeCombatantConditionList(combatant.conditions);
    const after = before.filter((condition) => !removals.has(combatantConditionBase(condition)));
    if (after.length === before.length && after.every((condition, index) => condition === before[index])) continue;
    combatant.conditions = after;
    changed = true;
  }
  return changed;
}

export function syncCombatDefeatedFromActorIds(combat: Combat, actors: Actor[], actorIds: string[]): boolean {
  const selected = campaignActorsById(actors, combat.campaignId, new Set(actorIds));
  let updated = false;
  for (let index = 0; index < combat.combatants.length; index += 1) {
    const combatant = combat.combatants[index]!;
    const actor = combatant.actorId ? selected.get(combatant.actorId) : undefined;
    if (!actor) continue;
    if (actor.systemId === DND_5E_SRD_SYSTEM_ID) {
      const synchronization = synchronizeDnd5eSrdActorCombatState(actor, combatant);
      if (synchronization.combatantUpdate) {
        combat.combatants[index] = synchronization.combatantUpdate.after;
        updated = true;
      }
      continue;
    }
    const defeated = actorHpCurrent(actor) <= 0;
    if (combatant.defeated !== defeated) {
      combatant.defeated = defeated;
      updated = true;
    }
  }
  return updated;
}

function actorHpCurrent(actor: Actor): number {
  if (!isRecord(actor.data)) return Number.POSITIVE_INFINITY;
  const hp = actor.data.hp;
  if (!isRecord(hp)) return Number.POSITIVE_INFINITY;
  const current = Number(hp.current);
  return Number.isFinite(current) ? current : Number.POSITIVE_INFINITY;
}
