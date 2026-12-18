import { createHash } from "node:crypto";
import { publicDoorWalls, type Scene, type Wall } from "@open-tabletop/core";

function geometry(wall: Wall) {
  const { x1, y1, x2, y2 } = wall;
  return x1 < x2 || (x1 === x2 && y1 < y2) ? [x1, y1, x2, y2] : [x2, y2, x1, y1];
}

/** Project a scene or an older response. A door that was public when an
 * event was sent might now be concealed, replaced or absent altogether. */
export function projectSecretDoors(scene: Scene, current?: Scene): Scene {
  if (!scene.walls?.length) return scene;
  let walls = scene.walls;
  if (current && scene.walls !== current.walls &&
      (current.walls.some((wall) => wall.concealed) || scene.updatedAt < current.updatedAt)) {
    const ids = new Map(current.walls.map((wall) => [wall.id, wall]));
    const spans = new Set(current.walls.filter((wall) => wall.concealed).map((wall) => geometry(wall).join()));
    const older = scene.updatedAt && scene.updatedAt < current.updatedAt;
    walls = scene.walls.map((wall) => {
      if (wall.concealed) return wall;
      const live = ids.get(wall.id);
      if (live?.concealed || (wall.kind === "door" && ((!live && older) || spans.has(geometry(wall).join())))) {
        return { ...wall, concealed: true };
      }
      return wall;
    });
  }
  if (!walls.some((wall) => wall.concealed)) return scene;
  const ids = new Set(walls.map((wall) => wall.id));
  // A wall ID is required by the board and vision diagnostics. It must be
  // stable across reads and independent of a potentially descriptive GM ID.
  const visible = publicDoorWalls(walls, (wall) => {
    let id: string, attempt = 0;
    do {
      const digest = createHash("sha256").update(JSON.stringify([scene.id, geometry(wall), attempt++])).digest("hex");
      id = "wall_" + digest.slice(0, 16);
    } while (ids.has(id));
    ids.add(id);
    return id;
  });
  return { ...scene, walls: visible };
}
