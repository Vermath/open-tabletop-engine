import {
  encounterRoster, encounterSlotClear, encounterThreatId, encounterTokenFits, sceneGridSize,
  type Actor, type Encounter, type Scene, type Token,
} from "@open-tabletop/core";
import type { FastifyReply } from "fastify";
import { canCampaign, canReadSceneRecord } from "./campaign-record-access.js";
import { normalizedEncounterThreatSelections } from "./encounter-selections.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { badRequest, conflict, forbidden } from "./route-errors.js";
import type { StateStore } from "./store.js";

/** A reviewed formation checks the whole board, including private tokens. */
export function canStageEncounter(store: StateStore, userId: string, scene: Scene) {
  const { campaignId } = scene;
  return canReadSceneRecord(store, userId, scene) &&
    canCampaign(store, userId, campaignId, "actor.read") && canCampaign(store, userId, campaignId, "actor.readPrivate") &&
    canCampaign(store, userId, campaignId, "token.read") &&
    (canCampaign(store, userId, campaignId, "token.update") || canCampaign(store, userId, campaignId, "scene.update"));
}

export function validateEncounterStaging(
  reply: FastifyReply, store: StateStore, userId: string, scene: Scene, encounter: Encounter, systemId: string,
  expectedEncounterUpdatedAt: unknown, placements: ReadonlyArray<{ actor: Actor; token: Token }>,
) {
  if (encounter.systemId && encounter.systemId !== systemId) return badRequest(reply, "Select the encounter’s own system before placing monsters.");
  if (placements.some(({ token }) => !encounterTokenFits(scene, token))) {
    return badRequest(reply, "Each monster must fit completely inside the scene.");
  }
  // Older freeform and custom monster batches have no roster to fill.
  if (expectedEncounterUpdatedAt === undefined) return true;
  if (!canStageEncounter(store, userId, scene)) return forbidden(reply, "Reviewed placement requires full scene and monster access.");
  const revision = requireExpectedRevision(reply, {
    resourceType: "encounter", resourceId: encounter.id, label: "Encounter", current: encounter,
    currentUpdatedAt: encounter.updatedAt, expectedUpdatedAt: expectedEncounterUpdatedAt,
  });
  if (revision !== true) return revision;
  const roster = normalizedEncounterThreatSelections(encounter.threats, systemId);
  if (!roster.ok || !roster.value.length || encounter.systemId !== systemId) {
    return conflict(reply, "Reopen and save a compatible encounter roster before placing monsters.");
  }
  const occupied = store.state.tokens.filter((token) => token.sceneId === scene.id && token.layer !== "map");
  const { missing } = encounterRoster(scene, { ...encounter, threats: roster.value }, occupied, store.state.actors);
  const needed = new Map(missing.map(({ id, count }) => [id, count]));
  const size = sceneGridSize(scene);
  for (const { actor, token } of placements) {
    const threatId = encounterThreatId(actor);
    const remaining = threatId && needed.get(threatId);
    if (!threatId || !remaining) return conflict(reply, "The roster changed or a monster is already on this map. Review the formation.");
    if (token.disposition !== "hostile" || token.layer === "map" || token.width !== size || token.height !== size) {
      return badRequest(reply, "Reviewed placement requires hostile, one-cell monsters on the player or GM layer.");
    }
    if (!encounterSlotClear(scene, token, occupied)) {
      return conflict(reply, "A token or blocking wall occupies a proposed position. Review the formation.");
    }
    needed.set(threatId, remaining - 1);
    occupied.push(token);
  }
  if ([...needed.values()].some(Boolean)) return conflict(reply, "The formation must include every missing monster. Review the roster.");
  return true;
}
