import { Link2, Unlink } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { composingKey, searchKey } from "./player-text.js";
import { linkKey, type ResultLink, type TableLinks, type TableTarget } from "./rollable-table-links.js";
import { useFocusAfterRender } from "./use-focus-after-render.js";

interface Props {
  row: number;
  link?: ResultLink;
  links?: TableLinks;
  expanded: boolean;
  toggle(open: boolean): void;
  choose(link?: ResultLink): void;
}

export function filterTableTargets(choices: readonly TableTarget[], search: string) {
  const term = searchKey(search.trim());
  return term ? choices.filter(choice => searchKey(choice.label).includes(term)) : choices;
}

export function ResultLinkPicker({ row, link, links, expanded, toggle, choose }: Props) {
  const [search, setSearch] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const filter = useRef<HTMLInputElement>(null);
  const records = useRef<HTMLSelectElement>(null);
  const focusNext = useFocusAfterRender();
  const name = useId();
  const target = link && links?.get(link);
  const matches = useMemo(() => expanded && links ? filterTableTargets(links.choices(), search) : [], [links, expanded, search]);

  function display(open: boolean) {
    setSearch("");
    toggle(open);
    focusNext(() => open ? filter.current : button.current);
  }

  function change(next?: ResultLink) {
    choose(next);
    display(false);
  }

  return <div className="rollable-link" onKeyDown={(event) => {
    if (expanded && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      display(false);
    }
  }}>
    <div className="rollable-link-bar">
      <button type="button" ref={button} aria-expanded={expanded}
        aria-label={link ? "Change link for result " + row : "Link result " + row}
        aria-describedby={link ? name : undefined} onClick={() => display(!expanded)}>
        <Link2 size={15} aria-hidden="true" />
        <span id={name}>{link ? target?.label ?? "Link unavailable" : "Link record"}</span>
      </button>
      {link && <button type="button" aria-label={"Remove link for result " + row} title="Remove link"
        onClick={() => change()}><Unlink size={15} aria-hidden="true" /></button>}
    </div>
    {expanded && <div className="rollable-link-search">
      <input ref={filter} type="search" dir="auto" aria-label={"Find a record for result " + row} autoComplete="off"
        placeholder="Filter by name or type" value={search} onChange={(event) => setSearch(event.target.value)}
        onKeyDown={(event) => {
          // Let the IME own Enter and Escape, including the editor's shortcuts.
          if (composingKey(event.nativeEvent)) { event.stopPropagation(); return; }
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.stopPropagation();
          records.current?.focus();
        }} />
      <select ref={records} aria-label={"Record for result " + row} value="" disabled={!matches.length}
        onChange={(event) => {
          const match = matches.find(choice => linkKey(choice.link) === event.target.value);
          if (match) change(match.link);
        }}>
        <option value="" disabled>{matches.length ? "Choose a record" : "No matching records"}</option>
        {matches.slice(0, 100).map(({ link, label }) => <option key={linkKey(link)} value={linkKey(link)}>{label}</option>)}
      </select>
      {matches.length > 100 && <small role="status">Showing the first 100 of {matches.length}. Filter to narrow the list.</small>}
      <small>Only readers with access see the link. Keep private details out of the result text.</small>
    </div>}
  </div>;
}
