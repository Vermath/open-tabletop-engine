import type { TableToolsUpdate } from "@open-tabletop/api-contracts";
import { CalendarDays, ChartPie, CircleCheck, Hand, Pause, Timer, UsersRound, Vote, Workflow, X } from "lucide-react";
import { lazy, Suspense, useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { CampaignMemberInfo } from "./api.js";
import { useTableAction } from "./table-tools-action.js";
import { PollPanel, ReadyCheckPanel } from "./table-tools-questions.js";
import { TableClocksPanel, TableTimerPanel } from "./table-tools-time.js";
import { countdownMs, serverTime, tableToolsStatus, type ReceivedTableTools, type TableToolsStatus, type TableToolsTab } from "./table-tools-state.js";
import { useRuleAlert } from "./table-rules-alert.js";
import type { TableRuleContext } from "./table-rules-state.js";
import { TableDatesPanel } from "./table-schedule-panel.js";
import "./table-tools.css";

interface TableToolsPanelProps {
  tools: ReceivedTableTools;
  currentUserId: string;
  members: CampaignMemberInfo[];
  canManage: boolean;
  ruleContext?: TableRuleContext;
  onUpdate(update: TableToolsUpdate): void;
}

const LazyTableRulesPanel = lazy(() => import("./table-rules-panel.js").then(({ TableRulesPanel }) => ({ default: TableRulesPanel })));

const tabs = {
  ready: { label: "Ready", Icon: CircleCheck },
  poll: { label: "Polls", Icon: Vote },
  timer: { label: "Timer", Icon: Timer },
  clocks: { label: "Clocks", Icon: ChartPie },
  dates: { label: "Dates", Icon: CalendarDays },
  rules: { label: "Rules", Icon: Workflow },
};
const allTabs = Object.keys(tabs) as TableToolsTab[];

function useCountdown(tools: ReceivedTableTools) {
  const [, tick] = useReducer((count) => count + 1, 0);
  useEffect(() => {
    const dates = tools.schedules.flatMap((plan) => plan.times.map((time) => Date.parse(time)));
    if (!tools.timer?.endsAt && !dates.length) return;
    let timeout: number;
    function schedule() {
      const ms = tools.timer?.endsAt ? countdownMs(tools) : 0;
      const now = serverTime(tools);
      const untilDate = Math.min(...dates.filter((date) => date > now)) - now;
      const delay = Math.min(ms > 0 ? ms % 1000 || 1000 : Infinity, untilDate);
      if (Number.isFinite(delay)) timeout = window.setTimeout(refresh, Math.min(delay, 86_400_000) + 5);
    }
    function refresh() {
      window.clearTimeout(timeout);
      tick();
      schedule();
    }
    schedule();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [tools]);
  return Math.ceil(countdownMs(tools) / 1000);
}

export function TableToolsPanel({ tools, currentUserId, members, canManage, ruleContext, onUpdate }: TableToolsPanelProps) {
  const launcher = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [selectedTab, setTab] = useState<TableToolsTab>("ready");
  const rules = canManage && ruleContext?.board.campaignId === tools.campaignId ? ruleContext : undefined;
  const tabIds = allTabs.filter((item) => item !== "rules" || !!rules);
  const tab = selectedTab === "rules" && !rules ? "ready" : selectedTab;
  const id = useId();
  const operation = useTableAction(tools.campaignId, onUpdate);
  // A stalled clock edit or poll request must never disable the pause signal.
  const safety = useTableAction(tools.campaignId, onUpdate);
  const seconds = useCountdown(tools);
  const players = members.filter((member) => member.campaignId === tools.campaignId && member.role === "player"
    && member.active && member.permissions.includes("chat.write")).map(({ user }) => ({ id: user.id, name: user.displayName }));
  const playerId = players.find((player) => player.id === currentUserId)?.id;
  const now = serverTime(tools);
  const paused = tools.pauseRequestedAt;
  const [reviewRequest, requestReview] = useReducer((count) => count + 1, 0);
  const ruleAlert = useRuleAlert(rules?.board, !!paused || (open && tab === "rules"), () => {
    requestReview();
    setTab("rules");
    setOpen(true);
  });
  const waiting = rules?.board.pending.length;
  const status: TableToolsStatus = !paused && waiting
    ? { tab: "rules", tone: "prompt", text: "Review " + waiting, description: "Table rules awaiting GM review · " + waiting }
    : tableToolsStatus(tools, playerId, players.length, seconds, now);
  const StatusIcon = paused ? Hand : !status.text ? UsersRound
    : status.tab === "timer" && tools.timer?.remainingMs ? Pause : tabs[status.tab].Icon;
  const active = { ready: !!tools.readyCheck && !tools.readyCheck.closedAt, poll: !!tools.poll,
    timer: !!tools.timer, clocks: !!tools.clocks.length, dates: !!tools.schedules.length, rules: !!waiting };
  const controls = { tools, canManage, busy: operation.busy, send: operation.send };
  const questions = { ...controls, playerId, players };

  useLayoutEffect(() => {
    if (!open) return;
    const element = dialog.current;
    const button = launcher.current;
    element?.showModal();
    return () => {
      element?.close();
      if (button?.isConnected) button.focus({ preventScroll: true });
    };
  }, [open]);

  function navigate(event: KeyboardEvent) {
    const index = tabIds.indexOf(tab);
    const next = event.key === "ArrowLeft" ? (index + tabIds.length - 1) % tabIds.length
      : event.key === "ArrowRight" ? (index + 1) % tabIds.length
      : event.key === "Home" ? 0 : event.key === "End" ? tabIds.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    const selected = tabIds[next]!;
    setTab(selected);
    document.getElementById(id + "-tab-" + selected)?.focus();
  }

  const contents = {
    ready: <ReadyCheckPanel {...questions} />,
    poll: <PollPanel {...questions} />,
    timer: <TableTimerPanel {...controls} seconds={seconds} />,
    clocks: <TableClocksPanel {...controls} />,
    dates: <TableDatesPanel {...controls} now={now} />,
    rules: rules && <Suspense fallback={<p role="status">Loading rules…</p>}>
      <LazyTableRulesPanel {...rules} userId={currentUserId} active={tab === "rules"} safetyPause={!!paused}
        clocks={tools.clocks} reviewRequest={reviewRequest} />
    </Suspense>,
  };

  return <div className="table-tools-control">
    <button type="button" className="ghost-button table-tools-launcher" ref={launcher} aria-label="Table tools" aria-haspopup="dialog"
      aria-describedby={id + "-status"} title={"Table tools · " + status.description} data-tone={status.tone}
      data-timer={status.tab === "timer" && seconds > 0 || undefined}
      onClick={() => { if (status.text) setTab(status.tab); setOpen(true); }}>
      <StatusIcon size={17} aria-hidden="true" />
      {status.text && <span>{status.text}</span>}
    </button>
    <span className="sr-only" id={id + "-status"} role={paused ? "alert" : "status"}>{status.description}</span>
    {!open && ruleAlert && createPortal(ruleAlert, document.body)}
    {open && createPortal(<dialog className="table-tools-dialog" aria-label="Table tools" aria-modal="true" ref={dialog}
      data-rules={tab === "rules" || undefined}
      onCancel={() => setOpen(false)} onKeyDown={(event) => event.stopPropagation()}>
      <header>
        <UsersRound aria-hidden="true" size={21} />
        <h2>Table tools</h2>
        <button type="button" className="icon-button" aria-label="Close table tools" onClick={() => setOpen(false)}>
          <X size={19} aria-hidden="true" />
        </button>
      </header>
      <div className="table-tools-tabs" role="tablist" aria-label="Table activities" onKeyDown={navigate}>
        {tabIds.map((key) => {
          const { Icon, label } = tabs[key];
          return <button type="button" key={key} role="tab" aria-selected={key === tab} id={id + "-tab-" + key}
            aria-controls={id + "-panel-" + key} tabIndex={key === tab ? 0 : -1}
            data-active={active[key] || undefined} onClick={() => setTab(key)}>
            <Icon size={16} aria-hidden="true" /> {label}
          </button>;
        })}
      </div>
      {ruleAlert}
      {(safety.error || operation.error) && <div className="table-tools-error" role="alert">
        <span>{safety.error || operation.error}</span>
        <button className="icon-button" type="button" aria-label="Dismiss error" onClick={safety.error ? safety.dismiss : operation.dismiss}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>}
      {tabIds.map((key) => <section className="table-tools-content" key={key} role="tabpanel" hidden={key !== tab}
        id={id + "-panel-" + key} aria-labelledby={id + "-tab-" + key} tabIndex={0}>
        {contents[key]}
      </section>)}
      <footer data-paused={!!paused || undefined}>
        <Hand size={18} aria-hidden="true" />
        {paused ? <>
          <div role="alert"><strong>Pause requested</strong><p>Check in before continuing. No explanation needed.</p></div>
          {canManage && <button type="button" className="ghost-button" disabled={safety.busy}
            onClick={() => void safety.send({ action: "pause.resolve", expectedUpdatedAt: paused })}>End pause</button>}
        </> : <>
          <p>Your name stays off the pause signal.</p>
          <button type="button" className="ghost-button" disabled={safety.busy}
            onClick={() => void safety.send({ action: "pause.request" })}>Request pause</button>
        </>}
      </footer>
    </dialog>, document.body)}
  </div>;
}
