import {
  clipMapSegment, foundryLimits, isGridType, MAX_SCENE_LIGHTS, MAX_SCENE_WALLS,
  type FoundryScene, type GridType, type VisionPoint
} from "@open-tabletop/core";
import { array, fields, number, numeric, sourceId, type ArtResolver, type Fields, type ReviewNotes, type WorldChoices } from "./foundry-world-source.js";

const gridTypes: GridType[] = ["gridless", "square", "hex-pointy", "hex-pointy", "hex-flat", "hex-flat"];

function gridSettings(record: Fields, notes: ReviewNotes) {
  const grid = fields(record.grid);
  notes.fields(grid, "grid.", ["type", "size", "distance", "alpha", "offsetX", "offsetY"]);
  const kind = grid.type ?? record.gridType ?? 1;
  const gridType = isGridType(kind) ? kind : gridTypes[Number(kind)] ?? "square";
  if (!isGridType(kind) && !gridTypes[Number(kind)]) notes.warn("Unrecognized grid type. Check the square grid before play.");
  const gridSize = number(grid.size, number(record.grid, 100));
  const distance = number(grid.distance, number(record.gridDistance, 5));
  if (gridSize < 1 || gridSize > 4096 || distance <= 0) throw new Error("Check grid size and distance per cell.");
  const x = number(grid.offsetX, number(record.shiftX)) + (Number(kind) === 3 ? gridSize / 2 : 0);
  const y = number(grid.offsetY, number(record.shiftY)) + (Number(kind) === 5 ? gridSize / 2 : 0);
  const gridOrigin = x || y ? { x: x % gridSize, y: y % gridSize } : undefined;
  const showGrid = gridType !== "gridless" && (grid.alpha ?? record.gridAlpha) !== 0;
  return { gridSize, gridType, gridOrigin, showGrid, pixelsPerUnit: gridSize / distance };
}

function wallProperties(wall: Fields, notes: ReviewNotes) {
  const door = number(wall.door);
  if (door === 2) {
    notes.warn("Secret doors arrive closed and concealed. Reveal them in Walls & lights when discovered.");
    return { kind: "door" as const, concealed: true, locked: wall.ds === 2, open: false, blocksMovement: true, blocksVision: true };
  }
  if (door === 1) {
    const open = wall.ds === 1;
    return { kind: "door" as const, locked: wall.ds === 2, open, blocksMovement: true, blocksVision: true };
  }
  const blocksVision = (wall.sight ?? wall.sense) !== 0;
  const blocksMovement = wall.move !== 0;
  if (!blocksMovement && !blocksVision) return;
  if (numeric(wall.sight) && ![0, 20].includes(wall.sight)) notes.warn("Limited or proximity sight walls use ordinary sight blocking.");
  return { kind: blocksVision ? "wall" as const : "window" as const, blocksVision, blocksMovement };
}

