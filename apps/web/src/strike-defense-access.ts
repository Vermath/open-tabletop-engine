import type { Actor, Combat, CombatAction } from "@open-tabletop/core";

/** The host projects offers to the GM and current owner. Drop an old
 * owner's controls immediately if ownership changes before combat refresh. */
export function defenseForSeat(action: CombatAction, actors: Actor[], userId: string, manage: boolean) {
  const defense = action.status === "pending_gm" && action.defense;
  if (defense && (manage || actors.some(actor => actor.id === defense.actorId &&
      actor.campaignId === action.campaignId && actor.ownerUserId === userId))) return defense;
}

export function pendingDefenseCount(combat: Combat | undefined, actors: Actor[], userId: string, manage: boolean) {
  if (!combat?.active) return 0;
  let count = 0;
  for (const action of combat.actions ?? []) {
    const defense = defenseForSeat(action, actors, userId, manage);
    if (defense && (manage || (!defense.choice && action.expectedCombatUpdatedAt === combat.updatedAt))) count++;
  }
  return count;
}
