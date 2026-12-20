import { ChevronLeft, ChevronRight, DoorOpen } from "lucide-react";
import { useState } from "react";
import {
  includesItem, proposalKinds, toggleGroup, type Detail, type ProposalItem, type ProposedLine, type TraceDraft,
} from "./draft.js";
import { precision, type TraceFrame } from "./frame.js";
import type { DrawingTool } from "./stage.js";

interface InspectorProps {
  frame: TraceFrame;
  draft: TraceDraft;
  items: ProposalItem[];
  selected?: ProposalItem;
  tool: DrawingTool;
  onSelect(id: string): void;
  onChange(draft: TraceDraft): void;
  onEdit(item: ProposalItem): void;
  onSplit(item: ProposedLine): void;
  onPlaceAtCenter(): void;
}

const groupNames = { wall: "Walls", door: "Door gaps", light: "Lights" };
const kindNames = { wall: "Wall", door: "Door", light: "Light" };

/** Commit an entire input as one undoable adjustment. */
function Coordinate({ label, value, min = 0, max, onChange }: {
  label: string; value: number; min?: number; max: number; onChange(value: number): void;
}) {
  const [editing, setEditing] = useState<string>();
  return <label>{label}
    <input type="number" min={min} max={max} step="any" value={editing ?? value}
      onChange={(event) => setEditing(event.currentTarget.value)}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
      onBlur={(event) => {
        setEditing(undefined);
        const next = event.currentTarget.valueAsNumber;
        if (!Number.isFinite(next)) return;
        const clamped = precision(Math.max(min, Math.min(max, next)));
        if (clamped !== value) onChange(clamped);
      }} />
  </label>;
}

function FeatureEditor({ frame, draft, selected: item, onEdit, onSplit }: InspectorProps & { selected: ProposalItem }) {
  const included = includesItem(draft, item);
  return <>
    <label className="trace-check">
      <input type="checkbox" checked={included} onChange={() => onEdit({ ...item, include: !included })} />
      Include this feature
    </label>
    {item.kind === "light" ? (
      <div className="trace-numbers">
        <Coordinate label="Light X" value={item.x} max={frame.width} onChange={(x) => onEdit({ ...item, x, include: true })} />
        <Coordinate label="Light Y" value={item.y} max={frame.height} onChange={(y) => onEdit({ ...item, y, include: true })} />
        <Coordinate label="Radius" value={item.radius} min={1} max={10_000} onChange={(radius) => onEdit({ ...item, radius, include: true })} />
        <label>Color<input type="color" value={item.color} onChange={(e) => onEdit({ ...item, color: e.target.value, include: true })} /></label>
      </div>
    ) : <>
      <div className="trace-numbers">
        <Coordinate label="Start X" value={item.x1} max={frame.width} onChange={(x1) => onEdit({ ...item, x1, include: true })} />
        <Coordinate label="Start Y" value={item.y1} max={frame.height} onChange={(y1) => onEdit({ ...item, y1, include: true })} />
        <Coordinate label="End X" value={item.x2} max={frame.width} onChange={(x2) => onEdit({ ...item, x2, include: true })} />
        <Coordinate label="End Y" value={item.y2} max={frame.height} onChange={(y2) => onEdit({ ...item, y2, include: true })} />
      </div>
      {item.kind === "door" && <label className="trace-check">
        <input type="checkbox" checked={item.open} onChange={() => onEdit({ ...item, open: !item.open, include: true })} />
        Door starts open
      </label>}
      <div className="trace-actions">
        <button type="button" className="ghost-button" onClick={() => onEdit({
          ...item, include: true, kind: item.kind === "door" ? "wall" : "door", open: item.kind === "wall",
        })}>{item.kind === "door" ? "Make wall" : "Make door"}</button>
        {item.kind === "wall" && Math.hypot(item.x2 - item.x1, item.y2 - item.y1) >= 3 &&
          <button type="button" className="ghost-button" title="Split this wall around an open door" onClick={() => onSplit(item)}>
            <DoorOpen size={15} aria-hidden="true" /> Insert door
          </button>}
      </div>
    </>}
  </>;
}

export function TraceInspector(props: InspectorProps) {
  const { draft, items, selected, onChange, onSelect, tool, onPlaceAtCenter } = props;
  const index = selected ? items.indexOf(selected) : -1;
  const step = (delta: number) => onSelect(items[(index + delta + items.length) % items.length]!.id);
  return <aside className="trace-inspector" aria-label="Review trace">
    <label className="trace-detail">Detail
      <select aria-label="Trace detail" value={draft.detail} onChange={(e) => onChange({ ...draft, detail: e.target.value as Detail })}>
        <option value="strong">Strong lines and glows</option>
        <option value="balanced">Balanced</option>
        <option value="fine">Fine detail</option>
      </select>
    </label>
    <div className="trace-groups" role="group" aria-label="Include by type">
      {proposalKinds.map((kind) => {
        const group = items.filter((item) => item.kind === kind);
        const count = group.filter((item) => includesItem(draft, item)).length;
        const all = count > 0 && count === group.length;
        return <label key={kind} className="trace-check" data-kind={kind}>
          <input type="checkbox" disabled={!group.length} checked={all} aria-label={groupNames[kind]}
            ref={(element) => { if (element) element.indeterminate = !!count && !all; }}
            onChange={() => onChange(toggleGroup(draft, kind, !all))} />
          {groupNames[kind]}<span>{count} of {group.length}</span>
        </label>;
      })}
    </div>
    <p>{!items.length ? "No matches at this detail. Try Fine or draw a feature."
      : "Check for missed passages. Suggested gaps become open doors only if included."}</p>
    {tool !== "select" ? <button type="button" className="ghost-button" onClick={onPlaceAtCenter}>Place {tool} at center</button>
      : selected && <div className="trace-focus">
        <div className="trace-switcher">
          <button type="button" className="icon-button" aria-label="Previous feature" disabled={items.length < 2} onClick={() => step(-1)}><ChevronLeft size={16} /></button>
          <select aria-label="Selected feature" value={selected.id} onChange={(e) => onSelect(e.target.value)}>
            {items.map((item, i) => <option key={item.id} value={item.id}>{i + 1}. {kindNames[item.kind]}{includesItem(draft, item) ? "" : " · skipped"}</option>)}
          </select>
          <button type="button" className="icon-button" aria-label="Next feature" disabled={items.length < 2} onClick={() => step(1)}><ChevronRight size={16} /></button>
        </div>
        <FeatureEditor {...props} key={selected.id} selected={selected} />
      </div>}
    {draft.existing > 0 && <p>{draft.existing} matches skipped near existing features.</p>}
  </aside>;
}
