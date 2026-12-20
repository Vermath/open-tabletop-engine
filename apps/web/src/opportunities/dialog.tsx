import type { OpportunityMode, OpportunityOption, OpportunityPass, OpportunityResult } from "@open-tabletop/api-contracts";
import type { OpportunityAttack, OpportunityCommand, OpportunityReceipt, VisionPoint } from "@open-tabletop/core";
import { Shield, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRulesReviewCommand, type ReviewInput, type ReviewTable } from "../use-rules-review-command.js";
import type { OpportunityLaunch } from "./launcher.js";
import "../area-spells/spell.css";
import "./opportunity.css";

interface Props {
  table: ReviewTable;
  pending: OpportunityAttack[];
  launch?: OpportunityLaunch;
  close(): void;
}

function StepPreview({ points, step }: { points: VisionPoint[]; step?: number }) {
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const scale = Math.min(240 / (Math.max(...xs) - Math.min(...xs)), 52 / (Math.max(...ys) - Math.min(...ys)), 4);
  const route = points.map(({ x, y }) => ({ x: 132 + (x - cx) * scale, y: 38 + (y - cy) * scale }));
  const launch = step && route[step - 1];
  return <svg className="opportunity-path" viewBox="0 0 264 76" role="img" aria-label={step
    ? "The attack occurs at the highlighted point just before step " + step : "Proposed route, from circle to square"}>
    <polyline points={route.map(p => p.x + "," + p.y).join(" ")} stroke="currentColor" strokeWidth={2} fill="none" />
    <circle cx={route[0]!.x} cy={route[0]!.y} r="4" fill="currentColor" />
    <rect x={route.at(-1)!.x - 4} y={route.at(-1)!.y - 4} width="8" height="8" fill="currentColor" />
    {launch && <circle cx={launch.x} cy={launch.y} r="9" strokeWidth={3} stroke="var(--brass)" fill="none" />}
  </svg>;
}

export function OpportunityOutcome({ result, option }: { result: OpportunityResult; option: OpportunityOption }) {
  const title = result.outcome === "critical-hit" ? "Critical hit" : result.outcome === "hit" ? "Hit" : "Miss";
  const check = result.concentration;
  return <section className="opportunity-outcome">
    <h3>{title} · {result.total} vs AC {result.ac}</h3>
    <p>{result.formula} · Kept d20 rolled {result.natural}.</p>
    {result.damage !== undefined && <>
      <p>{result.damageFormula} rolled {result.raw}
        {result.greatWeaponBonus !== undefined && ` + ${result.greatWeaponBonus} from Great Weapon Fighting`}
        {" · "}<strong>{result.damage} {option.damageType}</strong> after defenses.</p>
      <p>{result.absorbed ? result.absorbed + " absorbed by temporary HP · " : ""}{result.hpAfter} HP remaining.</p>
      {result.hpAfter === 0 && <strong>Stop here. The mover would be {result.lifeState}.</strong>}
      {check && <p>Concentration {check.passed ? "held" : "lost"}{check.total !== undefined && " · " + check.total + " vs DC " + check.dc}.</p>}
    </>}
    <small>No changes yet. Applying spends one Reaction even on a miss.</small>
  </section>;
}

interface ReviewProps {
  entry: OpportunityAttack;
  busy: boolean;
  send(command: ReviewInput<OpportunityCommand>): void;
}

