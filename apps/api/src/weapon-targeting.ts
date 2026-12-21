import type { DndWeaponTargetingInput } from "@open-tabletop/api-contracts";
import {
  checkFire, describeWeaponPath, monsterAttackRanges, tokenCenter, weaponCover, weaponDistance, weaponRanges,
  type Actor, type CombatAction, type Item, type Scene, type Token,
} from "@open-tabletop/core";
import {
  dnd5eSrdActorConditions, dnd5eSrdMonsterActionRolls, type Dnd5eSrdWeaponTargeting, type QuickRoll, type RulesActionResolutionResult,
} from "@open-tabletop/system-sdk";
import { actorItems, canReadSceneRecord } from "./campaign-record-access.js";
import type { CreatureSight } from "./creature-sight.js";
import { isRecord } from "./route-input.js";
import { mayProposeRuleAction, rulesReviewSeat, type RulesTokenVisibility } from "./rules-review-seat.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

export type SightForRequest = () => { sight: CreatureSight; visible: RulesTokenVisibility };

interface Review {
  store: StateStore;
  userId: string;
  actor: Actor;
  items: Item[];
  roll: Pick<QuickRoll, "id">;
  targets: Actor[];
  input?: DndWeaponTargetingInput;
  sightForRequest: SightForRequest;
}

interface Binding {
  from: string;
  to: string;
  mode: NonNullable<DndWeaponTargetingInput["mode"]>;
  ruling?: DndWeaponTargetingInput["ruling"];
  revision: string;
}

interface Result {
  target?: Dnd5eSrdWeaponTargeting;
  summary?: string;
  revision?: string;
  binding?: Binding;
  error?: string;
  status?: 400 | 403 | 409;
}

export function canThreaten(actor: Actor) {
  return isRecord(actor.data.hp) && typeof actor.data.hp.current === "number" && actor.data.hp.current > 0 &&
    !["dead", "defeated", "unconscious"].includes(String(actor.data.lifeState)) &&
    !dnd5eSrdActorConditions(actor).some(row => ["dead", "unconscious", "incapacitated", "stunned", "paralyzed", "petrified"].includes(row.id));
}

/** A creature does not share its owner's, its party's or the GM's eyes.
 * Directional sight barriers matter even on maps without active fog. */
function sees(scene: Scene, observer: Token, subject: Token, sight: CreatureSight) {
  return sight(scene, observer, subject).visible &&
    !!checkFire(scene, tokenCenter(observer), [subject]).lines.get(subject.id)?.sight;
}

export function weaponSight(scene: Scene, source: Token, target: Token, sight: CreatureSight, sightLine: boolean) {
  return {
    sourceCanSeeTarget: sightLine && sight(scene, source, target).visible,
    targetCanSeeSource: sees(scene, target, source, sight),
  };
}

/** Only disclosed opposing creatures can contribute a nearby threat.
 * The GM can adjudicate hidden foes without giving players a detector. */
export function rangedAttackThreatened(store: StateStore, userId: string, scene: Scene, source: Token, checks: ReturnType<SightForRequest>) {
  if (source.disposition === "neutral") return false;
  const actors = new Map(store.state.actors.filter(row => row.campaignId === scene.campaignId).map(row => [row.id, row]));
  const combat = store.state.combats.find(row => row.active && row.campaignId === scene.campaignId);
  const defeated = new Set(combat?.combatants.filter(row => row.defeated).map(row => row.tokenId));
  return store.state.tokens.some(foe => {
    if (foe.sceneId !== scene.id || foe.layer === "map" || !foe.actorId || foe.actorId === source.actorId || defeated.has(foe.id) ||
        foe.disposition === "neutral" || foe.disposition === source.disposition || weaponDistance(scene, source, foe) > 5) return false;
    const actor = actors.get(foe.actorId);
    return actor && actor.systemId === "dnd-5e-srd" && canThreaten(actor) &&
      checks.visible(store, userId, scene.campaignId, foe) && sees(scene, foe, source, checks.sight);
  });
}

