import { gridStepCount, gridCellAt, sceneGridSize } from "./scene-grid.js";
import { FEET_PER_CELL } from "./tactical.js";
import { movementAdjacent, movementOpponents, movementRange, movementReactions, type MovementRoute } from "./movement-planner.js";
import type { MovementVision } from "./movement-geometry.js";
import type { Scene, Token, TokenMovementPlan, VisionPoint } from "./types.js";
import { tokenCenter } from "./vision.js";
import { weaponCover, weaponDistance, type WeaponRange } from "./weapon-map.js";

export interface ApproachOptions {
  /** Feet left this turn, before any Dash. */
  budget: number;
  dash?: boolean;
  /** Pieces this seat can see. They block a landing square and may react. */
  tokens: readonly Token[];
  /** Leave out only for a seat entitled to the whole map. */
  vision?: MovementVision;
  /** Fallen creatures neither react nor spoil a shot. */
  down?: ReadonlySet<string>;
  /** Ground nobody would choose to stop on: deep water, a chasm. */
  hazard?(token: Token): boolean;
}

export interface ApproachStep {
  /** The top-left corner to move the piece to. */
  position: VisionPoint;
  route: MovementRoute;
  plan: TokenMovementPlan;
  reactions: Token[];
}

export interface AttackApproach {
  range: WeaponRange;
  distanceFt: number;
  coverBonus: number;
  longRange: boolean;
  /** A foe within 5 feet spoils a ranged attack. */
  crowded: boolean;
  /** Missing when the attack already works from here. */
  move?: ApproachStep;
}

const round = (value: number) => Math.round(value * 100) / 100;

function overlaps(a: Token, b: Token) {
  return a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
}

function standingAt(token: Token, center: VisionPoint): Token {
  return { ...token, x: center.x - token.width / 2, y: center.y - token.height / 2 };
}

function blocked(scene: Scene, mover: Token, tokens: readonly Token[]) {
  const others = tokens.filter((row) => row.id !== mover.id && row.sceneId === scene.id && (row.layer ?? "player") === "player");
  return (spot: Token) => others.some((row) => overlaps(spot, row));
}

function field(scene: Scene, mover: Token, options: ApproachOptions, avoidReactions: boolean) {
  if (!(options.budget >= .01)) return;
  const settings = { budget: options.budget, dash: Boolean(options.dash), via: [], ...(avoidReactions && { avoidReactions }) };
  const range = movementRange(scene, mover, settings, options.vision, avoidReactions ? options.tokens : undefined);
  return range.issue ? undefined : { range, settings };
}

function step(scene: Scene, mover: Token, options: ApproachOptions, area: NonNullable<ReturnType<typeof field>>, center: VisionPoint): ApproachStep | undefined {
  const route = area.range.routeTo(center);
  if (!route) return;
  const end = route.points.at(-1)!;
  const reactions = movementReactions(scene, mover, route.points, options.tokens);
  return {
    route, reactions, position: { x: end.x - mover.width / 2, y: end.y - mover.height / 2 },
    plan: { ...area.settings, cost: route.cost, route: route.points, ...(reactions.length > 0 && { reviewedReactions: reactions.map((row) => row.id) }) },
  };
}

/** How an attack looks from one spot, or undefined when it can't be made. */
function shot(scene: Scene, source: Token, target: Token, ranges: readonly WeaponRange[], foes: readonly Token[]) {
  const distanceFt = weaponDistance(scene, source, target);
  const inReach = ranges.filter((row) => distanceFt <= row.maximum);
  if (!inReach.length) return;
  const crowded = foes.some((foe) => weaponDistance(scene, source, foe) <= 5);
  const best = inReach.map((range) => ({
    range, longRange: distanceFt > range.normal, crowded: range.mode !== "melee" && crowded,
  })).sort((a, b) => Number(a.longRange) + Number(a.crowded) - Number(b.longRange) - Number(b.crowded))[0]!;
  return { ...best, distanceFt };
}

const maxCoverChecks = 48;

/** The shortest sensible move that makes this attack possible, preferring a
 * clear shot, dry ground and not walking out of somebody's reach. The host
 * repeats every check when the move and the attack are actually made. */
