import type { PartyRest, PartyRestRecovery } from "@open-tabletop/api-contracts";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { usePartyRestAction, type RestSubmit } from "./party-rest-actions.js";
import { RestChoices } from "./party-rest-choices.js";
import { RestStart } from "./party-rest-start.js";
import { restParticipants, type RestTable } from "./party-rest-state.js";
import "./party-rest.css";

function Recovery({ summary }: { summary: PartyRestRecovery }) {
  const { hp, spent, changes, effects } = summary;
  return <div className="party-rest-recovery">
    <strong>HP {hp.before} → {hp.after} / {hp.max}</strong>
    <meter min={0} max={hp.max} value={hp.after} aria-label="HP after rest" />
    {spent.map((die, index) => <small key={index}>
      {die.className} {die.size} · rolled {die.roll} {die.modifier < 0 ? "−" : "+"} {Math.abs(die.modifier)} · healed {die.healed} HP
    </small>)}
    {changes.length > 0 && <div className="party-rest-pools">
      {changes.map((row, index) => <span key={index}>{row.pool} · {row.before} → {row.after}</span>)}
    </div>}
    {effects.map((text, index) => <span key={index}>{text}</span>)}
    {!spent.length && !changes.length && !effects.length && hp.before === hp.after && <small>No recovery needed</small>}
  </div>;
}

function Review({ table, plan, disabled, send }: { table: RestTable; plan: PartyRest; disabled: boolean; send: RestSubmit }) {
  const rows = restParticipants(table);
  const changed = rows.some(({ stale, blocked, row }) => stale || blocked || !row.recovery);
  const count = rows.length;
  return <>
    <p>Only GMs see this review. Completing the rest updates all selected sheets, then runs any armed rest rules.</p>
    <ul className="party-rest-list" aria-label="Recovery by character">
      {rows.map(({ actor, stale, blocked, row }) => <li key={row.actorId}>
        <strong>{actor?.name ?? "Unavailable character"}</strong>
        {stale || blocked || !row.recovery ? <small className="table-danger">{blocked ?? "Sheet, owner or linked combat changed"}</small>
          : <Recovery summary={row.recovery} />}
      </li>)}
    </ul>
    {changed && <p role="alert">Cancel this review and choose the current characters again. No rest has been applied.</p>}
    <button type="button" className="primary-button" disabled={disabled || changed || !count}
      onClick={() => send({ action: "apply", id: plan.id, expectedUpdatedAt: plan.updatedAt })}>
      Complete {plan.restType} rest for {count} {count === 1 ? "character" : "characters"}
    </button>
  </>;
}

function Cancel({ plan, disabled, send }: { plan: PartyRest; disabled: boolean; send: RestSubmit }) {
  const [confirm, ask] = useState(false);
  return confirm ? <>
    <p>Discard this rest and its choices? The character sheets will stay as they are.</p>
    <div className="table-tools-buttons">
      <button className="ghost-button" type="button" disabled={disabled} onClick={() => ask(false)}>Keep rest</button>
      <button className="ghost-button table-danger" type="button" disabled={disabled}
        onClick={() => send({ action: "cancel", id: plan.id, expectedUpdatedAt: plan.updatedAt })}>Confirm cancellation</button>
    </div>
  </> : <button className="ghost-button" type="button" disabled={disabled} onClick={() => ask(true)}>Cancel rest</button>;
}

export default function PartyRestPanel({ table, paused }: { table: RestTable; paused: boolean }) {
  const { plan, manager } = table;
  const { busy, issue, send, refresh, retry } = usePartyRestAction(table);
  const disabled = busy || paused;
  const active = plan?.phase === "inviting" || plan?.phase === "review" ? plan : undefined;
  return <div className="table-tools-stack party-rest-panel" aria-busy={busy}>
    <div className="table-tools-meta">
      <h3>{active?.phase === "inviting" ? "Short rest" : active ? "Review " + active.restType + " rest" : "Party rest"}</h3>
      <button className="icon-button" type="button" disabled={busy} aria-label="Refresh rest" onClick={refresh}>
        <RefreshCw size={16} aria-hidden="true" />
      </button>
    </div>
    {issue && <p role="alert">{issue}</p>}
    {retry && <button type="button" className="ghost-button" disabled={disabled} onClick={retry}>Retry same request</button>}
    {active?.phase === "inviting" && <RestChoices key={active.id} table={table} plan={active} send={send} disabled={disabled} />}
    {active?.phase === "review" && manager && <Review table={table} plan={active} send={send} disabled={disabled} />}
    {active && manager && <Cancel key={active.updatedAt} plan={active} send={send} disabled={busy} />}
    {!active && manager && <RestStart table={table} send={send} disabled={disabled} />}
  </div>;
}
