import { ArrowLeft, ChevronRight, ListChecks, Search, Sparkles } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { actorSpellPools } from "../actor-action-resources.js";
import { recordValue, stringValue, titleCaseLabel } from "../sheet-format.js";
import { useFocusAfterRender } from "../use-focus-after-render.js";
import { useMedia } from "../use-media.js";
import { bookSpells, filters, matchesSpell, type BookSpell, type SpellFilter } from "./actions.js";
import { SpellCast } from "./cast.js";
import type { SpellbookProps } from "./launcher.js";
import { isAbility, spellEntryId, spellLevel, spellLevelLabel } from "./spells.js";
import "./dialog.css";

type Props = SpellbookProps & { pools: ReturnType<typeof actorSpellPools>; onClose(): void; prepare?(): void };

function spellTags(row: BookSpell) {
  const { item, ritual, source, status } = row;
  return [spellLevel(item) === 0 ? undefined : spellLevelLabel(item), source, status,
    status !== "Ritual only" && (ritual || item.data.ritual === true) ? "Ritual" : undefined,
    item.data.concentration ? "Concentration" : undefined].filter(Boolean).join(" · ");
}

function SpellStats({ classes, pools }: Pick<Props, "classes" | "pools">) {
  if (!classes?.length && !pools.length) return null;
  return <div className="book-stats">
    {classes?.map(({ className, ability, attackBonus, saveDc }) =>
      <div key={className}>
        <strong>{className}</strong>
        <span>{titleCaseLabel(ability)}</span>
        <span>Attack {attackBonus < 0 ? "" : "+"}{attackBonus}</span>
        <span>Save DC {saveDc}</span>
      </div>)}
    {pools.length > 0 && <div>
      <strong>Slots left</strong>
      {pools.map(({ level, current, max, pact }) =>
        <span className="book-pool" key={String(pact) + level} data-empty={current === 0 || undefined}>
          {pact ? "Pact " : ""}L{level} <b>{current}/{max}</b>
        </span>)}
    </div>}
  </div>;
}

