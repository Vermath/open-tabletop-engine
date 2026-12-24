import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { castFitsScene, momentImpactMs, type Scene, type VisionPoint } from "@open-tabletop/core";
import { SharedSpotlight } from "./map-views.js";
import { scenePointFromClient } from "./board-geometry.js";
import { momentDurationMs, paintMoment } from "./moment-painter.js";
import { castColors, castSeed, paintSpell } from "./spell-painter.js";
import type { Aim, TableSignals } from "./table-signals.js";

type Board = Pick<Scene, "id" | "width" | "height" | "gridSize">;
interface Drawing {
  name: string;
  start: number;
  duration: number;
  /** The moment to hold when motion is reduced. */
  held: number;
  paint(ctx: CanvasRenderingContext2D, ms: number, size: number): void;
}
const castMs = 1450, stillMs = 2000;

function subscribeToCasts(table: TableSignals, canvas: HTMLCanvasElement, board: Board, still: boolean) {
  let drawings: Drawing[] = [];
  let frame: number | undefined;
  let timeout: number | undefined;
  const lasts = ({ duration }: Drawing) => still ? stillMs : duration;
  function clear() {
    drawings = [];
    if (frame !== undefined) cancelAnimationFrame(frame);
    if (timeout !== undefined) window.clearTimeout(timeout);
    frame = timeout = undefined;
    canvas.width = canvas.height = 1;
    delete canvas.dataset.cast;
  }
  function draw() {
    frame = undefined;
    const now = performance.now();
    drawings = drawings.filter((row) => now - row.start < lasts(row));
    const last = drawings.at(-1);
    if (!last || document.hidden || !canvas.clientWidth || !canvas.clientHeight) return clear();
    const scale = Math.min(2, window.devicePixelRatio || 1, 2048 / Math.max(canvas.clientWidth, canvas.clientHeight));
    const width = Math.max(1, Math.round(canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return clear();
    ctx.setTransform(width / board.width, 0, 0, height / board.height, 0, 0);
    ctx.clearRect(0, 0, board.width, board.height);
    const pixel = board.width / canvas.clientWidth;
    const size = Math.min(102 * pixel, Math.max(36 * pixel, board.gridSize * 1.5));
    for (const row of drawings) row.paint(ctx, still ? row.held : now - row.start, size);
    canvas.dataset.cast = last.name;
    if (!still) frame = requestAnimationFrame(draw);
    else {
      if (timeout !== undefined) window.clearTimeout(timeout);
      timeout = window.setTimeout(draw, Math.ceil(stillMs + drawings[0]!.start - now));
    }
  }
  function add(drawing: Omit<Drawing, "start">, limit: number) {
    drawings = [...drawings.slice(1 - limit), { ...drawing, start: performance.now() }];
    if (frame === undefined) draw();
  }
  const stops = [
    table.subscribe((event) => {
      if (!event) return clear();
      const { signal, id } = event;
      if (signal.kind !== "effect" || !castFitsScene(signal, board)) return;
      const seed = castSeed(id);
      add({ name: signal.effect, duration: castMs, held: castMs * .55, paint: (ctx, ms, size) => paintSpell(ctx, signal, seed, ms / castMs, size) }, 4);
    }),
    table.subscribeMoments(({ id, moment }) => {
      if (moment.sceneId !== board.id) return;
      const seed = castSeed(id);
      add({
        name: moment.look, duration: momentDurationMs(moment), held: momentImpactMs(moment) + 260,
        paint: (ctx, ms) => paintMoment(ctx, moment, seed, ms, Math.max(1, board.gridSize)),
      }, 8);
    }),
  ];
  document.addEventListener("visibilitychange", clear);
  return () => {
    for (const stop of stops) stop();
    document.removeEventListener("visibilitychange", clear);
    clear();
  };
}

function CastTarget({ table, board, aim }: { table: TableSignals; board: Board; aim: Aim }) {
  const spotlight = aim.effect === "spotlight";
  const overlay = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const [source, setSource] = useState<VisionPoint>();
  const [target, setTarget] = useState<VisionPoint>(() => table.camera.current()?.read()?.at ?? { x: board.width / 2, y: board.height / 2 });
  useLayoutEffect(() => {
    const opener = document.activeElement;
    const element = overlay.current;
    element?.focus({ preventScroll: true });
    function cancel(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      table.aim();
    }
    window.addEventListener("keydown", cancel, true);
    return () => {
      window.removeEventListener("keydown", cancel, true);
      if (element === document.activeElement && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
      // A StrictMode effect replay and an actual scene exit both run cleanup.
      // Only a real exit detaches the aiming surface.
      queueMicrotask(() => {
        if (!element?.isConnected && table.state().aim === aim) table.aim();
      });
    };
  }, [table, aim]);
  function cast(to: VisionPoint) {
    if (aim.effect === "spotlight") {
      const current = table.camera.current()?.read();
      table.send({ kind: "spotlight", sceneId: board.id, at: to, zoom: Math.max(2, current?.zoom ?? 1) });
    } else table.send({ kind: "effect", effect: aim.effect, sceneId: board.id, from: source ?? to, to });
  }
  function keyDown(event: KeyboardEvent) {
    event.stopPropagation();
    const step = event.shiftKey ? 1 : Math.max(1, board.gridSize / 2);
    if ((event.key === "Enter" || event.key === " ") && event.repeat) { event.preventDefault(); return; }
    if (event.key === "Enter" || (spotlight && event.key === " ")) cast(target);
    else if (event.key === " ") setSource(source ? undefined : target);
    else if (event.key === "ArrowLeft") setTarget({ ...target, x: Math.max(0, target.x - step) });
    else if (event.key === "ArrowRight") setTarget({ ...target, x: Math.min(board.width, target.x + step) });
    else if (event.key === "ArrowUp") setTarget({ ...target, y: Math.max(0, target.y - step) });
    else if (event.key === "ArrowDown") setTarget({ ...target, y: Math.min(board.height, target.y + step) });
    else return;
    event.preventDefault();
  }
  function point(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    return scenePointFromClient(event.currentTarget.getBoundingClientRect(), board, event.clientX, event.clientY);
  }
  const radius = Math.min(board.width, board.height) * .042;
  const color = aim.effect === "spotlight" ? "var(--accent-strong)" : castColors[aim.effect][1];
  return <>
    <div className="signal-target" ref={overlay} tabIndex={0} role="button" aria-label={spotlight ? "Aim spotlight" : "Aim map effect"} aria-describedby="cast-instructions"
      onKeyDown={keyDown}
      onPointerDown={(event) => {
        const start = point(event);
        if (event.button !== 0 || drag.current !== null) { table.aim(); return; }
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = event.pointerId;
        if (!spotlight) setSource(start);
        setTarget(start);
      }}
      onPointerMove={(event) => {
        const p = point(event);
        if (drag.current === null || drag.current === event.pointerId) setTarget(p);
      }}
      onPointerCancel={() => table.aim()}
      onPointerUp={(event) => {
        const end = point(event);
        if (drag.current !== event.pointerId) return;
        drag.current = null;
        const rect = event.currentTarget.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) table.aim();
        else cast(end);
      }}
      onClick={(event) => { event.stopPropagation(); if (event.detail === 0) cast(target); }}
    >
      <svg viewBox={`0 0 ${board.width} ${board.height}`} preserveAspectRatio="none" aria-hidden="true" stroke={color} strokeWidth={radius * .1} fill="none">
        {source && <line x1={source.x} y1={source.y} x2={target.x} y2={target.y} strokeDasharray={radius * .35}/>}
        <circle cx={target.x} cy={target.y} r={radius} />
        <circle cx={target.x} cy={target.y} r={radius * .2} fill={color} />
      </svg>
    </div>
    {createPortal(<div className="signal-instructions">
      <span id="cast-instructions">{spotlight
        ? <>Tap a place to spotlight it. <span>Arrows aim, Enter shares.</span></>
        : <>Tap or drag on the map. <span>Arrows aim, Space sets the start, Enter casts.</span></>}</span>
      <span aria-live="polite" className="sr-only">{source ? "Start set. " : ""}X {Math.round(target.x)}, Y {Math.round(target.y)}</span>
      <button type="button" className="ghost-button" onClick={() => table.aim()}>{spotlight ? "Cancel spotlight" : "Cancel effect"}</button>
    </div>, document.body)}
  </>;
}

export function MapEffects({ table, scene, still }: { table: TableSignals; scene: Scene; still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { aim } = useSyncExternalStore(table.observe, table.state, table.state);
  const { id, width, height, gridSize } = scene;
  useEffect(() => {
    if (ref.current) return subscribeToCasts(table, ref.current, { id, width, height, gridSize }, still);
  }, [table, id, width, height, gridSize, still]);
  return <>
    <canvas className="signal-layer" width={1} height={1} ref={ref} aria-hidden="true" data-still={still || undefined}/>
    <SharedSpotlight table={table} sceneId={id} still={still}/>
    {aim?.sceneId === id && <CastTarget table={table} board={scene} aim={aim}/>}
  </>;
}
