/**
 * Lets the AI look at a battle map. A picture alone says nothing about cells, so the map is drawn with numbered
 * rows and columns, and the model says which cells a creature can stand on. Placement follows that answer.
 */
import type { AiProvider, AiProviderRequest } from "@open-tabletop/ai-core";
import { type Scene, sceneGridOrigin, sceneGridSize, type Token, type VisionPoint } from "@open-tabletop/core";
import sharp from "sharp";
import { parseFirstJsonObject } from "./app-values.js";
import { isRecord } from "./route-input.js";

type MapScene = Pick<Scene, "width" | "height" | "gridSize" | "gridType" | "gridOrigin">;

export interface MapReading {
  assetId: string;
  /** Scene cells along one side of each square that was read. More than one on very large maps. */
  step: number;
  /** One string per row. "." can be stood on, "~" is water, a drop or fire, "#" is solid. */
  rows: string[];
  party?: { column: number; row: number };
  enemies?: { column: number; row: number };
}

export interface MapSquares {
  x: number;
  y: number;
  size: number;
  step: number;
  columns: number;
  rows: number;
}

const maxColumns = 36;
const maxRows = 30;

/** The squares the model is asked about. They follow the grid; very large maps are read several cells at a time. */
export function mapSquares(scene: MapScene): MapSquares {
  const cell = sceneGridSize(scene);
  const origin = sceneGridOrigin(scene);
  const start = (value: number) => ((value % cell) + cell) % cell;
  const x = start(origin.x);
  const y = start(origin.y);
  const across = Math.max(1, Math.floor((scene.width - x) / cell));
  const down = Math.max(1, Math.floor((scene.height - y) / cell));
  const step = Math.max(1, Math.ceil(Math.max(across / maxColumns, down / maxRows)));
  return { x, y, size: cell * step, step, columns: Math.ceil(across / step), rows: Math.ceil(down / step) };
}

/** Digits as 3 × 5 dots, so labels need no fonts on the server. */
const digits = [
  "111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001",
  "111100111001111", "111100111101111", "111001001001001", "111101111101111", "111101111001111",
];

function numberSvg(value: number, centerX: number, centerY: number, dot: number, color: string): string {
  const text = String(value);
  const width = text.length * 4 - 1;
  const left = centerX - (width * dot) / 2;
  const top = centerY - (5 * dot) / 2;
  let marks = "";
  for (const [place, character] of [...text].entries()) {
    for (const [index, on] of [...digits[Number(character)]!].entries()) {
      if (on === "1") marks += `M${left + (place * 4 + (index % 3)) * dot} ${top + Math.floor(index / 3) * dot}h${dot}v${dot}h${-dot}z`;
    }
  }
  return `<path d="${marks}" fill="${color}"/>`;
}

const margin = 34;
const longestSide = 1_600;

export interface MapPicture {
  body: Buffer;
  mimeType: "image/png";
  width: number;
  height: number;
}

type PicturedToken = Pick<Token, "x" | "y" | "width" | "height" | "disposition">;

