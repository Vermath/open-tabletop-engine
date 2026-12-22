import type { DiceFairnessReport, DiceReview, FairnessOverrideKind } from "@open-tabletop/api-contracts";
import { RefreshCw, X } from "lucide-react";
import { useEffect, useId, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiGet, apiPost } from "./api.js";
import { errorMessage, formatDateTime } from "./browser-output.js";
import { browserUuid } from "./browser-uuid.js";
import { useModalAccessibility } from "./modal-accessibility.js";
import "./character-workspace.css";
import "./dice-fairness.css";
import { t } from "./i18n.js";

const purposes: Record<DiceReview["purpose"], string> = {
  action: "Actions", damage: "Damage", rest: "Hit Dice", advancement: "Level-up HP", "area-spell": "Area spell", opportunity: "Opportunity attack",
};
const kinds: Record<FairnessOverrideKind, string> = {
  sheet: "Sheet edited by hand", item: "Item edited by hand", calculation: "Calculation changed", health: "Hit Points adjusted",
  save: "Save result entered", recharge: "Recharge entered", cover: "Cover ruling", "spell-ruling": "Spell ruling", undo: "Action undone", rejected: "Action rejected",
};

function reviewStatus({ status, reviewCount, returned }: DiceReview) {
  const times = reviewCount === 1 ? "Reviewed once" : "Reviewed " + reviewCount + " times";
  const outcome = status === "held" ? "not used yet" : status === "used" ? "then used" : "released by a GM";
  return times + ", " + outcome + (returned ? ". Undo returned these dice " + (returned === 1 ? "once" : returned + " times") : "");
}

function Review({ row, people, busy, onRelease }: { row: DiceReview; people: Record<string, string>; busy: boolean; onRelease(): void }) {
  return <li className="fairness-row">
    <header><strong>{row.actorName} · {purposes[row.purpose]}</strong><time dateTime={row.updatedAt}>{formatDateTime(row.updatedAt)}</time></header>
    <p>{reviewStatus(row)}</p>
    <details>
      <summary>{t("What was shown")}</summary>
      <ol>{row.reviews.map((review, index) => <li key={index}>
        <span>{review.label} · {people[review.userId] ?? t("Former member")} · {formatDateTime(review.at)}</span>
        <small>{review.rolls.map(roll => roll.formula + " = " + roll.total).join(" · ")}</small>
      </li>)}</ol>
    </details>
    {row.status === "held" && <button type="button" className="ghost-button" disabled={busy} onClick={onRelease}>{t("Release dice")}</button>}
  </li>;
}

export function FairnessReport({ report, busy, onRelease }: { report: DiceFairnessReport; busy: boolean; onRelease(row: DiceReview): void }) {
  const empty = !report.reviews.length && !report.rerolls.length && !report.overrides.length;
  return <>
    {empty && <p>{t("Nothing to check. Normal rolls stay in chat. Repeated reviews, rerolls and results set by hand appear here.")}</p>}
    {!!report.reviews.length && <section aria-label={t("Reviewed dice")}>
      <h3>{t("Reviewed dice")}</h3>
      <p>{t("Dice shown in a review stay with the character until an action uses them. Release them to allow new dice.")}</p>
      <ul>{report.reviews.map(row => <Review key={row.id} row={row} people={report.people} busy={busy} onRelease={() => onRelease(row)} />)}</ul>
    </section>}
    {!!report.rerolls.length && <section aria-label={t("Rerolls")}>
      <h3>{t("Rerolls")}</h3>
      <ul>{report.rerolls.map(row => <li className="fairness-row" key={row.id}>
        <header><strong>{row.label}</strong><time dateTime={row.at}>{formatDateTime(row.at)}</time></header>
        <p>{t("{0} → {1} · Heroic Inspiration · {2}", row.before, row.after, row.actorName)}</p>
      </li>)}</ul>
    </section>}
    {!!report.overrides.length && <section aria-label={t("Set by hand")}>
      <h3>{t("Set by hand")}</h3>
      <ul>{report.overrides.map(row => <li className="fairness-row" key={row.id}>
        <header><strong>{kinds[row.kind]}</strong><time dateTime={row.at}>{formatDateTime(row.at)}</time></header>
        <p>{[row.subject, row.detail, row.userId ? report.people[row.userId] ?? "Former member" : undefined].filter(Boolean).join(" · ")}</p>
      </li>)}</ul>
    </section>}
  </>;
}

/** GMs see what the table normally can't: repeated reviews, rerolls and results set by hand. */
export default function DiceFairnessDialog({ campaignId, onClose }: { campaignId: string; onClose(): void }) {
  const title = useId();
  const dialog = useModalAccessibility<HTMLDivElement>(onClose);
  const path = "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/dice-fairness";
  const [refresh, reload] = useReducer(value => value + 1, 0);
  const [report, setReport] = useState<DiceFairnessReport>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const live = useRef(false);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    apiGet<DiceFairnessReport>(path, { signal: controller.signal }).then(value => {
      if (controller.signal.aborted) return;
      setReport(value);
      setLoading(false);
    }, cause => {
      if (controller.signal.aborted) return;
      setIssue(errorMessage(cause));
      setLoading(false);
    });
    return () => controller.abort();
  }, [path, refresh]);

  async function release(row: DiceReview) {
    if (busy) return;
    setBusy(true);
    setIssue("");
    try {
      await apiPost(path + "/" + encodeURIComponent(row.id) + "/release", { expectedUpdatedAt: row.updatedAt }, { idempotencyKey: browserUuid() });
    } catch (cause) {
      if (live.current) setIssue(errorMessage(cause));
    } finally {
      if (live.current) { setBusy(false); reload(); }
    }
  }

  return createPortal(
    <div className="modal-backdrop character-workspace">
      <div className="modal-dialog fairness-dialog" ref={dialog} role="dialog" aria-modal="true" aria-labelledby={title} tabIndex={-1}>
        <header className="character-commands">
          <div><h2 id={title}>{t("Dice record")}</h2><p>{t("Only GMs can open this.")}</p></div>
          <button type="button" className="icon-button" onClick={() => { setIssue(""); reload(); }} aria-label={t("Refresh dice record")} disabled={loading || busy}><RefreshCw size={17} /></button>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t("Close dice record")}><X size={18} /></button>
        </header>
        <div className="character-contents" aria-busy={loading || busy}>
          {issue && <p role="alert">{issue}</p>}
          {!report && loading && <p role="status">{t("Reading the dice record…")}</p>}
          {report && <FairnessReport report={report} busy={busy || loading} onRelease={row => void release(row)} />}
        </div>
      </div>
    </div>,
    document.body,
  );
}
