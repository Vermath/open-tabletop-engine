import {
  ArrowLeft, ArrowRight, CloudSun, Download, Feather, FileUp, Orbit, PanelsTopLeft, PencilRuler, Redo2, Undo2, X,
} from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { builderDraftKey } from "./builder-device-draft.js";
import { downloadBlob } from "./sheet-format.js";
import { FieldsEditor, RollsEditor, SystemEditor } from "./sheet-builder-editors.js";
import { readSheetFile, recoverableSheet } from "./sheet-builder-files.js";
import { checkSheet, type BuilderStep, type SheetDraft } from "./sheet-builder-model.js";
import { startingPoints } from "./sheet-builder-presets.js";
import { SheetBuilderPreview } from "./sheet-builder-preview.js";
import { SheetSetup, type BuilderAccess } from "./sheet-builder-setup.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";
import { useDraftDiscard } from "./editor-draft-discard.js";
import "./sheet-builder.css";

const pages: Record<BuilderStep, string> = {
  system: "System", fields: "Fields", rolls: "Rolls", preview: "Preview", setup: "Setup",
};
const steps = Object.keys(pages) as BuilderStep[];
const icons = { wind: CloudSun, orbit: Orbit, feather: Feather, blank: PencilRuler };

export function SheetStartingPoints({ choose, back, autosave }: { choose(draft: SheetDraft): void; back?: () => void; autosave?: boolean }) {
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
    <p>{autosave
      ? "Designs started here autosave on this device. Opened files stay in memory. Download a copy to take it with you."
      : "Download a file before leaving Plugins. This editor keeps changes in memory."}</p>
  </div>;
}

interface Source {
  draft: SheetDraft;
  fromFile: boolean;
}

interface Design extends Source {
  undo: SheetDraft[];
  redo: SheetDraft[];
  group?: string;
  revision: number;
}

interface SheetBuilderProps extends BuilderAccess { open: boolean; close(): void }

export function SheetBuilder(props: SheetBuilderProps) {
  const { seat, campaign, currentUserId } = props.context;
  const draftKey = builderDraftKey({
    kind: "sheet-builder", seat, campaignId: campaign.id, userId: currentUserId, canManage: props.canManage,
  });
  return <SheetEditor key={draftKey ?? JSON.stringify([campaign.id, currentUserId])} {...props} draftKey={draftKey} />;
}

