import type { Scene, Wall } from "./types.js";

const width = 2800;
const height = 2100;
const gridSize = 100;
/** Everyone starts inside one square, so a first step measures five feet. */
export const emberVaultLayout = {
  width, height, gridSize, visionRadius: 350,
  heroes: [
    { id: "valen", name: "Valen Ash", x: 1300, y: 1700 },
    { id: "mira", name: "Mira Vale", x: 1500, y: 1700 },
  ],
  adversaries: [
    { id: "sentry", name: "Cinder Sentry", x: 1300, y: 900 },
    { id: "scout", name: "Ember Scout", x: 2000, y: 1000 },
    { id: "elemental", name: "Ash Elemental", x: 1400, y: 300 },
  ],
} as const;

const wallSegments: ReadonlyArray<readonly [string, number, number, number, number, "wall" | "door"]> = [
  ["north", 135, 105, 2660, 105, "wall"],
  ["east", 2660, 105, 2660, 1980, "wall"],
  ["south", 2660, 1980, 135, 1980, "wall"],
  ["west", 135, 1980, 135, 105, "wall"],
  ["upper-west", 135, 472, 646, 472, "wall"],
  ["upper-midwest", 810, 472, 1350, 472, "wall"],
  ["upper-door", 1350, 472, 1540, 472, "door"],
  ["upper-mideast", 1540, 472, 2260, 472, "wall"],
  ["upper-east", 2420, 472, 2660, 472, "wall"],
  ["lower-west", 135, 1450, 648, 1450, "wall"],
  ["lower-midwest", 810, 1450, 1376, 1450, "wall"],
  ["lower-door", 1376, 1450, 1518, 1450, "door"],
  ["lower-mideast", 1518, 1450, 2260, 1450, "wall"],
  ["lower-east", 2420, 1450, 2660, 1450, "wall"]
];

export const emberVaultId = (prefix: string, slug: string) => prefix + "_" + slug;

/** Materialize fresh editable geometry for each starter or local run. */
export function emberVaultGeometry(recordId = emberVaultId): Pick<Scene, "width" | "height" | "gridSize" | "gridOrigin" | "walls" | "fog" | "lights"> {
  const walls = wallSegments.map(([id, x1, y1, x2, y2, kind]): Wall => ({
    id: recordId("wall", `ember_vault_${id}`), x1, y1, x2, y2, kind, blocksVision: true, blocksMovement: true,
    ...(kind === "door" ? { open: false } : {})
  }));
  return {
    width,
    height,
    gridSize,
    gridOrigin: { x: 0, y: 0 },
    walls,
    fog: [{
      id: recordId("fog", "ember_vault_entry"), x: 1400, y: 1610, radius: 0, shape: "polygon", hidden: false, mode: "reveal",
      points: [{ x: 0, y: 1120 }, { x: width, y: 1120 }, { x: width, y: height }, { x: 0, y: height }]
    }],
    lights: [
      { id: recordId("light", "brazier"), x: 398, y: 1730, radius: 400, color: "#f59e0b", intensity: 0.34 },
      { id: recordId("light", "ember_vault_coals"), x: 1435, y: 964, radius: 410, color: "#ffb56c", intensity: 0.32 },
      { id: recordId("light", "ember_vault_ward"), x: 2380, y: 270, radius: 385, color: "#73dfd4", intensity: 0.31 }
    ],
  };
}