function colorValue(input: unknown) {
  if (typeof input === "string" && /^#?[0-9a-f]{6}$/i.test(input)) return "#" + input.replace(/^#/, "");
  if (numeric(input) && Number.isInteger(input) && input >= 0 && input <= 0xffffff) return "#" + input.toString(16).padStart(6, "0");
}

export function convertFoundryScene(
  record: Fields, name: string, notes: ReviewNotes, choices: WorldChoices, art: ArtResolver
): FoundryScene {
  notes.fields(record, "", [
    "name", "width", "height", "grid", "gridType", "gridDistance", "gridAlpha", "shiftX", "shiftY", "padding", "dimensions",
    "img", "background", "foreground", "tokenVision", "walls", "lights", "ambientLights", "tiles", "tokens"
  ]);
  const dimensions = fields(record.dimensions);
  notes.fields(dimensions, "dimensions.", ["sceneWidth", "sceneHeight", "sceneX", "sceneY"]);
  const width = number(record.width, number(dimensions.sceneWidth));
  const height = number(record.height, number(dimensions.sceneHeight));
  if (width < 1 || height < 1 || width > foundryLimits.dimension || height > foundryLimits.dimension) {
    throw new Error("Scene width and height must be between 1 and 32,768 pixels.");
  }
  const { pixelsPerUnit, ...grid } = gridSettings(record, notes);
  const { gridSize } = grid;
  const padding = Math.max(0, number(record.padding));
  const inset = (size: number, explicit: unknown) => choices.subtractPadding
    ? number(explicit, Math.ceil(size * padding / gridSize) * gridSize) : 0;
  const dx = inset(width, dimensions.sceneX), dy = inset(height, dimensions.sceneY);
  if (dx || dy) notes.warn(`Removed ${dx} × ${dy} px of scene padding from page coordinates. Check alignment.`);
  const background = fields(record.background);
  notes.fields(background, "background.", ["src"]);
  const backgroundAssetId = art(background.src ?? record.img, name + " map", notes);
  const scene: FoundryScene = {
    width, height, ...grid, backgroundAssetId, visibilityMode: record.tokenVision === false ? "fog" : "dynamic",
    walls: [], lights: [], tiles: [], tokens: []
  };
  if (scene.visibilityMode === "fog") notes.warn("This scene has no token vision. Place fog before activation to conceal secret areas.");

  const mapPoint = (x: unknown, y: unknown) => ({ x: number(x, NaN) - dx, y: number(y, NaN) - dy });
  const inside = ({ x, y }: VisionPoint, w = 0, h = 0) => x >= 0 && y >= 0 && x + w <= width && y + h <= height;
  function layers(key: string, include: boolean, limit: number) {
    const input = array(record[key]);
    if (!include && input.length) notes.warn(`Omitted ${input.length} ${key} by request.`);
    if (!include) return [];
    if (input.length > limit) throw new Error(`This scene has ${input.length} ${key}. Omit this layer or reduce it to ${limit}.`);
    return input.map(fields);
  }

  for (const wall of layers("walls", choices.walls, MAX_SCENE_WALLS)) {
    notes.fields(wall, "walls.", ["c", "door", "ds", "sight", "sense", "move"]);
    const c = array(wall.c);
    if (c.length !== 4 || !c.every(numeric)) { notes.warn("Skipped a wall with missing endpoints."); continue; }
    const a = mapPoint(c[0], c[1]), b = mapPoint(c[2], c[3]);
    const clipped = clipMapSegment(a, b, width, height);
    const properties = wallProperties(wall, notes);
    if (!clipped || !properties || (a.x === b.x && a.y === b.y) ||
        (properties.concealed && Math.hypot(clipped.b.x - clipped.a.x, clipped.b.y - clipped.a.y) <= .5)) {
      notes.warn("Skipped an off-map, empty or nonblocking wall.");
      continue;
    }
    if (!inside(a) || !inside(b)) notes.warn("Clipped wall segments to the image bounds.");
    scene.walls.push({ ...properties, x1: clipped.a.x, y1: clipped.a.y, x2: clipped.b.x, y2: clipped.b.y });
  }

  for (const light of layers("lights" in record ? "lights" : "ambientLights", choices.lights, MAX_SCENE_LIGHTS)) {
    const modern = Boolean(light.config);
    const config = modern ? fields(light.config) : light;
    const keys = ["dim", "bright", "angle", "color", "luminosity", "negative", "alpha"];
    notes.fields(light, "lights.", ["x", "y", "hidden", "walls", "config", ...(modern ? [] : keys)]);
    if (modern) notes.fields(config, "lights.config.", keys);
    const point = mapPoint(light.x, light.y);
    const brightRadius = Math.abs(number(config.bright)) * pixelsPerUnit;
    const dimRadius = Math.abs(number(config.dim)) * pixelsPerUnit;
    const radius = Math.max(dimRadius, brightRadius);
    if (light.hidden || !inside(point) || radius < .01) { notes.warn("Skipped a hidden, off-map or zero-range light."); continue; }
    if (config.angle !== undefined && config.angle !== 360) notes.warn("Directional lights become circular sources.");
    const darkness = config.negative === true || number(config.luminosity) < 0 || number(config.dim) < 0 || number(config.bright) < 0;
    const color = colorValue(config.color);
    if (config.color && !color) notes.warn("Unsupported light color replaced with white.");
    scene.lights.push({
      ...point, kind: darkness ? "darkness" : "light", color: color ?? "#ffffff", radius, brightRadius, dimRadius,
      intensity: Math.min(1, Math.max(0, number(config.alpha, 1))), shadows: light.walls !== false
    });
  }

  if (record.foreground && choices.tiles) {
    const imageAssetId = art(record.foreground, name + " foreground", notes);
    if (imageAssetId) scene.tiles.push({ x: 0, y: 0, width, height, imageAssetId, hidden: false, label: "Foreground" });
  }
  for (const tile of layers("tiles", choices.tiles, foundryLimits.tiles - scene.tiles.length)) {
    notes.fields(tile, "tiles.", ["name", "texture", "img", "x", "y", "width", "height", "rotation", "hidden"]);
    notes.fields(fields(tile.texture), "tiles.texture.", ["src"]);
    const point = mapPoint(tile.x, tile.y);
    const w = number(tile.width), h = number(tile.height);
    if (!inside(point, w, h) || w < 1 || h < 1 || number(tile.rotation) % 360) {
      notes.warn("Skipped a rotated, off-map or empty tile.");
      continue;
    }
    const imageAssetId = art(fields(tile.texture).src ?? tile.img, name + " tile", notes);
    if (!imageAssetId) { notes.warn("Only tiles with a matching campaign image can be placed."); continue; }
    scene.tiles.push({
      ...point, width: w, height: h, imageAssetId,
      hidden: Boolean(tile.hidden), label: notes.text(tile.name, "Tile name", 60) || "Imported tile"
    });
  }

  for (const token of layers("tokens", choices.tokens, foundryLimits.tokens)) {
    notes.fields(token, "tokens.", [
      "name", "x", "y", "width", "height", "rotation", "texture", "img", "actorId", "hidden", "locked", "disposition", "sight", "vision", "brightSight", "dimSight"
    ]);
    const texture = fields(token.texture), sight = fields(token.sight);
    notes.fields(texture, "tokens.texture.", ["src"]);
    notes.fields(sight, "tokens.sight.", ["enabled", "range"]);
    const point = mapPoint(token.x, token.y);
    const w = number(token.width, 1) * gridSize, h = number(token.height, 1) * gridSize;
    if (!inside(point, w, h) || w < 1 || h < 1) { notes.warn("Skipped an off-map or empty token."); continue; }
    const label = notes.text(token.name, "Token name", 160) || "Imported token";
    const disposition = number(token.disposition);
    const range = Math.max(0, number(sight.range), number(token.brightSight), number(token.dimSight));
    const actorSourceId = sourceId(token.actorId);
    if (token.actorId && !actorSourceId) notes.warn("A token had an invalid actor reference and will be unlinked.");
    scene.tokens.push({
      ...point, name: label, width: w, height: h, rotation: ((number(token.rotation) % 360) + 360) % 360,
      hidden: Boolean(token.hidden), locked: Boolean(token.locked), visionEnabled: (sight.enabled ?? token.vision) === true,
      visionRadius: range * pixelsPerUnit, disposition: disposition < 0 ? "hostile" : disposition > 0 ? "friendly" : "neutral",
      actorSourceId, imageAssetId: art(texture.src ?? token.img, label + " token", notes)
    });
  }
  return scene;
}
