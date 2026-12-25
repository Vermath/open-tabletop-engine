import type { CombatZoneHit, StoredCombatZone, StoredZoneTrigger } from "@open-tabletop/api-contracts";
import {
  reachesSide, checkFire, createId, createTimestamped, crossesZone, emanationOrigin, estimateSpellCover, moonbeamArea, sceneGridSize, spellZoneRegion, spellZoneRule,
  sweptByZone, templateTargets, tokenCenter, tokenElevation, zoneEntry,
  type Actor, type Combat, type DndRulesMutation, type Scene, type Token, type VisionPoint,
} from "@open-tabletop/core";
import { dnd5eSrdActorConditions, dnd5eSrdEmpoweredEvocationBonusForSpell } from "@open-tabletop/system-sdk";
import { fallen } from "./area-spell-actions.js";
import type { AreaSpellContext } from "./area-spell-context.js";
import type { AreaResolution } from "./area-spell-resolution.js";
import { activeZone, concentrationOn, putZone, roomForZone, saveZoneUndo, zoneMapStamp } from "./combat-zone-state.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { createCreatureSight } from "./scene-sight.js";
import { isRecord } from "./route-input.js";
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

/** Keep the web, the wall or the guardians on the map for as long as they last. */
export function startSpellZone(
  store: StateStore, context: AreaSpellContext, result: AreaResolution["result"], mutation: DndRulesMutation | undefined, summon?: Token,
) {
  const { combat, caster, casterToken, spell, review, profile, placed } = context;
  const { zone: rule } = profile;
  if (!rule || !combat || !mutation || result.countered || !roomForZone(store, combat)) return;
  const sourceStamp = rule.concentration ? concentrationOn(caster, spell.id) : mutation.id;
  if (!sourceStamp) return; // Lost it to the spell's own first blast.
  const { scene } = context;
  const turn = combat.combatants[combat.turnIndex]!;
  const { ring, flip, morePoints } = review.aim;
  const anchor = rule.follows === "summon" ? summon : rule.follows === "caster" ? casterToken : undefined;
  if (rule.follows && !anchor) return;
  // An emanation that stays behind keeps the size and height its caster had.
  const left = !rule.follows && profile.shape === "emanation" ? casterToken : undefined;
  const custom = left && profile.custom ? { ...profile.custom, origin: emanationOrigin(scene, left) } : profile.custom;
  // Empowered Evocation adds to one damage roll, and the cast had it.
  const empowered = profile.homebrew === "ability" ? 0 : dnd5eSrdEmpoweredEvocationBonusForSpell(caster, spell.data);
  const suffix = "+" + empowered;
  const zone: StoredCombatZone = createTimestamped("zone", {
    campaignId: scene.campaignId, sceneId: scene.id, combatId: combat.id,
    point: placed?.center ?? (anchor ?? left ? tokenCenter((anchor ?? left)!) : review.aim.point),
    label: spell.name.slice(0, 512), damageType: review.damageType, dc: review.dc, half: !!profile.half,
    formula: empowered && review.formula.endsWith(suffix) ? review.formula.slice(0, -suffix.length) : review.formula,
    ability: rule.automatic ? "automatic" : review.ability, ...(profile.condition && rule.triggers.length && { condition: profile.condition }),
    spell: { id: profile.id, ...(custom && { custom }), ...(ring && { ring }), ...(flip && { flip }), ...(morePoints?.[0] && { end: morePoints[0] }), ...(anchor && { anchorTokenId: anchor.id }) },
    source: { kind: "spell" as const, casterId: caster.id, itemId: spell.id, level: review.level, castRound: combat.round,
      expiresAtRound: combat.round + rule.rounds, shared: !casterToken.hidden && (casterToken.layer ?? "player") === "player" },
    sourceStamp, mapStamp: zoneMapStamp(scene), pending: [],
    seen: rule.everyTime ? [] : result.impacts.map(row => ({ round: combat.round, turn: turn.id, actorId: row.actorId })),
  });
  saveZoneUndo(zone, combat, mutation);
  putZone(store, zone);
}

function heldBy(zone: StoredCombatZone, actor: Actor) {
  const rules = actor.data.rulesEngine;
  const effects = isRecord(rules) && Array.isArray(rules.activeEffects) ? rules.activeEffects : [];
  const { source } = zone;
  return source.kind === "spell" && effects.some(row => isRecord(row) && row.startedAt === zone.sourceStamp &&
    row.sourceActorId === source.casterId && Array.isArray(row.conditionIds) && row.conditionIds.includes(zone.condition));
}

/** Prompt only. No die, damage or slot is committed by a move or by Next.
 * Actor identity de-duplicates linked tokens and repeat contacts in one turn. */
