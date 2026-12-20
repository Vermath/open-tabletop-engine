import type { Actor } from "@open-tabletop/core";
import { macroInputLabel, macroPromptRange, macroSheetFields, parseDiceMacro, type MacroD20 } from "@open-tabletop/dice-engine";
import { Dices, Eye, LockKeyhole, RefreshCw, UserRound } from "lucide-react";
import { useState } from "react";
import { macroVisibility, prepareMacroRoll, privateMacro, type MacroAudience, type MacroRoll, type MacroSource } from "./dice-macro-state.js";
import { errorMessage, safeProbabilityRange } from "./sheet-format.js";

interface ReviewProps {
  campaignId: string;
  source: MacroSource;
  visibility: MacroAudience;
  privateOnly?: boolean;
  inviteMessageId?: string;
  actors: Actor[];
  selectedActorId?: string;
  busy: boolean;
  onRoll(data: MacroRoll): void;
}

export function MacroAudienceControl({ value, onChange, locked = false }: {
  value: MacroAudience; onChange(visibility: MacroAudience): void; locked?: boolean;
}) {
  if (locked) return <div className="macro-private"><LockKeyhole size={15} aria-hidden="true" /> GM only</div>;
  return <div className="macro-segment" role="group" aria-label="Roll audience">
    <button type="button" aria-pressed={value === "public"} onClick={() => onChange("public")}><Eye size={15} aria-hidden="true" /> Public</button>
    <button type="button" aria-pressed={value === "gm_only"} onClick={() => onChange("gm_only")}><LockKeyhole size={15} aria-hidden="true" /> GM only</button>
  </div>;
}

function actorVersion(actor?: Actor) {
  return actor && { id: actor.id, updatedAt: actor.updatedAt };
}

function reviewedValue(value: string | undefined): number {
  if (!value?.trim() || !/^[+-]?\d+$/.test(value)) throw new Error("Enter a whole number for each prompt.");
  return Number(value);
}

export function DiceMacroReview(props: ReviewProps) {
  const { actors, source } = props;
  const [selection, setSelection] = useState(() => actorVersion(actors.find((item) => item.id === props.selectedActorId)
    ?? (actors.length === 1 ? actors[0] : undefined)));
  const [visibility, setVisibility] = useState(() => macroVisibility(source, props.visibility));
  const [answers, setAnswers] = useState<Map<string, string>>(new Map());
  const [mode, setMode] = useState<MacroD20>();
  const actor = actors.find((item) => item.id === selection?.id);
  let plan: ReturnType<typeof parseDiceMacro>;
  try { plan = parseDiceMacro(source.formula); }
  catch (error) { return <p role="alert">{errorMessage(error)} Edit the macro before rolling.</p>; }
  const stale = !!plan.fields.length && !!selection && actor?.updatedAt !== selection.updatedAt;
  const fields = actor ? macroSheetFields(actor.data) : [];
  const prompts = plan.prompts.map((name) => ({ name, ...macroPromptRange(plan, name) }));
  const audience = macroVisibility(source, props.privateOnly ? "gm_only" : visibility);
  let request: MacroRoll | undefined;
  let reason = "";
  try {
    request = prepareMacroRoll(props.campaignId, source, audience, {
      actor, d20: mode, inviteMessageId: props.inviteMessageId,
      inputs: prompts.map(({ name, initial }) => ({ name, value: reviewedValue(answers.get(name) ?? initial) })),
    });
  } catch (error) { reason = errorMessage(error); }
  const range = request && safeProbabilityRange(request.formula);
  const title = source.scope === "inline" ? "Table roll" : source.name;
  return <form className="macro-form" onSubmit={(event) => {
    event.preventDefault();
    if (request && !stale && !props.busy) props.onRoll(request);
  }}>
    <div className="macro-source">
      <h3>{title}</h3>
      <code>{source.formula}</code>
    </div>
    {!!plan.fields.length && <>
      <label><span><UserRound size={15} aria-hidden="true" /> Character</span>
        <select value={actor?.id ?? ""} onChange={(event) => setSelection(actorVersion(actors.find((item) => item.id === event.target.value)))}>
          <option value="">{actors.length ? "Choose a character" : "No character available"}</option>
          {actors.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </label>
      <dl className="macro-bindings">
        {plan.fields.map(({ label, path }) => {
          const value = fields.find((item) => item.path === path)?.value;
          return <div key={path}><dt>{label}</dt><dd>{value === undefined ? "—" : value > 0 ? "+" + value : value}</dd></div>;
        })}
      </dl>
      {stale && <div className="macro-changed" role="alert">
        <p>{actor ? "The character changed. Check the new values before rolling." : "This character is unavailable. Choose another sheet."}</p>
        {actor && <button type="button" className="ghost-button" onClick={() => setSelection(actorVersion(actor))}>
          <RefreshCw size={14} aria-hidden="true" /> Use current values
        </button>}
      </div>}
    </>}
    {!!prompts.length && <div className="macro-prompts">
      {prompts.map(({ name, min, max, initial }) => <label key={name}><span>{macroInputLabel(name)}</span>
        <input type="number" required step={1} min={min} max={max} inputMode={min > 0 ? "numeric" : undefined}
          placeholder={min > 0 ? `${min} to ${max}` : undefined}
          value={answers.get(name) ?? initial} onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => { const value = event.target.value; setAnswers((before) => new Map(before).set(name, value)); }} />
      </label>)}
    </div>}
    {plan.d20 && <div className="macro-segment" role="group" aria-label="D20 mode">
      {(["normal", "advantage", "disadvantage"] as const).map((value) => <button key={value} type="button"
        aria-pressed={(mode ?? plan.d20) === value} onClick={() => setMode(value)}>{macroInputLabel(value)}</button>)}
    </div>}
    <div className="macro-result" role="status">
      <small>Roll preview</small>
      {request ? <><code>{request.formula}</code>
        <p>{range ? "Possible total " + range.min + " to " + range.max : "No bounded range"}</p>
      </> : <p>{reason}</p>}
    </div>
    <MacroAudienceControl value={audience} onChange={setVisibility} locked={props.privateOnly || privateMacro(source)} />
    <p>{audience === "public" ? "Everyone sees the dice and modifiers in the preview." : "This roll goes to the GM channel."}
      {source.scope === "device" && " The personal macro name stays on this device."}</p>
    <div className="macro-actions">
      <button type="submit" className="primary-button" disabled={props.busy || stale || !request}>
        <Dices size={16} aria-hidden="true" />{props.busy ? "Rolling…" : audience === "public" ? "Roll for everyone" : "Roll for GM"}
      </button>
    </div>
  </form>;
}
