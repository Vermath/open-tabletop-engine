import {
  isProjectedGrid, sceneGridSize, spellLook, spellZoneRegion, tokenCenter,
  type Scene, type SpellZoneShape, type Token, type VisionPoint,
} from "@open-tabletop/core";
import type { CombatZoneSpell } from "@open-tabletop/api-contracts";
import { useId, type CSSProperties, type ReactNode } from "react";
import { momentColors } from "../moment-colors.js";
import { ProjectedArea } from "../projected-grid.js";
import { seeded } from "../spell-painter.js";
import "./zone-art.css";

type Art = { cell: number; random(): number; shades: readonly [string, string, string] };

const at = (center: VisionPoint, radius: number, angle: number) =>
  ({ x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius });
const path = (...parts: Array<string | number>) => parts.map((part) => typeof part === "number" ? Math.round(part * 10) / 10 : part).join(" ");
/** Neighbours never move in step. */
const beat = (random: () => number) => ({ "--beat": -Math.round(random() * 100) / 100 }) as CSSProperties;

function middle(points: readonly VisionPoint[]): VisionPoint {
  return { x: points.reduce((sum, p) => sum + p.x, 0) / points.length, y: points.reduce((sum, p) => sum + p.y, 0) / points.length };
}

/** Strands from the middle to the edges, tied together by sagging rings. */
function Strands({ points, shades: [, fine, white], random }: Art & { points: VisionPoint[] }) {
  const center = middle(points);
  const spokes = points.flatMap((corner, i) => {
    const next = points[(i + 1) % points.length]!;
    return [corner, ...[1 / 3, 2 / 3].map((t) => ({ x: corner.x + (next.x - corner.x) * t, y: corner.y + (next.y - corner.y) * t }))];
  });
  const rings = [.24, .44, .64, .84].map((reach) => spokes.map((end, i) => {
    const jitter = reach + (random() - .5) * .06;
    const a = { x: center.x + (end.x - center.x) * jitter, y: center.y + (end.y - center.y) * jitter };
    const next = spokes[(i + 1) % spokes.length]!;
    const b = { x: center.x + (next.x - center.x) * reach, y: center.y + (next.y - center.y) * reach };
    const sag = { x: (a.x + b.x) / 2 + (center.x - (a.x + b.x) / 2) * .16, y: (a.y + b.y) / 2 + (center.y - (a.y + b.y) / 2) * .16 };
    return path("M", a.x, a.y, "Q", sag.x, sag.y, b.x, b.y);
  }).join(""));
  return <g className="zone-breathe" fill="none" strokeLinecap="round">
    <path d={spokes.map((end) => path("M", center.x, center.y, "L", end.x, end.y)).join("")} stroke={white} strokeWidth={1.6} strokeOpacity={.75} />
    <path d={rings.join("")} stroke={fine} strokeWidth={1.2} strokeOpacity={.8} />
  </g>;
}

function Vines({ points, shades: [base, fine], random, cell }: Art & { points: VisionPoint[] }) {
  const [a, , c] = points as [VisionPoint, VisionPoint, VisionPoint];
  return <>{Array.from({ length: 16 }, (_, i) => {
    // One to each quarter of a quarter, so they cover the ground evenly.
    const x = a.x + (c.x - a.x) * (i % 4 + .2 + random() * .6) / 4, y = a.y + (c.y - a.y) * (Math.floor(i / 4) + .5 + random() * .45) / 4;
    const lean = (random() - .5) * cell, tall = cell * (.55 + random() * .45);
    const tip = { x: x + lean, y: y - tall };
    return <g key={i} className="zone-sway" style={beat(random)}>
      <path d={path("M", x, y, "C", x - lean, y - tall * .4, x + lean * 1.6, y - tall * .5, tip.x, tip.y)} fill="none" stroke={base} strokeWidth={cell * .09} strokeLinecap="round" className="zone-solid" />
      {[.35, .65, 1].map((t, leaf) => <ellipse key={t} cx={x + lean * t * t} cy={y - tall * t} rx={cell * .13} ry={cell * .06} fill={fine}
        transform={`rotate(${leaf % 2 ? 32 : -38} ${x + lean * t * t} ${y - tall * t})`} />)}
    </g>;
  })}</>;
}

function Slick({ points, shades: [, , white], random, cell }: Art & { points: VisionPoint[] }) {
  const [a, , c] = points as [VisionPoint, VisionPoint, VisionPoint];
  return <>{Array.from({ length: 9 }, (_, i) => {
    const x = a.x + (c.x - a.x) * (.14 + random() * .72), y = a.y + (c.y - a.y) * (.14 + random() * .72), r = cell * (.16 + random() * .24);
    return <g key={i} className="zone-breathe" style={beat(random)}>
      <ellipse cx={x} cy={y} rx={r * 1.5} ry={r} fill="var(--ink)" fillOpacity={.45} />
      <ellipse cx={x - r * .4} cy={y - r * .35} rx={r * .5} ry={r * .16} fill={white} fillOpacity={.55} />
    </g>;
  })}</>;
}

