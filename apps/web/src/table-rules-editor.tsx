import { tableSounds } from "@open-tabletop/api-contracts/audio-cue";
import { tableRuleSounds, type TableRuleDraft, type TableRuleEffects, type TableRuleTrigger } from "@open-tabletop/api-contracts/table-rules";
import { ArrowLeft, ArrowRight, LockKeyhole, UsersRound } from "lucide-react";
import { RuleProgramEditor } from "./table-rule-blocks.js";
import { GameTriggerFields } from "./table-rule-fields.js";
import { validDeviceRuleDraft } from "./table-rule-device.js";
import { useTableDraft } from "./table-tool-drafts.js";
import { chooseTrigger, mapTrigger, ruleDraft, ruleProblem, ruleTriggers, type RuleSources } from "./table-rules-state.js";

interface RuleEditorProps {
  initial: TableRuleDraft;
  draftKey?: string;
  version?: string;
  sources: RuleSources;
  editing: boolean;
  stale: boolean;
  busy: boolean;
  back(): void;
  save(rule: TableRuleDraft, onConfirmed: () => void): void;
}

function RuleSource({ trigger, sources, change }: {
  trigger: TableRuleTrigger;
  sources: RuleSources;
  change(value: TableRuleTrigger): void;
}) {
  const { clocks, scenes } = sources;
  const scene = "sceneId" in trigger ? scenes.find((row) => row.id === trigger.sceneId) : undefined;
  const doors = scene?.walls.filter((wall) => wall.kind === "door") ?? [];
  const areas = scene?.foregroundTiles ?? [];
  const kinds = Object.keys(ruleTriggers) as Array<TableRuleTrigger["kind"]>;
  return <>
    <div className="rule-fields">
      <label>When
        <select value={trigger.kind} onChange={(event) => change(chooseTrigger(event.target.value as TableRuleTrigger["kind"], sources))}>
          {kinds.filter((kind) => kind !== "game" || !!sources.actors || trigger.kind === "game").map((kind) => <option key={kind} value={kind}>{ruleTriggers[kind]}</option>)}
        </select>
      </label>
      {"sceneId" in trigger && <label>Scene
        <select value={scene?.id ?? ""} onChange={(event) => change(mapTrigger(trigger.kind, scenes.find((row) => row.id === event.target.value)))}>
          {!scene && <option value="">Choose a scene</option>}
          {scenes.map((row) => <option key={row.id} value={row.id}>{row.name}{row.active ? " · Live" : ""}</option>)}
        </select>
      </label>}
      {trigger.kind === "clock" && <label>Trigger clock
        <select value={trigger.clockId} onChange={(event) => change({ ...trigger, clockId: event.target.value })}>
          {!clocks.some((clock) => clock.id === trigger.clockId) && <option value="">Choose a clock</option>}
          {clocks.map((clock) => <option key={clock.id} value={clock.id}>{clock.label} · {clock.filled}/{clock.segments}</option>)}
        </select>
      </label>}
      {trigger.kind === "round" && <label>Round
        <input type="number" min={1} max={999} required step={1} value={trigger.round || ""}
          onChange={(event) => change({ ...trigger, round: Number(event.target.value) })} />
      </label>}
    </div>
    {trigger.kind === "game" && <GameTriggerFields value={trigger} sources={sources} change={change} />}
    {trigger.kind === "area" && <label>Foreground area
      <select value={trigger.tileId} onChange={(event) => change({ ...trigger, tileId: event.target.value })}>
        {!areas.some((area) => area.id === trigger.tileId) && <option value="">Choose an area</option>}
        {areas.map((area) => <option key={area.id} value={area.id}>{area.label} · {Math.round(area.x)}, {Math.round(area.y)}</option>)}
      </select>
    </label>}
    {trigger.kind === "door" && <label>Door
      <select value={trigger.wallId} onChange={(event) => change({ ...trigger, wallId: event.target.value })}>
        {!doors.some((door) => door.id === trigger.wallId) && <option value="">Choose a door</option>}
        {doors.map((door) => <option key={door.id} value={door.id}>
          {Math.round(door.x1)}, {Math.round(door.y1)} → {Math.round(door.x2)}, {Math.round(door.y2)} · {door.open ? "Open" : "Closed"}
        </option>)}
      </select>
    </label>}
    {trigger.kind === "area" && <p>On the live map, a player-owned token must finish a move with its center inside the area.</p>}
    {trigger.kind === "clock" && <p>Triggers on a direct change to full. Clock advances from other rules are ignored.</p>}
    {trigger.kind === "door" && <p>Triggers when the closed door opens on the live map.</p>}
  </>;
}

