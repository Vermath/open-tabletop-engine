import type { FogRegion, LightSource, Scene, SceneForegroundTile, Token, TokenSense, TokenVisionCone, VisionPoint, VisionPolygon, Wall } from "./types.js";

const FULL_CIRCLE = Math.PI * 2;
const ANGLE_EPSILON = 0.0002;
const GEOMETRY_EPSILON = 0.000001;
const DEFAULT_RAY_COUNT = 128;
const DEFAULT_CIRCLE_POINTS = 72;
const DEFAULT_BRUSH_RADIUS = 70;
const DEFAULT_BRUSH_MAX_POINTS = 64;
const DEFAULT_BRUSH_MAX_RAW_POINTS = 512;

interface Segment {
  a: VisionPoint;
  b: VisionPoint;
}

export interface SmoothFogBrushOptions {
  radius?: number;
  minPointDistance?: number;
  maxPolygonPoints?: number;
  smoothingPasses?: number;
}

export function tokenCenter(token: Pick<Token, "x" | "y" | "width" | "height">): VisionPoint {
  return {
    x: token.x + token.width / 2,
    y: token.y + token.height / 2
  };
}

type SightMap = Pick<Scene, "width" | "height" | "walls">;
type Eye = Pick<Token, "id" | "x" | "y" | "width" | "height" | "visionEnabled" | "visionRadius" |
  "brightVisionRadius" | "dimVisionRadius" | "senses" | "visionCone">;

export function foregroundContains(tile: SceneForegroundTile, point: VisionPoint): boolean {
  const x = (point.x - tile.x) / tile.width;
  const y = (point.y - tile.y) / tile.height;
  if (tile.shape === "ellipse") return (x - 0.5) ** 2 + (y - 0.5) ** 2 <= 0.25;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1;
}

export function isTokenVisionCone(value: unknown): value is TokenVisionCone {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => key !== "angle" && key !== "facing")) return false;
  const { angle, facing } = value as TokenVisionCone;
  return Number.isFinite(angle) && angle >= 15 && angle <= 180 && Number.isFinite(facing) && facing >= 0 && facing < 360;
}

/** Keep the part of the already occluded polygon on one side of a beam
 * boundary. A sector up to 180° is the intersection of two half planes. */
function cut(points: VisionPoint[], origin: VisionPoint, degrees: number, side: 1 | -1): VisionPoint[] {
  const radians = degrees * Math.PI / 180;
  return clipHalfPlane(points, origin, { x: Math.cos(radians) * side, y: Math.sin(radians) * side });
}

function clipHalfPlane(points: VisionPoint[], origin: VisionPoint, { x, y }: VisionPoint): VisionPoint[] {
  if (!points.length) return [];
  const signed = (p: VisionPoint) => (p.x - origin.x) * x + (p.y - origin.y) * y;
  const kept: VisionPoint[] = [];
  let from = points.at(-1)!;
  let a = signed(from);
  for (const to of points) {
    const b = signed(to);
    if ((a >= 0) !== (b >= 0)) {
      const t = a / (a - b);
      kept.push({ x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) });
    }
    if (b >= 0) kept.push(to);
    from = to;
    a = b;
  }
  return kept;
}

export function clipVisionSector(points: VisionPoint[], origin: VisionPoint, angle: number, facing: number): VisionPoint[] {
  if (angle === 360) return points;
  const first = cut(points, origin, facing - angle / 2, 1);
  return angle === 180 ? first : cut(first, origin, facing + angle / 2, -1);
}

function restrictSight(token: Eye, polygon: VisionPolygon): VisionPolygon {
  if (!token.visionCone || polygon.senseType === "tremorsense" || polygon.senseType === "blindsight") return polygon;
  const { angle, facing } = token.visionCone;
  return { ...polygon, points: clipVisionSector(polygon.points, tokenCenter(token), angle, facing) };
}

export function computeTokenVisionPolygon(scene: SightMap, token: Eye): VisionPolygon | undefined {
  const polygon = ordinarySight(scene, token);
  return polygon && restrictSight(token, polygon);
}

