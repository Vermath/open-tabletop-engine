import { sketchDurationSeconds } from "@open-tabletop/core";
import { ArrowUpRight, Circle, Eraser, PenLine, Route, Square, Type } from "lucide-react";
import { useSyncExternalStore, type CSSProperties } from "react";
import type { TableSignals } from "../table-signals.js";
import type { useTerrainBrush } from "../terrain/brush.js";
import type { DrawingShape, DrawingStyle } from "./stroke.js";
import "./sketch.css";

const tools = {
  ink: [PenLine, "Ink", "Draw a freehand line."],
  arrow: [ArrowUpRight, "Arrow", "Drag from the start toward a target."],
  route: [Route, "Route", "Trace a path. Small wobbles smooth out and an arrow marks the end."],
  ring: [Circle, "Ring", "Start at the centre and drag out to set the radius."],
  box: [Square, "Box", "Drag between opposite corners."],
  label: [Type, "Label", "Type a label and tap the map to place it."],
  eraser: [Eraser, "Erase", "Press a saved stroke to preview. Release to erase it. Release away from the line to cancel."],
} as const;

// Explicit hex colours travel with the mark across different table themes.
const swatches = {
  Amber: "#facc15", Coral: "#fb7185", Orange: "#f97316", Mint: "#34d399",
  Sky: "#38bdf8", Violet: "#a78bfa", White: "#ffffff",
};

function PartyInstructions({ table }: { table: TableSignals }) {
  const { connected, muted } = useSyncExternalStore(table.observe, table.state, table.state);
  if (muted) return <button type="button" className="ghost-button" onClick={() => table.mute(false)}>Unmute sketches, reactions and effects</button>;
  return <p>{connected
    ? "Only viewers who can see the whole stroke receive it. It clears after " + sketchDurationSeconds + " seconds."
    : "Reconnect to share a sketch."}</p>;
}

export function DrawingPalette({ style, table, canSave, grid, onChange, terrain }: {
  style: DrawingStyle;
  table?: TableSignals;
  canSave: boolean;
  terrain?: ReturnType<typeof useTerrainBrush>;
  grid: boolean;
  onChange(changes: Partial<DrawingStyle>): void;
}) {
  const { shape, color, snap, label, temporary } = style;
  const erase = shape === "eraser";
  return <div className="sketch-palette">
    {canSave && (table || terrain) && <div className="sketch-scope" role="group" aria-label="Drawing mode">
      <button type="button" className="ghost-button" aria-pressed={!temporary && !terrain?.active}
        onClick={() => { terrain?.close(); onChange({ temporary: false }); }}>Save to map</button>
      {table && <button type="button" className="ghost-button" aria-pressed={temporary && !terrain?.active}
        onClick={() => { terrain?.close(); onChange({ temporary: true, shape: erase || shape === "label" ? "arrow" : shape }); }}>
        Party · {sketchDurationSeconds}s
      </button>}
      {terrain && <button type="button" className="ghost-button" aria-pressed={!!terrain.active}
        onClick={() => { if (!terrain.active) terrain.open(); }}>Terrain</button>}
    </div>}
    {terrain?.active ? terrain.panel : <>
    <div className="sketch-tools" role="group" aria-label="Drawing tools">
      {(Object.keys(tools) as DrawingShape[]).map((name) => {
        if (temporary && (name === "label" || name === "eraser")) return null;
        const [Icon, title, help] = tools[name];
        return <button key={name} type="button" className="ghost-button" aria-pressed={shape === name}
          title={help} onClick={() => onChange({ shape: name })}>
          <Icon size={16} aria-hidden="true" />{title}
        </button>;
      })}
    </div>
    {!erase && <>
      <div className="sketch-swatches" role="group" aria-label="Ink color">
        {Object.entries(swatches).map(([name, value]) => (
          <button key={name} type="button" aria-label={name + " ink"} title={name} style={{ "--swatch": value } as CSSProperties}
            aria-pressed={color === value} onClick={() => onChange({ color: value })} />
        ))}
        <input type="color" aria-label={temporary ? "Custom ink color" : "Annotation group color"} title="Custom colour"
          value={color} onChange={(event) => onChange({ color: event.target.value })} />
      </div>
      {!temporary && <label>Label<input type="text" aria-label="Map label" maxLength={60} value={label}
        placeholder={shape === "label" ? "Label text" : "Optional"} onChange={(e) => onChange({ label: e.target.value })} /></label>}
      {grid && <label><input type="checkbox" checked={snap} onChange={(e) => onChange({ snap: e.target.checked })}/> Snap to grid</label>}
    </>}
    <p>{tools[shape][2]}</p>
    {temporary && table && <PartyInstructions table={table} />}
    </>}
  </div>;
}
