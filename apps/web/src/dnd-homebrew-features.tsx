import { homebrewDamageTypes } from "@open-tabletop/api-contracts/dnd-homebrew";
import { useState } from "react";
import { parseNamedFeatures, unparsedLines } from "./dnd-builder-inputs.js";
import { abilityNames, parseCustomFeatureRows } from "./dnd-custom-content-draft.js";
import { NumberField, SelectField, TextAreaField, TextField, choices, numberValue, object, text, title } from "./dnd-homebrew-controls.js";
import { FeatureMechanics, type CreatureChoice } from "./dnd-mechanics-editor.js";

export type SetData = (key: string, value: unknown) => void;

export function FeatureRows({ label, startAt, value, change, pools = [], monsters = [] }: {
  pools?: string[]; monsters?: CreatureChoice[]; label: string; startAt?: number; value: unknown; change(rows: unknown): void;
}) {
  const [confirm, setConfirm] = useState<number>();
  const levels = startAt !== undefined;
  // A draft from before the row editor may be incomplete. Never silently discard
  // its unfinished lines or delimiters when the user first opens the editor.
  if (typeof value === "string" && value.trim()) {
    const parse = levels ? parseCustomFeatureRows : parseNamedFeatures;
    const missing = unparsedLines(value, parse);
    return <fieldset>
      <legend>{label}s</legend>
      <TextAreaField label={levels ? "Level | Name | Description" : "Name and description, separated by a colon"}
        value={value} rows={4} onChange={change} />
      {missing.length !== 0 && <small>Finish each line to switch to separate fields.</small>}
      <button type="button" className="ghost-button small" disabled={missing.length !== 0}
        onClick={() => change(parse(value))}>Edit separate rows</button>
    </fieldset>;
  }
  const rows = Array.isArray(value) ? value.map(object) : [];
  function update(next: unknown[]) {
    setConfirm(undefined);
    change(next);
  }
  return <fieldset>
    <legend>{label}s</legend>
    {rows.map((row, index) => {
      const name = label + " " + (index + 1);
      const edit = (key: string, field: unknown) => update(rows.map((item, i) => i === index ? { ...item, [key]: field } : item));
      const remove = () => update(rows.filter((_, i) => i !== index));
      return <div key={index} className="homebrew-feature">
        {levels && <NumberField label={name + " level"} value={numberValue(row.level, startAt)}
          min={startAt} max={20} onChange={(next) => edit("level", next)} />}
        <TextField label={name + " name"} value={text(row.name)} onChange={(next) => edit("name", next)} required />
        <TextAreaField label={name + " description"} value={text(row.description)}
          onChange={(next) => edit("description", next)} rows={3} required />
        <FeatureRoll name={name} value={row.roll} change={(roll) => edit("roll", roll)} />
        <FeatureMechanics name={name} row={row} pools={pools} monsters={monsters}
          change={(next) => update(rows.map((item, i) => i === index ? next : item))} />
        <div className="row-actions">
          {confirm === index
            ? <>
                <button type="button" className="danger-button small" onClick={remove}>Confirm removal</button>
                <button type="button" className="ghost-button small" onClick={() => setConfirm(undefined)}>Keep row</button>
              </>
            : <button type="button" className="ghost-button small"
                onClick={() => row.name || row.description ? setConfirm(index) : remove()}>Remove {name.toLowerCase()}</button>}
        </div>
      </div>;
    })}
    <button type="button" className="ghost-button" disabled={rows.length >= 100}
      onClick={() => update([...rows, { ...(levels ? { level: startAt } : {}), name: "", description: "" }])}>
      Add {label.toLowerCase()}
    </button>
  </fieldset>;
}

export function MulticlassRequirements({ data, setData }: { data: Record<string, unknown>; setData: SetData }) {
  const rows = Array.isArray(data.multiclassPrerequisites) ? data.multiclassPrerequisites.map(object) : [];
  const change = (rows: unknown[]) => setData("multiclassPrerequisites", rows);
  return <fieldset>
    <legend>Multiclass requirements</legend>
    <small>A character needs at least one requirement here to multiclass into or out of this class.</small>
    <div className="homebrew-options">
      {abilityNames.map((ability) => {
        const row = rows.find((candidate) => candidate.ability === ability);
        return <div key={ability}>
          <label className="check-row">
            <input type="checkbox" checked={!!row} onChange={() =>
              change(row ? rows.filter((other) => other !== row) : [...rows, { ability, minimum: 13 }])} />
            <span>{title(ability)}</span>
          </label>
          {row && <NumberField label={"Minimum " + ability} min={1} max={30} value={numberValue(row.minimum, 13)}
            onChange={(minimum) => change(rows.map((other) => other === row ? { ability, minimum } : other))} />}
        </div>;
      })}
    </div>
    <SelectField label="Scores required" options={choices("all", "any")} value={text(data.multiclassPrerequisiteMode)}
      onChange={(mode) => setData("multiclassPrerequisiteMode", mode)} />
  </fieldset>;
}

function FeatureRoll({ name, value, change }: { name: string; value: unknown; change(next: unknown): void }) {
  const roll = object(value);
  return <>
    <label className="check-row">
      <input type="checkbox" checked={!!value} onChange={({ target }) => change(target.checked
        ? { formula: "1d6", timing: "action", effect: "roll" } : undefined)} />
      <span>{name} adds a roll to Actions</span>
    </label>
    {!!value && <fieldset>
      <legend>{name} action</legend>
      <TextField label="Dice formula" value={text(roll.formula)} required onChange={(formula) => change({ ...roll, formula })} />
      <small>Use one die size with an optional bonus, such as 2d6+1. Track any limits on uses yourself.</small>
      <div className="form-grid">
        <SelectField label="Action cost" value={text(roll.timing)} options={[
          { value: "action", label: "Action" }, { value: "bonus", label: "Bonus action" }, { value: "reaction", label: "Reaction" },
        ]} onChange={(timing) => change({ ...roll, timing })} />
        <SelectField label="Result" value={text(roll.effect)} options={[
          { value: "roll", label: "Roll only" }, ...choices("damage", "healing")
        ]} onChange={(effect) => change({ ...roll, effect, damageType: effect === "damage" ? "force" : undefined })} />
      </div>
      {roll.effect === "damage" && <SelectField label="Damage type" value={text(roll.damageType)} options={choices(...homebrewDamageTypes)}
        onChange={(damageType) => change({ ...roll, damageType })} />}
    </fieldset>}
  </>;
}
