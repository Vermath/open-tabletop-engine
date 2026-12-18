import { rollableTableLimits as limits } from "@open-tabletop/api-contracts/rollable-table-draw";
import type { RollableTable, RollableTableEntry, RollableTableInput } from "@open-tabletop/core";
import { Anchor, BookOpen, Download, Gem, MessageCircle, Plus, Sprout, Swords, Upload, Wind, X } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CreateRecovery, useCollectionDraft } from "./collection-create-draft.js";
import type { CollectionCreation } from "./creation-receipt.js";
import { ResultLinkPicker } from "./rollable-result-link.js";
import { validResultLink, type TableLinks } from "./rollable-table-links.js";
import { validTableEntry } from "./rollable-table-odds.js";
import { exportTablePreset, parseTablePreset, type TableFormat } from "./rollable-table-preset.js";
import { TablePreview } from "./rollable-table-preview.js";
import { tableStarters } from "./rollable-table-starters.js";
import { errorMessage } from "./sheet-format.js";
import { downloadPreset, maxPresetBytes, readPresetFile } from "./tabular-preset.js";
import { DeviceDraftNotice } from "./use-device-draft.js";
import "./rollable-table-editor.css";

interface EditorProps {
  active: boolean; readOnly: boolean; source?: RollableTable; busy: boolean; error: string; changed: boolean;
  draftKey?: string;
  links?: TableLinks;
  loadLatest?(): void; close(): void; save(input: RollableTableInput, onSaved: () => boolean, creation?: CollectionCreation): void;
}

type Starter = typeof tableStarters[number]["tables"][number];
const tabs = ["Results", "Paste or import", "Presets"] as const;
const sceneIcons = [Anchor, Sprout, Wind];
const icons = { loot: Gem, encounter: Swords, rumor: MessageCircle };
const blank = () => ({ text: "", weight: 1 });

