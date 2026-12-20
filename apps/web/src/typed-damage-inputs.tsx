import { browserUuid } from "./browser-uuid.js";
import { Crosshair, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { titleCaseLabel } from "./sheet-format.js";
import {
  damageTypes, marksChanged, maxDamageComponents, maxDamageRecipients, ruledDamage, validDamageAmount,
  type DamageCatalog, type DamageDraft, type DamageDraftComponent, type DamageRuling
} from "./typed-damage-plan.js";

interface Inputs {
  draft: DamageDraft;
  edit(patch: Partial<DamageDraft>): void;
}

function DamageType({ value, label, change }: { value: string; label: string; change(next: string): void }) {
  return <label><span>Damage type</span>
    <select aria-label={label} value={value} onChange={(event) => change(event.target.value)}>
      {!value && <option value="" disabled>Choose type</option>}
      {damageTypes.map((type) => <option key={type} value={type}>{titleCaseLabel(type)}</option>)}
    </select>
  </label>;
}

function Amount({ value, label, readOnly, change }: { value: string; label: string; readOnly?: boolean; change(next: string): void }) {
  return <label><span>Amount</span>
    <input type="number" min={0} step={1} inputMode="numeric" aria-label={label} value={value} readOnly={readOnly}
      aria-invalid={!validDamageAmount(value)} onChange={(event) => change(event.target.value)} onFocus={(event) => event.currentTarget.select()} />
  </label>;
}

export function DamageInputs({ draft, edit, fromRoll }: Inputs & { fromRoll?: boolean }) {
  const { mode, components } = draft;
  function update(id: string, patch: Partial<DamageDraftComponent>) {
    edit({ components: components.map((component) => component.id === id ? { ...component, ...patch } : component) });
  }
  return <>
    {!fromRoll && <label className="damage-mode">
      <span>Damage</span>
      <select aria-label="Typed damage input" value={mode} onChange={(event) => edit({ mode: event.target.value as DamageDraft["mode"] })}>
        <option value="amount">Fixed amount</option>
        <option value="formula">Server roll formula</option>
        <option value="components">Mixed damage components</option>
      </select>
    </label>}
    {mode === "components" ? <>
      {components.map((component, index) => (
        <div className="damage-values" key={component.id}>
          <Amount label={"Mixed damage component " + (index + 1) + " amount"} value={component.amount} change={(amount) => update(component.id, { amount })} />
          <DamageType label={"Mixed damage component " + (index + 1) + " type"} value={component.damageType} change={(damageType) => update(component.id, { damageType })} />
          <button className="icon-button" type="button" aria-label={"Remove mixed damage component " + (index + 1)}
            disabled={components.length <= 1} onClick={() => edit({ components: components.filter((row) => row.id !== component.id) })}>
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <button className="ghost-button small" type="button" disabled={components.length >= maxDamageComponents} onClick={() => edit({
        components: [...components, { id: browserUuid(), amount: "1", damageType: "fire" }]
      })}><Plus size={14} /> Add damage component</button>
      <small>Defenses apply to each component before they combine into a single hit.</small>
    </> : <>
      <div className="damage-values">
        {mode === "amount" ? <Amount label="Typed damage amount" value={draft.amount} readOnly={fromRoll} change={(amount) => edit({ amount })} />
          : <label><span>Formula</span><input aria-label="Typed damage formula" maxLength={500} value={draft.formula} onChange={(event) => edit({ formula: event.target.value })} /></label>}
        <DamageType label="Typed damage type" value={draft.damageType} change={(damageType) => edit({ damageType })} />
      </div>
      {mode === "formula" && <small>The server rolls once for everyone when you choose Review. Use a fixed amount to enter individual save outcomes.</small>}
    </>}
    <label className="damage-check">
      <input aria-label="Critical hit" type="checkbox" checked={draft.criticalHit} onChange={(event) => edit({ criticalHit: event.target.checked })} />
      <span>Critical hit <small>· two failed Death Saves at 0 HP</small></span>
    </label>
    {draft.criticalHit && <small>Include critical dice in your total. This setting only changes Death Saves.</small>}
  </>;
}

export function DamageRecipients({ catalog, draft, edit }: Inputs & { catalog: DamageCatalog }) {
  const [search, setSearch] = useState("");
  const [choosing, setChoosing] = useState(!draft.recipients.length && !catalog.marked.length);
  const selected = draft.recipients;
  const choices = [...catalog.entries.values()].sort((a, b) => Number(b.onMap) - Number(a.onMap) || a.label.localeCompare(b.label));
  const query = search.trim().toLowerCase();
  const matches = query ? choices.filter(({ label }) => label.toLowerCase().includes(query)) : choices;
  const amount = draft.mode === "amount" && validDamageAmount(draft.amount) ? Number(draft.amount) : undefined;
  const copied = draft.copiedMarks !== undefined;
  const changed = marksChanged(draft, catalog);
  function toggle(id: string) {
    const recipients = selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id];
    const rulings = { ...draft.rulings };
    delete rulings[id];
    edit({ recipients, rulings });
  }
  return <div className="damage-recipients" role="group" aria-label="Damage recipients">
    <div className="damage-split">
      <strong>Recipients · {selected.length}</strong>
      {Boolean(catalog.marked.length) && <button className="ghost-button small" type="button"
        onClick={() => edit({ recipients: catalog.marked, copiedMarks: catalog.marked,
          rulings: Object.fromEntries(Object.entries(draft.rulings).filter(([id]) => catalog.marked.includes(id))) })}>
        <Crosshair size={14} /> Use my marks · {catalog.marked.length}
      </button>}
    </div>
    {catalog.marked.length > 0 && !copied && <small>Use my marks replaces this list with the characters you target on this map.</small>}
    {catalog.ignored > 0 && <small>{catalog.ignored} marked {catalog.ignored === 1 ? "token has" : "tokens have"} no editable D&amp;D sheet.</small>}
    {catalog.duplicateMarks > 0 && <small>Multiple marks on the same sheet count once.</small>}
    {changed && <button type="button" className="ghost-button small" onClick={() => edit({ copiedMarks: undefined })}>Keep chosen names</button>}
    {selected.map((id) => {
      const label = catalog.entries.get(id)?.label ?? "Unavailable";
      return <div key={id} className="damage-recipient">
        <strong>{label}</strong>
        <select aria-label={"Damage for " + label} value={draft.rulings[id] ?? "full"}
          onChange={(event) => edit({ rulings: { ...draft.rulings, [id]: event.target.value as DamageRuling } })}>
          <option value="full">Full{amount === undefined ? "" : " · " + amount}</option>
          {(draft.mode === "amount" || draft.rulings[id] === "half") &&
            <option value="half" disabled={draft.mode !== "amount"}>Half{amount === undefined ? "" : " · " + ruledDamage(amount, "half")}</option>}
          <option value="none">Skip · 0</option>
        </select>
        <button className="icon-button" type="button" aria-label={"Remove recipient " + label} title="Remove recipient"
          onClick={() => toggle(id)}><X size={15} /></button>
      </div>;
    })}
    {draft.mode === "amount" && <small>For a successful save, use Half or Skip. Half rounds down before defenses.</small>}
    {(choices.length > 1 || selected.length === 0) && <details className="damage-choices" open={choosing}
      onToggle={(event) => setChoosing(event.currentTarget.open)}>
      <summary>Choose characters manually</summary>
      {choices.length > 7 && <input type="search" value={search} aria-label="Find a damage recipient" placeholder="Find a character"
        onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} />}
      <div role="group" aria-label="Additional typed damage targets">
        {matches.map(({ actor, label, onMap }) => <label key={actor.id} className="damage-check">
          <input type="checkbox" checked={selected.includes(actor.id)}
            disabled={selected.length >= maxDamageRecipients && !selected.includes(actor.id)} onChange={() => toggle(actor.id)} />
          <span>{label}{onMap && <small> · on map</small>}</span>
        </label>)}
        {!matches.length && <small>No matching characters</small>}
      </div>
    </details>}
  </div>;
}
