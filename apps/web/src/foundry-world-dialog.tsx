import {
  existingFoundryNames, type FoundryDraft
} from "@open-tabletop/core";
import { AlertTriangle, BookOpen, Dices, Download, FileJson, Image, Map as MapIcon, Package, Search, Upload, User, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Snapshot } from "./api.js";
import type { ContentImportDraftEntity, ContentImportPreviewSource } from "./content-import-data.js";
import { documentLabels, FoundryRecordInspector } from "./foundry-world-inspector.js";
import {
  emptyFoundryEdits, foundryDraftName, foundryPreviewRequest, foundrySummary, inspectFoundrySelection, reviewFoundryWorld,
  uniqueFoundryNames, type FoundryCandidate
} from "./foundry-world-review.js";
import { availableWorldArt, defaultWorldChoices, readFoundryFiles, type WorldSource } from "./foundry-world-source.js";
import { counted } from "./foundry-world-status.js";
import { errorMessage } from "./sheet-format.js";
import "./foundry-world.css";

export type FoundryImportContext = {
  campaignId: string;
  snapshot: Pick<Snapshot, "campaigns" | "scenes" | "actors" | "items" | "journals" | "rollableTables" | "assets">;
};
type Props = FoundryImportContext & {
  preview(entities: ContentImportDraftEntity[], source: ContentImportPreviewSource): Promise<void>;
  close(submitted?: string): void;
};

const icons = { actor: User, item: Package, scene: MapIcon, journal: BookOpen, rollable_table: Dices };
type Screen = "documents" | "media" | "notes";

function report(row: FoundryCandidate) {
  return {
    name: row.name, kind: row.kind, source: row.origin, error: row.error,
    warnings: [...row.notes.warnings], omittedFields: [...row.notes.unsupported].sort()
  };
}

