import { tableRuleSpeedDelta } from "@open-tabletop/api-contracts/table-rules";
import { MAX_MOVEMENT_GROUP, type Actor, type Scene, type Token, type TokenLayer, type VisionPoint, type VisionSnapshot } from "@open-tabletop/core";

interface BoardAccess {
  boardCurrentUserId: string;
  scene: Scene;
  actors: Actor[];
  activeTokenLayer: TokenLayer;
  canMoveToken: boolean;
  canResizeToken: boolean;
  canUpdateAnnotations: boolean;
  readOnly?: boolean;
  visionPreviewLabel?: string;
  vision?: VisionSnapshot;
}

/** Match the host's token.move, layer and ownership gates. Never plan
 * against an absent player projection or somebody else's preview. */
export function planningSeat(board: BoardAccess, token?: Token): "manager" | "player" | undefined {
  if (!token || !board.canMoveToken || board.readOnly || board.visionPreviewLabel || token.locked ||
    token.sceneId !== board.scene.id || token.layer === "map" || (token.layer ?? "player") !== board.activeTokenLayer) return;
  if (board.canResizeToken || board.canUpdateAnnotations) return "manager";
  const id = board.boardCurrentUserId;
  if (token.hidden || token.layer === "gm" || board.vision?.sceneId !== board.scene.id || board.vision.userId !== id) return;
  if (board.vision.visibleTokens && !board.vision.visibleTokens.some((piece) => piece.id === token.id)) return;
  if (token.ownerUserIds?.includes(id) || (token.actorId && board.actors.some((actor) => actor.id === token.actorId && actor.ownerUserId === id))) return "player";
}

/** Never silently omit a locked, missing or unowned selection member. */
export function planningSelection(board: BoardAccess, ids: string[], pieces: Map<string, Token>): string[] | undefined {
  if (!ids.length || ids.length > MAX_MOVEMENT_GROUP || !ids.every((id) => planningSeat(board, pieces.get(id)))) return;
  return ids;
}

/** The budget is a per-move ruling. Use the sheet's effective speed when
 * available. Gridless maps have no authored feet-to-pixels conversion. */
export function initialMovementBudget(scene: Scene, token: Token, actor?: Actor): number {
  if (scene.gridType === "gridless") return Math.min(10_000, Math.max(1, Math.round(Math.min(token.width, token.height) * 6)));
  const speed = actor?.data.effectiveSpeed ?? actor?.data.speed;
  const walk = speed && typeof speed === "object" && "walk" in speed ? speed.walk : speed;
  const number = typeof walk === "string" && walk.trim() ? Number(walk) : walk;
  const base = typeof number === "number" && Number.isFinite(number) && number >= 0 ? number : 30;
  return actor && actor.data.effectiveSpeed == null ? Math.max(0, base + tableRuleSpeedDelta(actor.data)) : base;
}

/** Match keyboard steps, rotating each arrow to its actual on-screen direction. */
export function movementSteps(scene: Scene, arrowDelta: (key: string, scene: Scene, fine: boolean) => VisionPoint | undefined) {
  const labels = ["right", "down right", "down", "down left", "left", "up left", "up", "up right"];
  return ["ArrowLeft", "ArrowUp", "PageUp", "PageDown", "ArrowDown", "ArrowRight"].flatMap((key) => {
    const delta = arrowDelta(key, scene, scene.gridType === "gridless");
    if (!delta) return [];
    const degrees = Math.atan2(delta.y, delta.x) * 180 / Math.PI;
    const direction = labels[(Math.round(degrees / 45) + 8) % 8]!;
    return [{ key, delta, degrees, direction }];
  });
}