export function TableRuleEditor({ initial, draftKey, version, sources, editing, stale, busy, back, save }: RuleEditorProps) {
  const { draft, update, notice, reset } = useTableDraft(draftKey,
    { ...ruleDraft(initial), sourceVersion: version ?? null }, validDeviceRuleDraft, busy, stale ? back : undefined);
  const { trigger, effects } = draft;
  const older = draft.sourceVersion !== (version ?? null);
  const issue = stale ? "This rule changed elsewhere. Go back and review the current version."
    : older ? "This draft belongs to an earlier version. Copy any edits you need and discard it to load the latest rule."
    : ruleProblem(draft, sources);
  function effect(patch: Partial<TableRuleEffects>) {
    update({ effects: { ...effects, ...patch } });
  }
  return <form className="table-tools-stack rule-editor" onSubmit={(event) => {
    event.preventDefault();
    if (!issue && !busy) save(ruleDraft(draft), reset);
  }}>
    <div className="rule-heading">
      <button type="button" className="icon-button" aria-label="Back from rule editor" onClick={back} disabled={busy}>
        <ArrowLeft size={17} aria-hidden="true" />
      </button>
      <h3 tabIndex={-1}>{editing ? "Edit rule" : "New rule"}</h3>
    </div>
    {editing && <p>Saving disables the old rule and clears its pending decision. Review the new preview before arming it.</p>}
    {!stale && older && <details>
      <summary>Review saved rule</summary>
      <p>{initial.name} · {ruleTriggers[initial.trigger.kind]}</p>
      {initial.effects.notice && <p>GM reminder — {initial.effects.notice}</p>}
      {initial.effects.narration && <p>Public chat — {initial.effects.narration}</p>}
    </details>}
    <label>Rule name
      <input required maxLength={80} value={draft.name} placeholder="The watch arrives" onChange={(event) => update({ name: event.target.value })} />
    </label>
    <RuleSource trigger={trigger} sources={sources} change={(value) => update({
      trigger: value, mode: value.kind === "manual" ? "review" : draft.mode,
    })} />
    {(sources.actors || effects.game) && <RuleProgramEditor trigger={trigger} sources={sources} game={effects.game}
      change={(game) => effect({ game })} />}
    <div className="rule-fields">
      <label><span className="rule-audience"><LockKeyhole size={14} aria-hidden="true" />GM reminder</span>
        <textarea rows={2} maxLength={600} placeholder="Optional private note" value={effects.notice ?? ""}
          onChange={(event) => effect({ notice: event.target.value })} />
      </label>
      <label><span className="rule-audience"><UsersRound size={14} aria-hidden="true" />Public chat</span>
        <textarea rows={2} maxLength={600} placeholder="Optional narration" value={effects.narration ?? ""}
          onChange={(event) => effect({ narration: event.target.value })} />
      </label>
      <label>Advance clock
        <select value={effects.clockId ?? ""} onChange={(event) => effect({ clockId: event.target.value })}>
          <option value="">None</option>
          {effects.clockId && !sources.clocks.some((clock) => clock.id === effects.clockId) &&
            <option value={effects.clockId}>Missing clock</option>}
          {sources.clocks.map((clock) => <option key={clock.id} value={clock.id}
            disabled={trigger.kind === "clock" && clock.id === trigger.clockId}>{clock.label} · +1</option>)}
        </select>
      </label>
      <label>Sound
        <select value={effects.sound ?? ""} onChange={(event) => effect({ sound: tableRuleSounds.find((key) => key === event.target.value) })}>
          <option value="">None</option>
          {tableRuleSounds.map((key) => <option key={key} value={key}>{tableSounds[key].name}</option>)}
        </select>
      </label>
    </div>
    <div className="rule-fields">
      {trigger.kind !== "manual" && <label>Run mode
        <select value={draft.mode} onChange={(event) => update({ mode: event.target.value === "automatic" ? "automatic" : "review" })}>
          <option value="review">Ask a GM first</option>
          <option value="automatic">Run automatically</option>
        </select>
      </label>}
      <label className="rule-check"><input type="checkbox" checked={draft.repeat} onChange={(event) => update({ repeat: event.target.checked })} />
        Keep armed after use</label>
    </div>
    <div className="rule-submit">
      <p aria-live="polite">{issue || "Saves a disabled draft for the GMs to preview."}</p>
      <button type="submit" className="primary-button" disabled={!!issue || busy}>
        Save draft <ArrowRight size={16} aria-hidden="true" />
      </button>
    </div>
    {notice}
  </form>;
}
