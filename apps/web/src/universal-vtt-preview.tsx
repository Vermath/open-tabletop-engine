import { type UniversalVttLayout, type VisionPoint } from "@open-tabletop/core";
import { Eye, EyeOff, Maximize2, Minus, Plus, Sun } from "lucide-react";
import { memo, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ProjectedGridOverlay } from "./projected-grid.js";
import { formatNumber } from "./sheet-format.js";
import "./universal-vtt-import.css";

type PreviewLayout = Pick<UniversalVttLayout, "width" | "height" | "gridOrigin" | "walls" | "lights"> & {
  settings: Pick<UniversalVttLayout["settings"], "rotation" | "gridSize" | "gridType" | "showGrid">;
};

interface PreviewProps {
  review: { sourceFileName: string; previewUrl?: string };
  layout: PreviewLayout;
  children?: ReactNode;
}

const styles = {
  wall: { label: "Walls", width: 2.5, color: "var(--teal)" },
  closed: { label: "Closed doors", width: 5, color: "var(--brass)" },
  open: { label: "Open doors", width: 5, color: "var(--brass)", dash: "4 4" },
  window: { label: "Windows", width: 4, color: "var(--turn-next)" }
};

function groupSegments(walls: UniversalVttLayout["walls"]) {
  // Up to 20,000 segments. Keep a single path per style for smooth zooming.
  const paths = { wall: [] as string[], closed: [] as string[], open: [] as string[], window: [] as string[] };
  for (const wall of walls) {
    const key = wall.kind === "door" ? (wall.open ? "open" : "closed") : wall.kind === "window" ? "window" : "wall";
    paths[key].push(`M${wall.x1} ${wall.y1}L${wall.x2} ${wall.y2}`);
  }
  return (Object.keys(paths) as (keyof typeof paths)[]).filter((key) => paths[key].length).map((key) => ({
    ...styles[key], dash: key === "open" ? styles.open.dash : undefined, key, d: paths[key].join(""), count: paths[key].length
  }));
}

function GridOverlay({ layout }: { layout: PreviewLayout }) {
  const id = useId();
  const { width, height, gridOrigin, settings: { gridSize, gridType, showGrid } } = layout;
  if (!showGrid || gridType === "gridless") return null;
  if (gridType !== "square") {
    return <g opacity=".55" color="var(--color-white)">
      <ProjectedGridOverlay preview scene={{ width, height, gridOrigin, gridSize, gridType }} />
    </g>;
  }
  return <>
    <defs>
      <pattern id={id} width={gridSize} height={gridSize} patternUnits="userSpaceOnUse" x={gridOrigin?.x} y={gridOrigin?.y}>
        <path d={`M0 ${gridSize}V0H${gridSize}`} fill="none" stroke="var(--color-white)" opacity=".6" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
      </pattern>
    </defs>
    <rect width={width} height={height} fill={`url(#${id})`} />
  </>;
}

const Artwork = memo(function Artwork({ review, layout }: PreviewProps) {
  const { width, height, settings: { rotation } } = layout;
  const quarter = rotation === 90 || rotation === 270;
  const transforms = {
    0: undefined,
    90: `translate(${width} 0) rotate(90)`,
    180: `translate(${width} ${height}) rotate(180)`,
    270: `translate(0 ${height}) rotate(270)`,
  };
  return <image href={review.previewUrl} width={quarter ? height : width} height={quarter ? width : height}
    preserveAspectRatio="none" transform={transforms[rotation]} />;
});

