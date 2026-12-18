import { sceneGridSize, type MapAsset, type Scene, type Token } from "@open-tabletop/core";
import {
  BrickWall, DoorOpen, Eye, Lightbulb, Moon, MousePointer2, Redo2, Square, Undo2, X, ZoomIn, ZoomOut,
} from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useDevicePreference } from "../device-preference.js";
import type { TracePatch } from "../map-trace/draft.js";
import { errorMessage } from "../sheet-format.js";
import { featureFor, problem, type Change, type Selection, type Tool } from "./edit.js";
import { GeometryInspector } from "./inspector.js";
import type { Point } from "./placement.js";
import { reviewGeometry } from "./review.js";
import { GeometryStage, type StageOptions } from "./stage.js";
import { useGeometryHistory, type GeometryEditor } from "./use-geometry-history.js";
import { sightTestPoint, wallSightSetting, type SightProbe } from "./wall-sight.js";
import "../map-trace/trace.css";
import "./geometry.css";

const tools = {
  select: ["Select", MousePointer2],
  room: ["Room", Square],
  wall: ["Wall", BrickWall],
  door: ["Door", DoorOpen],
  light: ["Light", Lightbulb],
  sight: ["Sight", Eye],
} as const;
const extra = { terrain: "Terrain wall", window: "Window", darkness: "Darkness" } as const;

const defaultGeometryTools = { grid: true, join: true, chain: true, illuminate: true, opening: 2 };
export function validGeometryTools(value: unknown): value is typeof defaultGeometryTools {
  const saved = value as typeof defaultGeometryTools;
  return !!saved && Object.keys(saved).length === 5 && [1, 2, 3, 4].includes(saved.opening) &&
    [saved.grid, saved.join, saved.chain, saved.illuminate].every((setting) => typeof setting === "boolean");
}

export interface EditorProps {
  preferenceKey?: string;
  draftKey?: string;
  incoming?: GeometryEditor;
  scene: Scene;
  asset?: MapAsset;
  tokens: Token[];
  selection?: Selection;
  canManageDoors?: boolean;
  launcher?: HTMLElement;
  onSave(base: Scene, patch: TracePatch): Promise<void>;
  onClose(): void;
}

