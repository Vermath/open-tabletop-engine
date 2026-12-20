import type { SceneAnnotation, SceneAnnotationLayer } from "@open-tabletop/core";
import { useState } from "react";
import { defaultAnnotationLayer } from "../board-drawing.js";
import { textOnlyDrawing } from "./stroke.js";

type Fields = { label: string; groupLabel: string };
interface Props {
  sceneId: string;
  annotations: SceneAnnotation[];
  selected?: string;
  visible: Record<SceneAnnotationLayer, boolean>;
  reveal: boolean;
  save(mark: SceneAnnotation, patch: Partial<Fields>): Promise<boolean>;
}

export function editableDrawing(mark: SceneAnnotation, props: Pick<Props, "sceneId" | "visible" | "reveal">) {
  return mark.kind === "drawing" && mark.sceneId === props.sceneId && mark.points.length > 0 && !mark.expiresAt &&
    props.visible[mark.layer ?? defaultAnnotationLayer("drawing")] &&
    (mark.visibility === undefined || mark.visibility === "public" || (mark.visibility === "gm" && props.reveal));
}

function fields(mark: SceneAnnotation): Fields {
  return { label: mark.label ?? "", groupLabel: mark.groupLabel ?? mark.groupId ?? "" };
}

export function drawingChanges(mark: SceneAnnotation, next: Fields): { error?: string; patch?: Partial<Fields> } {
  const current = fields(mark);
  const label = next.label.trim();
  const groupLabel = next.groupLabel.trim().replace(/\s+/g, " ");
  const patch: Partial<Fields> = {};
  if (!label && textOnlyDrawing(mark.points)) return { error: "A text marker needs a label. To remove it, use Erase." };
  if (label !== current.label) patch.label = label;
  if (next.groupLabel !== current.groupLabel && groupLabel !== current.groupLabel) patch.groupLabel = groupLabel;
  return Object.keys(patch).length ? { patch } : {};
}

export function DrawingEditor(props: Props) {
  const [opened, setOpened] = useState(false);
  if (!props.annotations.some((mark) => editableDrawing(mark, props))) return null;
  return <details className="annotation-panel-section" onToggle={(event) => setOpened(event.currentTarget.open)}>
    <summary>Edit a drawing</summary>
    {opened && <DrawingFields marks={props.annotations.filter((mark) => editableDrawing(mark, props))}
      selected={props.selected} save={props.save} />}
  </details>;
}

function DrawingFields({ marks, selected, save }: Pick<Props, "selected" | "save"> & { marks: SceneAnnotation[] }) {
  const [id, choose] = useState(marks.find((item) => item.id === selected)?.id ?? (marks.length === 1 ? marks[0]!.id : ""));
  const [draft, edit] = useState<Fields & { revision: string }>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const mark = marks.find((item) => item.id === id);
  const revision = JSON.stringify([id, mark?.createdAt, mark?.updatedAt, mark?.visibility, mark?.label, mark?.groupId, mark?.groupLabel]);
  const stale = draft && draft.revision !== revision;
  const value = mark && !stale ? draft ?? fields(mark) : undefined;
  const { patch, error } = mark && value ? drawingChanges(mark, value) : {};

  function reset() { edit(undefined); setFailed(false); }
  async function submit() {
    if (!patch || !mark || busy || stale) return;
    setBusy(true);
    try {
      if (await save(mark, patch)) reset();
      else setFailed(true);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  }

  return <form className="drawing-edit" autoComplete="off" aria-busy={busy}
    onSubmit={(event) => { event.preventDefault(); void submit(); }}
    onKeyDown={(event) => {
      if (event.key === "Escape" && draft && !busy) { event.stopPropagation(); event.preventDefault(); reset(); }
    }}>
    <select aria-label="Drawing to edit" value={mark?.id ?? ""} disabled={busy || !!draft}
      onChange={(event) => { choose(event.target.value); reset(); }}>
      <option value="">Choose a drawing</option>
      {marks.map((item, i) => <option key={item.id} value={item.id}>
        {i + 1}. {[item.label || "Stroke", item.groupLabel ?? item.groupId, item.visibility === "gm" && "GM only"].filter(Boolean).join(" · ")}
      </option>)}
    </select>
    {mark && value && <>
      <small style={{ borderInlineStartColor: mark.color }}>{mark.visibility === "gm" ? "GM only" : "Everyone at the table"} ·
        {" "}{Math.round(mark.points[0]!.x)}, {Math.round(mark.points[0]!.y)}</small>
      <label>Label<input aria-label="Saved drawing label" maxLength={80} disabled={busy} value={value.label}
        onChange={(event) => edit({ ...value, revision, label: event.target.value })} /></label>
      <label>Group<input aria-label="Saved drawing group" placeholder="Ungrouped" maxLength={48} disabled={busy} value={value.groupLabel}
        onChange={(event) => edit({ ...value, revision, groupLabel: event.target.value })} /></label>
    </>}
    {stale && !busy ? <span role="status">Drawing changed or hidden. Cancel and review the map.</span>
      : failed ? <span role="alert">Could not save. Review the latest map and try again.</span>
      : error && <span role="status">{error}</span>}
    {draft && <div>
      <button type="submit" className="primary-button" disabled={busy || !patch}>Save drawing edits</button>
      <button type="button" className="ghost-button" disabled={busy} onClick={reset}>Cancel edits</button>
    </div>}
  </form>;
}
