import { isProjectedGrid, templateTargets, tokenCenter, type Scene, type SceneAnnotation, type Token } from "@open-tabletop/core";
import { useId } from "react";
import { ProjectedArea } from "../projected-grid.js";
import { templateConePoints } from "../scene-annotations.js";

function TargetRing({ token, pixel }: { token: Token; pixel: number }) {
  const { x, y } = tokenCenter(token);
  const r = Math.max(token.width, token.height) / 2 + 4 * pixel;
  return <g transform={`translate(${x} ${y})`} fill="none" data-template-token={token.id}>
    <circle r={r} stroke="var(--color-black)" strokeWidth={5 * pixel} opacity=".8" />
    <circle r={r} stroke="currentColor" strokeWidth={3 * pixel} />
    <circle r={r} stroke="var(--color-white)" pathLength={100} strokeDasharray="10 15" strokeDashoffset="5" strokeWidth={2 * pixel} />
  </g>;
}

export function TemplateArtwork({ scene, annotation, pixel, label, preview }: {
  scene: Scene; annotation: SceneAnnotation; pixel: number; label: string; preview?: Token[];
}) {
  const id = useId();
  const [start, end] = annotation.points;
  if (!start) return null;
  const shape = annotation.templateShape ?? "circle";
  const radius = annotation.radius ?? 0;
  const { color } = annotation;
  const line = end && { x1: start.x, y1: start.y, x2: end.x, y2: end.y };
  const cone = shape === "cone" ? templateConePoints(annotation) : undefined;
  const fill = "url(#" + id + ")";
  const projected = shape === "circle" && isProjectedGrid(scene.gridType);
  const targets = preview && templateTargets(scene, annotation, preview);
  const text = targets ? label + " · " + targets.length + " in area" : label;
  const natural = (text.length * 7.4 + 20) * pixel;
  const width = Math.min(scene.width * .94, natural);
  const midX = end && shape !== "circle" ? (start.x + end.x) / 2 : start.x;
  const midY = end && shape !== "circle" ? (start.y + end.y) / 2 : start.y;
  const x = Math.max(width / 2, Math.min(scene.width - width / 2, midX));
  const y = Math.max(14 * pixel, Math.min(scene.height - 14 * pixel, midY - (preview ? 32 : 18) * pixel));
  return <>
    <g className={"scene-annotation template " + shape + "-template"} style={{ color }}>
      {shape !== "line" && !projected && <defs>
        <radialGradient id={id}>
          <stop offset="0" stopColor={color} stopOpacity=".32" />
          <stop offset=".72" stopColor={color} stopOpacity=".12" />
          <stop offset="1" stopColor={color} stopOpacity=".44" />
        </radialGradient>
      </defs>}
      {shape === "line" && line && <line className="template-area" {...line}
        style={{ strokeWidth: Math.max(2, scene.gridSize), vectorEffect: "none" }} />}
      {cone && <polygon points={cone} style={{ fill }} />}
      {shape === "circle" && (projected ? <ProjectedArea scene={scene} start={start} radius={radius} />
        : <circle cx={start.x} cy={start.y} r={radius} style={{ fill }} />)}
      {line && <line {...line} opacity={shape === "line" ? .96 : .72} />}
      <path transform={`translate(${start.x} ${start.y}) scale(${pixel})`} d="M-8 0H8M0-8V8" stroke="var(--color-white)" strokeWidth="2" />
    </g>
    <g style={{ color }}>
      {targets?.map((token) => <TargetRing key={token.id} token={token} pixel={pixel} />)}
      <g className="template-readout" data-in-area={targets?.length} transform={`translate(${x} ${y})`}>
        <rect width={width} height={22 * pixel} x={-width / 2} y={-11 * pixel} rx={6 * pixel}
          fill="var(--color-black)" fillOpacity=".85" stroke={color} strokeWidth={pixel} />
        <text textAnchor="middle" fill="var(--color-white)" y={4 * pixel} style={{ fontWeight: 650, fontSize: 13 * pixel }}
          textLength={width < natural ? width * .92 : undefined} lengthAdjust="spacingAndGlyphs">{text}</text>
      </g>
    </g>
  </>;
}
