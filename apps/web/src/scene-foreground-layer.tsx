import type { MapAsset, Scene, SceneForegroundTile, SceneForegroundView } from "@open-tabletop/core";
import { ChevronDown, MessageSquareText, X } from "lucide-react";
import { memo, useId, useState, type CSSProperties } from "react";
import { assetBlobUrl } from "./api.js";
import "./scene-foreground.css";

type Frame = Pick<SceneForegroundTile, "x" | "y" | "width" | "height">;
type Bounds = Pick<Scene, "width" | "height">;

export function foregroundPosition(frame: Frame, scene: Bounds): CSSProperties {
  return {
    left: `${100 * frame.x / scene.width}%`, top: `${100 * frame.y / scene.height}%`,
    width: `${100 * frame.width / scene.width}%`, height: `${100 * frame.height / scene.height}%`,
  };
}

export const foregroundTint = { roof: "#a75d42", canopy: "#497646" } as const;

/** Relief and staggered courses are drawn in tile space, so zooming leaves the ridge in place. */
function RoofArt() {
  const id = useId();
  return <svg aria-hidden="true" viewBox="0 0 240 160" preserveAspectRatio="none">
    <defs>
      <pattern id={id} width="24" height="16" patternUnits="userSpaceOnUse">
        <path fill="currentColor" d="M0 0H24V16H0z" />
        <path fill="#fff" opacity=".08" d="M0 0h12v8H0zm6 8h12v8H6z" />
        <path fill="none" stroke="#20101a" opacity=".46" d="M0 7.5h24M0 15.5h24M0 0v8m12-8v8M6 8v8m12-8v8" />
        <path stroke="#ffe7b9" opacity=".3" d="M0 1h24M0 9h24" />
      </pattern>
      <linearGradient id={id + "-sun"} x2="0" y2="1">
        <stop stopColor="#fff2c3" stopOpacity=".15" />
        <stop offset=".49" stopColor="#fff2c3" stopOpacity=".03" />
        <stop offset=".51" stopColor="#20101a" stopOpacity=".5" />
        <stop offset="1" stopColor="#20101a" stopOpacity=".24" />
      </linearGradient>
    </defs>
    <rect width="240" height="160" fill={`url(#${id})`} />
    <rect width="240" height="160" fill={`url(#${id}-sun)`} />
    <path d="M0 0 72 80 0 160z" fill="#fff4c2" opacity=".18" />
    <path d="M240 0 168 80 240 160z" fill="#170c1b" opacity=".36" />
    <g fill="none" strokeLinejoin="round">
      <path stroke="#1d0f16" strokeWidth="8" opacity=".5" d="m0 2 72 80h96l72-80M72 82 0 162m168-80 72 80" />
      <path stroke="currentColor" strokeWidth="6" d="M0 0 72 80h96l72-80M72 80 0 160m168-80 72 80" />
      <path stroke="#ffedbf" strokeWidth="1.8" opacity=".55" d="M0 0 72 79h96l72-79M72 79 0 159m168-80 72 80" />
      <rect x="1" y="1" width="238" height="158" stroke="#211812" strokeWidth="3" opacity=".6" />
    </g>
  </svg>;
}

const boughs = [
  [32, 30, 38], [145, 15, 35], [208, 36, 43], [87, 29, 43], [23, 87, 37],
  [195, 128, 56], [111, 132, 48], [52, 129, 51], [231, 78, 33], [173, 69, 53],
  [78, 75, 46], [124, 76, 48],
] as const;

function CanopyArt() {
  const id = useId();
  return <svg aria-hidden="true" viewBox="0 0 240 160" preserveAspectRatio="none">
    <defs>
      <radialGradient id={id} cx=".36" cy=".27" r=".75">
        <stop stopColor="#f9ffad" stopOpacity=".45" />
        <stop offset=".48" stopColor="currentColor" />
        <stop offset="1" stopColor="#071e1d" stopOpacity=".52" />
      </radialGradient>
      <pattern id={id + "-leaves"} width="29" height="23" patternUnits="userSpaceOnUse">
        <path fill="#f4ffc5" opacity=".22" d="M3 6Q4 1 10 2Q8 6 3 6M22 15Q26 15 27 21Q22 19 22 15M2 15Q3 11 6 11Q5 15 2 15" />
        <path fill="#052d18" opacity=".32" d="M12 18Q15 13 20 14Q18 18 12 18M16 3Q21 3 22 8Q16 7 16 3" />
      </pattern>
    </defs>
    <rect width="240" height="160" fill="currentColor" />
    {boughs.map(([cx, cy, r]) => <circle key={cx} cx={cx} cy={cy} r={r} fill={`url(#${id})`} />)}
    <rect width="240" height="160" fill={`url(#${id}-leaves)`} />
  </svg>;
}

export function ForegroundArt({ tile, image }: { tile: SceneForegroundTile; image?: MapAsset }) {
  if (tile.kind === "cue") return null;
  if (tile.kind === "image") return image?.url && <img key={image.updatedAt} src={assetBlobUrl(image)}
    alt="" draggable={false} onError={(event) => { event.currentTarget.hidden = true; }} />;
  return <span className="foreground-art" style={{ color: tile.tint ?? foregroundTint[tile.kind] }}>
    {tile.kind === "canopy" ? <CanopyArt /> : <RoofArt />}
  </span>;
}

export const SceneForegroundLayer = memo(function SceneForegroundLayer(props: Bounds & {
  tiles?: SceneForegroundTile[]; images: Map<string, MapAsset>; raised?: string[]; fog: boolean; editing: boolean;
}) {
  if (!props.tiles?.length) return null;
  const raised = new Set(props.raised);
  return <div className="scene-foreground" data-fog={props.fog || undefined} data-gm={props.editing || undefined} aria-hidden="true">
    {props.tiles.map((tile) => {
      const lifted = Boolean(tile.lifted || raised.has(tile.id));
      return <div key={tile.id} className="foreground-tile" data-foreground-id={tile.id} data-kind={tile.kind}
        data-shape={tile.shape} data-raised={lifted} data-audience={tile.audience} style={foregroundPosition(tile, props)}>
        <ForegroundArt tile={tile} image={tile.imageAssetId ? props.images.get(tile.imageAssetId) : undefined} />
        {(tile.showLabel || tile.kind === "cue") && !lifted && <span className="foreground-label">{tile.label}</span>}
      </div>;
    })}
  </div>;
});

type Entry = SceneForegroundView["entries"][number];

function EntryMessage({ entry, readOnly }: { entry: Entry; readOnly: boolean }) {
  const [collapsed, collapse] = useState(false);
  if (collapsed) return <button type="button" className="ghost-button small" onClick={() => collapse(false)}>
    <MessageSquareText size={15} /> {entry.label}<ChevronDown size={14} />
  </button>;
  return <article className="foreground-entry">
    <MessageSquareText size={17} aria-hidden="true" />
    <div><strong>{entry.label}</strong><p>{entry.text}</p></div>
    {!readOnly && <button type="button" className="icon-button" aria-label={`Collapse ${entry.label}`} onClick={() => collapse(true)}><X size={16} /></button>}
  </article>;
}

/** Removing the keyed entry on exit resets dismissal for the next visit. */
export function ForegroundMessages({ entries, readOnly }: { entries?: Entry[]; readOnly: boolean }) {
  if (!entries?.length) return null;
  return <div className="foreground-messages" role="status" aria-label="Area messages" aria-live="polite">
    {entries.map((entry) => <EntryMessage key={JSON.stringify([entry.tileId, entry.label, entry.text])} entry={entry} readOnly={readOnly} />)}
  </div>;
}
