import {
  ArrowLeft, ArrowRight, CloudSun, Download, Feather, FileUp, Orbit, PanelsTopLeft, PencilRuler, Redo2, Undo2, X,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { downloadBlob } from "./sheet-format.js";
import { FieldsEditor, RollsEditor, SystemEditor } from "./sheet-builder-editors.js";
import { readSheetFile } from "./sheet-builder-files.js";
import { checkSheet, type BuilderStep, type SheetDraft } from "./sheet-builder-model.js";
import { startingPoints } from "./sheet-builder-presets.js";
import { SheetBuilderPreview } from "./sheet-builder-preview.js";
import { SheetSetup, type BuilderAccess } from "./sheet-builder-setup.js";
import "./sheet-builder.css";

const pages: Record<BuilderStep, string> = {
  system: "System", fields: "Fields", rolls: "Rolls", preview: "Preview", setup: "Setup",
};
const steps = Object.keys(pages) as BuilderStep[];
const icons = { wind: CloudSun, orbit: Orbit, feather: Feather, blank: PencilRuler };

export function SheetStartingPoints({ choose, back }: { choose(draft: SheetDraft): void; back?: () => void }) {
  return <div className="sb-start">
    {back && <button type="button" className="ghost-button" onClick={back}><ArrowLeft size={15} aria-hidden="true" />Back to draft</button>}
    <h3>Design a character sheet</h3>
    <p>Choose a starting point. Set the fields, build rolls and practice with a sample character before bringing it to the table.</p>
    <div className="sb-presets">
      {startingPoints.map(({ icon, hook, draft }) => {
        const Icon = icons[icon];
        const dice = draft.rolls[0]?.dice;
        return <button type="button" key={icon} data-art={icon} onClick={() => choose(structuredClone(draft))}>
          <span className="sb-emblem"><Icon size={28} aria-hidden="true" /></span>
          <span className="sb-preset-body">
            <strong>{draft.name || "Blank sheet"}</strong>
            <span>{hook}</span>
            <small>{dice ? dice.count + "d" + dice.sides + " · " + draft.fields.length + " fields · " + draft.rolls.length + " rolls" : "Build your own"}</small>
          </span>
          <ArrowRight size={18} aria-hidden="true" />
        </button>;
      })}
    </div>
    <p>Drafts stay here while this panel is open. Download a file before leaving Plugins.</p>
  </div>;
}

interface Design {
  draft: SheetDraft;
  undo: SheetDraft[];
  redo: SheetDraft[];
  group?: string;
  revision: number;
}

interface SheetBuilderProps extends BuilderAccess { open: boolean; close(): void }

export function SheetBuilder({ open, close, ...access }: SheetBuilderProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [design, setDesign] = useState<Design>();
  const [page, setPage] = useState<BuilderStep>("system");
  const [field, setField] = useState("");
  const [roll, setRoll] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [replacement, setReplacement] = useState<SheetDraft>();
  const [pending, setPending] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const generation = useRef(0);
  const draft = design?.draft;
  const checked = useMemo(() => draft && checkSheet(draft), [draft]);
  const busy = pending || reading;
  const editing = draft && !choosing && !replacement;
  const next = steps[steps.indexOf(page) + 1];

  useLayoutEffect(() => {
    if (!open) return;
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    return () => {
      generation.current++;
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => {
    if (!open) { setReading(false); setReplacement(undefined); setChoosing(false); }
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !canvas.current) return;
    canvas.current.scrollTop = 0;
    const preview = canvas.current.querySelector(".sb-preview");
    if (preview) preview.scrollTop = 0;
    const editor = canvas.current.querySelector(".sb-editor");
    if (editor) editor.scrollTop = 0;
  }, [open, page, choosing, replacement]);

  function start(initial: SheetDraft) {
    setDesign({ draft: initial, undo: [], redo: [], revision: (design?.revision ?? 0) + 1 });
    setField("");
    setRoll("");
    setChoosing(false);
    setReplacement(undefined);
    setError("");
    setStatus("");
    setPage("system");
  }

  function choose(initial: SheetDraft) {
    if (busy) return;
    if (design) { setReplacement(initial); setError(""); }
    else start(initial);
  }

  async function read(selected: File) {
    if (busy) return;
    const ticket = ++generation.current;
    setError("");
    setReading(true);
    try {
      const loaded = await readSheetFile(selected);
      if (generation.current === ticket) choose(loaded);
    } catch (cause) {
      if (generation.current === ticket) setError(cause instanceof Error ? cause.message : "This file couldn’t be opened.");
    } finally {
      if (generation.current === ticket) setReading(false);
    }
  }

  function change(updated: SheetDraft, group?: string) {
    if (!design || busy) return;
    const undo = group && design.group === group ? design.undo : [...design.undo.slice(-24), design.draft];
    setDesign({ draft: updated, undo, redo: [], group, revision: design.revision + 1 });
    setStatus("");
  }

  function revert(direction: "undo" | "redo") {
    if (!design || busy) return;
    const restored = design[direction].at(-1);
    if (!restored) return;
    const opposite = direction === "undo" ? "redo" : "undo";
    setDesign({
      ...design, draft: restored, revision: design.revision + 1, group: undefined,
      [direction]: design[direction].slice(0, -1), [opposite]: [...design[opposite], design.draft],
    });
    setStatus(direction === "undo" ? "Change undone." : "Change restored.");
  }

  function locateProblem() {
    if (!checked || checked.ok) return;
    if (checked.step === "fields") setField(checked.key ?? "");
    if (checked.step === "rolls") setRoll(checked.key ?? "");
    setPage(checked.step);
  }

  if (!open) return null;
  return createPortal(<dialog className="sheet-builder" aria-labelledby={id} aria-modal="true" ref={dialog}
    onCancel={(event) => { event.preventDefault(); close(); }} onKeyDown={(event) => event.stopPropagation()}>
    <header className="sb-title">
      <h2 id={id}><PanelsTopLeft size={21} aria-hidden="true" />Sheet builder</h2>
      <div className="sb-inline">
        <input hidden type="file" ref={file} accept=".json,application/json" aria-label="Open sheet file" onChange={(event) => {
          const selected = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (selected) void read(selected);
        }} />
        <button type="button" className="ghost-button" aria-label="Open draft" title="Open a local sheet file"
          disabled={busy || !!replacement} onClick={() => file.current?.click()}>
          <FileUp size={16} aria-hidden="true" /><span>Open draft</span>
        </button>
        <button type="button" className="icon-button" aria-label="Close sheet builder" onClick={close}><X size={18} aria-hidden="true" /></button>
      </div>
    </header>
    {error && <div className="sb-warning" role="alert">
      <span>{error}</span><button type="button" className="icon-button" aria-label="Dismiss file error" onClick={() => setError("")}><X size={15} aria-hidden="true" /></button>
    </div>}
    {editing && <nav aria-label="Sheet design">
      {steps.map((step) => <button type="button" key={step} disabled={busy} aria-pressed={page === step}
        onClick={() => setPage(step)}>{pages[step]}</button>)}
    </nav>}
    <div className="sb-canvas" ref={canvas} data-step={editing ? page : "start"}>
      {replacement ? <div className="sb-start">
        <h3>Replace this draft?</h3>
        <p>Opening {replacement.name || "a blank sheet"} clears the current design and its local undo history.</p>
        <div className="sb-inline">
          <button className="ghost-button" type="button" onClick={() => { setReplacement(undefined); setChoosing(false); }}>Keep my draft</button>
          <button className="primary-button" type="button" onClick={() => start(replacement)}>Replace draft</button>
        </div>
      </div> : !design || !draft || !checked || choosing
        ? <SheetStartingPoints choose={choose} back={design ? () => setChoosing(false) : undefined} />
        : <>
          {page !== "preview" && <section className="sb-editor" aria-label={pages[page] + " editor"}>
            {page !== "setup" && <div className="sb-title sb-local">
              <span>Local draft</span>
              <div className="sb-inline">
                <button type="button" className="icon-button" aria-label="Undo design change" title="Undo"
                  disabled={busy || !design.undo.length} onClick={() => revert("undo")}><Undo2 size={16} aria-hidden="true" /></button>
                <button type="button" className="icon-button" aria-label="Redo design change" title="Redo"
                  disabled={busy || !design.redo.length} onClick={() => revert("redo")}><Redo2 size={16} aria-hidden="true" /></button>
                <button type="button" className="ghost-button" disabled={busy} onClick={() => setChoosing(true)}>Examples</button>
              </div>
            </div>}
            {page === "system" && <SystemEditor draft={draft} change={change} />}
            {page === "fields" && <FieldsEditor draft={draft} change={change} selected={field} select={setField} />}
            {page === "rolls" && <RollsEditor draft={draft} change={change} selected={roll} select={setRoll} />}
            {page === "setup" && (checked.ok
              ? <SheetSetup {...access} review={checked} onPending={setPending} changeVersion={(version) => change({ ...draft, version })} />
              : <div className="sb-stack"><h3>Finish the draft</h3><p>{checked.message}</p>
                <button type="button" className="ghost-button" onClick={locateProblem}>Review {pages[checked.step]}</button></div>)}
          </section>}
          <SheetBuilderPreview key={design.revision} draft={draft} />
        </>}
    </div>
    {editing && checked && <footer>
      <div className="sb-status" role="status">
        {checked.ok ? status || "Version " + draft.version + " · " + (checked.bytes / 1024).toFixed(1) + " / 64 KiB"
          : <button type="button" onClick={locateProblem}>{checked.message}</button>}
      </div>
      <button type="button" className="ghost-button" disabled={!checked.ok || busy} onClick={() => {
        if (!checked.ok) return;
        downloadBlob(draft.id + "-" + draft.version + ".sheet.json", new Blob([checked.json], { type: "application/json" }));
        setStatus("Draft prepared for download.");
      }}><Download size={16} aria-hidden="true" />Download draft</button>
      {next && <button type="button" className="primary-button" disabled={busy} onClick={() => setPage(next)}>
        {next === "preview" ? "Try sheet" : next === "setup" ? "Review setup" : pages[next]}<ArrowRight size={16} aria-hidden="true" />
      </button>}
    </footer>}
  </dialog>, document.body);
}
