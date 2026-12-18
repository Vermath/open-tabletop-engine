import { Hand, Maximize2, Minus, Plus } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  completeStroke, cover, highlighter, maxMarks, maxStroke, onPaper, pageSize, rectangle,
  type Box, type ClipTool, type PageEdit, type Point, type Size,
} from "./page-clip-geometry.js";
import { paintPage } from "./page-clip-output.js";

type CanvasProps = {
  paper: HTMLCanvasElement;
  state: PageEdit;
  apply(next: PageEdit): void;
  tool: ClipTool;
  label: string;
  color: string;
  weight: number;
  needLabel(): void;
};

const moves: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

function CropFrame({ box, size }: { box: Box; size: Size }) {
  const { x, y, width, height } = box;
  const outside = `M0 0h${size.width}v${size.height}H0Z M${x} ${y}h${width}v${height}h-${width}Z`;
  return <>
    <path d={outside} fillRule="evenodd" fill="var(--color-black)" opacity=".61" />
    <rect {...box} fill="none" stroke="var(--color-black)" strokeWidth="4" vectorEffect="non-scaling-stroke" />
    <rect {...box} fill="none" stroke="var(--brass)" strokeWidth="2" strokeDasharray="9 4" vectorEffect="non-scaling-stroke" />
  </>;
}

function extended(points: Point[], point: Point, freehand: boolean) {
  const last = points.at(-1);
  if (!last || (last.x === point.x && last.y === point.y)) return points;
  if (!freehand) return [points[0]!, point];
  return points.length >= maxStroke ? [...points.slice(0, -1), point] : [...points, point];
}

