import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { castFitsScene, type MapCast, type Scene, type VisionPoint } from "@open-tabletop/core";
import { SharedSpotlight } from "./map-views.js";
import { scenePointFromClient } from "./board-geometry.js";
import { castColors, castSeed, paintSpell } from "./spell-painter.js";
import type { Aim, TableSignals } from "./table-signals.js";

type Board = Pick<Scene, "id" | "width" | "height" | "gridSize">;
interface Cast { signal: MapCast; seed: number; start: number }

function subscribeToCasts(table: TableSignals, canvas: HTMLCanvasElement, board: Board, still: boolean) {
  const duration = still ? 2000 : 1450;
  let casts: Cast[] = [];
  let frame: number | undefined;
  let timeout: number | undefined;
  function clear() {
    casts = [];
    if (frame !== undefined) cancelAnimationFrame(frame);
    if (timeout !== undefined) window.clearTimeout(timeout);
    frame = timeout = undefined;
    canvas.width = canvas.height = 1;
    delete canvas.dataset.cast;
  }
  function draw() {
    frame = undefined;
    const now = performance.now();
    casts = casts.filter(({ start }) => now - start < duration);
    const last = casts.at(-1);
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
    for (const { signal, seed, start } of casts) {
      paintSpell(ctx, signal, seed, still ? .55 : (now - start) / duration, size);
    }
    canvas.dataset.cast = last.signal.effect;
    if (!still) frame = requestAnimationFrame(draw);
    else {
      if (timeout !== undefined) window.clearTimeout(timeout);
      timeout = window.setTimeout(draw, Math.ceil(duration + casts[0]!.start - now));
    }
  }
  const unsubscribe = table.subscribe((event) => {
    if (!event) return clear();
    if (event.signal.kind !== "effect" || !castFitsScene(event.signal, board)) return;
    casts = [...casts.slice(-3), { signal: event.signal, seed: castSeed(event.id), start: performance.now() }];
    if (frame === undefined) draw();
  });
  document.addEventListener("visibilitychange", clear);
  return () => {
    unsubscribe();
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
