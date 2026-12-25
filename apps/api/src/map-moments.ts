import {
  createId, damageLook, spellLook, FEET_PER_CELL, maxMomentAreas, maxMomentMarks, sceneGridSize, tokenCenter, weaponDistance,
  type Actor, type AreaSpellProfile, type Item, type LiveMapMoment, type MapMoment, type MomentArea, type MomentKind, type MomentLook,
  type MomentMark, type MomentResult, type Scene, type Token, type VisionPoint,
} from "@open-tabletop/core";
import type { AreaSpellResult, StoredCombatZone } from "@open-tabletop/api-contracts";
import type { RulesActionResolutionResult } from "@open-tabletop/system-sdk";
import { canCampaign, canReadSceneRecord } from "./campaign-record-access.js";
import type { RealtimeClient, RealtimeHub } from "./realtime.js";
import { isRecord } from "./route-input.js";
import { createTokenVisibilityCache, isScenePositionVisibleToUser, isTokenVisibleToUser } from "./scene-sight.js";
import type { StateStore } from "./store.js";

export interface MomentTarget { tokenId: string; result: MomentResult; down?: boolean; at?: VisionPoint }
/** What just happened, before anyone's view of it is worked out. */
export interface MomentDraft {
  campaignId: string;
  sceneId: string;
  kind: MomentKind;
  look: MomentLook;
  sourceTokenId?: string;
  targets: MomentTarget[];
  areas?: MomentArea[];
  /** Set for a hidden roll, so its animation reaches nobody the roll itself doesn't. */
  viewers?: (userId: string) => boolean;
}
export type ShowMoment = (draft: MomentDraft | undefined) => void;

/** Where a piece stood when this happened, which may no longer be where it is. */
interface FrozenPiece { token: Token; x: number; y: number }
interface FrozenMark extends MomentMark { piece: FrozenPiece }
interface FrozenMoment {
  draft: MomentDraft;
  scene: Scene;
  source?: { piece: FrozenPiece; at: VisionPoint };
  marks: FrozenMark[];
  areas: MomentArea[];
}

/** Positions are read now, because a push or a teleport can move the pieces in the same change. */
export function freezeMoment({ state }: Pick<StateStore, "state">, draft: MomentDraft): FrozenMoment | undefined {
  const scene = state.scenes.find((row) => row.id === draft.sceneId && row.campaignId === draft.campaignId);
  if (!scene) return;
  const tokens = new Map(state.tokens.filter((row) => row.sceneId === scene.id).map((row) => [row.id, row]));
  const sourceToken = draft.sourceTokenId ? tokens.get(draft.sourceTokenId) : undefined;
  const marks = draft.targets.slice(0, maxMomentMarks).flatMap(({ tokenId, result, down, at }): FrozenMark[] => {
    const token = tokens.get(tokenId);
    if (!token) return [];
    const piece = { token, x: at ? at.x - token.width / 2 : token.x, y: at ? at.y - token.height / 2 : token.y };
    return [{ piece, at: at ?? tokenCenter(token), size: Math.max(1, token.width, token.height), result, ...(down && { down: true }) }];
  });
  return {
    draft, scene, marks, areas: (draft.areas ?? []).slice(0, maxMomentAreas),
    ...(sourceToken && { source: { piece: { token: sourceToken, x: sourceToken.x, y: sourceToken.y }, at: tokenCenter(sourceToken) } }),
  };
}