const stale = "The attack, map or participants changed. Review the weapon attack again.";
const unavailable = "Choose an attacker and target you can see on the same map.";
const tokenBinding = (token: Token) => hashStableJson([token.sceneId, token.id, token.createdAt]);
const idKeys = ["sceneId", "sourceTokenId", "targetTokenId"];
const revisions = ["expectedSceneUpdatedAt", "expectedSourceUpdatedAt", "expectedTargetUpdatedAt"];
const fields = new Set([...idKeys, ...revisions, "mode", "ruling"]);
const isMode = (value: unknown) => value === "melee" || value === "ranged" || value === "thrown";
const validRuling = (value: unknown) =>
  value === undefined || value === "normal" || value === "advantage" || value === "disadvantage";

function validRequest(value: unknown): value is DndWeaponTargetingInput {
  return isRecord(value) && Object.keys(value).every(key => fields.has(key)) &&
    idKeys.every(key => typeof value[key] === "string" && value[key].length <= 256 && !!value[key].trim()) &&
    revisions.every(key => typeof value[key] === "string" && value[key].length <= 40 &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(value[key]) && Number.isFinite(Date.parse(value[key]))) &&
    (value.mode === undefined || isMode(value.mode)) && validRuling(value.ruling);
}

/** This is opt-in. It never invents a source token when a sheet appears
 * twice, reads a map for an untargeted roll, or accepts a client AC. */
export function resolveWeaponTargeting({ store, userId, actor, items, roll, targets, input, sightForRequest }: Review): Result {
  if (input === undefined) return {};
  if (!validRequest(input)) return { status: 400, error: "Check the two map pieces, their revisions and the weapon mode." };
  const { campaignId } = actor;
  const seat = rulesReviewSeat(store, campaignId, userId);
  if (!seat || !mayProposeRuleAction(store, seat, actor)) return { status: 403, error: "The acting character must be yours to play." };
  if (input.ruling && seat.role === "player") return { status: 403, error: "Only the GM can override map checks." };
  const victim = targets[0];
  if (!victim || targets.length !== 1 || victim.id === actor.id || victim.campaignId !== campaignId ||
      victim.systemId !== "dnd-5e-srd") return { status: 400, error: "Select one other D&D character for a map attack." };
  const weapon = items.find(row => row.actorId === actor.id && row.campaignId === campaignId &&
    row.type !== "spell" && roll.id === "item-" + row.id + "-attack");
  // Re-read the same stat block for the initial roll and pending GM review.
  // Never pick one of several similarly named attacks by guessing.
  const monster = roll.id.startsWith("monster-") ? dnd5eSrdMonsterActionRolls(actor)
    .filter(row => row.id === roll.id && row.metadata?.attackType === "monster") : [];
  if (!weapon && monster.length !== 1) return { status: 400, error: "Choose a single weapon or monster attack from this sheet." };
  const ranges = weapon ? weaponRanges(weapon) : monsterAttackRanges(monster[0]?.metadata?.range);
  const range = input.mode ? ranges.find(row => row.mode === input.mode) : ranges[0];
  if (!range) return { status: 400, error: "Check the weapon’s reach, range and attack type." };

  const scene = store.state.scenes.find(row => row.campaignId === campaignId && row.id === input.sceneId);
  if (!scene || !canReadSceneRecord(store, userId, scene)) return { status: 403, error: unavailable };
  const piece = (actorId: string, id: string) => store.state.tokens.find(row =>
    row.sceneId === scene.id && row.layer !== "map" && row.id === id && row.actorId === actorId);
  const source = piece(actor.id, input.sourceTokenId), target = piece(victim.id, input.targetTokenId);
  const checks = sightForRequest();
  if (!source || !target || !checks.visible(store, userId, campaignId, source) || !checks.visible(store, userId, campaignId, target)) {
    return { status: 403, error: unavailable };
  }
  if (scene.updatedAt !== input.expectedSceneUpdatedAt || source.updatedAt !== input.expectedSourceUpdatedAt ||
      target.updatedAt !== input.expectedTargetUpdatedAt) return { status: 409, error: stale };
  if (scene.gridType === "gridless") return { status: 400, error: "Choose a calibrated grid to measure weapon range." };

  const cover = weaponCover(scene, source, target);
  const distanceFt = weaponDistance(scene, source, target);
  if (!input.ruling) {
    if (distanceFt > range.maximum) return { status: 400, error: range.mode === "melee"
      ? "Beyond this weapon’s " + range.maximum + " ft reach. Move closer or ask the GM."
      : "Beyond maximum range of " + range.maximum + " ft. Move closer or ask the GM." };
    if (cover.onWall) return { status: 400, error: "The attacker is on a wall. Move to one side or ask the GM." };
    if (cover.level === "total") return { status: 400, error: "Total cover blocks this attack. Change position or ask the GM." };
  }
  const facts: Dnd5eSrdWeaponTargeting = {
    distanceFt, coverBonus: input.ruling ? 0 : cover.bonus,
    ...weaponSight(scene, source, target, checks.sight, cover.lineOfSight),
    longRange: distanceFt > range.normal,
    threatened: range.mode !== "melee" && rangedAttackThreatened(store, userId, scene, source, checks),
    ...(input.ruling && { ruling: input.ruling }),
  };
  const summary = input.ruling ? "GM override · " + input.ruling + " roll. Ignore range and cover. Keep numeric bonuses and active effects." :
    describeWeaponPath(range, distanceFt, cover) + (facts.longRange ? " · long range" : "") +
      (facts.threatened ? " · close combat" : "");
  const revision = hashStableJson({
    seat: [seat.id, seat.updatedAt], roll: roll.id, scene: [scene.id, scene.updatedAt],
    pieces: [source, target].map(row => [row.id, row.updatedAt]), mode: range.mode, facts,
    actors: [actor, victim].map(row => [row.id, row.updatedAt]),
    inventory: [...items, ...actorItems(store, victim)].map(row => [row.id, row.updatedAt]).sort(),
  });
  const binding = { from: tokenBinding(source), to: tokenBinding(target), mode: range.mode, revision, ...(input.ruling && { ruling: input.ruling }) };
  return { target: facts, revision, summary, binding };
}