export function attackApproach(
  scene: Scene, source: Token, target: Token, ranges: readonly WeaponRange[], options: ApproachOptions,
): AttackApproach | undefined {
  if (scene.gridType === "gridless" || !ranges.length || source.id === target.id) return;
  const down = options.down ?? new Set<string>();
  const foes = movementOpponents(scene, source, options.tokens).filter((row) => !down.has(row.id));
  const taken = blocked(scene, source, options.tokens);

  function judge(spot: Token, cost: number) {
    const aim = shot(scene, spot, target, ranges, foes);
    if (!aim) return;
    return { spot, cost, aim, score: cost + (aim.longRange ? 40 : 0) + (aim.crowded ? 30 : 0) + (options.hazard?.(spot) ? 200 : 0) };
  }
  type Candidate = NonNullable<ReturnType<typeof judge>>;
  let checks = 0;
  /** Walls make cover expensive to measure, so look at the best few first. */
  function choose(candidates: Candidate[]) {
    let best: (Candidate & { coverBonus: number; total: number }) | undefined;
    for (const row of candidates.sort((a, b) => a.score - b.score)) {
      if ((best && row.score >= best.total) || checks++ >= maxCoverChecks) break;
      const cover = weaponCover(scene, row.spot, target);
      if (cover.onWall || cover.level === "total") continue;
      const total = row.score + cover.bonus * 3;
      if (!best || total < best.total) best = { ...row, coverBonus: cover.bonus, total };
    }
    return best;
  }

  const here = judge(source, 0);
  const now = here && choose([{ ...here, score: here.score - (options.hazard?.(source) ? 200 : 0) }]);
  const result = (row: NonNullable<typeof now>, move?: ApproachStep): AttackApproach => ({
    range: row.aim.range, distanceFt: row.aim.distanceFt, coverBonus: row.coverBonus,
    longRange: row.aim.longRange, crowded: row.aim.crowded, ...(move && { move }),
  });
  // Good enough from here: nobody wants to be walked across the map for a tidier shot.
  if (now && !now.aim.longRange && !now.aim.crowded) return result(now);

  const threatened = foes.some((foe) => movementAdjacent(scene, tokenCenter(source), foe));
  for (const careful of threatened ? [true, false] : [false]) {
    const area = field(scene, source, options, careful);
    if (!area) continue;
    const found = choose(area.range.reachable.flatMap(({ center, cost }) => {
      const spot = standingAt(source, center);
      const row = taken(spot) ? undefined : judge(spot, cost);
      return row && (!now || row.score < now.total) ? [row] : [];
    }));
    const move = found && step(scene, source, options, area, tokenCenter(found.spot));
    if (found && move) return result(found, move);
    if (now) break;
  }
  return now && result(now);
}

/** Walk as far as possible toward somebody who can't be attacked this turn.
 * Follows the way round a wall rather than pressing up against it. */
export function closeDistance(scene: Scene, source: Token, target: Token, options: ApproachOptions, farthest = 300): ApproachStep | undefined {
  if (scene.gridType === "gridless") return;
  const taken = blocked(scene, source, options.tokens);
  const open = (center: VisionPoint) => {
    const spot = standingAt(source, center);
    return !taken(spot) && !options.hazard?.(spot) ? spot : undefined;
  };
  const start = weaponDistance(scene, source, target);
  const whole = field(scene, source, { ...options, budget: farthest, dash: false }, false);
  const beside = whole?.range.reachable.filter(({ center }) => weaponDistance(scene, standingAt(source, center), target) <= FEET_PER_CELL)
    .sort((a, b) => a.cost - b.cost)[0];
  const trail = (beside && whole!.range.routeTo(beside.center)?.points) ?? [];
  return unprovoked(scene, source, options, (area) => {
    for (const point of [...trail].reverse()) {
      const next = open(point) && step(scene, source, options, area, point);
      if (next) return next;
    }
    const nearest = area.range.reachable.flatMap(({ center, cost }) => {
      const spot = open(center);
      const left = spot ? weaponDistance(scene, spot, target) : Infinity;
      return left < start ? [{ center, cost, left }] : [];
    }).sort((a, b) => a.left - b.left || a.cost - b.cost)[0];
    return nearest && step(scene, source, options, area, nearest.center);
  });
}

/** Take the direct way when nobody standing can swing at it, and the careful
 * way otherwise. Somebody who is down never counts. */
function unprovoked(scene: Scene, source: Token, options: ApproachOptions, plan: (area: NonNullable<ReturnType<typeof field>>) => ApproachStep | undefined) {
  const direct = field(scene, source, options, false);
  const free = direct && plan(direct);
  if (free?.reactions.every((row) => options.down?.has(row.id))) return free;
  const careful = field(scene, source, options, true);
  return (careful && plan(careful)) ?? free;
}

/** Get away from everyone hostile, without wandering into a hazard. */
export function fallBack(scene: Scene, source: Token, foes: readonly Token[], options: ApproachOptions): ApproachStep | undefined {
  if (scene.gridType === "gridless" || !foes.length) return;
  const taken = blocked(scene, source, options.tokens);
  const gap = (spot: Token) => Math.min(...foes.map((foe) => weaponDistance(scene, spot, foe)));
  const now = gap(source);
  return unprovoked(scene, source, options, (area) => {
    const farthest = area.range.reachable.flatMap(({ center, cost }) => {
      const spot = standingAt(source, center);
      const away = taken(spot) || options.hazard?.(spot) ? 0 : gap(spot);
      return away > now ? [{ center, cost, away }] : [];
    }).sort((a, b) => b.away - a.away || a.cost - b.cost)[0];
    return farthest && step(scene, source, options, area, farthest.center);
  });
}

/** Feet between two spots as the grid counts them, for a piece simply dragged. */
export function gridTravel(scene: Scene, token: Token, to: VisionPoint): number {
  if (scene.gridType === "gridless") return 0;
  const from = tokenCenter(token), end = { x: to.x + token.width / 2, y: to.y + token.height / 2 };
  if (scene.gridType === "square") {
    return round(Math.max(Math.abs(from.x - end.x), Math.abs(from.y - end.y)) / sceneGridSize(scene) * FEET_PER_CELL);
  }
  return gridStepCount(scene, gridCellAt(scene, from), gridCellAt(scene, end)) * FEET_PER_CELL;
}
