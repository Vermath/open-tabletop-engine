import type { LightSource, Wall } from "@open-tabletop/core";
import { memo } from "react";
import { safeLightCssColor } from "../light-color.js";
import { DoorGlyph } from "../board-layers.js";
import { WallSightArrow } from "../wall-sight-arrow.js";
import type { Feature, Geometry, Tool } from "./edit.js";
import { endOf, midpoint, startOf, type Point } from "./placement.js";

function Line({ wall, unit }: { wall: Wall; unit: number }) {
  const position = midpoint(wall);
  const line = { x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2 };
  return <>
    <line className="trace-under" {...line} />
    <line className="trace-line" {...line} />
    <line className="trace-hit" {...line} />
    {wall.blocksVisionFrom && <WallSightArrow wall={wall} unit={unit} />}
    {wall.concealed ? <DoorGlyph wall={wall} unit={unit} /> : (wall.kind === "door" || wall.kind === "window") &&
      <circle className="geometry-latch" cx={position.x} cy={position.y} r="var(--latch)" />}
  </>;
}

function Lamp({ light, unit }: { light: LightSource; unit: number }) {
  return <>
    <circle className="trace-core" cx={light.x} cy={light.y} r={6 * unit} style={{ fill: safeLightCssColor(light.color, light.kind) }} />
    <circle className="trace-hit" cx={light.x} cy={light.y} r={9 * unit} />
  </>;
}

/** Keep the static layer stable as the pointer crosses a busy map. */
export const Drawing = memo(function Drawing({ geometry, selected, unit }: { geometry: Geometry; selected?: Feature; unit: number }) {
  return <>
    {geometry.walls.map((wall, index) => <g key={wall.id} data-wall={index} className="trace-proposal"
      data-active={selected === wall} data-open={wall.open} data-locked={wall.locked} data-kind={wall.kind ?? "wall"}>
      <Line wall={wall} unit={unit} />
    </g>)}
    {geometry.lights.map((light, index) => <g key={light.id} data-light={index} className="trace-proposal"
      data-active={selected === light} data-kind={light.kind ?? "light"}>
      <Lamp light={light} unit={unit} />
    </g>)}
  </>;
});

export type Grip = "start" | "end" | "move" | "radius";

export function Grips({ feature, unit }: { feature: Feature; unit: number }) {
  function handle(point: Point, grip: Grip) {
    return <g data-grip={grip}>
      <circle className="trace-grip" cx={point.x} cy={point.y} r={6 * unit} />
      <circle className="trace-hit" cx={point.x} cy={point.y} r={10 * unit} />
    </g>;
  }
  if ("x1" in feature) return <>
    {handle(startOf(feature), "start")}
    {handle(endOf(feature), "end")}
  </>;
  const radius = feature.dimRadius ?? feature.radius;
  return <>
    <circle className="geometry-radius" cx={feature.x} cy={feature.y} r={radius} />
    {feature.brightRadius !== undefined && feature.brightRadius < radius && <circle className="geometry-radius" cx={feature.x} cy={feature.y} r={feature.brightRadius} />}
    {handle({ x: feature.x + radius, y: feature.y }, "radius")}
    {handle(feature, "move")}
  </>;
}

export function Guide({ tool, cursor, anchor, unit, moving, sight }: {
  tool: Tool; cursor?: Point; anchor?: Point; unit: number; moving?: Feature; sight?: Point;
}) {
  return <g className="trace-pencil">
    {sight && <>
      <circle cx={sight.x} cy={sight.y} r={8 * unit} />
      <circle cx={sight.x} cy={sight.y} r={3 * unit} fill="var(--color-black)" />
    </>}
    {moving && ("x1" in moving ? <Line wall={moving} unit={unit} /> : <Lamp light={moving} unit={unit} />)}
    {cursor && <>
      <circle cx={cursor.x} cy={cursor.y} r={4 * unit} />
      {anchor && (tool === "room"
        ? <rect x={Math.min(anchor.x, cursor.x)} y={Math.min(anchor.y, cursor.y)} fill="transparent"
          width={Math.abs(anchor.x - cursor.x)} height={Math.abs(anchor.y - cursor.y)} />
        : <line x1={anchor.x} y1={anchor.y} x2={cursor.x} y2={cursor.y} />)}
    </>}
  </g>;
}