/** Every viewer gets only the pieces they can already see. A bolt from the dark lands without showing who loosed it. */
export function momentForViewer(store: StateStore, frozen: FrozenMoment, cache = createTokenVisibilityCache()): (userId: string) => MapMoment | undefined {
  const { draft, scene, source } = frozen;
  const { campaignId, kind, look } = draft;
  return (userId) => {
    if ((draft.viewers && !draft.viewers(userId)) || !canReadSceneRecord(store, userId, scene)) return;
    // Judge the spot in the animation. A step out of the dark must not show where it began.
    const sees = ({ token, x, y }: FrozenPiece) => isTokenVisibleToUser(store, userId, campaignId, { ...token, x, y }, undefined, cache);
    const marks = frozen.marks.filter(({ piece }) => sees(piece)).map(({ piece: _, ...mark }) => mark);
    // An area shows where it is centred, or where a cone or line begins.
    const areas = frozen.areas.filter(({ shape, points }) => isScenePositionVisibleToUser(store, userId, scene,
      shape === "polygon" ? middle(points) : points[0]!, cache));
    const from = source && sees(source.piece) ? source.at : undefined;
    if (!marks.length && !areas.length && !(kind === "fizzle" && from)) return;
    return { kind, look, sceneId: scene.id, marks, ...(from && { from }), ...(areas.length > 0 && { areas }) };
  };
}

function middle(points: readonly VisionPoint[]): VisionPoint {
  return {
    x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
    y: points.reduce((sum, { y }) => sum + y, 0) / points.length,
  };
}

export function deliverMoment(hub: RealtimeHub, store: StateStore, frozen: FrozenMoment, authorized: (client: RealtimeClient) => boolean) {
  const { campaignId } = frozen.draft;
  const project = momentForViewer(store, frozen);
  const id = createId("fx");
  const bodies = new Map<string, string | undefined>();
  for (const seat of hub.clientsMatching({ campaignId })) {
    if (!seat.userId || !authorized(seat)) continue;
    if (!bodies.has(seat.userId)) {
      const moment = project(seat.userId);
      bodies.set(seat.userId, moment && JSON.stringify({ channel: "table.moment", campaignId, id, moment } satisfies LiveMapMoment));
    }
    const body = bodies.get(seat.userId);
    if (body) hub.deliver(seat, body);
  }
}

/** A hidden roll keeps its animation between the person who rolled and the GMs. */
export function momentViewers(store: StateStore, campaignId: string, authorId: string, visibility: string | undefined) {
  return visibility === undefined || visibility === "public" ? undefined
    : (userId: string) => userId === authorId || canCampaign(store, userId, campaignId, "combat.manage");
}

/** Find the pieces a character sheet stands for. A tracked fight and the live map win over older copies. */
function piecesFor({ state }: Pick<StateStore, "state">, campaignId: string, actorId: string, hint?: string) {
  const scenes = new Map(state.scenes.filter((row) => row.campaignId === campaignId).map((row) => [row.id, row]));
  const fighting = new Set(state.combats.filter((row) => row.active && row.campaignId === campaignId)
    .flatMap((row) => row.combatants.map(({ tokenId }) => tokenId)));
  const rank = (token: Token) => (token.id === hint ? 4 : 0) + (scenes.get(token.sceneId)?.active ? 2 : 0) + (fighting.has(token.id) ? 1 : 0);
  return state.tokens.filter((token) => token.actorId === actorId && token.layer !== "map" && scenes.has(token.sceneId))
    .sort((a, b) => rank(b) - rank(a));
}

type MomentEffect = { type: string; targetActorId: string; before?: unknown; after?: unknown; damageType?: string; damageTypes?: string[] };
type Resolution = Pick<RulesActionResolutionResult, "action"> & { effects: readonly MomentEffect[] };

export interface ActionMomentInput {
  campaignId: string;
  source: Pick<Actor, "id">;
  targetActorIds: readonly string[];
  resolution: Resolution;
  item?: Pick<Item, "type" | "data">;
  sourceTokenId?: string;
  targetTokenId?: string;
  viewers?: MomentDraft["viewers"];
}

const schoolLooks: Record<string, MomentLook> = { necromancy: "necrotic", abjuration: "radiant", enchantment: "psychic", divination: "radiant" };

