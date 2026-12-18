import {
  MAX_MOVEMENT_STOPS, clampScenePoint, maxMovementBudget, movementRange, movementReactions, tokenCenter,
  type Actor, type Scene, type Token, type VisionPoint, type VisionSnapshot,
} from "@open-tabletop/core";
import { ArrowRight, Check, Footprints, MapPinPlus, Undo2, X, Zap } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { scenePointFromClient } from "./board-geometry.js";
import { touchTapTolerancePx } from "./map-viewport-gestures.js";
import type { UndoBoardMove } from "./board-history.js";
import { initialMovementBudget, movementSteps } from "./movement-controls.js";
import { useRouteFeedback } from "./movement-feedback.js";
import { MovementRangePaint } from "./movement-range-paint.js";
import type { TokenMovePersistenceChange } from "./scene-canvas.js";
import { errorMessage } from "./sheet-format.js";
import "./movement-planner.css";

type Receipt = { cost: string; undo?: UndoBoardMove; points: VisionPoint[] };
interface PlannerProps {
  userId: string;
  board: HTMLDivElement;
  scene: Scene;
  token: Token;
  actor?: Actor;
  tokens: Token[];
  vision?: VisionSnapshot;
  combatActive?: boolean;
  smallCells?: boolean;
  arrowDelta(key: string, scene: Scene, fine: boolean): VisionPoint | undefined;
  onPersist(changes: TokenMovePersistenceChange[]): Promise<void | UndoBoardMove>;
  onClose(): void;
}