function ResultRows({ entries, links, update }: {
  entries: RollableTableEntry[]; links?: TableLinks; update(entries: RollableTableEntry[]): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [picker, pick] = useState<number>();
  function change(index: number, patch: Partial<RollableTableEntry>) {
    const next = { ...entries[index]!, ...patch };
    if (!next.link) delete next.link;
    update(entries.map((item, i) => i === index ? next : item));
  }
  function add() {
    pick(undefined);
    update([...entries, blank()]);
    requestAnimationFrame(() => ref.current?.querySelectorAll("textarea")[entries.length]?.focus());
  }
  return <div className="rollable-entries" ref={ref}>
    <div className="rollable-hint"><span>Higher weights come up more often.</span><strong>{entries.length} / {limits.rows}</strong></div>
    {entries.map((entry, i) => <div key={i} className="rollable-entry">
      <label>Result {i + 1}<textarea aria-label={`Result ${i + 1}`} required rows={entry.text.length > 100 ? 3 : 2} maxLength={limits.text} value={entry.text}
        placeholder="Describe the outcome…" onChange={(event) => change(i, { text: event.target.value })} /></label>
      <label>Weight {i + 1}<input type="number" min={1} max={limits.weight} step={1} required value={entry.weight || ""}
        onChange={(event) => change(i, { weight: Number(event.target.value) })} /></label>
      <button type="button" className="icon-button" aria-label={`Remove result ${i + 1}`} disabled={entries.length === 1}
        onClick={() => { pick(undefined); update(entries.filter((_, n) => n !== i)); }}><X size={15} /></button>
      {(links?.canManage || entry.link) && <ResultLinkPicker row={i + 1} link={entry.link} links={links}
        expanded={picker === i} toggle={(open) => pick(open ? i : undefined)} choose={(link) => change(i, { link })} />}
    </div>)}
    <button type="button" className="ghost-button" disabled={entries.length >= limits.rows} onClick={add}><Plus size={15} /> Add result</button>
  </div>;
}

function StarterPicker({ active, choose }: { active: Starter; choose(table: Starter): void }) {
  return <div className="rollable-starters">
    <p>Choose a d20 table to preview its six results. Save two or three tables to mix them in chat.</p>
    {tableStarters.map(({ setting, tables }, index) => {
      const Icon = sceneIcons[index]!;
      return <div key={setting} role="group" aria-label={setting}>
        <h3><Icon size={16} aria-hidden="true" /> {setting}</h3>
        {tables.map((table) => {
          const Category = icons[table.category];
          return <button type="button" key={table.name} aria-pressed={table === active} onClick={() => choose(table)}>
            <Category size={15} aria-hidden="true" /><strong>{table.name}</strong><small>{table.category}</small>
          </button>;
        })}
      </div>;
    })}
  </div>;
}

function initialDraft(table?: RollableTable): RollableTableInput {
  if (!table) return { name: "", visibility: "gm_only", category: "loot", entries: [blank()] };
  const { name, category, entries, visibility } = table;
  return { name, category, entries, visibility };
}

export function validTableDraft(value: unknown): value is RollableTableInput {
  const draft = value as RollableTableInput;
  return typeof draft?.name === "string" && draft.name.length <= 100 && Object.keys(draft).length === 4 &&
    (draft.visibility === "gm_only" || draft.visibility === "public") && ["loot", "encounter", "rumor"].includes(draft.category) &&
    Array.isArray(draft.entries) && draft.entries.length > 0 && draft.entries.length <= limits.rows &&
    draft.entries.every((row) => typeof row?.text === "string" && row.text.length <= limits.text &&
      Number.isFinite(row.weight) && (row.link === undefined ? Object.keys(row).length === 2
        : Object.keys(row).length === 3 && validResultLink(row.link)));
}

export default function TableEditor({ active, readOnly, draftKey, source, links, busy, error, changed, loadLatest, close, save }: EditorProps) {
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const device = useCollectionDraft(readOnly ? undefined : draftKey, () => initialDraft(source), validTableDraft, source);
  const { draft, setDraft, pending } = device;
  const [undo, setUndo] = useState<RollableTableInput>();
  const [tab, setTab] = useState<typeof tabs[number]>("Results");
  const [starter, choose] = useState(tableStarters[0]!.tables[0]!);
  const [text, setText] = useState("");
  const [format, setFormat] = useState<TableFormat>("auto");
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const imported = useMemo(() => {
    try { return { entries: parseTablePreset(text, format) }; }
    catch (cause) { return { entries: [], error: errorMessage(cause) }; }
  }, [format, text]);
  const results = tab === "Results";
  const preset = tab === "Presets";
  const incoming = preset ? starter.entries : imported.entries;
  const retained = draft.entries.length === 1 && !draft.entries[0]!.text.trim() && !draft.entries[0]!.link ? [] : draft.entries;
  const invalid = draft.entries.some((entry) => !validTableEntry(entry));
  const unavailable = draft.entries.findIndex(({ link }) => link && !links?.get(link));
  const stale = changed || device.stale;
  const canSave = results && !invalid && draft.name.trim() && !stale && !busy && !readOnly &&
    (pending || unavailable < 0) && Boolean(source || draftKey) && device.status !== "conflict";
  const tooMany = retained.length + incoming.length > limits.rows;
  const title = readOnly ? source?.name ?? "Table unavailable" : source ? "Edit rollable table" : "New rollable table";

  useLayoutEffect(() => {
    const panel = dialog.current;
    if (!panel || !active) return;
    // A manual popover keeps the campaign switcher available while editing,
    // and escapes the chat rail's scroll clipping on small screens.
    panel.showPopover?.();
    panel.querySelector<HTMLElement>("[data-start]")?.focus({ preventScroll: true });
    return () => { if (panel.isConnected) panel.hidePopover?.(); };
  }, [active]);

  async function load(file: File) {
    setReading(true);
    setFileError("");
    try {
      const data = await readPresetFile(file);
      setFormat(data.format ?? "auto");
      setText(data.source);
      setFileName(file.name);
    } catch (cause) { setFileError(errorMessage(cause)); setText(""); setFileName(""); }
    finally { setReading(false); }
  }

  function update(patch: Partial<RollableTableInput>) {
    setDraft({ ...draft, ...patch });
    setUndo(undefined);
  }

  function submit() {
    if (!canSave) return;
    if (source) {
      if (device.prepareEdit()) save(draft, device.discard);
      return;
    }
    const attempt = device.prepare();
    if (attempt) save(draft, attempt.confirm, attempt.creation);
  }

  function apply(replace: boolean) {
    if (reading || !incoming.length || (!replace && tooMany)) return;
    setUndo(draft);
    setDraft({
      ...draft, name: draft.name.trim() ? draft.name : preset ? starter.name : fileName.replace(/\.[^.]+$/, "").slice(0, 100),
      category: preset && !retained.length ? starter.category : draft.category,
      entries: replace ? incoming : [...retained, ...incoming],
    });
    setTab("Results");
  }

  return <div ref={dialog} className="rollable-editor" popover="manual" role="dialog" aria-labelledby={titleId} data-active={active}
    onKeyDown={(event) => {
      if (event.key === "Escape" && !busy) { event.preventDefault(); event.stopPropagation(); close(); }
      else if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && canSave) { event.preventDefault(); submit(); }
    }}>
    <header>
      <BookOpen size={20} aria-hidden="true" />
      <h2 id={titleId} tabIndex={-1} data-start="">{title}</h2>
      <button className="icon-button" type="button" aria-label="Close table" disabled={busy} onClick={close}><X size={17} /></button>
    </header>
    {readOnly ? <div className="rollable-scroll">
      {source ? <TablePreview heading={source.visibility === "public" ? "Public table" : "GM only"} entries={source.entries} />
        : <p>This table is no longer available.</p>}
    </div> : <form onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <fieldset disabled={busy || pending}>
        <div className="rollable-meta">
          <label>Table name<input required maxLength={100} value={draft.name} onChange={(event) => update({ name: event.target.value })} placeholder="Name this table" /></label>
          <label>Category<select value={draft.category} onChange={(event) => update({ category: event.target.value as RollableTable["category"] })}>
            <option value="loot">Loot</option><option value="encounter">Encounters</option><option value="rumor">Rumors</option>
          </select></label>
          <label>Table visibility<select value={draft.visibility} onChange={(event) => update({ visibility: event.target.value as RollableTable["visibility"] })}>
            <option value="gm_only">GM only</option><option value="public">Public</option>
          </select></label>
        </div>
        <div className="rollable-tabs" role="group" aria-label="Prepare results">
          {tabs.map((name) => <button type="button" key={name} aria-pressed={tab === name} disabled={reading} onClick={() => setTab(name)}>{name}</button>)}
        </div>
        <div className="rollable-columns" key={tab}>
          <div className="rollable-scroll rollable-edit">
            {results ? <>
              {device.status !== "idle" && <div className="rollable-hint">
                <DeviceDraftNotice status={device.status} />
                {!pending && device.status !== "conflict" && <button type="button" className="ghost-button" onClick={() => { if (device.discard()) close(); }}>Discard draft</button>}
              </div>}
              {undo && <div className="rollable-hint" role="status">Draft updated<button type="button" className="ghost-button" onClick={() => {
                setDraft(undo); setUndo(undefined);
              }}>Undo import</button></div>}
              <ResultRows entries={draft.entries} links={links} update={(entries) => update({ entries })} />
              <div className="rollable-export">
                {(["csv", "tsv"] as const).map((type) => <button key={type} className="ghost-button" type="button" disabled={invalid}
                  onClick={() => downloadPreset(draft.name, "table", type, exportTablePreset(draft.entries, type))}>
                  <Download size={14} /> Export {type.toUpperCase()}
                </button>)}
              </div>
              {draft.entries.some(entry => entry.link) && <small>Exports contain result text and weights only.</small>}
            </> : preset ? <StarterPicker active={starter} choose={choose} /> : <div className="rollable-import">
              <label className="rollable-file">File up to 256 KiB
                <span><Upload size={15} aria-hidden="true" />{fileName ? "Loaded " + fileName : "Choose a text, CSV or TSV file"}</span>
                <input type="file" aria-label="File up to 256 KiB" accept=".csv,.tsv,.txt,text/plain,text/csv,text/tab-separated-values" disabled={reading}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void load(file);
                  event.target.value = "";
                }} /></label>
              <label>Format<select value={format} disabled={reading} onChange={(event) => setFormat(event.target.value as TableFormat)}>
                <option value="auto">Detect automatically</option><option value="list">Plain list</option>
                <option value="csv">CSV</option><option value="tsv">TSV</option><option value="ranges">Die ranges</option>
              </select></label>
              <p>Use one result per line, with an optional weight after <code>|</code>. For CSV or TSV, use <code>result,weight</code> columns.</p>
              <p>For die ranges, start with the die size on its own line, then cover each face once.</p>
              <label>Paste results<textarea rows={6} maxLength={maxPresetBytes} value={text} disabled={reading}
                placeholder={"d6\n1–3 | A rolled-up chart\n4–5 | A broken compass\n6 | A pearl"}
                onChange={(event) => { setText(event.target.value); setFileError(""); if (!event.target.value) setFileName(""); }} /></label>
              {(fileError || imported.error) && <p role="alert">{fileError || imported.error}</p>}
              {reading && <p role="status">Reading file…</p>}
            </div>}
          </div>
          <div className="rollable-scroll rollable-side">
            <TablePreview entries={results ? draft.entries : incoming} heading={results ? "Live odds" : preset ? starter.name : "Import preview"} />
          </div>
        </div>
      </fieldset>
      {stale && <div role="status" className="rollable-hint">{loadLatest ? <>
        <span>This table changed. Loading the latest version will replace your draft.</span>
        <button type="button" className="ghost-button" disabled={busy || device.status === "conflict"} onClick={() => {
          if (device.discard()) { setUndo(undefined); setTab("Results"); loadLatest(); }
        }}>Load latest table</button>
      </> : "This table was removed. You can still export the draft."}</div>}
      {error && <p role="alert">{error}</p>}
      {/* Keep draft actions separate from Save. Reusing a clicked import button
          as a submit button could let its native click submit the new draft. */}
      <footer key={tab}>
        {pending && !busy ? <CreateRecovery conflict={device.status === "conflict"} editAsNew={device.editAsNew} /> :
        <p role="status">{results && unavailable >= 0 ? "Change or remove the unavailable link on result " + (unavailable + 1) + "."
          : results ? draft.visibility === "public" ? "Players can see every result." : "Only campaign managers can see this table."
          : !incoming.length ? "Preview a list before adding it." : tooMany ? "Replace results to stay within 100 rows." :
          `${incoming.length} incoming · ${retained.length} in draft`}</p>}
        {results ? <>
          <button type="button" className="ghost-button" disabled={busy} onClick={close}>Cancel</button>
          <button type="submit" className="primary-button" disabled={!canSave}>{busy ? "Saving…" : pending ? "Retry save" : "Save table"}</button>
        </> : <>
          {retained.length > 0 && <button type="button" className="ghost-button" disabled={reading || !incoming.length} onClick={() => apply(true)}>Replace results</button>}
          <button type="button" className="primary-button" disabled={reading || !incoming.length || tooMany} onClick={() => apply(false)}>Add to draft</button>
        </>}
      </footer>
    </form>}
  </div>;
}
