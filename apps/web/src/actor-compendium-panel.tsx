import { dnd5eAmmunitionBundle } from "@open-tabletop/api-contracts/dnd-gear";
import type { Actor } from "@open-tabletop/core";
import { Boxes, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { isPurchasableCompendiumEntry } from "./actor-sheet-model.js";
import { type RulesCompendiumEntry } from "./actor-sheet-data.js";
import { compendiumCatalogWindow } from "./compendium-catalog-window.js";
import { formatGp, formatNumber, numericValue, titleCaseLabel } from "./sheet-format.js";

interface ActorCompendiumProps {
  actor: Actor;
  systemLabel?: string;
  entries: RulesCompendiumEntry[];
  search: string;
  onSearch(value: string): void;
  status: string;
  canEdit: boolean;
  onAdd(entry: RulesCompendiumEntry): Promise<void>;
  onPurchase(entry: RulesCompendiumEntry, quantity: number): Promise<void>;
}

/** Keep catalog order within each group. A direct lookup should be on page one
 * even if the term appears in hundreds of other item descriptions. */
export function actorCompendiumMatches(entries: RulesCompendiumEntry[], search: string, type = "") {
  const query = search.trim().toLocaleLowerCase();
  if (!query) return type ? entries.filter((entry) => entry.type === type) : entries;
  const exact = [], prefix = [], rest = [];
  for (const entry of entries) {
    if (type && type !== entry.type) continue;
    const name = entry.name.toLocaleLowerCase();
    const id = entry.id.toLocaleLowerCase();
    if (name === query || id === query) exact.push(entry);
    else if (name.startsWith(query)) prefix.push(entry);
    else if (name.includes(query) || id.includes(query) || entry.type.toLocaleLowerCase().includes(query)
      || entry.summary.toLocaleLowerCase().includes(query)) rest.push(entry);
  }
  return [...exact, ...prefix, ...rest];
}

export function ActorCompendiumPanel(props: ActorCompendiumProps) {
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(0);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const resultsRef = useRef<HTMLElement>(null);
  const types = useMemo(() => Array.from(new Set(props.entries.map((entry) => entry.type))).sort(), [props.entries]);
  const results = useMemo(() => actorCompendiumMatches(props.entries, props.search, category), [props.entries, props.search, category]);
  const visible = compendiumCatalogWindow(results, page);
  const advance = (next: number) => {
    setPage(next);
    resultsRef.current?.focus({ preventScroll: true });
    resultsRef.current?.scrollIntoView({ block: "nearest" });
  };
  const more = visible.page + 1 < visible.pageCount;
  return (
    <section className="operator-section compendium-browser actor-compendium" aria-label="Actor compendium browser">
      <div className="actor-sheet-subheading">
        <span>Compendium</span>
        <strong>{props.systemLabel ?? props.actor.systemId}</strong>
      </div>
      <div className="actor-catalog-search">
        <label>
          <span>Search</span>
          <input aria-label="Compendium search" value={props.search} placeholder="Spell, item, condition"
            onChange={(event) => { setPage(0); props.onSearch(event.currentTarget.value); }} />
        </label>
        <label>
          <span>Type</span>
          <select aria-label="Filter compendium by type" value={category} onChange={(event) => { setPage(0); setCategory(event.currentTarget.value); }}>
            <option value="">All types</option>
            {types.map((type) => <option value={type} key={type}>{titleCaseLabel(type)}</option>)}
          </select>
        </label>
      </div>
      <div className="admin-status" role="status" aria-live="polite">{props.status}</div>
      <nav className="actor-catalog-pages" aria-label="Character compendium pages" tabIndex={-1} ref={resultsRef}>
        <span aria-live="polite" aria-atomic="true">
          {visible.pageCount > 1 && formatNumber(visible.start + 1) + "–" + formatNumber(visible.end) + " of "}
          {formatNumber(results.length)} {results.length === 1 ? "match" : "matches"}
        </span>
        {visible.pageCount > 1 && <>
          <button type="button" className="icon-button" aria-label="Previous compendium page" disabled={visible.page === 0}
            onClick={() => advance(visible.page - 1)}><ChevronLeft size={16} /></button>
          <button type="button" className="icon-button" aria-label="Next compendium page" disabled={!more}
            onClick={() => advance(visible.page + 1)}><ChevronRight size={16} /></button>
        </>}
      </nav>
      <div className="compendium-list">
        {results.length === 0 && <div className="empty-state compact">
          No compendium entries match this search.
          {(props.search || category) && <button type="button" className="ghost-button" onClick={() => {
            setPage(0); setCategory(""); props.onSearch("");
          }}>Clear filters</button>}
        </div>}
        {visible.items.map((entry) => {
          const purchasable = isPurchasableCompendiumEntry(props.actor, entry);
          const bundle = purchasable ? dnd5eAmmunitionBundle(entry.data) : 1;
          const draft = Object.hasOwn(quantities, entry.id) ? quantities[entry.id] : "1";
          const quantity = Number(draft);
          const valid = Number.isInteger(quantity) && quantity >= 1 && quantity <= 99;
          const cost = numericValue(entry.data.costGp, 0);
          return (
            <article className="compendium-entry" key={entry.id} aria-label={entry.name}>
              <header>
                <strong>{entry.name}</strong>
                <span>{titleCaseLabel(entry.type)}{entry.data.level !== undefined && " · Level " + String(entry.data.level)}</span>
              </header>
              <p>{entry.summary}</p>
              <details>
                <summary>{entry.provenance.sourceName} v{entry.provenance.contentVersion} · {entry.provenance.license.name}</summary>
                <span>Entry ID · {entry.id}</span>
              </details>
              <div className="actor-catalog-actions">
                <button className="ghost-button" type="button" disabled={!props.canEdit}
                  title={"Add " + entry.name + " to " + props.actor.name} onClick={() => void props.onAdd(entry)}>
                  <Plus size={14} /> Add
                </button>
                {purchasable && <>
                  <label>
                    <span>{bundle > 1 ? "Packs" : "Qty"}</span>
                    <input aria-label={entry.name + " purchase quantity"} type="number" inputMode="numeric" min={1} max={99} step={1}
                      value={draft} aria-invalid={!valid} disabled={!props.canEdit} onChange={(event) => {
                        const value = event.currentTarget.value;
                        setQuantities((current) => ({ ...current, [entry.id]: value }));
                      }} />
                  </label>
                  <button className="ghost-button" type="button" disabled={!props.canEdit || !valid}
                    onClick={() => void props.onPurchase(entry, quantity)}>
                    <Boxes size={14} /> Purchase
                  </button>
                </>}
              </div>
              {entry.data.costGp !== undefined && <p className="actor-catalog-cost">
                {formatGp(cost)}{bundle > 1 ? " per pack of " + bundle : " each"}
                {bundle > 1 && valid && " · " + formatNumber(bundle * quantity) + " shots"}
                {purchasable && (valid ? " · " + formatGp(cost * quantity) + " total" : " · Choose a quantity from 1 to 99")}
              </p>}
            </article>
          );
        })}
      </div>
      {more && <button type="button" className="ghost-button" onClick={() => advance(visible.page + 1)}>Next page <ChevronRight size={15} /></button>}
    </section>
  );
}
