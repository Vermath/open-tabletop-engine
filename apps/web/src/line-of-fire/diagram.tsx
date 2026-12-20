import { tokenCenter, wallBlocksMovement, wallBlocksVision, type Scene, type Token, type VisionPoint } from "@open-tabletop/core";
import { useId } from "react";
import type { FiringLine, Mode } from "./rays.js";

interface DiagramProps {
  scene: Scene;
  art?: string;
  origin: VisionPoint;
  targets: Token[];
  target: Token;
  line: FiringLine;
  mode: Mode;
  wide: boolean;
  choose(id: string): void;
}

function frame(scene: Scene, origin: VisionPoint, token: Token, wide: boolean) {
  if (wide) return [0, 0, scene.width, scene.height];
  const x = Math.min(origin.x, token.x), y = Math.min(origin.y, token.y);
  const w = Math.max(origin.x, token.x + token.width) - x;
  const h = Math.max(origin.y, token.y + token.height) - y;
  const margin = Math.max(w * .09, h * .09, token.width * .75, token.height * .75);
  return [x - margin, y - margin, w + margin * 2, h + margin * 2];
}

/** The figure is a local schematic. Native select controls provide the
 * equivalent of tapping a figure, including for stacked targets. */
export function FireDiagram({ scene, art, origin, targets, target, line, mode, wide, choose }: DiagramProps) {
  const pattern = "trace-" + useId().replace(/:/g, "");
  const box = frame(scene, origin, target, wide);
  const unit = Math.max(box[2]!, box[3]!) / 95;
  const spacing = unit * 4;
  const source = "translate(" + origin.x + " " + origin.y + ")";
  return <svg className="fire-stage" viewBox={box.join(" ")} aria-hidden="true" data-map-view={wide ? "map" : "pair"}>
    <defs><pattern id={pattern} width={spacing} height={spacing} patternUnits="userSpaceOnUse">
      <circle cx={unit * 2} cy={unit * 2} r={unit * .18} fill="currentColor" />
    </pattern></defs>
    <rect width={scene.width} height={scene.height} fill={"url(#" + pattern + ")"} opacity=".25" />
    {art && <image width={scene.width} height={scene.height} href={art} preserveAspectRatio="none" opacity=".52" />}
    {scene.walls.map((wall) => <line key={wall.id} className="fire-wall" data-kind={wall.kind}
      data-blocks={mode === "physical" ? wallBlocksMovement(wall) : wallBlocksVision(wall)}
      x1={wall.x1} y1={wall.y1} x2={wall.x2} y2={wall.y2} />)}
    {targets.map((token) => {
      const center = tokenCenter(token);
      return <g key={token.id} className="fire-person" data-chosen={token.id === target.id}
        onClick={() => choose(token.id)}>
        <circle cx={center.x} cy={center.y} r={Math.max(Math.min(token.width, token.height) * .45, unit)} />
        <title>{token.name}</title>
      </g>;
    })}
    <rect className="fire-outline" x={target.x} y={target.y} width={target.width} height={target.height} rx={unit * .4} />
    {line.rays.map((ray, index) => {
      const hit = ray[mode];
      const end = hit?.point ?? ray.end;
      return <g className="fire-path" data-ray={hit ? "blocked" : "clear"} key={index}>
        {hit && <line className="fire-behind" x1={end.x} y1={end.y} x2={ray.end.x} y2={ray.end.y} />}
        <line x1={origin.x} y1={origin.y} x2={end.x} y2={end.y} />
        {hit ? <rect x={end.x - unit} y={end.y - unit} width={2 * unit} height={2 * unit}
          transform={`rotate(45 ${end.x} ${end.y})`} />
          : <circle cx={end.x} cy={end.y} r={unit * .85} />}
      </g>;
    })}
    <g className="fire-source" transform={source + " scale(" + unit + ")"}>
      <circle r="2" />
      <path d="M-3 0 H-1 M1 0 H3 M0 -3 V-1 M0 1 V3" />
    </g>
  </svg>;
}
