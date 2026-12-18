import { gridMetrics, isProjectedGrid, sceneGridSize, type Actor, type Scene, type Token } from "@open-tabletop/core";
import { Users } from "lucide-react";
import { useMemo } from "react";
import { useStructurallyStable } from "./board-render-stability.js";
import { dungeonSoftware } from "./dungeon/format.js";

type StagingMap = Pick<Scene, "width" | "height" | "gridSize" | "gridType" | "gridOrigin" | "mapPins"> & Partial<Pick<Scene, "metadata">>;

export interface PartyTokenPlacement {
  actorId: string;
  name: string;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

export interface PartyTokenPlacementPlan {
  placements: PartyTokenPlacement[];
  missingActorIds: string[];
  blockedActorIds: string[];
}

export interface MissingPartyTokenCreateOptions {
  actorId: string;
  name: string;
  disposition: "friendly";
  layer: "player";
  x: number;
  y: number;
  width: number;
  height: number;
  targetSceneRevision: Scene;
  onSceneRevision(scene: Scene): void;
  idempotencyKey: string;
}

export interface MissingPartyPlacementResult {
  placed: number;
  sceneName: string;
}

interface TokenRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Plans only tokens that are absent from the selected scene. Existing tokens are
 * treated as immutable occupied space, so this helper never doubles or relocates
 * a party member while filling a new map.
 */
export function planMissingPartyTokenPlacements(
  scene: Pick<Scene, "id"> & StagingMap,
  partyActors: readonly Pick<Actor, "id" | "name">[],
  tokens: readonly Token[]
): PartyTokenPlacementPlan {
  const sceneTokens = tokens.filter((token) => token.sceneId === scene.id && token.layer !== "map");
  const representedActorIds = new Set(sceneTokens.flatMap((token) => token.actorId ? [token.actorId] : []));
  const uniquePartyActors = uniqueActors(partyActors);
  const missingActors = uniquePartyActors.filter((actor) => !representedActorIds.has(actor.id));
  if (missingActors.length === 0) return { placements: [], missingActorIds: [], blockedActorIds: [] };
  const tokenSize = sceneGridSize(scene);
  const occupied: TokenRectangle[] = sceneTokens.map(tokenRectangle);
  const placements: PartyTokenPlacement[] = [];
  const blockedActorIds: string[] = [];

  for (const actor of missingActors) {
    const candidate = stagingSpace(scene, occupied, tokenSize);
    if (!candidate) {
      blockedActorIds.push(actor.id);
      continue;
    }
    occupied.push(candidate);
    placements.push({
      actorId: actor.id,
      name: actor.name,
      centerX: candidate.x + candidate.width / 2,
      centerY: candidate.y + candidate.height / 2,
      width: candidate.width,
      height: candidate.height,
    });
  }

  return {
    placements,
    missingActorIds: missingActors.map((actor) => actor.id),
    blockedActorIds,
  };
}

/**
 * Executes a preflighted plan serially. Each authoritative scene revision is
 * passed to the next token create, so a multi-token action does not conflict
 * with its own optimistic-concurrency guard.
 */
export async function placeMissingPartyTokens(input: {
  scene: Scene;
  partyActors: readonly Actor[];
  tokens: readonly Token[];
  placementAttemptId: string;
  createToken(options: MissingPartyTokenCreateOptions): Promise<Token | undefined>;
}): Promise<MissingPartyPlacementResult> {
  const plan = planMissingPartyTokenPlacements(input.scene, input.partyActors, input.tokens);
  if (plan.blockedActorIds.length > 0) {
    const blockedNames = plan.blockedActorIds.map((actorId) => input.partyActors.find((actor) => actor.id === actorId)?.name ?? actorId);
    throw new Error(`No overlap-free staging space for ${blockedNames.join(", ")} on ${input.scene.name}.`);
  }
  let sceneRevision = input.scene;
  let placed = 0;
  for (const placement of plan.placements) {
    let nextSceneRevision = sceneRevision;
    const token = await input.createToken({
      actorId: placement.actorId,
      name: placement.name,
      disposition: "friendly",
      layer: "player",
      x: placement.centerX,
      y: placement.centerY,
      width: placement.width,
      height: placement.height,
      targetSceneRevision: sceneRevision,
      onSceneRevision: (scene) => { nextSceneRevision = scene; },
      idempotencyKey: `party-place:${input.scene.id}:${placement.actorId}:${input.placementAttemptId}`,
    });
    if (!token) throw new Error(`${placement.name} could not be placed on ${input.scene.name}.`);
    sceneRevision = nextSceneRevision;
    placed += 1;
  }
  return { placed, sceneName: input.scene.name };
}

export function ScenePartyPlacementControl({
  scene,
  partyActors,
  tokens,
  canCreateToken,
  busy = false,
  onPlaceMissingParty,
}: {
  scene?: Pick<Scene, "id" | "name"> & StagingMap;
  partyActors: readonly Actor[];
  tokens: readonly Token[];
  canCreateToken: boolean;
  busy?: boolean;
  onPlaceMissingParty(placementAttemptId: string): void;
}) {
  const placementActors = useStructurallyStable(partyActors.map(({ id, name }) => ({ id, name })));
  const plan = useMemo(() => scene ? planMissingPartyTokenPlacements(scene, placementActors, tokens) : undefined, [scene, placementActors, tokens]);
  const missingCount = plan?.missingActorIds.length ?? 0;
  const blockedCount = plan?.blockedActorIds.length ?? 0;
  const lacksSpace = blockedCount > 0;
  const disabled = busy || !scene || !canCreateToken || missingCount === 0 || lacksSpace;
  const label = busy
    ? "Placing party..."
    : missingCount === 0
      ? "Party already placed"
      : `Place missing party (${missingCount})`;
  const title = !scene
    ? "Select a scene before placing the party"
    : !canCreateToken
      ? "Requires token.create"
      : lacksSpace
        ? `No overlap-free staging space for ${blockedCount} party ${blockedCount === 1 ? "token" : "tokens"}`
        : missingCount === 0
          ? `Every party actor already has a token on ${scene.name}`
          : `Place ${missingCount} missing party ${missingCount === 1 ? "token" : "tokens"} on ${scene.name} without moving existing tokens`;

  return (
    <button
      className="ghost-button"
      type="button"
      disabled={disabled}
      title={title}
      aria-label={scene ? `${label} on ${scene.name}` : label}
      data-missing-party-count={missingCount}
      onClick={() => onPlaceMissingParty(globalThis.crypto.randomUUID())}
    >
      <Users size={14} aria-hidden="true" /> {label}
    </button>
  );
}

function uniqueActors<T extends Pick<Actor, "id">>(actors: readonly T[]): T[] {
  const seen = new Set<string>();
  return actors.filter((actor) => {
    if (seen.has(actor.id)) return false;
    seen.add(actor.id);
    return true;
  });
}

/**
 * A nearest free location is either in the preferred row or directly
 * above/below an occupied rectangle. Within that row we can skip an entire
 * blocked interval. The work depends on pieces on the map, never its area.
 */
function stagingSpace(
  scene: StagingMap,
  occupied: readonly TokenRectangle[],
  size: number
): TokenRectangle | undefined {
  const { center, repeat } = gridMetrics(scene);
  const source = scene.metadata?.universalVtt;
  const entrance = source && typeof source === "object" && "software" in source && source.software === dungeonSoftware
    ? scene.mapPins?.find((pin) => pin.audience === "gm" && pin.targetType === "journal" && pin.label.startsWith("1. "))
    : undefined;
  const target = { x: (entrance?.x ?? scene.width * .35) - size / 2, y: (entrance?.y ?? scene.height * .65) - size / 2 };
  let best: TokenRectangle | undefined;
  let distance = Infinity;
  for (const phase of isProjectedGrid(scene.gridType) ? [0, .5] : [0]) {
    const x0 = scene.gridType === "gridless" ? 0 : positiveModulo(center.x - size / 2 + phase * repeat.x, repeat.x);
    const y0 = scene.gridType === "gridless" ? 0 : positiveModulo(center.y - size / 2 + phase * repeat.y, repeat.y);
    const lastColumn = Math.floor((scene.width - size - x0) / repeat.x);
    const lastRow = Math.floor((scene.height - size - y0) / repeat.y);
    if (lastColumn < 0 || lastRow < 0) continue;
    const column = Math.min(lastColumn, Math.max(0, Math.round((target.x - x0) / repeat.x)));
    const row = Math.min(lastRow, Math.max(0, Math.round((target.y - y0) / repeat.y)));
    const rows = new Set([row]);
    for (const box of occupied) {
      rows.add(Math.floor((box.y - size - y0) / repeat.y));
      rows.add(Math.ceil((box.y + box.height - y0) / repeat.y));
    }
    for (const index of rows) {
      if (index < 0 || index > lastRow) continue;
      const y = y0 + index * repeat.y;
      if (Math.abs(y - target.y) > distance) continue;
      const spans = occupied.filter((box) => box.y < y + size && box.y + box.height > y)
        .map((box) => ({ start: Math.floor((box.x - size - x0) / repeat.x) + 1, end: Math.ceil((box.x + box.width - x0) / repeat.x) - 1 }))
        .sort((a, b) => a.start - b.start);
      const consider = (start: number, end: number) => {
        if (end < start) return;
        const x = x0 + Math.max(start, Math.min(end, column)) * repeat.x;
        const score = Math.abs(x - target.x) + Math.abs(y - target.y);
        if (score < distance || (score === distance && best && (y < best.y || (y === best.y && x < best.x)))) {
          best = { x, y, width: size, height: size };
          distance = score;
        }
      };
      let first = 0;
      for (const span of spans) {
        consider(first, Math.min(lastColumn, span.start - 1));
        first = Math.max(first, span.end + 1);
      }
      consider(first, lastColumn);
    }
  }
  return best;
}

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function tokenRectangle(token: Pick<Token, "x" | "y" | "width" | "height">): TokenRectangle {
  return {
    x: token.x,
    y: token.y,
    width: Math.max(1, token.width),
    height: Math.max(1, token.height),
  };
}