function ordinarySight(scene: SightMap, token: Eye): VisionPolygon | undefined {
  const dimRadius = normalizedLightRadius(token.dimVisionRadius) ?? normalizedLightRadius(token.visionRadius) ?? 0;
  const brightRadius = normalizedLightRadius(token.brightVisionRadius);
  const radius = Math.max(dimRadius, brightRadius ?? 0);
  if (!token.visionEnabled || radius <= 0) return undefined;
  return {
    id: `vision_${token.id}`,
    source: "token",
    sourceId: token.id,
    radius,
    lightLevel: brightRadius && brightRadius >= dimRadius ? "bright" : token.brightVisionRadius !== undefined || token.dimVisionRadius !== undefined ? "dim" : undefined,
    senseType: "normal",
    points: computeVisibilityPolygon(scene, tokenCenter(token), radius)
  };
}

export function computeTokenVisionPolygons(scene: SightMap, token: Eye): VisionPolygon[] {
  // Cast once for each radius before clipping. A guard can have darkvision
  // and full-circle blindsight with the same range and different boundaries.
  const polygons = allSight(scene, token);
  return token.visionCone ? polygons.map((polygon) => restrictSight(token, polygon)).filter((polygon) => polygon.points.length >= 3) : polygons;
}

function allSight(scene: SightMap, token: Eye): VisionPolygon[] {
  const dimRadius = normalizedLightRadius(token.dimVisionRadius) ?? normalizedLightRadius(token.visionRadius) ?? 0;
  const brightRadius = normalizedLightRadius(token.brightVisionRadius);
  const outerRadius = Math.max(dimRadius, brightRadius ?? 0);
  if (!token.visionEnabled) return [];
  const includeSenses = (base: VisionPolygon[]) => token.senses?.length
    ? [...base, ...computeTypedSensePolygons(scene, token, token.senses, base)] : base;
  if (outerRadius <= 0) return includeSenses([]);
  if (!brightRadius || brightRadius >= dimRadius) {
    const normal = ordinarySight(scene, token);
    return includeSenses(normal ? [normal] : []);
  }
  const origin = tokenCenter(token);
  return includeSenses([
    {
      id: `vision_${token.id}_dim`,
      source: "token",
      sourceId: token.id,
      radius: dimRadius,
      lightLevel: "dim",
      senseType: "normal",
      points: computeVisibilityPolygon(scene, origin, dimRadius)
    },
    {
      id: `vision_${token.id}_bright`,
      source: "token",
      sourceId: token.id,
      radius: brightRadius,
      lightLevel: "bright",
      senseType: "normal",
      points: computeVisibilityPolygon(scene, origin, brightRadius)
    }
  ]);
}

function computeTypedSensePolygons(
  scene: Pick<Scene, "width" | "height" | "walls">,
  token: Pick<Token, "id" | "x" | "y" | "width" | "height">,
  senses: readonly TokenSense[],
  base: readonly VisionPolygon[],
): VisionPolygon[] {
  const origin = tokenCenter(token);
  // Every sense on one token uses the same walls and origin. Reuse these
  // rays for equal ranges while keeping independent sense labels and rules.
  const rays = new Map(base.map((polygon) => [polygon.radius, polygon.points]));
  function pointsAt(radius: number) {
    const known = rays.get(radius);
    if (known) return known;
    const points = computeVisibilityPolygon(scene, origin, radius);
    rays.set(radius, points);
    return points;
  }
  return senses
    .filter((sense) => normalizedLightRadius(sense.range) !== undefined)
    .map((sense) => ({
      id: `vision_${token.id}_sense_${sense.type}`,
      source: "token" as const,
      sourceId: token.id,
      radius: sense.range,
      senseType: sense.type,
      points: pointsAt(sense.range)
    }));
}

/** A light with `shadows: false` is not blocked by walls. */
function lightOcclusionScene<T extends Pick<Scene, "width" | "height" | "walls">>(scene: T, light: Pick<LightSource, "shadows">): Pick<Scene, "width" | "height" | "walls"> {
  return light.shadows === false ? { width: scene.width, height: scene.height, walls: [] } : scene;
}

