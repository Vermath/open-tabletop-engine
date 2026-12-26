import { runStepLimits as limits } from "@open-tabletop/api-contracts";
import type { Encounter, Handout, Scene } from "@open-tabletop/core";
import { ArrowDown, ArrowUp, ChevronRight, ListOrdered, Play, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { browserUuid } from "./browser-uuid.js";
import { t } from "./i18n.js";
import { PartyRollFields, usePartyRollRoster } from "./party-roll-composer.js";
import { agendaLines, canConvertAgenda, changeStepAction, plannedRoll, splitAgendaLine, stepActions, type RollStep, type Step } from "./session-run.js";
import "./party-roll-panel.css";
import "./session-run.css";

export interface SessionPlanResources {
  campaignId: string;
  scenes: Scene[];
  encounters: Encounter[];
  handouts?: Pick<Handout, "id" | "title" | "campaignId">[];
  canRequestRoll?: boolean;
}

interface EditorProps extends SessionPlanResources {
  agenda: string;
  steps: Step[];
  busy: boolean;
  onChange(steps: Step[]): void;
  onRun?(stepId?: string): void;
}

function RollFields({ step, campaignId, update }: { step: RollStep; campaignId: string; update(step: Step): void }) {
  const draft = plannedRoll(step, "");
  const roster = usePartyRollRoster(`/api/v1/campaigns/${encodeURIComponent(campaignId)}/party-roll-requests`, draft, true);
  return <div className="planned-roll">
    <PartyRollFields planning draft={draft} roster={roster} busy={false} setDraft={(value) => update({
      ...step, rollId: value.rollId, instruction: value.instruction, recipients: value.recipients,
      dc: value.dc ? Number(value.dc) : undefined,
    })} />
    <small>{t("The DC starts private. Check the recipients and send during play.")}</small>
  </div>;
}

function TargetField({ step, options, update }: {
  step: Extract<Step, { kind: "scene" | "handout" | "encounter" }>;
  options: { id: string; name: string }[];
  update(step: Step): void;
}) {
  return <label>{t("Linked record")}
    <select value={step.targetId ?? ""} onChange={(event) => update({ ...step, targetId: event.target.value || undefined })}>
      <option value="">{t("Choose a record")}</option>
      {step.targetId && !options.some((row) => row.id === step.targetId) && <option value={step.targetId} disabled>{t("Unavailable")}</option>}
      {options.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
    </select>
  </label>;
}

export function SessionStepEditor(props: EditorProps) {
  const { steps, busy, onChange } = props;
  const [editing, setEditing] = useState("");
  const [removing, setRemoving] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const actions = stepActions();
  const lines = agendaLines(props.agenda);
  const toggle = (id: string) => { setEditing(id); setRemoving(""); };
  function add(lines: string[]) {
    const next = lines.map((line) => ({
      id: browserUuid(), kind: "note" as const, ...splitAgendaLine(line),
    }));
    onChange([...steps, ...next]);
    toggle(next[0]!.id);
  }
  function move(from: number, to: number) {
    const next = steps.slice();
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
    setRemoving("");
  }
  return <details className="session-steps">
    <summary><ListOrdered size={16} aria-hidden="true" /> {t("Run session steps")} · {steps.length}</summary>
    <p>{t("Private to campaign managers. Each step opens a tool when you choose. Moving between steps never sends anything.")}</p>
    <fieldset disabled={busy}>
      <legend className="sr-only">{t("Run session steps")}</legend>
      {steps.map((step, index) => {
        const expanded = step.id === editing;
        const update = (next: Step) => onChange(steps.map((row) => row.id === step.id ? next : row));
        return <div className="plan-step" key={step.id}>
          <button className="plan-step-heading" type="button" aria-expanded={expanded} onClick={() => toggle(expanded ? "" : step.id)}>
            <ChevronRight size={14} aria-hidden="true" />
            <strong>{index + 1}. {step.title.trim() || t("Untitled step")}</strong><span>{actions[step.kind]}</span>
          </button>
          {expanded && <div className="plan-step-fields">
            <label>{t("Step title")}<input autoFocus maxLength={limits.title} value={step.title} required
              onChange={(event) => update({ ...step, title: event.target.value })} /></label>
            <label>{t("Private instruction")}<textarea rows={2} value={step.note ?? ""} maxLength={limits.note}
              onChange={(event) => update({ ...step, note: event.target.value })} /></label>
            <label>{t("Step action")}<select value={step.kind}
              onChange={(event) => update(changeStepAction(step, event.target.value as Step["kind"]))}>
              {Object.entries(actions).map(([kind, label]) => <option key={kind} value={kind} disabled={kind === "roll" && !props.canRequestRoll}>{label}</option>)}
            </select></label>
            {step.kind === "roll" && (props.canRequestRoll
              ? <RollFields campaignId={props.campaignId} step={step} update={update} />
              : <small>{t("You need permission to request party rolls.")}</small>)}
            {(step.kind === "handout" || step.kind === "scene" || step.kind === "encounter") && <TargetField step={step} update={update}
              options={(step.kind === "handout" ? (props.handouts ?? []).map((row) => ({ ...row, name: row.title }))
                : step.kind === "scene" ? props.scenes : props.encounters).filter((row) => row.campaignId === props.campaignId)} />}
            {step.kind === "encounter" && <small>{t("If you use Linked encounters, select this encounter there too so its battles count in the recap.")}</small>}
            <label>{t("Recap line (optional)")}<input value={step.recapNote ?? ""} maxLength={limits.recapNote}
              onChange={(event) => update({ ...step, recapNote: event.target.value })} /></label>
            <small>{t("Only this line can be added to session notes during play.")}</small>
            <div className="button-row wrap">
              <button type="button" className="icon-button" aria-label={t("Move step up")} title={t("Move step up")} disabled={!index} onClick={() => move(index, index - 1)}><ArrowUp size={16} /></button>
              <button type="button" className="icon-button" aria-label={t("Move step down")} title={t("Move step down")} disabled={index === steps.length - 1} onClick={() => move(index, index + 1)}><ArrowDown size={16} /></button>
              {props.onRun && <button type="button" className="ghost-button small" onClick={() => props.onRun?.(step.id)}><Play size={14} /> {t("Run from here")}</button>}
              {removing !== step.id
                ? <button type="button" className="ghost-button small" onClick={() => setRemoving(step.id)}><Trash2 size={14} /> {t("Remove step")}</button>
                : <>
                  <button type="button" className="ghost-button small" onClick={() => setRemoving("")}>{t("Keep step")}</button>
                  <button type="button" className="danger-button small" onClick={() => {
                    onChange(steps.filter((row) => row.id !== step.id));
                    toggle("");
                    addButton.current?.focus();
                  }}>{t("Confirm removal")}</button>
                </>}
            </div>
          </div>}
        </div>;
      })}
      <div className="button-row wrap">
        <button type="button" ref={addButton} className="ghost-button small" disabled={steps.length >= limits.count}
          onClick={() => add([""])}><Plus size={15} /> {t("Add step")}</button>
        {!steps.length && canConvertAgenda(lines) &&
          <button type="button" className="ghost-button small" onClick={() => add(lines)}>{t("Use agenda lines")}</button>}
      </div>
      {!steps.length && <small>{t("Without custom steps, Run session follows the agenda one line at a time, then the linked scenes and encounters.")}</small>}
      {steps.length === limits.count && <small>{t("The plan has reached its limit of {0} steps.", limits.count)}</small>}
    </fieldset>
  </details>;
}
