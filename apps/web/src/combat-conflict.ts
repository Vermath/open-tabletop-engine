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

/**
 * A turn/round advance may be retried against refreshed combat state only when
 * the same participants would take the same turn. A swap, replacement or
 * defeat can change the destination without changing the roster length.
 */
export function combatTurnAdvanceRetryIsSafe(
  attempted: Pick<Combat, "round" | "turnIndex" | "combatants">,
  refreshed: Pick<Combat, "round" | "turnIndex" | "combatants">
): boolean {
  return (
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