export function computeLightVisionPolygon(scene: Pick<Scene, "width" | "height" | "walls">, light: LightSource): VisionPolygon {
  const dimRadius = normalizedLightRadius(light.dimRadius) ?? normalizedLightRadius(light.radius) ?? 0;
  const brightRadius = normalizedLightRadius(light.brightRadius);
  return {
    id: `light_${light.id}`,
    source: "light",
    sourceId: light.id,
    radius: light.radius,
    lightLevel: brightRadius && brightRadius >= dimRadius ? "bright" : light.brightRadius !== undefined || light.dimRadius !== undefined ? "dim" : undefined,
    color: light.color,
    opacity: Math.max(0.05, Math.min(0.7, light.intensity ?? 0.28)),
    lightingEffect: light.kind ?? "light",
    magical: Boolean(light.magical),
    points: computeVisibilityPolygon(lightOcclusionScene(scene, light), { x: light.x, y: light.y }, light.radius)
  };
}

export function computeLightVisionPolygons(scene: Pick<Scene, "width" | "height" | "walls">, light: LightSource): VisionPolygon[] {
  const dimRadius = normalizedLightRadius(light.dimRadius) ?? normalizedLightRadius(light.radius) ?? 0;
  const brightRadius = normalizedLightRadius(light.brightRadius);
  const outerRadius = Math.max(dimRadius, brightRadius ?? 0);
  if (outerRadius <= 0) return [];
  if (!brightRadius || brightRadius >= dimRadius) return [computeLightVisionPolygon(scene, { ...light, radius: outerRadius })];
  return [
    {
      id: `light_${light.id}_dim`,
      source: "light",
      sourceId: light.id,
      radius: dimRadius,
      lightLevel: "dim",
      color: light.color,
      opacity: Math.max(0.03, Math.min(0.45, (light.intensity ?? 0.28) * 0.55)),
      lightingEffect: light.kind ?? "light",
      magical: Boolean(light.magical),
      points: computeVisibilityPolygon(lightOcclusionScene(scene, light), { x: light.x, y: light.y }, dimRadius)
    },
    {
      id: `light_${light.id}_bright`,
      source: "light",
      sourceId: light.id,
      radius: brightRadius,
      lightLevel: "bright",
      color: light.color,
      opacity: Math.max(0.08, Math.min(0.7, light.intensity ?? 0.28)),
      lightingEffect: light.kind ?? "light",
      magical: Boolean(light.magical),
      points: computeVisibilityPolygon(lightOcclusionScene(scene, light), { x: light.x, y: light.y }, brightRadius)
    }
  ];
}

/** Outdoor light is illumination only. Keep token sight, darkness, roofs
 * and authored fog on the normal visibility path for every viewer. The
 * tint is drawn separately, behind the grid, counters and structures. */
export function computeSceneLightPolygons(scene: Pick<Scene, "id" | "width" | "height" | "walls" | "lights" | "visibilityMode" | "daylight">) {
  const polygons = scene.lights.flatMap((light) => computeLightVisionPolygons(scene, light));
  const { id, width, height, daylight } = scene;
  if (scene.visibilityMode === "dynamic" && (daylight === "day" || daylight === "dusk")) {
    polygons.push({
      id: "daylight_" + id, source: "light", sourceId: id, lightingEffect: "light", opacity: 0,
      lightLevel: daylight === "day" ? "bright" : "dim",
      points: [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }],
    });
  }
  return polygons;
}

export function computeFogRevealPolygon(scene: Pick<Scene, "width" | "height">, fog: FogRegion): VisionPolygon | undefined {
  if (fog.hidden) return undefined;
  const points = fog.shape === "polygon" && fog.points?.length ? computePolygonRegion(scene, fog.points) : computeCirclePolygon(scene, { x: fog.x, y: fog.y }, fog.radius);
  if (points.length < 3) return undefined;
  return {
    id: `fog_${fog.id}`,
    source: "fog",
    sourceId: fog.id,
    mode: fog.mode ?? "reveal",
    radius: fog.radius,
    points
  };
}

