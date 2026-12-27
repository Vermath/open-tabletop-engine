import { PrepLabel } from "./prep-actions.js";
import { browserUuid } from "./browser-uuid.js";
import { gridMetrics, isProjectedGrid, sceneGridSize, type Actor, type Scene, type Token } from "@open-tabletop/core";
import { Users } from "lucide-react";
import { useMemo } from "react";
import { useStructurallyStable } from "./board-render-stability.js";
import { dungeonRoomNumber } from "./dungeon/format.js";
import { opaqueMutationKey } from "./shared-mutation.js";
import { t } from "./i18n.js";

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
  const nextSpace = stagingSearch(scene, sceneTokens.map(tokenRectangle), sceneGridSize(scene));
  const placements: PartyTokenPlacement[] = [];

  for (const actor of missingActors) {
    const candidate = nextSpace();
    if (!candidate) break; // All remaining tokens require the same footprint.
    placements.push({
      actorId: actor.id,
      name: actor.name,
      centerX: candidate.x + candidate.width / 2,
      centerY: candidate.y + candidate.height / 2,
      width: candidate.width,
      height: candidate.height,
    });
  }

  const missingActorIds = missingActors.map((actor) => actor.id);
  return { placements, missingActorIds, blockedActorIds: missingActorIds.slice(placements.length) };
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
      idempotencyKey: opaqueMutationKey(`party-place:${input.placementAttemptId}`, [input.scene.id, placement.actorId]),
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
    ? t("Placing party...")
    : missingCount === 0
      ? t("Party already placed")
      : t("Place missing party ({0})", missingCount);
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
      aria-label={scene ? t("{0} on {1}", label, scene.name) : label}
      data-missing-party-count={missingCount}
      onClick={() => onPlaceMissingParty(browserUuid())}
    >
      <Users size={16} aria-hidden="true" /> <PrepLabel short={missingCount ? t("Place {0}", missingCount) : t("Party")}>{label}</PrepLabel>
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

type Choice = TokenRectangle & { score: number };
interface StagingRow {
  y: number;
  x0: number;
  column: number;
  lastColumn: number;
  nearest?: Choice | null; // undefined until searched, null if full
}

/** The nearest opening is on the preferred row or just above/below a piece.
 * Keep each row's nearest opening for this plan only. Placing a token affects
 * just the rows it intersects and can introduce two new edges per lattice. */
function stagingSearch(scene: StagingMap, occupied: TokenRectangle[], size: number) {
  const { center, repeat } = gridMetrics(scene);
  const entrance = scene.mapPins?.find((pin) => dungeonRoomNumber(scene, pin) === "1");
  const target = { x: (entrance?.x ?? scene.width * .35) - size / 2, y: (entrance?.y ?? scene.height * .65) - size / 2 };
  const rows: StagingRow[] = [];
  const addEdges: ((box: TokenRectangle) => void)[] = [];
  for (const phase of isProjectedGrid(scene.gridType) ? [0, .5] : [0]) {
    const x0 = scene.gridType === "gridless" ? 0 : positiveModulo(center.x - size / 2 + phase * repeat.x, repeat.x);
    const y0 = scene.gridType === "gridless" ? 0 : positiveModulo(center.y - size / 2 + phase * repeat.y, repeat.y);
    const lastColumn = Math.floor((scene.width - size - x0) / repeat.x);
    const lastRow = Math.floor((scene.height - size - y0) / repeat.y);
    if (lastColumn < 0 || lastRow < 0) continue;
    const column = Math.min(lastColumn, Math.max(0, Math.round((target.x - x0) / repeat.x)));
    const seen = new Set<number>();
    function addRow(index: number) {
      if (index < 0 || index > lastRow || seen.has(index)) return;
      seen.add(index);
      rows.push({ y: y0 + index * repeat.y, x0, column, lastColumn });
    }
    addRow(Math.min(lastRow, Math.max(0, Math.round((target.y - y0) / repeat.y))));
    addEdges.push((box) => {
      addRow(Math.floor((box.y - size - y0) / repeat.y));
      addRow(Math.ceil((box.y + box.height - y0) / repeat.y));
    });
  }
  for (const box of occupied) for (const add of addEdges) add(box);
  // Blocked intervals start in x order on both lattices, so all rows share
  // one ordered list of pieces.
  occupied.sort((a, b) => a.x - b.x);

  function intersects(box: TokenRectangle, y: number) {
    return box.y < y + size && box.y + box.height > y;
  }

  function nearestInRow({ y, x0, column, lastColumn }: StagingRow): Choice | null {
    let best: Choice | null = null;
    function consider(start: number, end: number) {
      if (end < start) return;
      const x = x0 + Math.max(start, Math.min(end, column)) * repeat.x;
      const score = Math.abs(x - target.x) + Math.abs(y - target.y);
      // Free intervals are already in ascending x order, including ties.
      if (score < (best?.score ?? Infinity)) best = { x, y, width: size, height: size, score };
    }
    let first = 0;
    for (const box of occupied) {
      if (!intersects(box, y)) continue;
      consider(first, Math.min(lastColumn, Math.floor((box.x - size - x0) / repeat.x)));
      first = Math.max(first, Math.ceil((box.x + box.width - x0) / repeat.x));
      if (first > lastColumn) break;
    }
    consider(first, lastColumn);
    return best;
  }

  return function nextSpace() {
    let best: Choice | undefined;
    for (const row of rows) {
      if (best && Math.abs(row.y - target.y) > best.score) continue;
      if (row.nearest === undefined) row.nearest = nearestInRow(row);
      const choice = row.nearest;
      if (choice && (!best || choice.score < best.score || (choice.score === best.score &&
          (choice.y < best.y || (choice.y === best.y && choice.x < best.x))))) best = choice;
    }
    if (!best) return;
    let index = occupied.length;
    while (index > 0 && occupied[index - 1]!.x > best.x) index--;
    occupied.splice(index, 0, best);
    for (const row of rows) if (row.nearest && intersects(best, row.y)) row.nearest = undefined;
    for (const add of addEdges) add(best);
    return best;
  };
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