export default function GeometryDialog(props: EditorProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const exitWarning = useId();
  const history = useGeometryHistory(props.scene, props.selection, props.draftKey, props.incoming);
  const { base, geometry, blocked } = history;
  const [selection, setSelection] = useState(props.selection);
  const [anchor, setAnchor] = useState<Point>();
  const [probe, setProbe] = useState<SightProbe>();
  const [tool, setTool] = useState<Tool>("select");
  const [zoom, setZoom] = useState(1);
  const [preferences, setPreferences] = useDevicePreference(props.preferenceKey, defaultGeometryTools, validGeometryTools);
  const settings: StageOptions = { ...preferences, grid: base.gridType !== "gridless" && preferences.grid, width: sceneGridSize(base) * preferences.opening };
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState<"discard" | "reload">();
  const [error, setError] = useState("");
  const feature = featureFor(geometry, selection);
  const probePoint = probe && feature && "x1" in feature && feature.id === probe.id &&
    ["left", "right"].includes(wallSightSetting(feature)) ? sightTestPoint(base, feature, probe.side) : undefined;
  const review = useMemo(() => reviewGeometry(base, props.scene, geometry, props.tokens), [base, props.scene, geometry, props.tokens]);
  const stale = !!blocked || props.scene.updatedAt !== base.updatedAt;
  const cell = sceneGridSize(base);

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      element?.close();
      if (props.launcher?.isConnected) props.launcher.focus({ preventScroll: true });
    };
  }, [props.launcher]);

  function choose(next: Tool) {
    setTool(next);
    setAnchor(undefined);
    setError("");
    if (next !== "select") { setSelection(undefined); setProbe(undefined); }
  }

  function select(item?: Selection) {
    choose("select");
    setProbe(undefined);
    setSelection(item);
  }

  function change(next: Change) {
    const issue = problem(base, next.geometry);
    if (issue) { setError(issue); return false; }
    setError("");
    setSelection(history.commit(next));
    return true;
  }

  function undo() {
    if (history.canUndo) select(history.undo());
  }

  function restore() {
    if (history.canRedo) select(history.restore());
  }

  function latest(merge: boolean) {
    if (!history.latest(merge ? review.merged : undefined)) return;
    setConfirm(undefined);
    select(undefined);
  }

  async function save() {
    if (!review.patch || pending || blocked) return;
    setPending(true);
    setError("");
    try {
      await props.onSave(base, review.patch);
      history.clear();
      props.onClose();
    } catch (reason) {
      setError(errorMessage(reason));
      setPending(false);
    }
  }

  function finish() {
    if (pending) return;
    if (review.changed && !blocked) { setConfirm("discard"); return; }
    // A save may have reached the server before a refresh interrupted its reply.
    if (!blocked && history.status === "restored") history.clear();
    props.onClose();
  }

  function keepDraft() {
    if (history.hasStoredCopy()) { props.onClose(); return; }
    setConfirm(undefined);
    setError("The device copy changed or was cleared. Your edits are still open here.");
  }

  function shortcut(event: KeyboardEvent) {
    event.stopPropagation();
    if (pending || confirm || !(event.ctrlKey || event.metaKey) || (event.target as Element).closest("input, select")) return;
    if (event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (event.shiftKey) restore(); else undo();
    }
    if (event.key.toLowerCase() === "y") { event.preventDefault(); restore(); }
  }

  const count = geometry.walls.length;
  const doors = geometry.walls.filter(({ kind }) => kind === "door").length;
  const disabled = pending || !!confirm;
  return <dialog className="trace-dialog geometry-dialog" ref={dialog} aria-label="Walls and lights" aria-modal="true"
    onKeyDown={shortcut} onCancel={(event) => {
      event.preventDefault();
      if (confirm) setConfirm(undefined);
      else if (anchor) setAnchor(undefined);
      else if (tool !== "select") choose("select");
      else finish();
    }}>
    <header>
      <BrickWall size={22} aria-hidden="true" />
      <div><h2>Walls &amp; lights</h2><p>{base.name} · {base.width} × {base.height} px</p></div>
      <button type="button" className="icon-button" aria-label="Undo map edit" title="Undo" disabled={!history.canUndo || disabled} onClick={undo}><Undo2 size={17} /></button>
      <button type="button" className="icon-button" aria-label="Redo map edit" title="Redo" disabled={!history.canRedo || disabled} onClick={restore}><Redo2 size={17} /></button>
      <button type="button" className="icon-button" aria-label="Close walls and lights" disabled={disabled} onClick={finish}><X size={18} /></button>
    </header>
    <div className="trace-body" inert={disabled || !!blocked}>
      <section className="trace-stage" aria-label="Map geometry">
        <div className="trace-tools">
          <div role="group" aria-label="Map drawing tools">
            {(Object.keys(tools) as (keyof typeof tools)[]).map((key) => {
              const [label, Icon] = tools[key];
              return <button type="button" key={key} className="ghost-button" aria-pressed={tool === key}
                aria-label={label} title={label} onClick={() => choose(key)}>
                <Icon size={15} aria-hidden="true" /><span>{label}</span>
              </button>;
            })}
            <select aria-label="More drawing tools" value={tool in extra ? tool : ""} onChange={(event) => choose(event.target.value as Tool)}>
              <option value="" disabled>More</option>
              {Object.entries(extra).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </div>
          <div role="group" aria-label="Map geometry zoom">
            <button type="button" className="icon-button" aria-label="Zoom map out" disabled={zoom <= 1} onClick={() => setZoom(zoom - .5)}><ZoomOut size={16} /></button>
            <button type="button" className="ghost-button" aria-label="Fit map to window" onClick={() => setZoom(1)}>{zoom * 100}%</button>
            <button type="button" className="icon-button" aria-label="Zoom map in" disabled={zoom >= 8} onClick={() => setZoom(zoom + .5)}><ZoomIn size={16} /></button>
          </div>
        </div>
        <GeometryStage scene={base} asset={props.asset} geometry={geometry} feature={feature} settings={settings} tool={tool}
          probe={probePoint}
          zoom={zoom} anchor={anchor} onAnchor={setAnchor} onSelect={select} onChange={change} onEnd={() => choose("select")} />
      </section>
      <section className="trace-inspector" aria-label="Feature details">
        <div className="geometry-options">
          {base.gridType !== "gridless" && <label className="trace-check">
            <input type="checkbox" checked={settings.grid} onChange={(event) => setPreferences({ ...preferences, grid: event.target.checked })} />Snap to grid
          </label>}
          <label className="trace-check">
            <input type="checkbox" checked={settings.join} onChange={(event) => setPreferences({ ...preferences, join: event.target.checked })} />Join corners
          </label>
          <label className="trace-check">
            <input type="checkbox" checked={settings.illuminate} onChange={(event) => setPreferences({ ...preferences, illuminate: event.target.checked })} />Show light
          </label>
          {(tool === "wall" || tool === "terrain") && <label className="trace-check">
            <input type="checkbox" checked={settings.chain} onChange={(event) => { setPreferences({ ...preferences, chain: event.target.checked }); setAnchor(undefined); }} />Chain walls
          </label>}
        </div>
        {(tool === "door" || tool === "window" || feature && "x1" in feature && feature.kind !== "door" && feature.kind !== "window") &&
          <label className="trace-detail">Opening<select value={settings.width / cell} onChange={(event) => setPreferences({ ...preferences, opening: Number(event.target.value) })}>
            {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} {n === 1 ? "cell" : "cells"} · {Number((n * cell).toFixed(2))} px</option>)}
          </select></label>}
        <GeometryInspector scene={base} geometry={geometry} feature={feature} join={settings.join} width={settings.width}
          probe={probePoint ? probe : undefined} onProbe={(next) => { choose("select"); setProbe(next); }}
          canManageDoors={props.canManageDoors}
          onSelect={select} onChange={(next) => { if (change(next)) choose("select"); }} />
        <p>Hold Alt for a free edit. Coordinates and light ranges use map pixels.</p>
      </section>
    </div>
    <footer>
      {confirm ? <>
        <div>
          <strong role="alert">{confirm === "reload" ? "Discard the draft and load the latest map?" : "Close without saving to the table?"}</strong>
          {history.notice && <>
            <div>{history.notice}</div>
            <p id={exitWarning}>Closing may lose changes that exist only in this editor.</p>
          </>}
        </div>
        <div className="trace-actions">
          <button type="button" autoFocus className="ghost-button" onClick={() => setConfirm(undefined)}>Keep editing</button>
          {history.notice && <button type="button" className="ghost-button" aria-describedby={exitWarning}
            onClick={props.onClose}>Close without deleting</button>}
          {confirm === "discard" && (history.status === "saved" || history.status === "restored") &&
            <button type="button" className="primary-button" onClick={keepDraft}>Keep draft</button>}
          <button type="button" className="ghost-button" onClick={() => {
            if (confirm === "reload") latest(false);
            else if (history.discard()) props.onClose();
          }}>Discard changes</button>
        </div>
      </> : <>
        <div role="status">
          {error || blocked || review.message ? <p className="trace-warning">{error || blocked || review.message}</p>
            : <><strong>{count} {count === 1 ? "barrier" : "barriers"} · {doors} {doors === 1 ? "door" : "doors"} · {geometry.lights.length} {geometry.lights.length === 1 ? "light" : "lights"}</strong>
              {history.status === "idle" && <p>{review.patch ? "Save all changes as one scene edit." : "Changes stay private until saved."}</p>}</>}
          {!blocked && !error && (history.status === "restored" || history.status === "saved") &&
            <small>{history.status === "restored" ? "Draft restored from this device." : "Draft saved on this device."}</small>}
          {(history.status === "failed" || history.status === "conflict") &&
            <p className="trace-warning">No device backup for these edits. Keep this editor open until you save.</p>}
        </div>
        <div className="trace-actions">
          {stale && (!blocked && review.merged
            ? <button type="button" className="ghost-button" disabled={pending} onClick={() => latest(true)}>Review latest</button>
            : <button type="button" className="ghost-button" disabled={pending} onClick={() => setConfirm("reload")}>Load latest</button>)}
          <button type="button" className="primary-button" disabled={pending || !!blocked || !review.patch} onClick={() => void save()}>
            {pending ? "Saving…" : "Save map edits"}
          </button>
        </div>
      </>}
    </footer>
  </dialog>;
}
