import { usePaletteTarget } from "./palette-launch.js";
import { rollableTableLimits as limits, tableResultKey } from "@open-tabletop/api-contracts/rollable-table-draw";
import type { RollableTable, RollableTableInput } from "@open-tabletop/core";
import { ChartPie, Dices, LockKeyhole, Plus } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { errorMessage } from "./sheet-format.js";
import type { TableMutation } from "./rollable-table-actions.js";
import { useDevicePreference } from "./device-preference.js";
import { choice, matchingChoice, validTableChoice, type CollectionChoice, type DrawSetup, type TableChoice } from "./table-collection-preferences.js";
import "./rollable-tables.css";

const TableEditor = lazy(() => import("./rollable-table-editor.js"));
type Drawer = { mode: "new" } | { mode: "edit" | "odds"; saved: RollableTable };
export interface RollableTablesPanelProps {
  draftKey?: string;
  choiceKey?: string;
  tables: RollableTable[];
  expanded: boolean;
  onExpand(open: boolean): void;
  canManage: boolean;
  canDraw: boolean;
  mutate(action: TableMutation, onApplied?: () => void): Promise<void>;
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

export function RollableTablesPanel({ tables: all, expanded, onExpand, canManage, canDraw, mutate, draftKey, choiceKey }: RollableTablesPanelProps) {
  const tables = canManage ? all : all.filter((item) => item.visibility === "public");
  const [selected, select, resetVersion] = useDevicePreference<TableChoice | null>(choiceKey, null, validTableChoice);
  const [drawer, open] = useState<Drawer>();
  const [confirmDelete, setConfirmDelete] = useState<RollableTable>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const launcher = useRef<HTMLButtonElement | null>(null);
  const created = useRef<{ input: RollableTableInput; previous: Set<string> } | undefined>(undefined);
  const table = selected ? matchingChoice(tables, selected.primary) : resetVersion ? undefined : tables[0];
  const reviewed = drawer && drawer.mode !== "new" ? drawer.saved : confirmDelete;
  const latest = reviewed && tables.find((item) => item.id === reviewed.id);
  const changed = Boolean(reviewed && latest?.updatedAt !== reviewed.updatedAt);

  useEffect(() => {
    const saved = created.current;
    if (!saved || busy) return;
    const matches = tables.filter((row) => !saved.previous.has(row.id) && row.name === saved.input.name.trim() &&
      row.category === saved.input.category && row.visibility === saved.input.visibility);
    if (matches.length === 1) select({ primary: choice(matches[0]!), setup: { mode: "One" } });
    created.current = undefined;
  }, [tables, busy, select]);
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

  async function submit(action: TableMutation, onApplied?: () => void) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await mutate(action, onApplied);
      if (action.kind === "create") created.current = { input: action.input, previous: new Set(tables.map((item) => item.id)) };
      if (action.kind === "delete") select(null);
      if (action.kind === "update" && selected && selected.primary.visibility !== action.input.visibility) {
        select({ primary: { id: action.tableId, visibility: action.input.visibility }, setup: { mode: "One" } });
      }
      show();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { pending.current = false; setBusy(false); }
  }

  return <details open={expanded} className="rollable-tables" onToggle={(event) => onExpand(event.currentTarget.open)}>
    <summary ref={summary}>Rollable tables</summary>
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
          source={drawer.mode === "odds" ? latest : reviewed} busy={busy} error={error} changed={changed}
          loadLatest={latest ? () => show({ mode: "edit", saved: latest }) : undefined}
          draftKey={drawer.mode === "new" && canManage ? draftKey : undefined}
          close={() => show()} save={(input, onSaved) => void submit(reviewed
            ? { kind: "update", tableId: reviewed.id, expectedUpdatedAt: reviewed.updatedAt, input }
            : { kind: "create", input }, onSaved)} />
      </Suspense>}
    </div>
  </details>;
}