export function computeVisibilityPolygon(scene: Pick<Scene, "width" | "height" | "walls">, origin: VisionPoint, radius: number): VisionPoint[] {
  if (radius <= 0) return [];
  // Walls wholly outside the radius can never stop a ray, so skip them; this keeps
  // large maps cheap because each source only pays for walls near it.
  const segments = sceneBounds(scene.width, scene.height);
  const boundaries: VisionPoint[] = [];
  for (const wall of scene.walls) {
    const effect = sightBarrier(wall, origin);
    if (effect === false) continue;
    if (effect !== true) { boundaries.push(effect); continue; }
    const segment = { a: { x: wall.x1, y: wall.y1 }, b: { x: wall.x2, y: wall.y2 } };
    if (segmentWithinRadius(origin, radius, segment)) segments.push(segment);
  }
  const angles = candidateAngles(origin, segments);
  const lines = segments.map((segment) => prepareLine(origin, segment));
  const bins = indexLines(lines, radius);
  let points = compactPolygon(angles.map((angle) =>
    clampPoint(castRay(origin, radius, angle, bins?.[directionBin(angle)] ?? lines), scene.width, scene.height)));
  for (const normal of boundaries) points = clipHalfPlane(points, origin, normal);
  return points;
}

export function isPointInsideVisionPolygon(point: VisionPoint, polygon: VisionPolygon | VisionPoint[]): boolean {
  const points = Array.isArray(polygon) ? polygon : polygon.points;
  if (points.length < 3) return false;
  let inside = false;
  for (let index = 0; index < points.length; index += 1) {
    const a = points[index]!;
    const b = points[(index + 1) % points.length]!;
    // Only nearby edges can be within the half-pixel tolerance. Check
    // those and count horizontal ray crossings in the same pass.
    if (point.y < Math.min(a.y, b.y) - 1 || point.y > Math.max(a.y, b.y) + 1) continue;
    if (point.x >= Math.min(a.x, b.x) - 1 && point.x <= Math.max(a.x, b.x) + 1 &&
        distanceToSegment(point, a, b) <= 0.5) return true;
    const crosses = b.y > point.y !== a.y > point.y && point.x < ((a.x - b.x) * (point.y - b.y)) / (a.y - b.y) + b.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

export function isPointInsideVisionPolygons(point: VisionPoint, polygons: VisionPolygon[]): boolean {
  return polygons.some((polygon) => isPointInsideVisionPolygon(point, polygon));
}

/** Applies the same visibility rules to server disclosure and player map sampling. */
export function isPointVisibleInSceneVision(point: VisionPoint, options: {
  visibilityMode?: Scene["visibilityMode"];
  fogActive: boolean;
  polygons: readonly VisionPolygon[];
}): boolean {
  const containing = options.polygons.filter((polygon) => isPointInsideVisionPolygon(point, polygon));
  if (containing.some((polygon) => polygon.source === "fog" && polygon.mode === "hide")) return false;
  const ownedVision = containing.filter((polygon) => polygon.source === "token");
  const darkness = containing.filter((polygon) => polygon.lightingEffect === "darkness");
  if (!visionSensesBypassDarkness(ownedVision, darkness)) return false;
  if (options.visibilityMode === "dynamic") {
    if (ownedVision.length === 0) return false;
    return ownedVision.some((polygon) => visionSenseBypassesAmbientDarkness(polygon.senseType)) ||
      containing.some((polygon) => polygon.source === "light" && polygon.lightingEffect !== "darkness");
  }
  return !options.fogActive || containing.some((polygon) => polygon.source !== "light" && polygon.mode !== "hide");
}

export function visionSenseBypassesAmbientDarkness(senseType: VisionPolygon["senseType"]): boolean {
  return senseType === "darkvision" || senseType === "blindsight" || senseType === "tremorsense" || senseType === "truesight";
}

export function visionSensesBypassDarkness(visionPolygons: ReadonlyArray<Pick<VisionPolygon, "senseType">>, darknessPolygons: ReadonlyArray<Pick<VisionPolygon, "magical">>): boolean {
  if (darknessPolygons.length === 0) return true;
  const bypassesMagical = visionPolygons.some((polygon) => polygon.senseType === "blindsight" || polygon.senseType === "tremorsense" || polygon.senseType === "truesight");
  return bypassesMagical || (!darknessPolygons.some((polygon) => polygon.magical) && visionPolygons.some((polygon) => polygon.senseType === "darkvision"));
}

export function buildSmoothFogBrushPolygon(scene: Pick<Scene, "width" | "height">, rawPoints: VisionPoint[], options: SmoothFogBrushOptions = {}): { points: VisionPoint[]; radius: number } | undefined {
  const radius = normalizePositiveNumber(options.radius, DEFAULT_BRUSH_RADIUS, Math.max(scene.width, scene.height));
  const maxPolygonPoints = Math.max(12, Math.min(DEFAULT_BRUSH_MAX_POINTS, Math.floor(options.maxPolygonPoints ?? DEFAULT_BRUSH_MAX_POINTS)));
  const minPointDistance = normalizePositiveNumber(options.minPointDistance, Math.max(4, radius * 0.18), Math.max(scene.width, scene.height));
  const smoothingPasses = Math.max(0, Math.min(3, Math.floor(options.smoothingPasses ?? 2)));
  const cleaned = compactStroke(rawPoints.slice(0, DEFAULT_BRUSH_MAX_RAW_POINTS).filter(isFinitePoint).map((point) => clampPoint(point, scene.width, scene.height)), minPointDistance);
  if (cleaned.length === 0) return undefined;
  if (cleaned.length === 1 || pathLength(cleaned) <= radius * 0.35) {
    return { points: limitPolygonPoints(computeCirclePolygon(scene, cleaned[0]!, radius), maxPolygonPoints), radius };
  }

  const smoothed = smoothOpenPolyline(cleaned, smoothingPasses);
  const maxCenterlinePoints = Math.max(2, Math.floor(maxPolygonPoints / 2));
  const centerline = resamplePolyline(smoothed, maxCenterlinePoints);
  if (centerline.length < 2) return { points: limitPolygonPoints(computeCirclePolygon(scene, cleaned[0]!, radius), maxPolygonPoints), radius };

  const left: VisionPoint[] = [];
  const right: VisionPoint[] = [];
  for (let index = 0; index < centerline.length; index += 1) {
    const normal = normalForStrokePoint(centerline, index);
    const point = centerline[index]!;
    left.push(clampPoint({ x: point.x + normal.x * radius, y: point.y + normal.y * radius }, scene.width, scene.height));
    right.push(clampPoint({ x: point.x - normal.x * radius, y: point.y - normal.y * radius }, scene.width, scene.height));
  }

  const polygon = compactPolygon([...left, ...right.reverse()]);
  return polygon.length >= 3 ? { points: limitPolygonPoints(polygon, maxPolygonPoints), radius } : undefined;
}

function computeCirclePolygon(scene: Pick<Scene, "width" | "height">, center: VisionPoint, radius: number): VisionPoint[] {
  const points: VisionPoint[] = [];
  for (let index = 0; index < DEFAULT_CIRCLE_POINTS; index += 1) {
    const angle = (index / DEFAULT_CIRCLE_POINTS) * FULL_CIRCLE;
    points.push(
      clampPoint(
        {
          x: center.x + Math.cos(angle) * radius,
          y: center.y + Math.sin(angle) * radius
        },
        scene.width,
        scene.height
      )
    );
  }
  return compactPolygon(points);
}

function computePolygonRegion(scene: Pick<Scene, "width" | "height">, points: VisionPoint[]): VisionPoint[] {
  return compactPolygon(points.map((point) => clampPoint(point, scene.width, scene.height)));
}

function candidateAngles(origin: VisionPoint, segments: Segment[]): number[] {
  const angles = new Map<number, number>();
  for (let index = 0; index < DEFAULT_RAY_COUNT; index += 1) {
    addAngle(angles, (index / DEFAULT_RAY_COUNT) * FULL_CIRCLE);
  }
  for (const segment of segments) {
    for (const point of [segment.a, segment.b]) {
      const angle = Math.atan2(point.y - origin.y, point.x - origin.x);
      addAngle(angles, angle - ANGLE_EPSILON);
      addAngle(angles, angle);
      addAngle(angles, angle + ANGLE_EPSILON);
    }
  }
  return [...angles.values()].sort((a, b) => a - b);
}

function addAngle(angles: Map<number, number>, angle: number): void {
  const normalized = normalizeAngle(angle);
  angles.set(Math.round(normalized * 1_000_000), normalized);
}

function normalizeAngle(angle: number): number {
  const normalized = angle % FULL_CIRCLE;
  return normalized < 0 ? normalized + FULL_CIRCLE : normalized;
}

/** The offset, direction and numerator for a wall are constant for
 * every ray from this eye. Keep the inner loop allocation-free. */
function prepareLine(origin: VisionPoint, { a, b }: Segment) {
  const ax = a.x - origin.x, ay = a.y - origin.y;
  const dx = b.x - a.x, dy = b.y - a.y;
  return { ax, ay, dx, dy, numerator: ax * dy - ay * dx };
}

/** Bin long casts by direction. Enclose each segment in a circle extended
 * by the accepted endpoint and ray tolerances. A ray hitting the segment
 * has to pass through the circle. Keep all directions when the source is
 * inside it, e.g. a lamp exactly on a shared corner. */
const DIRECTION_BINS = 64;
const directionBin = (angle: number) => Math.floor(angle * (DIRECTION_BINS / FULL_CIRCLE));
function indexLines(lines: ReturnType<typeof prepareLine>[], radius: number) {
  if (lines.length < 32) return;
  const bins: (typeof lines)[] = Array.from({ length: DIRECTION_BINS }, () => []);
  for (const line of lines) {
    const cx = line.ax + line.dx / 2, cy = line.ay + line.dy / 2;
    const distance = Math.hypot(cx, cy);
    const reach = Math.hypot(line.dx, line.dy) * (.5 + GEOMETRY_EPSILON) + (radius + 1) * GEOMETRY_EPSILON;
    if (distance <= reach) {
      for (const bin of bins) bin.push(line);
    } else {
      const center = Math.atan2(cy, cx);
      const half = Math.asin(reach / distance) + ANGLE_EPSILON;
      const end = directionBin(center + half);
      for (let i = directionBin(center - half); i <= end; i++) bins[(i + DIRECTION_BINS) % DIRECTION_BINS]!.push(line);
    }
  }
  return bins;
}

function castRay(origin: VisionPoint, radius: number, angle: number, lines: ReturnType<typeof prepareLine>[]): VisionPoint {
  const endX = origin.x + Math.cos(angle) * radius;
  const endY = origin.y + Math.sin(angle) * radius;
  const rx = endX - origin.x, ry = endY - origin.y;
  let closest = 1;
  for (const line of lines) {
    const denominator = rx * line.dy - ry * line.dx;
    if (Math.abs(denominator) < GEOMETRY_EPSILON) continue;
    const t = line.numerator / denominator;
    if (t < -GEOMETRY_EPSILON || t >= closest) continue;
    const u = (line.ax * ry - line.ay * rx) / denominator;
    if (u >= -GEOMETRY_EPSILON && u <= 1 + GEOMETRY_EPSILON) closest = t;
  }
  return closest === 1 ? { x: endX, y: endY } : { x: origin.x + rx * closest, y: origin.y + ry * closest };
}

function sceneBounds(width: number, height: number): Segment[] {
  return [
    { a: { x: 0, y: 0 }, b: { x: width, y: 0 } },
    { a: { x: width, y: 0 }, b: { x: width, y: height } },
    { a: { x: width, y: height }, b: { x: 0, y: height } },
    { a: { x: 0, y: height }, b: { x: 0, y: 0 } }
  ];
}

function segmentWithinRadius(origin: VisionPoint, radius: number, segment: Segment): boolean {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((origin.x - segment.a.x) * dx + (origin.y - segment.a.y) * dy) / lengthSquared));
  return distance(origin, { x: segment.a.x + dx * t, y: segment.a.y + dy * t }) <= radius + 1;
}

