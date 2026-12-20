import { diceChance, type DiceComparison, type DiceDistribution } from "@open-tabletop/dice-engine";
import { ChartColumn, ChevronLeft, ChevronRight, Columns2, Minus, Plus, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { compareChances, d20Choices, diceScoringHint, formulaExamples, fraction, histogram, meanLabel, meetsGoal, percent, poolExamples, previewDice, readTarget, suggestedComparison, suggestedTarget } from "./dice-odds.js";
import "./dice-odds.css";

type Lane = "A" | "B";
interface ChartProps {
  lane: Lane;
  distribution: DiceDistribution;
  comparison: DiceComparison;
  target: number;
  setTarget(value: number): void;
}

const comparisons = { atLeast: "At least", exactly: "Exactly", atMost: "At most" } as const;
const symbols = { atLeast: "≥", exactly: "=", atMost: "≤" } as const;

function FormulaEditor({ lane, formula, error, setFormula }: {
  lane: Lane; formula: string; error?: string; setFormula(value: string): void;
}) {
  const choices = d20Choices(formula);
  const hint = error ? undefined : diceScoringHint(formula);
  const examples = choices
    ? [{ label: "Normal", value: choices.normal }, { label: "Advantage", value: choices.advantage }, { label: "Disadvantage", value: choices.disadvantage }]
    : formulaExamples(formula);
  return (
    <section className="odds-editor" data-lane={lane}>
      <label>
        <span>Formula {lane}</span>
        <input aria-label={`Formula ${lane}`} value={formula} placeholder="1d20+5" spellCheck={false} autoComplete="off"
          aria-invalid={Boolean(error)} aria-describedby={error ? `odds-problem-${lane}` : hint ? `odds-hint-${lane}` : undefined}
          onChange={(event) => setFormula(event.target.value)} />
      </label>
      <div className="odds-variants" role="group" aria-label={`Formula ${lane} options`}>
        {[...examples, ...poolExamples(formula)].map(({ label, value }) => <button key={label} type="button" title={value}
          aria-pressed={choices ? label.toLowerCase() === choices.mode : formula === value}
          onClick={() => setFormula(value)}>{label}</button>)}
      </div>
      {error && <p role="status" className="odds-problem" id={`odds-problem-${lane}`}>{error}</p>}
      {hint && <p className="odds-hint" id={`odds-hint-${lane}`}>{hint}</p>}
    </section>
  );
}

function OddsTable({ lane, distribution, target, comparison, setTarget }: ChartProps) {
  const size = 20;
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const { min, counts } = distribution;
  const pages = Math.ceil(counts.length / size);
  const start = Math.min(page, pages - 1) * size;
  return (
    <details className="odds-table" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>All totals and exact odds</summary>
      {open && <>
        <p>Exact chance of meeting the target</p>
        <code>{fraction(diceChance(distribution, target, comparison))}</code>
        <table aria-label={`Exact outcomes for formula ${lane}`}>
          <thead><tr><th>Total</th><th>Chance</th><th>Exact fraction</th></tr></thead>
          <tbody>{counts.slice(start, start + size).map((favorable, index) => {
            const total = min + start + index;
            const chance = { favorable, outcomes: distribution.outcomes };
            return <tr key={total} data-hit={meetsGoal(total, target, comparison) || undefined}>
              <th scope="row"><button type="button" aria-label={`Set target to ${total}`} aria-pressed={target === total} onClick={() => setTarget(total)}>{total}</button></th>
              <td>{percent(chance)}</td>
              <td><code>{fraction(chance)}</code></td>
            </tr>;
          })}</tbody>
        </table>
        {pages > 1 && <div className="odds-pages">
          <button type="button" className="icon-button" aria-label="Previous totals" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={16} /></button>
          <span>{page + 1} / {pages}</span>
          <button type="button" className="icon-button" aria-label="Next totals" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}><ChevronRight size={16} /></button>
        </div>}
      </>}
    </details>
  );
}

function OddsChart(props: ChartProps) {
  const { lane, distribution, target, comparison, setTarget } = props;
  const { min, max, counts } = distribution;
  const columns = histogram(distribution, target, comparison);
  const chance = diceChance(distribution, target, comparison);
  const exact = fraction(chance);
  const single = diceChance(distribution, target, "exactly");
  const marker = target >= min && target <= max;
  const sliderValue = Math.max(min, Math.min(max, target));
  return (
    <section className="odds-card" data-lane={lane} aria-label={`Formula ${lane} results`}>
      <div className="odds-headline">
        <div>
          <span className="odds-kicker">{lane} · Total {symbols[comparison]} {target}</span>
          <strong>{percent(chance)}</strong>
        </div>
        <div className="odds-stat"><span>Average</span><b>{meanLabel(distribution)}</b></div>
      </div>
      <div className="odds-fraction">{exact.length <= 25 ? `${exact} exact chance` : "See the exact fraction below"}</div>
      <div className="odds-histogram" data-dense={columns.length > 36 || undefined}>
        {columns.map((bar) => <div className="odds-bin" key={bar.low} style={{ flexGrow: bar.width }} aria-hidden="true">
          <div className="odds-bar" style={{ height: `${bar.height}%` }} data-positive={Boolean(bar.mass)}>
            <span style={{ height: `${bar.highlight}%` }} data-positive={Boolean(bar.selected)} />
          </div>
        </div>)}
        {marker && <span className="odds-marker" style={{ left: `${100 * (target - min + 0.5) / counts.length}%` }} aria-hidden="true" />}
        {min !== max && <input
          type="range"
          aria-label={`Set target on chart ${lane}`}
          aria-valuetext={marker ? `Target ${target}. Exactly ${target} has a ${percent(single)} chance.` : `Target ${target} is outside this range of ${min} to ${max}.`}
          min={min} max={max} value={sliderValue} step={1}
          style={{ "--odds-step": `${100 / counts.length}%` } as CSSProperties}
          onChange={(event) => setTarget(event.target.valueAsNumber)}
        />}
      </div>
      <div className="odds-axis">
        <span>{min}</span>
        <span>Exactly {target} · {percent(single)}</span>
        <span>{max}</span>
      </div>
      {counts.length !== columns.length && <p>Bars group nearby totals. The target uses each individual total.</p>}
      {distribution.rerolls && <p>Odds count completed rolls after rerolling the excluded face.</p>}
      <OddsTable {...props} />
    </section>
  );
}