/** Read the animation out of the finished rules result. An ability check or a save has none. */
export function actionMoment(store: Pick<StateStore, "state">, input: ActionMomentInput): MomentDraft | undefined {
  const { campaignId, source, resolution, item } = input;
  const { metadata } = resolution.action;
  const spell = item?.type === "spell";
  const outcomes = metadata.effectKind === "attack" && Array.isArray(metadata.criticalOutcomes) ? metadata.criticalOutcomes.filter(isRecord) : [];
  const harmed = resolution.effects.filter((row) => row.type === "damage");
  const healed = resolution.effects.filter((row) => row.type === "healing");
  const results = new Map<string, Pick<MomentTarget, "result" | "down">>();
  for (const row of outcomes) {
    if (typeof row.targetActorId !== "string" || !input.targetActorIds.includes(row.targetActorId)) continue;
    results.set(row.targetActorId, { result: row.outcome === "miss" ? "miss" : row.finalCritical === true || row.outcome === "critical-hit" && row.criticalNegated !== true ? "critical" : "hit" });
  }
  for (const { targetActorId, before, after } of harmed) {
    const down = typeof before === "number" && typeof after === "number" && before > 0 && after <= 0;
    const result = results.get(targetActorId)?.result;
    results.set(targetActorId, { result: result === "critical" ? result : "hit", ...(down && { down }) });
  }
  for (const { targetActorId } of healed) if (!results.has(targetActorId)) results.set(targetActorId, { result: "heal" });
  if (!outcomes.length) {
    for (const { type, targetActorId } of resolution.effects) if (type === "condition" && !results.has(targetActorId)) results.set(targetActorId, { result: "touch" });
    // Only a real casting glows. A plain damage or save roll with no target stays off the map.
    if (spell && !results.size && !["follow-up", "on-hit"].includes(String(metadata.activation))) {
      for (const id of input.targetActorIds.length ? input.targetActorIds : [source.id]) results.set(id, { result: "touch" });
    }
  }
  if (!results.size) return;

  const sourceToken = piecesFor(store, campaignId, source.id, input.sourceTokenId)[0];
  const sceneId = sourceToken?.sceneId ?? piecesFor(store, campaignId, [...results.keys()][0]!, input.targetTokenId)[0]?.sceneId;
  const scene = store.state.scenes.find((row) => row.id === sceneId);
  if (!scene) return;
  const targets = [...results].flatMap(([actorId, row]): MomentTarget[] => {
    const token = piecesFor(store, campaignId, actorId, input.targetTokenId).find((piece) => piece.sceneId === scene.id);
    return token ? [{ tokenId: token.id, ...row }] : [];
  });
  if (!targets.length) return;
  const school = typeof item?.data.school === "string" ? item.data.school.toLowerCase() : "";
  const damageType = harmed[0]?.damageType ?? harmed[0]?.damageTypes?.[0] ?? metadata.damageType;
  const healing = !harmed.length && !outcomes.length && healed.length > 0;
  const look = healing ? "life" : damageLook(damageType, spell ? schoolLooks[school] ?? "arcane" : "steel");
  const attacking = outcomes.length > 0;
  return {
    campaignId, sceneId: scene.id, look, targets, viewers: input.viewers,
    ...(sourceToken && { sourceTokenId: sourceToken.id }),
    kind: healing ? "glow" : attacking || (harmed.length > 0 && spell && metadata.activation !== "on-hit")
      ? attackKind(store, scene, sourceToken, targets, spell || metadata.attackType === "spell") : "glow",
  };
}

function attackKind({ state }: Pick<StateStore, "state">, scene: Scene, source: Token | undefined, targets: MomentTarget[], spell: boolean): MomentKind {
  if (spell) return "bolt";
  const target = state.tokens.find((row) => row.id === targets[0]!.tokenId);
  if (!source || !target) return "swing";
  // A reach weapon still swings at ten feet.
  const feet = scene.gridType === "gridless"
    ? Math.hypot(source.x - target.x, source.y - target.y) / sceneGridSize(scene) * FEET_PER_CELL
    : weaponDistance(scene, source, target);
  return feet > 10 ? "shot" : "swing";
}

export interface Footprint { templateShape: AreaSpellProfile["shape"] | "polygon"; points: VisionPoint[]; radius: number; polygon?: VisionPoint[] }