function SpellFacts({ row, summary }: { row: BookSpell; summary?: string }) {
  const data = row.item.data;
  const save = stringValue(recordValue(data.save).ability);
  const school = stringValue(data.school);
  const casting = stringValue(data.castingTime) ?? stringValue(data.action);
  const ability = stringValue(data.spellcastingAbility);
  const separateLineage = data.speciesSpell === true &&
    ((Array.isArray(data.spellcastingAbilities) && data.spellcastingAbilities.some((value) => value !== ability)) ||
      (data.speciesSpellResource && data.freeCastResource && data.speciesSpellResource !== data.freeCastResource));
  const facts = [
    ["Casting time", casting === "bonus" ? "Bonus action" : casting],
    ["Range", stringValue(data.range)], ["Duration", stringValue(data.duration)], ["Area", stringValue(data.area)],
    ["Casting ability", ability && titleCaseLabel(ability)], ["Save", save && titleCaseLabel(save)],
    ["School", school && titleCaseLabel(school)], ["Damage type", stringValue(data.damageType)]
  ].filter((pair) => pair[1]);
  return <>
    <small>{spellTags(row)}</small>
    {Boolean(separateLineage) && <p>This older entry combines two sources. Use the listed ability and cost here.
      Ask the GM to resolve a separate lineage cast and track its use manually when it unlocks.</p>}
    {summary && <p>{summary}</p>}
    {facts.length > 0 && <dl>{facts.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
  </>;
}

export default function Spellbook(props: Props) {
  const { actor, spells, quickRolls, prepare: onPrepare, onClose, classes, pools, error, onRetry } = props;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<SpellFilter>("All spells");
  const [selectedId, setSelectedId] = useState("");
  const rows = useMemo(() => bookSpells(actor, spells, quickRolls), [actor, spells, quickRolls]);
  const visible = rows.filter((row) => matchesSpell(row, filter, query));
  const phone = useMedia("(max-width: 680px)");
  const selected = visible.find((row) => row.item.id === selectedId) ?? (phone ? undefined : visible[0]);
  const details = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const lastPick = useRef<HTMLButtonElement | null>(null);
  const focusAfterRender = useFocusAfterRender();
  const entryId = selected && spellEntryId(selected.item);
  const summary = selected && (stringValue(selected.item.data.summary) ??
    (entryId ? props.catalog.find((entry) => entry.id === entryId && entry.type === "spell")?.summary : undefined));
  const prepare = onPrepare && <button type="button" className="ghost-button" onClick={() => { onClose(); onPrepare(); }}>
    <ListChecks size={16} aria-hidden="true" /> Prepare spells
  </button>;
  const pick = (id: string, button: HTMLButtonElement, keyboard: boolean) => {
    lastPick.current = button;
    setSelectedId(id);
    if (phone || keyboard) focusAfterRender(() => details.current);
  };
  const reset = () => {
    setQuery("");
    setFilter("All spells");
    setSelectedId("");
    focusAfterRender(() => search.current);
  };
  return <div className="book-body">
    <div className="book-index" hidden={phone && Boolean(selected)}>
      <SpellStats classes={classes} pools={pools} />
      <div className="book-find">
        <label>
          <Search size={15} aria-hidden="true" />
          <input type="search" placeholder="Find a spell" aria-label="Find a spell" ref={search}
            value={query} onChange={(event) => { setQuery(event.currentTarget.value); setSelectedId(""); }} />
        </label>
        <select aria-label="Filter spells" value={filter} onChange={(event) => {
          setFilter(event.currentTarget.value as SpellFilter);
          setSelectedId("");
        }}>{filters.filter((value) => value !== "Abilities" || rows.some((row) => isAbility(row.item))).map((value) => <option key={value}>{value}</option>)}</select>
      </div>
      <div className="book-count">
        <strong role="status">{visible.length === rows.length ? rows.length : visible.length + " of " + rows.length} {rows.length === 1 ? "spell" : "spells"}</strong>
        {prepare}
      </div>
      <div className="book-choices" role="group" aria-label="Known spells">
        {visible.map((row) => <button key={row.item.id} type="button" className="ghost-button"
          aria-pressed={selected?.item.id === row.item.id}
          onClick={(event) => pick(row.item.id, event.currentTarget, event.detail === 0)}>
          <span><strong>{row.item.name}</strong><small>{spellTags(row)}</small></span>
          <ChevronRight size={16} aria-hidden="true" />
        </button>)}
        {!visible.length && (rows.length ? <button type="button" className="ghost-button" onClick={reset}>
          No matches · Show all spells
        </button> : <p>No spells recorded on this sheet.</p>)}
      </div>
    </div>
    {(!phone || selected) && <section key={selected?.item.id} className="book-detail" aria-label="Spell details">
      {phone && <button type="button" className="ghost-button" onClick={() => {
        setSelectedId("");
        focusAfterRender(() => lastPick.current?.isConnected ? lastPick.current : search.current);
      }}><ArrowLeft size={16} aria-hidden="true" /> All spells</button>}
      {selected ? <>
        <h3 ref={details} tabIndex={-1}>{selected.item.name}</h3>
        <SpellFacts row={selected} summary={summary} />
        {error ? <div role="alert">
          <p>{error}</p>
          <button type="button" className="ghost-button" onClick={onRetry}>Retry sheet</button>
        </div> : quickRolls ? <SpellCast {...props} row={selected} /> : <p role="status">Checking spell actions…</p>}
        {selected.item.data.prepared === false && !selected.future && phone && prepare}
      </> : <div className="book-empty"><Sparkles aria-hidden="true" size={24} /><p>Choose a spell to see its actions and casting options.</p></div>}
    </section>}
  </div>;
}
