import type { LibraryCatalog, LibraryCopyKind, LibraryItem } from "@open-tabletop/api-contracts";
import { libraryCopyLimits } from "@open-tabletop/api-contracts/library-copy";
import { BookOpen, ChevronLeft, ChevronRight, Dices, FileText, GalleryHorizontalEnd, Image, Link2, Map, Search, Swords, X } from "lucide-react";
import { useState } from "react";
import {
  byteLimit, itemKey, kindNames, kinds, selectionLimit, toggleChoice, type Choice, type selectionInfo,
} from "./library-copy-selection.js";
import { formatStorageBytes } from "./sheet-format.js";

const icons = { scene: Map, handout: FileText, journal: BookOpen, encounter: Swords, image: Image, table: Dices, deck: GalleryHorizontalEnd };
export function ItemIcon({ kind }: { kind: LibraryCopyKind }) {
  const Icon = icons[kind];
  return <span className="library-icon" data-kind={kind}><Icon size={17} aria-hidden="true" /></span>;
}

type Props = {
  catalog: LibraryCatalog;
  choices: Choice[];
  choose(choices: Choice[]): void;
  credit: string;
  setCredit(text: string): void;
  info: ReturnType<typeof selectionInfo>;
  selectedOnly: boolean;
  showSelected(selected: boolean): void;
};

