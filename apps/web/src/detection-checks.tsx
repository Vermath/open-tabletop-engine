import type { DetectionCommand, DetectionObserver, DetectionPassive, DetectionResult, DetectionReview } from "@open-tabletop/api-contracts";
import type { Token } from "@open-tabletop/core";
import { Eye, EyeOff, ScanSearch } from "lucide-react";
import { useState } from "react";
import { errorMessage, formatDateTime } from "./browser-output.js";
import type { UpdateInspector } from "./token-inspector-state.js";

type Props = {
  review: DetectionReview;
  token: Token;
  disabled: boolean;
  updateToken?: UpdateInspector;
  onCommand(command: DetectionCommand): void;
};

function Score({ score }: { score: DetectionPassive }) {
  return <>
    <strong>Passive Perception {score.score}</strong>
    {score.adjustment !== 0 && <span> · {score.base} {score.adjustment > 0 ? "+ 5" : "− 5"}</span>}
    {!!score.sources.length && <small>{score.sources.join(" · ")}</small>}
  </>;
}

function Result({ check }: { check: DetectionResult }) {
  const { roll } = check;
  return <>
    {roll ? <small>{roll.formula}{!!roll.faces.length && " · Dice " + roll.faces.join(", ")} · {formatDateTime(check.checkedAt)}</small>
      : <small>Set by the GM · {formatDateTime(check.checkedAt)}</small>}
    {!!roll?.sources.length && <small>{roll.sources.join(" · ")}</small>}
    {check.spent && <small>{check.spent === "bonusAction" ? "Bonus Action spent" : "Action spent"}</small>}
  </>;
}

const matched = { passive: "Passive meets DC", search: "Search meets DC", both: "Passive and Search meet DC" };

function Observer({ row }: { row: DetectionObserver }) {
  return <li className="detection-observer" data-match={!!row.noticedBy}>
    <header>
      <strong>{row.name}</strong>
      <b>{row.noticedBy ? matched[row.noticedBy] : "Below DC"}</b>
    </header>
    <div><Score score={row.passive} />
      {row.search && <span> · Search {row.search.total}</span>}
      {row.staleSearch && <small>Earlier Search expired</small>}
    </div>
    <small>{row.clearRays}/5 clear sight lines · {row.sightNotes.join(" · ")}</small>
    {row.ownerWouldSee !== undefined && <small>{row.ownerWouldSee
      ? "Visible on the owner’s map if shown" : "Still out of the owner’s map view if shown"}</small>}
  </li>;
}