function SheetEditor({ open, close, draftKey, ...access }: SheetBuilderProps & { draftKey?: string }) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [stored, setStored, device] = useDeviceDraft<SheetDraft | undefined>(draftKey, undefined, recoverableSheet);
  const [design, setDesign] = useState<Design | undefined>(() => stored
    ? { draft: stored, fromFile: false, undo: [], redo: [], revision: 1 } : undefined);
  const [page, setPage] = useState<BuilderStep>("system");
  const [field, setField] = useState("");
  const [roll, setRoll] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [replacement, setReplacement] = useState<Source | "discard">();
  const [pending, setPending] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const generation = useRef(0);
  const draft = design?.draft;
  const removal = useDraftDiscard(device, draft, undefined);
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

  function update(next: Design) {
    setDesign(next);
    if (draftKey && !next.fromFile && recoverableSheet(next.draft)) setStored(next.draft);
  }

  function start(initial: Source) {
    update({ ...initial, undo: [], redo: [], revision: (design?.revision ?? 0) + 1 });
    setField("");
    setRoll("");
    setChoosing(false);
    setReplacement(undefined);
    setError("");
    setStatus("");
    setPage("system");
  }

  function choose(draft: SheetDraft, fromFile = false) {
    if (busy) return;
    const initial = { draft, fromFile };
    if (design) { setReplacement(initial); setError(""); }
    else start(initial);
  }

  function discard() {
    if (busy || !design) return;
    if (design.fromFile && stored) return start({ draft: stored, fromFile: false });
    if (!design.fromFile && !removal.discard()) return;
    setDesign(undefined);
    setReplacement(undefined);
    setChoosing(false);
    setError("");
  }

  async function read(selected: File) {
    if (busy) return;
    const ticket = ++generation.current;
    setError("");
    setReading(true);
    try {
      const loaded = await readSheetFile(selected);
      if (generation.current === ticket) choose(loaded, true);
    } catch (cause) {
      if (generation.current === ticket) setError(cause instanceof Error ? cause.message : "This file couldn’t be opened.");
    } finally {
      if (generation.current === ticket) setReading(false);
    }
  }

  function change(updated: SheetDraft, group?: string) {
    if (!design || busy) return;
    const undo = group && design.group === group ? design.undo : [...design.undo.slice(-24), design.draft];
    update({ ...design, draft: updated, undo, redo: [], group, revision: design.revision + 1 });
    setStatus("");
  }

  function revert(direction: "undo" | "redo") {
    if (!design || busy) return;
    const restored = design[direction].at(-1);
    if (!restored) return;
    const opposite = direction === "undo" ? "redo" : "undo";
    update({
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
        <h3>{replacement === "discard" ? "Discard this draft?" : "Replace this draft?"}</h3>
        {replacement === "discard"
          ? <p>{design?.fromFile ? "Close this file and lose its changes. Any separate device draft stays here."
            : "Remove this design and its undo history. Registered versions and live characters are unaffected."}</p>
          : <p>Opening {replacement.draft.name || "a blank sheet"} clears the active design and undo history.
            {replacement.fromFile ? " File changes stay in memory. Any device draft is kept separately."
              : stored && " This replaces your device draft."}</p>}
        {replacement === "discard" && !design?.fromFile && removal.notice}
        <div className="sb-inline">
          <button className="ghost-button" type="button" onClick={() => { setReplacement(undefined); setChoosing(false); }}>Keep my draft</button>
          {replacement === "discard"
            ? <button className="danger-button" type="button" onClick={discard}>Confirm discard</button>
            : <button className="primary-button" type="button" onClick={() => start(replacement)}>Replace draft</button>}
        </div>
      </div> : !design || !draft || !checked || choosing
        ? <>
          {!design && (device.status === "failed" || device.status === "conflict") &&
            <small role="alert">Device storage is unavailable or changed. Check device storage before leaving.</small>}
          <SheetStartingPoints choose={choose} back={design ? () => setChoosing(false) : undefined} autosave={!!draftKey} />
        </>
        : <>
          {page !== "preview" && <section className="sb-editor" aria-label={pages[page] + " editor"}>
            {page !== "setup" && <div className="sb-title sb-local">
              {design.fromFile ? <small>Opened file · Download changes before leaving.</small>
                : !draftKey ? <small>In memory · Download before leaving.</small>
                  : stored !== draft ? <small role="status">Autosave paused. Use whole numbers and text without links, up to 64 KiB.</small>
                    : <DeviceDraftNotice status={device.status} />}
              <div className="sb-inline">
                <button type="button" className="icon-button" aria-label="Undo design change" title="Undo"
                  disabled={busy || !design.undo.length} onClick={() => revert("undo")}><Undo2 size={16} aria-hidden="true" /></button>
                <button type="button" className="icon-button" aria-label="Redo design change" title="Redo"
                  disabled={busy || !design.redo.length} onClick={() => revert("redo")}><Redo2 size={16} aria-hidden="true" /></button>
                <button type="button" className="ghost-button" disabled={busy} onClick={() => setChoosing(true)}>Examples</button>
              </div>
            </div>}
            {page === "system" && <>
              <SystemEditor draft={draft} change={change} />
              <button type="button" className="ghost-button small" disabled={busy} onClick={() => setReplacement("discard")}>
                {design.fromFile ? "Close opened file" : "Discard draft"}
              </button>
            </>}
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
