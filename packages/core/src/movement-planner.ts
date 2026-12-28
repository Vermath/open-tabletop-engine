import { movementGeometry, MovementComplexityLimit, type MovementVision } from "./movement-geometry.js";
import { FEET_PER_CELL, tokenElevation } from "./tactical.js";
import { gridCellAt, gridCellCenter, gridNeighbors, gridPathLength, isHexGrid, isProjectedGrid, sceneGridOrigin, sceneGridSize, type GridCell } from "./scene-grid.js";
import type { Scene, Token, TokenMovementPlan, VisionPoint } from "./types.js";

const EPSILON = 1e-8;
const REACH_CELLS = 1.5;
// A 180 ft allowance on an open grid reaches 73 × 73 cells.
const MAX_CELLS = 5400;
export const MAX_MOVEMENT_STOPS = 6;
export const MAX_MOVEMENT_POINTS = 256;
export const MAX_MOVEMENT_REACTIONS = 100;
export function maxMovementBudget(scene: Pick<Scene, "gridType">) {
  return scene.gridType === "gridless" ? 10_000 : 300;
}

export type MovementGrid = Pick<Scene, "gridType" | "gridSize" | "gridOrigin">;
export interface MovementCell {
  center: VisionPoint;
  cost: number;
  difficult: boolean;
}
interface SearchNode extends MovementCell {
  cell: GridCell;
  previous?: SearchNode;
  difficultDistance: number;
  /** Drawn length in pixels. Breaks ties between equally cheap routes. */
  length: number;
  depth: number;
}
export interface MovementRoute {
  points: VisionPoint[];
  cost: number;
  distance: number;
  difficultDistance: number;
}
export interface MovementRange {
  grid: MovementGrid;
  reachable: MovementCell[];
  allowance: number;
  prefix: MovementRoute;
  issue?: string;
  routeTo(point: VisionPoint): MovementRoute | undefined;
}

function same(a: VisionPoint, b: VisionPoint) {
  return Math.abs(a.x - b.x) < EPSILON && Math.abs(a.y - b.y) < EPSILON;
}

function rounded(value: number) {
  return Math.round(value * 100) / 100;
}

function route(node: SearchNode): MovementRoute {
  const points: VisionPoint[] = [];
  for (let cursor: SearchNode | undefined = node; cursor; cursor = cursor.previous) points.push(cursor.center);
  return {
    points: points.reverse(),
    cost: rounded(node.cost),
    distance: rounded(node.cost - node.difficultDistance),
    difficultDistance: rounded(node.difficultDistance),
  };
}

/** Diagonals cost the same as straight steps, so many routes tie. Prefer the
 * shortest drawn one instead of zigzagging. */
function better(a: Pick<SearchNode, "cost" | "length">, b: Pick<SearchNode, "cost" | "length">) {
  return a.cost < b.cost - EPSILON || (a.cost <= b.cost + EPSILON && a.length < b.length - EPSILON);
}

/** Small, deterministic priority queue. Full ties retain discovery order. */
function enqueue(queue: SearchNode[], node: SearchNode) {
  let lo = 0;
  let hi = queue.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (better(node, queue[mid]!)) lo = mid + 1;
    else hi = mid;
  }
  queue.splice(lo, 0, node);
}

function neighbors(grid: MovementGrid, cell: GridCell) {
  const steps = gridNeighbors(grid, cell);
  if (!isHexGrid(grid.gridType)) {
    for (const dq of [-1, 1]) for (const dr of [-1, 1]) steps.push({ q: cell.q + dq, r: cell.r + dr });
  }
  return steps;
}

function cellKey(cell: GridCell) {
  return cell.q + "," + cell.r;
}

// Square drag snapping aligns whole-cell footprints by their edges. For
// example, the centre of a 2 × 1 miniature sits halfway along a grid line.
function tokenLattice(scene: Scene, token: Pick<Token, "width" | "height">): MovementGrid {
  const { gridType, gridSize, gridOrigin } = scene;
  if (gridType !== "square") return { gridType, gridSize, gridOrigin };
  const offset = sceneGridOrigin(scene);
  const size = sceneGridSize(scene);
  const shift = (length: number) => {
    const cells = Math.round(length / size);
    return cells > 0 && Math.abs(length - cells * size) <= .01 ? (length - size) / 2 : 0;
  };
  return { gridType, gridSize, gridOrigin: { x: offset.x + shift(token.width), y: offset.y + shift(token.height) } };
}

/** Build a least-cost tree once per allowance or stop. Hover and keyboard
 * previews reuse it. The caller supplies the current seat's sight, or omits
 * vision only when entitled to see the entire map. No token occupancy data is
 * used to infer the presence of hidden pieces. */
