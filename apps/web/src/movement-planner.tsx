import {
  MAX_MOVEMENT_STOPS, clampScenePoint, followerRanges, followerRoutes, maxMovementBudget, movementOpponents, movementRange, movementReactions, tokenCenter,
  type Actor, type MovementGroupMode, type Scene, type Token, type VisionPoint, type VisionSnapshot,
} from "@open-tabletop/core";
import { ArrowRight, Check, Footprints, MapPinPlus, Undo2, X, Zap } from "lucide-react";
import { useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { CampaignMemberInfo } from "./api.js";
import { scenePointFromClient } from "./board-geometry.js";
import { touchTapTolerancePx } from "./map-viewport-gestures.js";
import type { UndoBoardMove } from "./board-history.js";
import { initialMovementBudget, movementSteps } from "./movement-controls.js";
import { useMovementDraft, type DraftInputs } from "./movement-draft.js";
import { useRouteFeedback } from "./movement-feedback.js";
import { AddFollower, followerProblem, PartyChoices, reactionSteps, reviewedChanges, type PartyControl, type ReviewedPath } from "./movement-party.js";
import { MovementRangePaint } from "./movement-range-paint.js";
import { OpportunityTable } from "./opportunities/launcher.js";
import type { TokenMovePersistenceChange } from "./scene-canvas.js";
import { errorMessage } from "./sheet-format.js";
import "./movement-planner.css";

type Receipt = { cost: string; undo?: UndoBoardMove; paths: ReviewedPath[] };
interface PlannerProps extends PartyControl {
  userId: string;
  deviceSeat?: CampaignMemberInfo;
  board: HTMLDivElement;
  scene: Scene;
  actors: ReadonlyMap<string, Actor>;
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

function MoveFeedback({ board, userId, scene, token, receipt }: Pick<PlannerProps, "board" | "userId" | "scene"> & {
  token: Token; receipt?: Receipt;
}) {
  const route = receipt?.paths.find((path) => path.token.id === token.id);
  useRouteFeedback(userId, board, scene, token, route?.cost ? route.points : undefined);
  return null;
}

export default function MovementPlanner(props: PlannerProps) {
  const [receipt, setReceipt] = useState<Receipt>();
  const [mode, setMode] = useState<MovementGroupMode>("formation");
  const members = useMemo(() => props.order.flatMap((id) => props.eligible.find((piece) => piece.id === id) ?? []),
    [props.order, props.eligible]);
  const draft = useMovementDraft(props, members, setMode);
  const pending = useContext(OpportunityTable)?.waitingTokenId;
  // Closing the planner must remain possible even if the GM or the host
  // goes offline. A pending review keeps its separate local route draft.
  const cancel = () => { if (pending && pending === props.order[0] || draft.discard()) props.onClose(); };
  const exitWarning = useId();
  const draftWarning = draft.warning && <>
    {draft.warning}
    {draft.discardBlocked && <div className="movement-actions">
      <small id={exitWarning}>Closing may lose changes that exist only in this planner.</small>
      <button type="button" className="ghost-button small" aria-describedby={exitWarning}
        onClick={props.onClose}>Close without deleting</button>
    </div>}
  </>;
  if (!receipt && members.length !== props.order.length) return <section className="movement-plan">
    <p role="alert">A group member is no longer available. Select the pieces again.</p>
    {draftWarning}
    <button type="button" className="ghost-button small" onClick={cancel}>Close</button>
  </section>;
  return <>
    {members.map((member) => <MoveFeedback key={member.id} board={props.board} userId={props.userId}
      scene={props.scene} token={member} receipt={receipt} />)}
    {receipt ? <MoveReceipt receipt={receipt} onClose={props.onClose} /> :
      <Plan key={JSON.stringify(props.order)} {...props} draft={draft} draftWarning={draftWarning} members={members} mode={mode} setMode={setMode}
        setOrder={draft.setOrder} onClose={cancel} onCommitted={(next) => { draft.committed(); setReceipt(next); }} />}
  </>;
}

const noStops: VisionPoint[] = [];

function Plan({ board, scene, draft, draftWarning, members, mode, setMode, eligible, order, setOrder, actors, tokens, vision, combatActive, smallCells, onPersist, arrowDelta, onClose, onCommitted }:
  PlannerProps & { draft: ReturnType<typeof useMovementDraft>; draftWarning: ReactNode; members: Token[]; mode: MovementGroupMode; setMode(mode: MovementGroupMode): void; onCommitted(receipt: Receipt): void }) {
  const token = members[0]!;
  const group = members.length > 1;
  const budgetText = draft.active?.budgetText ?? String(Math.min(...members.map((piece) =>
    initialMovementBudget(scene, piece, piece.actorId ? actors.get(piece.actorId) : undefined))));
  const dash = draft.active?.dash ?? false;
  const avoid = draft.active?.avoid ?? false;
  const opponents = useMemo(() => combatActive
    ? [...new Set(members.flatMap((mover) => movementOpponents(scene, mover, tokens)))] : [], [scene, tokens, members, combatActive]);
  const canAvoid = opponents.length > 0;
  const avoidReactions = canAvoid && avoid;
  const avoidFrom = avoidReactions ? opponents : undefined;
  const via = draft.active?.via ?? noStops;
  const selected = draft.active?.selected;
  const [hover, setHover] = useState<VisionPoint>();
  const [touch] = useState(() => Boolean(globalThis.matchMedia?.("(any-pointer: coarse)").matches));
  const [reviewed, setReviewed] = useState("");
  const [moving, setBusy] = useState(false);
  const reactions = useContext(OpportunityTable);
  const waiting = reactions?.waitingTokenId === token.id;
  const busy = moving || waiting;
  const [error, setError] = useState("");
  const revision = useMemo(() => JSON.stringify([scene.updatedAt, Boolean(combatActive), ...members.map((member) => member.updatedAt),
    opponents.map(({ id, x, y, width, height, disposition }) => [id, x, y, width, height, disposition])]),
    [scene.updatedAt, combatActive, members, opponents]);
  const [opened, setOpened] = useState(revision);
  const changed = opened !== revision;
  const budget = Number(budgetText);
  const field = useMemo(() => movementRange(scene, token, { budget, dash, via, avoidReactions }, vision, avoidFrom),
    [scene, token, vision, budget, dash, via, avoidReactions, avoidFrom]);
  const cursor = selected ?? hover;
  const route = useMemo(() => cursor && !changed ? field.routeTo(cursor) : undefined, [field, cursor, changed]);
  const active = selected && route;
  const fields = useMemo(() => followerRanges(scene, members.slice(1), budget, dash, vision, avoidFrom),
    [scene, members, budget, dash, vision, avoidFrom]);
  const followers = useMemo(() => route && fields.length ? followerRoutes(scene, token, route, mode, fields) : [],
    [scene, token, route, mode, fields]);
  const issue = followerProblem(followers);
  const paths = useMemo((): ReviewedPath[] => {
    if (!active || issue) return [];
    return [{ token, route: active }, ...followers].map(({ token: mover, route: path }) => ({
      token: mover, points: path!.points, cost: path!.cost,
      reactions: opponents.length ? movementReactions(scene, mover, path!.points, opponents) : [],
    }));
  }, [scene, token, opponents, active, followers, issue]);
  const risks = useMemo(() => reactionSteps(scene, paths), [scene, paths]);
  const reviewKey = JSON.stringify([mode, ...paths.map((path) => [path.token.id, path.points, path.reactions.map((piece) => [piece.id, piece.updatedAt])])]);
  const confirmed = !risks.length || reviewed === reviewKey;
  const canMove = paths.length === members.length && confirmed && !busy && !changed;
  const mover = token.actorId && actors.get(token.actorId);
  const mayPause = !changed && !group && !!active && scene.gridType !== "gridless" && mover &&
    mover.systemId === "dnd-5e-srd" && reactions?.turnTokenId === token.id && (!reactions.player || mover.ownerUserId === reactions.userId);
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
    field.issue || (selected && !route ? (avoidReactions ? "No visible route avoids reactions within budget. Try another space or allow a review."
      : "No visible route within budget. Try a closer space.") : issue);
  useEffect(() => {
    overlay.current?.focus({ preventScroll: true });
    const opener = board.querySelector<HTMLElement>('[data-token-id="' + CSS.escape(token.id) + '"]');
    return () => { (opener ?? board).focus({ preventScroll: true }); };
  }, [board, token.id]);

  function edit(change: Partial<DraftInputs>) {
    if (busy || changed) return;
    draft.save({ budgetText, dash, avoid, mode, via, selected, ...change });
  }

  function reset() {
    if (!draft.discard()) return;
    setHover(undefined); setReviewed(""); setError(""); setOpened(revision);
    overlay.current?.focus({ preventScroll: true });
  }

  function choose(point: VisionPoint, stop = false) {
    if (busy || changed) return;
    const end = stop && via.length < MAX_MOVEMENT_STOPS ? field.routeTo(point)?.points.at(-1) : undefined;
    edit(end ? { via: [...via, end], selected: undefined } : { selected: point });
    setReviewed(""); setHover(undefined); setError("");
    overlay.current?.focus({ preventScroll: true });
  }

  const changes = () => reviewedChanges(scene.updatedAt, paths, mode, { budget, dash, via, ...(avoidReactions && { avoidReactions }) });

  function reviewReactions() {
    if (!reactions) return;
    if (waiting || reactions.waitingTokenId) return reactions.open();
    if (!mayPause || !reactions.combatUpdatedAt) return;
    const change = changes()[0]!;
    reactions.open({ sceneId: scene.id, expectedCombatUpdatedAt: reactions.combatUpdatedAt,
      move: { ...change.review!, changes: [{ tokenId: token.id, expectedUpdatedAt: token.updatedAt, ...change.position }] } });
  }

  async function commit() {
    if (!active || !canMove) return;
    setBusy(true);
    setError("");
    try {
      const undo = await onPersist(changes());
      const cost = group ? paths.map((path) => path.cost).join(" / ") + " " + unit : active.cost + " " + unit;
      onCommitted({ cost, undo: undo || undefined, paths });
    } catch (reason) {
      if (!(reason instanceof DOMException && reason.name === "AbortError")) setError(errorMessage(reason));
      setBusy(false);
    }
  }

  function step(delta: VisionPoint) {
    const origin = selected ?? via.at(-1) ?? tokenCenter(token);
    choose(clampScenePoint(scene, { x: origin.x + delta.x, y: origin.y + delta.y }));
  }

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    event.stopPropagation();
    if (event.key === "Escape" && !moving) { event.preventDefault(); onClose(); return; }
    if (event.key === "Tab") {
      event.preventDefault();
      const controls = [overlay.current!, ...panel.current!.querySelectorAll<HTMLElement>("button:enabled, input:enabled, select:enabled")];
      const index = controls.indexOf(document.activeElement as HTMLElement);
      const next = controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length];
      next?.focus({ preventScroll: true });
      if (next && next !== overlay.current) next.scrollIntoView({ block: "nearest" });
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
      <MovementRangePaint scene={scene} token={token} field={field} route={route} via={via} cursor={cursor} budget={budget} chosen={Boolean(selected)}
        followers={followers} warnings={risks} />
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
    <p id={id + "-help"} className="sr-only">{waiting ? "Escape closes the planner without withdrawing the request." :
      "Pick a destination with arrows. Page Up and Page Down use the other hex directions. Space adds a waypoint. Enter confirms a selected move. Escape cancels."}</p>
    <header>
      <Footprints size={18} aria-hidden="true" />
      <strong title={token.name}>{token.name}</strong>
      <output aria-live={selected ? "polite" : "off"}>{cost} / {allowance} {unit} · {left} left</output>
      <button type="button" className="icon-button small" aria-label={waiting ? "Close planner" : "Cancel move"}
        title={waiting ? "Leave the request open (Esc)" : "Cancel move (Esc)"} disabled={moving} onClick={onClose}><X size={16} /></button>
    </header>
    <div className="movement-meter" aria-hidden="true" data-dash={dash}>
      <div style={{ width: (allowance > 0 ? Math.min(100, 100 * cost / allowance) : 0) + "%" }} />
    </div>
    {!moving && draftWarning}
    {!changed && !waiting && draft.notice(() => overlay.current?.focus({ preventScroll: true }))}
    {group && <PartyChoices eligible={eligible} members={members} followers={followers} order={order} setOrder={setOrder}
      unit={unit} busy={busy} mode={mode} setMode={(next) => { setMode(next); edit({ mode: next }); setReviewed(""); setError(""); }} />}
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
        disabled={busy} onChange={(event) => { edit({ budgetText: event.target.value }); setError(""); }} /> {unit}</label>
      <button type="button" className="ghost-button small" aria-pressed={dash} title="Double the budget. Resolve the action at the table."
        disabled={busy} onClick={() => { edit({ dash: !dash }); setError(""); }}><Zap size={14} /> Dash</button>
      <button type="button" className="ghost-button small" aria-label="Add waypoint" title="Add waypoint (Space or Shift-click)"
        disabled={busy || !active || via.length >= MAX_MOVEMENT_STOPS} onClick={() => selected && choose(selected, true)}>
        <MapPinPlus size={15} /> Waypoint {via.length}/{MAX_MOVEMENT_STOPS}
      </button>
      <button className="icon-button small" aria-label="Remove last waypoint" title="Remove last waypoint" type="button" disabled={busy || !via.length}
        onClick={() => { edit({ via: via.slice(0, -1), selected: undefined }); setError(""); setReviewed(""); }}>
        <Undo2 size={15} />
      </button>
      {!group && <AddFollower eligible={eligible} order={order} setOrder={setOrder} busy={busy} />}
      {canAvoid && <button type="button" className="ghost-button small" aria-pressed={avoidReactions}
        title="Find a route without stepping out of visible opponents’ reach. Each piece must stay within budget."
        disabled={busy} onClick={() => { edit({ avoid: !avoid }); setReviewed(""); setError(""); }}>Avoid reactions</button>}
      {waiting || mayPause ? <button type="button" className={waiting ? "primary-button small" : "ghost-button small"}
        disabled={moving} aria-haspopup="dialog" onClick={reviewReactions}>
        {waiting ? "Open reaction review" : "Pause for reactions"}
      </button> : null}
      {waiting ? <span role="status">Paused · open the review to withdraw</span>
      : changed ? <button type="button" className="primary-button small" disabled={busy} onClick={reset}>Start again</button> :
        <button type="button" className="primary-button small" disabled={!canMove} onClick={() => void commit()}>
          {busy ? "Moving…" : group ? "Confirm group move" : "Confirm move"} <ArrowRight size={16} />
        </button>}
    </div>
    {error || warning ? <p className="movement-summary" role="alert">{error || warning}</p> :
      <p className="movement-summary">{group ? "Range and waypoints follow the leader. Each piece has its own budget. Tap a name to lead." :
        active ? active.distance + " " + unit + " travel" + (active.difficultDistance ? " + " + active.difficultDistance + " " + unit + " difficult terrain" : "") :
        touch ? "Tap a destination or use the arrows. Confirm when ready." : "Pick a destination or use arrows. Shift-click adds a waypoint."}
        {avoidReactions && " Avoiding exits from visible opponents’ reach."}
        {dash && " Dash doubles range. Spend the action at the table."}</p>}
    {risks.length > 0 && <label className="movement-reactions">
      <input type="checkbox" checked={confirmed} disabled={busy} onChange={(event) => setReviewed(event.target.checked ? reviewKey : "")} />
      <span>Reviewed opportunity reactions from {risks.map(({ foe, token, index }) =>
        foe.name + (group ? " against " + token.name : "") + " on step " + index).join(" · ")}</span>
    </label>}
  </section>;
}
