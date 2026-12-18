import {
  isPathVisibleInSceneVision, movementHitsWall, tokenCenter, validDoorConcealment, wallBlocksMovement, wallBlocksSightFrom,
  type DoorOffer, type DoorPrompt, type Scene, type SceneForegroundTile, type StoredDoorRequest,
  type Token, type VisionPoint, type VisionSnapshot, type Wall,
} from "@open-tabletop/core";
import { boardPlayerSeat, isTokenOwnedByUser } from "./board-seat.js";
import { canReadSceneRecord, canManageSceneSecrets as doorManager } from "./campaign-record-access.js";
import { isRecord } from "./route-input.js";
import { seatFloors } from "./scene-levels.js";
import type { StateStore } from "./store.js";

export { doorManager };

export function hasDoorAccess(value: unknown): boolean {
  return isRecord(value) && Array.isArray(value.walls) && value.walls.some((wall) =>
    isRecord(wall) && (wall.playerAccess !== undefined || wall.concealed !== undefined));
}

export function withoutDoorActions(vision: VisionSnapshot): VisionSnapshot {
  const { doorOffers: _offers, doorPrompts: _prompts, ...view } = vision;
  return view;
}

export function validDoorAccess(walls: readonly Wall[]): boolean {
  if (!walls.some((wall) => wall.playerAccess !== undefined || wall.concealed !== undefined)) return true;
  const ids = new Set(walls.map((wall) => wall.id));
  if (ids.size !== walls.length || !walls.every((wall) => validDoorConcealment(wall) &&
      (!wall.concealed || (typeof wall.id === "string" && wall.id.trim())))) return false;
  return walls.every((wall) => wall.playerAccess === undefined || (
    ["gm", "ask", "operate"].includes(wall.playerAccess) && (wall.kind === "door" || wall.kind === "window") &&
    typeof wall.id === "string" && !!wall.id.trim() && [wall.x1, wall.x2, wall.y1, wall.y2].every(Number.isFinite) &&
    Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) >= 0.5 && typeof wall.blocksVision === "boolean" &&
    (wall.blocksMovement === undefined || typeof wall.blocksMovement === "boolean") &&
    (wall.open === undefined || typeof wall.open === "boolean") &&
    (wall.locked === undefined || (typeof wall.locked === "boolean" && (!wall.locked || (wall.kind === "door" && !wall.open))))
  ));
}

function usableToken(store: StateStore, userId: string, scene: Scene, token: Token) {
  return token.sceneId === scene.id && !token.hidden && !token.locked && (token.layer ?? "player") === "player" &&
    (scene.active || scene.levels?.arrivals?.includes(token.id)) && isTokenOwnedByUser(store, userId, token);
}

function onFloor(store: StateStore, userId: string, scene: Scene) {
  return scene.active || seatFloors(store.state, scene.campaignId, userId)?.has(scene.id);
}

/** The hand reaches up to half a grid step beyond the piece's footprint.
 * Use the nearest point just inside the span to avoid shared wall endpoints. */
export function doorHandle(scene: Scene, token: Token, wall: Wall): VisionPoint | undefined {
  const center = tokenCenter(token);
  const dx = wall.x2 - wall.x1, dy = wall.y2 - wall.y1;
  const length = Math.hypot(dx, dy);
  if (length < .5 || token.width <= 0 || token.height <= 0) return;
  const inset = Math.min(.1, 1 / length);
  const along = Math.min(1 - inset, Math.max(inset, ((center.x - wall.x1) * dx + (center.y - wall.y1) * dy) / (length * length)));
  const x = wall.x1 + dx * along, y = wall.y1 + dy * along;
  const reach = (scene.gridType === "gridless" ? Math.min(token.width, token.height) : scene.gridSize) / 2;
  const distance = Math.hypot(Math.max(0, Math.abs(x - center.x) - token.width / 2), Math.max(0, Math.abs(y - center.y) - token.height / 2));
  if (!(distance <= reach && x >= 0 && y >= 0 && x <= scene.width && y <= scene.height &&
      center.x >= 0 && center.y >= 0 && center.x <= scene.width && center.y <= scene.height)) return;
  return { x, y };
}

function blocked(scene: Scene, start: VisionPoint, end: VisionPoint, wallId: string) {
  // A transparent window can stop a hand, and a non-solid screen can stop
  // sight. Ordinary fog maps still require a physical line to the handle.
  return scene.walls.some((other) => other.id !== wallId && (wallBlocksMovement(other) || wallBlocksSightFrom(other, start, end)) &&
    movementHitsWall(start, end, { width: .1, height: .1 }, { ...other, blocksMovement: true }));
}

