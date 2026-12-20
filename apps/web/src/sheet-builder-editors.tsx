import type { DeclarativeSystemRoll } from "@open-tabletop/core";
import {
  ArrowDown, ArrowUp, CheckSquare, Dices, Hash, ListFilter, Plus, Trash2, Type, X,
} from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import {
  fieldKind, fieldNames, linkedRolls, makeField, makeRoll, moveEntry, nextKey, sheetDice,
  sheetLimits, systemKey, type FieldKind, type SheetDraft, type SheetField,
} from "./sheet-builder-model.js";

export interface DraftEditorProps {
  draft: SheetDraft;
  change(next: SheetDraft, group?: string): void;
}

interface ListEditorProps extends DraftEditorProps {
  selected?: string;
  select(key: string): void;
}

const fieldIcons = { integer: Hash, string: Type, choice: ListFilter, boolean: CheckSquare };
const fieldKinds = Object.keys(fieldNames) as FieldKind[];

export function SystemEditor({ draft, change }: DraftEditorProps) {
  return <div className="sb-stack">
    <div className="sb-title"><h3>Name your system</h3></div>
    <label>System name
      <input value={draft.name} maxLength={120} placeholder="Harbor Lights" onChange={(event) => {
        const name = event.target.value;
        const automatic = !draft.id || draft.id === systemKey(draft.name);
        change({ ...draft, name, id: automatic ? systemKey(name) : draft.id }, "name");
      }} />
    </label>
    <div className="sb-two">
      <label>System ID
        <input value={draft.id} maxLength={64} spellCheck={false} autoCapitalize="none"
          onChange={(event) => change({ ...draft, id: event.target.value }, "id")} />
      </label>
      <label>Version
        <input value={draft.version} maxLength={64} spellCheck={false}
          onChange={(event) => change({ ...draft, version: event.target.value }, "version")} />
      </label>
    </div>
    <p>The ID follows the name until you customize it. Keep the ID for updates and increase the version. Each registered version stays fixed.</p>
    <div className="sb-paper">
      <h4>From sketch to play</h4>
      <ol>
        <li>Choose fields, starting values and limits.</li>
        <li>Add rolls that use those values or spend resources.</li>
        <li>Practice locally. Then save a file or register the version for your table.</li>
      </ol>
    </div>
  </div>;
}

function WholeNumber({ label, value, change, min, max }: {
  label: string; value: number; change(next: number): void; min?: number; max?: number;
}) {
  return <label>{label}
    <input type="number" step={1} min={min} max={max} value={Number.isFinite(value) ? value : ""}
      onChange={(event) => change(event.target.valueAsNumber)} />
  </label>;
}

function ListControls({ item, index, count, move, remove, locked }: {
  item: "field" | "roll"; index: number; count: number; locked?: boolean; move(offset: -1 | 1): void; remove(): void;
}) {
  return <div className="sb-title">
    <span className="sb-eyebrow">{item} {index + 1} of {count}</span>
    <div className="sb-inline">
      <button type="button" className="icon-button" aria-label={"Move " + item + " up"} disabled={index === 0} onClick={() => move(-1)}>
        <ArrowUp size={15} aria-hidden="true" />
      </button>
      <button type="button" className="icon-button" aria-label={"Move " + item + " down"} disabled={index === count - 1} onClick={() => move(1)}>
        <ArrowDown size={15} aria-hidden="true" />
      </button>
      <button type="button" className="icon-button" aria-label={"Remove " + item} title={"Remove " + item} disabled={locked} onClick={remove}>
        <Trash2 size={15} aria-hidden="true" />
      </button>
    </div>
  </div>;
}

function useListSelection(selected?: string) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!list.current || !selected) return;
    const current = list.current.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (current) list.current.scrollTop = Math.max(0, current.offsetTop - list.current.clientHeight + current.offsetHeight);
  }, [selected]);
  return list;
}

interface FieldChanges {
  field: SheetField;
  update(patch: Partial<SheetField>, group?: string): void;
}

function ChoiceEditor({ field, update }: FieldChanges) {
  const { schema, value } = field;
  if (schema.type !== "string" || !schema.enum) return null;
  const options = schema.enum;
  const maxLength = schema.maxLength;
  function apply(next: string[], selected: string, group?: string) {
    update({ value: selected, schema: { type: "string", maxLength, enum: next } }, group);
  }
  return <>
    <div className="sb-two">
      <label>Starting choice
        <select value={String(value)} onChange={(event) => update({ value: event.target.value })}>
          {options.map((text, index) => <option key={index} value={text}>{text}</option>)}
        </select>
      </label>
      <WholeNumber label="Text limit" value={schema.maxLength} min={1} max={sheetLimits.text}
        change={(maxLength) => update({ schema: { ...schema, maxLength } }, "limit")} />
    </div>
    <div className="sb-options">
      {options.map((text, index) => <div className="sb-inline" key={index}>
        <input aria-label={"Choice " + (index + 1)} maxLength={sheetLimits.text} value={text} onChange={(event) => {
          const next = event.target.value;
          apply(options.map((item, i) => i === index ? next : item), value === text ? next : String(value), "choice-" + index);
        }} />
        <button type="button" className="icon-button" aria-label={"Remove choice " + (index + 1)} disabled={options.length <= 2}
          onClick={() => {
            const next = options.filter((_, i) => i !== index);
            apply(next, value === text ? next[0]! : String(value));
          }}>
          <X size={15} aria-hidden="true" />
        </button>
      </div>)}
    </div>
    <button type="button" className="ghost-button" disabled={options.length >= sheetLimits.choices}
      onClick={() => apply([...options, ""], String(value))}><Plus size={15} aria-hidden="true" />Add choice</button>
  </>;
}

