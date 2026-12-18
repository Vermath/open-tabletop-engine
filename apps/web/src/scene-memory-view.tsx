import type { Scene, SceneMemoryMask, VisionSnapshot } from "@open-tabletop/core";
import { Map as MapIcon, MapPinOff } from "lucide-react";
import { useMemo } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { devicePreferenceKey, useDevicePreference } from "./device-preference.js";
import { seatStorageScope } from "./table-seat.js";

export interface RememberedGround {
  path: string;
  columns: number;
  rows: number;
  percent: string;
}

/** Render only the completed, seat-filtered raster returned by the host.
 * Vertical runs with identical extents share one SVG subpath. */
export function memoryShape(mask: SceneMemoryMask): RememberedGround | undefined {
  const { columns, rows, cells } = mask;
  if (!Number.isInteger(columns) || columns < 1 || columns > 256 || !Number.isInteger(rows) || rows < 1 || rows > 256) return;
  const length = Math.ceil(columns * rows / 8);
  if (typeof cells !== "string" || cells.length !== Math.ceil(length / 3) * 4) return;
  let bits: string;
  try { bits = atob(cells); } catch { return; }
  if (bits.length !== length) return;
  const seen = (index: number) => (bits.charCodeAt(index >> 3) & 1 << (index & 7)) !== 0;
  const paths: string[] = [];
  const runs = new Map<number, number>();
  let count = 0;
  for (let y = 0; y <= rows; y++) {
    const current = new Set<number>();
    for (let x = 0; x < columns && y < rows;) {
      if (!seen(y * columns + x)) { x++; continue; }
      const start = x;
      while (x < columns && seen(y * columns + x)) x++;
      count += x - start;
      const key = start * 257 + (x - start);
      current.add(key);
      if (!runs.has(key)) runs.set(key, y);
    }
    for (const [key, row] of runs) {
      if (current.has(key)) continue;
      const width = key % 257;
      paths.push("M" + Math.floor(key / 257) + " " + row + "h" + width + "v" + (y - row) + "h-" + width + "Z");
      runs.delete(key);
    }
  }
  if (!count) return;
  const pct = 100 * count / (columns * rows);
  const percent = pct < 1 ? "<1%" : Math.floor(pct) + "%";
  return { path: paths.join(""), columns, rows, percent };
}

const isHidden = (value: unknown): value is boolean => typeof value === "boolean";

export function useMapMemory(scene: Scene, vision: VisionSnapshot | undefined, readOnly: boolean, seat?: CampaignMemberInfo) {
  const view = vision?.mapMemory;
  const mask = vision?.sceneId === scene.id && vision.strictVisibility && vision.fogActive &&
    view?.sceneUpdatedAt === scene.updatedAt ? view?.mask : undefined;
  const shape = useMemo(() => mask && memoryShape(mask), [mask]);
  // Only the presentation choice belongs here. The server's current mask
  // remains the sole source of remembered ground on every render.
  const key = !readOnly && view && vision?.sceneId === scene.id && seat?.active && seat.campaignId === scene.campaignId &&
    seat.userId === seat.user.id && seat.userId === vision.userId && seat.permissions.includes("scene.read")
    ? devicePreferenceKey("map-memory", ...seatStorageScope(seat), scene.id, scene.createdAt, view.generation) : undefined;
  const [hidden, setHidden] = useDevicePreference(key, false, isHidden);
  if (!shape || !view || !vision) return {};
  const shown = readOnly || !hidden;
  const name = view.mode === "party" ? "Party map" : "My map";
  const Icon = shown ? MapIcon : MapPinOff;
  const title = name + " · " + shape.percent + " explored. Dim ground is remembered. Only live sight shows pieces.";
  return {
    ground: shown ? shape : undefined,
    button: !readOnly && <button className="ghost-button map-memory-key" type="button" title={title}
      aria-label={name + " · Show explored ground"} aria-pressed={shown} onClick={() => setHidden(shown)}>
      <Icon size={16} aria-hidden="true" /><span>{name} · {shown ? shape.percent : "hidden"}</span>
    </button>,
  };
}

/** A static image or a marked chart for blank and video maps. The opaque
 * backing always remains in place, so no live object can appear through it. */
export function RememberedMap({ ground, art, width, height, id }:
  { ground: RememberedGround; art?: string; width: number; height: number; id: string }) {
  const shape = <path d={ground.path} transform={"scale(" + width / ground.columns + " " + height / ground.rows + ")"} />;
  return <g className="remembered-map">
    <defs>
      <clipPath id={id} clipPathUnits="userSpaceOnUse">{shape}</clipPath>
      <pattern id={id + "-hatch"} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <path d="M0 0V9" stroke="var(--paper)" strokeOpacity=".16" />
      </pattern>
    </defs>
    <g clipPath={"url(#" + id + ")"}>
      <rect width={width} height={height} fill="var(--accent)" opacity=".12" />
      {art && <image href={art} width={width} height={height} preserveAspectRatio="none"
        opacity=".42" style={{ filter: "grayscale(.82) saturate(.42)" }} />}
      <rect width={width} height={height} fill={"url(#" + id + "-hatch)"} opacity={art ? .29 : .86} />
    </g>
  </g>;
}
