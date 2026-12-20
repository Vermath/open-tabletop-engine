import type { Token } from "@open-tabletop/core";
import { previewFrame, useTokenMotion, type TokenMotion } from "./board-token-motion.js";
import { auraRim, auraShape, auraStyle, auraUnit, displayAuras, type AuraFrame, type AuraMap } from "./token-auras.js";
import "./board-auras.css";

interface Props {
  scene: AuraMap;
  tokens: Token[];
  selectedId?: string;
  pixel: number;
  motion?: TokenMotion;
  frame(token: Token): AuraFrame;
}

/** A single board-space layer, clipped alongside terrain by fog and roofs.
 * Rings are passive guides. They create no light, movement or rules effects. */
export function BoardAuras({ scene, tokens, selectedId, pixel, frame, motion }: Props) {
  const draft = useTokenMotion(motion);
  if (!tokens.length) return null;
  const rings = tokens.flatMap((token) => {
    const selected = token.id === selectedId;
    const position = previewFrame(draft, token.id) ?? frame(token);
    const labelRows: number[] = [];
    return displayAuras(scene, token).map((aura, index) => {
      const { color, pattern } = auraStyle(aura.color);
      const shape = auraShape(scene, position, aura.radius);
      const label = aura.radius + " " + auraUnit(scene);
      const labelWidth = (label.length * 7 + 12) * pixel;
      const center = shape.x + shape.width / 2;
      const showLabel = selected && position.y - shape.y > 41 * pixel && shape.y > 11 * pixel &&
        center > labelWidth / 2 && center < scene.width - labelWidth / 2 &&
        !labelRows.some((y) => Math.abs(y - shape.y) < 24 * pixel);
      if (showLabel) labelRows.push(shape.y);
      return <g key={token.id + ":" + index} data-aura-of={token.id} data-selected={selected || undefined} color={color}>
        <rect className="aura-halo" {...shape} stroke={auraRim(color)} vectorEffect="non-scaling-stroke" />
        <rect className="aura-edge" {...shape} vectorEffect="non-scaling-stroke" strokeDasharray={pattern || undefined} />
        {showLabel && <g className="aura-measure" transform={`translate(${center} ${shape.y}) scale(${pixel})`}>
          <rect x={-labelWidth / pixel / 2} y={-10} width={labelWidth / pixel} height={20} rx={7} />
          <text textAnchor="middle" y={4}>{label}</text>
        </g>}
      </g>;
    });
  });
  return rings.length ? <svg className="board-auras" viewBox={`0 0 ${scene.width} ${scene.height}`} aria-hidden="true">{rings}</svg> : null;
}
