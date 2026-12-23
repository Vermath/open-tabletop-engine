import type { Token } from "@open-tabletop/core";

export interface TokenHealth { current: number; token: Token }
export interface HitNumber { id: string; tokenId: string; amount: number; down: boolean }

/** What changed for the tokens this viewer can read. A token that just came into view has nothing to compare with. */
export function healthChanges(before: ReadonlyMap<string, number>, now: ReadonlyMap<string, TokenHealth>): Omit<HitNumber, "id">[] {
  return [...now].flatMap(([tokenId, { current }]) => {
    const previous = before.get(tokenId);
    return previous === undefined || previous === current ? [] : [{ tokenId, amount: current - previous, down: current <= 0 && previous > 0 }];
  });
}

export interface TurnMoment { key: string; round: number; newRound: boolean; opening: boolean }

/** A turn is worth announcing when it moves on while you watch, never because the page or map just loaded. */
export function turnMoment(before: { scope: string; key?: string; combatId?: string; round?: number } | undefined, now: { scope: string; key?: string; combatId?: string; round?: number }): TurnMoment | undefined {
  if (!before || before.scope !== now.scope || !now.key || before.key === now.key || now.round === undefined) return;
  const opening = before.combatId !== now.combatId;
  return { key: now.key, round: now.round, opening, newRound: opening || before.round !== now.round };
}
