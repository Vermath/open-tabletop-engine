import { Check } from "lucide-react";
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { t } from "./i18n.js";

/** Arrow keys, Home and End move between the cards of a radio group. */
export function navigateCards(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const direction = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1
    : ["ArrowLeft", "ArrowUp"].includes(event.key) ? -1 : 0;
  if (!direction && event.key !== "Home" && event.key !== "End") return;
  const cards = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)'));
  const index = cards.findIndex((card) => card === event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0 : event.key === "End" ? cards.length - 1
    : (index + direction + cards.length) % cards.length;
  cards[next]?.focus();
  cards[next]?.click();
}

export interface CreatorCard {
  id: string;
  name: string;
  summary?: string;
  icon?: ReactNode;
  /** A short label such as "Suggested". */
  tag?: string;
  disabled?: boolean;
}

export function CreatorCards(props: {
  label: string;
  value: string;
  options: readonly CreatorCard[];
  compact?: boolean;
  onChange(id: string): void;
}) {
  const chosen = props.options.some((option) => option.id === props.value && !option.disabled);
  const first = props.options.find((option) => !option.disabled)?.id;
  return <div className={props.compact ? "creator-grid compact" : "creator-grid"} role="radiogroup" aria-label={props.label} onKeyDown={navigateCards}>
    {props.options.map((option) => {
      const selected = option.id === props.value;
      return <button key={option.id} type="button" role="radio" aria-checked={selected} disabled={option.disabled}
        tabIndex={selected || (!chosen && option.id === first) ? 0 : -1} className={selected ? "creator-card selected" : "creator-card"}
        onClick={() => { if (!selected) props.onChange(option.id); }}>
        <strong>{option.icon}{option.name}{selected && <Check className="creator-card-check" aria-hidden="true" size={16} />}</strong>
        {option.summary && <small>{option.summary}</small>}
        {option.tag && <span className="creator-tag">{option.tag}</span>}
      </button>;
    })}
  </div>;
}

/** A titled group of related choices inside a step. */
export function CreatorSection({ title, help, children }: { title: string; help?: ReactNode; children?: ReactNode }) {
  return <section className="creator-section">
    <h4>{title}</h4>
    {help && <p className="creator-note">{help}</p>}
    {children}
  </section>;
}

/** What the current class, species or background gives the character. */
export function CreatorGuide({ title, text, facts, benefits }: {
  title: string;
  text?: string;
  facts: Array<[label: string, value: string | undefined]>;
  benefits: Array<{ name: string; summary?: string }>;
}) {
  return <section className="creator-guide" aria-label={t("About {0}", title)}>
    <h4>{title}</h4>
    {text && <p>{text}</p>}
    <dl>{facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    <ul>{benefits.map((benefit) => <li key={benefit.name}><b>{benefit.name}</b> {benefit.summary}</li>)}</ul>
  </section>;
}

export interface CreatorStep {
  id: string;
  /** What is chosen so far, such as "Orc". */
  pick?: string;
  /** Choices still to make in this step. */
  left: number;
  visited: boolean;
}

export function CreatorSteps({ steps, current, disabled, inert, onOpen }: {
  steps: readonly CreatorStep[];
  current: string;
  disabled: boolean;
  inert?: boolean;
  onOpen(id: string): void;
}) {
  const nav = useRef<HTMLElement>(null);
  // Keep the open step in view when switching from the landscape picker to
  // the horizontal strip or the desktop sidebar.
  useEffect(() => {
    const root = nav.current;
    const step = root?.querySelector<HTMLElement>("[aria-current=step]");
    if (!root || !step) return;
    const reveal = () => {
      if (!step.offsetWidth) return;
      root.scrollLeft = step.offsetLeft - (root.clientWidth - step.offsetWidth) / 2;
      if (step.offsetTop < root.scrollTop) root.scrollTop = step.offsetTop;
      if (step.offsetTop + step.offsetHeight > root.scrollTop + root.clientHeight) {
        root.scrollTop = step.offsetTop + step.offsetHeight - root.clientHeight;
      }
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(root);
    return () => observer.disconnect();
  }, [current]);
  return <nav ref={nav} className="creator-steps" aria-label={t("Creator steps")} inert={inert}>
    <select className="creator-compact-step" aria-label={t("Creator steps")} disabled={disabled} value={current}
      onChange={(event) => {
        // Navigation alone is not an edit to the character draft.
        event.stopPropagation();
        onOpen(event.target.value);
      }}>
      {steps.map((step, index) => <option key={step.id} value={step.id}>
        {t("Step {0} of {1}", index + 1, steps.length)} · {t(step.id)}{step.left > 0 ? " · " + t("{0} left", step.left) : ""}
      </option>)}
    </select>
    {steps.map((step, index) => {
      const active = step.id === current;
      const done = step.visited && !step.left && !active;
      return <button key={step.id} type="button" aria-current={active ? "step" : undefined} disabled={disabled}
        className={active ? "creator-step active" : done ? "creator-step done" : "creator-step"}
        onClick={() => onOpen(step.id)}>
        <span className="creator-step-number" aria-hidden="true">{done ? <Check size={14} /> : index + 1}</span>
        <span className="creator-step-text">
          <span>{t(step.id)}</span>
          {step.left > 0 ? <small className="creator-step-left">{t("{0} left", step.left)}</small>
            : step.pick && <small>{step.pick}</small>}
        </span>
      </button>;
    })}
  </nav>;
}

export interface CreatorCheck {
  id: string;
  label: string;
  detail?: string;
  /** Spoken name when the visible label alone would be ambiguous. */
  name?: string;
  disabled?: boolean;
}

/** Pick a fixed number from a list. The legend says how many are chosen. */
export function CreatorChecks(props: {
  legend: string;
  help?: string;
  options: readonly CreatorCheck[];
  selected: readonly string[];
  capacity: number;
  onToggle(id: string, checked: boolean): void;
}) {
  const helpId = useId();
  const full = props.selected.length >= props.capacity;
  return <fieldset className="creator-skill-choices" aria-describedby={props.help ? helpId : undefined}>
    <legend>{props.legend}</legend>
    {props.help && <p id={helpId} className="creator-note">{props.help}</p>}
    <div className="creator-skill-options">
      {props.options.map((option) => {
        const checked = props.selected.includes(option.id);
        return <label key={option.id}>
          <input type="checkbox" aria-label={option.name} checked={checked} disabled={!checked && (full || option.disabled)}
            onChange={(event) => props.onToggle(option.id, event.target.checked)} />
          <span>{option.label}{option.detail && <small>{option.detail}</small>}</span>
        </label>;
      })}
    </div>
  </fieldset>;
}