export function wallBlocksVision(wall: Pick<Wall, "blocksVision" | "kind" | "open" | "locked" | "concealed">): boolean {
  if (wall.concealed) return true;
  if ((wall.kind === "door" && !wall.locked || wall.kind === "window") && wall.open) return false;
  return wall.blocksVision;
}

type WallLine = Pick<Wall, "x1" | "x2" | "y1" | "y2" | "blocksVisionFrom" | "concealed">;

/** The arrow points in the direction a ray can travel, towards the side
 * that cannot see back. Map Y increases downwards. */
export function wallSightDirection(wall: WallLine): VisionPoint | undefined {
  if (wall.concealed) return;
  if (wall.blocksVisionFrom !== "left" && wall.blocksVisionFrom !== "right") return;
  const dx = wall.x2 - wall.x1, dy = wall.y2 - wall.y1;
  const length = Math.hypot(dx, dy);
  if (!Number.isFinite(length) || length <= .5) return;
  const scale = (wall.blocksVisionFrom === "left" ? 1 : -1) / length;
  return { x: dy * scale, y: -dx * scale };
}

export function validWallSight(wall: WallLine & Pick<Wall, "blocksVision">): boolean {
  return wall.blocksVisionFrom === undefined || wall.blocksVisionFrom === "both" ||
    (wall.blocksVision === true && [wall.x1, wall.y1, wall.x2, wall.y2].every(Number.isFinite) && !!wallSightDirection(wall));
}

