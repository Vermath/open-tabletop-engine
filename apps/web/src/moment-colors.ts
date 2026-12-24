import type { MomentLook } from "@open-tabletop/core";
import { castColors } from "./spell-painter.js";

/** Three shades per look: the glow, the shape and the hot centre. */
export const momentColors: Record<MomentLook, readonly [string, string, string]> = {
  fire: castColors.fire, frost: castColors.frost, lightning: castColors.lightning, life: castColors.bloom,
  thunder: ["#4a6cff", "#a9c4ff", "#ffffff"],
  acid: ["#6fae12", "#c6f24e", "#f6ffce"],
  poison: ["#2f8f3a", "#86e06a", "#eaffd0"],
  radiant: ["#ffb52e", "#ffe28a", "#fffbe6"],
  necrotic: ["#5b2a86", "#b07ad6", "#f2e1ff"],
  psychic: ["#e0359a", "#ff9ad5", "#fff0fa"],
  force: ["#7a5cff", "#c3b0ff", "#ffffff"],
  arcane: ["#4f7dff", "#a9c2ff", "#f3f7ff"],
  steel: ["#9aa7b8", "#dfe7f0", "#ffffff"],
};