export function momentAreas(footprints: readonly Footprint[]): MomentArea[] {
  return footprints.flatMap(({ templateShape, points, radius, polygon }): MomentArea[] => polygon ? [{ shape: "polygon", points: polygon, radius }]
    : templateShape === "circle" || templateShape === "cone" || templateShape === "line" ? [{ shape: templateShape, points, radius }] : []);
}

export function areaMoment(input: {
  campaignId: string; sceneId: string; casterTokenId?: string; profile: Pick<AreaSpellProfile, "id" | "damageType" | "shape" | "range">;
  targets: readonly { actorId: string; tokenId: string }[]; result: AreaSpellResult; footprints?: readonly Footprint[];
}): MomentDraft | undefined {
  const { campaignId, sceneId, casterTokenId, profile, result } = input;
  const look = spellLook(profile.id, profile.damageType);
  const base = { campaignId, sceneId, look, ...(casterTokenId && { sourceTokenId: casterTokenId }) };
  if (result.countered) return casterTokenId ? { ...base, kind: "fizzle", targets: [] } : undefined;
  const token = new Map(input.targets.map((row) => [row.actorId, row.tokenId]));
  const down = new Set(result.impacts.filter((row) => row.hpBefore > 0 && row.hpAfter <= 0).map((row) => row.actorId));
  const strikes = result.strikes?.filter((row) => row.outcome !== "skipped");
  const landed = (outcome: string): MomentResult => outcome === "critical-hit" ? "critical" : outcome === "hit" || outcome === "immune" ? "hit" : "miss";
  const rows = strikes ? strikes.map(({ actorId, outcome }) => ({ actorId, result: landed(outcome) }))
    : result.impacts.map(({ actorId }) => ({ actorId, result: "hit" as const }));
  const targets = rows.flatMap(({ actorId, result }): MomentTarget[] => {
    const tokenId = token.get(actorId);
    return tokenId ? [{ tokenId, result, ...(down.has(actorId) && { down: true }) }] : [];
  });
  const areas = momentAreas(input.footprints ?? []);
  return { ...base, targets, kind: areas.length ? "burst" : "bolt", ...(areas.length > 0 && { areas }) };
}

/** The caster is gone from one square and there in the other. */
export function stepMoment(scene: Scene, caster: Token, to: VisionPoint, spellId: string): MomentDraft {
  return { campaignId: scene.campaignId, sceneId: scene.id, kind: "step", look: spellLook(spellId), sourceTokenId: caster.id,
    targets: [{ tokenId: caster.id, result: "touch", at: to }] };
}

export function arrivalMoment(scene: Scene, piece: Token, caster: Token, spellId: string): MomentDraft {
  return { campaignId: scene.campaignId, sceneId: scene.id, kind: "arrive", look: spellLook(spellId), sourceTokenId: caster.id,
    targets: [{ tokenId: piece.id, result: "touch" }] };
}

/** Someone makes camp where their piece stands. Both kinds of rest look the same. */
export function restMoment(store: Pick<StateStore, "state">, actor: Pick<Actor, "id" | "campaignId">): MomentDraft | undefined {
  const token = piecesFor(store, actor.campaignId, actor.id)[0];
  return token && { campaignId: actor.campaignId, sceneId: token.sceneId, kind: "rest", look: "fire", targets: [{ tokenId: token.id, result: "touch" }] };
}

/** A lingering area bites whoever walked in or stayed. The area itself is already on the map. */
export function zoneMoment(
  zone: Pick<StoredCombatZone, "campaignId" | "sceneId" | "damageType" | "spell">, hits: readonly { actorId: string; tokenId: string }[], result: AreaSpellResult,
): MomentDraft {
  return {
    campaignId: zone.campaignId, sceneId: zone.sceneId, kind: "glow", look: spellLook(zone.spell?.id, zone.damageType),
    targets: result.impacts.flatMap(({ actorId, hpBefore, hpAfter }): MomentTarget[] => {
      const hit = hits.find((row) => row.actorId === actorId);
      return hit ? [{ tokenId: hit.tokenId, result: "hit", ...(hpBefore > 0 && hpAfter <= 0 && { down: true }) }] : [];
    }),
  };
}
