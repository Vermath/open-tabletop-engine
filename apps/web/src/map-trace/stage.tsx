import type { Scene, VisionPoint } from "@open-tabletop/core";
import { BrickWall, DoorOpen, Lightbulb, MousePointer2, Undo2, ZoomIn, ZoomOut } from "lucide-react";
import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { includesItem, type ProposalItem, type TraceDraft } from "./draft.js";
import { precision } from "./frame.js";
import type { PreparedTrace } from "./load.js";

const tools = {
  select: { icon: MousePointer2, label: "Select" },
  wall: { icon: BrickWall, label: "Wall" },
  door: { icon: DoorOpen, label: "Door" },
  light: { icon: Lightbulb, label: "Light" },
};
export type DrawingTool = keyof typeof tools;
type Grip = "start" | "end" | "light";

function move(item: ProposalItem, grip: Grip, { x, y }: VisionPoint): ProposalItem {
  if (item.kind === "light") return { ...item, x, y };
  return grip === "start" ? { ...item, x1: x, y1: y } : { ...item, x2: x, y2: y };
}

interface StageProps {
  scene: Scene;
  prepared: PreparedTrace;
  draft: TraceDraft;
  items: ProposalItem[];
  selected?: ProposalItem;
  tool: DrawingTool;
  onTool(tool: DrawingTool): void;
  onSelect(id: string): void;
  onEdit(item: ProposalItem): void;
  onPlace(point: VisionPoint, end?: VisionPoint): void;
  onUndo?(): void;
}

/** The canvas contains map pixels only. Zoom and edits operate on scene-space
 * vectors. Existing features are a locked reference layer. */
