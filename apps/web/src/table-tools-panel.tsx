import type { TableTools, TableToolsCommand, TableToolsUpdate } from "@open-tabletop/api-contracts";
import { ChartPie, CircleCheck, Hand, Pause, Timer, UsersRound, Vote, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ApiError, apiGet, apiPost, type CampaignMemberInfo } from "./api.js";
import { PollPanel, ReadyCheckPanel } from "./table-tools-questions.js";
import { TableClocksPanel, TableTimerPanel } from "./table-tools-time.js";
import { countdownMs, tableToolsStatus, type ReceivedTableTools, type TableToolsTab } from "./table-tools-state.js";
import "./table-tools.css";

interface TableToolsPanelProps {
  tools: ReceivedTableTools;
  currentUserId: string;
  members: CampaignMemberInfo[];
  canManage: boolean;
  onUpdate(update: TableToolsUpdate): void;
}

const tabs = {
  ready: { label: "Ready", Icon: CircleCheck },
  poll: { label: "Polls", Icon: Vote },
  timer: { label: "Timer", Icon: Timer },
  clocks: { label: "Clocks", Icon: ChartPie },
};
const tabIds = Object.keys(tabs) as TableToolsTab[];

function useCountdown(tools: ReceivedTableTools) {
  const [, tick] = useReducer((count) => count + 1, 0);
  useEffect(() => {
    if (!tools.timer?.endsAt) return;
    let timeout: number;
    function schedule() {
      const ms = countdownMs(tools);
      if (ms > 0) timeout = window.setTimeout(refresh, (ms % 1000 || 1000) + 5);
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

/** Keep the retry key in memory only. A lost response must not write a vote to browser storage. */
function useTableAction(campaignId: string, onUpdate: TableToolsPanelProps["onUpdate"]) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const attempt = useRef<{ fingerprint: string; key: string } | null>(null);
  const path = "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/table-tools";
  useEffect(() => () => { active.current?.abort(); }, [campaignId]);

  async function send(command: TableToolsCommand): Promise<boolean> {
    if (active.current) return false;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError("");
    try {
      const fingerprint = JSON.stringify(command);
      if (attempt.current?.fingerprint !== fingerprint) attempt.current = { fingerprint, key: crypto.randomUUID() };
      const result = await apiPost<TableTools>(path, command, { idempotencyKey: attempt.current.key, signal });
      if (signal.aborted) return false;
      attempt.current = null;
      onUpdate(result);
      return true;
    } catch (cause) {
      if (signal.aborted) return false;
      if (cause instanceof ApiError && cause.status < 500) {
        attempt.current = null;
        setError(cause.message);
        if (cause.status === 409) {
          try {
            const current = await apiGet<TableTools>(path, { signal });
            if (!signal.aborted) onUpdate(current);
          } catch {
            if (!signal.aborted) setError("Couldn’t refresh the table. Check your connection and retry.");
          }
        }
      } else {
        setError("Couldn’t confirm that action. Check your connection and try again.");
      }
      return false;
    } finally {
      active.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }
  return { busy, send, error, dismiss: () => setError("") };
}

export function TableToolsPanel({ tools, currentUserId, members, canManage, onUpdate }: TableToolsPanelProps) {
  const launcher = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<TableToolsTab>("ready");
  const id = useId();
  const operation = useTableAction(tools.campaignId, onUpdate);
  // A stalled clock edit or poll request must never disable the pause signal.
  const safety = useTableAction(tools.campaignId, onUpdate);
  const seconds = useCountdown(tools);
  const players = members.filter((member) => member.campaignId === tools.campaignId && member.role === "player"
    && member.active && member.permissions.includes("chat.write")).map(({ user }) => ({ id: user.id, name: user.displayName }));
  const playerId = players.find((player) => player.id === currentUserId)?.id;
  const status = tableToolsStatus(tools, playerId, players.length, seconds);
  const paused = tools.pauseRequestedAt;
  const StatusIcon = paused ? Hand : !status.text ? UsersRound
    : status.tab === "timer" && tools.timer?.remainingMs ? Pause : tabs[status.tab].Icon;
  const active = { ready: !!tools.readyCheck && !tools.readyCheck.closedAt, poll: !!tools.poll,
    timer: !!tools.timer, clocks: !!tools.clocks.length };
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
    {open && createPortal(<dialog className="table-tools-dialog" aria-label="Table tools" aria-modal="true" ref={dialog}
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
