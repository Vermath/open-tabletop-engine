import type { Combat } from "@open-tabletop/core";

export function combatRosterPatch(combat: Combat, combatants: Combat["combatants"]): Pick<Combat, "combatants" | "turnIndex"> {
  const activeId = combat.combatants[combat.turnIndex]?.id;
  const ordered = combat.manualTurnOrder
    ? combatants
    : combatants.map((combatant, index) => ({ combatant, index }))
      .sort((left, right) => right.combatant.initiative - left.combatant.initiative || left.index - right.index)
      .map(({ combatant }) => combatant);
  const preservedIndex = activeId ? ordered.findIndex((combatant) => combatant.id === activeId) : -1;
  return {
    combatants,
    turnIndex: preservedIndex >= 0 ? preservedIndex : Math.max(0, Math.min(combat.turnIndex, ordered.length - 1))
  };
}

export function nextCombatTurnPosition(combat: Combat, direction: 1 | -1): { turnIndex: number; round: number } {
  const combatants = combat.combatants;
  if (combatants.length === 0) return { turnIndex: 0, round: combat.round };
  if (combatants.every((combatant) => combatant.defeated)) return { turnIndex: combat.turnIndex, round: combat.round };
  let turnIndex = combat.turnIndex;
  let round = combat.round;
  for (let step = 0; step < combatants.length; step += 1) {
    turnIndex += direction;
    if (turnIndex >= combatants.length) {
      turnIndex = 0;
      round += 1;
    } else if (turnIndex < 0) {
      if (round <= 1) return { turnIndex: combat.turnIndex, round: combat.round };
      turnIndex = combatants.length - 1;
      round -= 1;
    }
    if (!combatants[turnIndex]?.defeated) return { turnIndex, round };
  }
  return { turnIndex: combat.turnIndex, round: combat.round };
}

export function combatTurnCombatant(combat: Combat | undefined, turn: "current" | "next"): Combat["combatants"][number] | undefined {
  if (!combat || combat.combatants.length === 0) return undefined;
  if (combat.turnPresentation !== undefined) {
    const combatantId = turn === "current" ? combat.turnPresentation.currentCombatantId : combat.turnPresentation.nextCombatantId;
    return combatantId ? combat.combatants.find((combatant) => combatant.id === combatantId) : undefined;
  }
  const current = combat.combatants[combat.turnIndex] ?? combat.combatants[0];
  if (turn === "current" || combat.combatants.length < 2) return turn === "current" ? current : undefined;
  const next = combat.combatants[nextCombatTurnPosition(combat, 1).turnIndex];
  return next?.id === current?.id ? undefined : next;
}