/** Guardian spirits and pack animals circle whoever they protect. */
function Orbit({ center, radius, shades: [base, fine, white], cell, paws }: Art & { center: VisionPoint; radius: number; paws?: boolean }) {
  const reach = radius - cell * .42;
  return <>
    <circle className="zone-turn-back" cx={center.x} cy={center.y} r={radius * .82} fill="none" stroke={fine} strokeOpacity={.4} strokeDasharray="3 9" />
    <g className="zone-turn">
      {/* Keeps the group's box centred, so it turns around the caster. */}
      <circle cx={center.x} cy={center.y} r={radius} fill="none" />
      {Array.from({ length: paws ? 6 : 5 }, (_, i) => {
        const angle = i * Math.PI * 2 / (paws ? 6 : 5), spot = at(center, reach, angle);
        const r = cell * .15;
        return <g key={i} transform={`translate(${Math.round(spot.x)} ${Math.round(spot.y)}) rotate(${Math.round(angle * 180 / Math.PI) + 90})`}>
          {paws ? <g fill={fine} fillOpacity={.85}>
            <ellipse cx={0} cy={r * .4} rx={r * .8} ry={r * .65} />
            {[-1, -.35, .35, 1].map((side) => <circle key={side} cx={side * r * .8} cy={-r * (.75 - Math.abs(side) * .35)} r={r * .28} />)}
          </g> : <>
            <path d={path("M", r * 3.4, 0, "Q", r, r * 1.1, 0, r * .7, "Q", -r, 0, 0, -r * .7, "Q", r, -r * .5, r * 3.4, 0)} fill={base} fillOpacity={.65} transform="scale(-1 1)" />
            <circle r={r * .8} fill={fine} />
            <circle r={r * .4} fill={white} />
          </>}
        </g>;
      })}
    </g>
  </>;
}

function Fog({ center, radius, shades: [base, fine], random }: Art & { center: VisionPoint; radius: number }) {
  return <>{Array.from({ length: 9 }, (_, i) => {
    const spot = at(center, radius * (i ? .32 + random() * .28 : 0), i * 2.4);
    return <circle key={i} className="zone-drift" style={beat(random)} cx={spot.x} cy={spot.y} r={radius * (.3 + random() * .1)} fill={i % 2 ? base : fine} fillOpacity={.17} />;
  })}</>;
}

function Swarm({ center, radius, shades: [, fine], random, cell }: Art & { center: VisionPoint; radius: number }) {
  return <>{["zone-turn", "zone-turn-back", "zone-turn"].map((turn, ring) => <g key={ring} className={turn} style={{ "--pace": .35 + ring * .2 } as CSSProperties}>
    <circle cx={center.x} cy={center.y} r={radius} fill="none" />
    <path d={Array.from({ length: 22 }, () => {
      const spot = at(center, radius * Math.sqrt(random()) * .95, random() * Math.PI * 2);
      return path("M", spot.x, spot.y, "l", cell * (random() - .5) * .16, cell * (random() - .5) * .16);
    }).join("")} stroke={ring === 1 ? "var(--ink)" : fine} strokeWidth={cell * .06} strokeLinecap="round" className="zone-solid" />
  </g>)}</>;
}

function Shards({ center, radius, shades: [base, fine, white], random, cell }: Art & { center: VisionPoint; radius: number }) {
  return <>{Array.from({ length: 16 }, (_, i) => {
    const spot = at(center, radius * Math.sqrt((i + .5) / 16) * .9, i * 2.4), r = cell * (.12 + random() * .16);
    return <path key={i} className={i % 3 ? undefined : "zone-breathe"} style={beat(random)} transform={`rotate(${Math.round(random() * 180)} ${Math.round(spot.x)} ${Math.round(spot.y)})`}
      d={path("M", spot.x, spot.y - r * 1.7, "L", spot.x + r * .6, spot.y, "L", spot.x, spot.y + r * 1.2, "L", spot.x - r * .6, spot.y, "Z")}
      fill={i % 2 ? fine : base} fillOpacity={.7} stroke={white} strokeOpacity={.8} />;
  })}</>;
}

function Flames({ spots, shades: [base, fine, white], random, cell }: Art & { spots: VisionPoint[] }) {
  return <>{spots.map(({ x, y }, i) => {
    const w = cell * .27, h = cell * (.75 + random() * .4);
    const tongue = (scale: number) => path("M", x - w * scale, y, "Q", x - w * scale * 1.2, y - h * scale * .5, x, y - h * scale, "Q", x + w * scale * 1.2, y - h * scale * .5, x + w * scale, y, "Q", x, y + w * .7, x - w * scale, y, "Z");
    return <g key={i} className="zone-flicker" style={beat(random)}>
      <path d={tongue(1)} fill={base} fillOpacity={.8} />
      <path d={tongue(.66)} fill={fine} />
      <path d={tongue(.34)} fill={white} fillOpacity={.9} />
    </g>;
  })}</>;
}

