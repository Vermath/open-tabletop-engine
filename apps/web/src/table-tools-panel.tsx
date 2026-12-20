import type { TableToolsUpdate } from "@open-tabletop/api-contracts";
import { ArrowLeft, CalendarDays, ChartPie, CircleCheck, Hand, History, Pause, Tent, Timer, UsersRound, Vote, Workflow, X } from "lucide-react";
import { lazy, Suspense, useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { partyRestStatus, partyRestTable } from "./party-rest-state.js";
import { campaignSearchAnchorId } from "./campaign-search-navigation.js";
import { watchTableVisibility } from "./page-visibility.js";
import { TableCatchUpPanel } from "./table-catch-up-panel.js";
import type { CatchUpContext, CatchUpItem } from "./table-catch-up.js";
import { useTableCatchUp } from "./use-table-catch-up.js";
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
  catchUp?: CatchUpContext;
  ruleContext?: TableRuleContext;
  restContext?: {
    snapshot: Pick<Snapshot, "actors" | "membershipScope" | "partyRest">;
    seat: CampaignMemberInfo;
    onRefresh(): Promise<void>;
  };
  onUpdate(update: TableToolsUpdate): void;
}

const LazyTableRulesPanel = lazy(() => import("./table-rules-panel.js").then(({ TableRulesPanel }) => ({ default: TableRulesPanel })));
const LazyPartyRestPanel = lazy(() => import("./party-rest-panel.js"));

const tabs = {
  ready: { label: "Ready", Icon: CircleCheck },
  poll: { label: "Polls", Icon: Vote },
  timer: { label: "Timer", Icon: Timer },
  clocks: { label: "Clocks", Icon: ChartPie },
  dates: { label: "Dates", Icon: CalendarDays },
  rest: { label: "Rest", Icon: Tent },
  rules: { label: "Rules", Icon: Workflow },
};
const allTabs = Object.keys(tabs) as TableToolsTab[];

function useCountdown(tools: ReceivedTableTools, visible: boolean) {
  const [, tick] = useReducer((count) => count + 1, 0);
  useEffect(() => {
    if (!visible) return;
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
      tick();
      schedule();
    }
    schedule();
    return () => window.clearTimeout(timeout);
  }, [tools, visible]);
  return Math.ceil(countdownMs(tools) / 1000);
}

