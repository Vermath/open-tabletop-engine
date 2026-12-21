import type { EncounterRewardPreview, EncounterSplit, EncounterTreasure } from "@open-tabletop/api-contracts/encounter-rewards";
import { ArrowRight, Check, Gift, Minus, Plus, X } from "lucide-react";
import { formatNumber } from "./sheet-format.js";

interface Fields {
  plan: EncounterRewardPreview;
  draft: EncounterSplit;
  update(value: Partial<EncounterSplit>): void;
}
export function Shares({ plan }: { plan: EncounterRewardPreview }) {
  const count = plan.party.filter((actor) => actor.included).length;
  return <div className="encounter-shares" aria-live="polite">
    <div><span>Party</span><strong>{count} {count === 1 ? "character" : "characters"}</strong></div>
    <div><span>XP each</span><strong>{formatNumber(plan.xpPerActor)}</strong></div>
    <div><span>Gold each</span><strong>{formatNumber(plan.gpPerActor)} gp</strong></div>
    {!!(plan.unallocatedGp || plan.unallocatedXp) && <p>Left over · {formatNumber(plan.unallocatedXp)} XP and {formatNumber(plan.unallocatedGp)} gp</p>}
  </div>;
}

export function RecipientRows({ plan, update, show }: Pick<Fields, "plan"> & Partial<Pick<Fields, "update">> & { show?(id: string): void }) {
  const selected = plan.party.filter((row) => row.included).map((row) => row.actorId);
  return <div className="encounter-group">
    <h3>{update ? "Who shares the rewards?" : "Party after the split"}</h3>
    {!plan.party.length && <p>No eligible characters. You can still add treasure to the stash.</p>}
    {plan.party.filter((row) => update || row.included).map((row) => <div className="encounter-person" key={row.actorId}>
      <label>
        {update && <input type="checkbox" checked={row.included} aria-label={"Include " + row.name}
          onChange={(event) => update({ recipientActorIds: event.target.checked ?
            [...selected, row.actorId] : selected.filter((id) => id !== row.actorId) })} />}
        <span>{row.name}<small>Level {row.level}{!row.inCombat && " · Outside combat"}</small></span>
      </label>
      <div>
        <span>{formatNumber(row.xp)}{row.afterXp !== row.xp && <> <ArrowRight size={12} aria-label="to" /> {formatNumber(row.afterXp)}</>} XP</span>
        {row.included && row.readyToLevel ? <small className="encounter-ready">Ready for level {row.level + 1}</small> :
          row.nextLevelXp !== undefined && <small>{formatNumber(Math.max(0, row.nextLevelXp - row.afterXp))} XP to go</small>}
      </div>
      {show && <button className="ghost-button small" type="button" onClick={() => show(row.actorId)}>Open {row.name}</button>}
    </div>)}
  </div>;
}

