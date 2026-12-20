import { pageClipLimits } from "@open-tabletop/api-contracts/page-clip";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Grid2x2, RotateCw, Undo2 } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { onPaper, type Point } from "../page-clip-geometry.js";
import { cornerNames, fullPhoto, gridLines, moveCorner, photoLayout, turnPhoto, type PhotoGrid } from "./projection.js";
import "./photo-map.css";

type Props = { paper: HTMLCanvasElement; grid: PhotoGrid; change(grid: PhotoGrid): void; count(): void };
type Drag = { id: number; offset?: Point; initial: PhotoGrid };
const arrows = [
  ["Up", 0, -1, ArrowUp], ["Left", -1, 0, ArrowLeft],
  ["Right", 1, 0, ArrowRight], ["Down", 0, 1, ArrowDown]
] as const;

function Magnifier({ paper, point }: Pick<Props, "paper"> & { point: Point }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, 120, 120);
    context.imageSmoothingEnabled = false;
    context.drawImage(paper, point.x - 20, point.y - 20, 40, 40, 0, 0, 120, 120);
  }, [paper, point]);
  return <div className="photo-map-detail"><canvas ref={canvas} width="120" height="120" aria-hidden="true" /></div>;
}

export function PhotoMapEditor({ paper, grid, change, count }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | undefined>(undefined);
  const hint = useId();
  const [fit, setFit] = useState(.1);
  const [active, setActive] = useState(0);
  const [guides, setGuides] = useState(true);
  const point = grid.corners[active]!;
  const { width, height } = paper;
  const layout = photoLayout(paper, grid);
  const lines = guides && layout.matrix && gridLines(layout.matrix, grid);
  const path = "M" + grid.corners.map(({ x, y }) => x + " " + y).join("L") + "Z";

  useLayoutEffect(() => {
    const view = stage.current!;
    // Reuse the decoded page rather than making another full-resolution copy.
    image.current!.appendChild(paper);
    const resize = () => setFit(Math.max(.001, Math.min((view.clientWidth - 54) / width, (view.clientHeight - 54) / height)));
    const observer = new ResizeObserver(resize);
    observer.observe(view);
    resize();
    return () => { observer.disconnect(); paper.remove(); };
  }, [paper, width, height]);

  function nudge(x: number, y: number) {
    change(moveCorner(grid, active, onPaper({ x: point.x + x, y: point.y + y }, paper)));
  }

  function keyboard(event: KeyboardEvent) {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === "Escape" && drag.current) {
      event.preventDefault();
      event.stopPropagation();
      change(drag.current.initial);
      drag.current = undefined;
      return;
    }
    const arrow = arrows.find(([name]) => event.key === "Arrow" + name);
    if (!arrow) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 10 : 1;
    nudge(arrow[1] * step, arrow[2] * step);
  }

  function position(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) * width / bounds.width, y: (event.clientY - bounds.top) * height / bounds.height };
  }

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || drag.current) return;
    event.preventDefault();
    const handle = (event.target as Element).closest<HTMLButtonElement>("[data-corner]");
    const index = handle ? Number(handle.dataset.corner) : active;
    const origin = grid.corners[index]!, cursor = position(event);
    drag.current = { id: event.pointerId, initial: grid,
      offset: handle ? { x: origin.x - cursor.x, y: origin.y - cursor.y } : undefined };
    event.currentTarget.setPointerCapture(event.pointerId);
    handle?.focus({ preventScroll: true });
    setActive(index);
    if (!handle) change(moveCorner(grid, index, onPaper(cursor, paper)));
  }

  function move(event: PointerEvent<HTMLDivElement>, finish = false) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const p = position(event);
    const next = onPaper({ x: p.x + (current.offset?.x ?? 0), y: p.y + (current.offset?.y ?? 0) }, paper);
    change(moveCorner(current.initial, active, next));
    if (!finish) return;
    drag.current = undefined;
    if (!current.offset) {
      const nextIndex = (active + 1) % 4;
      event.currentTarget.querySelector<HTMLButtonElement>(`[data-corner="${nextIndex}"]`)?.focus({ preventScroll: true });
      setActive(nextIndex);
    }
  }

  function cancel(event: PointerEvent) {
    if (event.pointerId === drag.current?.id) {
      change(drag.current.initial);
      drag.current = undefined;
    }
  }

  return <>
    <section className="page-clip-art" aria-label="Photo perspective">
      <div className="page-clip-stage" ref={stage}>
        <div className="page-clip-sheet photo-map-sheet" style={{ width: width * fit, height: height * fit }}
          onPointerDown={start} onPointerMove={(event) => move(event)} onPointerUp={(event) => move(event, true)}
          onPointerCancel={cancel} onLostPointerCapture={cancel} onKeyDown={keyboard}>
          <div ref={image} aria-hidden="true" />
          <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
            <path d={`M0 0H${width}V${height}H0Z ${path}`} fillRule="evenodd" fill="var(--color-black)" opacity=".64" />
            <g fill="none">
              {lines && <>
                <path d={lines.fine} stroke="var(--color-black)" strokeWidth="2.5" opacity=".38" vectorEffect="non-scaling-stroke" />
                <path d={lines.fine} stroke="var(--brass)" opacity=".8" vectorEffect="non-scaling-stroke" />
                <path d={lines.bold} stroke="var(--color-black)" strokeWidth="3.5" opacity=".65" vectorEffect="non-scaling-stroke" />
                <path d={lines.bold} stroke="var(--brass)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
              </>}
              <path d={path} stroke="var(--color-black)" strokeWidth="4" vectorEffect="non-scaling-stroke" />
              <path d={path} stroke={layout.error ? "var(--red)" : "var(--brass)"} strokeWidth="2" vectorEffect="non-scaling-stroke" />
            </g>
          </svg>
          {/* A tap can synthesize a click on the handle that just moved under
              the finger. Pointer selection already happened in start(). */}
          {grid.corners.map(({ x, y }, i) => <button key={i} data-corner={i} type="button" aria-label={cornerNames[i] + " corner"}
            aria-describedby={hint} aria-current={i === active} style={{ left: x * fit, top: y * fit }}
            onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) setActive(i); }}
            onClick={(event) => { if (!event.detail) setActive(i); }}>{i + 1}</button>)}
        </div>
      </div>
      <div className="page-clip-bar">
        <button className="ghost-button" type="button" aria-pressed={guides} onClick={() => setGuides(!guides)}>
          <Grid2x2 size={15} /> Grid guides
        </button>
        <button className="ghost-button" type="button" onClick={() => { change(turnPhoto(grid)); setActive(0); }}>
          <RotateCw size={15} /> Turn result
        </button>
      </div>
      <p id={hint}>Tap four intersections clockwise from the top left or drag the handles. Focus a handle and use arrows for one pixel, Shift for ten.</p>
    </section>
    <section className="page-clip-tools" aria-label="Printed grid">
      <div className="page-clip-bar">
        <h3>Printed grid</h3>
        <button type="button" className="ghost-button" onClick={count}
          title="Look for regular lines inside the four corners. Check the suggested counts before saving.">Count squares</button>
      </div>
      <div className="page-clip-fields photo-map-counts">
        {(["columns", "rows"] as const).map((field) => <label key={field}>{field === "columns" ? "Columns" : "Rows"}
          <input type="number" inputMode="numeric" min="1" max={pageClipLimits.cellsPerSide} value={grid[field] || ""}
            onChange={(event) => change({ ...grid, [field]: Number(event.target.value) })} />
        </label>)}
      </div>
      <p>Match the guides to the printed grid. Heavy lines mark five squares. {Math.max(grid.columns, grid.rows) > 80 && "Only heavy guides appear on long sides."}</p>
      <div className="page-clip-bar">
        <strong>{active + 1} · {cornerNames[active]}</strong>
        <button type="button" className="ghost-button" onClick={() => { change(fullPhoto(paper)); setActive(0); }}>
          <Undo2 size={14} /> Reset
        </button>
      </div>
      <div className="photo-map-points" role="group" aria-label="Choose corner" onKeyDown={keyboard}>
        {cornerNames.map((label, i) => <button type="button" className="ghost-button" key={i}
          aria-label={`Choose ${label.toLowerCase()}`} aria-pressed={i === active} onClick={() => setActive(i)}>{i + 1}</button>)}
      </div>
      <div className="photo-map-fine">
        <Magnifier paper={paper} point={point} />
        <div className="photo-map-nudge" role="group" aria-label="Fine adjustment">
          {arrows.map(([name, x, y, Icon]) => <button className="ghost-button" type="button" key={name}
            aria-label={`Nudge ${name.toLowerCase()}`} onClick={() => nudge(x, y)}><Icon size={16} /></button>)}
        </div>
      </div>
      <div className="page-clip-bar"><small>{point.x}, {point.y} px</small>
        {!layout.error && <small>{layout.width} × {layout.height} px</small>}</div>
      {layout.error ? <p className="photo-map-warning" role="alert">{layout.error}</p>
        : layout.lowResolution && <p>Small squares may look blurry. A closer photo will capture more detail.</p>}
    </section>
  </>;
}
