import { maxSketchPoints, sketchDurationSeconds, type Scene, type Token, type VisionPoint } from "@open-tabletop/core";
import { Grid2X2, MoveVertical, Send, Undo2, X } from "lucide-react";
import { lazy, useImperativeHandle, useMemo, useState, useSyncExternalStore, type Ref } from "react";
import { createPortal } from "react-dom";
import type { CampaignMemberInfo } from "../api.js";
import { DeferredPanel } from "../deferred-panels.js";
import { useDevicePreference } from "../device-preference.js";
import { devicePreferenceKeyForSeat } from "../table-seat.js";
import { rangePieces, startingPair } from "./range.js";
import { annotationColor, type BoardStroke } from "../board-drawing.js";
import type { createPointerFrame } from "../board-pointer-frame.js";
import type { TableSignals } from "../table-signals.js";
import { TerrainRuler } from "../terrain/canvas.js";
import { emptyRoute, keyRoute, measuredRoute, placedPoints, placeRoute, undoRoute, type Route } from "./route.js";
import "./waypoints.css";

export interface RulerActions {
  release(points: VisionPoint[], shift: boolean): void;
  key(key: string, delta: VisionPoint | undefined, shift: boolean): boolean;
}

interface RulerProps {
  ref: Ref<RulerActions>;
  seat?: CampaignMemberInfo;
  tokens?: Token[];
  selected?: string;
  board: HTMLElement;
  scene: Scene;
  origin: VisionPoint;
  pixel: number;
  pointer: ReturnType<typeof createPointerFrame<BoardStroke | null>>;
  announce(message: string): void;
  table?: TableSignals;
}

const ink = annotationColor("ruler");
const HeightRuler = lazy(() => import("./height.js"));
const preferences = { snap: false, compare: false };
export function validRulerPreferences(value: unknown): value is typeof preferences {
  if (!value || typeof value !== "object") return false;
  const { snap, compare } = value as typeof preferences;
  return typeof snap === "boolean" && typeof compare === "boolean" && Object.keys(value).length === 2;
}

/** Only the SVG subscribes to pointer motion. All pinned legs are measured
 * once until one of them, the grid, or the terrain changes. */
function RulerPicture({ scene, pixel, pointer, route }: Pick<RulerProps, "scene" | "pixel" | "pointer"> & { route: Route }) {
  const draft = useSyncExternalStore(pointer.subscribe, pointer.snapshot, pointer.snapshot);
  const stroke = draft && "kind" in draft && draft.kind === "ruler" ? draft.points : undefined;
  const measure = useMemo(() => measuredRoute(scene, route), [scene, route]);
  const { points, label } = measure(stroke);
  const cursor = !stroke && route.cursor;
  const mode = stroke ? "" : route.complete ? "keyboard-preview complete" : cursor ? "keyboard-preview" : "";
  return <>
    {points.length > 0 && <svg className={"annotation-layer draft " + mode} aria-hidden="true" viewBox={`0 0 ${scene.width} ${scene.height}`}>
      <g className="scene-annotation ruler" data-waypoints={points.length} style={{ color: ink }}>
        <TerrainRuler scene={scene} points={points} pixel={pixel} label={label} />
      </g>
    </svg>}
    {cursor && <span className="keyboard-board-cursor" aria-hidden="true"
      style={{ left: cursor.x * 100 / scene.width + "%", top: cursor.y * 100 / scene.height + "%" }} />}
  </>;
}

function ShareRoute({ table, points, scene, announce }: Required<Pick<RulerProps, "table" | "scene" | "announce">> & { points: VisionPoint[] }) {
  const { connected, muted } = useSyncExternalStore(table.observe, table.state, table.state);
  const reason = !connected ? "Reconnect to share" : muted ? "Unmute party sketches to share" : points.length < 2 ? "Pin another point to share" : "";
  const label = "Share route for " + sketchDurationSeconds + " seconds";
  return <button className="ghost-button ruler-share" type="button" aria-label={label} aria-description={reason || undefined}
    title={reason || label} disabled={!!reason}
    onClick={() => {
      if (table.send({ kind: "sketch", sceneId: scene.id, points, color: ink })) announce("Route submitted for viewers who can see the full path.");
    }}>
    <Send size={16} aria-hidden="true" /><span>Share {sketchDurationSeconds}s</span>
  </button>;
}

/** This component exists only for the active ruler. The board keeps
 * pointer capture and pinch cancellation, including during a pinned leg. */