/** Evaluate a wall once per source, before casting rays. An eye or lamp
 * exactly on the span (including a shared endpoint) keeps only the forward
 * half plane. Beyond either end a collinear source has no crossing. */
function sightBarrier(wall: Wall, origin: VisionPoint): boolean | VisionPoint {
  if (!wallBlocksVision(wall)) return false;
  const dx = wall.x2 - wall.x1, dy = wall.y2 - wall.y1;
  const squared = dx * dx + dy * dy;
  if (!(squared > .25)) return false;
  const normal = wallSightDirection(wall);
  if (!normal) return true;
  const x = origin.x - wall.x1, y = origin.y - wall.y1;
  const side = x * normal.x + y * normal.y;
  if (Math.abs(side) > GEOMETRY_EPSILON) return side > 0;
  const along = x * dx + y * dy;
  return along >= -GEOMETRY_EPSILON && along <= squared + GEOMETRY_EPSILON ? normal : false;
}

/** Directional test for an existing segment intersection or handle trace. */
export function wallBlocksSightFrom(wall: Wall, origin: VisionPoint, target: VisionPoint): boolean {
  const effect = sightBarrier(wall, origin);
  return typeof effect === "boolean" ? effect :
    (target.x - origin.x) * effect.x + (target.y - origin.y) * effect.y < -GEOMETRY_EPSILON;
}

