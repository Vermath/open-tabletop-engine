import type { DifficultTerrainRegion, TerrainSurface, VisionPoint } from "@open-tabletop/core";
import { memo, useId } from "react";
import { surfaces } from "./surface.js";

const rows = Array.from({ length: 9 }, (_, i) => i);
const flecks = Array.from({ length: 32 }, (_, i) => i);

function Water() {
  return <g fill="none" strokeLinecap="round">
    {rows.map((i) => <g key={i} transform={`translate(${(i * 31) % 78 - 65} ${i * 13 + 4})`}>
      <path d="M-40 1q17 -7 30 0t33 0 33 0 33 0 33 0 33 0 33 0 33 0" opacity=".35" stroke="#073447" strokeWidth="5"/>
      <path d="M3 -1q10 4 20 0t17 -2m18 4q8 1 18 -1m26 -1q8 3 18 1m10 -1l9 -1" opacity=".82" stroke="#a8f0e6" strokeWidth="1.3"/>
      <path d="M42 5l6 -1m28 -6h3m19 7h10m-91 -4h2" opacity=".56" stroke="#64daec" strokeWidth="2"/>
    </g>)}
    <path d="M16 21c13 -5 37 1 21 5m-18 0c9 3 13 1 17 1M60 74c20 -8 57 0 31 5m-15 0c7 2 11 2 15 1" stroke="#c1fcfa" opacity=".7"/>
  </g>;
}

function Roots() {
  return <g strokeLinecap="round">
    <g fill="none">
      {["M5 -6Q0 32 45 43T85 119", "M-5 91C47 66 9 47 54 13L59 -7", "M0 5Q39 19 36 64T102 85L126 91"].map((d) => <g key={d}>
        <path d={d} stroke="#242a12" strokeWidth="8" opacity=".75"/>
        <path d={d} stroke="#8a6531" strokeWidth="4"/>
        <path d={d} stroke="#e5ad61" strokeWidth="1" transform="translate(-1 -1)"/>
      </g>)}
    </g>
    {flecks.slice(0, 19).map((i) => <g key={i} transform={`translate(${(i * 37 + 8) % 113} ${(i * 19 + 11) % 105}) rotate(${i * 61})`}>
      <path d="M0 0Q-9 -9 -2 -18Q6 -11 0 0Z M0 -3Q2 -15 11 -14Q11 -6 0 -3Z" fill={i % 2 ? "#3d6624" : "#78a842"} stroke="#223716"/>
      <path d="M-3 -15L0 0L8 -12" fill="none" stroke="#c4d978" strokeWidth="1.2"/>
    </g>)}
  </g>;
}

function Rubble({ hot }: { hot: boolean }) {
  return <>
    {hot && <g transform="translate(0 1)">
      <path d="M0 22L34 11 53 34 70 38 82 68 112 72M46 37L37 52 20 56 13 81 0 91M82 68L59 79 63 96 57 112"
        fill="none" stroke="#f35325" strokeWidth="6" opacity=".89" />
      <path d="M0 22L34 11 53 34 70 38 82 68 112 72M46 37L37 52 20 56 13 81 0 91M82 68L59 79 63 96 57 112"
        fill="none" stroke="#ffe78b" strokeWidth="1.7" />
    </g>}
    {flecks.slice(0, 22).map((i) => <g key={i} transform={`translate(${(i * 31 + 9) % 111} ${(i * 47 + 12) % 109}) rotate(${i * 127}) scale(${.5 + (i % 5) * .25})`}>
      <path d="M-7 1L-4 -6 4 -7 9 -2 6 6 0 8 -7 5Z" fill={hot ? "#281f26" : "#37332f"} stroke="#211e1c" strokeWidth="1.8" />
      <path d="M-7 1L-4 -6 4 -7 8 -2 5 3 -2 4Z" fill={hot ? "#4b3434" : i % 2 ? "#8b8477" : "#b0a48b"} />
      <path d="M-7 1L-4 -6 4 -7 -3 -3Z" fill={hot ? "#bb5836" : "#ecddc4"} />
    </g>)}
    {hot && flecks.map((i) => <circle key={i} cx={i * 57 % 109} cy={i * 39 % 107} r={i % 2 + .5} fill={i % 3 ? "#ff9932" : "#ffee92"} />)}
  </>;
}

