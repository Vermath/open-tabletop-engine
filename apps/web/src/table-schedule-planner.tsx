import type { ScheduleCommand, TableSchedule, TableToolsUpdate } from "@open-tabletop/api-contracts";
import { CalendarDays, Check, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { apiGet, type CampaignMemberInfo, type CampaignSessionInfo } from "./api.js";
import { ScheduleComposer } from "./table-schedule-composer.js";
import { DateHeading, DateOption } from "./table-schedule-panel.js";
import { bestTimes } from "./table-schedule-time.js";
import { useTableAction } from "./table-tools-action.js";
import { serverTime, tableTarget, type ReceivedTableTools } from "./table-tools-state.js";
import "./table-tools.css";

interface Props {
  tools: ReceivedTableTools;
  draftKey?: string;
  session: CampaignSessionInfo;
  members: CampaignMemberInfo[];
  onUpdate(update: TableToolsUpdate): void;
  onSessionChange(session: CampaignSessionInfo): void;
  onClose(): void;
}

interface ReviewProps extends Pick<Props, "session" | "members" | "onClose"> {
  schedule: TableSchedule;
  busy: boolean;
  now: number;
  onSend(command: ScheduleCommand): Promise<boolean>;
}

function PlannerReview({ schedule, session, members, now, busy, onSend, onClose }: ReviewProps) {
  const [selection, setSelection] = useState<{ index: number; revision: string; sessionRevision: string }>();
  const [withdraw, setWithdraw] = useState<string>();
  const poll = schedule.times.length > 1;
  const best = bestTimes(schedule, now);
  const changed = selection && (selection.revision !== schedule.updatedAt || selection.sessionRevision !== session.updatedAt);
  const seats = members.filter((row) => row.campaignId === session.campaignId && row.active
    && row.role !== "ai_assistant" && row.role !== "plugin");
  const names = new Map(seats.map(({ user }) => [user.id, user.displayName]));
  const replies = schedule.replies ?? [];
  const waiting = seats.filter((row) => !replies.some((reply) => reply.userId === row.userId));
  const confirming = withdraw === schedule.updatedAt;
  return <>
    <div className="table-tools-content" tabIndex={0}>
      <div className="table-tools-stack">
        <DateHeading schedule={schedule} />
        <div className="table-tools-meta" role="status">
          <strong>{replies.length} of {seats.length} replied</strong>
          <span>{poll ? "Choose a time" : "RSVPs open"}</span>
        </div>
        {schedule.times.map((time, index) => {
          const selected = !changed && selection?.index === index;
          const passed = Date.parse(time) <= now;
          return <div key={time} className="table-date-card" data-best={poll && best.includes(index) || undefined}>
            {poll && best.includes(index) && <span className="table-date-best"><Check size={15} aria-hidden="true" />
              {best.length > 1 ? "Tied for best" : "Best turnout"}
            </span>}
            <DateOption schedule={schedule} index={index} />
            {replies.length > 0 && <details open={!poll}>
              <summary>Who replied</summary>
              <div className="table-date-name-list">
                {(["yes", "maybe", "no"] as const).map((choice) => {
                  const people = replies.filter(({ answers }) => answers[index] === choice).map(({ userId }) => names.get(userId) ?? "Member");
                  return !!people.length && <p key={choice}><strong>{choice === "yes" ? "Yes" : choice === "maybe" ? "Maybe" : "No"}</strong> · {people.join(", ")}</p>;
                })}
              </div>
            </details>}
            {poll && <button type="button" className="ghost-button" disabled={busy || confirming || passed}
              aria-pressed={selected} aria-label={"Choose option " + (index + 1)}
              onClick={() => setSelection({ index, revision: schedule.updatedAt, sessionRevision: session.updatedAt })}>
              {passed ? "Time passed" : selected ? "Selected" : "Choose this time"}
            </button>}
          </div>;
        })}
        {waiting.length > 0 && <p>Waiting for {waiting.map((row) => row.user.displayName).join(", ")}.</p>}
        {poll && <p>Confirming saves the date, clears availability replies and asks everyone to RSVP.</p>}
        {changed && !busy && <p role="alert">The plan or replies changed. Review the latest results and choose again.</p>}
        {!confirming && <button type="button" className="ghost-button table-danger" disabled={busy}
          onClick={() => setWithdraw(schedule.updatedAt)}>Withdraw shared dates</button>}
      </div>
    </div>
    {confirming ? <footer>
      <p>Remove the dates and all replies from the table? Your private plan stays intact.</p>
      <button type="button" className="ghost-button" disabled={busy} onClick={() => setWithdraw(undefined)}>Cancel</button>
      <button type="button" className="ghost-button table-danger" disabled={busy}
        onClick={async () => { if (await onSend({ action: "schedule.withdraw", ...tableTarget(schedule) })) onClose(); }}>Withdraw dates</button>
    </footer> : <footer>
      <button type="button" className="ghost-button" onClick={onClose}>Back to session</button>
      {poll && <button type="button" className="primary-button" disabled={busy || !selection || changed} onClick={() => {
        if (selection && !changed) void onSend({ action: "schedule.confirm", id: schedule.id, choice: selection.index,
          sessionId: session.id, expectedUpdatedAt: selection.revision, expectedSessionUpdatedAt: selection.sessionRevision });
      }}>Confirm date</button>}
    </footer>}
  </>;
}

export function TableSchedulePlanner({ session, tools, members, draftKey, onUpdate, onSessionChange, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const action = useTableAction(tools.campaignId, onUpdate);
  const [fetching, setFetching] = useState(false);
  const [reloadError, setReloadError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const schedule = tools.schedules.find((item) => item.sessionId === session.id);
  const [composing, setComposing] = useState(!schedule);

  useLayoutEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => () => abort.current?.abort(), []);

  async function refreshSession() {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const { signal } = controller;
    setFetching(true);
    setReloadError("");
    try {
      const updated = await apiGet<CampaignSessionInfo>("/api/v1/campaign-sessions/" + encodeURIComponent(session.id), { signal });
      if (!signal.aborted && updated.campaignId === tools.campaignId && updated.id === session.id) onSessionChange(updated);
    } catch {
      if (!signal.aborted) setReloadError("Couldn’t reload the saved plan.");
    } finally {
      if (!signal.aborted) setFetching(false);
    }
  }

  async function onSend(command: ScheduleCommand) {
    const ok = await action.send(command);
    if (ok && command.action === "schedule.publish") setComposing(false);
    if (command.action !== "schedule.withdraw" && dialog.current?.isConnected) await refreshSession();
    return ok;
  }

  const conflict = !!schedule && composing && !action.busy;
  const controls = { session, onClose, onSend, busy: action.busy || fetching || conflict, now: serverTime(tools) };
  return createPortal(<dialog className="table-tools-dialog table-schedule-dialog" aria-label="Session dates" aria-modal="true" ref={dialog}
    onCancel={onClose} onKeyDown={(event) => event.stopPropagation()}>
    <header><CalendarDays aria-hidden="true" size={20} /><h2>Session dates</h2>
      <button type="button" className="icon-button" aria-label="Close session dates" onClick={onClose}><X size={18} aria-hidden="true" /></button>
    </header>
    {(action.error || reloadError) && <div className="table-tools-error" role="alert">
      <span>{reloadError || action.error}</span>
      {reloadError ? <button type="button" className="ghost-button" onClick={() => void refreshSession()}>Reload plan</button>
        : <button type="button" className="icon-button" aria-label="Dismiss error" onClick={action.dismiss}><X size={16} /></button>}
    </div>}
    {conflict && <div className="table-tools-error" role="alert">
      <span>Another GM shared dates. Your draft is still here.</span>
      <button type="button" className="ghost-button" onClick={() => { setComposing(false); action.dismiss(); }}>Review shared dates</button>
    </div>}
    {composing ? <ScheduleComposer {...controls} draftKey={draftKey} /> : schedule
      ? <PlannerReview {...controls} key={schedule.id} schedule={schedule} members={members} />
      : <div className="table-tools-content"><p role="status">These dates are no longer shared.</p></div>}
  </dialog>, document.body);
}
