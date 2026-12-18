import { tokenCenter, type Scene, type SceneForegroundTile, type SceneForegroundView, type Token, type VisionPoint } from "@open-tabletop/core";

const tileLimit = 100;
const fields = new Set(["id", "label", "x", "y", "width", "height", "kind", "audience", "entryText", "imageAssetId", "shape", "tint", "lifted", "showLabel"]);

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Partial scene changes and rollback guards can carry authoring data in an undo snapshot. */
export function containsForegroundData(value: unknown): boolean {
  if (!record(value)) return false;
  if ("foregroundTiles" in value || "foregroundTile" in value) return true;
  return Array.isArray(value.sceneEditHistory) && value.sceneEditHistory.some((entry) =>
    record(entry) && record(entry.state) && "foregroundTiles" in entry.state);
}

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max && value.trim().length > 0;
}

function coordinate(value: unknown, minimum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= 100_000;
}

export function validForegroundTile(value: unknown): value is SceneForegroundTile {
  if (!record(value) || Object.keys(value).some((key) => !fields.has(key))) return false;
  if (!text(value.id, 160) || !/^[\w:-]+$/.test(value.id) || !text(value.label, 60)) return false;
  if (!coordinate(value.x, 0) || !coordinate(value.y, 0) || !coordinate(value.width, 1) || !coordinate(value.height, 1)) return false;
  if (value.audience !== "players" && value.audience !== "gm") return false;
  if (value.shape !== undefined && value.shape !== "rectangle" && value.shape !== "ellipse") return false;
  if (value.entryText !== undefined && !text(value.entryText, 600)) return false;
  if (value.lifted !== undefined && typeof value.lifted !== "boolean") return false;
  if (value.showLabel !== undefined && typeof value.showLabel !== "boolean") return false;
  if (value.kind === "image") return text(value.imageAssetId, 200) && value.tint === undefined;
  if (value.imageAssetId !== undefined) return false;
  if (value.kind === "cue") return value.entryText !== undefined && value.tint === undefined && !value.lifted && !value.showLabel;
  return (value.kind === "roof" || value.kind === "canopy") &&
    (value.tint === undefined || (typeof value.tint === "string" && /^#[0-9a-f]{6}$/i.test(value.tint)));
}

export function foregroundFitsScene(tile: SceneForegroundTile, width: number, height: number): boolean {
  return tile.x + tile.width <= width && tile.y + tile.height <= height;
}

export function validForegroundCollection(value: unknown, width: unknown, height: unknown): value is SceneForegroundTile[] {
  return Array.isArray(value) && value.length <= tileLimit && typeof width === "number" && typeof height === "number"
    && value.every((tile) => validForegroundTile(tile) && foregroundFitsScene(tile, width, height))
    && new Set(value.map((tile) => tile.id)).size === value.length;
}

type TileEdit = { error: string } | { tiles: SceneForegroundTile[]; action: "create" | "update" | "delete"; tileId: string };

export function prepareForegroundEdit(scene: Scene, command: unknown, validImage: (id: string) => boolean): TileEdit {
  const tiles = scene.foregroundTiles ?? [];
  if (record(command) && Object.keys(command).length === 1 && typeof command.remove === "string") {
    const remaining = tiles.filter((tile) => tile.id !== command.remove);
    if (tiles.length === remaining.length) return { error: "Foreground tile is unavailable" };
    return { action: "delete", tiles: remaining, tileId: command.remove };
  }
  if (!validForegroundTile(command)) return { error: "Provide a valid foreground tile. Entry areas require a message and images require an asset." };
  if (!foregroundFitsScene(command, scene.width, scene.height)) return { error: "The foreground area must fit inside the scene" };
  if (command.imageAssetId && !validImage(command.imageAssetId)) return { error: "Choose an available image from this campaign" };
  const existing = tiles.some((tile) => tile.id === command.id);
  if (!existing && tiles.length >= tileLimit) return { error: "This scene already has 100 foreground areas" };
  return {
    action: existing ? "update" : "create", tileId: command.id,
    tiles: existing ? tiles.map((tile) => tile.id === command.id ? command : tile) : [...tiles, command],
  };
}

/** Only GM reads contain trigger geometry, unrevealed labels or authored text.
 * Recheck the current record on cached responses and proposal inverses. */
export function projectForegroundTiles(scene: Scene, current: Scene | undefined, gm: boolean): SceneForegroundTile[] {
  const requested = new Set(Array.isArray(scene.foregroundTiles) ? scene.foregroundTiles.filter(validForegroundTile).map((tile) => tile.id) : []);
  const tiles = current?.foregroundTiles?.filter((tile) => requested.has(tile.id) && validForegroundTile(tile)) ?? [];
  if (gm) return tiles;
  return tiles.filter((tile) => tile.audience === "players" && tile.kind !== "cue").map(({ entryText: _text, ...tile }) => ({
    ...tile, label: tile.showLabel ? tile.label : tile.kind === "canopy" ? "Canopy" : "Roof",
  }));
}

export function foregroundContains(tile: SceneForegroundTile, point: VisionPoint): boolean {
  const x = (point.x - tile.x) / tile.width;
  const y = (point.y - tile.y) / tile.height;
  if (tile.shape === "ellipse") return (x - 0.5) ** 2 + (y - 0.5) ** 2 <= 0.25;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1;
}

export interface ResolvedForeground {
  view: SceneForegroundView;
  covered: SceneForegroundTile[];
}

/** Resolve once per scene and seat, using committed player tokens only. A
 * roof can lift in the dark, but that cannot grant vision or reveal a cue. */
export function resolveForeground(
  scene: Scene, tokens: readonly Token[], gm: boolean, controls: (token: Token) => boolean,
  canSee: (point: VisionPoint, covered: SceneForegroundTile[]) => boolean,
): ResolvedForeground {
  const occupants = tokens.filter((token) => token.sceneId === scene.id && !token.hidden && (token.layer ?? "player") === "player" && controls(token))
    .map((token) => ({ name: token.name, center: tokenCenter(token) }));
  const view: SceneForegroundView = { raisedTileIds: [], entries: [] };
  const covered: SceneForegroundTile[] = [];
  const entries: Array<{ tile: SceneForegroundTile; inside: typeof occupants }> = [];
  const visible = new Map<VisionPoint, boolean>();
  function visibleAt(point: VisionPoint): boolean {
    if (!visible.has(point)) visible.set(point, canSee(point, covered));
    return visible.get(point)!;
  }
  for (const tile of scene.foregroundTiles ?? []) {
    if (!gm && tile.audience !== "players") continue;
    const inside = occupants.filter(({ center }) => foregroundContains(tile, center));
    if (tile.kind !== "cue") {
      if (tile.lifted || inside.length > 0) view.raisedTileIds.push(tile.id);
      else if (!gm) covered.push(tile);
    }
    if (tile.entryText && inside.length) entries.push({ tile, inside });
  }
  // Resolve every roof before sight. A lamp concealed under the final
  // roof in the stack must never illuminate an earlier entry cue.
  for (const { tile, inside } of entries) {
    if (!tile.entryText) continue;
    if (gm && tile.audience === "gm") {
      view.entries.push({ tileId: tile.id, label: `${tile.label} · ${inside.map(({ name }) => name).join(", ")}`, text: tile.entryText });
    } else if (!gm && inside.some(({ center }) => visibleAt(center))) {
      view.entries.push({ tileId: tile.id, label: tile.label, text: tile.entryText });
    }
  }
  return { view, covered };
}
