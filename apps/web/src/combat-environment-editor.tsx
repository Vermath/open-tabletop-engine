import { useId } from "react";
import { damageTypes } from "./typed-damage-plan.js";
import { titleCaseLabel } from "./sheet-format.js";
import { floodExample, type EnvironmentDraft } from "./combat-environment-draft.js";

interface EditorProps {
  draft: EnvironmentDraft;
  update(value: EnvironmentDraft): void;
  round: number;
  clean: boolean;
  stale: boolean;
  disabled: boolean;
  conflict: boolean;
  save(): void;
  discard(): void;
}

export function EnvironmentEditor({ draft, update, round, clean, stale, disabled, conflict, save, discard }: EditorProps) {
  const prefix = useId();
  const { options } = draft;
  const change = (patch: Partial<EnvironmentDraft>) => update({ ...draft, ...patch });
  const incomplete = !draft.name.trim() || !draft.description.trim() || options.some(
    (row) => !row.name.trim() || !row.description.trim() || (row.damage && !row.damage.formula.trim()),
  );
  return <form aria-label="Environment editor" className="advanced-mechanics-form" onSubmit={(event) => {
    event.preventDefault();
    if (!disabled && !conflict && !incomplete && !stale) save();
  }}>
    <div className="wide combatant-header">
      <strong>{draft.source ? "Edit mechanic" : "New mechanic"}</strong>
      {clean && <button type="button" className="ghost-button small" disabled={disabled}
        onClick={() => update(floodExample())}>Use flood example</button>}
    </div>
    <label htmlFor={prefix + "-kind"}><span>Kind</span>
      <select id={prefix + "-kind"} disabled={disabled} value={draft.kind}
        onChange={(event) => change({ kind: event.target.value as EnvironmentDraft["kind"] })}>
        <option value="lair_action">Lair action</option><option value="regional_effect">Regional effect</option>
      </select>
    </label>
    <label htmlFor={prefix + "-visibility"}><span>Visibility</span>
      <select id={prefix + "-visibility"} disabled={disabled} value={draft.visibility}
        onChange={(event) => change({ visibility: event.target.value as EnvironmentDraft["visibility"] })}>
        <option value="gm_only">GM only</option><option value="public">Public</option>
      </select>
    </label>
    {draft.visibility === "public" && <small className="wide">Everyone will see this description, all choices and future triggers. Earlier private uses stay private.</small>}
    <label className="wide" htmlFor={prefix + "-name"}><span>Name</span>
      <input id={prefix + "-name"} required disabled={disabled} maxLength={120} value={draft.name}
        onChange={(event) => change({ name: event.target.value })} />
    </label>
    <label className="wide" htmlFor={prefix + "-description"}><span>Description</span>
      <textarea id={prefix + "-description"} required disabled={disabled} maxLength={2000} value={draft.description}
        onChange={(event) => change({ description: event.target.value })} />
    </label>
    <label htmlFor={prefix + "-timing"}><span>Timing</span>
      <select id={prefix + "-timing"} disabled={disabled} value={draft.timing}
        onChange={(event) => change({ timing: event.target.value as EnvironmentDraft["timing"] })}>
        <option value="initiative_count">Initiative count</option><option value="round_start">Round start</option>
        <option value="round_end">Round end</option><option value="manual">Manual</option>
      </select>
    </label>
    {draft.timing === "initiative_count" && <label htmlFor={prefix + "-initiative"}><span>Initiative</span>
      <input id={prefix + "-initiative"} type="number" required min={-1000} max={1000} step="any" value={draft.count}
        disabled={disabled} onChange={(event) => change({ count: event.target.value })} />
    </label>}
    {draft.timing !== "manual" && <>
      <label><span>First round</span><input type="number" disabled={disabled} min={1} max={1000000} value={draft.firstRound}
        placeholder={"Current (" + round + ")"} onChange={(event) => change({ firstRound: event.target.value })} /></label>
      <label><span>Every N rounds</span><input type="number" disabled={disabled} required min={1} max={1000000} value={draft.interval}
        onChange={(event) => change({ interval: event.target.value })} /></label>
    </>}
    {options.map((option, index) => {
      const set = (patch: Partial<typeof option>) => change({ options: options.map((row, i) => i === index ? { ...row, ...patch } : row) });
      return <fieldset className="wide admin-item operator-item" disabled={disabled} key={option.id ?? index}>
        <legend>Choice {index + 1}</legend>
        <label><span>Choice name</span><input required maxLength={120} value={option.name}
          onChange={(event) => set({ name: event.target.value })} /></label>
        <label><span>What happens</span><textarea required maxLength={1000} value={option.description}
          onChange={(event) => set({ description: event.target.value })} /></label>
        <label className="check-row">
          <input type="checkbox" checked={!!option.damage} onChange={(event) =>
            set({ damage: event.target.checked ? { formula: "1d6", damageType: "fire" } : undefined })} />
          <span>Offer a damage review</span>
        </label>
        {option.damage && <>
          <label><span>Damage dice or amount</span><input required maxLength={500} value={option.damage.formula} placeholder="2d6+3"
            onChange={(event) => set({ damage: { ...option.damage!, formula: event.target.value } })} /></label>
          <label><span>Damage type</span><select value={option.damage.damageType}
            onChange={(event) => set({ damage: { ...option.damage!, damageType: event.target.value } })}>
            {damageTypes.map((type) => <option key={type} value={type}>{titleCaseLabel(type)}</option>)}
          </select></label>
          <small>Use positive dice or numbers. Pick recipients after triggering. No HP changes automatically.</small>
        </>}
        <button type="button" className="ghost-button small" onClick={() => change({ options: options.filter((_, i) => i !== index) })}>
          Remove choice {index + 1}
        </button>
      </fieldset>;
    })}
    <button type="button" className="ghost-button wide" disabled={disabled || options.length >= 20}
      onClick={() => change({ options: [...options, { name: "", description: "" }] })}>Add choice</button>
    {stale && <div className="wide admin-list">
      <small role="alert">The original changed or was deleted. Keep this as a new draft or discard it to review the current rule.</small>
      <button className="ghost-button small" type="button" disabled={disabled} onClick={() => change({ source: undefined, visibility: "gm_only" })}>
        Keep as new private draft
      </button>
    </div>}
    <button className="primary-button" type="submit" disabled={disabled || incomplete || stale || conflict}>
      {draft.source ? "Save mechanic" : "Add mechanic"}
    </button>
    {!clean && <button type="button" className="ghost-button" disabled={disabled} onClick={discard}>Discard draft</button>}
  </form>;
}