export function TableToolsPanel({ tools, currentUserId, members, canManage, ruleContext, restContext, catchUp, onUpdate }: TableToolsPanelProps) {
  const launcher = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const dateSelection = useState("");
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => watchTableVisibility(setVisible), []);
  const review = useTableCatchUp(catchUp, tools.serverNow, visible);
  const reviewing = showReview && !!review;
  const hasUpdates = review?.context.connected && (review.pending || review.bookmarked);
  const [selectedTab, setTab] = useState<TableToolsTab>("ready");
  const rules = canManage && ruleContext?.board.campaignId === tools.campaignId ? ruleContext : undefined;
  const rest = restContext?.seat.campaignId === tools.campaignId && restContext.seat.userId === currentUserId
    ? partyRestTable(restContext.snapshot, restContext.seat, restContext.onRefresh) : undefined;
  const tabIds = allTabs.filter((item) => (item !== "rules" || !!rules) && (item !== "rest" || !!rest));
  const tab = tabIds.includes(selectedTab) ? selectedTab : "ready";
  const id = useId();
  const operation = useTableAction(tools.campaignId, onUpdate);
  // A stalled clock edit or poll request must never disable the pause signal.
  const safety = useTableAction(tools.campaignId, onUpdate);
  const seconds = useCountdown(tools, visible);
  const players = members.filter((member) => member.campaignId === tools.campaignId && member.role === "player"
    && member.active && member.permissions.includes("chat.write")).map(({ user }) => ({ id: user.id, name: user.displayName }));
  const playerId = players.find((player) => player.id === currentUserId)?.id;
  const now = serverTime(tools);
  const paused = tools.pauseRequestedAt;
  const [reviewRequest, requestReview] = useReducer((count) => count + 1, 0);
  const ruleAlert = useRuleAlert(rules?.board, !!paused || (open && !reviewing && tab === "rules"), () => {
    requestReview();
    setShowReview(false);
    setTab("rules");
    setOpen(true);
  });
  const waiting = rules?.board.pending.length;
  const status: TableToolsStatus = !paused && waiting
    ? { tab: "rules", tone: "prompt", text: "Review " + waiting, description: "Table rules awaiting GM review · " + waiting }
    : (!paused && partyRestStatus(rest)) || tableToolsStatus(tools, playerId, players.length, seconds, now);
  const suggestReview = !!hasUpdates && !status.text;
  const description = status.description + (hasUpdates ? " · Catch up available" : "");
  const StatusIcon = paused ? Hand : suggestReview ? History : !status.text ? UsersRound
    : status.tab === "timer" && tools.timer?.remainingMs ? Pause : tabs[status.tab].Icon;
  const active = { ready: !!tools.readyCheck && !tools.readyCheck.closedAt, poll: !!tools.poll,
    timer: !!tools.timer, clocks: !!tools.clocks.length, dates: !!tools.schedules.length, rules: !!waiting,
    rest: rest?.plan?.phase === "inviting" || rest?.plan?.phase === "review" };
  const seat = members.find((member) => member.campaignId === tools.campaignId && member.userId === currentUserId
    && member.active && member.permissions.includes("campaign.read"));
  const controls = { tools, seat, canManage, busy: operation.busy, send: operation.send };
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

  function jumpToItem(item: CatchUpItem) {
    if (!review) return;
    setOpen(false);
    if (item.kind === "journal") {
      review.context.selectJournal(item.id);
      review.context.selectInspectorTab("journal");
      return;
    }
    review.context.selectInspectorTab("chat");
    const anchor = campaignSearchAnchorId(item.kind, item.id);
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      if (!launcher.current?.isConnected) return;
      const target = document.getElementById(anchor);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center" });
    }));
  }

  const contents = {
    ready: <ReadyCheckPanel {...questions} />,
    poll: <PollPanel {...questions} />,
    timer: <TableTimerPanel {...controls} seconds={seconds} />,
    clocks: <TableClocksPanel {...controls} />,
    dates: <TableDatesPanel {...controls} now={now} selection={dateSelection} />,
    rest: rest && (tab === "rest" || active.rest) && <Suspense fallback={<p role="status">Loading party rest…</p>}>
      <LazyPartyRestPanel key={JSON.stringify([rest.seat.id, rest.seat.createdAt, rest.seat.role, rest.manager])}
        table={rest} paused={!!paused} />
    </Suspense>,
    rules: rules && <Suspense fallback={<p role="status">Loading rules…</p>}>
      <LazyTableRulesPanel {...rules} userId={currentUserId} seat={seat} active={tab === "rules"} safetyPause={!!paused}
        clocks={tools.clocks} reviewRequest={reviewRequest} />
    </Suspense>,
  };

  return <div className="table-tools-control">
    <button type="button" className="ghost-button table-tools-launcher" ref={launcher} aria-label="Table tools" aria-haspopup="dialog"
      aria-describedby={id + "-status"} title={"Table tools · " + description} data-tone={status.tone}
      data-timer={status.tab === "timer" && seconds > 0 || undefined}
      onClick={() => { if (status.text) setTab(status.tab); setShowReview(suggestReview); setOpen(true); }}>
      <StatusIcon size={17} aria-hidden="true" />
      {suggestReview ? <span>Catch up</span> : status.text && <span>{status.text}</span>}
    </button>
    <span className="sr-only" id={id + "-status"} role={paused ? "alert" : "status"}>{description}</span>
    {!open && ruleAlert && createPortal(ruleAlert, document.body)}
    {open && createPortal(<dialog className="table-tools-dialog" aria-label="Table tools" aria-modal="true" ref={dialog}
      data-rules={!reviewing && tab === "rules" || undefined}
      data-rest={!reviewing && tab === "rest" || undefined}
      onCancel={() => setOpen(false)} onKeyDown={(event) => event.stopPropagation()}>
      <header>
        <UsersRound aria-hidden="true" size={21} />
        <h2>{reviewing ? "Catch up" : "Table tools"}</h2>
        {review && <button type="button" className="ghost-button table-catch-up-toggle" data-new={hasUpdates && !reviewing || undefined}
          onClick={() => setShowReview(!reviewing)}>
          {reviewing ? <ArrowLeft size={15} aria-hidden="true" /> : <History size={15} aria-hidden="true" />}
          {reviewing ? "Back to tools" : "Catch up"}
        </button>}
        <button type="button" className="icon-button" aria-label="Close table tools" onClick={() => setOpen(false)}>
          <X size={19} aria-hidden="true" />
        </button>
      </header>
      <div className="table-tools-tabs" role="tablist" hidden={reviewing} aria-label="Table activities" onKeyDown={navigate}>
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
      {reviewing && <section className="table-tools-content" aria-label="Catch up" tabIndex={0}>
        <TableCatchUpPanel review={review} tools={tools} playerId={playerId} now={now}
          close={() => setOpen(false)} onItem={jumpToItem} onTool={(next, scheduleId) => {
            if (scheduleId) dateSelection[1](scheduleId);
            setTab(next);
            setShowReview(false);
            window.requestAnimationFrame(() => document.getElementById(id + "-tab-" + next)?.focus());
          }} />
      </section>}
      {tabIds.map((key) => <section className="table-tools-content" key={key} role="tabpanel" hidden={reviewing || key !== tab}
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