function clampPoint(point: VisionPoint, width: number, height: number): VisionPoint {
  return {
    x: Math.max(0, Math.min(width, point.x)),
    y: Math.max(0, Math.min(height, point.y))
  };
}

function isFinitePoint(point: unknown): point is VisionPoint {
  return typeof point === "object" && point !== null && "x" in point && "y" in point && Number.isFinite((point as VisionPoint).x) && Number.isFinite((point as VisionPoint).y);
}

function normalizePositiveNumber(value: number | undefined, fallback: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return fallback;
  return Math.max(1, Math.min(max, value));
}

function normalizedLightRadius(value: number | undefined): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return undefined;
  return value;
}

function compactStroke(points: VisionPoint[], minPointDistance: number): VisionPoint[] {
  const compacted: VisionPoint[] = [];
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const previous = compacted.at(-1);
    if (!previous || Math.hypot(previous.x - point.x, previous.y - point.y) >= minPointDistance) compacted.push(roundPoint(point));
  }
  const last = points.at(-1);
  const previous = compacted.at(-1);
  if (last && previous && Math.hypot(previous.x - last.x, previous.y - last.y) >= 1) compacted.push(roundPoint(last));
  return compacted;
}

function limitPolygonPoints(points: VisionPoint[], maxPoints: number): VisionPoint[] {
  if (points.length <= maxPoints) return points;
  const limited: VisionPoint[] = [];
  for (let index = 0; index < maxPoints; index += 1) {
    limited.push(points[Math.floor((index / maxPoints) * points.length)]!);
  }
  return limited;
}