export function enqueueZone(
  store: StateStore, zone: StoredCombatZone, tick: Turn, cause: StoredZoneTrigger["cause"], hits: CombatZoneHit[],
) {
  if (!hits.length) return;
  const rule = zone.spell && spellZoneRule(zone.spell);
  // A turn still ends only once, even if the GM steps back and forward again.
  const once = !rule?.everyTime || cause === "end";
  const seen = new Set(!once ? [] : zone.seen.filter(row => row.round === tick.round && row.turn === tick.turn).map(row => row.actorId));
  const targets: CombatZoneHit[] = [];
  const lasts = rule?.concentration;
  for (const hit of hits) {
    if (seen.has(hit.actorId)) continue;
    const actor = store.state.actors.find(row => row.id === hit.actorId && row.campaignId === zone.campaignId);
    if (!actor || actor.systemId !== "dnd-5e-srd" || fallen(actor)) continue;
    // Another save can't hold someone this casting holds already. A second
    // caster's web still asks, so the creature stays held when the first web ends.
    if (zone.condition && dnd5eSrdActorConditions(actor).some(row => row.id === zone.condition) && (!lasts || heldBy(zone, actor))) continue;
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
    if (once) for (const target of targets) zone.seen.push({ ...tick, actorId: target.actorId });
  }
  zone.updatedAt = nextRevisionTimestamp(zone.updatedAt);
}

function contact(scene: Scene, zone: StoredCombatZone, token: Token): CombatZoneHit {
  const cover = zone.point ? estimateSpellCover(checkFire(scene, zone.point, [token]).lines.get(token.id)!.physical) : "none";
  return { actorId: token.actorId!, tokenId: token.id, cover };
}

type Frame = NonNullable<ReturnType<typeof activeZone>>;

const spellHit = (token: Token): CombatZoneHit => ({ actorId: token.actorId!, tokenId: token.id, cover: "none" });
/** The caster picks who the guardians and the pack leave alone. Their own side is the sensible default,
 * and the GM can still spare or add someone in the review. */
function spared(store: StateStore, zone: StoredCombatZone, anchor: Token | undefined, token: Token) {
  const affects = spellZoneRule(zone.spell!)?.affects;
  const { source } = zone;
  const own = source.kind === "spell" && token.actorId === source.casterId;
  // The creature an emanation came from isn't caught in it.
  if (own && zone.spell!.custom?.origin && affects !== "allies") return true;
  if (!affects) return false;
  // Ground that stays put still belongs to its caster's side.
  const side = anchor ?? (source.kind === "spell" ? store.state.tokens.find(row => row.sceneId === zone.sceneId && row.actorId === source.casterId && row.layer !== "map") : undefined);
  return own ? affects === "enemies" : !!side && !reachesSide(affects, token, side);
}

function zoneRegion(scene: Scene, zone: StoredCombatZone, { anchor }: Pick<Frame, "anchor">, center = anchor ? tokenCenter(anchor) : zone.point!) {
  return spellZoneRegion(scene, zone.spell!, center, anchor);
}

/** A caster without a piece here leaves that call to the GM. */
function casterSees(store: StateStore, scene: Scene, zone: StoredCombatZone): (token: Token) => boolean {
  const { source, spell } = zone;
  const caster = source.kind === "spell" && spellZoneRule(spell!)?.strikesSeen
    ? store.state.tokens.find(row => row.sceneId === scene.id && row.actorId === source.casterId && row.layer !== "map") : undefined;
  if (!caster) return () => true;
  const sight = createCreatureSight(store);
  return token => sight(scene, caster, token).visible;
}

