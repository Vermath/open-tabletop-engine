import {
  MAX_MOVEMENT_POINTS, MAX_MOVEMENT_REACTIONS, MAX_MOVEMENT_STOPS, MAX_MOVEMENT_GROUP,
  followerRanges, followerRoutes, maxMovementBudget, movementRange, movementReactions, type MovementRoute, type MovementVision,
  type DifficultTerrainRegion, type Scene, type Token, type TokenMovementPlan, type VisionPoint,
} from "@open-tabletop/core";

export interface MovementContext {
  /** Only seats with permission to see hidden pieces omit vision. */
  vision?: MovementVision;
  /** Supplied during combat only. Already filtered to the current seat. */
  combatTokens?: Token[];
  /** Ground slowed by spells this seat can see. */
  terrain?: DifficultTerrainRegion[];
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function point(value: unknown): value is VisionPoint {
  return record(value) && Object.keys(value).length === 2 && Number.isFinite(value.x) && Number.isFinite(value.y);
}

type RouteReview = Pick<TokenMovementPlan, "cost" | "route" | "reviewedReactions">;
type Change = { token: Token; x: number; y: number };
type Group = NonNullable<TokenMovementPlan["group"]>;

function routeShape({ cost, route, reviewedReactions }: Record<string, unknown>, minimum: number) {
  return typeof cost === "number" && cost >= 0 && cost <= 20_000 &&
    Array.isArray(route) && route.length >= minimum && route.length <= MAX_MOVEMENT_POINTS && route.every(point) &&
    (reviewedReactions === undefined || (Array.isArray(reviewedReactions) && reviewedReactions.length <= MAX_MOVEMENT_REACTIONS &&
      reviewedReactions.every((id) => typeof id === "string" && id.length > 0) && new Set(reviewedReactions).size === reviewedReactions.length));
}

function groupShape(group: unknown) {
  if (!record(group) || Object.keys(group).some((key) => !["mode", "leaderTokenId", "followers"].includes(key))) return false;
  const { mode, leaderTokenId, followers } = group;
  if ((mode !== "formation" && mode !== "single-file") || typeof leaderTokenId !== "string" || !leaderTokenId.trim() ||
      !Array.isArray(followers) || followers.length < 1 || followers.length >= MAX_MOVEMENT_GROUP) return false;
  const ids = new Set([leaderTokenId]);
  for (const member of followers) {
    if (!record(member) || Object.keys(member).some((key) => !["tokenId", "cost", "route", "reviewedReactions"].includes(key)) ||
        typeof member.tokenId !== "string" || !member.tokenId.trim() || ids.has(member.tokenId) || !routeShape(member, 1)) return false;
    ids.add(member.tokenId);
  }
  return true;
}

export function isTokenMovementPlan(value: unknown, scene?: Scene): value is TokenMovementPlan {
  if (!record(value) || Object.keys(value).some((key) => !["budget", "dash", "cost", "route", "via", "reviewedReactions", "group", "avoidReactions"].includes(key))) return false;
  const { budget, dash, via, group, avoidReactions } = value;
  return typeof budget === "number" && budget >= 0.01 && budget <= maxMovementBudget(scene ?? { gridType: "gridless" }) &&
    (avoidReactions === undefined || typeof avoidReactions === "boolean") &&
    typeof dash === "boolean" && routeShape(value, 2) && Array.isArray(via) && via.length <= MAX_MOVEMENT_STOPS && via.every(point) &&
    (group === undefined || groupShape(group));
}

/** A caller may sort the command by ID for stable replay. Resolve the
 * marching order by ID and never let any extra move skip route checks. */
export function planMatchesMovers(plan: TokenMovementPlan, tokenIds: Set<string>) {
  const group = plan.group;
  return group ? group.followers.length + 1 === tokenIds.size && tokenIds.has(group.leaderTokenId) &&
    group.followers.every((item) => tokenIds.has(item.tokenId)) : tokenIds.size === 1;
}

function same(a: VisionPoint, b: VisionPoint) {
  return Math.abs(a.x - b.x) < 1e-8 && Math.abs(a.y - b.y) < 1e-8;
}

const destination = ({ token, x, y }: Change) => ({ x: x + token.width / 2, y: y + token.height / 2 });
const unavailable = "This route is unavailable. Review the current map, visibility and movement budget.";

function routeError(scene: Scene, change: Change, plan: RouteReview, route: MovementRoute, combatTokens?: Token[]) {
  if (route.cost !== plan.cost || !same(destination(change), route.points.at(-1)!) ||
      route.points.length !== plan.route.length || !route.points.every((p, index) => same(p, plan.route[index]!))) return unavailable;
  const expected = combatTokens ? movementReactions(scene, change.token, route.points, combatTokens) : [];
  const reviewed = new Set(plan.reviewedReactions);
  if (expected.length !== reviewed.size || !expected.every((opponent) => reviewed.has(opponent.id))) {
    return "Review potential opportunity reactions on the current route.";
  }
}

/** Reconstruct every step against a single pre-move vision. Never accept
 * client path costs, supplied geometry or hidden enemy guesses as authority. */
export function validateTokenMovementPlan(
  scene: Scene, changes: Change[], plan: unknown, context: () => MovementContext,
): { error: string } | { checked: Omit<TokenMovementPlan, "reviewedReactions"> } {
  const moves = new Map(changes.map((row) => [row.token.id, row]));
  if (!isTokenMovementPlan(plan, scene) || !planMatchesMovers(plan, new Set(moves.keys()))) {
    return { error: "Invalid movement plan. Review the pieces, budget, stops and route." };
  }
  const leader = plan.group ? moves.get(plan.group.leaderTokenId)! : changes[0]!;
  for (const { token, x, y } of changes) {
    if (token.locked || token.layer === "map" || (token.layer ?? "player") !== (leader.token.layer ?? "player")) {
      return { error: "Choose unlocked pieces on the same layer to plan a move." };
    }
    if (x < 0 || y < 0 || x + token.width > scene.width || y + token.height > scene.height) {
      return { error: "Keep the entire token on the map." };
    }
  }
  const { vision, combatTokens, terrain } = context();
  if (terrain?.length) scene = { ...scene, difficultTerrain: [...(scene.difficultTerrain ?? []), ...terrain] };
  const avoid = plan.avoidReactions ? combatTokens : undefined;
  const route = movementRange(scene, leader.token, plan, vision, avoid).routeTo(destination(leader));
  if (!route) return { error: unavailable };
  const error = routeError(scene, leader, plan, route, combatTokens);
  if (error) return { error };
  let checkedGroup: Group | undefined;
  if (plan.group) {
    const { mode, leaderTokenId, followers } = plan.group;
    const party = followers.map(({ tokenId }) => moves.get(tokenId)!.token);
    const fields = followerRanges(scene, party, plan.budget, plan.dash, vision, avoid);
    const paths = followerRoutes(scene, leader.token, route, mode, fields);
    checkedGroup = { mode, leaderTokenId, followers: [] };
    for (const [index, member] of followers.entries()) {
      const path = paths[index]?.route;
      if (!path) return { error: unavailable };
      const issue = routeError(scene, moves.get(member.tokenId)!, member, path, combatTokens);
      if (issue) return { error: issue };
      checkedGroup.followers.push({ tokenId: member.tokenId, cost: path.cost, route: path.points });
    }
  }
  return { checked: {
    budget: plan.budget, dash: plan.dash, cost: route.cost, route: route.points, via: plan.via,
    ...(plan.avoidReactions && { avoidReactions: true }),
    ...(checkedGroup && { group: checkedGroup }),
  } };
}
