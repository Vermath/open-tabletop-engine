import type { Dnd5eSrdSpellClass } from "@open-tabletop/api-contracts";
import type { Actor, Dnd5eSrdSpellPreparationPreviewRequest, Item } from "@open-tabletop/core";
import { X } from "lucide-react";
import { useState } from "react";
import type { RulesCompendiumEntry } from "../actor-sheet-data.js";
import { stringValue } from "../sheet-format.js";
import { classOptions, spellLevelLabel, spellSource } from "./spells.js";
import "./prepare.css";

export type PendingSpell = NonNullable<Dnd5eSrdSpellPreparationPreviewRequest["newClassSpells"]>[number] & { name: string };

interface ClassChoices {
  classes: Dnd5eSrdSpellClass[];
  additions: PendingSpell[];
}

export function ClassCapacity({ classes, additions, selected }: ClassChoices & { selected: Item[] }) {
  if (!classes.length) return null;
  return <div className="prepare-classes">
    {classes.map((profile) => {
      const { className, capacity, timing, replacements } = profile;
      const unknownSource = classes.length > 1 && selected.some((item) => !spellSource(item));
      const count = selected.filter((item) => classes.length === 1 || spellSource(item) === className).length +
        additions.filter((item) => item.className === className).length;
      return <div key={className}>
        <div>
          <strong>{className}</strong>
          <strong>{unknownSource ? "Limit " + capacity : count + " / " + capacity + " selected"}</strong>
        </div>
        <small>{timing === "long-rest" ? "Long Rest" : className + " level"} · {replacements === "any"
          ? "Any number of swaps" : "Up to " + replacements + (replacements === 1 ? " swap" : " swaps")}
          {className === "Wizard" && " · From your spellbook"}</small>
        {!unknownSource && count > capacity && <span role="status">Uncheck {count - capacity} to fit the {className} limit.</span>}
      </div>;
    })}
    {classes.length > 1 && selected.some((item) => !spellSource(item)) &&
      <small>Preview to check which class each spell counts toward.</small>}
  </div>;
}

export function LongRestChoices({ actor, spells, classes, catalog, additions, onChange, allowed }: ClassChoices & {
  actor: Actor;
  spells: Item[];
  catalog: RulesCompendiumEntry[];
  onChange(next: PendingSpell[]): void;
  allowed: boolean;
}) {
  const [className, setClassName] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(5);
  const choices = classes.filter((entry) => entry.canChooseClassSpells);
  const current = choices.find((entry) => entry.className === className) ?? choices[0];
  if (!current && !additions.length) return null;
  const search = query.trim().toLocaleLowerCase();
  const options = current && open && allowed ? classOptions(actor, catalog, spells, current)
    .filter((entry) => !search || [entry.name, entry.summary, stringValue(entry.data.school), spellLevelLabel(entry)]
      .some((value) => value?.toLocaleLowerCase().includes(search))) : [];
  return <>
    {additions.map((spell) => (
      <button key={spell.className + "/" + spell.compendiumEntryId} className="ghost-button prepare-new" type="button"
        aria-label={"Remove " + spell.name + " from " + spell.className + " choices"}
        onClick={() => onChange(additions.filter((item) => item !== spell))}>
        <span>New · {spell.name} · {spell.className}</span><X size={15} aria-hidden="true" />
      </button>
    ))}
    {allowed && current ? <details className="class-catalog" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Browse {choices.length === 1 ? current.className : "class"} spells</summary>
      {open && <div>
        <small>Choose {current.maxSpellLevel > 1 ? "spells from level 1 to " + current.maxSpellLevel : "level 1 spells"}. New spells join your sheet only when you apply the changes.</small>
        {choices.length > 1 && <select aria-label="Class spell list" value={current.className} onChange={(event) => {
          setClassName(event.currentTarget.value);
          setLimit(5);
        }}>{choices.map((entry) => <option key={entry.className}>{entry.className}</option>)}</select>}
        <input type="search" aria-label="Search class spells" placeholder="Name, school or effect" value={query}
          onChange={(event) => { setQuery(event.currentTarget.value); setLimit(5); }} />
        <small role="status">{!catalog.length ? "Class list unavailable. Reopen the Actor panel to try again." :
          options.length ? options.length + (options.length === 1 ? " matching spell" : " matching spells") : search ? "No matches. Try a shorter search." : "All eligible spells are already on your sheet."}</small>
        {options.slice(0, limit).map((entry) => {
          const chosen = additions.find((spell) => spell.className === current.className && spell.compendiumEntryId === entry.id);
          return <label key={entry.id} className="inline-check">
            <input type="checkbox" checked={Boolean(chosen)} aria-label={"Add " + entry.name + " for " + current.className}
              onChange={() => onChange(chosen ? additions.filter((item) => item !== chosen)
                : [...additions, { className: current.className, compendiumEntryId: entry.id, name: entry.name }])} />
            <span>{entry.name}<small>{entry.summary || spellLevelLabel(entry)}</small></span>
          </label>;
        })}
        {limit < options.length && <button type="button" className="ghost-button" onClick={() => setLimit(limit + 10)}>
          Show more spells
        </button>}
      </div>}
    </details> : additions.length > 0 && <small role="status">Choose Finished a Long Rest or remove the new class spells.</small>}
  </>;
}