const Overlay = memo(function Overlay({ layout, paths }: { layout: PreviewLayout; paths: ReturnType<typeof groupSegments> }) {
  const dot = Math.max(layout.width, layout.height) / 110;
  return <>
    <GridOverlay layout={layout} />
    {layout.lights.map(({ x, y, color, radius }, index) => <g key={index} fill={color}>
      <circle cx={x} cy={y} r={radius} fillOpacity=".13" stroke={color} strokeOpacity=".75" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
      <circle cx={x} cy={y} r={dot} stroke="var(--color-black)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </g>)}
    {paths.map(({ key, d, width, dash, color }) => <g key={key} data-segments={key} fill="none" strokeLinecap="round">
      <path d={d} stroke="var(--color-black)" strokeWidth={width + 2} opacity=".75" vectorEffect="non-scaling-stroke" />
      <path d={d} stroke={color} strokeWidth={width} strokeDasharray={dash} strokeLinecap={dash ? "butt" : "round"} vectorEffect="non-scaling-stroke" />
    </g>)}
  </>;
});

const middle = { x: .5, y: .5 };

function bound(center: VisionPoint, zoom: number) {
  const edge = .5 / zoom;
  const limit = (value: number) => Math.max(edge, Math.min(value, 1 - edge));
  return { x: limit(center.x), y: limit(center.y) };
}

/** Center is normalized to the image so resizing and changes of scale keep the same details in view. */
export function UniversalVttPreview({ review, layout, children }: PreviewProps) {
  const [overlays, setOverlays] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState(middle);
  const drag = useRef<{ origin: VisionPoint; center: VisionPoint; pixelScale: number } | undefined>(undefined);
  const { width, height } = layout;
  const paths = useMemo(() => groupSegments(layout.walls), [layout.walls]);
  const left = (center.x - .5 / zoom) * width, top = (center.y - .5 / zoom) * height;

  function changeZoom(next: number) {
    setZoom(next);
    setCenter((point) => bound(point, next));
  }

  return <figure className="universal-vtt-preview">
    <div className="universal-vtt-toolbar">
      {review.previewUrl ? <button type="button" className="ghost-button" aria-pressed={!overlays} onClick={() => setOverlays(!overlays)}
        title="Preview only. Compare your original artwork with the selected grid, walls and lights.">
        {overlays ? <Eye size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />} Artwork only
      </button> : <strong>Geometry preview</strong>}
      <div className="universal-vtt-zoom">
        <button type="button" className="icon-button" aria-label="Zoom out on map preview" disabled={zoom === 1} onClick={() => changeZoom(zoom / 2)}><Minus size={15} /></button>
        <span>{zoom}×</span>
        <button type="button" className="icon-button" aria-label="Zoom in on map preview" disabled={zoom === 8} onClick={() => changeZoom(zoom * 2)}><Plus size={15} /></button>
        <button type="button" className="icon-button" aria-label="Fit map preview" title="Fit map" disabled={zoom === 1} onClick={() => changeZoom(1)}><Maximize2 size={15} /></button>
      </div>
    </div>
    <svg className="universal-vtt-map" viewBox={`${left} ${top} ${width / zoom} ${height / zoom}`}
      role="img" aria-label={`Map preview from ${review.sourceFileName}`} tabIndex={zoom === 1 ? -1 : 0}
      onKeyDown={(event) => {
        if (zoom === 1 || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const step = .25 / zoom;
        setCenter(bound({
          x: center.x + (event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0),
          y: center.y + (event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0)
        }, zoom));
      }}
      onPointerDown={(event) => {
        if (zoom === 1 || !event.isPrimary || event.button !== 0) return;
        const pixelScale = event.currentTarget.getScreenCTM()?.a;
        if (!pixelScale) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { origin: { x: event.clientX, y: event.clientY }, center, pixelScale };
      }}
      onPointerMove={(event) => {
        if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const { origin, center: start, pixelScale } = drag.current;
        setCenter(bound({
          x: start.x - (event.clientX - origin.x) / (pixelScale * width),
          y: start.y - (event.clientY - origin.y) / (pixelScale * height),
        }, zoom));
      }}
      onLostPointerCapture={() => { drag.current = undefined; }}
    >
      <svg width={width} height={height} overflow="hidden">
        {review.previewUrl ? <Artwork review={review} layout={layout} /> : <rect width={width} height={height} fill="var(--surface-2)" />}
        {overlays && <Overlay layout={layout} paths={paths} />}
        {overlays && children}
      </svg>
    </svg>
    <figcaption>
      <div className="universal-vtt-size" aria-live="polite">
        <strong>{formatNumber(width)} × {formatNumber(height)} px</strong>
        <span>{zoom > 1 ? "Drag or use arrow keys to pan" : overlays ? "Preview with import layers" : "Preview without overlays"}</span>
      </div>
      <div className="universal-vtt-key" aria-label="Layers to import">
        {paths.map(({ key, label, color, dash, count }) => <span key={key}>
          <i style={{ borderColor: color, borderStyle: dash ? "dashed" : "solid" }} />{label} <b>{formatNumber(count)}</b>
        </span>)}
        {layout.lights.length > 0 && <span><Sun size={15} aria-hidden="true" />Lights <b>{formatNumber(layout.lights.length)}</b></span>}
        {!paths.length && !layout.lights.length && <span>{review.previewUrl ? "Background map only" : "No walls or lights"}</span>}
      </div>
    </figcaption>
  </figure>;
}