export function describeWeaponTargeting(resolution: RulesActionResolutionResult, targeting: Result) {
  if (!targeting.summary || !targeting.binding) return;
  resolution.warnings.push(targeting.summary);
  resolution.action.metadata.weaponPath = targeting.binding;
  resolution.action.metadata.weaponMapSummary = targeting.summary;
}

/** Pending GM actions may outlive a replay cache entry. Rebuild the same
 * player-side check using opaque piece references and current permissions.
 * The public combat record never needs token IDs, hidden rays or actor AC. */
export function pendingWeaponTargetConflict(store: StateStore, action: CombatAction, sightForRequest: SightForRequest) {
  const resolution = action.resolution;
  if (!isRecord(resolution) || !isRecord(resolution.action) || !isRecord(resolution.action.metadata)) return;
  const saved = resolution.action.metadata.weaponPath;
  if (saved === undefined) return;
  if (!isRecord(saved) || !isMode(saved.mode) || !validRuling(saved.ruling)) return stale;
  const find = (id?: string) => store.state.actors.find(row => row.campaignId === action.campaignId && row.id === id);
  const actor = find(action.actorId), victim = find(action.targetActorIds[0]);
  if (!actor || !victim || action.targetActorIds.length !== 1) return stale;
  const source = store.state.tokens.find(row => row.actorId === actor.id && tokenBinding(row) === saved.from);
  const target = store.state.tokens.find(row => row.actorId === victim.id && tokenBinding(row) === saved.to);
  const scene = store.state.scenes.find(row => row.campaignId === action.campaignId && row.id === source?.sceneId);
  if (!source || !target || !scene) return stale;
  const current = resolveWeaponTargeting({
    store, userId: action.requestedByUserId, actor, items: actorItems(store, actor), roll: { id: action.rollId }, targets: [victim], sightForRequest,
    input: {
      sceneId: scene.id, sourceTokenId: source.id, targetTokenId: target.id, mode: saved.mode, ruling: saved.ruling,
      expectedSceneUpdatedAt: scene.updatedAt, expectedSourceUpdatedAt: source.updatedAt, expectedTargetUpdatedAt: target.updatedAt,
    },
  });
  if (current.error || !current.revision || current.revision !== saved.revision) return stale;
}