export function PageClipCanvas({ paper, state, apply, tool, label, color, weight, needLabel }: CanvasProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const pointer = useRef<number | null>(null);
  const origin = useRef<Point | null>(null);
  const [pan, setPan] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(.25);
  const size = pageSize(paper, state.turns);
  const { width, height } = size;
  const [cursor, setCursor] = useState<Point>();
  const [path, setPath] = useState<Point[]>([]);
  const hintId = useId();
  const active = path.length > 0;
  const box = active ? rectangle(path[0]!, path.at(-1)!) : undefined;
  const crop = box && tool === "crop" ? box : state.crop;
  const brushSize = weight * Math.max(1, Math.max(width, height) / 1000);

  useLayoutEffect(() => {
    const view = frame.current!;
    const fitPage = () => setFit(Math.max(.001, Math.min((view.clientWidth - 32) / width, (view.clientHeight - 32) / height)));
    const observer = new ResizeObserver(fitPage);
    observer.observe(view);
    fitPage();
    return () => observer.disconnect();
  }, [width, height]);

  useLayoutEffect(() => { paintPage(canvas.current!, paper, state, false); }, [paper, state]);
  useEffect(() => { setPath([]); pointer.current = null; origin.current = null; setPan(false); }, [state, tool]);
  useEffect(() => { if (zoom === 1) setPan(false); }, [zoom]);
  useEffect(() => {
    if (!cursor || zoom === 1) return;
    const viewport = frame.current!;
    const x = cursor.x * zoom * fit, y = cursor.y * zoom * fit;
    if (x < viewport.scrollLeft || x > viewport.scrollLeft + viewport.clientWidth - 32) viewport.scrollLeft = Math.max(0, x - viewport.clientWidth / 2);
    if (y < viewport.scrollTop || y > viewport.scrollTop + viewport.clientHeight - 32) viewport.scrollTop = Math.max(0, y - viewport.clientHeight / 2);
  }, [cursor, fit, zoom]);

  function point(event: PointerEvent<SVGSVGElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return onPaper({ x: (event.clientX - bounds.left) * width / bounds.width, y: (event.clientY - bounds.top) * height / bounds.height }, size);
  }

  function finish(points: Point[]) {
    setPath([]);
    pointer.current = null;
    if (tool === "label" && !label.trim()) return needLabel();
    apply(completeStroke(state, size, tool, points, color, label, weight));
  }

  function keyboard(event: KeyboardEvent<SVGSVGElement>) {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const at = cursor ?? { x: Math.floor(width / 2), y: Math.floor(height / 2) };
    const delta = moves[event.key];
    if (pan) {
      if (delta) {
        event.preventDefault();
        const by = event.shiftKey ? 120 : 30;
        frame.current!.scrollBy(delta.x * by, delta.y * by);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setPan(false);
      }
      return;
    }
    const step = event.shiftKey ? Math.max(10, Math.round(Math.max(width, height) / 40)) : 1;
    if (delta) {
      event.preventDefault();
      const next = onPaper({ x: at.x + delta.x * step, y: at.y + delta.y * step }, size);
      setCursor(next);
      if (active) setPath((points) => extended(points, next, tool === "ink"));
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (event.repeat) return;
      if (active || tool === "label") finish(active ? path : [at]);
      else { setCursor(at); setPath([at]); }
    } else if (event.key === "Escape" && active) {
      event.preventDefault();
      event.stopPropagation();
      setPath([]);
      pointer.current = null;
    }
  }

  return <section className="page-clip-art" aria-label="Page workspace">
    <div className="page-clip-stage" ref={frame}>
      <div className="page-clip-sheet" style={{ width: width * fit * zoom, height: height * fit * zoom }}>
        <canvas ref={canvas} aria-hidden="true" />
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" tabIndex={0} role="application" data-pan={pan}
          aria-label="Edit page image" aria-describedby={hintId} onKeyDown={keyboard}
          onFocus={() => { if (!pan && pointer.current === null) setCursor({ x: Math.floor(width / 2), y: Math.floor(height / 2) }); }}
          onBlur={() => { setCursor(undefined); setPath([]); pointer.current = null; origin.current = null; }}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            if (!pan && tool === "label" && !label.trim()) return needLabel();
            event.preventDefault();
            pointer.current = event.pointerId;
            event.currentTarget.focus({ preventScroll: true });
            event.currentTarget.setPointerCapture(event.pointerId);
            setCursor(undefined);
            if (pan) origin.current = { x: frame.current!.scrollLeft + event.clientX, y: frame.current!.scrollTop + event.clientY };
            else setPath([point(event)]);
          }}
          onPointerMove={(event) => {
            if (pointer.current !== event.pointerId) return;
            if (origin.current) {
              frame.current!.scrollTo(origin.current.x - event.clientX, origin.current.y - event.clientY);
              return;
            }
            if (!active) return;
            const next = point(event);
            setPath((points) => extended(points, next, tool === "ink"));
          }}
          onPointerUp={(event) => {
            if (pointer.current === event.pointerId && active) finish(extended(path, point(event), tool === "ink"));
          }}
          onLostPointerCapture={() => { pointer.current = null; origin.current = null; setPath([]); }}>
          {active && tool === "ink" && <polyline points={path.map(({ x, y }) => x + "," + y).join(" ")}
            stroke={color} strokeWidth={brushSize} fill="none" strokeLinecap="round" strokeLinejoin="round" />}
          {box && (tool === "mask" || tool === "highlight") && <rect {...box}
            fill={tool === "mask" ? cover : highlighter} opacity={tool === "mask" ? 1 : .55} />}
          <CropFrame box={crop} size={size} />
          {cursor && <circle cx={cursor.x} cy={cursor.y} r={6 / (fit * zoom)} fill="var(--accent)" fillOpacity=".6"
            stroke="var(--color-black)" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
        </svg>
      </div>
    </div>
    <div className="page-clip-bar page-clip-zoom">
      <strong>{crop.width} × {crop.height} px</strong>
      <span className="sr-only" aria-live="polite">{cursor && `${cursor.x}, ${cursor.y}${active ? ", drawing" : ""}`}</span>
      <div className="page-clip-group">
        {zoom > 1 && <button className="icon-button" type="button" aria-label="Pan page" title="Pan page" aria-pressed={pan}
          onClick={() => setPan(!pan)}><Hand size={15} /></button>}
        <button className="icon-button" type="button" aria-label="Zoom out" disabled={zoom === 1} onClick={() => setZoom(zoom / 2)}><Minus size={15} /></button>
        <span>{zoom}×</span>
        <button className="icon-button" type="button" aria-label="Zoom in" disabled={zoom === 8} onClick={() => setZoom(zoom * 2)}><Plus size={15} /></button>
        <button className="icon-button" type="button" aria-label="Fit page" disabled={zoom === 1} onClick={() => setZoom(1)}><Maximize2 size={15} /></button>
      </div>
    </div>
    <p id={hintId}>{pan ? "Drag or use arrow keys to pan. Tap the hand again to edit." :
      state.marks.length >= maxMarks && tool !== "crop" ? "This page has 100 marks. Undo or clear a mark to add another." :
      "Arrow keys move. Hold Shift for larger steps. Enter starts and finishes a mark. Escape cancels it."}</p>
  </section>;
}