/** The map with numbered rows and columns. Tokens are rings numbered from 1, in the order given. */
export async function drawMapPicture(scene: MapScene, map: Buffer | undefined, tokens: PicturedToken[] = []): Promise<MapPicture> {
  const scale = Math.min(1.5, longestSide / Math.max(scene.width, scene.height));
  const width = Math.max(1, Math.round(scene.width * scale));
  const height = Math.max(1, Math.round(scene.height * scale));
  const squares = mapSquares(scene);
  const size = squares.size * scale;
  const left = squares.x * scale;
  const top = squares.y * scale;
  let lines = "";
  for (let column = 0; column <= squares.columns; column++) lines += `<path d="M${left + column * size} 0V${height}" stroke-width="${column % 5 ? 1 : 2.5}"/>`;
  for (let row = 0; row <= squares.rows; row++) lines += `<path d="M0 ${top + row * size}H${width}" stroke-width="${row % 5 ? 1 : 2.5}"/>`;
  const rings = tokens.map((token, index) => {
    const x = (token.x + token.width / 2) * scale;
    const y = (token.y + token.height / 2) * scale;
    const radius = Math.max(7, (Math.min(token.width, token.height) / 2) * scale - 1);
    const color = token.disposition === "hostile" ? "#d3222a" : token.disposition === "friendly" ? "#1763d1" : "#6b6b6b";
    return `<circle cx="${x}" cy="${y}" r="${radius}" fill="${color}" fill-opacity=".85" stroke="#fff" stroke-width="2.5"/>${numberSvg(index + 1, x, y, Math.max(2, radius / 6), "#fff")}`;
  }).join("");
  const overlay = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g stroke="#fff" stroke-opacity=".7">${lines}</g>${rings}</svg>`;
  const every = Math.max(1, Math.ceil(26 / size));
  let labels = "";
  for (let column = 0; column < squares.columns; column += every) {
    for (const y of [margin / 2, margin * 1.5 + height]) labels += numberSvg(column, margin + left + (column + 0.5) * size, y, 3, "#fff");
  }
  for (let row = 0; row < squares.rows; row += every) {
    for (const x of [margin / 2, margin * 1.5 + width]) labels += numberSvg(row, x, margin + top + (row + 0.5) * size, 3, "#fff");
  }
  const full = { width: width + margin * 2, height: height + margin * 2 };
  const frame = `<svg xmlns="http://www.w3.org/2000/svg" width="${full.width}" height="${full.height}">${labels}</svg>`;
  const picture = map
    ? await sharp(map, { limitInputPixels: 80_000_000 }).rotate().resize(width, height, { fit: "fill" }).flatten({ background: "#3b3b3b" }).toBuffer()
    : await sharp({ create: { width, height, channels: 3, background: "#7a7568" } }).png().toBuffer();
  const body = await sharp({ create: { ...full, channels: 3, background: "#111" } })
    .composite([{ input: picture, left: margin, top: margin }, { input: Buffer.from(overlay), left: margin, top: margin }, { input: Buffer.from(frame), left: 0, top: 0 }])
    .png({ palette: true, quality: 85 })
    .toBuffer();
  return { body, mimeType: "image/png", ...full };
}

export function mapReadingPrompt(scene: MapScene): string {
  const { columns, rows } = mapSquares(scene);
  return [
    `The attached picture is a top-down battle map for a tabletop game, divided into ${columns} columns (0 to ${columns - 1}, left to right) and ${rows} rows (0 to ${rows - 1}, top to bottom). The numbers around the edge name them.`,
    "Say what each square holds, judged by what covers most of it:",
    '"." a walking creature can stand there: ground, floor, stairs, a road, shallow mud, and the deck of any bridge, dock, raft or ledge.',
    '"~" a creature standing there would swim, sink, fall or burn: a river, lake, sea, chasm, pit, open air beside a bridge, or lava.',
    '"#" nothing can stand there: a solid wall, cliff face, boulder, large tree trunk or building without a visible floor.',
    'Then choose where a fight should start: "party" is the square in the middle of an open area where the heroes arrive, and "enemies" one where their opponents wait. Put them on opposite sides of the main feature, such as the two banks of a river, each on "." with "." around it, and about 6 to 12 squares apart when the map allows it.',
    `Return JSON only: {"rows":["${rows} strings of exactly ${columns} characters each, top row first"],"party":{"column":0,"row":0},"enemies":{"column":0,"row":0}}`,
  ].join("\n");
}

function readMark(value: unknown, squares: MapSquares): MapReading["party"] {
  if (!isRecord(value)) return undefined;
  const { column, row } = value;
  if (!Number.isInteger(column) || !Number.isInteger(row)) return undefined;
  const mark = { column: column as number, row: row as number };
  return mark.column >= 0 && mark.column < squares.columns && mark.row >= 0 && mark.row < squares.rows ? mark : undefined;
}

/** Reads the model's answer. One that does not cover the map, or leaves nowhere to stand, is no use and is dropped. */
export function parseMapReading(answer: string, scene: MapScene, assetId: string): MapReading | undefined {
  const parsed = parseFirstJsonObject(answer);
  if (!isRecord(parsed) || !Array.isArray(parsed.rows)) return undefined;
  const squares = mapSquares(scene);
  const given = parsed.rows.filter((row): row is string => typeof row === "string").map((row) => row.replace(/[^.~#]/g, ""));
  // Counting to 36 is where models slip. A row or a column too many or too few is still a good reading.
  if (Math.abs(given.length - squares.rows) > 1 || given.some((row) => Math.abs(row.length - squares.columns) > 2)) return undefined;
  const rows = Array.from({ length: squares.rows }, (_, index) => {
    const row = given[Math.min(index, given.length - 1)]!;
    return row.slice(0, squares.columns).padEnd(squares.columns, row.at(-1) ?? ".");
  });
  const standable = rows.join("").replace(/[^.]/g, "").length;
  if (standable < Math.max(4, squares.columns * squares.rows * 0.05)) return undefined;
  const party = readMark(parsed.party, squares);
  const enemies = readMark(parsed.enemies, squares);
  return { assetId, step: squares.step, rows, ...(party ? { party } : {}), ...(enemies ? { enemies } : {}) };
}

/** A reading saved with the scene, as long as it is about the map the scene shows now. */
export function savedMapReading(scene: Pick<Scene, "backgroundAssetId" | "metadata"> & MapScene): MapReading | undefined {
  const saved = scene.metadata?.mapReading;
  if (!isRecord(saved) || saved.assetId !== scene.backgroundAssetId || !Array.isArray(saved.rows)) return undefined;
  const squares = mapSquares(scene);
  const reading = saved as unknown as MapReading;
  return reading.step === squares.step && reading.rows.length === squares.rows && reading.rows.every((row) => typeof row === "string" && row.length === squares.columns) ? reading : undefined;
}

export interface Footprint { x: number; y: number; width: number; height: number }

/** What a creature would stand on: the worst square any part of its footprint covers. */
export function groundUnder(scene: MapScene, reading: MapReading, footprint: Footprint): "clear" | "hazard" | "solid" {
  const squares = mapSquares(scene);
  // Edges that only touch the next square do not count as standing on it.
  const inset = Math.min(1, footprint.width / 4, footprint.height / 4);
  const index = (value: number, start: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor((value - start) / squares.size)));
  const from = { column: index(footprint.x + inset, squares.x, squares.columns), row: index(footprint.y + inset, squares.y, squares.rows) };
  const to = { column: index(footprint.x + footprint.width - inset, squares.x, squares.columns), row: index(footprint.y + footprint.height - inset, squares.y, squares.rows) };
  let ground: "clear" | "hazard" | "solid" = "clear";
  for (let row = from.row; row <= to.row; row++) {
    for (let column = from.column; column <= to.column; column++) {
      const mark = reading.rows[row]?.[column];
      if (mark === "#") return "solid";
      if (mark === "~") ground = "hazard";
    }
  }
  return ground;
}

export function markPoint(scene: MapScene, mark: { column: number; row: number }): VisionPoint {
  const squares = mapSquares(scene);
  return { x: squares.x + (mark.column + 0.5) * squares.size, y: squares.y + (mark.row + 0.5) * squares.size };
}

export function footprintsOverlap(left: Footprint, right: Footprint): boolean {
  return left.x < right.x + right.width - 0.5 && right.x < left.x + left.width - 0.5 && left.y < right.y + right.height - 0.5 && right.y < left.y + left.height - 0.5;
}

/** The free place nearest to where a creature was meant to go, moving it by whole cells. Stays put when there is none. */
export function settleFootprint(scene: MapScene, wanted: Footprint, taken: Footprint[], reading?: MapReading, allowHazard = false): Footprint {
  const size = sceneGridSize(scene);
  const free = (spot: Footprint) => spot.x >= 0 && spot.y >= 0 && spot.x + spot.width <= scene.width && spot.y + spot.height <= scene.height
    && !taken.some((other) => footprintsOverlap(spot, other));
  const suits = (spot: Footprint) => {
    if (!reading) return true;
    const ground = groundUnder(scene, reading, spot);
    return ground === "clear" || (allowHazard && ground === "hazard");
  };
  if (free(wanted) && suits(wanted)) return wanted;
  const reach = Math.min(60, Math.ceil(Math.max(scene.width, scene.height) / size));
  let best: { spot: Footprint; distance: number } | undefined;
  for (let ring = 1; ring <= reach; ring++) {
    if (best && ring * ring > best.distance) break;
    for (let down = -ring; down <= ring; down++) {
      const edge = Math.abs(down) === ring;
      for (let across = -ring; across <= ring; across += edge ? 1 : ring * 2) {
        const distance = across * across + down * down;
        if (best && distance >= best.distance) continue;
        const spot = { ...wanted, x: wanted.x + across * size, y: wanted.y + down * size };
        if (free(spot) && suits(spot)) best = { spot, distance };
      }
    }
  }
  return best?.spot ?? wanted;
}

const readingTimeoutMs = 3 * 60_000;

/** Asks the campaign's AI to read the map. Any failure means placing without it, never a failed job. */
export async function readMapWithAi(input: {
  provider: AiProvider | undefined; scene: MapScene & { campaignId: string }; assetId: string; map: Buffer;
  model: Pick<AiProviderRequest, "model" | "preferredModel">; signal?: AbortSignal;
}): Promise<MapReading | undefined> {
  const { provider, scene } = input;
  if (!provider || provider.id === "unavailable-ai-provider" || scene.width < sceneGridSize(scene) || scene.height < sceneGridSize(scene)) return undefined;
  try {
    const picture = await drawMapPicture(scene, input.map);
    const timeout = AbortSignal.timeout(readingTimeoutMs);
    const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout;
    let answer = "";
    for await (const event of provider.stream({
      threadId: `map-reading-${input.assetId}`,
      messages: [{ role: "user", content: mapReadingPrompt(scene), parts: [{ type: "image_url", imageUrl: `data:${picture.mimeType};base64,${picture.body.toString("base64")}`, mimeType: picture.mimeType, detail: "high" }] }],
      tools: [], context: { campaignId: scene.campaignId, publicSummary: "", gmSecrets: [], memory: [] },
      surface: "map_reading", ...input.model, reasoningEffort: "medium", signal, providerLoginAllowed: false,
    })) {
      if (event.type === "message.delta") answer += event.delta;
      if (event.type === "message.completed" && !answer) answer = event.content;
    }
    return parseMapReading(answer, scene, input.assetId);
  } catch {
    return undefined;
  }
}