function Ice() {
  return <>
    <path d="M0 0H44L25 47 0 69ZM50 95L106 62 92 110ZM35 52L81 0 119 7 83 24Z" fill="#cdf9ff" opacity=".7"/>
    <path d="M55 59L105 3 66 65 26 91ZM28 4L9 49 13 20Z" fill="#396aa2" opacity=".52"/>
    <path d="M0 75L23 64 30 35 22 17 24 0M23 64L61 51 73 57 103 45 112 50M73 57L81 78 61 92 62 112M31 34L47 26 51 14M74 58L63 64 61 71"
      fill="none" stroke="#e1fbff" strokeWidth="2" />
    <path d="M53 12l1 8 8 1 -8 2 -1 8 -2 -8 -8 -2 8 -1ZM16 79l1 6 6 1 -6 1 -1 6 -1 -6 -6 -1 6 -1Z" fill="#fff" />
  </>;
}

function Mud() {
  return <>
    {rows.map((i) => <g key={i} transform={`translate(${(i * 24 + 8) % 107} ${(i * 37 + 7) % 99}) rotate(${i * 5 - 16})`}>
      <ellipse rx={10 + i % 4 * 3} ry={5 + i % 2 * 3} fill="#442d24" opacity=".7"/>
      <path d="M-12 0Q0 8 12 1" stroke="#e4b370" strokeWidth="2" fill="none" opacity=".8"/>
      <path d="M-4 -2h7" stroke="#cc9256" strokeLinecap="round" strokeWidth="1.4"/>
    </g>)}
    {flecks.map((i) => <circle key={i} cx={i * 26 % 109} cy={i * 57 % 107} r={1.4 + i % 2} fill={i % 3 ? "#60402b" : "#d3a56d"} />)}
  </>;
}

/** Original repeating artwork. Coordinates are anchored to the calibrated
 * grid so neighbouring strokes meet without texture jumps. */
const SurfaceArt = memo(function SurfaceArt({ surface }: { surface: TerrainSurface }) {
  if (surface === "water") return <Water />;
  if (surface === "roots") return <Roots />;
  if (surface === "ice") return <Ice />;
  if (surface === "mud") return <Mud />;
  if (surface === "plain") return null;
  return <Rubble hot={surface === "embers"} />;
});

export function SurfaceSwatch({ surface }: { surface: TerrainSurface }) {
  return <svg aria-hidden="true" width="100%" height="28" viewBox="0 0 112 112" preserveAspectRatio="xMidYMid slice">
    <rect width="112" height="112" fill={surfaces[surface][1]} />
    <SurfaceArt surface={surface} />
  </svg>;
}

type Area = Pick<DifficultTerrainRegion, "id" | "points" | "label" | "color" | "surface">;
const material = (area: Area) => area.surface && Object.hasOwn(surfaces, area.surface) ? area.surface : "plain";

/** All regions of one material reference a single pattern, independent of
 * the number of marks or the size of the map. */
export function TerrainArtwork({ regions, cell, origin, preview }: {
  regions: Area[]; cell?: number; origin?: VisionPoint; preview?: "add" | "erase";
}) {
  const id = useId();
  const size = Math.max(28, Math.min(700, (cell ?? 50) * 2.6));
  const active = [...new Set(regions.map(material))].filter((name) => name !== "plain");
  return <>
    {!!active.length && <defs>{active.map((surface) =>
      <pattern id={id + surface} key={surface} patternUnits="userSpaceOnUse" width={size} height={size}
        x={origin?.x ?? 0} y={origin?.y ?? 0} viewBox="0 0 112 112">
        <SurfaceArt surface={surface} />
      </pattern>)}</defs>}
    {regions.map((region) => {
      const surface = material(region);
      const { points, label } = region;
      const color = region.color ?? surfaces[surface][1];
      const coords = points.map((p) => p.x + "," + p.y).join(" ");
      if (!preview && surface === "plain") return <polygon key={region.id} points={coords} style={{ fill: color }}><title>{label}</title></polygon>;
      const d = "M" + coords + "Z";
      return <g key={region.id} className="painted-terrain" data-surface={surface} data-preview={preview} fillRule="evenodd">
        <title>{label}</title>
        <path d={d} fill={color} fillOpacity={surface === "plain" ? .28 : .66} stroke={preview === "erase" ? "var(--red)" : color}
          strokeWidth={preview ? 3 : 1.5} strokeLinejoin="round" strokeDasharray={preview ? "6 4" : undefined} vectorEffect="non-scaling-stroke" />
        {surface !== "plain" && <path d={d} fill={`url(#${id + surface})`} />}
      </g>;
    })}
  </>;
}
