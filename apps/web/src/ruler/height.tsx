import { measureTokenRange, tokenCenter, tokenElevation, type Scene, type Token } from "@open-tabletop/core";
import { ArrowLeftRight, X } from "lucide-react";
import { useImperativeHandle, useState, type Ref } from "react";
import { createPortal } from "react-dom";
import { annotationColor } from "../board-drawing.js";
import { TerrainRuler } from "../terrain/canvas.js";
import { describeRange, feet, nextPair, pickPair, selectPiece, swapPair, type Pair, type Range } from "./range.js";
import type { RulerActions } from "./waypoints.js";
import "./height.css";

interface Props {
  ref: Ref<RulerActions>;
  board: HTMLElement;
  pixel: number;
  scene: Scene;
  pieces: Token[];
  start: Pair;
  close(): void;
  announce(message: string): void;
}

const name = (piece: Token) => piece.name + " · " + feet(tokenElevation(piece));

/** Small side view. Using a single scale keeps the slope honest even for
 * pieces at the same map position or below ground. */
export function RangeProfile({ range }: { range: Range }) {
  if (!range.direct) return null;
  const scale = Math.min(62 / range.distance, 36 / Math.abs(range.rise));
  const half = range.distance * scale / 2;
  const offset = range.rise * scale / 2;
  return <svg className="height-profile" viewBox="0 0 76 50" aria-hidden="true">
    <polyline points={`${38 - half},${25 + offset} ${38 + half},${25 + offset} ${38 + half},${25 - offset}`}
      fill="none" stroke="currentColor" strokeWidth={1.5} strokeDasharray="4 3" />
    <line x1={38 - half} y1={25 + offset} x2={38 + half} y2={25 - offset} stroke="var(--teal)" strokeWidth={2.5} />
    <circle cx={38 - half} cy={25 + offset} r={4} fill="var(--accent-strong)" />
    <circle cx={38 + half} cy={25 - offset} r={4} fill="var(--teal)" />
  </svg>;
}

export function RangeReadout({ source, target, range }: { source: Token; target: Token; range: Range }) {
  const { title, detail } = describeRange(range);
  return <div className="height-result" role="status">
    <RangeProfile range={range} />
    <div>
      <span className="sr-only">{source.name} to {target.name}. </span>
      <strong>{title}</strong>
      <span>{detail}</span>
      {range.direct === undefined && <small>Gridless map. Pixels and feet stay separate.</small>}
    </div>
  </div>;
}

export default function HeightRuler({ board, scene, pieces, pixel, start, ref, announce, close }: Props) {
  const [pair, setPair] = useState(start);
  const from = pieces.find((piece) => piece.id === pair.from);
  const to = pieces.find((piece) => piece.id === pair.to);
  const range = from && to && measureTokenRange(scene, from, to);

  useImperativeHandle(ref, () => ({
    release(path, shift) {
      const next = pickPair(pieces, pair, path, shift, pixel);
      if (next) setPair(next);
      else announce("Tap a visible token or drag from one token to another.");
    },
    key(key, delta, shift) {
      if (key === "Escape") close();
      else if (delta) setPair(nextPair(pieces, pair, shift, key === "ArrowLeft" || key === "ArrowUp" || key === "PageUp" ? -1 : 1));
      else if (key === "Enter" || key === " ") setPair(swapPair(pair));
      else return false;
      return true;
    },
  }));

  function picker(origin: boolean, current?: Token) {
    return <label>
      {origin ? "From" : "To"}
      <select aria-label={origin ? "Range origin" : "Range target"} value={current?.id ?? ""}
        onChange={(event) => setPair(selectPiece(pair, origin, event.target.value))}>
        {!current && <option value="" disabled>Choose a token</option>}
        {pieces.map((piece) => <option key={piece.id} value={piece.id}>{name(piece)}</option>)}
      </select>
    </label>;
  }

  return <>
    {range && from && to && createPortal(<svg className="annotation-layer draft" aria-hidden="true" viewBox={`0 0 ${scene.width} ${scene.height}`}>
      <g className="scene-annotation ruler height-measurement" style={{ color: annotationColor("ruler") }}>
        <TerrainRuler scene={{ width: scene.width, height: scene.height }} points={[tokenCenter(from), tokenCenter(to)]}
          pixel={pixel} label={describeRange(range).title} />
      </g>
    </svg>, board)}
    <div className="ruler-waypoints height-ruler" role="group" aria-label="Token range"
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); close(); }
      }}>
      <div className="height-tools">
        <strong>Token range</strong>
        <button className="ghost-button" type="button" title="Swap direction" aria-label="Swap range direction"
          disabled={!from || !to} onClick={() => setPair(swapPair(pair))}><ArrowLeftRight size={16} /></button>
        <button className="ghost-button" type="button" title="Back to flat ruler" aria-label="Back to flat ruler"
          onClick={close}><X size={16} /></button>
      </div>
      {picker(true, from)}
      {picker(false, to)}
      {range && from && to ? <RangeReadout source={from} target={to} range={range} />
        : <span role="status">Choose two visible tokens.</span>}
      <small>Tap a target or drag between tokens. Center to center, ignoring obstacles.</small>
    </div>
  </>;
}