export function movementRange(
  scene: Scene,
  token: Pick<Token, "x" | "y" | "width" | "height" | "elevation"> & Partial<Pick<Token, "id" | "disposition">>,
  settings: Pick<TokenMovementPlan, "budget" | "dash" | "via" | "avoidReactions">,
  vision?: MovementVision,
  combatTokens?: readonly Token[],
): MovementRange {
  const { budget, dash, via } = settings;
  const allowance = budget * (dash ? 2 : 1);
  const free = scene.gridType === "gridless";
  const start = { x: token.x + token.width / 2, y: token.y + token.height / 2 };
  const inside = (point: VisionPoint) => point.x >= token.width / 2 && point.x <= scene.width - token.width / 2 &&
    point.y >= token.height / 2 && point.y <= scene.height - token.height / 2;
  // Gridless maps use a local sampling lattice for detours. The start,
  // waypoint and destination always retain their exact pixel positions.
  const spacing = Math.max(2, Math.min(token.width, token.height) / 2, allowance / 28);
  const grid: MovementGrid = free
    ? { gridType: "square", gridSize: spacing, gridOrigin: { x: start.x - spacing / 2, y: start.y - spacing / 2 } }
    : tokenLattice(scene, token);
  let source: SearchNode = {
    center: start, cell: gridCellAt(grid, start), cost: 0, difficult: false, difficultDistance: 0, length: 0, depth: 1,
  };
  const empty = (issue: string): MovementRange => ({ grid, reachable: [], allowance, prefix: route(source), issue, routeTo: () => undefined });
  if (!Number.isFinite(budget) || budget < 0.01 || budget > maxMovementBudget(scene)) return empty("Set a valid movement budget.");
  if (via.length > MAX_MOVEMENT_STOPS) return empty("Remove a waypoint to continue.");
  if (!inside(start) || token.width <= 0 || token.height <= 0) return empty("Place the entire token on the map to plan a move.");
  let opponents: Token[] | undefined;
  if (settings.avoidReactions) {
    if (free || !combatTokens || !token.id || !token.disposition) return empty("Avoiding reactions requires a current combat grid.");
    opponents = movementOpponents(scene, { id: token.id, disposition: token.disposition, elevation: token.elevation }, combatTokens);
  }
  const geometry = movementGeometry(scene, token, vision);
  function extend(previous: SearchNode, center: VisionPoint, cell: GridCell): SearchNode | undefined {
    if (previous.depth >= MAX_MOVEMENT_POINTS || !inside(center)) return;
    const step = geometry.step(previous.center, center);
    if (!step || step.cost <= EPSILON || step.cost + previous.cost > allowance + EPSILON) return;
    return {
      cell, center, previous, depth: previous.depth + 1,
      cost: previous.cost + step.cost,
      length: previous.length + Math.hypot(center.x - previous.center.x, center.y - previous.center.y),
      difficult: step.difficultTerrainDistance > EPSILON,
      difficultDistance: previous.difficultDistance + step.difficultTerrainDistance,
    };
  }

  function search(origin: SearchNode, stop?: VisionPoint) {
    const queue = [origin];
    const discovered = new Map<string, SearchNode>();
    const reached = new Map<string, SearchNode>();
    const stopKey = !free && stop && cellKey(gridCellAt(grid, stop));
    const offCenter = !isProjectedGrid(grid.gridType) && !same(origin.center, gridCellCenter(grid, origin.cell));
    // An off-grid square token may also move to the centre of its own cell.
    const keyOf = (node: SearchNode) => node === origin && offCenter ? "origin" : cellKey(node.cell);
    discovered.set(keyOf(origin), origin);
    while (queue.length) {
      const current = queue.pop()!;
      const key = keyOf(current);
      if (discovered.get(key) !== current) continue;
      if (reached.size >= MAX_CELLS) throw new MovementComplexityLimit();
      reached.set(key, current);
      if (key === stopKey) break;
      if (current.cost + EPSILON >= allowance) continue;
      const steps = neighbors(grid, current.cell);
      if (current === origin && offCenter) steps.push(current.cell);
      // Leaving a threatened cell can provoke. Entering one, or moving
      // within the same foe's reach, is allowed. Count this search against
      // the same work limit as walls, terrain and visibility.
      if (opponents) geometry.spend(opponents.length);
      const adjacent = opponents?.filter((foe) => movementAdjacent(scene, current.center, foe));
      for (const cell of steps) {
        const nextKey = cellKey(cell);
        if (reached.has(nextKey)) continue;
        const previous = discovered.get(nextKey);
        const center = gridCellCenter(grid, cell);
        if (adjacent?.length) {
          geometry.spend(adjacent.length);
          if (adjacent.some((foe) => !movementAdjacent(scene, center, foe))) continue;
        }
        let next = extend(current, center, cell);
        // On a clear gridless map, straight-line motion need not zigzag
        // through lattice samples. Prefer the direct leg whenever affordable.
        if (free && current !== origin && !previous) {
          const direct = extend(origin, center, cell);
          if (direct && (!next || direct.cost <= next.cost + EPSILON)) next = direct;
        }
        if (!next || (previous && !better(next, previous))) continue;
        discovered.set(nextKey, next);
        enqueue(queue, next);
      }
    }

    function destination(point: VisionPoint) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.y < 0 ||
        point.x > scene.width || point.y > scene.height || same(origin.center, point)) return;
      const cell = gridCellAt(grid, point);
      if (!free) {
        const target = reached.get(cellKey(cell));
        return target !== origin ? target : undefined;
      }
      let best = extend(origin, point, cell);
      for (const near of [cell, ...neighbors(grid, cell)]) {
        const previous = reached.get(cellKey(near));
        if (!previous || previous === origin || (best && previous.cost >= best.cost - EPSILON)) continue;
        const candidate = same(previous.center, point) ? previous : extend(previous, point, cell);
        if (candidate && (!best || candidate.cost < best.cost - EPSILON)) best = candidate;
      }
      return best;
    }
    return { reached, destination };
  }

  try {
    if (!geometry.step(start, start)) return empty("Start in clear view, away from a blocking wall.");
    for (const point of via) {
      const next = search(source, point).destination(point);
      if (!next || !same(point, next.center)) return empty("A waypoint is out of reach. Remove it or adjust the budget.");
      source = next;
    }
    const field = search(source);
    // A leg may cross the token's starting point, but ending there is a no-op.
    const selectable = (node: SearchNode) => node !== source && !same(node.center, start);
    return {
      grid,
      reachable: [...field.reached.values()].filter(selectable)
        .map(({ center, cost, difficult }) => ({ center, cost: rounded(cost), difficult })),
      allowance,
      prefix: route(source),
      routeTo(point) {
        geometry.beginPreview();
        try {
          const node = field.destination(point);
          return node && selectable(node) ? route(node) : undefined;
        } catch (error) {
          if (error instanceof MovementComplexityLimit) return;
          throw error;
        }
      },
    };
  } catch (error) {
    if (error instanceof MovementComplexityLimit) return empty("That range is too complex. Try a smaller budget or fewer stops.");
    throw error;
  }
}

