import type { PartyRollRequest } from "@open-tabletop/api-contracts";
import { useState } from "react";
import { partyOutcome, partyRules } from "./party-roll-state.js";
import { t } from "./i18n.js";

interface Props {
  entry: PartyRollRequest;
  canManage: boolean;
  busy: boolean;
  onAnswer(requestId: string, actorId: string): void;
  onClose(entry: PartyRollRequest): void;
}

export function PartyRollRoster({ entry, canManage, busy, onAnswer, onClose }: Props) {
  const [reviewed, setReviewed] = useState("");
  const challenge = canManage || entry.challenge?.audience === "recipients" ? entry.challenge : undefined;
  const group = partyOutcome(entry, canManage);
  const hasRolls = entry.recipients.some((row) => row.result);
  const canClose = canManage && !entry.closedAt && entry.recipients.some((row) => !row.result);
  const action = hasRolls ? "Close request" : "Withdraw request";
  return <section className="party-roll-roster" aria-label={entry.label} data-request={entry.id} tabIndex={-1}>
    <div className="party-roll-actions">
      <h3>{entry.label}</h3>
      {entry.closedAt && <small>{canManage && !hasRolls ? t("Withdrawn") : t("Closed")}</small>}
    </div>
    {entry.instruction && <p>{entry.instruction}</p>}
    {challenge && <small>
      DC {challenge.dc} · {partyRules[challenge.rule]}
      {canManage && (challenge.audience === "gm_only" ? t(" · GMs only") : t(" · Shown to selected players"))}
    </small>}
    {group && <div className="party-roll-progress" role="status">
      <strong>{group.outcome}</strong>
      <span>{t("{0} passed · {1} needed from {2}", group.successes, group.required, entry.recipients.length)}</span>
      <progress aria-label={t("Successful rolls")} value={group.successes} max={entry.recipients.length} />
      <small>{[
        group.failures && group.failures + " below DC", group.pending && group.pending + " pending",
        group.unavailable && group.unavailable + " unavailable", group.unanswered && group.unanswered + " unanswered",
      ].filter(Boolean).join(" · ")}</small>
    </div>}
    <ul>{entry.recipients.map((row) => <li key={row.actorId}>
      <span>{row.actorName}</span>
      {row.result ? <strong>{row.result.formula} = {row.result.total}
        {challenge && (row.result.total >= challenge.dc ? t(" · Passed") : t(" · Below DC"))}</strong>
        : entry.closedAt ? <span>{row.unavailable ? t("Unavailable") : t("Not rolled")}</span>
        : canManage ? <span>{row.unavailable ? t("Unavailable") : t("Pending")}</span>
        : <button type="button" className="ghost-button" disabled={busy}
          onClick={() => onAnswer(entry.id, row.actorId)}>{t("Roll {0}", entry.label)}</button>}
    </li>)}</ul>
    {canClose && (reviewed === entry.updatedAt ? <div className="party-roll-actions">
      <small>{t("Stop unanswered rolls? Any results stay private.")}</small>
      <button type="button" className="ghost-button small" disabled={busy} onClick={() => setReviewed("")}>{t("Keep open")}</button>
      <button type="button" className="primary-button small" disabled={busy} onClick={() => onClose(entry)}>{hasRolls ? t("Confirm close") : t("Confirm withdrawal")}</button>
    </div> : <button type="button" className="ghost-button small" disabled={busy} onClick={() => setReviewed(entry.updatedAt)}>{action}</button>)}
  </section>;
}
