import type { Actor, Scene, Token, TokenLayer, VisionSnapshot } from "@open-tabletop/core";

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
  if (token.ownerUserIds?.includes(id) || (token.actorId && board.actors.some((actor) => actor.id === token.actorId && actor.ownerUserId === id))) return "player";
}

/** The budget is a per-move ruling. Use the sheet's effective speed when
 * available. Gridless maps have no authored feet-to-pixels conversion. */
export function initialMovementBudget(scene: Scene, token: Token, actor?: Actor): number {
  if (scene.gridType === "gridless") return Math.min(10_000, Math.max(1, Math.round(Math.min(token.width, token.height) * 6)));
  const speed = actor?.data.effectiveSpeed ?? actor?.data.speed;
  const walk = speed && typeof speed === "object" && "walk" in speed ? speed.walk : speed;
  const number = typeof walk === "string" && walk.trim() ? Number(walk) : walk;
  return typeof number === "number" && Number.isFinite(number) && number >= 0 ? number : 30;
}