function MoveReceipt({ receipt, onClose }: { receipt: Receipt; onClose(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (busy) return;
    const outside = (event: globalThis.PointerEvent) => { if (!panel.current?.contains(event.target as Node)) onClose(); };
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "ContextMenu" || (event.shiftKey && event.key === "F10") ||
        event.key.startsWith("Arrow") || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z")) onClose();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [busy, onClose]);
  async function undo() {
    if (busy || !receipt.undo) return;
    setBusy(true);
    try { await receipt.undo(); onClose(); }
    catch (reason) { setError(errorMessage(reason)); setBusy(false); }
  }
  return <div ref={panel} className="movement-receipt">
    {error ? <span role="alert">{error}</span> : <span role="status"><Check size={16} /> Moved · {receipt.cost} spent</span>}
    {receipt.undo && <button className="ghost-button small" type="button" disabled={busy} onClick={() => void undo()}>
      <Undo2 size={15} /> Undo move
    </button>}
    <button className="icon-button small" type="button" aria-label="Dismiss move summary" disabled={busy} onClick={onClose}><X size={16} /></button>
  </div>;
}

export default function MovementPlanner(props: PlannerProps) {
  const [receipt, setReceipt] = useState<Receipt>();
  useRouteFeedback(props.userId, props.board, props.scene, props.token, receipt?.points);
  if (receipt) return <MoveReceipt receipt={receipt} onClose={props.onClose} />;
  return <Plan {...props} onCommitted={setReceipt} />;
}

function Plan({ board, scene, token, actor, tokens, vision, combatActive, smallCells, onPersist, arrowDelta, onClose, onCommitted }:
  PlannerProps & { onCommitted(receipt: Receipt): void }) {
  const [budgetText, setBudget] = useState(() => String(initialMovementBudget(scene, token, actor)));
  const [dash, setDash] = useState(false);
  const [via, setVia] = useState<VisionPoint[]>([]);
  const [selected, setSelected] = useState<VisionPoint>();
  const [hover, setHover] = useState<VisionPoint>();
  const [touch] = useState(() => Boolean(globalThis.matchMedia?.("(any-pointer: coarse)").matches));
  const [reviewed, setReviewed] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const revision = scene.updatedAt + "/" + token.updatedAt;
  const [opened, setOpened] = useState(revision);
  const changed = opened !== revision;
  const budget = Number(budgetText);
  const field = useMemo(() => movementRange(scene, token, { budget, dash, via }, vision), [scene, token, vision, budget, dash, via]);
  const cursor = selected ?? hover;
  const route = useMemo(() => cursor && !changed ? field.routeTo(cursor) : undefined, [field, cursor, changed]);
  const active = selected && route;
  const opponents = useMemo(() => active && combatActive ? movementReactions(scene, token, active.points, tokens) : [],
    [scene, token, tokens, active, combatActive]);
  const reviewKey = JSON.stringify([active?.points, opponents.map((piece) => [piece.id, piece.updatedAt])]);
  const confirmed = !opponents.length || reviewed === reviewKey;
  const canMove = Boolean(active) && confirmed && !busy && !changed;
  const unit = scene.gridType === "gridless" ? "px" : "ft";
  const allowance = Number.isFinite(field.allowance) ? field.allowance : 0;
  const cost = (route ?? field.prefix).cost;
  const left = Math.max(0, Math.round((allowance - cost) * 100) / 100);
  const overlay = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  const pan = useRef<{ pointerId: number; x: number; y: number; left: number; top: number; dragged: boolean } | null>(null);
  const id = useId();
  const max = maxMovementBudget(scene);
  const warning = changed ? "The map or token changed. Start again to review it." :
    !budget || budget < .01 || budget > max ? "Enter a budget from 0.01 to " + max + " " + unit + "." :
    field.issue || (selected && !route ? "No visible route within budget. Try a closer space." : "");
  useEffect(() => {
    overlay.current?.focus({ preventScroll: true });
    const opener = board.querySelector<HTMLElement>('[data-token-id="' + CSS.escape(token.id) + '"]');
    return () => { (opener ?? board).focus({ preventScroll: true }); };
  }, [board, token.id]);

  function reset() {
    setVia([]); setSelected(undefined); setHover(undefined); setReviewed(""); setError(""); setOpened(revision);
    overlay.current?.focus({ preventScroll: true });
  }

  function choose(point: VisionPoint, stop = false) {
    if (busy || changed) return;
    const end = stop && via.length < MAX_MOVEMENT_STOPS ? field.routeTo(point)?.points.at(-1) : undefined;
    if (end) setVia([...via, end]);
    setSelected(end ? undefined : point);
    setReviewed(""); setHover(undefined); setError("");
    overlay.current?.focus({ preventScroll: true });
  }

  async function commit() {
    if (!active || !canMove) return;
    const end = active.points.at(-1)!;
    setBusy(true);
    setError("");
    try {
      const undo = await onPersist([{
        token, position: { x: end.x - token.width / 2, y: end.y - token.height / 2 },
        review: {
          expectedSceneUpdatedAt: scene.updatedAt,
          movementPlan: {
            budget, dash, via, route: active.points, cost: active.cost,
            ...(opponents.length ? { reviewedReactions: opponents.map((piece) => piece.id) } : {}),
          },
        },
      }]);
      onCommitted({ cost: active.cost + " " + unit, undo: undo || undefined, points: active.points });
    } catch (reason) { setError(errorMessage(reason)); setBusy(false); }
  }

  function step(delta: VisionPoint) {
    const origin = selected ?? via.at(-1) ?? tokenCenter(token);
    choose(clampScenePoint(scene, { x: origin.x + delta.x, y: origin.y + delta.y }));
  }

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    event.stopPropagation();
    if (event.key === "Escape" && !busy) { event.preventDefault(); onClose(); return; }
    if (event.key === "Tab") {
      event.preventDefault();
      const controls = [overlay.current!, ...panel.current!.querySelectorAll<HTMLElement>("button:enabled, input:enabled")];
      const index = controls.indexOf(document.activeElement as HTMLElement);
      controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus({ preventScroll: true });
      return;
    }
    if (event.target !== overlay.current || busy) return;
    const delta = arrowDelta(event.key, scene, event.shiftKey && scene.gridType === "gridless");
    if (delta) {
      event.preventDefault();
      step(delta);
    } else if (event.key === " " && active) {
      event.preventDefault(); choose(active.points.at(-1)!, true);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (selected) void commit();
      else if (hover) choose(hover);
    }
  }

  function point(event: PointerEvent<HTMLDivElement>) {
    return scenePointFromClient(event.currentTarget.getBoundingClientRect(), scene, event.clientX, event.clientY);
  }

  const end = route?.points.at(-1);
  return <section className="movement-plan" ref={panel} aria-label={"Plan move for " + token.name} role="dialog" aria-modal="true" aria-owns={id}
    onKeyDown={keyboard}>
    {createPortal(<>
      <MovementRangePaint scene={scene} token={token} field={field} route={route} via={via} cursor={cursor} budget={budget} chosen={Boolean(selected)} />
      <div className="movement-destination" id={id} ref={overlay} tabIndex={0} role="group" aria-label="Movement destination" aria-describedby={id + "-help"}
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (busy) return;
          if (pan.current) {
            if (event.pointerType === "touch") pan.current.dragged = true;
            return;
          }
          const viewport = board.parentElement!;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          pan.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop, dragged: event.button !== 0 };
        }}
        onPointerMove={(event) => {
          const press = pan.current;
          if (!press) { if (!selected && !busy && event.pointerType === "mouse") setHover(point(event)); return; }
          if (press.pointerId !== event.pointerId) return;
          const tolerance = event.pointerType === "touch" ? touchTapTolerancePx : 6;
          if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > tolerance) press.dragged = true;
          if (press.dragged) board.parentElement!.scrollTo(press.left + press.x - event.clientX, press.top + press.y - event.clientY);
        }}
        onPointerUp={(event) => {
          if (pan.current?.pointerId !== event.pointerId) return;
          if (!pan.current.dragged) choose(point(event), event.shiftKey);
          pan.current = null;
        }}
        onPointerCancel={(event) => { if (pan.current?.pointerId === event.pointerId) pan.current = null; }}
        onLostPointerCapture={(event) => { if (pan.current?.pointerId === event.pointerId) pan.current = null; }}
        onPointerLeave={() => setHover(undefined)}>
        {end && <span aria-hidden="true" className="movement-price" data-below={end.y < scene.height * .2}
          style={{ left: Math.max(10, Math.min(90, end.x / scene.width * 100)) + "%", top: end.y / scene.height * 100 + "%" }}>
          {cost} {unit}
        </span>}
      </div>
    </>, board)}
    <p id={id + "-help"} className="sr-only">Pick a destination with arrows. Page Up and Page Down use the other hex directions. Space adds a waypoint. Enter confirms a selected move. Escape cancels.</p>
    <header>
      <Footprints size={18} aria-hidden="true" />
      <strong title={token.name}>{token.name}</strong>
      <output aria-live={selected ? "polite" : "off"}>{cost} / {allowance} {unit} · {left} left</output>
      <button type="button" className="icon-button small" aria-label="Cancel move" title="Cancel move (Esc)" disabled={busy} onClick={onClose}><X size={16} /></button>
    </header>
    <div className="movement-meter" aria-hidden="true" data-dash={dash}>
      <div style={{ width: (allowance > 0 ? Math.min(100, 100 * cost / allowance) : 0) + "%" }} />
    </div>
    {(touch || smallCells) && <div className="movement-steps" role="group" aria-label="Adjust destination">
      <span>{scene.gridType === "gridless" ? "Step 1 px" : "Step"}</span>
      {movementSteps(scene, arrowDelta).map(({ key, delta, degrees, direction }) =>
        <button type="button" className="icon-button" key={key} disabled={busy || changed}
          aria-label={"Adjust destination " + direction} title={"Adjust destination " + direction} onClick={() => step(delta)}>
          <ArrowRight size={19} aria-hidden="true" style={{ transform: "rotate(" + degrees + "deg)" }} />
        </button>)}
    </div>}
    <div className="movement-actions">
      <label>Budget <input type="number" aria-label={"Movement budget in " + unit} min=".01" max={max} step="any" value={budgetText}
        disabled={busy} onChange={(event) => { setBudget(event.target.value); setError(""); }} /> {unit}</label>
      <button type="button" className="ghost-button small" aria-pressed={dash} title="Double the budget. Resolve the action at the table."
        disabled={busy} onClick={() => { setDash(!dash); setError(""); }}><Zap size={14} /> Dash</button>
      <button type="button" className="ghost-button small" aria-label="Add waypoint" title="Add waypoint (Space or Shift-click)"
        disabled={busy || !active || via.length >= MAX_MOVEMENT_STOPS} onClick={() => selected && choose(selected, true)}>
        <MapPinPlus size={15} /> Waypoint{via.length ? " · " + via.length : ""}
      </button>
      {via.length > 0 && <button className="icon-button small" aria-label="Remove last waypoint" title="Remove last waypoint" type="button" disabled={busy}
        onClick={() => { setVia(via.slice(0, -1)); setSelected(undefined); setError(""); setReviewed(""); }}>
        <Undo2 size={15} />
      </button>}
      {changed ? <button type="button" className="primary-button small" disabled={busy} onClick={reset}>Start again</button> :
        <button type="button" className="primary-button small" disabled={!canMove} onClick={() => void commit()}>
          {busy ? "Moving…" : "Confirm move"} <ArrowRight size={16} />
        </button>}
    </div>
    {error || warning ? <p role="alert">{error || warning}</p> :
      <p>{active ? active.distance + " " + unit + " travel" + (active.difficultDistance ? " + " + active.difficultDistance + " " + unit + " difficult terrain" : "") :
        touch ? "Tap a destination or use the arrows. Confirm when ready." : "Pick a destination or use arrows. Shift-click adds a waypoint."}
        {dash && " Dash doubles range. Spend the action at the table."}</p>}
    {opponents.length > 0 && <label className="movement-reactions">
      <input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setReviewed(event.target.checked ? reviewKey : "")} />
      <span>Reviewed opportunity reactions from {opponents.map((piece) => piece.name).join(", ")}</span>
    </label>}
  </section>;
}
