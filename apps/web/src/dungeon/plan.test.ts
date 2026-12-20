import { exceedsSceneVisionBudget, movementHitsWall, wallBlocksVision, type Scene, type Wall } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { planMissingPartyTokenPlacements } from "../scene-party-placement.js";
import { dungeonDocument, dungeonRoomKey, dungeonRoomNote, dungeonRoomNumber, dungeonSoftware, usableSeed } from "./format.js";
import { floorAt, planDungeon, type DungeonPlan, type Segment } from "./plan.js";
import { themes, type Theme } from "./themes.js";

function edges({ x1, y1, x2, y2 }: Segment): string[] {
  const list: string[] = [];
  if (x1 === x2) for (let y = y1; y < y2; y++) list.push("v" + x1 + "/" + y);
  else if (y1 === y2) for (let x = x1; x < x2; x++) list.push("h" + x + "/" + y1);
  return list;
}

function cellBoundary(plan: DungeonPlan) {
  const boundary = new Set<string>();
  for (const [i, tile] of plan.floor.entries()) {
    if (!tile) continue;
    const x = i % plan.width, y = Math.floor(i / plan.width);
    if (!floorAt(plan, x - 1, y)) boundary.add("v" + x + "/" + y);
    if (!floorAt(plan, x + 1, y)) boundary.add("v" + (x + 1) + "/" + y);
    if (!floorAt(plan, x, y - 1)) boundary.add("h" + x + "/" + y);
    if (!floorAt(plan, x, y + 1)) boundary.add("h" + x + "/" + (y + 1));
  }
  return boundary;
}

/** Traverse only through the emitted geometry, independently of the floor
 * mask. Leaks into solid stone and isolated walkable cells both fail. */
function reachable(plan: DungeonPlan, locked: boolean) {
  const boundaries = new Set([...plan.walls, ...(locked ? plan.doors : [])].flatMap(edges));
  const start = plan.rooms[0]!;
  const seen = new Set([Math.floor(start.y + start.h / 2) * plan.width + Math.floor(start.x + start.w / 2)]);
  for (const i of seen) {
    const x = i % plan.width, y = Math.floor(i / plan.width);
    if (x && !boundaries.has("v" + x + "/" + y)) seen.add(i - 1);
    if (y && !boundaries.has("h" + x + "/" + y)) seen.add(i - plan.width);
    if (x + 1 < plan.width && !boundaries.has("v" + (x + 1) + "/" + y)) seen.add(i + 1);
    if (y + 1 < plan.height && !boundaries.has("h" + x + "/" + (y + 1))) seen.add(i + plan.width);
  }
  return seen;
}

function pixelWall(segment: Segment, index: number, door = false): Wall {
  const { x1, y1, x2, y2 } = segment;
  return { id: String(index), x1: x1 * 48, y1: y1 * 48, x2: x2 * 48, y2: y2 * 48, kind: door ? "door" : "wall", blocksVision: true, blocksMovement: true };
}

