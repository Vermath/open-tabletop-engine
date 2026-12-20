import type { RollableTableEntry } from "@open-tabletop/core";
import { useState } from "react";
import { tableOdds } from "./rollable-table-odds.js";

const palette = ["--teal", "--accent-strong", "--turn-next", "--red", "--arcane", "--brass"];
const ink = (index: number) => `var(${palette[index % palette.length]})`;

export function TablePreview({ entries, heading }: { entries: RollableTableEntry[]; heading: string }) {
  const { outcomes, total, incomplete, duplicates } = tableOdds(entries);
  const [focus, setFocus] = useState(0);
  const [selected, select] = useState<number>();
  const [hovered, hover] = useState<number>();
  const active = outcomes[hovered ?? selected ?? -1];
  let offset = 0;
  return <section className="rollable-preview" aria-label="First draw odds">
    <header>
      <div className="rollable-ring" aria-hidden="true">
        <svg viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="41" fill="none" stroke="var(--line)" strokeWidth={8} />
          {outcomes.map((item, i) => {
            const start = offset;
            offset += item.weight;
            return <circle key={item.text} cx="50" cy="50" r="41" fill="none" stroke={ink(i)}
              strokeWidth={item === active ? 12 : 8} opacity={active && item !== active ? 0.44 : 1}
              pathLength={total} strokeDasharray={item.weight + " " + (total - item.weight)}
              strokeDashoffset={-start} transform="rotate(-90 50 50)" />;
          })}
        </svg>
        <strong>{active?.chance ?? (total ? "d" + total : "—")}</strong>
      </div>
      <div>
        <span className="rollable-kicker">First draw</span>
        <h3>{heading}</h3>
        <p>{outcomes.length} distinct · {total} total weight</p>
        {active && <p>{active.weight} of {total} chances</p>}
      </div>
    </header>
    {incomplete > 0 && <p>{total ? "Incomplete results are left out of these odds." : "Add a result and weight to see your odds."}</p>}
    {duplicates > 0 && <p>Matching results share one probability.</p>}
    {total > 0 && <>
      <ol aria-label="Outcome probabilities" onMouseLeave={() => hover(undefined)}>
        {outcomes.map((item, i) => <li key={item.text}>
          <button type="button" aria-pressed={selected === i} tabIndex={Math.min(focus, outcomes.length - 1) === i ? 0 : -1}
            onMouseEnter={() => hover(i)} onFocus={() => setFocus(i)} onClick={() => select(selected === i ? undefined : i)}
            onKeyDown={(event) => {
              const next = event.key === "ArrowDown" ? i + 1 : event.key === "ArrowUp" ? i - 1 : event.key === "Home" ? 0 : event.key === "End" ? outcomes.length - 1 : undefined;
              if (next === undefined) return;
              event.preventDefault();
              const position = (next + outcomes.length) % outcomes.length;
              event.currentTarget.closest("ol")?.querySelectorAll("button")[position]?.focus();
              select(position);
              hover(undefined);
            }}>
            <i style={{ background: ink(i) }} aria-hidden="true" />
            <span>{item.text}</span>
            <strong>{item.chance}</strong>
            <small>Roll {item.ranges.join(", ")} · Weight {item.weight}</small>
          </button>
        </li>)}
      </ol>
      {outcomes.length > 1 && <p>Unique draws remove each result and recalculate the odds before the next pick.</p>}
    </>}
  </section>;
}
