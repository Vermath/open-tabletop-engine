import type { Scene, SceneLevelArea, Token, VisionPoint, Wall } from "@open-tabletop/core";

type Footprint = Pick<Token, "x" | "y" | "width" | "height">;

/** Clip a movement-blocking segment against the interior of the token.
 * Touching the edge of a wall is legal, including on a grid intersection. */
function insideWall(box: Footprint, wall: Wall): boolean {
  if (wall.blocksMovement === false || (wall.kind === "terrain" && !wall.blocksMovement)) return false;
  if ((wall.kind === "door" || wall.kind === "window") && wall.open && !wall.locked) return false;
  let lo = 0;
  let hi = 1;
  const overlaps = (a: number, b: number, start: number, length: number) => {
    if (a === b) return start < a && a < start + length;
    const t1 = (start - a) / (b - a);
    const t2 = (start + length - a) / (b - a);
    lo = Math.max(lo, Math.min(t1, t2));
    hi = Math.min(hi, Math.max(t1, t2));
    return lo < hi;
  };
  return overlaps(wall.x1, wall.x2, box.x, box.width) && overlaps(wall.y1, wall.y2, box.y, box.height);
}

function available(scene: Scene, box: Footprint, occupied: Footprint[]): boolean {
  if (box.x < 0 || box.y < 0 || box.width < 1 || box.height < 1 ||
      box.x + box.width > scene.width || box.y + box.height > scene.height) return false;
  if (occupied.some((other) => box.x < other.x + other.width && other.x < box.x + box.width &&
      box.y < other.y + other.height && other.y < box.y + box.height)) return false;
  return !scene.walls.some((wall) => insideWall(box, wall));
}

function candidateAxis(start: number, size: number, span: number): number[] {
  if (span < 1 || span > size || !Number.isFinite(span)) return [];
  const count = Math.min(15, Math.floor(size / span));
  const first = start + (size - count * span) / 2;
  return Array.from({ length: count }, (_, index) => first + span * index);
}

/** Pack larger tokens first. Every centre lands on the matching entrance so
 * the same piece can make the return trip. A blocked party never moves in part. */
export function planLanding(
  scene: Scene, area: SceneLevelArea | undefined, travellers: Token[], tokens: Token[], restore?: Map<string, VisionPoint>,
): Token[] | undefined {
  const occupied: Footprint[] = tokens.filter((token) => token.sceneId === scene.id && token.layer !== "map");
  const landing: Token[] = [];
  for (const token of [...travellers].sort((a, b) => b.width * b.height - a.width * a.height)) {
    const candidates: VisionPoint[] = [];
    if (restore) {
      const previous = restore.get(token.id);
      if (previous) candidates.push(previous);
    } else if (area) {
      const xs = candidateAxis(area.x, area.width, token.width);
      const ys = candidateAxis(area.y, area.height, token.height);
      for (const x of xs) for (const y of ys) candidates.push({ x, y });
      const cx = area.x + (area.width - token.width) / 2;
      const cy = area.y + (area.height - token.height) / 2;
      const distance = (point: VisionPoint) => (point.x - cx) ** 2 + (point.y - cy) ** 2;
      candidates.sort((a, b) => distance(a) - distance(b));
    }
    const point = candidates.find(({ x, y }) => available(scene, { x, y, width: token.width, height: token.height }, occupied));
    if (!point) return;
    const moved = { ...token, sceneId: scene.id, x: point.x, y: point.y };
    occupied.push(moved);
    landing.push(moved);
  }
  return landing;
}
