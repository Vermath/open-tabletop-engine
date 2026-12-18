import {
  isProjectedGrid, snapTokenCenterToGrid, sceneGridOrigin, sceneGridSize, snapScenePointToGrid,
  type Scene, type Token, type VisionPoint,
} from "@open-tabletop/core";
import type { ReviewedMove } from "./board-history.js";

export interface TokenDragDraft {
  tokenId: string;
  pointerId: number;
  touchStart?: VisionPoint;
  offsetX: number;
  offsetY: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  origins: Record<string, TokenDragOrigin>;
  limits?: DeltaLimits;
  selectionOptions?: TokenSelectionOptions;
}

export type TokenResizeHandle = "n" | "e" | "s" | "w" | "ne" | "nw" | "se" | "sw";

export interface TokenResizeDraft {
  tokenId: string;
  pointerId: number;
  handle: TokenResizeHandle;
  origin: TokenFrame;
  frame: TokenFrame;
  selectionOptions?: TokenSelectionOptions;
}

export type TokenDragOrigin = TokenFrame;

export interface SelectionBoxDraft {
  pointerId: number;
  start: VisionPoint;
  current: VisionPoint;
  additive: boolean;
  moved: boolean;
}

export interface TokenSelectionOptions {
  additive?: boolean;
  preserveExisting?: boolean;
}

export type TokenFrame = Pick<Token, "x" | "y" | "width" | "height">;

export type TokenFrameOverrides = Record<string, TokenFrame>;

export type TokenMovePersistenceChange = {
  token: Token;
  position: Pick<Token, "x" | "y">;
  review?: { expectedSceneUpdatedAt: string; movementPlan: ReviewedMove["plan"] };
};

interface DeltaLimits { left: number; top: number; right: number; bottom: number }

/** Compute once at grab time, including when the selection spans the entire map. */
export function movementLimits(scene: Pick<Scene, "width" | "height">, frames: readonly TokenFrame[]): DeltaLimits {
  let left = -Infinity, top = -Infinity, right = Infinity, bottom = Infinity;
  for (const frame of frames) {
    left = Math.max(left, -frame.x);
    top = Math.max(top, -frame.y);
    right = Math.min(right, scene.width - (frame.x + frame.width));
    bottom = Math.min(bottom, scene.height - (frame.y + frame.height));
  }
  return { left, top, right, bottom };
}

export function boundedDelta(limits: DeltaLimits, delta: VisionPoint): VisionPoint {
  return {
    x: clampSceneCoordinate(delta.x, limits.left, limits.right),
    y: clampSceneCoordinate(delta.y, limits.top, limits.bottom)
  };
}

export function keyboardTokenPositions(
  scene: Pick<Scene, "width" | "height">,
  tokens: ReadonlyArray<Pick<Token, "id" | "x" | "y" | "width" | "height">>,
  delta: VisionPoint
): Record<string, Pick<Token, "x" | "y">> {
  const { x, y } = boundedDelta(movementLimits(scene, tokens), delta);
  return Object.fromEntries(
    tokens.map((token) => [token.id, { x: token.x + x, y: token.y + y }])
  );
}

