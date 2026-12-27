import { castFitsScene, momentImpactMs, type Scene } from "@open-tabletop/core";
import { cueDurationMs, cueHeldMs, paintCue } from "./cue-painter.js";
import { momentDurationMs, paintMoment } from "./moment-painter.js";
import { castMs } from "./moment-timing.js";
import { castSeed, paintSpell } from "./spell-painter.js";
import type { TableSignals } from "./table-signals.js";

type Board = Pick<Scene, "id" | "width" | "height" | "gridSize">;
interface Drawing {
  name: string;
  start: number;
  duration: number;
  /** The moment to hold when motion is reduced. */
  held: number;
  paint(ctx: CanvasRenderingContext2D, ms: number, size: number): void;
}
const stillMs = 2000;

/** Draws every cast and moment for one scene until the returned function is called. */
export function subscribeToCasts(table: TableSignals, canvas: HTMLCanvasElement, board: Board, still: boolean) {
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
    table.subscribeCues((cues) => {
      const shown = cues.filter(({ at }) => at).slice(0, 24);
      if (!shown.length) return;
      const seed = castSeed(shown.map(({ kind, at }) => kind + at!.x + at!.y).join());
      const cell = Math.max(1, board.gridSize);
      add({
        name: shown.at(-1)!.kind, duration: Math.max(...shown.map(cueDurationMs)), held: 0,
        paint: (ctx, ms) => shown.forEach((cue, index) => paintCue(ctx, cue, seed + index * 131, still ? cueHeldMs(cue) : ms, cell)),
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
