import { useRef, useState } from "react";
import { personalLimit, type MacroEntry, type MacroFields } from "./dice-macro-state.js";
import { personalMacroBackup, readMacroBackup, reviewMacroBackup } from "./personal-macro-backup.js";
import { downloadJson, errorMessage } from "./sheet-format.js";

type Review = { current: MacroEntry[]; additions: MacroFields[]; skipped: number };
export type RestoreMacros = (reviewed: MacroEntry[], additions: MacroFields[]) => void;

export function PersonalMacroFiles({ entries, restore, done }: {
  entries: MacroEntry[];
  restore: RestoreMacros;
  done(): void;
}) {
  const personal = entries.filter((entry) => entry.scope === "device");
  const fileInput = useRef<HTMLInputElement>(null);
  const [review, setReview] = useState<Review>();
  const [reading, setReading] = useState(false);
  const [selected, setSelected] = useState<MacroFields[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const available = personalLimit - personal.length;
  const ready = selected.length > 0 && selected.length <= available;

  async function open(file: File) {
    setReview(undefined);
    setError("");
    setMessage("");
    setReading(true);
    try {
      const macros = await readMacroBackup(file);
      const additions = reviewMacroBackup(macros, personal);
      setSelected(additions.length <= available ? additions : []);
      if (additions.length) setReview({ current: personal, additions, skipped: macros.length - additions.length });
      else setMessage("All macros in this backup are already on this device.");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setReading(false); }
  }

  function finish() {
    setReview(undefined);
    setError("");
    setSelected([]);
    fileInput.current?.focus();
  }

  function add() {
    if (!review || !ready) return;
    try {
      restore(review.current, review.additions.filter((entry) => selected.includes(entry)));
      setMessage(`Added ${selected.length} personal macro${selected.length === 1 ? "" : "s"} on this device.`);
      finish();
      done();
    } catch (cause) {
      setError(cause instanceof DOMException ? "This browser could not save your macros. Check storage and try again." : errorMessage(cause));
    }
  }

  return <details className="macro-files">
    <summary>Personal macro backups</summary>
    <div className="macro-form">
      <p>Take your names, formulas and roll audiences to another browser. This file is unencrypted. Campaign macros, hotbar slots and character values stay out.</p>
      <button type="button" className="ghost-button" disabled={!personal.length}
        onClick={() => {
          try { downloadJson("personal-macros.json", personalMacroBackup(personal)); }
          catch { setError("This browser could not download your backup."); }
        }}>Save macro backup</button>
      <label>Review macro backup<input type="file" ref={fileInput} accept=".json,application/json" disabled={reading}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void open(file);
        }} /></label>
      {reading && <p role="status">Reading backup…</p>}
      {review && <>
        <p role="status">{review.additions.length} available · {available} open slots. Existing macros stay intact. Importing never rolls dice.</p>
        {review.skipped > 0 && <p>Identical macros skipped · {review.skipped}</p>}
        {review.additions.map((item, index) => <label className="macro-restore" key={index}>
          <input type="checkbox" checked={selected.includes(item)} onChange={(event) => setSelected(event.currentTarget.checked
            ? [...selected, item] : selected.filter((entry) => entry !== item))} />
          <span><strong>{item.name}</strong> · {item.visibility === "gm_only" ? "GM only" : "Public"}<code>{item.formula}</code></span>
        </label>)}
        <div className="macro-actions">
          <button type="button" className="ghost-button" onClick={finish}>Cancel import</button>
          <button type="button" className="primary-button" onClick={add} disabled={!ready}>Add selected ({selected.length})</button>
        </div>
      </>}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  </details>;
}
