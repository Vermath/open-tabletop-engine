import type { Actor, Combat, CombatAction } from "@open-tabletop/core";

/** The host projects offers to the GM and current owner. Drop an old
 * owner's controls immediately if ownership changes before combat refresh. */
export function defenseForSeat(action: CombatAction, actors: Actor[], userId: string, manage: boolean) {
  const defense = action.status === "pending_gm" && action.defense;
  if (defense && (manage || actors.some(actor => actor.id === defense.actorId &&
      actor.campaignId === action.campaignId && actor.ownerUserId === userId))) return defense;
}

/** One compact prompt. Only combat managers get the count of GM reviews.
 * A defender sees just the decisions they can still make. */
export function combatReviewPrompt(combat: Combat | undefined, actors: Actor[], userId: string, manage: boolean) {
  if (!combat?.active) return;
  let count = 0;
  let defensesOnly = true;
  for (const action of combat.actions ?? []) {
    if (action.status !== "pending_gm") continue;
    const defense = defenseForSeat(action, actors, userId, manage);
    if (!manage && (!defense || defense.choice || action.expectedCombatUpdatedAt !== combat.updatedAt)) continue;
    if (!defense) defensesOnly = false;
    count++;
  }
  if (count) return { count, defensesOnly };
}
