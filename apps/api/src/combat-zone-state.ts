import type { CombatZone, StoredCombatZone } from "@open-tabletop/api-contracts";
import { createEvent, spellZoneRule, type Actor, type Combat, type DndRulesMutation, type Scene } from "@open-tabletop/core";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { canReadSceneRecord } from "./campaign-record-access.js";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { isRecord } from "./route-input.js";
import { rulesReviewSeat } from "./rules-review-seat.js";
import { createTokenVisibilityCache, isScenePositionVisibleToUser, isTokenVisibleToUser, type TokenVisibilityCache } from "./scene-sight.js";
import { recallSummon, retireSummon } from "./spell-tokens.js";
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
  return isRecord(effect) && typeof effect.rollId === "string" && effect.rollId.replace(/-(?:damage|effect|attack)$/, "") === "spell-" + itemId &&
    effect.rollId !== "spell-" + itemId && typeof effect.startedAt === "string"
    ? effect.startedAt : undefined;
}

export function activeZone(store: StateStore, zone: StoredCombatZone, restoring?: Actor["data"]) {
  const { state } = store;
  const { campaignId, source } = zone;
  const combat = state.combats.find(row => row.id === zone.combatId && row.campaignId === campaignId && row.active);
  const scene = state.scenes.find(row => row.id === zone.sceneId && row.campaignId === campaignId);
  if (!scene || !combat || zone.mapStamp !== zoneMapStamp(scene)) return;
  if (source.kind !== "hazard") {
    const caster = state.actors.find(row => row.id === source.casterId && row.campaignId === campaignId);
    if (!caster || !zone.point || combat.round >= source.expiresAtRound) return;
    if ((source.kind === "moonbeam" || spellZoneRule(zone.spell!.id)?.concentration) &&
        concentrationOn(restoring ? { ...caster, data: restoring } : caster, source.itemId) !== zone.sourceStamp) return;
    const anchorId = zone.spell?.anchorTokenId;
    // A piece taken off the map together with its spell is waiting in the zone.
    const anchor = anchorId ? state.tokens.find(row => row.id === anchorId && row.sceneId === scene.id) ?? zone.summon : undefined;
    if (anchorId && !anchor) return;
    return { scene, combat, caster, anchor };
  }
  const template = scene.annotations.find(row => row.id === source.annotationId && row.kind === "template");
  if (!template || template.updatedAt !== zone.sourceStamp || (template.expiresAt && Date.parse(template.expiresAt) <= Date.now())) return;
  return { scene, combat, template, anchor: undefined };
}

type ZoneFrame = NonNullable<ReturnType<typeof activeZone>>;

export function roomForZone(store: StateStore, combat: Combat) {
  return store.state.combatZones.filter(zone => zone.combatId === combat.id && activeZone(store, zone)).length < zoneCapacity;
}

export function putZone(store: StateStore, zone: StoredCombatZone) {
  // Keep recent interruptions available to the sheet's concentration undo.
  // Active watches take precedence. Never revive a previous combat.
  const other: StoredCombatZone[] = [], live: StoredCombatZone[] = [], retired: StoredCombatZone[] = [];
  for (const row of store.state.combatZones) {
    if (row.campaignId !== zone.campaignId) other.push(row);
    else if (row.id !== zone.id && row.combatId === zone.combatId) {
      (activeZone(store, row) ? live : retired).push(row);
    }
  }
  const spare = Math.max(0, zoneCapacity - live.length - 1);
  store.state.combatZones = [...other, ...live, ...retired.slice(Math.max(0, retired.length - spare)), zone];
}

export function managesZones(store: StateStore, campaignId: string, userId: string) {
  const seat = rulesReviewSeat(store, campaignId, userId);
  return !!seat && seat.role !== "player";
}

function shared(zone: StoredCombatZone) {
  return zone.source.kind !== "hazard" && zone.source.shared;
}

/** Moonbeam waits for the GM to share it. Other spells show up on their own, for
 * whoever can see the spot or the creature they surround. */
function seesZone(store: StateStore, userId: string, zone: StoredCombatZone, frame: ZoneFrame, cache: TokenVisibilityCache) {
  if (!shared(zone)) return false;
  if (zone.source.kind !== "spell") return true;
  return frame.anchor ? isTokenVisibleToUser(store, userId, zone.campaignId, frame.anchor, undefined, cache)
    : [zone.point!, ...(zone.spell?.end ? [zone.spell.end] : [])].some(at => isScenePositionVisibleToUser(store, userId, frame.scene, at, cache));
}

