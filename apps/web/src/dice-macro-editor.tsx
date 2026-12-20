import type { Actor } from "@open-tabletop/core";
import { macroLimits, macroPromptName, macroSheetFields, parseDiceMacro } from "@open-tabletop/dice-engine";
import { Check, HardDrive, Plus, Trash2, Users } from "lucide-react";
import { useRef, useState } from "react";
import { DiceMacroBuilder } from "./dice-macro-builder.js";
import { MacroAudienceControl } from "./dice-macro-review.js";
import { normalizeMacro, type MacroDraft, type MacroFields, type MacroScreen, type MacroUpdate } from "./dice-macro-state.js";
import { errorMessage } from "./sheet-format.js";

interface EditProps {
  screen: Extract<MacroScreen, { kind: "edit" }>;
  edits?: MacroDraft;
  actors: Actor[];
  selectedActorId?: string;
  canManage: boolean;
  busy: boolean;
  onSave(update: MacroUpdate): void;
  onChange(draft: MacroDraft): void;
}

export function DiceMacroEditor({ screen, edits, actors, selectedActorId, canManage, busy, onSave, onChange }: EditProps) {
  const { source, draft } = screen;
  const formulaInput = useRef<HTMLTextAreaElement>(null);
  const { scope, ...fields } = edits ?? { ...draft, scope: screen.scope };
  const [actorId, setActorId] = useState(() => actors.find((item) => item.id === selectedActorId)?.id ?? actors[0]?.id ?? "");
  const [prompt, setPrompt] = useState("Bonus");
  const [remove, setRemove] = useState(false);
  const [share, setShare] = useState(false);
  const actor = actors.find((row) => row.id === actorId);
  const available = actor ? macroSheetFields(actor.data) : [];
  const promptId = macroPromptName(prompt);
  const gmCommand = /^\/gmroll\s/i.test(fields.formula.trim());
  const visibility = gmCommand ? "gm_only" : fields.visibility;
  const publishing = !!source && scope === "campaign" && draft.visibility === "gm_only" && visibility === "public";
  function change(values: Partial<MacroDraft>) {
    const next = { ...fields, scope, ...values };
    if (/^\/gmroll\s/i.test(next.formula.trim())) next.visibility = "gm_only";
    setShare(false);
    setRemove(false);
    onChange(next);
  }
  function insert(term: string, replace = false) {
    const current = fields.formula.trim();
    const prefix = replace ? (gmCommand ? "/gmroll " : "") : current + (current && !/[+-]$/.test(current) ? " + " : "");
    change({ formula: prefix + term });
  }
  let validation = "";
  let summary = "";
  let payload: MacroFields | undefined;
  try {
    const plan = parseDiceMacro(fields.formula);
    summary = plan.fields.length + (plan.fields.length === 1 ? " sheet field" : " sheet fields")
      + " · " + plan.prompts.length + (plan.prompts.length === 1 ? " prompt" : " prompts");
    if (fields.name.trim()) payload = normalizeMacro({ ...fields, visibility });
  } catch (error) { validation = errorMessage(error); }

  return <form className="macro-form" onSubmit={(event) => {
    event.preventDefault();
    if (payload && !remove && !busy && (!publishing || share)) onSave({ source, scope, fields: payload });
  }}>
    <label><span>Macro name</span>
      <input type="text" required maxLength={120} value={fields.name} placeholder="Hold the bridge"
        onChange={(event) => change({ name: event.target.value })} />
    </label>
    {!source && canManage && <div className="macro-segment" role="group" aria-label="Save to">
      <button type="button" aria-pressed={scope === "device"} onClick={() => change({ scope: "device" })}>
        <HardDrive size={15} aria-hidden="true" /> This device
      </button>
      <button type="button" aria-pressed={scope === "campaign"} onClick={() => {
        if (scope !== "campaign") change({ scope: "campaign", visibility: "gm_only" });
      }}>
        <Users size={15} aria-hidden="true" /> Campaign
      </button>
    </div>}
    <label><span>Formula</span>
      <textarea ref={formulaInput} required rows={2} spellCheck={false} maxLength={macroLimits.length} value={fields.formula}
        placeholder="1d20 + @attributes.strength + @ask.bonus" onChange={(event) => change({ formula: event.target.value })} />
    </label>
    <small role="status" className={validation ? "macro-invalid" : undefined}>{validation || summary}</small>
    <section aria-label="Formula builder" className="macro-builder">
      {!!actors.length && <>
        <div className="macro-add">
          <label><span>Sample character</span>
            <select value={actor?.id ?? ""} onChange={(event) => setActorId(event.target.value)}>
              {!actor && <option value="">Choose a sheet</option>}
              {actors.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>
          <label><span>Add sheet field</span>
            <select value="" disabled={!available.length} onChange={(event) => { if (event.target.value) insert("@" + event.target.value); }}>
              <option value="">{available.length ? "Choose a field…" : "No fields"}</option>
              {available.map((field) => <option key={field.path} value={field.path}>
                {field.label} ({field.value > 0 ? "+" : ""}{field.value})
              </option>)}
            </select>
          </label>
        </div>
        <small>Each roller chooses a character they control. Sample values stay here.</small>
      </>}
      <div className="macro-add">
        <label><span>Ask each roll</span>
          <input type="text" value={prompt} maxLength={macroLimits.name} placeholder="Bonus"
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (promptId) insert("@ask." + promptId);
              }
            }} />
        </label>
        <button type="button" className="ghost-button" disabled={!promptId} onClick={() => insert("@ask." + promptId)}>
          <Plus size={14} aria-hidden="true" /> Add prompt
        </button>
      </div>
      <small>{promptId ? "Bonus prompts accept positive or negative whole numbers." : "Start with a letter. Use letters, numbers, spaces or underscores."}</small>
      <DiceMacroBuilder fields={available} apply={(term, replace) => {
        insert(term, replace);
        formulaInput.current?.focus();
      }} />
    </section>
    <MacroAudienceControl value={visibility} locked={gmCommand} onChange={(value) => change({ visibility: value })} />
    <p>{scope === "device" ? "Saved for this account and campaign in this browser. "
      : visibility === "public" ? "Players can see the name and formula. " : "Only campaign managers can see this macro. "}
      {visibility === "public" ? "Rolls default to public." : "Rolls always go to the GM channel."}</p>
    {publishing && <label className="macro-confirm"><input type="checkbox" checked={share} onChange={(event) => setShare(event.target.checked)} />
      Share this private macro with the table</label>}
    {remove && source ? <div className="macro-changed">
      <p>Delete {draft.name}? Hotbar shortcuts to this macro will stop working.</p>
      <div className="macro-actions">
        <button type="button" className="ghost-button" onClick={() => setRemove(false)}>Keep macro</button>
        <button type="button" className="ghost-button danger" disabled={busy} onClick={() => onSave({ source, scope })}>Delete macro</button>
      </div>
    </div> : <div className="macro-actions">
      {source && <button type="button" className="ghost-button" disabled={busy} onClick={() => setRemove(true)}>
        <Trash2 size={15} aria-hidden="true" /> Delete
      </button>}
      <button type="submit" className="primary-button" disabled={busy || !payload || (publishing && !share)}>
        <Check size={15} aria-hidden="true" />{busy ? "Saving…" : source ? "Save changes" : "Save macro"}
      </button>
    </div>}
  </form>;
}