export default function DiceOddsDialog({ initialFormula, onApply, onClose }: {
  initialFormula: string;
  onApply(formula: string): void;
  onClose(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [formula, setFormula] = useState(initialFormula);
  const [second, setSecond] = useState<string>();
  const [comparison, setComparison] = useState<DiceComparison>("atLeast");
  const [editedTarget, setEditedTarget] = useState<string>();
  const comparing = second !== undefined;
  const a = useMemo(() => previewDice(formula), [formula]);
  const b = useMemo(() => second !== undefined ? previewDice(second) : undefined, [second]);
  const text = editedTarget ?? String(suggestedTarget(formula, a.distribution));
  const target = readTarget(text);
  const setTarget = (value: number) => setEditedTarget(String(value));
  const chanceA = target !== undefined && a.distribution ? diceChance(a.distribution, target, comparison) : undefined;
  const chanceB = target !== undefined && b?.distribution ? diceChance(b.distribution, target, comparison) : undefined;
  const difference = chanceA && chanceB ? compareChances(chanceA, chanceB) : undefined;
  const summary = [
    chanceA && `A ${percent(chanceA)}`,
    chanceB && `B ${percent(chanceB)}`,
    difference
  ].filter(Boolean).join(". ");

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog ref={dialog} className="dice-odds" aria-modal="true" aria-labelledby="dice-odds-title" aria-describedby="dice-odds-guidance"
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header>
        <h2 id="dice-odds-title"><ChartColumn size={21} aria-hidden="true" /> Dice odds</h2>
        <button type="button" className="ghost-button small" aria-pressed={comparing} onClick={() => {
          if (!comparing && a.distribution) setEditedTarget(text);
          setSecond(comparing ? undefined : suggestedComparison(formula));
        }}>
          <Columns2 size={15} /> Compare
        </button>
        <button type="button" className="icon-button" aria-label="Close dice odds" onClick={onClose}><X size={17} /></button>
      </header>
      <div className="odds-content">
        <div className="odds-lanes">
          <FormulaEditor lane="A" formula={formula} setFormula={setFormula} error={a.error} />
          {second !== undefined && <FormulaEditor lane="B" formula={second} setFormula={setSecond} error={b?.error} />}
        </div>
        {(a.distribution || b?.distribution) && <>
          <div className="odds-target">
            <select aria-label="Success condition" value={comparison} onChange={(event) => setComparison(event.target.value as DiceComparison)}>
              {Object.entries(comparisons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <div>
              <button type="button" className="icon-button" aria-label="Lower target" disabled={target === undefined || target <= Number.MIN_SAFE_INTEGER} onClick={() => setTarget(Number(text) - 1)}><Minus size={15} /></button>
              <input aria-label="Target total" type="number" step={1} value={text} aria-invalid={target === undefined}
                onChange={(event) => setEditedTarget(event.target.value)} />
              <button type="button" className="icon-button" aria-label="Raise target" disabled={target === undefined || target >= Number.MAX_SAFE_INTEGER} onClick={() => setTarget(Number(text) + 1)}><Plus size={15} /></button>
            </div>
            <span>Set a target here or on the chart. Bright bars count toward success.</span>
          </div>
          <span role="status" className="odds-announcement" aria-live="polite">{target === undefined ? "" : `${comparisons[comparison]} ${target}. ${summary}`}</span>
          {target === undefined ? <p className="odds-problem" role="alert">Enter a whole number for the target.</p> : <>
            {difference && chanceA && chanceB && <div className="odds-difference">
              <span aria-hidden="true">A · {percent(chanceA)}</span>
              <span aria-hidden="true">B · {percent(chanceB)}</span>
              <p>{difference}</p>
            </div>}
            <div className="odds-lanes">
              {a.distribution && <OddsChart key={`a:${formula}`} lane="A" distribution={a.distribution} comparison={comparison} target={target} setTarget={setTarget} />}
              {b?.distribution && <OddsChart key={`b:${second}`} lane="B" distribution={b.distribution} comparison={comparison} target={target} setTarget={setTarget} />}
            </div>
          </>}
        </>}
      </div>
      <footer>
        <p id="dice-odds-guidance">Copy just the formula. Roll separately in the tray.</p>
        <div>
          <button className="primary-button" type="button" disabled={!a.distribution} onClick={() => onApply(formula)}>
            {comparing ? "Use A in tray" : "Use in tray"}
          </button>
          {second !== undefined && <button className="ghost-button" type="button" disabled={!b?.distribution} onClick={() => onApply(second)}>Use B in tray</button>}
        </div>
      </footer>
    </dialog>
  );
}
