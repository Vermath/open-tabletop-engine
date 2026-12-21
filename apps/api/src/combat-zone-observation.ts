import type { CombatZoneHit, StoredCombatZone, StoredZoneTrigger } from "@open-tabletop/api-contracts";
import {
  checkFire, createId, createTimestamped, estimateSpellCover, moonbeamArea, templateTargets, tokenElevation, zoneEntry,
  type Combat, type DndRulesMutation, type Scene, type Token,
} from "@open-tabletop/core";
import { fallen } from "./area-spell-actions.js";
import type { AreaSpellContext } from "./area-spell-context.js";
import type { AreaResolution } from "./area-spell-resolution.js";
import { activeZone, concentrationOn, putZone, saveZoneUndo, zoneMapStamp } from "./combat-zone-state.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import type { StateStore } from "./store.js";
import { suspended } from "./table-rules.js";
import type { PreparedTokenMoveBatchCommand } from "./token-move-command.js";

type Turn = { round: number; turn: string };

export function startMoonbeam(
  store: StateStore, context: AreaSpellContext, result: AreaResolution["result"], mutation: DndRulesMutation,
) {
  const { combat, caster, spell, review } = context;
  const sourceStamp = concentrationOn(caster, spell.id);
  if (!sourceStamp || !combat || result.countered) return; // A caster can fail their own initial concentration save.
  const scene = store.state.scenes.find(row => row.id === review.aim.sceneId)!;
  const turn = combat.combatants[combat.turnIndex]!;
  const zone: StoredCombatZone = createTimestamped("zone", {
    campaignId: scene.campaignId, sceneId: scene.id, combatId: combat.id, point: review.aim.point,
    label: spell.name.slice(0, 512), formula: review.formula, damageType: review.damageType, ability: review.ability, dc: review.dc, half: true,
    source: { kind: "moonbeam" as const, casterId: caster.id, itemId: spell.id, level: review.level,
      castRound: combat.round, expiresAtRound: combat.round + 10, shared: false },
    sourceStamp, mapStamp: zoneMapStamp(scene), pending: [],
    seen: result.impacts.map(row => ({ round: combat.round, turn: turn.id, actorId: row.actorId })),
  });
  saveZoneUndo(zone, combat, mutation);
  putZone(store, zone);
}

/** Prompt only. No die, damage or slot is committed by a move or by Next.
 * Actor identity de-duplicates linked tokens and repeat contacts in one turn. */
export function enqueueZone(
  store: StateStore, zone: StoredCombatZone, tick: Turn, cause: StoredZoneTrigger["cause"], hits: CombatZoneHit[],
) {
  if (!hits.length) return;
  const seen = new Set(zone.seen.filter(row => row.round === tick.round && row.turn === tick.turn).map(row => row.actorId));
  const targets: CombatZoneHit[] = [];
  for (const hit of hits) {
    if (seen.has(hit.actorId)) continue;
    const actor = store.state.actors.find(row => row.id === hit.actorId && row.campaignId === zone.campaignId);
    if (!actor || actor.systemId !== "dnd-5e-srd" || fallen(actor)) continue;
    targets.push(hit);
    seen.add(hit.actorId);
  }
  if (!targets.length) return;
  if (zone.pending.length >= 24 || targets.length > 48 ||
      targets.length + zone.pending.reduce((sum, row) => sum + row.targets.length, 0) > 96) {
    zone.overflow = true;
    zone.updatedAt = nextRevisionTimestamp(zone.updatedAt);
    return "full";
  } else {
    zone.pending.push({ id: createId("contact"), round: tick.round, cause, targets });
    zone.seen = zone.seen.filter(row => row.round === tick.round && row.turn === tick.turn);
    for (const target of targets) zone.seen.push({ ...tick, actorId: target.actorId });
  }
  zone.updatedAt = nextRevisionTimestamp(zone.updatedAt);
}

function contact(scene: Scene, zone: StoredCombatZone, token: Token): CombatZoneHit {
  const cover = zone.point ? estimateSpellCover(checkFire(scene, zone.point, [token]).lines.get(token.id)!.physical) : "none";
  return { actorId: token.actorId!, tokenId: token.id, cover };
}

type Moves = Pick<PreparedTokenMoveBatchCommand, "beforePositions" | "changes" | "checkedPlan">;

export function observeZoneMoves(store: StateStore, scene: Scene, moves: Moves) {
  if (!store.state.combatZones.length || suspended(store, scene.campaignId)) return;
  const checked = moves.checkedPlan;
  const leader = checked?.group?.leaderTokenId ?? moves.changes[0]?.token.id;
  for (const zone of store.state.combatZones) {
    if (zone.sceneId !== scene.id || (zone.source.kind === "hazard" && zone.source.timing === "end")) continue;
    const frame = activeZone(store, zone);
    if (!frame) continue;
    const { combat, template } = frame;
    const current = combat.combatants[combat.turnIndex];
    if (!current) continue;
    const shape = template ?? moonbeamArea(scene, zone.point!);
    const hits: CombatZoneHit[] = [];
    for (const { token } of moves.changes) {
      if (!token.actorId || token.layer === "map") continue;
      const prior = moves.beforePositions.find(row => row.tokenId === token.id);
      if (!prior) continue;
      const start = { x: prior.x + token.width / 2, y: prior.y + token.height / 2 };
      const route = checked && (token.id === leader ? checked.route : checked.group?.followers.find(row => row.tokenId === token.id)?.route);
      const crossing = zoneEntry(scene, shape, token, start, route, !!zone.point);
      if (crossing) hits.push(contact(scene, zone, crossing));
    }
    enqueueZone(store, zone, { round: combat.round, turn: current.id }, "entry", hits);
  }
}

/** Only called after the combat command verified a forward transition. The
 * departing combatant supplies the turn identity, including at a round edge. */
export function observeZoneTurnEnd(
  store: StateStore, combat: Combat, oldRound: number, prior: Combat["combatants"][number] | undefined,
) {
  if (!prior?.actorId || !store.state.combatZones.length || suspended(store, combat.campaignId)) return;
  const token = store.state.tokens.find(row => row.id === prior.tokenId && row.actorId === prior.actorId && row.layer !== "map");
  if (!token) return;
  for (const zone of store.state.combatZones) {
    if (zone.combatId !== combat.id || zone.sceneId !== token.sceneId || (zone.source.kind === "hazard" && zone.source.timing === "enter")) continue;
    const frame = activeZone(store, zone);
    if (!frame) continue;
    if (zone.point && (tokenElevation(token) < 0 || tokenElevation(token) > 40)) continue;
    const { scene, template } = frame;
    if (!templateTargets(scene, template ?? moonbeamArea(scene, zone.point!), [token]).length) continue;
    enqueueZone(store, zone, { round: oldRound, turn: prior.id }, "end", [contact(scene, zone, token)]);
  }
}
