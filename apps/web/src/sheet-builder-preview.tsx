import { Dices, LockKeyhole, RotateCcw } from "lucide-react";
import { useState } from "react";
import { sampleRolls, sampleValue, trySampleRoll, type SampleInputs, type SampleResult } from "./sheet-builder-sample.js";
import type { SheetDraft, SheetField } from "./sheet-builder-model.js";

function SampleField({ field, inputs, change, resource }: {
  field: SheetField;
  resource: boolean;
  inputs: SampleInputs;
  change(value: string | boolean): void;
}) {
  const { path: [key], label, schema, value } = field;
  const current = sampleValue(key, value, inputs);
  const attributes = { "aria-label": "Sample " + (label || "field"), disabled: !field.editable };
  return <label className="sb-sample-field" data-wide={schema.type === "string" && !schema.enum || undefined}>
    <span>{!field.editable && <LockKeyhole aria-label="Read only" size={13} />}{label.trim() || "Untitled"}</span>
    {schema.type === "boolean" ? <input type="checkbox" {...attributes} checked={current === true} onChange={(event) => change(event.target.checked)} />
      : schema.type === "string" ? schema.enum
        ? <select {...attributes} value={String(current)} onChange={(event) => change(event.target.value)}>
          {schema.enum.map((option, index) => <option key={index} value={option}>{option}</option>)}
        </select>
        : <input {...attributes} value={String(current)} maxLength={Math.max(1, schema.maxLength || 1)} onChange={(event) => change(event.target.value)} />
      : <>
        <div className="sb-sample-number">
          <input type="number" {...attributes} min={Number.isFinite(schema.minimum) ? schema.minimum : undefined}
            max={Number.isFinite(schema.maximum) ? schema.maximum : undefined} step={1}
            value={current === "NaN" ? "" : String(current)} onChange={(event) => change(event.target.value)} />
          <small>{schema.minimum || 0}–{schema.maximum || 0}</small>
        </div>
        {resource && schema.maximum > schema.minimum && <meter aria-label={"Sample " + label + " remaining"}
          min={schema.minimum} max={schema.maximum} value={Number(current) || 0} />}
      </>}
  </label>;
}

function RollResult({ result }: { result: SampleResult }) {
  const { roll, total, faces } = result;
  return <div className="sb-result">
    <div>
      <strong>{roll.label}</strong>
      <div className="sb-faces">{faces.map((face, index) => <span key={index}>{face}</span>)}
        {!!roll.modifier && <b>{roll.modifier > 0 ? "+ " : "− "}{Math.abs(roll.modifier)}</b>}
      </div>
      {roll.cost && <small>{roll.cost.label} {roll.cost.before} → {roll.cost.after}</small>}
    </div>
    <strong aria-label={"Total " + total}>{total}</strong>
  </div>;
}

export function SheetBuilderPreview({ draft }: { draft: SheetDraft }) {
  const [inputs, setInputs] = useState<SampleInputs>({});
  const [last, setLast] = useState<SampleResult>();
  const { rolls, problem } = sampleRolls(draft, inputs);
  return <aside className="sb-preview" aria-label="Sheet preview">
    <div className="sb-preview-top">
      <span className="sb-eyebrow"><Dices size={15} aria-hidden="true" />Local preview</span>
      <button type="button" className="ghost-button" disabled={!last && !Object.keys(inputs).length}
        onClick={() => { setLast(undefined); setInputs({}); }}>
        <RotateCcw size={14} aria-hidden="true" />Reset sample
      </button>
    </div>
    <h3>{draft.name.trim() || "Your character sheet"}</h3>
    {!draft.fields.length && <p>Add fields to see the sheet here.</p>}
    <div className="sb-sample-grid">
      {draft.fields.map((field) => <SampleField field={field} key={field.path[0]}
        inputs={inputs} resource={draft.rolls.some((row) => row.cost?.path[0] === field.path[0])}
        change={(value) => { setInputs({ ...inputs, [field.path[0]]: value }); setLast(undefined); }} />)}
    </div>
    <div className="sb-title"><h4>Practice rolls</h4><small>Only on this device</small></div>
    <div role="status" aria-live="polite" aria-atomic="true">
      {problem ? <p>{problem}</p> : last && <RollResult result={last} />}
    </div>
    {!problem && !rolls.length && <p>Add a quick roll to test its dice and cost.</p>}
    <div className="sb-sample-actions">
      {rolls.map((roll) => <button type="button" className="sb-sample-roll" key={roll.id} disabled={!!roll.problem}
        aria-label={"Try " + roll.label} onClick={() => {
          const result = trySampleRoll(roll, inputs);
          setLast(result);
          setInputs(result.inputs);
        }}>
        <Dices size={18} aria-hidden="true" />
        <span><strong>{roll.label}</strong>
          {roll.cost && <small>{roll.problem ?? "Spend " + roll.cost.amount + " " + roll.cost.label}</small>}
        </span>
        <code>{roll.formula}</code>
      </button>)}
    </div>
    <p>Practice uses sample values. Editing your design resets them. Nothing goes to chat.</p>
  </aside>;
}