/** Consistent with ruler review: 1.5 cells of centre separation, with hex
 * and diamond distances in lattice coordinates. Gridless reach is a ruling. */
export function movementAdjacent(scene: MovementGrid, center: VisionPoint, candidate: Token): boolean {
  if (scene.gridType === "gridless" || scene.gridSize <= 0) return false;
  const other = { x: candidate.x + candidate.width / 2, y: candidate.y + candidate.height / 2 };
  if (isProjectedGrid(scene.gridType)) return gridPathLength(scene, center, other) <= scene.gridSize * REACH_CELLS;
  return Math.max(Math.abs(center.x - other.x), Math.abs(center.y - other.y)) <= scene.gridSize * REACH_CELLS;
}

/** Pass only the tokens visible to the current seat. A planned move retains
 * elevation, so test vertical adjacency once before searching the grid. */
export function movementOpponents(scene: Scene, mover: Pick<Token, "id" | "disposition" | "elevation">, visible: readonly Token[]): Token[] {
  if (mover.disposition === "neutral" || scene.gridType === "gridless") return [];
  const height = tokenElevation(mover);
  return visible.filter((token) => token.id !== mover.id && token.sceneId === scene.id && (token.layer ?? "player") === "player" &&
    token.disposition !== "neutral" && token.disposition !== mover.disposition &&
    Math.abs(height - tokenElevation(token)) <= FEET_PER_CELL * REACH_CELLS);
}

/** Return the first step leaving a horizontally adjacent opponent.
 * Use movementOpponents first for visibility, disposition and height. */
export function firstReactionExit(scene: Scene, points: VisionPoint[], foe: Token): number | undefined {
  if (points.length < 2) return;
  let adjacent = movementAdjacent(scene, points[0]!, foe);
  for (let i = 1; i < points.length; i++) {
    const next = movementAdjacent(scene, points[i]!, foe);
    if (adjacent && !next) return i;
    adjacent = next;
  }
}

/** The table decides whether a reaction is available and whether to spend it. */
export function movementReactions(scene: Scene, mover: Token, points: VisionPoint[], visible: readonly Token[]): Token[] {
  return movementOpponents(scene, mover, visible).filter((token) => firstReactionExit(scene, points, token) !== undefined);
}
