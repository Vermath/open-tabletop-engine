import type { TableRule, TableRulePrompt } from "@open-tabletop/api-contracts";
import { ArrowLeft, Check, LockKeyhole, Pencil, Play, ShieldCheck, Trash2, UsersRound } from "lucide-react";
import { useState } from "react";
import { ruleTime, type TableRuleControls } from "./table-rules-state.js";

export function RuleEffects({ rule }: { rule: TableRule }) {
  return <div className="rule-effects">
    {!!rule.preview.mechanics?.length && <div className="rule-wide">
      <h4 className="rule-audience"><ShieldCheck size={14} aria-hidden="true" />Character effects</h4>
      <ul className="rule-mechanics">{rule.preview.mechanics.map((entry, i) => <li key={i}>{entry}</li>)}</ul>
      <p>Changes appear on the affected sheets. Only GMs see the rule and its dice.</p>
    </div>}
    <div>
      <h4 className="rule-audience"><LockKeyhole size={14} aria-hidden="true" />GMs only</h4>
      <p>{rule.effects.notice ?? "Rule name, trigger and history"}</p>
    </div>
    <div>
      <h4 className="rule-audience"><UsersRound size={14} aria-hidden="true" />Everyone</h4>
      {rule.preview.shared.length
        ? <ul>{rule.preview.shared.map((entry) => <li key={entry}>{entry}</li>)}</ul>
        : <p>No public effects</p>}
    </div>
  </div>;
}

interface DecisionProps extends TableRuleControls {
  rule: TableRule;
  prompt: TableRulePrompt;
}

export function RuleDecision({ rule, prompt, busy, send, stopped }: DecisionProps) {
  const problem = prompt.problem ?? rule.preview.problem;
  return <article className="rule-decision">
    <div className="rule-heading">
      <strong>{rule.name}</strong>
      <time dateTime={prompt.occurredAt}>{ruleTime(prompt.occurredAt)}</time>
    </div>
    <p>{prompt.reason}</p>
    {!!prompt.recipients?.length && <strong>Applies to {prompt.recipients.join(", ")}</strong>}
    <RuleEffects rule={rule} />
    {problem && <p className="table-danger">{problem}</p>}
    <div className="table-tools-buttons">
      <button type="button" className="ghost-button" disabled={busy}
        onClick={() => send({ action: "dismiss", promptId: prompt.id })}>Skip</button>
      <button type="button" className="primary-button" disabled={busy || stopped || !!problem}
        onClick={() => send({ action: "approve", promptId: prompt.id })}>
        <Check size={16} aria-hidden="true" />Approve and run
      </button>
    </div>
  </article>;
}

interface RulePreviewProps extends TableRuleControls {
  rule: TableRule;
  pending?: TableRulePrompt;
  back(): void;
  edit(): void;
}

export function TableRulePreview({ rule, pending, busy, stopped, send, back, edit }: RulePreviewProps) {
  const [consent, setConsent] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { armed, id, mode, preview } = rule;
  const manual = rule.trigger.kind === "manual";
  const automatic = mode === "automatic";
  return <div className="table-tools-stack">
    <div className="rule-heading">
      <button type="button" className="icon-button" aria-label="Back to rules" onClick={back} disabled={busy}>
        <ArrowLeft size={17} aria-hidden="true" />
      </button>
      <h3 tabIndex={-1}>{rule.name}</h3>
      <span className="rule-badge" data-state={armed ? "armed" : "off"}>{armed ? "Armed" : "Off"}</span>
    </div>
    {pending ? <RuleDecision rule={rule} prompt={pending} busy={busy} stopped={stopped} send={send} /> : <>
      <div className="rule-preview">
        <h4 className="rule-audience"><ShieldCheck size={15} aria-hidden="true" />Activation preview</h4>
        <strong>{preview.when}</strong>
        <p>{manual ? "On demand" : automatic ? "Automatic" : "Requires GM approval"} · {rule.repeat ? "Stays armed" : "Disarms after one use"}</p>
        <RuleEffects rule={rule} />
        {preview.problem && <p role="alert">{preview.problem}</p>}
      </div>
      {automatic && !armed && <label className="rule-check rule-consent">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
        Allow this rule to run automatically without asking a GM.
      </label>}
      {!armed && <button type="button" className="primary-button"
        disabled={busy || !!preview.problem || (automatic && !consent)}
        onClick={() => send({ action: "arm", id, previewKey: preview.key })}>
        <ShieldCheck size={16} aria-hidden="true" />Arm rule
      </button>}
      {armed && manual && <button type="button" className="primary-button" disabled={busy || stopped || !!preview.problem}
        onClick={() => send({ action: "run", id, previewKey: preview.key })}><Play size={16} aria-hidden="true" />Run now</button>}
      {armed && !manual && !preview.problem && !stopped && <p role="status">
        {automatic ? "Ready to run on the next trigger." : "You’ll get a decision here on the next trigger."}
      </p>}
    </>}
    {deleting ? <div className="rule-delete">
      <p>Delete this rule and any pending decision? Past outcomes stay in History.</p>
      <div className="table-tools-buttons">
        <button type="button" className="ghost-button" disabled={busy} onClick={() => setDeleting(false)}>Keep rule</button>
        <button type="button" className="ghost-button table-danger" disabled={busy}
          onClick={() => send({ action: "delete", id })}>Confirm deletion</button>
      </div>
    </div> : <div className="table-tools-buttons">
      {armed && <button type="button" className="ghost-button" disabled={busy} onClick={() => send({ action: "disarm", id })}>
        Disable rule
      </button>}
      <button type="button" className="ghost-button" disabled={busy} onClick={edit}>
        <Pencil size={15} aria-hidden="true" />Edit
      </button>
      <button type="button" className="ghost-button" disabled={busy} onClick={() => setDeleting(true)}>
        <Trash2 size={15} aria-hidden="true" />Delete
      </button>
    </div>}
  </div>;
}
