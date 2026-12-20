import {
  MAX_MOVEMENT_POINTS, MAX_MOVEMENT_REACTIONS, MAX_MOVEMENT_STOPS,
  maxMovementBudget, movementRange, movementReactions, type MovementVision,
  type Scene, type Token, type TokenMovementPlan, type VisionPoint,
} from "@open-tabletop/core";

export interface MovementContext {
  /** Only seats with permission to see hidden pieces omit vision. */
  vision?: MovementVision;
  /** Supplied during combat only. Already filtered to the current seat. */
  combatTokens?: Token[];
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function point(value: unknown): value is VisionPoint {
  return record(value) && Object.keys(value).length === 2 && Number.isFinite(value.x) && Number.isFinite(value.y);
}

export function isTokenMovementPlan(value: unknown, scene?: Scene): value is TokenMovementPlan {
  if (!record(value) || Object.keys(value).some((key) => !["budget", "dash", "cost", "route", "via", "reviewedReactions"].includes(key))) return false;
  const { budget, dash, cost, route, via, reviewedReactions } = value;
  return typeof budget === "number" && budget >= 0.01 && budget <= maxMovementBudget(scene ?? { gridType: "gridless" }) &&
    typeof dash === "boolean" && typeof cost === "number" && cost >= 0 && cost <= 20_000 &&
    Array.isArray(route) && route.length >= 2 && route.length <= MAX_MOVEMENT_POINTS && route.every(point) &&
    Array.isArray(via) && via.length <= MAX_MOVEMENT_STOPS && via.every(point) &&
    (reviewedReactions === undefined || (Array.isArray(reviewedReactions) && reviewedReactions.length <= MAX_MOVEMENT_REACTIONS &&
      reviewedReactions.every((id) => typeof id === "string" && id.length > 0) && new Set(reviewedReactions).size === reviewedReactions.length));
}

function same(a: VisionPoint, b: VisionPoint) {
  return Math.abs(a.x - b.x) < 1e-8 && Math.abs(a.y - b.y) < 1e-8;
}

/** Reconstruct every step. Never accept client path costs, supplied geometry,
 * sight information or hidden enemy guesses as authority. */
export function validateTokenMovementPlan(
  scene: Scene, change: { token: Token; x: number; y: number }, plan: unknown, context: () => MovementContext,
): { error: string } | { checked: Pick<TokenMovementPlan, "budget" | "dash" | "cost" | "route" | "via"> } {
  const { token, x, y } = change;
  if (!isTokenMovementPlan(plan, scene)) return { error: "Invalid movement plan. Review the budget, stops and route." };
  if (token.locked || token.layer === "map") return { error: "Choose an unlocked piece to plan a move." };
  if (x < 0 || y < 0 || x + token.width > scene.width || y + token.height > scene.height) return { error: "Keep the entire token on the map." };
  const { vision, combatTokens } = context();
  const destination = { x: x + token.width / 2, y: y + token.height / 2 };
  const route = movementRange(scene, token, plan, vision).routeTo(destination);
  if (!route || route.cost !== plan.cost || !same(destination, route.points.at(-1)!) ||
      route.points.length !== plan.route.length || !route.points.every((p, index) => same(p, plan.route[index]!))) {
    return { error: "This route is unavailable. Review the current map, visibility and movement budget." };
  }
  const expected = combatTokens ? movementReactions(scene, token, route.points, combatTokens) : [];
  const reviewed = new Set(plan.reviewedReactions);
  if (expected.length !== reviewed.size || !expected.every((opponent) => reviewed.has(opponent.id))) {
    return { error: "Review potential opportunity reactions on the current route." };
  }
  return { checked: { budget: plan.budget, dash: plan.dash, cost: route.cost, route: route.points, via: plan.via } };
}
