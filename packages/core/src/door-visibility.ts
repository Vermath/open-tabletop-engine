import type { Wall } from "./types.js";

export function validDoorConcealment(wall: Omit<Wall, "id">): boolean {
  if (wall.concealed === undefined) return true;
  if (typeof wall.concealed !== "boolean" || wall.kind !== "door" ||
      (wall.locked !== undefined && typeof wall.locked !== "boolean") ||
      ![wall.x1, wall.y1, wall.x2, wall.y2].every(Number.isFinite) ||
      Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) <= .5) return false;
  return !wall.concealed || ((wall.open === undefined || wall.open === false) &&
    wall.blocksVision === true && wall.blocksMovement === true &&
    (wall.blocksVisionFrom === undefined || wall.blocksVisionFrom === "both"));
}

/** A secret passage always starts closed and solid. Revealing it keeps
 * the GM's lock and access settings in place until someone opens it. */
export function setDoorConcealed(wall: Wall, concealed: boolean): Wall {
  const { concealed: _previous, ...visible } = wall;
  if (!concealed || wall.kind !== "door") return visible;
  const { blocksVisionFrom: _side, ...rest } = visible;
  return { ...rest, concealed: true, open: false, blocksVision: true, blocksMovement: true };
}

function ordinaryBarrier(wall: Wall) {
  return wall.concealed || ((!wall.kind || wall.kind === "wall") && !wall.open &&
    wall.blocksVision && wall.blocksMovement !== false && (!wall.blocksVisionFrom || wall.blocksVisionFrom === "both"));
}

interface Point { x: number; y: number }

function continuation(start: Point, end: Point, wall: Wall): Point | undefined {
  let next: Point;
  if (end.x === wall.x1 && end.y === wall.y1) next = { x: wall.x2, y: wall.y2 };
  else if (end.x === wall.x2 && end.y === wall.y2) next = { x: wall.x1, y: wall.y1 };
  else return;
  const dx = end.x - start.x, dy = end.y - start.y;
  const nx = next.x - end.x, ny = next.y - end.y;
  // Exact shared endpoints only. Never bridge even a small opening.
  if (dx * nx + dy * ny > 0 && Math.abs(dx * ny - dy * nx) < 1e-8) return next;
}

/** Erase a secret opening's identity, editor fields and any straight seams.
 * Movement, light and line of sight all see the same solid span. */
export function publicDoorWalls(walls: Wall[], alias: (span: Wall, index: number) => string): Wall[] {
  if (!walls.some((wall) => wall.concealed)) return walls;
  const remaining: (Wall | undefined)[] = walls.slice();
  for (let i = 0; i < remaining.length; i++) {
    const door = remaining[i];
    if (!door?.concealed) continue;
    let start = { x: door.x1, y: door.y1 }, end = { x: door.x2, y: door.y2 };
    remaining[i] = undefined;
    for (;;) {
      const j = remaining.findIndex((wall) => wall && ordinaryBarrier(wall) &&
        (continuation(start, end, wall) || continuation(end, start, wall)));
      if (j < 0) break;
      const neighbor = remaining[j]!;
      const next = continuation(start, end, neighbor);
      if (next) end = next;
      else start = continuation(end, start, neighbor)!;
      remaining[j] = undefined;
    }
    const span: Wall = {
      id: "", kind: "wall", x1: start.x, y1: start.y, x2: end.x, y2: end.y, blocksVision: true, blocksMovement: true,
    };
    span.id = alias(span, i);
    remaining[i] = span;
  }
  return remaining.filter((wall): wall is Wall => !!wall);
}