export function doorOccupied(tokens: readonly Token[], scene: Scene, wall: Wall) {
  const closed = { ...wall, open: false, blocksMovement: true };
  return tokens.some((token) => {
    if (token.sceneId !== scene.id || token.hidden || (token.layer ?? "player") !== "player") return false;
    const center = tokenCenter(token);
    return movementHitsWall(center, center, token, closed);
  });
}

export function currentDoorRequest(store: StateStore, request: StoredDoorRequest) {
  if (!(Date.parse(request.expiresAt) > Date.now())) return;
  const scene = store.state.scenes.find((row) => row.id === request.sceneId && row.campaignId === request.campaignId);
  if (!scene || scene.updatedAt !== request.sceneUpdatedAt || !onFloor(store, request.userId, scene) ||
      boardPlayerSeat(store, request.userId, scene)?.id !== request.memberId) return;
  const token = store.state.tokens.find((piece) => piece.id === request.tokenId && piece.updatedAt === request.tokenUpdatedAt);
  if (!token || !usableToken(store, request.userId, scene, token)) return;
  const wall = scene.walls.find((row) => row.id === request.wallId);
  if (!wall || wall.concealed || wall.playerAccess !== "ask" || (wall.kind !== "door" && wall.kind !== "window") || !!wall.open === request.open) return;
  return { scene, token, wall, kind: wall.kind };
}

export function doorOffers(
  store: StateStore, userId: string, scene: Scene, vision: VisionSnapshot, covered: readonly SceneForegroundTile[],
): DoorOffer[] {
  const doors = scene.walls.filter((wall) => !wall.concealed && (wall.playerAccess === "operate" || wall.playerAccess === "ask"));
  if (!doors.length || !onFloor(store, userId, scene) || !boardPlayerSeat(store, userId, scene) || !validDoorAccess(scene.walls)) return [];
  const near: Array<{ distance: number; start: VisionPoint; offer: DoorOffer }> = [];
  for (const token of store.state.tokens) {
    if (!usableToken(store, userId, scene, token)) continue;
    const start = tokenCenter(token);
    for (const wall of doors) {
      const point = doorHandle(scene, token, wall);
      if (!point || (wall.kind !== "door" && wall.kind !== "window") ||
          (wall.playerAccess !== "ask" && wall.playerAccess !== "operate")) continue;
      near.push({
        start, distance: Math.hypot(start.x - point.x, start.y - point.y),
        offer: { ...point, wallId: wall.id, tokenId: token.id, tokenUpdatedAt: token.updatedAt, kind: wall.kind, access: wall.playerAccess,
          open: !!wall.open, locked: !!wall.locked },
      });
    }
  }
  const result: DoorOffer[] = [];
  // Bound path checks even on a dense map. Never skip checking part of a path.
  for (const { offer, start } of near.sort((a, b) => a.distance - b.distance).slice(0, 32)) {
    if (blocked(scene, start, offer, offer.wallId)) continue;
    const polygons = vision.polygons.filter((polygon) => polygon.source !== "token" || polygon.sourceId === offer.tokenId);
    if (!isPathVisibleInSceneVision(scene, [start, offer], { fogActive: vision.fogActive, polygons }, covered)) continue;
    const request = store.state.doorRequests.find((row) => row.userId === userId && row.sceneId === scene.id &&
      row.wallId === offer.wallId && row.tokenId === offer.tokenId && currentDoorRequest(store, row));
    if (request) offer.request = { id: request.id, expiresAt: request.expiresAt, declined: request.declined };
    result.push(offer);
  }
  return result;
}

export function doorPrompts(store: StateStore, userId: string, campaignId: string): DoorPrompt[] {
  if (!store.state.doorRequests.length || !doorManager(store, userId, campaignId)) return [];
  const prompts: DoorPrompt[] = [];
  for (const request of store.state.doorRequests) {
    if (request.campaignId !== campaignId || request.declined) continue;
    const active = currentDoorRequest(store, request);
    if (!active || !canReadSceneRecord(store, userId, active.scene)) continue;
    const { scene, token, wall, kind } = active;
    const handle = doorHandle(scene, token, wall);
    if (!handle) continue;
    const player = store.state.users.find((row) => row.id === request.userId);
    prompts.push({
      ...handle, id: request.id, sceneId: scene.id, sceneName: scene.name, sceneUpdatedAt: scene.updatedAt, tokenName: token.name,
      playerName: player?.displayName ?? "Player", wallId: wall.id, kind, open: request.open, locked: !!wall.locked,
      expiresAt: request.expiresAt,
    });
  }
  return prompts;
}