function flameSpots(shape: Extract<SpellZoneShape, { kind: "wall" | "ring" }>, cell: number): VisionPoint[] {
  if (shape.kind === "ring") {
    const count = Math.max(8, Math.round(shape.radius * Math.PI * 2 / (cell * .55)));
    return Array.from({ length: count }, (_, i) => at(shape.center, shape.radius, i * Math.PI * 2 / count)).sort((a, b) => a.y - b.y);
  }
  const [from, to] = shape.points;
  const count = Math.max(2, Math.min(40, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / (cell * .45))));
  return Array.from({ length: count + 1 }, (_, i) => ({ x: from.x + (to.x - from.x) * i / count, y: from.y + (to.y - from.y) * i / count }))
    .sort((a, b) => a.y - b.y);
}

/** One lingering spell. Everyone who can see it gets the same picture, made from
 * its name and place alone. `anchor` is where the piece it follows is drawn now. */
export function ZoneArt({ scene, spell, point, anchor, damageType, shared = true }: {
  scene: Scene; spell: CombatZoneSpell; point: VisionPoint; anchor?: Token; damageType?: string; shared?: boolean;
}) {
  const id = useId();
  const center = anchor ? tokenCenter(anchor) : point;
  const shape = spellZoneRegion(scene, spell, center, anchor)?.shape;
  if (!shape) return null;
  const shades = momentColors[spellLook(spell.id, damageType)];
  const [base, fine] = shades;
  const cell = sceneGridSize(scene);
  const seed = [...spell.id].reduce((sum, letter) => Math.imul(sum, 31) + letter.charCodeAt(0) >>> 0, 7);
  const art: Art = { shades, cell, random: seeded(seed) };
  const rim = { stroke: fine, strokeWidth: 2, strokeOpacity: .85, strokeDasharray: shared ? undefined : "7 4" };
  let content: ReactNode;
  if (shape.kind === "polygon") {
    const Texture = spell.id === "web" ? Strands : spell.id === "entangle" ? Vines : Slick;
    content = <>
      <polygon points={shape.points.map((p) => p.x + "," + p.y).join(" ")} fill={base} fillOpacity={spell.id === "web" ? .16 : .26} {...rim} />
      <Texture {...art} points={shape.points} />
    </>;
  } else if (shape.kind === "circle" && isProjectedGrid(scene.gridType)) {
    content = <g fill={base} fillOpacity={.24} {...rim}><ProjectedArea scene={scene} start={shape.center} radius={shape.radius} /></g>;
  } else if (shape.kind === "circle") {
    const hollow = !!anchor;
    const Texture = spell.id === "cloudkill" ? Fog : spell.id === "insect-plague" ? Swarm : spell.id === "ice-storm" ? Shards : Orbit;
    content = <>
      <radialGradient id={id} gradientUnits="userSpaceOnUse" cx={shape.center.x} cy={shape.center.y} r={shape.radius}>
        <stop offset={hollow ? "45%" : "0%"} stopColor={base} stopOpacity={hollow ? .05 : .3} />
        <stop offset="100%" stopColor={base} stopOpacity={hollow ? .38 : .18} />
      </radialGradient>
      <circle cx={shape.center.x} cy={shape.center.y} r={shape.radius} fill={`url(#${id})`} {...rim} />
      <Texture {...art} center={shape.center} radius={shape.radius} paws={spell.id === "conjure-animals"} />
    </>;
  } else {
    const heat = shape.kind === "ring"
      ? <circle cx={shape.center.x} cy={shape.center.y} r={(shape.heat[0] + shape.heat[1]) / 2} fill="none" strokeWidth={shape.heat[1] - shape.heat[0]} className="zone-solid" />
      : <polygon points={shape.heat.map((p) => p.x + "," + p.y).join(" ")} fill={base} stroke="none" />;
    content = <>
      <g className="zone-breathe" stroke={base} strokeOpacity={shape.kind === "ring" ? .2 : undefined} fillOpacity={.2}>{heat}</g>
      {shape.kind === "ring" ? <circle cx={shape.center.x} cy={shape.center.y} r={shape.radius} fill="none" {...rim} />
        : <line x1={shape.points[0].x} y1={shape.points[0].y} x2={shape.points[1].x} y2={shape.points[1].y} {...rim} />}
      <Flames {...art} spots={flameSpots(shape, cell)} />
    </>;
  }
  return <g className="zone-art" data-spell-zone={spell.id}>{content}</g>;
}
