import { tokenCenter, type Scene, type Token } from "@open-tabletop/core";
import { useId, useState } from "react";
import "./token-inspector.css";
import { tokenCoordinatesFromCenter } from "./board-token-geometry.js";
import { inspectorBasis, type InspectorField, type InspectorPatch, type UpdateInspector } from "./token-inspector-state.js";

const labels = { name: "Name", x: "X", y: "Y", width: "Width", height: "Height", rotation: "Rotation", elevation: "Elevation (ft)" };
export const tokenMeasurements = ["x", "y", "width", "height", "rotation", "elevation"] as const;

export function tokenSizePatch(token: Token, scene: Scene | undefined, width: number, height: number) {
  const center = tokenCenter(token);
  return { width, height, ...(scene && tokenCoordinatesFromCenter(scene, width, height, center.x, center.y)) };
}

export function tokenInputPatch(field: InspectorField, text: string, token: Token, scene?: Scene): InspectorPatch | undefined {
  const trimmed = text.trim();
  if (field === "name") {
    if (!trimmed) throw new Error("Enter a token name.");
    return trimmed === token.name ? undefined : { name: trimmed };
  }
  const value = Number(trimmed);
  if (!trimmed || !Number.isFinite(value)) throw new Error("Enter a number.");
  if (value === (token[field] ?? 0)) return;
  if (field === "width" || field === "height") {
    if (value < 1) throw new Error("Enter a size of at least 1.");
    const size = Math.round(value);
    if (size === token[field]) return;
    return tokenSizePatch(token, scene, field === "width" ? size : token.width, field === "height" ? size : token.height);
  }
  if (field === "rotation" && (value < 0 || value >= 360)) throw new Error("Use 0 to less than 360 degrees.");
  if (field === "elevation" && Math.abs(value) > 1_000_000) throw new Error("Elevation must be within one million feet of ground level.");
  return { [field]: value };
}

interface Props {
  token: Token;
  field: InspectorField;
  scene?: Scene;
  canEdit: boolean;
  update: UpdateInspector;
}

/** Untouched inputs follow the server. A live edit survives movement and
 * requires review if the field itself changes before blur. */
export function TokenInspectorField({ token, field, scene, canEdit, update }: Props) {
  const input = useId();
  const [draft, setDraft] = useState<{ text: string; basis: ReturnType<typeof inspectorBasis> }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = token[field] ?? 0;
  const basis = inspectorBasis(token, field);
  const sizing = field === "width" || field === "height";
  const conflict = draft && draft.basis !== basis;
  const latest = sizing ? `${token.width} × ${token.height} at ${token.x}, ${token.y}` : current;
  const message = conflict ? `Changed at the table. Current value is ${latest}.` : error;
  function discard() {
    setDraft(undefined);
    setError("");
  }
  async function commit(reviewed = false) {
    if (!draft || !canEdit || busy || (!reviewed && message)) return;
    try {
      const patch = tokenInputPatch(field, draft.text, token, scene);
      if (!patch) return discard();
      setBusy(true);
      if (await update(patch)) discard();
      else setError("Change not saved. Check the table and try again.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save this change.");
    } finally {
      setBusy(false);
    }
  }
  return <div className="token-input">
    <label htmlFor={input}>{labels[field]}</label>
    <input id={input} aria-label={field === "name" ? "Token inspector name" : "Token " + field}
      type={field === "name" ? "text" : "number"} step={field === "name" ? undefined : "any"}
      min={sizing ? 1 : field === "rotation" ? 0 : undefined}
      value={draft?.text ?? current} disabled={!canEdit} readOnly={busy}
      aria-invalid={!!message} aria-describedby={message ? input + "-feedback" : undefined}
      onChange={event => {
        setError("");
        const text = event.target.value;
        setDraft(text === String(current) ? undefined : { basis: draft?.basis ?? basis, text });
      }}
      onBlur={() => void commit()}
      onKeyDown={event => {
        if (!draft || busy || event.nativeEvent.isComposing) return;
        if (event.key === "Escape") { event.stopPropagation(); event.preventDefault(); discard(); }
        if (event.key === "Enter") { event.preventDefault(); void commit(); }
      }} />
    {message && <><small id={input + "-feedback"} className="creator-error" role="alert">{message}</small>
      <div className="button-row">
        <button type="button" className="ghost-button" disabled={busy} onClick={discard}>Use current</button>
        <button type="button" className="ghost-button" disabled={busy} onClick={() => void commit(true)}>Apply {labels[field]}</button>
      </div></>}
  </div>;
}
