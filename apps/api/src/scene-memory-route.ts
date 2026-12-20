import { exceedsSceneVisionBudget, type Scene, type Token, type VisionPoint } from "@open-tabletop/core";
import type { PreparedTokenMoveBatchCommand } from "./token-move-command.js";

export type VerifiedPath = NonNullable<PreparedTokenMoveBatchCommand["checkedPlan"]>;

// Enough for every step of a 60 ft dash on an ordinary grid. Large parties
// and busy scenes get fewer intermediate samples, never fewer endpoints.
const maxStops = 11;
const maxCaptures = 16;
const maxPieceSamples = 8192;

function pathSamples(path: VisionPoint[], gridless: boolean) {
  if (!gridless || path.length < 2) return path;
  // A gridless route can be a single long leg. Subdivide only that checked
  // segment, never a chord across a turn or a shortcut between waypoints.
  const points = [path[0]!];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const dx = b.x - a.x, dy = b.y - a.y;
    const steps = Math.min(maxStops + 1, Math.ceil(Math.hypot(dx, dy) / 48));
    for (let part = 1; part < steps; part++) points.push({ x: a.x + dx * part / steps, y: a.y + dy * part / steps });
    points.push(b);
  }
  return points;
}

/** Only accepts the host's recomputed paths. The returned player-layer
 * projections never replace a store token or enter a movement event. */
export function memoryRouteFrames(
  scene: Scene, tokens: readonly Token[], moved: Token[], checked: VerifiedPath, observers: number,
): Token[][] {
  if (!moved.length || observers < 1 || observers > maxCaptures) return [];
  const leader = checked.group?.leaderTokenId ?? moved[0]!.id;
  const paths = new Map<string, VisionPoint[]>();
  let stops = 0;
  for (const token of moved) {
    if (token.hidden || (token.layer ?? "player") !== "player") continue;
    const route = token.id === leader ? checked.route : checked.group?.followers.find((member) => member.tokenId === token.id)?.route;
    if (!route?.length) return [];
    const points = pathSamples(route, scene.gridType === "gridless");
    paths.set(token.id, points);
    stops = Math.max(stops, points.length - 2);
  }
  if (!stops) return [];
  const pieces = tokens.filter((token) => token.sceneId === scene.id && !token.hidden && (token.layer ?? "player") === "player");
  // Each seat may evaluate both all its sources (to see lamps or a roof
  // trigger) and just its moving sources (to discover terrain).
  const views = 2 * observers;
  const limit = Math.min(stops, maxStops, Math.floor(maxCaptures / observers),
    Math.floor(maxPieceSamples / (views * pieces.length)));
  for (let count = limit; count > 0; count = Math.floor(count / 2)) {
    const frames = Array.from({ length: count }, (_, index) => pieces.map((piece) => {
      const points = paths.get(piece.id);
      if (!points) return piece;
      const point = points[Math.round((index + 1) * (points.length - 1) / (count + 1))]!;
      return { ...piece, x: point.x - piece.width / 2, y: point.y - piece.height / 2 };
    }));
    const sources = frames.flat().filter((piece) => piece.visionEnabled || piece.lamp?.lit);
    const charged = Array.from({ length: views }, () => sources).flat();
    // Reuse the ray caster's work bound over the entire extra traversal.
    // Static fog and lighting are computed just once for the starting view.
    if (!exceedsSceneVisionBudget(scene.walls, scene.lights, charged)) return frames;
  }
  return [];
}