function smoothOpenPolyline(points: VisionPoint[], passes: number): VisionPoint[] {
  let smoothed = points;
  for (let pass = 0; pass < passes; pass += 1) {
    if (smoothed.length < 3) break;
    const next: VisionPoint[] = [smoothed[0]!];
    for (let index = 0; index < smoothed.length - 1; index += 1) {
      const a = smoothed[index]!;
      const b = smoothed[index + 1]!;
      next.push(roundPoint({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }));
      next.push(roundPoint({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 }));
    }
    next.push(smoothed.at(-1)!);
    smoothed = next;
  }
  return smoothed;
}

function resamplePolyline(points: VisionPoint[], maxPoints: number): VisionPoint[] {
  if (points.length <= maxPoints) return points.map(roundPoint);
  const totalLength = pathLength(points);
  if (totalLength <= 0) return [roundPoint(points[0]!)];
  const resampled: VisionPoint[] = [roundPoint(points[0]!)];
  let segmentIndex = 0;
  let segmentStartDistance = 0;
  for (let sampleIndex = 1; sampleIndex < maxPoints - 1; sampleIndex += 1) {
    const targetDistance = (totalLength * sampleIndex) / (maxPoints - 1);
    while (segmentIndex < points.length - 2) {
      const segmentLength = distance(points[segmentIndex]!, points[segmentIndex + 1]!);
      if (segmentStartDistance + segmentLength >= targetDistance) break;
      segmentStartDistance += segmentLength;
      segmentIndex += 1;
    }
    const a = points[segmentIndex]!;
    const b = points[segmentIndex + 1]!;
    const segmentLength = Math.max(distance(a, b), GEOMETRY_EPSILON);
    const t = Math.max(0, Math.min(1, (targetDistance - segmentStartDistance) / segmentLength));
    resampled.push(roundPoint({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }));
  }
  resampled.push(roundPoint(points.at(-1)!));
  return resampled;
}

function pathLength(points: VisionPoint[]): number {
  let total = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    total += distance(points[index]!, points[index + 1]!);
  }
  return total;
}

function normalForStrokePoint(points: VisionPoint[], index: number): VisionPoint {
  const previous = points[Math.max(0, index - 1)]!;
  const next = points[Math.min(points.length - 1, index + 1)]!;
  const dx = next.x - previous.x;
  const dy = next.y - previous.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: -dy / length, y: dx / length };
}

function distance(a: VisionPoint, b: VisionPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function compactPolygon(points: VisionPoint[]): VisionPoint[] {
  const compacted: VisionPoint[] = [];
  for (const point of points) {
    const previous = compacted.at(-1);
    if (!previous || Math.hypot(previous.x - point.x, previous.y - point.y) > 0.5) compacted.push(roundPoint(point));
  }
  const first = compacted[0];
  const last = compacted.at(-1);
  if (first && last && Math.hypot(first.x - last.x, first.y - last.y) <= 0.5) compacted.pop();
  return compacted;
}

function roundPoint(point: VisionPoint): VisionPoint {
  return {
    x: Math.round(point.x * 1000) / 1000,
    y: Math.round(point.y * 1000) / 1000
  };
}

export function distanceToSegment(point: VisionPoint, a: VisionPoint, b: VisionPoint): number {
  const lengthSquared = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  if (lengthSquared === 0) return Math.hypot(point.x - a.x, point.y - a.y);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / lengthSquared));
  return Math.hypot(point.x - (a.x + (b.x - a.x) * t), point.y - (a.y + (b.y - a.y) * t));
}