describe("seeded dungeon", () => {
  it("keeps the floor, alternate paths and doors independent of the chosen theme", () => {
    const tide = planDungeon("Garnet 209", "cistern");
    expect(planDungeon("Garnet 209", "cistern")).toEqual(tide);
    for (const theme of ["foundry", "cloister"] as const) {
      const other = planDungeon("Garnet 209", theme);
      expect(other.floor).toEqual(tide.floor);
      expect(other.walls).toEqual(tide.walls);
      expect(other.doors).toEqual(tide.doors);
      expect(other.name).not.toBe(tide.name);
      expect(other.introduction).not.toBe(tide.introduction);
    }
    expect(planDungeon("Garnet 210", "cistern").floor).not.toEqual(tide.floor);
    for (const input of ["", "   ", "line\nbreak", "a".repeat(49)]) expect(usableSeed(input)).toBe(false);
    expect(usableSeed("Måne ②")).toBe(true);
  });

  it("covers the floor boundary just once, reaches every tile with open doors and protects the vault when closed", () => {
    for (let i = 0; i < 96; i++) {
      const plan = planDungeon("scout-" + i, (Object.keys(themes) as Theme[])[i % 3]!);
      const wallEdges = plan.walls.flatMap(edges);
      const required = cellBoundary(plan);
      expect(wallEdges.length, plan.seed).toBe(required.size);
      expect(new Set(wallEdges), plan.seed).toEqual(required);
      const open = reachable(plan, false);
      expect(open.size, plan.seed).toEqual(plan.floor.filter(Boolean).length);
      expect([...open].every((p) => !!plan.floor[p]), plan.seed).toBe(true);
      const goal = plan.rooms.at(-1)!;
      expect(goal.role).toBe("vault");
      expect(reachable(plan, true).has(Math.floor(goal.y + goal.h / 2) * plan.width + Math.floor(goal.x + goal.w / 2)), plan.seed).toBe(false);
      expect(plan.rooms.length).toBeGreaterThanOrEqual(7);
      expect(plan.rooms.length).toBeLessThanOrEqual(9);
      expect(plan.doors.length).toBeGreaterThanOrEqual(3);
      const doors = plan.doors.flatMap(edges);
      expect(new Set(doors).size).toBe(plan.doors.length * 2);
      expect(doors.some((key) => required.has(key))).toBe(false);
      expect(plan.lights.every(({ x, y }) => floorAt(plan, Math.floor(x), Math.floor(y)) >= 2)).toBe(true);
      const walls = [...plan.walls, ...plan.doors].map((s, j) => pixelWall(s, j));
      const lights = plan.lights.map((light) => ({ ...light, x: light.x * 48, y: light.y * 48, radius: light.range * 48 }));
      expect(exceedsSceneVisionBudget(walls, lights, []), plan.seed).toBe(false);
    }
  });

  it("makes each gate wide enough for a token and blocks both sight and movement until opened", () => {
    const plan = planDungeon("NIGHTJAR", "cistern");
    const walls = plan.walls.map((s, i) => pixelWall(s, i));
    for (const segment of plan.doors) {
      const door = pixelWall(segment, walls.length, true);
      const opened = { ...door, open: true };
      const vertical = segment.x1 === segment.x2;
      const x = (door.x1 + door.x2) / 2, y = (door.y1 + door.y2) / 2;
      const start = vertical ? { x: x - 24, y } : { x, y: y - 24 };
      const end = vertical ? { x: x + 24, y } : { x, y: y + 24 };
      const token = { width: 48, height: 48 };
      expect(wallBlocksVision(door)).toBe(true);
      expect(wallBlocksVision(opened)).toBe(false);
      expect(movementHitsWall(start, end, token, door)).toBe(true);
      expect([...walls, opened].some((edge) => movementHitsWall(start, end, token, edge))).toBe(false);
    }
  });

  it("opens the matching private room note and leaves ordinary or edited map pins alone", () => {
    const scene = { metadata: { universalVtt: { software: dungeonSoftware } } };
    const pin = { id: "1", x: 90, y: 50, audience: "gm", targetType: "journal", targetId: "key", label: "1. Coal steps" } as const;
    expect(dungeonRoomNumber(scene, pin)).toBe("1");
    expect(dungeonRoomNumber({}, pin)).toBeUndefined();
    expect(dungeonRoomNumber(scene, { ...pin, audience: "readers" })).toBeUndefined();
    expect(dungeonRoomNumber(scene, { ...pin, targetType: "handout" })).toBeUndefined();
    expect(dungeonRoomNumber(scene, { ...pin, label: "Entry" })).toBeUndefined();
    const body = "The last forge\n\n1. Coal steps\nTracks.\n\nA hidden passage.\n\n2. Mould library\nSlates.";
    expect(dungeonRoomNote(body, pin.label)).toBe("Tracks.\n\nA hidden passage.");
    expect(dungeonRoomNote(body.replaceAll("\n", "\r\n"), "2. Mould library")).toBe("Slates.");
    expect(dungeonRoomNote(body, "1. Renamed")).toBeUndefined();
  });

  it("exports playable geometry without private material and stages a party in room one", () => {
    const actors = Array.from({ length: 8 }, (_, i) => ({ id: "actor" + i, name: "Adventurer " + i }));
    for (const seed of ["THORN", "ROOK", "CALDERA", "NIGHTJAR", "AURORA"]) {
      const plan = planDungeon(seed, "cloister");
      const json = dungeonDocument(plan, 48, "encoded");
      const file = JSON.parse(json);
      expect(file.software).toBe(dungeonSoftware);
      expect(file.portals).toHaveLength(plan.doors.length);
      expect(file.line_of_sight).toHaveLength(plan.walls.length);
      expect(file.lights).toHaveLength(plan.lights.length);
      expect(json).not.toContain(seed);
      const key = dungeonRoomKey(plan, 48);
      expect(key.introduction).toContain(seed);
      expect(key.rooms.map(({ note }) => note).every((note) => !!note && !json.includes(note))).toBe(true);
      const scene: Pick<Scene, "id" | "width" | "height" | "gridSize" | "gridType" | "metadata" | "mapPins"> = {
        id: "dungeon", width: plan.width * 48, height: plan.height * 48, gridSize: 48, gridType: "square",
        metadata: { universalVtt: { software: dungeonSoftware } },
        mapPins: key.rooms.map(({ label, x, y }, i) => ({ id: "pin" + i, targetId: "key", targetType: "journal", audience: "gm", label, x, y })),
      };
      const { placements } = planMissingPartyTokenPlacements(scene, actors, []);
      expect(placements).toHaveLength(actors.length);
      for (const { centerX, centerY } of placements) expect(floorAt(plan, Math.floor(centerX / 48), Math.floor(centerY / 48))).toBe(2);
    }
  });
});