function StartingValue({ field, update }: FieldChanges) {
  const { schema } = field;
  if (schema.type === "boolean") return <label className="sb-check">
    <input type="checkbox" checked={field.value === true} onChange={(event) => update({ value: event.target.checked })} />Checked at creation
  </label>;
  if (schema.type === "string" && schema.enum) return <ChoiceEditor field={field} update={update} />;
  if (schema.type === "string") return <>
    <label>Starting text
      <input value={String(field.value)} maxLength={sheetLimits.text} onChange={(event) => update({ value: event.target.value }, "value")} />
    </label>
    <WholeNumber label="Text limit" value={schema.maxLength} min={1} max={sheetLimits.text}
      change={(maxLength) => update({ schema: { ...schema, maxLength } }, "limit")} />
  </>;
  return <div className="sb-three">
    <WholeNumber label="Minimum" value={schema.minimum} change={(minimum) => update({ schema: { ...schema, minimum } }, "lower")} />
    <WholeNumber label="Starting value" value={Number(field.value)} change={(value) => update({ value }, "value")} />
    <WholeNumber label="Maximum" value={schema.maximum} change={(maximum) => update({ schema: { ...schema, maximum } }, "upper")} />
  </div>;
}

export function FieldsEditor({ draft, change, selected, select }: ListEditorProps) {
  const { fields } = draft;
  const current = fields.find((item) => item.path[0] === selected) ?? fields[0];
  const key = current?.path[0] ?? "";
  const index = current ? fields.indexOf(current) : -1;
  const used = current ? linkedRolls(draft, key) : [];
  const list = useListSelection(key);
  function update(patch: Partial<SheetField>, group?: string) {
    change({ ...draft, fields: fields.map((item) => item === current ? { ...item, ...patch } : item) }, group && key + "/" + group);
  }
  return <div className="sb-stack">
    <div className="sb-title">
      <h3>Sheet fields</h3>
      <button type="button" className="ghost-button" disabled={fields.length >= sheetLimits.fields} onClick={() => {
        const id = nextKey("field", fields.map((row) => row.path[0]));
        change({ ...draft, fields: [...fields, makeField(id, "integer")] });
        select(id);
      }}><Plus size={16} aria-hidden="true" />Add field</button>
    </div>
    {current ? <>
      <div className="sb-items" role="group" aria-label="Choose a field" ref={list}>
        {fields.map((item) => {
          const Icon = fieldIcons[fieldKind(item)];
          return <button type="button" key={item.path[0]} aria-pressed={current === item} onClick={() => select(item.path[0])}>
            <Icon size={15} aria-hidden="true" /><span>{item.label.trim() || "New field"}</span>
          </button>;
        })}
      </div>
      <div className="sb-paper">
        <ListControls item="field" index={index} count={fields.length} locked={!!used.length}
          move={(offset) => { select(key); change({ ...draft, fields: moveEntry(fields, index, offset) }); }}
          remove={() => {
            if (used.length) return;
            const next = fields.filter((row) => row !== current);
            change({ ...draft, fields: next });
            select((next[index] ?? next[index - 1])?.path[0] ?? "");
          }} />
        <div className="sb-two">
          <label>Field label
            <input value={current.label} maxLength={128} placeholder="Resolve" onChange={(event) => update({ label: event.target.value }, "label")} />
          </label>
          <label>Field type
            <select value={fieldKind(current)} disabled={!!used.length} onChange={(event) => update({
              ...makeField(key, event.target.value as FieldKind, current.label), editable: current.editable,
            })}>
              {fieldKinds.map((kind) => <option key={kind} value={kind}>{fieldNames[kind]}</option>)}
            </select>
          </label>
        </div>
        <StartingValue field={current} update={update} />
        <label className="sb-check"><input type="checkbox" checked={current.editable} onChange={(event) => update({ editable: event.target.checked })} />
          Editable on the character sheet</label>
        {used.length > 0 && <p>Used by {used.map((row) => row.label || "a new roll").join(", ")}. Unlink this field from those rolls before removing it or changing its type.</p>}
      </div>
    </> : <p>Start with a number, a short description, a menu of choices or a checkbox.</p>}
  </div>;
}

