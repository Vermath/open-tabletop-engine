import { sceneGridSize, wallBlocksMovement, wallBlocksVision, wallSightDirection, type Scene, type Wall } from "@open-tabletop/core";
import { ArrowRightLeft } from "lucide-react";
import { compassBearing, compassLabel } from "../token-lamp-presets.js";
import { midpoint, type Point } from "./placement.js";

type Side = "left" | "right";
type Sight = "clear" | "both" | Side;
export type SightProbe = { id: string; side: Side };

function opposite(side: Side): Side { return side === "left" ? "right" : "left"; }

export function wallSightSetting(wall: Wall): Sight {
  if (!wall.blocksVision) return "clear";
  return wallSightDirection(wall) ? wall.blocksVisionFrom! : "both";
}

export function setWallSight(wall: Wall, setting: Sight): Wall {
  const { blocksVisionFrom: _side, ...other } = wall;
  return { ...other, blocksVision: setting !== "clear",
    ...(setting === "left" || setting === "right" ? { blocksVisionFrom: setting } : {}) };
}

/** Keep the eye close to this wall and inside map edges, even for oblique
 * spans. A barrier on the map edge has no outside viewing position. */
export function sightTestPoint(scene: Scene, wall: Wall, side: Side): Point | undefined {
  const direction = wallSightDirection({ ...wall, blocksVisionFrom: side });
  if (!direction) return;
  const center = midpoint(wall);
  const edge = (n: number, p: number, size: number) => n > 0 ? (size - p) / n : n < 0 ? -p / n : Infinity;
  const step = Math.min(sceneGridSize(scene) * .8, Math.max(8, Math.hypot(wall.x2 - wall.x1, wall.y2 - wall.y1) * .4),
    edge(direction.x, center.x, scene.width) * .75, edge(direction.y, center.y, scene.height) * .75);
  if (step < 1) return;
  return { x: center.x + direction.x * step, y: center.y + direction.y * step };
}

export function wallSideNames(wall: Wall) {
  const normal = wallSightDirection({ ...wall, blocksVisionFrom: "left" });
  return normal
    ? { left: compassLabel(compassBearing(normal.x, normal.y)) ?? "Left", right: compassLabel(compassBearing(-normal.x, -normal.y)) ?? "Right" }
    : { left: "Left", right: "Right" };
}

interface Props {
  scene: Scene;
  wall: Wall;
  probe?: SightProbe;
  onProbe(probe?: SightProbe): void;
  onChange(wall: Wall): void;
}

export function WallSightSettings({ scene, wall, probe, onProbe, onChange }: Props) {
  const blocked = wallSightSetting(wall);
  const side = blocked === "left" || blocked === "right" ? blocked : undefined;
  const names = wallSideNames(wall);
  const active = probe?.id === wall.id ? probe.side : undefined;
  const canAim = !!wallSightDirection({ ...wall, blocksVisionFrom: "left" });
  return <div className="wall-sight">
    <label>Sight and light
      <select value={blocked} onChange={(event) => onChange(setWallSight(wall, event.target.value as Sight))}>
        <option value="both">Blocked both ways</option>
        <option value="clear">Clear both ways</option>
        {(["left", "right"] as const).map((direction) => <option key={direction} value={direction} disabled={!canAim}>
          {names[opposite(direction)]} → {names[direction]} only
        </option>)}
      </select>
    </label>
    {side && <>
      <p>{wallBlocksVision(wall) ? "The arrow points" : "When closed, sight passes"} from {names[opposite(side)].toLowerCase()} to {names[side].toLowerCase()}. Movement stays {wallBlocksMovement({ ...wall, open: false }) ? "blocked" : "clear"} both ways{wall.open ? " when closed" : ""}.</p>
      <button type="button" className="ghost-button" onClick={() => onChange(setWallSight(wall, opposite(side)))}>
        <ArrowRightLeft size={15} aria-hidden="true" /> Flip direction
      </button>
      <div role="group" aria-label="Test sight from each side">
        {(["left", "right"] as const).map((direction) => <button key={direction} type="button" className="ghost-button"
          aria-pressed={active === direction} disabled={!sightTestPoint(scene, wall, direction)}
          onClick={() => onProbe(active === direction ? undefined : { id: wall.id, side: direction })}>
          Test {names[direction].toLowerCase()}
        </button>)}
      </div>
      {active && <p role="status">From the {names[active].toLowerCase()}, this barrier {wallBlocksVision(wall) && side === active ? "blocks" : "allows"} sight. The test ignores fog and darkness.</p>}
    </>}
  </div>;
}