function MapVisibility({ token, updateToken, disabled, review }: Omit<Props, "onCommand">) {
  const [intent, setIntent] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState("");
  if (token.layer === "gm") return <p>The GM layer stays private. Change layers in Token settings to show this piece.</p>;
  if (!updateToken) return null;
  const scope = JSON.stringify([review.revision, token.updatedAt, token.hidden, review.observers]);
  const confirm = async () => {
    if (saving || disabled || intent !== scope) return;
    setSaving(true);
    setIssue("");
    try {
      if (!await updateToken({ hidden: !token.hidden })) setIssue("Review the latest token and try again.");
    } catch (error) {
      setIssue(errorMessage(error));
    } finally {
      setIntent(undefined);
      setSaving(false);
    }
  };
  return <div className="detection-visibility">
    {intent === scope ? <>
      <p>{token.hidden ? "Reveal this token to everyone with map visibility? This leaves the Hide check in place."
        : "Hide this token from all players, including anyone who controls it? They will lose access on the map."}</p>
      <div className="admin-actions">
        <button type="button" className="ghost-button" disabled={saving} onClick={() => setIntent(undefined)}>Cancel</button>
        <button type="button" className="primary-button" disabled={disabled || saving} onClick={() => void confirm()}>
          {token.hidden ? "Confirm reveal" : "Confirm concealment"}
        </button>
      </div>
    </> : <button className="ghost-button" type="button" disabled={disabled || saving} onClick={() => setIntent(scope)}>
      {token.hidden ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
      {token.hidden ? "Reveal on map…" : "Hide on map…"}
    </button>}
    {issue && <p role="alert">{issue}</p>}
  </div>;
}

export function DetectionChecks({ review, token, disabled, onCommand, updateToken }: Props) {
  const [fixed, setFixed] = useState("15");
  const { canJudge, revision, hide, search, dc } = review;
  const manual = hide && !hide.roll;
  return <>
    <div className="detection-passive">
      <Eye size={20} aria-hidden="true" />
      <div><Score score={review.passive} /></div>
    </div>
    <p>{canJudge ? "Only GMs and the character owner see these checks."
      : "Only you and the GM see your checks. The GM decides what you notice."}</p>
    <div className="detection-actions">
      {(["hide", "search"] as const).map(action => {
        const hiding = action === "hide";
        const skill = hiding ? review.stealth : review.perception;
        const result = hiding ? hide : search;
        const canChange = !hiding || !manual || canJudge;
        return <section className="detection-action" key={action} aria-label={hiding ? "Hide" : "Search"}>
          <h3>{hiding ? "Stealth" : "Perception"}</h3>
          <div role="status">
            {result ? <>
              <strong>{hiding ? dc !== undefined ? "Hide DC " + dc : "Hide failed · " + result.total : "Search " + result.total}</strong>
              <Result check={result} />
            </> : <p>{hiding ? "DC 15 to hide" : "Look or listen"}</p>}
          </div>
          {!!skill.sources.length && <small>Next check · {skill.sources.join(" · ")}</small>}
          <div className="detection-buttons">
            {canChange && review.canRoll && <button className="primary-button" type="button"
              disabled={disabled} onClick={() => onCommand({ action, revision })}>
              {hiding ? <EyeOff size={16} aria-hidden="true" /> : <ScanSearch size={16} aria-hidden="true" />}
              {hiding ? "Hide" : "Search"} · {skill.formula}
            </button>}
            {canChange && result && <button type="button" className="ghost-button" disabled={disabled}
              onClick={() => onCommand({ action: hiding ? "endHide" : "endSearch", revision })}>
              {hiding ? "End Hide" : "Clear Search"}
            </button>}
          </div>
        </section>;
      })}
    </div>
    {review.turn && <details key={review.revision} className="detection-ruling">
      <summary>Round {review.turn.round} · Spend an action with a check</summary>
      <div className="detection-matches">
        <p>The buttons above only roll. The choices here also mark the turn cost on the sheet. Clearing a check won’t refund it.</p>
        {review.turn.actionBlocked ? <p>{review.turn.actionBlocked}</p> : <div className="admin-actions">
          {(!manual || canJudge) && <button className="ghost-button" type="button" disabled={disabled}
            onClick={() => onCommand({ action: "hide", spend: "action", revision })}>Spend Action and Hide</button>}
          <button className="ghost-button" type="button" disabled={disabled}
            onClick={() => onCommand({ action: "search", spend: "action", revision })}>Spend Action and Search</button>
        </div>}
        {review.turn.cunningAction && (!manual || canJudge) && (review.turn.cunningAction.blocked
          ? <p>{review.turn.cunningAction.blocked}</p>
          : <button className="ghost-button" type="button" disabled={disabled}
            onClick={() => onCommand({ action: "hide", spend: "bonusAction", revision })}>Cunning Action · Spend Bonus Action and Hide</button>)}
      </div>
    </details>}
    <p>{canJudge ? "Check cover and sight before allowing Hide. Rerolls replace the last check."
      : "Check cover and sight with the GM before hiding. Rerolls replace the last check. Only a GM can hide a piece on the map."}</p>
    {canJudge && <>
      {dc !== undefined && <details className="detection-ruling">
        <summary>When does Invisible apply?</summary>
        <p>Confirm heavy obscurement, three-quarters cover or total cover, out of enemy sight.
          For a successful Hide, apply Invisible under Stats if needed. Check special senses before using attack modifiers.</p>
        <p>End Hide when an enemy finds the creature, after an attack roll, a sound louder than a whisper or a spell with a verbal component.
          Remove Invisible separately if no other effect grants it.</p>
      </details>}
      <details key={hide?.checkedAt ?? "new"} open={!hide} className="detection-ruling">
        <summary>{hide ? "Change the DC" : "Stage a hidden threat"}</summary>
        <form className="detection-manual" onSubmit={event => {
          event.preventDefault();
          if (!disabled) onCommand({ action: "setDc", dc: Number(fixed), revision });
        }}>
          <label>Fixed Hide DC
            <input type="number" inputMode="numeric" min={1} max={40} required value={fixed} onChange={event => setFixed(event.target.value)} />
          </label>
          <button type="submit" className="ghost-button" disabled={disabled}>{hide ? "Replace Hide DC" : "Set Hide DC"}</button>
          <small>A fixed DC replaces any Hide roll. Map visibility stays the same.</small>
        </form>
      </details>
      {!!review.matches?.length && <section className="detection-matches" aria-label="Hiding pieces in reach of this score">
        <h3>{token.name} meets these DCs</h3>
        {review.matches.map((row, i) => <p key={i}><strong>{row.name}</strong> · {matched[row.noticedBy]} {row.dc}</p>)}
        <small>Select a hiding piece to check its sight lines and decide what to disclose.</small>
      </section>}
      {review.observers && <section className="detection-observers" aria-label="Other observers">
        <h3>Other observers</h3>
        <p>A tie meets the DC. Consider hearing and light. A player’s map combines their pieces’ sight.</p>
        {review.observers.length ? <ul>{review.observers.map((row, i) => <Observer row={row} key={i} />)}</ul>
          : <p>No other conscious D&amp;D pieces on this map.</p>}
      </section>}
      {!!review.remainingObservers && <p>Showing the first 48 observers, player characters first. Review {review.remainingObservers} more manually.</p>}
      <MapVisibility token={token} review={review} updateToken={updateToken} disabled={disabled} />
    </>}
  </>;
}
