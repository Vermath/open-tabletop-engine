import { browserUuid } from "../browser-uuid.js";
import type { MapAsset, Scene, VisionPoint } from "@open-tabletop/core";
import { ScanLine, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { errorMessage } from "../sheet-format.js";
import {
  buildTraceDraft, defaultRadius, reviewTrace, sameTraceGeometry, shownItems, splitForDoor,
  type ProposalItem, type ProposedLine, type TraceDraft, type TracePatch,
} from "./draft.js";
import { precision } from "./frame.js";
import { TraceInspector } from "./inspector.js";
import { loadTrace, type PreparedTrace } from "./load.js";
import { refineTrace, type TraceRefinement } from "./refine.js";
import { TraceStage, type DrawingTool } from "./stage.js";
import "./trace.css";

interface DialogProps {
  scene: Scene;
  asset: MapAsset;
  launcher: HTMLButtonElement | null;
  draftKey?: string;
  onRefine?(ready: TraceRefinement): void;
  onClose(): void;
  onSave(base: Scene, patch: TracePatch): Promise<void>;
}

interface Loaded {
  prepared: PreparedTrace;
  initial: TraceDraft;
}

interface HistoryItem { draft: TraceDraft; id?: string }

function Review({ scene, initial, prepared, source, onSave, onClose, draftKey, onRefine, tool, onTool, pending, onPending }:
  Pick<DialogProps, "scene" | "onSave" | "onClose" | "draftKey" | "onRefine"> & Loaded & {
    source: Scene; tool: DrawingTool; onTool(tool: DrawingTool): void; pending: boolean; onPending(value: boolean): void;
  }) {
  const [base, setBase] = useState(source);
  const [history, setHistory] = useState<HistoryItem[]>([{ draft: initial }]);
  const [id, setId] = useState<string>();
  const [error, setError] = useState("");
  const { draft } = history[history.length - 1]!;
  const items = shownItems(draft);
  const selected = items.find((item) => item.id === id) ?? items[0];
  const review = reviewTrace(base, scene, draft);
  const { counts, patch, issue, problemId } = review;
  const stale = base.updatedAt !== scene.updatedAt && sameTraceGeometry(base, scene);

  function select(next?: string) {
    setId(next);
    onTool("select");
  }

  function change(next: TraceDraft, nextId = selected?.id) {
    setError("");
    setHistory((prev) => [...prev.slice(-23), { draft: next, id: selected?.id }]);
    select(nextId);
  }

  function undo() {
    setError("");
    select(history[history.length - 1]?.id);
    setHistory((prev) => prev.slice(0, -1));
  }

  function edit(item: ProposalItem) {
    change({ ...draft, items: draft.items.map((old) => old.id === item.id ? { ...item, score: 1 } : old) }, item.id);
  }

  function split(item: ProposedLine) {
    const parts = splitForDoor(item, draft.cell, browserUuid());
    change({ ...draft, items: draft.items.flatMap((old) => old.id === item.id ? parts : [old]) }, parts[1]?.id);
  }

  function place(point: VisionPoint, end?: VisionPoint) {
    if (tool === "select") return;
    const props = { score: 1, include: true };
    const item: ProposalItem = tool === "light"
      ? { ...props, kind: tool, id: "light_" + browserUuid(), ...point, color: "#ffb55b", radius: defaultRadius(draft.cell) }
      : { ...props, kind: tool, id: "wall_" + browserUuid(), open: tool === "door", x1: point.x, y1: point.y, x2: end!.x, y2: end!.y };
    change({ ...draft, items: [...draft.items, item] }, item.id);
  }

  function placeAtCenter() {
    const { width, height } = prepared.frame;
    const half = tool === "light" ? 0 : Math.min(width / 4, draft.cell * (tool === "door" ? 0.5 : 1.5));
    const y = precision(height / 2);
    place({ x: precision(width / 2 - half), y }, { x: precision(width / 2 + half), y });
  }

  function refine() {
    if (!patch || !onRefine || pending) return;
    try {
      onRefine(refineTrace(scene, patch, draftKey, selected?.id));
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function apply() {
    if (!patch || pending) return;
    onPending(true);
    setError("");
    try {
      await onSave(base, patch);
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
      onPending(false);
    }
  }

  const common = { draft, items, selected, tool, onSelect: select };
  return <>
    <div className="trace-body" inert={pending}>
      <TraceStage {...common} scene={base} prepared={prepared} onTool={onTool} onPlace={place}
        onUndo={history.length > 1 ? undo : undefined} onEdit={(item) => edit({ ...item, include: true })} />
      <TraceInspector {...common} frame={prepared.frame} onChange={change} onEdit={edit}
        onSplit={split} onPlaceAtCenter={placeAtCenter} />
    </div>
    <footer>
      <div aria-live="polite">
        {issue || error ? <p className="trace-warning">{issue || error}</p>
          : <><strong>{counts.wall} walls · {counts.door} doors · {counts.light} lights</strong>
            <p>Existing features and grid stay in place.</p></>}
      </div>
      <div className="trace-actions">
        {stale && <button type="button" className="ghost-button" disabled={pending}
          onClick={() => { setBase(scene); setError(""); }}>Review latest</button>}
        {problemId && <button type="button" className="ghost-button" onClick={() => select(problemId)}>Show issue</button>}
        {onRefine && <button type="button" className="ghost-button" aria-haspopup="dialog" disabled={!patch || pending}
          title="Edit these selections together before saving anything to the map" onClick={refine}>Refine in Walls &amp; lights</button>}
        <button type="button" className="primary-button" disabled={!patch || pending} onClick={() => void apply()}>
          {pending ? "Applying…" : "Apply map trace"}
        </button>
      </div>
    </footer>
  </>;
}

export default function TraceDialog({ scene, asset, onSave, launcher, onClose, draftKey, onRefine }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [source] = useState({ scene, asset });
  const [pending, setPending] = useState(false);
  const [tool, setTool] = useState<DrawingTool>("select");
  const [loaded, setLoaded] = useState<Loaded>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      if (launcher?.isConnected) launcher.focus({ preventScroll: true });
    };
  }, [launcher]);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void loadTrace(source.scene, source.asset, controller.signal).then((prepared) => {
      if (controller.signal.aborted) return;
      const initial = buildTraceDraft(source.scene, prepared.frame, prepared.result, browserUuid());
      setLoaded({ prepared, initial });
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(errorMessage(cause)); });
    return () => controller.abort();
  }, [attempt, source]);

  return <dialog ref={dialog} className="trace-dialog" aria-label="Trace map" aria-modal="true"
    onKeyDown={(event) => event.stopPropagation()}
    onCancel={(event) => {
      event.preventDefault();
      if (pending) return;
      if (tool === "select") onClose();
      else setTool("select");
    }}>
    <header>
      <ScanLine size={24} aria-hidden="true" />
      <div><h2>Trace map</h2><p>Local preview · {source.scene.name} · {source.scene.width} × {source.scene.height} px</p></div>
      <button type="button" className="icon-button" aria-label="Close map trace" disabled={pending} onClick={onClose}>
        <X size={18} aria-hidden="true" />
      </button>
    </header>
    {loaded ? <Review {...loaded} scene={scene} source={source.scene} onSave={onSave} onClose={onClose} tool={tool}
      draftKey={draftKey} onRefine={onRefine} onTool={setTool} pending={pending} onPending={setPending} />
      : <div className="trace-loading" role="status">
        <p>{error || "Looking for walls, openings and lights on this device…"}</p>
        {error && <button type="button" className="ghost-button" onClick={() => setAttempt(attempt + 1)}>Try again</button>}
      </div>}
  </dialog>;
}