function observeSpellMoves(store: StateStore, scene: Scene, zone: StoredCombatZone, frame: Frame, moves: Moves, tick: Turn) {
  if (!spellZoneRule(zone.spell!)?.triggers.includes("entry")) return;
  const { anchor } = frame;
  const checked = moves.checkedPlan;
  const leader = checked?.group?.leaderTokenId ?? moves.changes[0]?.token.id;
  const route = (id: string) => checked && (id === leader ? checked.route : checked.group?.followers.find(row => row.tokenId === id)?.route);
  const center = (token: Token, at: VisionPoint) => ({ x: at.x + token.width / 2, y: at.y + token.height / 2 });
  const movedFrom = new Map(moves.changes.flatMap(({ token }) => {
    const prior = moves.beforePositions.find(row => row.tokenId === token.id);
    return prior ? [[token.id, center(token, prior)] as const] : [];
  }));
  const from = anchor && movedFrom.get(anchor.id);
  if (from) {
    const hits = sweptByZone(scene, at => zoneRegion(scene, zone, frame, at), { from, to: tokenCenter(anchor), checked: route(anchor.id) },
      store.state.tokens.filter(row => row.id !== anchor.id && !spared(store, zone, anchor, row)), movedFrom);
    return enqueueZone(store, zone, tick, "beam", hits.filter(casterSees(store, scene, zone)).map(spellHit));
  }
  const region = zoneRegion(scene, zone, frame);
  if (!region) return;
  const hits = moves.changes.filter(({ token }) => token.actorId && token.layer !== "map" && movedFrom.has(token.id) && !spared(store, zone, anchor, token) &&
    crossesZone(scene, region, token, movedFrom.get(token.id)!, route(token.id)));
  enqueueZone(store, zone, tick, "entry", hits.map(({ token }) => spellHit(token)));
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
    if (zone.spell) {
      observeSpellMoves(store, scene, zone, frame, moves, { round: combat.round, turn: current.id });
      continue;
    }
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
  // Hail melts away with the caster's next turn.
  store.state.combatZones = store.state.combatZones.filter(({ combatId, source, spell }) => combatId !== combat.id || source.kind !== "spell" ||
    source.casterId !== prior.actorId || oldRound <= source.castRound || !spellZoneRule(spell!)?.untilNextTurn);
  const token = store.state.tokens.find(row => row.id === prior.tokenId && row.actorId === prior.actorId && row.layer !== "map");
  if (!token) return;
  for (const zone of store.state.combatZones) {
    if (zone.combatId !== combat.id || zone.sceneId !== token.sceneId || (zone.source.kind === "hazard" && zone.source.timing === "enter")) continue;
    const frame = activeZone(store, zone);
    if (!frame) continue;
    if (zone.spell) {
      if (spellZoneRule(zone.spell)?.triggers.includes("end") && !spared(store, zone, frame.anchor, token) &&
          zoneRegion(frame.scene, zone, frame)?.holds(token)) enqueueZone(store, zone, { round: oldRound, turn: prior.id }, "end", [spellHit(token)]);
      continue;
    }
    if (zone.point && (tokenElevation(token) < 0 || tokenElevation(token) > 40)) continue;
    const { scene, template } = frame;
    if (!templateTargets(scene, template ?? moonbeamArea(scene, zone.point!), [token]).length) continue;
    enqueueZone(store, zone, { round: oldRound, turn: prior.id }, "end", [contact(scene, zone, token)]);
  }
}

/** A web catches whoever starts their turn in it, and a killing cloud rolls on
 * at the start of each of its caster's turns. */
export function observeZoneTurnStart(store: StateStore, combat: Combat) {
  const current = combat.combatants[combat.turnIndex];
  if (!combat.active || !current?.actorId || !store.state.combatZones.length || suspended(store, combat.campaignId)) return;
  const tick = { round: combat.round, turn: current.id };
  for (const zone of store.state.combatZones) {
    if (zone.combatId !== combat.id || !zone.spell || zone.source.kind !== "spell") continue;
    const rule = spellZoneRule(zone.spell);
    const frame = rule && activeZone(store, zone);
    if (!frame) continue;
    const { scene } = frame;
    const pieces = store.state.tokens.filter(row => row.sceneId === scene.id && row.actorId && row.layer !== "map");
    if (rule.drift && zone.source.casterId === current.actorId) {
      const caster = pieces.find(row => row.id === current.tokenId) ?? pieces.find(row => row.actorId === current.actorId);
      const from = zone.point!;
      const origin = caster && tokenCenter(caster);
      const away = origin ? Math.hypot(from.x - origin.x, from.y - origin.y) : 0;
      if (origin && away > 1e-6) {
        const step = rule.drift * sceneGridSize(scene) / 5 / away;
        const to = {
          x: Math.max(0, Math.min(scene.width, from.x + (from.x - origin.x) * step)), y: Math.max(0, Math.min(scene.height, from.y + (from.y - origin.y) * step)),
        };
        zone.point = to;
        zone.updatedAt = nextRevisionTimestamp(zone.updatedAt);
        enqueueZone(store, zone, tick, "beam", sweptByZone(scene, at => zoneRegion(scene, zone, frame, at), { from, to, checked: [from] }, pieces).map(spellHit));
      }
    }
    const token = rule.triggers.includes("start") && pieces.find(row => row.id === current.tokenId && row.actorId === current.actorId);
    if (token && !spared(store, zone, frame.anchor, token) && zoneRegion(scene, zone, frame)?.holds(token)) enqueueZone(store, zone, tick, "start", [spellHit(token)]);
  }
}
