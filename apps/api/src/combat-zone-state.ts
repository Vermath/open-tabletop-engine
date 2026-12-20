import type { CombatZone, StoredCombatZone } from "@open-tabletop/api-contracts";
import { createEvent, type Actor, type Combat, type DndRulesMutation, type Scene } from "@open-tabletop/core";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { canReadSceneRecord } from "./campaign-record-access.js";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import { rulesReviewSeat } from "./rules-review-seat.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

export const zoneCapacity = 16;

export function zoneMapStamp(scene: Scene) {
  const { width, height, gridOrigin, gridSize, gridType, backgroundAssetId } = scene;
  return hashStableJson({ width, height, gridOrigin, gridSize, gridType, backgroundAssetId });
}

export function concentrationOn(actor: Actor, itemId: string) {
  const rules = actor.data.rulesEngine;
  const effect = isRecord(rules) && rules.concentration;
  return isRecord(effect) && effect.rollId === "spell-" + itemId + "-damage" && typeof effect.startedAt === "string"
    ? effect.startedAt : undefined;
}

export function activeZone(store: StateStore, zone: StoredCombatZone, now = Date.now()) {
  const { state } = store;
  const { campaignId, source } = zone;
  const combat = state.combats.find(row => row.id === zone.combatId && row.campaignId === campaignId && row.active);
  const scene = state.scenes.find(row => row.id === zone.sceneId && row.campaignId === campaignId);
  if (!scene || !combat || zone.mapStamp !== zoneMapStamp(scene)) return;
  if (source.kind === "moonbeam") {
    const caster = state.actors.find(row => row.id === source.casterId && row.campaignId === campaignId);
    if (!caster || !zone.point || combat.round >= source.expiresAtRound ||
        concentrationOn(caster, source.itemId) !== zone.sourceStamp) return;
    return { scene, combat, caster };
  }
  const template = scene.annotations.find(row => row.id === source.annotationId && row.kind === "template");
  if (!template || template.updatedAt !== zone.sourceStamp || (template.expiresAt && Date.parse(template.expiresAt) <= now)) return;
  return { scene, combat, template };
}

export function roomForZone(store: StateStore, combat: Combat) {
  return store.state.combatZones.filter(zone => zone.combatId === combat.id && activeZone(store, zone)).length < zoneCapacity;
}

export function putZone(store: StateStore, zone: StoredCombatZone) {
  const retained = store.state.combatZones.filter(row => row.campaignId !== zone.campaignId ||
    (row.id !== zone.id && !!activeZone(store, row)));
  store.state.combatZones = [...retained, zone];
}

export function managesZones(store: StateStore, campaignId: string, userId: string) {
  const seat = rulesReviewSeat(store, campaignId, userId);
  return !!seat && seat.role !== "player";
}

function shared(zone: StoredCombatZone) {
  return zone.source.kind === "moonbeam" && zone.source.shared;
}

export function combatZonesForUser(store: StateStore, campaignId: string, userId: string): CombatZone[] {
  const rows = store.state.combatZones.filter(zone => zone.campaignId === campaignId);
  if (!rows.length) return [];
  const gm = managesZones(store, campaignId, userId);
  const visible: CombatZone[] = [];
  for (const zone of rows) {
    if (!gm && !shared(zone)) continue;
    const frame = activeZone(store, zone);
    if (!frame || !canReadSceneRecord(store, userId, frame.scene)) continue;
    const { id, sceneId, point, combatId, updatedAt, source, label, ability, dc, formula, damageType, half, overflow } = zone;
    const item: CombatZone = { id, sceneId, point };
    if (gm) {
      const pending = zone.pending.map(({ dice: _dice, revision: _revision, ...event }) => event);
      item.review = { combatId, updatedAt, source, label, ability, dc, formula, damageType, half, pending, overflow };
    }
    visible.push(item);
  }
  return visible;
}

export function saveZoneUndo(zone: StoredCombatZone, mutation?: DndRulesMutation, before?: StoredCombatZone) {
  if (!mutation) return;
  mutation.combatZoneChange = true;
  zone.undo = { mutationId: mutation.id, afterRevision: zone.updatedAt,
    ...(before && { prior: { point: before.point, pending: before.pending, seen: before.seen, overflow: before.overflow } }) };
}

/** Removing a caster's spell slot without removing its area, or restoring
 * damage but forgetting a consumed prompt, would leave a partial inverse. */
export function zoneInverse(store: StateStore, mutation: DndRulesMutation) {
  const zone = store.state.combatZones.find(row => row.campaignId === mutation.campaignId && row.undo?.mutationId === mutation.id);
  if (!zone?.undo || zone.updatedAt !== zone.undo.afterRevision ||
      !store.state.combats.some(row => row.id === zone.combatId && row.active && row.campaignId === mutation.campaignId)) return;
  const { prior } = zone.undo;
  return () => {
    if (prior) {
      Object.assign(zone, prior, { updatedAt: nextRevisionTimestamp(zone.updatedAt) });
      delete zone.undo;
    } else store.state.combatZones = store.state.combatZones.filter(row => row !== zone);
  };
}

type Revisions = Map<string, { campaignId: string; scene: Scene; revision: string; mark?: string }>;

function collect(store: StateStore): Revisions {
  const revisions: Revisions = new Map();
  for (const row of store.state.combatZones) {
    const frame = activeZone(store, row);
    if (frame) revisions.set(row.id, { campaignId: row.campaignId, scene: frame.scene, revision: row.updatedAt,
      mark: shared(row) ? JSON.stringify(row.point) : undefined });
  }
  return revisions;
}

/** Concentration can end via a sheet, rest, damage, another spell, turn
 * progression or undo. Compare live bindings inside the normal mutation
 * gate so all paths retire or restore the marker, including for spectators. */
export function observeZones(app: FastifyInstance, { store, broadcast }: Pick<CampaignRouteDependencies, "store" | "broadcast">) {
  const prior = new WeakMap<FastifyRequest, Revisions>();
  app.addHook("preHandler", async request => {
    if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
    if (!store.state.combatZones.length && !request.routeOptions.url?.match(/\/(area-spells|combat-zones)$/)) return;
    prior.set(request, collect(store));
  });
  app.addHook("preSerialization", async (request, reply, payload) => {
    const before = prior.get(request);
    if (!before || reply.statusCode < 200 || reply.statusCode >= 300 || reply.hasHeader("Idempotency-Replayed")) return payload;
    prior.delete(request);
    const current = collect(store);
    const changed = new Map<string, Set<Scene>>();
    for (const id of new Set([...before.keys(), ...current.keys()])) {
      const a = before.get(id), b = current.get(id);
      if (a?.revision === b?.revision && a?.mark === b?.mark) continue;
      const { campaignId, scene } = (b ?? a)!;
      const maps = changed.get(campaignId) ?? new Set();
      if (a?.mark !== b?.mark) maps.add(scene);
      changed.set(campaignId, maps);
    }
    for (const [campaignId, maps] of changed) {
      broadcast(createEvent({ campaignId, type: "combatZone.updated", payload: {} }),
        maps.size ? { refreshFor: userId => [...maps].some(scene => canReadSceneRecord(store, userId, scene)) } : undefined);
    }
    return payload;
  });
}
