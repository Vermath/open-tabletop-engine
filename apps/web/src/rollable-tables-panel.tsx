import { t } from "./i18n.js";
import { usePaletteTarget } from "./palette-launch.js";
import { rollableTableLimits as limits, tableResultKey } from "@open-tabletop/api-contracts/rollable-table-draw";
import type { RollableTable, RollableTableInput } from "@open-tabletop/core";
import { ChartPie, Dices, LockKeyhole, Plus } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { errorMessage } from "./sheet-format.js";
import type { TableMutation } from "./rollable-table-actions.js";
import type { TableLinks } from "./rollable-table-links.js";
import { collectionDraftKey } from "./collection-create-draft.js";
import { inspectLocalDraft } from "./local-draft-storage.js";
import { useDevicePreference } from "./device-preference.js";
import { choice, matchingChoice, validTableChoice, type CollectionChoice, type DrawSetup, type TableChoice } from "./table-collection-preferences.js";
import "./rollable-tables.css";

// Omit an unchanged result list. A manager can edit the table without being
// able to read every linked journal or inventory record.
export function tableEdits(reviewed: RollableTable, draft: RollableTableInput) {
  const { entries, ...metadata } = draft;
  const unchanged = entries.length === reviewed.entries.length && entries.every((entry, index) => {
    const prior = reviewed.entries[index]!;
    return entry.text === prior.text && entry.weight === prior.weight &&
      entry.link?.kind === prior.link?.kind && entry.link?.id === prior.link?.id;
  });
  return unchanged ? metadata : draft;
}

const TableEditor = lazy(() => import("./rollable-table-editor.js"));
type Drawer = { mode: "new" } | { mode: "edit" | "odds"; saved: RollableTable };
export interface RollableTablesPanelProps {
  links?: TableLinks;
  draftKey?: string;
  choiceKey?: string;
  tables: RollableTable[];
  expanded: boolean;
  onExpand(open: boolean): void;
  canManage: boolean;
  canDraw: boolean;
  mutate(action: TableMutation, onApplied?: (createdId?: string) => void): Promise<void>;
}

function TableDrawBar({ table, tables, canManage, submit, setup, configure }: {
  table: RollableTable; tables: RollableTable[]; canManage: boolean; submit(action: TableMutation): void;
  setup: DrawSetup; configure(next: DrawSetup): void;
}) {
  const mode = setup.mode;
  const count = setup.mode === "Unique" ? setup.count : 3;
  const { second, third } = setup.mode === "Mix" ? setup : { second: undefined, third: undefined };
  const distinct = new Set(table.entries.map(tableResultKey)).size;
  const maximum = Math.min(distinct, limits.unique);
  const others = tables.filter((item) => item.id !== table.id);
  const linked = [second, third].filter(Boolean).map((saved) => matchingChoice(others, saved));
  const ready = mode === "Unique" ? maximum >= 2 : mode === "Mix" ? Boolean(second) && linked.every(Boolean) : true;
  const privateOnly = table.visibility === "gm_only" || linked.some((row) => row?.visibility !== "public");
  const modes = (["One", "Unique", "Mix"] as const).filter((name) => name === "One" || mode === name ||
    (name === "Unique" ? maximum > 1 : others.length > 0));

  function draw(visibility: RollableTable["visibility"]) {
    if (!ready) return;
    const base = { kind: "draw", visibility, tableId: table.id } as const;
    const expectedUpdatedAt = table.updatedAt;
    if (mode === "One") submit(base);
    else if (mode === "Unique") submit({ ...base, expectedUpdatedAt, count: Math.min(count, maximum) });
    else submit({ ...base, expectedUpdatedAt, linked: linked.map((row) => ({ tableId: row!.id, expectedUpdatedAt: row!.updatedAt })) });
  }

  function companion(saved: CollectionChoice | undefined, label: string, choices: RollableTable[], update: (value?: CollectionChoice) => void) {
    const current = matchingChoice(choices, saved);
    return <label>{label}<select value={current?.id ?? (saved ? " " : "")} onChange={(event) => {
      const next = choices.find((row) => row.id === event.target.value);
      update(next && choice(next));
    }}>
      <option value="">{label === "Second table" ? "Choose a table" : "None"}</option>
      {saved && !current && <option value=" " disabled>Choose again</option>}
      {choices.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.category}{item.visibility === "gm_only" ? " · GM" : ""}</option>)}
    </select></label>;
  }

  return <>
    {modes.length > 1 && <div role="group" className="rollable-modes" aria-label="Draw mode">
      {modes.map((name) => <button key={name} type="button" aria-pressed={mode === name} onClick={() => {
        if (name !== mode) configure(name === "Unique" ? { mode: name, count: Math.min(3, maximum) } : { mode: name });
      }}>{name}</button>)}
    </div>}
    {mode === "Unique" && (ready ? <label className="rollable-count">Different results
      <select value={Math.min(count, maximum)} onChange={(event) => configure({ mode, count: Number(event.target.value) })}>
        {Array.from({ length: maximum - 1 }, (_, i) => <option key={i}>{i + 2}</option>)}
      </select></label> : <p>Choose a table with at least two distinct results.</p>)}
    {mode === "Mix" && <>
      {linked.includes(undefined) ? <p role="status">A table changed visibility or is unavailable. Choose again before drawing.</p>
        : <p>One roll per table in a single chat message.</p>}
      {companion(second, "Second table", others, (next) => configure({ mode, second: next, third: next && next.id !== third?.id ? third : undefined }))}
      {second && (others.length > 1 || third) && companion(third, "Third table (optional)", others.filter((row) => row.id !== second.id),
        (next) => configure({ mode, second, third: next }))}
    </>}
    <div className="rollable-buttons">
      {!privateOnly && <button type="button" className="primary-button" disabled={!ready} onClick={() => draw("public")}><Dices size={14} /> Draw to chat</button>}
      {canManage && <button type="button" className={privateOnly ? "primary-button" : "ghost-button"} disabled={!ready} onClick={() => draw("gm_only")}>
        <LockKeyhole size={13} /> Draw GM only
      </button>}
    </div>
  </>;
}