function Review({ entry, busy, send }: ReviewProps) {
  const [selected, select] = useState(0);
  const [mode, setMode] = useState<OpportunityMode>("normal");
  const [pass, setPass] = useState<OpportunityPass>("pass");
  const [agreed, agree] = useState(false);
  const { route, mover, options, result, manualReason } = entry.review!;
  const version = { id: entry.id, expectedUpdatedAt: entry.updatedAt };
  const index = result?.option ?? selected;
  const option = options[index];
  return <>
    <h3><bdi>{mover}</bdi> · {route.length - 1} steps</h3>
    <StepPreview points={route} step={option?.step} />
    {option ? <>
      <label>Attack before leaving reach
        <select value={index} disabled={!!result || busy} onChange={e => { select(Number(e.currentTarget.value)); agree(false); setMode("normal"); }}>
          {options.map((row, i) => <option key={i} value={i}>Step {row.step} · {row.name} · {row.weapon}</option>)}
        </select>
      </label>
      <p>Before step {option.step} · {option.reach} ft reach · {option.formula} to hit · {option.damage} {option.damageType}</p>
      {option.extra && <small>Only the base strike is included. Review mastery and extra effects at the table.</small>}
      {result ? <>
        <OpportunityOutcome result={result} option={option} />
        <button type="button" disabled={busy} className="primary-button" onClick={() => send({ ...version, action: "apply" })}>
          {result.outcome === "miss" ? "Spend Reaction on miss" : "Spend Reaction and apply hit"}
        </button>
      </> : <>
        <label>Additional roll modifier
          <select value={mode} disabled={busy} onChange={e => setMode(e.currentTarget.value as OpportunityMode)}>
            <option value="normal">None · use sheet and conditions</option>
            <option value="advantage">Advantage</option>
            <option value="disadvantage">Disadvantage</option>
          </select>
        </label>
        <small>Use only for voluntary movement that provokes a reaction. Check Disengage and special abilities first.</small>
        {option.step > options[0]!.step && <small>Applying this roll passes earlier steps.</small>}
        {option.player && <label className="inline-check">
          <input type="checkbox" checked={agreed} onChange={e => agree(e.currentTarget.checked)} disabled={busy} />
          This player agreed to spend their Reaction.
        </label>}
        <button type="button" disabled={busy || option.player && !agreed} className="primary-button"
          onClick={() => send({ ...version, action: "roll", option: index, mode, ...(option.player && { ownerAgreed: agreed }) })}>
          Roll and review
        </button>
      </>}
    </> : <p>{manualReason ?? "No eligible melee strike was found. Check visibility, equipped weapons and remaining Reactions."}</p>}
    <div className="opportunity-pass">
      <select aria-label="Reason to end this review" disabled={busy} value={pass} onChange={e => setPass(e.currentTarget.value as OpportunityPass)}>
        <option value="pass">Everyone passes</option>
        <option value="disengage">Disengage</option>
        <option value="teleport">Teleportation</option>
        <option value="forced">Forced without using movement or actions</option>
        <option value="manual">Handled manually</option>
      </select>
      <button type="button" disabled={busy} className="ghost-button" onClick={() => send({ ...version, action: "dismiss", reason: pass })}>
        {result ? "Discard roll and finish" : "Finish without rolling"}
      </button>
    </div>
    <small>Ending a review never moves a piece, spends an action or undoes earlier strikes.</small>
  </>;
}

export default function OpportunityDialog({ table, pending, launch, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [selected, select] = useState(() => pending.find(row => row.mine)?.id ?? (!launch ? pending[0]?.id : undefined));
  const [status, setStatus] = useState<OpportunityReceipt["status"]>();
  const { busy, error, setError, send } = useRulesReviewCommand<OpportunityCommand, OpportunityReceipt>(table, "opportunity-attacks", receipt => {
    select(receipt.id);
    setStatus(receipt.status);
  });
  const entry = pending.find(row => row.id === selected);
  const done = status === "applied" || status === "closed";
  const player = table.seat.role === "player";
  useLayoutEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => modal?.close();
  }, []);

  return createPortal(<dialog ref={dialog} className="spell-dialog opportunity-dialog" aria-label="Opportunity attacks"
    onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); close(); }}>
    <header>
      <Shield aria-hidden="true" size={20} /><h2>Opportunity attacks</h2>
      <button type="button" className="icon-button" aria-label="Close opportunity attacks" onClick={close}><X size={18} /></button>
    </header>
    <div className="spell-page">
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Updating review…</p>}
      {!done && pending.length > 1 && <label>Pending movement
        <select value={selected ?? ""} disabled={busy} onChange={event => { select(event.currentTarget.value); setError(""); setStatus(undefined); }}>
          {!entry && <option value="">Choose a review</option>}
          {pending.map(row => <option key={row.id} value={row.id}>{row.review?.mover ?? "Your move"}</option>)}
        </select>
      </label>}
      {done ? <p role="status">{status === "applied" ? "Reaction spent. Check the mover’s condition before confirming the route. Undo is available at the table."
        : "Review closed. You can now change or confirm the route."}</p>
      : entry?.review ? <>
        {status === "remaining" && <p role="status">Reaction applied. Check the remaining options or finish this review.</p>}
        <Review key={entry.id + entry.updatedAt} entry={entry} busy={busy} send={send} />
      </> : entry ? <>
        <h3>Waiting for the GM</h3>
        <p>Your route is paused in the planner. Withdraw to replan or if the GM is unavailable. Applied strikes are kept.</p>
        <button type="button" className="ghost-button" disabled={busy}
          onClick={() => send({ action: "dismiss", reason: "cancel", id: entry.id, expectedUpdatedAt: entry.updatedAt })}>Withdraw request</button>
      </> : launch && !selected ? <>
        <h3>Review before moving</h3>
        <p>{player ? "Share this route privately with your GM." : "Check which combatants can see the mover leave their reach."} No piece moves and no Reaction is spent yet.</p>
        <p>Use this for a creature leaving reach under its own power. Skip it for Disengage, teleportation or a push.</p>
        <button type="button" className="primary-button" disabled={busy} onClick={() => send({ action: "review", ...launch })}>
          {player ? "Request GM review" : "Check this route"}
        </button>
      </> : !busy && <p role="status">This review ended or expired. Check the character sheet and the route before moving.</p>}
      <button type="button" className="ghost-button" onClick={close}>{launch ? "Back to planner" : "Back to table"}</button>
    </div>
  </dialog>, document.body);
}
