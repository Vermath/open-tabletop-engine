import { visionSenseBypassesAmbientDarkness, type Scene, type SceneForegroundTile, type SceneMemoryMask, type VisionPolygon } from "@open-tabletop/core";

type Surface = Pick<Scene, "width" | "height" | "visibilityMode">;
type Roof = Pick<SceneForegroundTile, "x" | "y" | "width" | "height">;
export const memorySideLimit = 256;
const maxCells = memorySideLimit ** 2;
const maxBytes = maxCells / 8;

/** At most 8 KiB of bit data per seat, independent of session length. */
function resolution(scene: Surface) {
  const side = Math.max(2, scene.width / memorySideLimit, scene.height / memorySideLimit);
  return { columns: Math.ceil(scene.width / side), rows: Math.ceil(scene.height / side) };
}

function readBits(mask: SceneMemoryMask | undefined, columns: number, rows: number) {
  const bytes = Math.ceil(columns * rows / 8);
  if (!mask || mask.columns !== columns || mask.rows !== rows || typeof mask.cells !== "string" ||
      mask.cells.length !== Math.ceil(bytes / 3) * 4 || bytes > maxBytes) return;
  const decoded = Buffer.from(mask.cells, "base64");
  return decoded.length === bytes && decoded.toString("base64") === mask.cells ? decoded : undefined;
}

/** Paint full cells for sight, and every touched cell for occlusion. A ray
 * grazing a closed door or a thin strip of hidden fog can never grant a
 * whole cell just because its centre is visible. */
export function memoryRaster(scene: Surface) {
  const { columns, rows } = resolution(scene);
  const count = columns * rows;
  const sx = columns / scene.width;
  const sy = rows / scene.height;
  const cells = () => new Uint8Array(count);
  const line = new Uint8Array(columns);
  let remaining = 8_000_000;
  function spend(n: number) {
    remaining -= n;
    return remaining >= 0;
  }

  function paint({ points }: VisionPolygon, target: Uint8Array, occluder = false) {
    if (points.length < 3) return true;
    const lines: Array<{ cuts: number[]; edges: number[] }> = [];
    for (let index = 0; index < points.length; index++) {
      const a = points[index]!;
      const b = points[(index + 1) % points.length]!;
      const x = a.x * sx, y = a.y * sy;
      const dx = b.x * sx - x, end = b.y * sy;
      if (!Number.isFinite(x + y + dx + end)) return false;
      const bottom = Math.min(rows, Math.ceil(Math.max(y, end)));
      const top = Math.max(0, Math.floor(Math.min(y, end)));
      if (!spend(1 + Math.max(0, bottom - top))) return false;
      const intersect = (at: number) => x + dx * ((at - y) / (end - y));
      for (let row = top; row < bottom; row++) {
        const { cuts, edges } = lines[row] ??= { cuts: [], edges: [] };
        if ((y > row + .5) !== (end > row + .5)) cuts.push(intersect(row + .5));
        const left = y === end ? x : intersect(Math.max(row, Math.min(y, end)));
        const right = y === end ? x + dx : intersect(Math.min(row + 1, Math.max(y, end)));
        const lo = Math.max(0, Math.floor(Math.min(left, right)));
        const hi = Math.min(columns, Math.ceil(Math.max(left, right)));
        if (lo < hi) edges.push(lo, hi);
      }
    }
    for (let row = 0; row < lines.length; row++) {
      const scan = lines[row];
      if (!scan) continue;
      const { cuts, edges } = scan;
      if (cuts.length % 2 || !spend(columns + cuts.length * Math.ceil(Math.log2(cuts.length + 1)))) return false;
      cuts.sort((a, b) => a - b);
      line.fill(0);
      for (let i = 0; i < cuts.length; i += 2) {
        const lo = Math.max(0, Math.ceil(cuts[i]! - .5));
        const hi = Math.min(columns, Math.ceil(cuts[i + 1]! - .5));
        if (lo < hi) line.fill(1, lo, hi);
      }
      for (let i = 0; i < edges.length; i += 2) {
        if (!spend(edges[i + 1]! - edges[i]!)) return false;
        line.fill(occluder ? 1 : 0, edges[i], edges[i + 1]);
      }
      for (let col = 0; col < columns; col++) if (line[col]) target[row * columns + col] = 1;
    }
    return true;
  }

  function blocked(polygons: readonly VisionPolygon[], roofs: readonly Roof[], recalling: boolean) {
    const hidden = cells();
    for (const polygon of polygons) {
      if ((polygon.mode === "hide" || (recalling && polygon.lightingEffect === "darkness")) && !paint(polygon, hidden, true)) return;
    }
    // A covered canopy hides its whole bounding box in memory. Only the
    // actual live layer may paint detail right against a curved roof edge.
    for (const roof of roofs) {
      const top = Math.max(0, Math.floor(roof.y * sy));
      const bottom = Math.min(rows, Math.ceil((roof.y + roof.height) * sy));
      const left = Math.max(0, Math.floor(roof.x * sx));
      const right = Math.min(columns, Math.ceil((roof.x + roof.width) * sx));
      if (right <= left || bottom <= top) continue;
      if (!spend((bottom - top) * (right - left))) return;
      for (let row = top; row < bottom; row++) hidden.fill(1, row * columns + left, row * columns + right);
    }
    return hidden;
  }

  function encode(bits: Buffer): SceneMemoryMask | undefined {
    if (bits.some(Boolean)) return { columns, rows, cells: bits.toString("base64") };
  }

  function capture(polygons: readonly VisionPolygon[], roofs: readonly Roof[], prior?: SceneMemoryMask) {
    const hidden = blocked(polygons, roofs, false);
    if (!hidden || !spend(count)) return;
    const sight = cells(), ordinary = cells(), exceptional = cells();
    const lit = cells(), darkness = cells(), magical = cells();
    for (const polygon of polygons) {
      if (polygon.source === "token") {
        const target = !visionSenseBypassesAmbientDarkness(polygon.senseType) ? sight :
          polygon.senseType === "darkvision" ? ordinary : exceptional;
        if (!paint(polygon, target)) return;
      } else if (polygon.lightingEffect === "darkness") {
        if (!paint(polygon, polygon.magical ? magical : darkness, true)) return;
      } else if (polygon.source === "light" && scene.visibilityMode === "dynamic" && !paint(polygon, lit)) return;
    }
    const bits = readBits(prior, columns, rows) ?? Buffer.alloc(Math.ceil(count / 8));
    for (let i = 0; i < count; i++) {
      if (hidden[i]) continue;
      const visible = exceptional[i] || (!magical[i] && (ordinary[i] ||
        (sight[i] && !darkness[i] && (scene.visibilityMode !== "dynamic" || lit[i]))));
      if (visible) bits[i >> 3] = bits[i >> 3]! | (1 << (i & 7));
    }
    return encode(bits);
  }

  function recall(mask: SceneMemoryMask, polygons: readonly VisionPolygon[], roofs: readonly Roof[]) {
    const bits = readBits(mask, columns, rows);
    if (!bits) return;
    const hidden = blocked(polygons, roofs, true);
    if (!hidden || !spend(count)) return;
    for (let i = 0; i < count; i++) if (hidden[i]) bits[i >> 3] = bits[i >> 3]! & ~(1 << (i & 7));
    return encode(bits);
  }
  return { capture, recall };
}