export function RollableTablesPanel({ tables: all, links, expanded, onExpand, canManage, canDraw, mutate, draftKey, choiceKey }: RollableTablesPanelProps) {
  const tables = canManage ? all : all.filter((item) => item.visibility === "public");
  const [selected, select, resetVersion] = useDevicePreference<TableChoice | null>(choiceKey, null, validTableChoice);
  const [drawer, open] = useState<Drawer>();
  const [confirmDelete, setConfirmDelete] = useState<RollableTable>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const launcher = useRef<HTMLButtonElement | null>(null);
  const table = selected ? matchingChoice(tables, selected.primary) : resetVersion ? undefined : tables[0];
  const reviewed = drawer && drawer.mode !== "new" ? drawer.saved : confirmDelete;
  const latest = reviewed && tables.find((item) => item.id === reviewed.id);
  const changed = Boolean(reviewed && latest?.updatedAt !== reviewed.updatedAt);

  const summary = useRef<HTMLElement>(null);
  const available = canManage || (canDraw && tables.length > 0);
  usePaletteTarget("tables", available, () => {
    onExpand(true);
    summary.current?.focus();
  });
  if (!available) return null;

  function show(next?: Drawer, trigger?: HTMLButtonElement) {
    if (trigger) launcher.current = trigger;
    if (!next && drawer) {
      const target = launcher.current;
      requestAnimationFrame(() => target?.focus({ preventScroll: true }));
    }
    open(next);
    setConfirmDelete(undefined);
    setError("");
  }

  async function submit(action: TableMutation, onApplied?: () => boolean) {
    if (pending.current) return;
    // Deletion is outside the editor. Check again at confirmation, including
    // any edit started by a different tab while this prompt was open.
    if (action.kind === "delete" && confirmDelete && draftKey &&
        inspectLocalDraft(collectionDraftKey(draftKey, confirmDelete)!).status !== "missing") {
      show();
      setError("This device has a draft for that table. Open Edit table to save or discard it before deleting the table.");
      return;
    }
    let cleared = true;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await mutate(action, (createdId) => {
        // A replay can already be in the list or have a new name. Keep the
        // reviewed audience so a visibility change still requires reselection.
        if (action.kind === "create" && createdId) {
          select({ primary: { id: createdId, visibility: action.input.visibility }, setup: { mode: "One" } });
        }
        if (onApplied) cleared = onApplied();
      });
      if (action.kind === "delete") select(null);
      if (action.kind === "update" && selected && selected.primary.visibility !== action.input.visibility) {
        select({ primary: { id: action.tableId, visibility: action.input.visibility }, setup: { mode: "One" } });
      }
      show();
      if (!cleared) setError("Table saved. A draft may still be on this device. Check it before editing again.");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { pending.current = false; setBusy(false); }
  }

  return <details open={expanded} className="rollable-tables" onToggle={(event) => onExpand(event.currentTarget.open)}>
    <summary ref={summary}>{t("Rollable tables")}</summary>
    <div className="rollable-table-controls">
      <fieldset disabled={busy || Boolean(drawer)}>
        {Boolean(tables.length) && <div className="rollable-pick">
          <label>Campaign table<select value={table?.id ?? ""} onChange={(event) => {
            const next = tables.find((row) => row.id === event.target.value);
            if (next) { select({ primary: choice(next), setup: { mode: "One" } }); show(); }
          }}>
            {!table && <option value="" disabled>Choose a table</option>}
            {tables.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.category}</option>)}
          </select></label>
          {table && <button className="ghost-button" type="button" aria-haspopup="dialog" onClick={(event) => show({ mode: "odds", saved: table }, event.currentTarget)}>
            <ChartPie size={14} /> Odds
          </button>}
        </div>}
        {!confirmDelete && <>
          {!table && selected && <p role="status">This table changed visibility or is unavailable. Choose a table to continue.</p>}
          {table && canDraw && <TableDrawBar table={table} tables={tables} canManage={canManage} submit={submit}
            setup={selected?.setup ?? { mode: "One" }} configure={(setup) => select({ primary: choice(table), setup })} />}
          {canManage && <div className="rollable-buttons rollable-management">
            <button type="button" className="ghost-button" aria-haspopup="dialog" onClick={(event) => show({ mode: "new" }, event.currentTarget)}><Plus size={13} /> New table</button>
            {table && <>
              <button type="button" className="ghost-button" aria-haspopup="dialog" onClick={(event) => show({ mode: "edit", saved: table }, event.currentTarget)}>Edit table</button>
              <button type="button" className="ghost-button" onClick={() => { setConfirmDelete(table); setError(""); }}>Delete table</button>
            </>}
          </div>}
        </>}
        {canManage && confirmDelete && <>
          {changed && <div role="status">{latest ? <><p>{latest.name} changed while you were reviewing it.</p>
            <button type="button" className="ghost-button" onClick={() => { setConfirmDelete(latest); setError(""); }}>Review latest deletion</button>
          </> : <p>This table was removed.</p>}</div>}
          <p>Delete {confirmDelete.name}? Previous draws stay in chat.</p>
          <div className="rollable-buttons">
            <button type="button" className="ghost-button" disabled={changed} onClick={() => void submit({ kind: "delete", tableId: confirmDelete.id, expectedUpdatedAt: confirmDelete.updatedAt })}>Confirm delete</button>
            <button type="button" className="ghost-button" onClick={() => show()}>Cancel</button>
          </div>
        </>}
      </fieldset>
      {!drawer && error && <p role="alert">{error}</p>}
      {drawer && <Suspense fallback={<p role="status">Opening table…</p>}>
        <TableEditor key={reviewed?.updatedAt ?? "new"} active={expanded} readOnly={drawer.mode === "odds"}
          links={canManage ? links : undefined}
          source={drawer.mode === "odds" ? latest : reviewed} busy={busy} error={error} changed={changed}
          loadLatest={latest ? () => show({ mode: "edit", saved: latest }) : undefined}
          draftKey={canManage && drawer.mode !== "odds" ? draftKey : undefined}
          close={() => show()} save={(input, onSaved, creation) => void submit(reviewed
            ? { kind: "update", tableId: reviewed.id, expectedUpdatedAt: reviewed.updatedAt, input: tableEdits(reviewed, input) }
            : { kind: "create", input, creation }, onSaved)} />
      </Suspense>}
    </div>
  </details>;
}
