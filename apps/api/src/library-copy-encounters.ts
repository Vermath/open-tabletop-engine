import type { LibraryDependency, LibraryPreviewItem } from "@open-tabletop/api-contracts";
import type { Campaign, Encounter, EngineState } from "@open-tabletop/core";
import { canCampaign, canReadEncounter } from "./campaign-record-access.js";
import { normalizedEncounterThreatSelections } from "./encounter-selections.js";
import { findRegisteredSystem } from "./registries.js";
import type { StateStore } from "./store.js";
import { encounterPlanForSystem, encounterThreatsForSystem, hasSystemRuntimeCapability } from "./system-catalog.js";

export type CopyableEncounter = Pick<Encounter, "id" | "updatedAt" | "name"> & Required<Pick<Encounter, "systemId" | "threats">>;

/** Project compatible rosters only. Neither freeform notes nor source party, world,
 * actor, token or combat identifiers enter the copy plan. Maps are suggestions. */
export function encounterLibrary(
  store: StateStore, userId: string, source: Campaign, destination: Campaign, visibleScenes: Set<string>,
  add: (row: CopyableEncounter, summary: string, dependencies: LibraryDependency[]) => void,
) {
  if (!canCampaign(store, userId, source.id, "combat.manage") ||
      !canCampaign(store, userId, destination.id, "combat.manage") ||
      !canCampaign(store, userId, destination.id, "actor.read") ||
      !canCampaign(store, userId, destination.id, "actor.readPrivate")) return 0;
  const { state } = store;
  if (!state.encounters.some((row) => row.campaignId === source.id)) return 0;
  const systemId = destination.defaultSystemId;
  const system = findRegisteredSystem(state, systemId);
  const catalogIds = system && hasSystemRuntimeCapability(systemId, "encounter-builder")
    ? new Set(encounterThreatsForSystem(systemId).map((threat) => threat.id)) : undefined;
  const locations = new Map<string, string>();
  if (canCampaign(store, userId, source.id, "token.read")) {
    for (const token of state.tokens) if (visibleScenes.has(token.sceneId)) locations.set(token.id, token.sceneId);
  }
  let unavailable = 0;
  for (const row of state.encounters) {
    if (row.campaignId !== source.id || !canReadEncounter(store, userId, row)) continue;
    const validated = catalogIds && row.systemId === systemId && normalizedEncounterThreatSelections(row.threats, systemId, catalogIds);
    if (!system || !validated || !validated.ok || !validated.value.length) {
      unavailable++;
      continue;
    }
    const threats = validated.value;
    const total = threats.reduce((sum, threat) => sum + threat.count, 0);
    const maps = new Set(row.tokenIds.flatMap((id) => locations.get(id) ?? []));
    add({ id: row.id, updatedAt: row.updatedAt, name: row.name, systemId, threats },
      system.name + " · " + total + (total === 1 ? " threat" : " threats"),
      [...maps].map((id) => ({ kind: "scene", id, relation: "encounter map" })));
  }
  return unavailable;
}

/** Calculate from the receiving table only. The preview digest includes party
 * revisions, but the new plan stays reusable when the party changes later. */
export function reviewEncounter(state: EngineState, destinationId: string, row: CopyableEncounter) {
  const { systemId, threats } = row;
  const characters = state.actors.filter((actor) =>
    actor.campaignId === destinationId && actor.systemId === systemId && actor.type === "character");
  const party = characters.length <= 100 ? characters : [];
  const plan = encounterPlanForSystem(systemId, party, threats);
  const roster = plan.threats.map(({ name, count }) => ({ name, count }));
  const difficulty = party.length ? plan.difficulty : undefined;
  const summary = party.length ? plan.summary : roster.map(({ name, count }) => count + " × " + name).join(", ");
  return {
    preview: { roster, partySize: party.length, difficulty } satisfies LibraryPreviewItem["encounter"],
    template: { systemId, threats, difficulty, summary, tokenIds: [] },
    revisions: party.map(({ id, updatedAt }) => [id, updatedAt]),
  };
}