const pageSize = 45;
export function LibraryPicker({ catalog, choices, choose, credit, setCredit, info, selectedOnly, showSelected }: Props) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(0);
  const [added, setAdded] = useState<{ before: Choice[]; after: Choice[] }>();
  const { group } = info;
  const otherUnavailable = catalog.unavailable - (catalog.unavailableEncounters ?? 0);
  const term = query.trim().toLowerCase();
  const matches = catalog.items.filter((item) => (!kind || item.kind === kind) && (!term || item.name.toLowerCase().includes(term)));
  const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const visiblePage = Math.min(page, lastPage);
  const toggle = (item: LibraryItem) => choose(toggleChoice(choices, item));
  const full = choices.length === selectionLimit;
  const checkbox = (item: LibraryItem, related = false) => {
    const checked = info.chosen.has(itemKey(item));
    return <input type="checkbox" checked={checked} disabled={!checked && full}
      aria-label={`${related ? "Linked " : ""}${kindNames[item.kind]} · ${item.name}`} onChange={() => toggle(item)} />;
  };
  return <>
    <div className="library-tabs" role="group" aria-label="Choose or manage items">
      <button type="button" aria-pressed={!selectedOnly} onClick={() => showSelected(false)}>Library</button>
      <button type="button" aria-pressed={selectedOnly} onClick={() => showSelected(true)}>Selection ({choices.length})</button>
    </div>
    <div className="library-columns" data-selection={selectedOnly}>
      <section aria-label="Source library" className="library-browse">
        <div className="library-filters">
          <label><Search size={16} aria-hidden="true" /><input aria-label="Search library" placeholder="Search by name" type="search" value={query}
            onChange={(event) => { setQuery(event.target.value); setPage(0); }} /></label>
          <select aria-label="Item type" value={kind} onChange={(event) => { setKind(event.target.value); setPage(0); }}>
            <option value="">All types</option>
            {kinds.map((type) => <option key={type} value={type}>{kindNames[type]}s</option>)}
          </select>
        </div>
        <div className="library-row library-count">
          <small aria-live="polite">{matches.length} {matches.length === 1 ? "item" : "items"}</small>
          {lastPage > 0 && <span className="library-row">
            <button type="button" aria-label="Previous results" className="icon-button" disabled={!visiblePage} onClick={() => setPage(visiblePage - 1)}><ChevronLeft size={15} /></button>
            <small>{visiblePage + 1} / {lastPage + 1}</small>
            <button type="button" aria-label="Next results" className="icon-button" disabled={visiblePage === lastPage} onClick={() => setPage(visiblePage + 1)}><ChevronRight size={15} /></button>
          </span>}
        </div>
        <div className="library-scroll" key={kind + "-" + query + "-" + visiblePage}>
          {matches.slice(visiblePage * pageSize, (visiblePage + 1) * pageSize).map((item) =>
            <label key={itemKey(item)} className="library-item" data-chosen={info.chosen.has(itemKey(item))}>
              {checkbox(item)}
              <ItemIcon kind={item.kind} />
              <span><strong>{item.name}</strong><small>{kindNames[item.kind]} · {item.summary}
                {item.image && " · " + formatStorageBytes(item.image.sizeBytes)}</small></span>
              {!!item.dependencies.length && <small>{item.dependencies.length} linked</small>}
            </label>)}
          {!matches.length && <p>{catalog.items.length ? "Try a different name or type." : "This campaign has no items available to copy."}</p>}
          {!!catalog.unavailableEncounters && <p>Skipped {catalog.unavailableEncounters} encounter {catalog.unavailableEncounters === 1 ? "plan" : "plans"}. A saved roster must match the destination system and its current threat catalog.</p>}
          {otherUnavailable > 0 && <p>{otherUnavailable} unavailable. Images need a clean, managed PNG, JPEG or WebP file. Maps and definitions must meet current limits.</p>}
        </div>
      </section>
      <section className="library-cart" aria-label="Selected copies">
        <div className="library-row">
          <h3>Selection <small>{choices.length} / {selectionLimit}</small></h3>
          {choices.length > 0 && <button type="button" className="ghost-button" onClick={() => choose([])}>Clear</button>}
        </div>
        <div className="library-scroll">
          {!choices.length && <div className="library-empty">
            <p>Choose an item to see its links. Add related material together or select just the records you need.</p>
            <p>New copies get independent names and private settings. The source stays intact.</p>
          </div>}
          {added?.after === choices && <div className="library-row library-group">
            <small role="status">Added {choices.length - added.before.length} linked {choices.length - added.before.length === 1 ? "item" : "items"}</small>
            <button type="button" className="ghost-button" onClick={() => choose(added.before)}>Undo linked items</button>
          </div>}
          {group.problem && <p className="library-group">{group.problem}</p>}
          {group.extra && group.extra.length > 0 && <div className="library-group">
            <button type="button" className="ghost-button" onClick={() => {
              setAdded({ before: choices, after: group.result });
              choose(group.result);
            }}><Link2 size={15} aria-hidden="true" /> Add linked items ({group.extra.length})</button>
            <small>Includes nested links and map suggestions</small>
            <small>{group.extra.map(({ item }) => item.name).join(" · ")}</small>
          </div>}
          {choices.map(({ item, name }, index) => <div key={itemKey(item)} className="library-name">
            <ItemIcon kind={item.kind} />
            <input aria-label={"Copy name for " + item.name} value={name ?? item.name} placeholder={item.name} maxLength={160}
              onChange={(event) => choose(choices.map((entry, i) => i === index ? { item, name: event.target.value } : entry))} />
            <button type="button" className="icon-button" aria-label={"Remove " + item.name} onClick={() => toggle(item)}><X size={15} /></button>
          </div>)}
          {info.linked.length > 0 && <div className="library-dependencies">
            <strong>Linked items</strong>
            <p>Only checked links are kept. Encounter maps are optional, separate copies. Shared images are copied once.</p>
            {info.linked.map(({ item, relations }) => <label key={itemKey(item)} className="library-item">
              {checkbox(item, true)}
              <span><strong>{item.name}</strong><small>{kindNames[item.kind]} · {relations.join(", ")}</small></span>
            </label>)}
          </div>}
        </div>
        <div className="library-credit">
          {full && <p>Selection full. Remove an item to add another.</p>}
          {info.bytes > 0 && <small className={info.bytes > byteLimit ? "library-alert" : undefined}>{formatStorageBytes(info.bytes)} of 48 MiB in original images</small>}
          <label>Source credit
            <input value={credit} onChange={(event) => setCredit(event.target.value)} maxLength={libraryCopyLimits.credit}
              placeholder="Creator and terms, or my original work" />
          </label>
          <small>Saved in a private journal with known license notices.</small>
        </div>
      </section>
    </div>
  </>;
}