export function clampSceneCoordinate(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function snapTokenAxisToGrid(position: number, size: number, sceneSize: number, gridSize: number, origin = 0): number {
  const safeSize = Number.isFinite(size) && size >= 1 ? size : 1;
  const safeGridSize = sceneGridSize({ gridSize });
  const maxPosition = Math.max(0, sceneSize - safeSize);
  const gridCells = Math.max(1, Math.round(safeSize / safeGridSize));
  const isGridSized = Math.abs(safeSize - gridCells * safeGridSize) <= 0.01;
  if (isGridSized) {
    return clampSceneCoordinate(origin + Math.round((position - origin) / safeGridSize) * safeGridSize, 0, maxPosition);
  }
  const center = position + safeSize / 2;
  const firstCenter = safeSize / 2;
  const lastCenter = Math.max(firstCenter, sceneSize - safeSize / 2);
  const snappedCenter = origin + Math.round((center - origin - safeGridSize / 2) / safeGridSize) * safeGridSize + safeGridSize / 2;
  return clampSceneCoordinate(snappedCenter, firstCenter, lastCenter) - safeSize / 2;
}

export function boundedTokenCoordinates(scene: Pick<Scene, "width" | "height">, token: Pick<Token, "width" | "height">, x: number, y: number): Pick<Token, "x" | "y"> {
  const width = Number.isFinite(token.width) && token.width >= 1 ? token.width : 1;
  const height = Number.isFinite(token.height) && token.height >= 1 ? token.height : 1;
  return {
    x: clampSceneCoordinate(x, 0, Math.max(0, scene.width - width)),
    y: clampSceneCoordinate(y, 0, Math.max(0, scene.height - height))
  };
}

export type TokenGridScene = Pick<Scene, "width" | "height" | "gridSize"> & Partial<Pick<Scene, "gridType" | "gridOrigin">>;

export function snappedTokenCoordinates(scene: TokenGridScene, token: Pick<Token, "width" | "height">, x: number, y: number): Pick<Token, "x" | "y"> {
  if (isProjectedGrid(scene.gridType)) {
    const center = snapTokenCenterToGrid(scene, { x: x + token.width / 2, y: y + token.height / 2 }, token);
    return boundedTokenCoordinates(scene, token, center.x - token.width / 2, center.y - token.height / 2);
  }
  if (scene.gridType === "gridless") return boundedTokenCoordinates(scene, token, x, y);
  return boundedTokenCoordinates(
    scene,
    token,
    snapTokenAxisToGrid(x, token.width, scene.width, scene.gridSize, sceneGridOrigin(scene).x),
    snapTokenAxisToGrid(y, token.height, scene.height, scene.gridSize, sceneGridOrigin(scene).y)
  );
}

export function finishedTokenDragChanges(scene: TokenGridScene, tokens: Token[], draft: TokenDragDraft): TokenMovePersistenceChange[] {
  // Selecting an off-grid token must not snap it or add a move to history.
  if (draft.x === draft.startX && draft.y === draft.startY) return [];
  const token = tokens.find((item) => item.id === draft.tokenId);
  if (!token) return [];
  const snapped = snappedTokenCoordinates(scene, token, draft.x, draft.y);
  const group = tokens.filter((item) => Object.hasOwn(draft.origins, item.id));
  const positions = keyboardTokenPositions(
    scene,
    group.map((item) => ({ id: item.id, ...draft.origins[item.id]! })),
    { x: snapped.x - draft.startX, y: snapped.y - draft.startY }
  );
  return group
    .map((item) => ({ token: item, position: positions[item.id]! }))
    .filter(({ token: item, position }) => item.x !== position.x || item.y !== position.y);
}

export function tokenCoordinatesFromCenter(scene: TokenGridScene, width: number, height: number, centerX: number, centerY: number): Pick<Token, "x" | "y"> {
  return snappedTokenCoordinates(scene, { width, height }, centerX - width / 2, centerY - height / 2);
}

export function selectionBoxRect(draft: SelectionBoxDraft): { left: number; top: number; width: number; height: number; right: number; bottom: number } {
  const left = Math.min(draft.start.x, draft.current.x);
  const top = Math.min(draft.start.y, draft.current.y);
  const right = Math.max(draft.start.x, draft.current.x);
  const bottom = Math.max(draft.start.y, draft.current.y);
  return { left, top, width: right - left, height: bottom - top, right, bottom };
}

export function tokenIntersectsRect(token: Pick<Token, "x" | "y" | "width" | "height">, rect: ReturnType<typeof selectionBoxRect>): boolean {
  return token.x < rect.right && token.x + token.width > rect.left && token.y < rect.bottom && token.y + token.height > rect.top;
}

export function tokenFrame(token: Pick<Token, "x" | "y" | "width" | "height">): TokenFrame {
  return { x: token.x, y: token.y, width: token.width, height: token.height };
}

export function tokenFrameChanged(before: TokenFrame, after: TokenFrame): boolean {
  return before.x !== after.x || before.y !== after.y || before.width !== after.width || before.height !== after.height;
}

/** A new revision may change a portrait, but never rebase an absolute move onto another position or size. */
export function checkTokenFrame(before: Token, current: Token | undefined): Token {
  // A newly pasted token has no server revision or permanent creation timestamp yet.
  if (!current || current.id !== before.id || current.sceneId !== before.sceneId ||
      (before.updatedAt !== "" && before.createdAt !== current.createdAt) || tokenFrameChanged(before, current)) {
    throw new Error("A token changed. Review the board and start a new move or resize.");
  }
  return current;
}

export function snapSceneAxisToGrid(value: number, sceneSize: number, gridSize: number, origin = 0): number {
  return snapScenePointToGrid({ width: sceneSize, height: 1, gridSize, gridType: "square", gridOrigin: { x: origin, y: 0 } }, { x: value, y: 0 }).x;
}

export function tokenResizeFrameFromPoint(scene: TokenGridScene, origin: TokenFrame, handle: TokenResizeHandle, point: VisionPoint): TokenFrame {
  const freeform = Boolean(scene.gridType && scene.gridType !== "square");
  const minSize = freeform ? 1 : sceneGridSize(scene);
  const gridOrigin = sceneGridOrigin(scene);
  const position = (value: number, sceneSize: number, offset: number) => freeform ? clampSceneCoordinate(value, 0, sceneSize) : snapSceneAxisToGrid(value, sceneSize, scene.gridSize, offset);
  let left = origin.x;
  let top = origin.y;
  let right = origin.x + origin.width;
  let bottom = origin.y + origin.height;

  if (handle.includes("w")) left = position(point.x, scene.width, gridOrigin.x);
  if (handle.includes("e")) right = position(point.x, scene.width, gridOrigin.x);
  if (handle.includes("n")) top = position(point.y, scene.height, gridOrigin.y);
  if (handle.includes("s")) bottom = position(point.y, scene.height, gridOrigin.y);

  if (handle.includes("w")) left = Math.min(left, right - minSize);
  if (handle.includes("e")) right = Math.max(right, left + minSize);
  if (handle.includes("n")) top = Math.min(top, bottom - minSize);
  if (handle.includes("s")) bottom = Math.max(bottom, top + minSize);

  left = clampSceneCoordinate(left, 0, Math.max(0, scene.width - minSize));
  top = clampSceneCoordinate(top, 0, Math.max(0, scene.height - minSize));
  right = clampSceneCoordinate(right, left + minSize, scene.width);
  bottom = clampSceneCoordinate(bottom, top + minSize, scene.height);

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top
  };
}

export const tokenResizeHandles: Array<{ id: TokenResizeHandle; label: string }> = [
  { id: "n", label: "Resize north edge" },
  { id: "e", label: "Resize east edge" },
  { id: "s", label: "Resize south edge" },
  { id: "w", label: "Resize west edge" },
  { id: "ne", label: "Resize northeast corner" },
  { id: "nw", label: "Resize northwest corner" },
  { id: "se", label: "Resize southeast corner" },
  { id: "sw", label: "Resize southwest corner" }
];

export const tokenCornerResizeHandles = tokenResizeHandles.filter((handle) => handle.id.length === 2);
