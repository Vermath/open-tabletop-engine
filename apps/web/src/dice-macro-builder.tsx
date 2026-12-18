import { macroLimits, macroPromptName, type MacroField } from "@open-tabletop/dice-engine";
import { useRef, useState } from "react";

type Sample = MacroField & { value: number };
interface Choice { source: string; prompt: string; fixed: string }

function expression(choice: Choice, fields: Sample[], max: number) {
  if (choice.source === "ask") {
    const name = macroPromptName(choice.prompt);
    return name ? "{@ask." + name + "}" : undefined;
  }
  if (choice.source === "fixed") {
    const value = Number(choice.fixed);
    return /^\d+$/.test(choice.fixed) && value >= 1 && value <= max ? String(value) : undefined;
  }
  return fields.some((entry) => entry.path === choice.source) ? "{@" + choice.source + "}" : undefined;
}

function Parameter({ label, max, choice, fields, set }: {
  label: string; max: number; choice: Choice; fields: Sample[]; set(value: Choice): void;
}) {
  const sample = fields.find((entry) => entry.path === choice.source);
  return <div className="macro-add">
    <label><span>{label}</span>
      <select value={choice.source} onChange={(event) => set({ ...choice, source: event.target.value })}>
        <option value="ask">Ask each roll</option>
        <option value="fixed">Fixed number</option>
        {fields.length > 0 && <optgroup label="Sheet field">
          {fields.map((field) => <option key={field.path} value={field.path}>{field.label}</option>)}
        </optgroup>}
        {!["ask", "fixed"].includes(choice.source) && !sample && <option value={choice.source} disabled>Missing field</option>}
      </select>
    </label>
    {choice.source === "ask" ? <label><span>{label} prompt</span>
      <input value={choice.prompt} maxLength={macroLimits.name} onChange={(event) => set({ ...choice, prompt: event.target.value })} />
    </label> : choice.source === "fixed" ? <label><span>Number from 1 to {max}</span>
      <input aria-label={"Fixed " + label.toLowerCase()} value={choice.fixed} inputMode="numeric" maxLength={4}
        onChange={(event) => set({ ...choice, fixed: event.target.value })} />
    </label> : <small>{sample ? `Sample value ${sample.value}. Rollers need 1 to ${max}.` : "Choose an available field."}</small>}
  </div>;
}

/** Build a fixed die term with optional numeric slots. The parent validates
 * the resulting formula as a whole before saving it. */
export function DiceMacroBuilder({ fields, apply }: {
  fields: Sample[]; apply(term: string, replace: boolean): void;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const [size, setSize] = useState("10");
  const [rule, setRule] = useState(">=");
  const [count, setCount] = useState({ source: "ask", prompt: "dice", fixed: "6" });
  const [target, setTarget] = useState({ source: "ask", prompt: "target", fixed: "8" });
  const comparison = size === "F" ? "" : rule;
  const sides = size === "%" ? 100 : Number(size);
  const dice = expression(count, fields, macroLimits.dice);
  const face = comparison ? expression(target, fields, sides) : "";
  const term = dice && face !== undefined ? dice + "d" + size + comparison + face : undefined;
  function accept(replace: boolean) {
    if (!term) return;
    if (details.current) details.current.open = false;
    apply(term, replace);
  }
  return <details className="macro-variable-dice" ref={details} onKeyDown={(event) => {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
  }}>
    <summary>Variable dice and pools</summary>
    <div>
      <div className="macro-add">
        <label><span>Die</span>
          <select value={size} onChange={(event) => setSize(event.target.value)}>
            {["4", "6", "8", "10", "12", "20", "%", "F"].map((item) => <option key={item} value={item}>{item === "F" ? "Fate (dF)" : "d" + item}</option>)}
          </select>
        </label>
        <label><span>Scoring</span>
          <select value={comparison} disabled={size === "F"} onChange={(event) => setRule(event.target.value)}>
            <option value="">Add faces</option>
            <option value={">="}>Count at least</option>
            <option value={"<="}>Count at most</option>
          </select>
        </label>
      </div>
      <Parameter label="Dice count" choice={count} max={macroLimits.dice} fields={fields} set={setCount} />
      {comparison && <Parameter label="Target face" choice={target} max={sides} fields={fields} set={setTarget} />}
      <div role="status">{term ? <code>{term}</code> : <small className="macro-invalid">Check the prompt names, fixed numbers and fields.</small>}</div>
      <small>Reuse a prompt name to ask once. Each roller reviews their own numbers.</small>
      <div className="macro-actions">
        <button type="button" className="ghost-button" disabled={!term} onClick={() => accept(false)}>Add to formula</button>
        <button type="button" className="ghost-button" disabled={!term} onClick={() => accept(true)}>Replace formula</button>
      </div>
    </div>
  </details>;
}