function saveReport(source: WorldSource, rows: FoundryCandidate[]) {
  const data = JSON.stringify({ files: source.files, skipped: source.ignored, documents: rows.map(report) }, null, 2);
  const href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = href;
  link.download = "foundry-import-review.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export default function FoundryWorldDialog({ campaignId, snapshot, preview, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | undefined>(undefined);
  const [source, setSource] = useState<WorldSource>();
  const [batchName, setBatchName] = useState("");
  const [busy, setBusy] = useState<"reading" | "preview">();
  const [error, setError] = useState("");
  const [edits, setEdits] = useState(emptyFoundryEdits);
  const [choices, setChoices] = useState(defaultWorldChoices);
  const [current, setCurrent] = useState(0);
  const [screen, setScreen] = useState<Screen>("documents");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FoundryDraft["kind"] | "">("");
  const campaign = snapshot.campaigns.find((item) => item.id === campaignId);
  const existing = useMemo(() => existingFoundryNames(snapshot, campaignId),
    [campaignId, snapshot.scenes, snapshot.actors, snapshot.items, snapshot.journals, snapshot.rollableTables]);
  const assets = useMemo(() => availableWorldArt(snapshot.assets, campaignId), [snapshot.assets, campaignId]);
  const { rows, media } = useMemo(() => source ? reviewFoundryWorld(source, assets, choices) : { rows: [], media: [] }, [source, assets, choices]);
  const { selected, conflicts, unlinked, limit } = useMemo(() =>
    inspectFoundrySelection(rows, edits, existing, campaign?.defaultSystemId ?? ""), [rows, edits, existing, campaign?.defaultSystemId]);
  const visible = rows.filter((row) => (!filter || filter === row.kind) && foundryDraftName(row, edits).toLowerCase().includes(search.trim().toLowerCase()));
  const focused = rows[current];
  const missing = media.filter((entry) => !entry.assetId).length;
  const flagged = rows.filter((row) => row.error || row.notes.warnings.size || row.notes.unsupported.size);
  const canPreview = campaign && selected.length && batchName.trim() && !conflicts.size && !limit && !busy;

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { request.current?.abort(); element?.close(); };
  }, []);

  function cancel() {
    if (busy === "preview") return;
    request.current?.abort();
    close();
  }

  async function read(files: File[]) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy("reading");
    setError("");
    try {
      const next = await readFoundryFiles(files, controller.signal);
      if (controller.signal.aborted) return;
      setSource(next);
      const base = next.files[0]!.replace(/\.[^.]+$/, "").trim() || "World";
      setBatchName(files.length === 1 ? base.slice(0, 160) : `Foundry export · ${files.length} files`);
      setChoices(defaultWorldChoices);
      setEdits(emptyFoundryEdits);
      setFilter("");
      setSearch("");
      setCurrent(0);
      setScreen("documents");
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause));
    } finally {
      request.current = undefined;
      setBusy(undefined);
    }
  }

  async function submit() {
    if (!canPreview || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy("preview");
    setError("");
    try {
      const request = foundryPreviewRequest(selected, batchName);
      await preview(request.entities, request.source);
      if (!controller.signal.aborted) close(batchName.trim());
    } catch (cause) {
      if (!controller.signal.aborted) setError(errorMessage(cause));
    } finally {
      request.current = undefined;
      setBusy(undefined);
    }
  }

  function include(indices: Iterable<number>, add: boolean) {
    const omitted = new Set(edits.omitted);
    for (const index of indices) {
      if (add) omitted.delete(index);
      else omitted.add(index);
    }
    setEdits({ ...edits, omitted });
  }

  const picker = <label className={source ? "ghost-button foundry-picker" : "foundry-drop foundry-picker"}>
    <input type="file" multiple accept=".json,.ndjson,.jsonl,.db" aria-label="Foundry document files" disabled={Boolean(busy)}
      onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        if (files.length) void read(files);
      }} />
    <Upload size={source ? 15 : 24} aria-hidden="true" />
    {source ? "Replace files" : <>
      <strong>Choose or drop local exports</strong>
      <span>JSON, NDJSON, JSONL or a legacy text .db file</span>
      <small>Up to 30 files · 8 MiB combined</small>
    </>}
  </label>;

  return <dialog ref={dialog} className="foundry-dialog" data-review={Boolean(source)} aria-label="Import Foundry documents" aria-modal="true"
    onCancel={(event) => { event.preventDefault(); cancel(); }}
    onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
    onDrop={(event) => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      event.stopPropagation();
      void read(Array.from(event.dataTransfer.files));
    }}>
    <header className="foundry-header">
      <div>
        <h2>Import Foundry documents</h2>
        <p>Local review · {campaign?.name}</p>
      </div>
      {source && picker}
      <button type="button" className="icon-button" aria-label="Close document import" onClick={cancel} disabled={busy === "preview"}><X size={18} /></button>
    </header>
    {!source ? <div className="foundry-start">
      {picker}
      <p>Choose a world, Adventure or individual documents you have permission to use. Review scenes, actors, items, journals and tables here before sending selected records to your campaign.</p>
      <p>Scripts, macros and user accounts are excluded. Link art from campaign assets. The importer never follows external links.</p>
    </div> : <fieldset className="foundry-work" disabled={Boolean(busy)}>
      <legend className="sr-only">Review records</legend>
      <div className="foundry-settings-bar">
        <label className="foundry-field"><span>Batch name</span>
          <input value={batchName} maxLength={160} onChange={(event) => setBatchName(event.target.value)} required />
        </label>
        <nav aria-label="Document review">
          <button type="button" aria-pressed={screen === "documents"} onClick={() => setScreen("documents")}><FileJson size={15} />Documents {rows.length}</button>
          <button type="button" aria-pressed={screen === "media"} onClick={() => setScreen("media")}><Image size={15} />Artwork {media.length}</button>
          <button type="button" aria-pressed={screen === "notes"} onClick={() => setScreen("notes")}><AlertTriangle size={15} />Notes {flagged.length + source.ignored.length}</button>
        </nav>
      </div>
      {screen === "documents" ? <div className="foundry-split">
        <section className="foundry-list-pane" aria-label="Choose records">
          <div className="foundry-filters">
            <label><Search size={15} aria-hidden="true" />
              <input type="search" value={search} placeholder="Find a document" aria-label="Find a document" onChange={(event) => setSearch(event.target.value)} />
            </label>
            <select aria-label="Filter document type" value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
              <option value="">All types</option>
              {Object.entries(documentLabels).map(([kind, label]) => <option value={kind} key={kind}>{label}</option>)}
            </select>
          </div>
          <div className="foundry-line foundry-list-actions">
            <button type="button" className="ghost-button" onClick={() => include(visible.map((row) => row.index), true)}>Select visible</button>
            <button type="button" className="ghost-button" onClick={() => include(visible.map((row) => row.index), false)}>Clear visible</button>
            {conflicts.size > 0 && <>
              <button type="button" className="ghost-button" onClick={() => setEdits(uniqueFoundryNames(rows, edits, existing))}>Rename duplicates</button>
              <button type="button" className="ghost-button" onClick={() => include(conflicts.keys(), false)}>Skip conflicts</button>
            </>}
          </div>
          <div className="foundry-rows">
            {!visible.length && <p>No matching documents.</p>}
            {visible.map((row) => {
              const Icon = icons[row.kind];
              const issue = conflicts.get(row.index) ?? row.error;
              return <div className="foundry-row" key={row.index} data-current={row.index === current}>
                <input type="checkbox" aria-label={"Include document " + row.name} checked={Boolean(row.document) && !edits.omitted.has(row.index)}
                  disabled={!row.document} onChange={(event) => include([row.index], event.target.checked)} />
                <button type="button" aria-pressed={row.index === current} onClick={() => setCurrent(row.index)}>
                  <Icon size={17} aria-hidden="true" />
                  <span><strong>{foundryDraftName(row, edits) || "Untitled"}</strong>
                    <small className={issue ? "foundry-issue" : ""}>{issue || (row.document && foundrySummary(row.document))}</small>
                  </span>
                </button>
              </div>;
            })}
          </div>
          {campaign?.defaultSystemId === "dnd-5e-srd" && rows.some((row) => row.kind === "actor" || row.kind === "item") &&
            <label className="foundry-check"><input type="checkbox" checked={edits.matchSrd}
              onChange={(event) => setEdits({ ...edits, matchSrd: event.target.checked })} /> Match item names to installed D&amp;D SRD rules</label>}
        </section>
        {focused && <FoundryRecordInspector key={focused.index} row={focused} choices={choices} setChoices={setChoices} assets={assets}
          edits={edits} setEdits={setEdits} conflict={conflicts.get(focused.index)} />}
      </div> : screen === "media" ? <section className="foundry-scroll">
        <h3>Match existing campaign images</h3>
        <p>Only unique filename matches are selected automatically. Choose a different image or leave the art out. Upload missing images in Assets before starting a new review.</p>
        {!media.length && <p>No image references in these documents.</p>}
        {media.map((entry) => <label className="foundry-art-row" key={entry.key}>
          <span><strong>{entry.name}</strong><small>{[...entry.uses].join(" · ")}</small></span>
          <select aria-label={"Campaign image for " + entry.name} value={entry.assetId ?? ""} onChange={(event) =>
            setChoices({ ...choices, links: new Map(choices.links).set(entry.key, event.target.value) })}>
            <option value="">Omit image</option>
            {assets.map((asset) => <option value={asset.id} key={asset.id}>{asset.folder ? asset.folder + " / " : ""}{asset.name}</option>)}
          </select>
        </label>)}
      </section> : <section className="foundry-scroll">
        <div className="foundry-line">
          <h3>Import notes</h3>
          <button type="button" className="ghost-button" onClick={() => saveReport(source, rows)}><Download size={14} /> Download report</button>
        </div>
        <p>Files and omitted fields stay on this device. The report lists document names, warnings and unsupported field paths.</p>
        {source.ignored.length > 0 && <p className="foundry-paths">Skipped · {source.ignored.join(" · ")}</p>}
        {!flagged.length && !source.ignored.length && <p>No unsupported fields or skipped documents.</p>}
        {flagged.map((row) => <article key={row.index}>
          <strong>{row.name || row.origin}</strong>
          {row.error && <p className="foundry-issue">{row.error}</p>}
          {[...row.notes.warnings].map((note) => <p key={note}>{note}</p>)}
          {row.notes.unsupported.size > 0 && <p className="foundry-paths">Omitted · {[...row.notes.unsupported].sort().join(" · ")}</p>}
        </article>)}
      </section>}
    </fieldset>}
    {(error || limit) && <p className="foundry-error" role="alert">{error || limit}</p>}
    <footer className="foundry-footer">
      {source && <div>
        <strong aria-live="polite">{selected.length} selected{conflicts.size ? " · " + counted(conflicts.size, "conflict") : ""}
          {missing ? " · " + counted(missing, "missing image") : ""}{unlinked ? " · " + counted(unlinked, "unlinked token") : ""}</strong>
        <p>Save a private preview, then choose Apply Selected to create records.</p>
      </div>}
      <div className="foundry-line">
        <button type="button" className="ghost-button" onClick={cancel} disabled={busy === "preview"}>Cancel</button>
        {busy === "reading" && <span role="status">Reading files…</span>}
        {source && <button type="button" className="primary-button" disabled={!canPreview} onClick={() => void submit()}>
          {busy === "preview" ? "Saving…" : "Preview selected"}
        </button>}
      </div>
    </footer>
  </dialog>;
}
