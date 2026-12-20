import {
  tableRuleHistoryLimit, tableRuleLimit, type TableRule, type TableRuleDraft, type TableRuleEvent, type TableRules,
} from "@open-tabletop/api-contracts/table-rules";
import {
  ArrowLeft, ChartPie, ChevronRight, DoorOpen, Footprints, History, Map, MousePointer2, Pause, Play, Plus,
  Redo2, ShieldAlert, Swords, Undo2, WandSparkles, X,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { ruleExamples, ruleSourceName } from "./table-rule-program.js";
import { ruleDraftKey } from "./table-rule-device.js";
import { useTableRules } from "./table-rules-action.js";
import { TableRuleEditor } from "./table-rules-editor.js";
import { RuleDecision, TableRulePreview } from "./table-rules-preview.js";
import {
  chooseTrigger, ruleEditVersion, ruleTime, ruleTriggers,
  type RuleSources, type TableRuleContext, type TableRuleControls,
} from "./table-rules-state.js";
import "./table-rules.css";

const icons = { game: WandSparkles, manual: MousePointer2, scene: Map, area: Footprints, door: DoorOpen, round: Swords, clock: ChartPie };
const labels = { ran: "Ran", blocked: "Blocked", dismissed: "Skipped" };

const empty: TableRuleDraft = { name: "", trigger: { kind: "manual" }, mode: "review", repeat: false, effects: {} };

function starts(sources: RuleSources): TableRuleDraft[] {
  const drafts: TableRuleDraft[] = [
    { ...empty, name: "The second wave", trigger: { kind: "round", round: 3 },
      effects: { notice: "Bring in the reinforcements from the east.", sound: "horn" } },
    { ...empty, name: "Last orders", repeat: true, effects: { narration: "The innkeeper rings for last orders.", sound: "bell" } },
  ];
  if (sources.scenes.length) drafts.unshift({
    ...empty, name: "Storm arrival", trigger: chooseTrigger("scene", sources),
    effects: { narration: "A distant rumble rattles the shutters.", sound: "thunder" },
  });
  if (sources.clocks.length) drafts.unshift({
    ...empty, name: "The alarm sounds", trigger: chooseTrigger("clock", sources),
    effects: { notice: "The guards are on their way.", sound: "bell" },
  });
  return drafts;
}

function RuleRow({ item, choose }: { item: TableRuleDraft; choose(): void }) {
  const Icon = icons[item.trigger.kind];
  const rule = "preview" in item ? item as TableRule : undefined;
  const mode = item.trigger.kind === "manual" ? "Manual" : item.mode === "automatic" ? "Auto" : "Review";
  return <button type="button" className="rule-row" onClick={choose}
    aria-label={!rule && item.effects.game ? "Use " + item.name : undefined}>
    <Icon size={18} aria-hidden="true" />
    <span><strong>{item.name}</strong><small>{rule?.preview.when ?? ruleSourceName(item.trigger) ?? ruleTriggers[item.trigger.kind]}</small></span>
    {rule && (rule.preview.problem ? <span className="rule-badge" data-state="blocked">Check</span>
      : <span className="rule-badge" data-state={rule.armed ? "armed" : "off"}>{rule.armed ? mode : "Off"}</span>)}
    <ChevronRight size={16} aria-hidden="true" />
  </button>;
}

export function RuleHistoryEntry({ event, controls }: { event: TableRuleEvent; controls?: TableRuleControls }) {
  const [confirm, setConfirm] = useState(false);
  const action = event.reversal?.next;
  const undone = action === "replay";
  const label = undone ? "Replay effects" : "Undo effects";
  const problem = event.reversal?.problem;
  return <article className="rule-event">
    <div className="rule-heading">
      <span className="rule-badge" data-state={undone ? "off" : event.status}>{undone ? "Undone" : labels[event.status]}</span>
      <strong>{event.name}</strong>
      <time dateTime={event.at}>{ruleTime(event.at)}</time>
    </div>
    <p>{event.reason}</p>
    <p>{event.detail}</p>
    {event.notice && <div className="rule-reminder">{event.notice}</div>}
    {!!event.changes?.length && <ul className="rule-mechanics">{event.changes.map((line, i) => <li key={i}>{line}</li>)}</ul>}
    {!!event.rolls?.length && <details>
      <summary>Dice results · {event.rolls.length}</summary>
      {event.rolls.map((roll, i) => <p key={i}>{roll.label} · {roll.formula} [{roll.faces.join(", ")}] = {roll.total}</p>)}
    </details>}
    {controls && action && (problem ? <p>{problem}</p> : confirm ? <div className="rule-delete">
      <p>{undone ? "Apply the original results again with the same dice?" : "Restore the affected sheets and combat state?"}
        {" "}Chat, clocks, audio and rule limits stay as they are.</p>
      <div className="table-tools-buttons">
        <button type="button" className="ghost-button" disabled={controls.busy} onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="primary-button" disabled={controls.busy || controls.stopped} onClick={() => {
          setConfirm(false);
          controls.send({ action, eventId: event.id });
        }}>Confirm {action}</button>
      </div>
    </div> : <button type="button" className="ghost-button small" disabled={controls.busy || controls.stopped}
      onClick={() => setConfirm(true)}>
      {undone ? <Redo2 size={15} aria-hidden="true" /> : <Undo2 size={15} aria-hidden="true" />}{label}
    </button>)}
  </article>;
}

interface RuleListProps extends TableRuleControls {
  board: TableRules;
  sources: RuleSources;
  create(draft: TableRuleDraft): void;
  inspect(id: string): void;
  history(): void;
}

function RuleList({ board, sources, create, history, inspect, ...controls }: RuleListProps) {
  const { rules, pending, history: recent } = board;
  return <>
    <div className="rule-heading">
      <h3 tabIndex={-1}>Table rules</h3>
      <button type="button" className="ghost-button" onClick={history}><History size={16} aria-hidden="true" />History</button>
      <button type="button" className="primary-button" onClick={() => create(empty)} disabled={rules.length >= tableRuleLimit}>
        <Plus size={16} aria-hidden="true" />New rule
      </button>
    </div>
    {pending.length > 0 && <div className="table-tools-stack">
      <h4>Needs review · {pending.length}</h4>
      {pending.map((prompt) => {
        const rule = rules.find((entry) => entry.id === prompt.ruleId);
        return rule && <RuleDecision key={prompt.id} rule={rule} prompt={prompt} {...controls} />;
      })}
    </div>}
    {recent[0] && <RuleHistoryEntry key={recent[0].id + recent[0].reversal?.next} event={recent[0]} controls={controls} />}
    {rules.length ? <div className="rule-list">
      <h4>Saved rules · {rules.length}/{tableRuleLimit}</h4>
      {rules.map((rule) => <RuleRow key={rule.id} item={rule} choose={() => inspect(rule.id)} />)}
    </div> : <>
      <p>Connect events in play to {sources.actors && "character effects, "}reminders, chat, sounds or clocks. Only GMs see and approve rules.</p>
    </>}
    {rules.length < tableRuleLimit && <details open={!rules.length} className="rule-examples">
      <summary>Start from an example</summary>
      <div className="rule-list">
        {sources.actors && ruleExamples(sources).map((draft) => <RuleRow key={draft.name} item={draft} choose={() => create(draft)} />)}
        {starts(sources).map((draft) => <RuleRow key={draft.name} item={draft} choose={() => create(draft)} />)}
      </div>
    </details>}
  </>;
}

type View = { kind: "list" | "history" } | { kind: "preview"; id: string } |
  { kind: "edit"; initial: TableRuleDraft; id?: string; version?: string };

interface RulesPanelProps extends TableRuleContext {
  userId: string;
  seat?: CampaignMemberInfo;
  safetyPause: boolean;
  clocks: RuleSources["clocks"];
  active: boolean;
  reviewRequest?: number;
}

export function TableRulesPanel({ active, safetyPause, clocks, userId, seat, reviewRequest, ...context }: RulesPanelProps) {
  const [view, setView] = useState<View>({ kind: "list" });
  const workspace = useRef<HTMLDivElement>(null);
  const previousView = useRef(view);
  const lastReview = useRef(reviewRequest);
  const list = () => setView({ kind: "list" });
  const inspect = (id: string) => setView({ kind: "preview", id });
  const { board, busy, error, revoked, dismiss, send, retry } = useTableRules(context, userId, active, (action, result) => {
    if (action.action === "create") {
      const created = result.rules.find((row) => row.name === action.rule.name && !board.rules.some((old) => old.id === row.id));
      if (created) inspect(created.id);
      else list();
    }
    if (action.action === "edit") inspect(action.id);
    if (["delete", "dismiss", "approve", "run"].includes(action.action)) list();
  });
  const count = board.rules.filter((rule) => rule.armed).length;
  const sources = { clocks, scenes: context.scenes, actors: context.actors, items: context.items };
  const stopped = board.paused || safetyPause;
  const controls = { busy, send, stopped };
  const selected = "id" in view && view.id ? board.rules.find((row) => row.id === view.id) : undefined;
  const pending = selected && board.pending.find((row) => row.ruleId === selected.id);

  useLayoutEffect(() => {
    if (lastReview.current === reviewRequest) return;
    lastReview.current = reviewRequest;
    // A notification opens the latest outcome, even from a previously inspected rule.
    // Preserve any in-progress edits when a different rule fires.
    setView((current) => current.kind === "edit" ? current : { kind: "list" });
  }, [reviewRequest]);

  useLayoutEffect(() => {
    if (!active || (view === previousView.current && !error)) return;
    previousView.current = view;
    const target = workspace.current?.querySelector<HTMLElement>(error ? '[role="alert"]' : "h3");
    target?.focus({ preventScroll: true });
    const panel = workspace.current?.closest('[role="tabpanel"]');
    if (panel) panel.scrollTop = 0;
  }, [active, view, error]);

  if (revoked) return <p role="alert">Your access changed. Reopen Table tools to continue.</p>;
  return <div className="table-tools-stack rule-workspace" ref={workspace}>
    <div className="rule-toggle" data-paused={stopped || undefined}>
      <ShieldAlert size={18} aria-hidden="true" />
      <span>{safetyPause ? "Safety pause" : board.paused ? "Rules paused" : count + " armed"} · GM only</span>
      <button type="button" className="ghost-button" disabled={busy} onClick={() => send({ action: "pause", paused: !board.paused })}>
        {board.paused ? <><Play size={15} aria-hidden="true" />Resume rules</> : <><Pause size={15} aria-hidden="true" />Pause rules</>}
      </button>
    </div>
    {stopped && <p>Manual runs and approvals are on hold. Triggers during a pause are skipped.</p>}
    {error && <div className="table-tools-error" role="alert" tabIndex={-1}>
      <span>{error}</span>
      {retry && <button type="button" className="ghost-button" onClick={retry}>Retry</button>}
      <button type="button" className="icon-button" onClick={dismiss} aria-label="Dismiss rule error"><X size={16} aria-hidden="true" /></button>
    </div>}
    {view.kind === "edit" ? <TableRuleEditor initial={view.initial} sources={sources} busy={busy} editing={!!view.id}
      draftKey={ruleDraftKey(seat, board.campaignId, userId, view.id, view.initial.name)}
      version={view.version}
      stale={!!view.id && (!selected || ruleEditVersion(selected, board) !== view.version)}
      back={() => selected ? inspect(selected.id) : list()}
      save={(rule, onConfirmed) => send(view.id ? { action: "edit", id: view.id, rule } : { action: "create", rule }, onConfirmed)} />
      : view.kind === "preview" && selected ? <TableRulePreview key={JSON.stringify([selected.id, selected.preview.key, selected.armed, pending?.id])}
        rule={selected} pending={pending} {...controls} back={list}
        edit={() => setView({ kind: "edit", initial: selected, id: selected.id, version: ruleEditVersion(selected, board) })} />
      : view.kind === "history" ? <>
        <div className="rule-heading">
          <button type="button" className="icon-button" onClick={list} aria-label="Back to rules"><ArrowLeft size={16} aria-hidden="true" /></button>
          <h3 tabIndex={-1}>Rule history</h3>
        </div>
        <p>Only GMs see the last {tableRuleHistoryLimit} outcomes, newest first.</p>
        {!board.history.length && <p>No rules have fired yet.</p>}
        {board.history.map((entry) => <RuleHistoryEntry key={entry.id + entry.reversal?.next} event={entry} controls={controls} />)}
      </> : <RuleList board={board} sources={sources} {...controls} inspect={inspect}
        create={(initial) => setView({ kind: "edit", initial })} history={() => setView({ kind: "history" })} />}
  </div>;
}
