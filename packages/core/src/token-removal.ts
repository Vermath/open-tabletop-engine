import type { Combat, EngineState } from "./types.js";

// Share deletion semantics between direct edits, layer replacement and
// proposals. Replace only touched records so an inverse keeps the old roster.
export function detachTokenReferences(
  state: Pick<EngineState, "encounters" | "combats" | "detectionChecks" | "tokenFaceSets">,
  campaignId: string,
  removed: ReadonlySet<string>,
  changedAt: string,
) {
  const counts = { detachedEncounters: 0, detachedCombatants: 0, removedEmptyCombats: 0 };
  if (!removed.size) return counts;
  state.tokenFaceSets = state.tokenFaceSets.filter((row) => row.campaignId !== campaignId || !removed.has(row.tokenId));
  state.detectionChecks = state.detectionChecks.filter((row) => row.campaignId !== campaignId || !removed.has(row.tokenId));
  state.encounters = state.encounters.map((encounter) => {
    if (encounter.campaignId !== campaignId || !encounter.tokenIds.some((id) => removed.has(id))) return encounter;
    counts.detachedEncounters++;
    return { ...encounter, tokenIds: encounter.tokenIds.filter((id) => !removed.has(id)), updatedAt: changedAt };
  });
  state.combats = state.combats.flatMap((combat): Combat[] => {
    if (combat.campaignId !== campaignId || !combat.combatants.some((row) => removed.has(row.tokenId))) return [combat];
    const combatants = combat.combatants.filter((row) => !removed.has(row.tokenId));
    counts.detachedCombatants += combat.combatants.length - combatants.length;
    if (!combatants.length) {
      counts.removedEmptyCombats++;
      return [];
    }
    // The current combatant stays current. If it was removed, select the
    // next surviving position, clamping at the end without advancing a round.
    const before = combat.combatants.slice(0, combat.turnIndex).filter((row) => !removed.has(row.tokenId)).length;
    const turnIndex = Math.min(before, combatants.length - 1);
    const next = { ...combat, combatants, turnIndex, updatedAt: changedAt };
    if (combat.legendaryActionPrompts?.length && (
      combatants[turnIndex] !== combat.combatants[combat.turnIndex] ||
      combat.legendaryActionPrompts.some((prompt) => combatants[prompt.afterTurnIndex] !== combat.combatants[prompt.afterTurnIndex] ||
        !combatants.some((row) => row.id === prompt.combatantId))
    )) next.legendaryActionPrompts = [];
    return [next];
  });
  return counts;
}
