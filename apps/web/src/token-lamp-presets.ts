import { MAX_LAMP_RADIUS, type Scene, type TokenLamp } from "@open-tabletop/core";

export const presets = [
  { name: "Torch", bright: 20, reach: 40, angle: 360, color: "#ffad57", animation: "flicker" },
  { name: "Lantern", bright: 30, reach: 60, angle: 360, color: "#ffe098", animation: "none" },
  { name: "Bullseye", bright: 60, reach: 120, angle: 45, color: "#ffeabe", animation: "none" },
  { name: "Wisp", bright: 10, reach: 20, angle: 360, color: "#78e5ff", animation: "pulse" },
] as const;

type Scale = Pick<Scene, "gridType" | "gridSize">;

export function lampUnits(scene: Scale) {
  return scene.gridType === "gridless" || !(scene.gridSize > 0) ? { label: "px", pixels: 1 } : { label: "ft", pixels: scene.gridSize / 5 };
}

export function lampPreset(scene: Scale, preset: typeof presets[number], previous?: TokenLamp): TokenLamp {
  const scale = lampUnits(scene);
  // With no calibrated grid, start with a convenient preview size in pixels.
  const scaleFactor = scale.label === "px" ? 10 : scale.pixels;
  const radius = (feet: number) => Math.min(MAX_LAMP_RADIUS, feet * scaleFactor);
  return {
    lit: previous?.lit ?? true, ownerControl: previous?.ownerControl ?? true,
    brightRadius: radius(preset.bright), dimRadius: radius(preset.reach), angle: preset.angle,
    facing: previous?.facing ?? 0, color: preset.color, animation: preset.animation,
  };
}

export function compassBearing(dx: number, dy: number) {
  return (Math.round(Math.atan2(dx, -dy) * 180 / Math.PI) + 360) % 360;
}

export function compassLabel(degrees: number) {
  return ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"][Math.round(degrees / 45) % 8];
}