export function RewardFields({ plan, draft, update }: Fields) {
  const omit = draft.omitCombatantIds ?? [];
  const { items } = plan;
  function stack(i: number, patch: Partial<EncounterTreasure>) {
    update({ items: items.map((item, index) => i === index ? { ...item, ...patch } : item) });
  }
  return <>
    <div className="encounter-group">
      <h3>Defeated opponents</h3>
      {plan.threats.length ? plan.threats.map(({ name, combatantId, xp, included }) =>
        <label className="encounter-opponent" key={combatantId}>
          <input type="checkbox" checked={included} onChange={(event) => update({ omitCombatantIds:
            event.target.checked ? omit.filter((id) => id !== combatantId) : [...omit, combatantId] })} />
          <span>{name}</span><strong>{xp !== undefined ? formatNumber(xp) + " XP" : "No listed XP"}</strong>
        </label>) : <p>No defeated opponents with a threat rating. You can still award XP, gold or treasure.</p>}
      <p>Suggested {formatNumber(plan.suggestedXp)} XP{plan.priorXp > 0 && " after " + formatNumber(plan.priorXp) + " XP already awarded"}.
        {" "}Leave XP blank to follow the suggestion.</p>
      <div className="encounter-amounts">
        <label>Total XP
          <input type="number" inputMode="numeric" min={0} max={1e9} step={1} placeholder={String(plan.suggestedXp)}
            value={draft.totalXp ?? ""} onChange={(event) => update({ totalXp: event.target.value === "" ? undefined : Number(event.target.value) })} />
        </label>
        <label>Total gold (gp)
          <input type="number" inputMode="numeric" min={0} max={1e9} step={1} placeholder="0"
            value={draft.totalGp ?? ""} onChange={(event) => update({ totalGp: event.target.value === "" ? undefined : Number(event.target.value) })} />
        </label>
      </div>
    </div>
    <RecipientRows plan={plan} update={update} />
    <div className="encounter-group">
      <div className="encounter-heading">
        <h3><Gift size={16} aria-hidden="true" />Treasure</h3>
        <button type="button" className="ghost-button small" disabled={items.length >= 50}
          onClick={() => update({ items: [...items, { name: "", quantity: 1, weightLb: 0 }] })}>
          <Plus size={15} aria-hidden="true" />Add item
        </button>
      </div>
      {items.map((item, i) => <div className="encounter-stack" key={i} role="group" aria-label={"Treasure " + (i + 1)}>
        <div className="encounter-heading">
          <label>Item name<input required maxLength={160} value={item.name} onChange={(e) => stack(i, { name: e.target.value })} /></label>
          <button className="icon-button" type="button" aria-label={"Remove item " + (i + 1)}
            onClick={() => update({ items: items.filter((_, index) => i !== index) })}><X size={16} aria-hidden="true" /></button>
        </div>
        <div className="encounter-amounts">
          <label>Quantity<input type="number" required min={1} max={999999} value={item.quantity || ""}
            onChange={(e) => stack(i, { quantity: Number(e.target.value) })} /></label>
          <label>Each (lb)<input type="number" required step="any" min={0} max={1e6} value={item.weightLb}
            onChange={(e) => stack(i, { weightLb: Number(e.target.value) })} /></label>
        </div>
        <label>Give to<select value={item.recipientActorId ?? ""} onChange={(e) => stack(i, { recipientActorId: e.target.value || undefined })}>
          <option value="">Party stash</option>
          {item.recipientActorId && !plan.party.some((actor) => actor.actorId === item.recipientActorId && actor.included) &&
            <option value={item.recipientActorId} disabled>Choose a recipient</option>}
          {plan.party.filter((actor) => actor.included).map((actor) => <option key={actor.actorId} value={actor.actorId}>{actor.name}</option>)}
        </select></label>
      </div>)}
      <label>Shared reward note
        <input maxLength={500} placeholder="Optional source or objective" value={draft.note ?? ""}
          onChange={(event) => update({ note: event.target.value || undefined })} />
      </label>
    </div>
  </>;
}

export function RewardReceipt({ plan, note, show }: { plan: EncounterRewardPreview; note?: string; show?(id: string): void }) {
  return <>
    <RecipientRows plan={plan} show={show} />
    <div className="encounter-group">
      <h3>Total awards</h3>
      <p>{formatNumber(plan.totalXp)} XP · {formatNumber(plan.totalGp)} gp</p>
      {plan.items.map((item, i) => <div className="encounter-heading" key={i}>
        <span>{item.quantity} × {item.name} · {item.weightLb} lb each</span>
        <span>{plan.party.find((row) => row.actorId === item.recipientActorId)?.name ?? "Party stash"}</span>
      </div>)}
      {plan.newStash && <p>{plan.status === "distributed" ? "Created the party stash." : "This will create the party stash."}</p>}
      {note && <p>{note}</p>}
    </div>
    <p className="encounter-privacy">{plan.status === "distributed" ? <Check size={16} aria-hidden="true" /> : <Minus size={16} aria-hidden="true" />}
      Opponents and private XP totals stay in this GM view. The award, note and item names are in the shared combat history.</p>
  </>;
}