export function WaypointRuler(props: RulerProps) {
  const { seat, scene, tokens, selected, board, announce } = props;
  const key = seat?.campaignId === scene.campaignId && seat.permissions.includes("scene.read") ?
    devicePreferenceKeyForSeat("ruler", seat) : undefined;
  const [options, setOptions] = useDevicePreference(key, preferences, validRulerPreferences);
  const pieces = useMemo(() => rangePieces(scene.id, tokens ?? []), [scene.id, tokens]);
  const available = startingPair(pieces, selected);
  // Do not interrupt a pinned route if a flying token comes into view.
  const [comparison, setComparison] = useState(() => options.compare ? available : undefined);
  function switchMode(compare: boolean) {
    setComparison(compare ? available : undefined);
    setOptions({ ...options, compare });
    board.focus({ preventScroll: true });
    announce(compare ? "Token range. Arrows change the target, Shift arrows change the origin, Enter swaps them. Escape returns to the flat ruler." : "Flat ruler");
  }
  if (options.compare && comparison && tokens) return <DeferredPanel label="token range">
    <HeightRuler ref={props.ref} board={board} pixel={props.pixel} scene={scene} pieces={pieces} start={comparison}
      close={() => switchMode(false)} announce={announce} />
  </DeferredPanel>;
  return <FlatRuler {...props} snap={options.snap} onSnap={(snap) => setOptions({ compare: false, snap })}
    onCompare={available ? () => switchMode(true) : undefined} />;
}

function FlatRuler({ ref, board, scene, pointer, pixel, origin, announce, table, snap, onSnap, onCompare }: RulerProps & {
  snap: boolean; onSnap(value: boolean): void; onCompare?(): void;
}) {
  const [rawRoute, set] = useState(emptyRoute);
  const snapped = snap && scene.gridType !== "gridless";
  const route = rawRoute.snap === snapped ? rawRoute : { ...rawRoute, snap: snapped };
  const points = placedPoints(scene, route);
  const full = route.pins.length >= maxSketchPoints;
  const focus = () => board.focus({ preventScroll: true });

  function update(next: Route) {
    set(next);
    const { points, label } = measuredRoute(scene, next)();
    if (!points.length) announce(next.cursor ? `Board cursor ${next.cursor.x}, ${next.cursor.y}` : "Ruler cleared");
    else if (next.complete) announce(label + " measurement complete. Enter starts another. Escape clears.");
    else if (next.pins.length >= maxSketchPoints) announce(label + ". Route full. Undo a point or clear the route.");
    else if (points.length === 1) announce("Ruler started. Tap the next turn or use arrows. Shift Enter pins a turn. Enter finishes.");
    else announce(label + ". " + points.length + " points. Backspace removes a waypoint.");
  }

  useImperativeHandle(ref, () => ({
    release(path, shift) {
      const next = placeRoute(route, path, shift, pixel);
      if (next !== route) update(next);
    },
    key(key, delta, shift) {
      if (key === "Escape" && (pointer.snapshot() || route.pins.length || route.cursor)) {
        pointer.update(null);
        update(emptyRoute);
      } else if (key === "Backspace" || key === "Delete") {
        if (route.pins.length) update(undoRoute(route));
      } else if (delta || key === "Enter" || key === " ") update(keyRoute(scene, route, origin, delta, shift));
      else return false;
      return true;
    }
  }));

  return <>
    {createPortal(<RulerPicture scene={scene} pixel={pixel} pointer={pointer} route={route} />, board)}
    {!points.length && onCompare && <div className="ruler-waypoints">
      <button type="button" className="ghost-button height-start" onClick={onCompare}
        title="Measure between visible tokens, including their elevation">
        <MoveVertical size={16} aria-hidden="true" />{scene.gridType === "gridless" ? "Token heights" : "3D range"}
      </button>
    </div>}
    {!!points.length && <div className="ruler-waypoints" role="group" aria-label="Ruler waypoints"
      onKeyDown={(event) => {
        if (!["Backspace", "Delete", "Escape"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        update(event.key === "Escape" ? emptyRoute : undoRoute(route));
        focus();
      }}>
      <strong>{full ? "Route full" : points.length === 1 ? "Tap next point" : points.length + " points"}</strong>
      {scene.gridType !== "gridless" && <button type="button" aria-label="Snap route to grid" title="Snap route to grid"
        className="ghost-button" aria-pressed={route.snap} onClick={() => { onSnap(!route.snap); update({ ...route, snap: !route.snap }); focus(); }}>
        <Grid2X2 size={16} aria-hidden="true" /><span>Snap</span>
      </button>}
      <button type="button" className="ghost-button" aria-label="Undo waypoint" title="Undo waypoint (Backspace)"
        onClick={() => { update(undoRoute(route)); focus(); }}><Undo2 size={16} aria-hidden="true" /><span>Undo</span></button>
      {table && <ShareRoute scene={scene} points={points} table={table} announce={announce} />}
      <button type="button" className="ghost-button" aria-label="Clear route" title="Clear route (Escape)"
        onClick={() => { update(emptyRoute); focus(); }}><X size={16} aria-hidden="true" /></button>
    </div>}
  </>;
}
