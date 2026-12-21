import type { Combat } from "@open-tabletop/core";
import { ApiError } from "./api.js";
import { recordValue } from "./sheet-format.js";

/**
 * Extracts the authoritative combat carried by a structured stale-write
 * conflict response, when the conflict is about the requested combat.
 */
export function staleWriteCurrentCombat(error: unknown, combatId: string): Combat | undefined {
  if (!(error instanceof ApiError) || error.status !== 409) return undefined;
  const body = recordValue(error.body);
  if (body.code !== "stale_write" || body.resourceType !== "combat") return undefined;
  const current = recordValue(body.current);
  if (current.id !== combatId || typeof current.campaignId !== "string" || typeof current.updatedAt !== "string" || !Array.isArray(current.combatants)) return undefined;
  return current as unknown as Combat;
}

type TurnState = Pick<Combat, "round" | "turnIndex" | "combatants" | "actions" | "updatedAt">;

export function hasCurrentCombatReview(combat: Pick<Combat, "actions" | "updatedAt">): boolean {
  return combat.actions?.some(row => row.status === "pending_gm" && row.expectedCombatUpdatedAt === combat.updatedAt) ?? false;
}

/** Only retry the same turn, without expiring a review the GM hasn't seen.
 * An explicit advance from that review's own revision is still allowed. */
export function combatTurnAdvanceRetryIsSafe(
  attempted: TurnState,
  refreshed: TurnState
): boolean {
  return (
    (attempted.updatedAt === refreshed.updatedAt || !hasCurrentCombatReview(refreshed)) &&
    refreshed.round === attempted.round &&
    refreshed.turnIndex === attempted.turnIndex &&
    refreshed.combatants.length === attempted.combatants.length &&
    attempted.combatants.every((before, index) => {
      const after = refreshed.combatants[index];
      return after && before.id === after.id && before.actorId === after.actorId &&
        before.tokenId === after.tokenId && before.defeated === after.defeated;
    })
  );
}
