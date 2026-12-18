import type { Painter } from "./ink.js";
import { furnish } from "./ornaments.js";
import type { DungeonPlan } from "./plan.js";
import { drawFloor, drawWalls, weatherStone } from "./surface.js";

/** A single drawing pass from the authoritative floor plan. Numbered room
 * markers, wall overlays, and movable doors stay off the player artwork. */
export function paintDungeon(ctx: Painter, plan: DungeonPlan, cell: number) {
  ctx.save();
  ctx.scale(cell, cell);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  drawFloor(ctx, plan);
  drawWalls(ctx, plan);
  furnish(ctx, plan);
  ctx.restore();
  weatherStone(ctx, plan.seed);
}