export function combatZonesForUser(store: StateStore, campaignId: string, userId: string): CombatZone[] {
  const rows = store.state.combatZones.filter(zone => zone.campaignId === campaignId);
  if (!rows.length) return [];
  const gm = managesZones(store, campaignId, userId);
  const visible: CombatZone[] = [];
  const cache = createTokenVisibilityCache();
  for (const zone of rows) {
    if (!gm && !shared(zone)) continue;
    const frame = activeZone(store, zone);
    if (!frame || !canReadSceneRecord(store, userId, frame.scene) || (!gm && !seesZone(store, userId, zone, frame, cache))) continue;
    const { id, sceneId, point, spell, condition, combatId, updatedAt, source, label, ability, dc, formula, damageType, half, overflow } = zone;
    const item: CombatZone = { id, sceneId, point, ...(spell && { spell }) };
    if (gm) {
      const pending = zone.pending.map(({ dice: _dice, revision: _revision, ...event }) => event);
      item.review = { combatId, updatedAt, source, label, ability, dc, formula, damageType, half, pending, overflow, ...(condition && { condition }) };
    }
    visible.push(item);
  }
  return visible;
}

export function saveZoneUndo(zone: StoredCombatZone, combat: Combat, mutation?: DndRulesMutation, before?: StoredCombatZone) {
  if (!mutation) return;
  mutation.combatZoneChange = true;
  zone.undo = { mutationId: mutation.id, afterRevision: zone.updatedAt, combatUpdatedAt: combat.updatedAt,
    ...(before && { prior: { point: before.point, pending: before.pending, seen: before.seen, overflow: before.overflow } }) };
}

/** Removing a caster's spell slot without removing its area, or restoring
 * damage but forgetting a consumed prompt, would leave a partial inverse. */
export function zoneInverse(store: StateStore, mutation: DndRulesMutation) {
  const zone = store.state.combatZones.find(row => row.campaignId === mutation.campaignId && row.undo?.mutationId === mutation.id);
  if (!zone?.undo || zone.updatedAt !== zone.undo.afterRevision) return;
  const { prior, combatUpdatedAt } = zone.undo;
  // A hit can itself break the caster's concentration. Check the source as
  // it will stand after the already verified actor inverse is committed.
  const source = zone.source;
  const restoring = prior && source.kind !== "hazard"
    ? mutation.roots.actors.find(row => row.actorId === source.casterId)?.before.data : undefined;
  const frame = activeZone(store, zone, restoring);
  if (!frame || frame.combat.updatedAt !== (mutation.tableEffects?.combatUpdatedAt ?? combatUpdatedAt)) return;
  return () => {
    if (prior) {
      Object.assign(zone, prior, { updatedAt: nextRevisionTimestamp(zone.updatedAt) });
      delete zone.undo;
    } else store.state.combatZones = store.state.combatZones.filter(row => row !== zone);
  };
}

interface ZoneRevision {
  campaignId: string;
  scene: Scene;
  revision: string;
  mark?: string;
  /** Players who see a spell's area now. Sight changes as they walk. */
  seenBy?: string;
  summonId?: string;
}
type Revisions = Map<string, ZoneRevision>;

function collect(store: StateStore): Revisions {
  const revisions: Revisions = new Map();
  const cache = createTokenVisibilityCache();
  for (const row of store.state.combatZones) {
    const frame = activeZone(store, row);
    if (frame) revisions.set(row.id, { campaignId: row.campaignId, scene: frame.scene, revision: row.updatedAt,
      mark: shared(row) ? JSON.stringify([row.point, row.spell]) : undefined,
      ...(row.source.kind === "spell" && shared(row) && {
        seenBy: store.state.members.filter(member => member.campaignId === row.campaignId && member.role === "player" &&
          seesZone(store, member.userId, row, frame, cache)).map(member => member.userId).join(),
      }),
      ...(row.spell && spellZoneRule(row.spell.id)?.follows === "summon" && { summonId: row.spell.anchorTokenId }) });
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
    let current = collect(store);
    // The weapon or the pack goes when its spell does, however that happened.
    let pieces = false;
    for (const [id, { campaignId, summonId }] of before) {
      if (!summonId || current.has(id)) continue;
      retireSummon({ store, broadcast }, campaignId, summonId, store.state.combatZones.find(row => row.id === id));
      pieces = true;
    }
    for (const row of store.state.combatZones) {
      if (!row.summon || !current.has(row.id)) continue;
      recallSummon({ store, broadcast }, row);
      pieces = true;
    }
    if (pieces) {
      store.save();
      current = collect(store);
    }
    const changed = new Map<string, Set<Scene>>();
    for (const id of new Set([...before.keys(), ...current.keys()])) {
      const a = before.get(id), b = current.get(id);
      if (a?.revision === b?.revision && a?.mark === b?.mark && a?.seenBy === b?.seenBy) continue;
      const { campaignId, scene } = (b ?? a)!;
      const maps = changed.get(campaignId) ?? new Set();
      if (a?.mark !== b?.mark || a?.seenBy !== b?.seenBy) maps.add(scene);
      changed.set(campaignId, maps);
    }
    for (const [campaignId, maps] of changed) {
      broadcast(createEvent({ campaignId, type: "combatZone.updated", payload: {} }),
        maps.size ? { refreshFor: userId => [...maps].some(scene => canReadSceneRecord(store, userId, scene)) } : undefined);
    }
    return payload;
  });
}