export function TraceStage({ scene, prepared, draft, items, selected, tool, onTool, onSelect, onEdit, onPlace, onUndo }: StageProps) {
  const svg = useRef<SVGSVGElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const { canvas, frame } = prepared;
  const [unit, setUnit] = useState(frame.width / 760);
  const [anchor, setAnchor] = useState<VisionPoint>();
  const [cursor, setCursor] = useState<VisionPoint>();
  const [drag, setDrag] = useState<{ grip: Grip; pointer: number; item: ProposalItem }>();
  const [zoom, setZoom] = useState(1);

  useLayoutEffect(() => {
    const element = svg.current;
    if (!element || !host.current) return;
    host.current.replaceChildren(canvas);
    const measure = () => {
      const scale = element.getScreenCTM()?.a;
      if (scale && scale > 0) setUnit(1 / scale);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => { observer.disconnect(); canvas.remove(); };
  }, [canvas]);

  useLayoutEffect(() => { setAnchor(undefined); setCursor(undefined); setDrag(undefined); }, [tool]);

  // Keep the next reviewed feature visible when stepping through a
  // magnified map. Leave scrolling alone for edits to the current feature.
  useLayoutEffect(() => {
    const viewport = scroll.current;
    const active = svg.current?.querySelector<SVGGElement>('[data-active="true"]');
    if (!viewport || !active || zoom === 1 || tool !== "select") return;
    const bounds = viewport.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    const x = item.left + item.width / 2 - bounds.left;
    const y = item.top + item.height / 2 - bounds.top;
    if (x < 0 || x > bounds.width || y < 0 || y > bounds.height) {
      viewport.scrollBy({ left: x - bounds.width / 2, top: y - bounds.height / 2 });
    }
  }, [selected?.id, tool, zoom]);

  function scaleTo(next: number) {
    const viewport = scroll.current;
    if (!viewport) return;
    const x = (viewport.scrollLeft + viewport.clientWidth / 2) / zoom;
    const y = (viewport.scrollTop + viewport.clientHeight / 2) / zoom;
    setZoom(next);
    requestAnimationFrame(() => {
      viewport.scrollLeft = x * next - viewport.clientWidth / 2;
      viewport.scrollTop = y * next - viewport.clientHeight / 2;
    });
  }

  function point(event: MouseEvent) {
    const transform = svg.current?.getScreenCTM();
    if (!transform) return;
    const map = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse());
    if (!drag && (map.x < 0 || map.y < 0 || map.x > frame.width || map.y > frame.height)) return;
    let x = precision(Math.max(0, Math.min(map.x, frame.width)));
    let y = precision(Math.max(0, Math.min(map.y, frame.height)));
    if (anchor && event.shiftKey) {
      if (Math.abs(x - anchor.x) >= Math.abs(y - anchor.y)) y = anchor.y;
      else x = anchor.x;
    }
    return { x, y };
  }

  function place(event: MouseEvent) {
    if (tool === "select") return;
    const hit = point(event);
    if (!hit) return;
    if (tool === "light") { onPlace(hit); return; }
    if (!anchor) { setAnchor(hit); setCursor(hit); return; }
    if (Math.hypot(hit.x - anchor.x, hit.y - anchor.y) >= 1) onPlace(anchor, hit);
  }

  function pointerMove(event: PointerEvent) {
    if (!anchor && !drag) return;
    const hit = point(event);
    if (!hit) return;
    if (drag) {
      if (event.pointerId === drag.pointer) setDrag({ ...drag, item: move(drag.item, drag.grip, hit) });
    } else setCursor(hit);
  }

  function grip(item: ProposalItem, handle: Grip, x: number, y: number) {
    return <circle className="trace-grip" r={6 * unit} cx={x} cy={y}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.stopPropagation();
        svg.current?.setPointerCapture(event.pointerId);
        setDrag({ grip: handle, pointer: event.pointerId, item });
      }} />;
  }

  const focused = drag?.item ?? selected;
  const hint = tool === "select" ? "Choose a line or light to edit. Drag its handles for a precise fit."
    : tool === "light" ? "Choose a point to place a light."
    : anchor ? "Choose the other end. Hold Shift to keep the line straight." : "Choose the first end of the " + tool + ".";

  return <section className="trace-stage" aria-label="Map trace preview">
    <div className="trace-tools">
      <div role="group" aria-label="Drawing tools">
        {(Object.keys(tools) as DrawingTool[]).map((key) => {
          const { label, icon: Icon } = tools[key];
          return <button key={key} type="button" className="ghost-button" aria-pressed={key === tool}
            aria-label={key === "select" ? "Select features" : "Draw " + key} onClick={() => onTool(key)}>
            <Icon size={16} aria-hidden="true" />{label}
          </button>;
        })}
        <button type="button" className="icon-button" aria-label="Undo trace edit" title="Undo trace edit" disabled={!onUndo} onClick={onUndo}><Undo2 size={17} /></button>
      </div>
      <div role="group" aria-label="Trace zoom">
        <button type="button" className="icon-button" disabled={zoom <= 1} aria-label="Zoom trace out" onClick={() => scaleTo(zoom - 0.5)}><ZoomOut size={16} /></button>
        <button type="button" className="ghost-button" aria-label="Fit trace to window" title="Fit to window" onClick={() => scaleTo(1)}>{zoom * 100}%</button>
        <button type="button" className="icon-button" disabled={zoom >= 5} aria-label="Zoom trace in" onClick={() => scaleTo(zoom + 0.5)}><ZoomIn size={16} /></button>
      </div>
    </div>
    <div className="trace-scroll" ref={scroll} tabIndex={0} aria-label="Scroll map preview">
      <div className="trace-drawing" style={{ width: zoom * 100 + "%", height: zoom * 100 + "%" }}>
        <div ref={host} className="trace-map-image" aria-hidden="true" />
        <svg ref={svg} viewBox={`0 0 ${frame.width} ${frame.height}`} data-mode={tool} aria-hidden="true"
          onClick={place} onPointerMove={pointerMove} onPointerCancel={() => setDrag(undefined)}
          onLostPointerCapture={() => setDrag(undefined)}
          onPointerUp={(event) => {
            if (!drag || event.pointerId !== drag.pointer) return;
            const target = point(event);
            if (target && drag.item !== selected) onEdit(move(drag.item, drag.grip, target));
            setDrag(undefined);
          }}>
          <g className="trace-existing">
            {scene.walls.map(({ id, x1, y1, x2, y2 }) => <line key={id} x1={x1} y1={y1} x2={x2} y2={y2} />)}
            {scene.lights.map(({ id, x, y }) => <circle key={id} cx={x} cy={y} r={unit * 7} />)}
          </g>
          {items.map((entry) => {
            const active = focused?.id === entry.id;
            const item = active ? focused : entry;
            const line = item.kind === "light" ? undefined : { x1: item.x1, x2: item.x2, y1: item.y1, y2: item.y2 };
            return <g key={item.id} className="trace-proposal" data-kind={item.kind} data-picked={includesItem(draft, item)}
              data-active={active} onClick={() => { if (tool === "select") onSelect(item.id); }}>
              {item.kind === "light" ? <>
                {active && <circle className="trace-light-radius" cx={item.x} cy={item.y} r={item.radius} style={{ fill: item.color }} />}
                <circle className="trace-core" cx={item.x} cy={item.y} r={unit * 6} style={{ fill: item.color }} />
                <circle className="trace-hit" cx={item.x} cy={item.y} r={unit * 10} />
              </> : <>
                <line className="trace-under" {...line} />
                <line className="trace-line" {...line} />
                <line className="trace-hit" {...line} />
              </>}
            </g>;
          })}
          {focused && tool === "select" && (focused.kind === "light" ? grip(focused, "light", focused.x, focused.y) : <>
            {grip(focused, "start", focused.x1, focused.y1)}
            {grip(focused, "end", focused.x2, focused.y2)}
          </>)}
          {anchor && cursor && <g className="trace-pencil">
            <circle cx={anchor.x} cy={anchor.y} r={unit * 5} />
            <line x1={anchor.x} y1={anchor.y} x2={cursor.x} y2={cursor.y} />
          </g>}
        </svg>
      </div>
    </div>
    <p role="status">{hint}</p>
  </section>;
}
