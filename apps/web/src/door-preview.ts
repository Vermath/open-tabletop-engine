import { publicDoorWalls, type Scene } from "@open-tabletop/core";

/** For the GM's local sight previews only. The server strips hidden door
 * IDs and permissions before delivering any player or display scene. */
export function previewDoorWalls<T extends Pick<Scene, "walls">>(scene: T): T {
  const walls = publicDoorWalls(scene.walls, (_span, index) => scene.walls[index]!.id);
  return walls === scene.walls ? scene : { ...scene, walls };
}