export function RollsEditor({ draft, change, selected, select }: ListEditorProps) {
  const { rolls } = draft;
  const current = rolls.find((row) => row.id === selected) ?? rolls[0];
  const index = current ? rolls.indexOf(current) : -1;
  const numbers = draft.fields.filter((field) => field.schema.type === "integer");
  const resources = numbers.filter((field) => field.schema.type === "integer" && field.schema.minimum >= 0 && field.schema.maximum > field.schema.minimum);
  const list = useListSelection(current?.id);
  function update(patch: Partial<DeclarativeSystemRoll>, group?: string) {
    change({ ...draft, rolls: rolls.map((row) => row === current ? { ...row, ...patch } : row) }, group && current?.id + "/" + group);
  }
  return <div className="sb-stack">
    <div className="sb-title">
      <h3>Quick rolls</h3>
      <button type="button" className="ghost-button" disabled={rolls.length >= sheetLimits.rolls} onClick={() => {
        const id = nextKey("roll", rolls.map((row) => row.id));
        change({ ...draft, rolls: [...rolls, makeRoll(id)] });
        select(id);
      }}><Plus size={16} aria-hidden="true" />Add roll</button>
    </div>
    {current ? <>
      <div className="sb-items" role="group" aria-label="Choose a roll" ref={list}>
        {rolls.map((roll) => <button type="button" key={roll.id} aria-pressed={current === roll} onClick={() => select(roll.id)}>
          <Dices size={15} aria-hidden="true" /><span>{roll.label.trim() || "New roll"}</span>
        </button>)}
      </div>
      <div className="sb-paper">
        <ListControls item="roll" index={index} count={rolls.length}
          move={(offset) => { select(current.id); change({ ...draft, rolls: moveEntry(rolls, index, offset) }); }}
          remove={() => {
            const next = rolls.filter((row) => row !== current);
            change({ ...draft, rolls: next });
            select((next[index] ?? next[index - 1])?.id ?? "");
          }} />
        <label>Roll label
          <input value={current.label} maxLength={128} placeholder="Hold the line" onChange={(event) => update({ label: event.target.value }, "label")} />
        </label>
        <div className="sb-three">
          <WholeNumber label="Dice count" value={current.dice.count} min={1} max={sheetLimits.count}
            change={(count) => update({ dice: { ...current.dice, count } }, "count")} />
          <label>Die
            <select value={current.dice.sides} onChange={(event) => {
              const sides = sheetDice.find((value) => value === Number(event.target.value))!;
              update({ dice: { ...current.dice, sides } });
            }}>
              {sheetDice.map((sides) => <option key={sides} value={sides}>d{sides}</option>)}
            </select>
          </label>
          <WholeNumber label="Fixed bonus" value={current.dice.bonus}
            change={(bonus) => update({ dice: { ...current.dice, bonus } }, "bonus")} />
        </div>
        <fieldset className="sb-modifiers">
          <legend>Add sheet values · {current.dice.addFields.length}/{sheetLimits.modifiers}</legend>
          {!numbers.length && <p>Add a number field to use a modifier.</p>}
          {numbers.map((field) => {
            const present = current.dice.addFields.some(([key]) => key === field.path[0]);
            return <label className="sb-check" key={field.path[0]}>
              <input type="checkbox" checked={present} disabled={!present && current.dice.addFields.length >= sheetLimits.modifiers}
                onChange={() => update({ dice: { ...current.dice, addFields: present
                  ? current.dice.addFields.filter(([key]) => key !== field.path[0]) : [...current.dice.addFields, field.path] } })} />
              {field.label.trim() || "New field"}
            </label>;
          })}
        </fieldset>
        <div className="sb-two">
          <label>Spend resource
            <select value={current.cost?.path[0] ?? ""} onChange={(event) => update({
              cost: event.target.value ? { path: [event.target.value], amount: 1 } : undefined,
            })}>
              <option value="">No cost</option>
              {current.cost && !resources.some((field) => field.path[0] === current.cost?.path[0]) &&
                <option value={current.cost.path[0]}>Check resource limits</option>}
              {resources.map((field) => <option key={field.path[0]} value={field.path[0]}>{field.label || "New field"}</option>)}
            </select>
          </label>
          {current.cost && <WholeNumber label="Cost per roll" min={1} value={current.cost.amount}
            change={(amount) => update({ cost: { path: current.cost!.path, amount } }, "amount")} />}
        </div>
        {current.cost && <p>Each roll spends the cost, even on a low result. The balance must stay within its limits.</p>}
        {!resources.length && <p>For costs, add a number field with a minimum of zero or more.</p>}
      </div>
    </> : <p>Choose a fixed number of dice. Add up to four values from the sheet or spend a resource as part of each roll.</p>}
  </div>;
}
