import type { TableClock } from "@open-tabletop/api-contracts";
import { ChartPie, Check, Minus, Pause, Pencil, Play, Plus, RotateCcw, Timer } from "lucide-react";
import { useId, useState } from "react";
import { activityKey, timerDuration, useTableDraft, validClockDraft, validTimerDraft } from "./table-tool-drafts.js";
import { ToolRing, type TableToolControls } from "./table-tools-common.js";
import { countdownLabel, tableTarget, timerStatus } from "./table-tools-state.js";

function NewTimer(controls: TableToolControls) {
  const { tools, busy, send } = controls;
  const { draft, update, reset, notice } = useTableDraft(activityKey(controls, "table-timer"),
    { label: "", minutes: "5", seconds: "0" }, validTimerDraft, busy);
  const { label, minutes, seconds } = draft;
  const duration = timerDuration(draft);
  return <form className="table-tools-stack" onSubmit={async (event) => {
    event.preventDefault();
    if (busy || !duration || tools.pauseRequestedAt) return;
    if (await send({ action: "timer.start", label: label.trim() || "Countdown", seconds: duration, expectedUpdatedAt: tools.updatedAt })) reset();
  }}>
    <label>Timer name<input disabled={busy} maxLength={60} value={label} placeholder="Countdown" onChange={(event) => update({ label: event.target.value })} /></label>
    <div className="table-timer-duration">
      <label>Minutes<input type="number" disabled={busy} inputMode="numeric" min={0} max={1440} step={1} value={minutes} onChange={(event) => update({ minutes: event.target.value })} /></label>
      <label>Seconds<input type="number" disabled={busy} inputMode="numeric" min={0} max={59} step={1} value={seconds} onChange={(event) => update({ seconds: event.target.value })} /></label>
    </div>
    <div className="table-tools-buttons" role="group" aria-label="Timer presets">
      {[30, 60, 300, 900].map((preset) => <button type="button" className="ghost-button" key={preset}
        aria-pressed={duration === preset} disabled={busy} onClick={() => update({ minutes: String(Math.floor(preset / 60)), seconds: String(preset % 60) })}>
        {preset < 60 ? preset + "s" : preset / 60 + " min"}
      </button>)}
    </div>
    {!duration && <p role="alert">Choose whole minutes and seconds, from one second to 24 hours.</p>}
    <button type="submit" className="primary-button" disabled={busy || !duration || !!tools.pauseRequestedAt}>
      <Play size={16} aria-hidden="true" /> Start timer
    </button>
    <p>{tools.pauseRequestedAt ? "End the table pause before starting a countdown." : "Everyone sees the same countdown. A table pause stops the timer."}</p>
    {notice}
  </form>;
}

export function TableTimerPanel(props: TableToolControls & { seconds: number }) {
  const { tools, canManage, busy, send, seconds } = props;
  const { timer } = tools;
  if (!timer) return canManage ? <NewTimer {...props} />
    : <div className="table-tools-empty"><Timer size={30} aria-hidden="true" /><h3>No countdown</h3><p>When the GM starts a timer, you can follow it here.</p></div>;
  const running = !!timer.endsAt && seconds > 0;
  return <div className="table-tools-stack">
    <div className="table-timer-face">
      <h3>{timer.label}</h3>
      <ToolRing value={seconds} max={timer.seconds} color={!seconds ? "gold" : seconds <= 10 ? "ember" : "jade"}>
        <strong role="timer" aria-label={timer.label} data-long={seconds >= 3600}>{countdownLabel(seconds)}</strong>
        <span role="status">{timerStatus(timer, seconds)}</span>
      </ToolRing>
    </div>
    {canManage && <div className="table-tools-buttons">
      {seconds > 0 && <button type="button" className="primary-button" disabled={busy || !!tools.pauseRequestedAt}
        onClick={() => void send({ action: running ? "timer.pause" : "timer.resume", ...tableTarget(timer) })}>
        {running ? <><Pause size={16} aria-hidden="true" /> Pause timer</> : <><Play size={16} aria-hidden="true" /> Resume timer</>}
      </button>}
      <button type="button" className={seconds ? "ghost-button" : "primary-button"} disabled={busy || !!tools.pauseRequestedAt}
        onClick={() => void send({ action: "timer.restart", ...tableTarget(timer) })}>
        <RotateCcw size={15} aria-hidden="true" /> Restart
      </button>
      <button type="button" className="ghost-button" disabled={busy}
        onClick={() => void send({ action: "timer.clear", ...tableTarget(timer) })}>Clear timer</button>
    </div>}
    {!!tools.pauseRequestedAt && timer.remainingMs !== undefined && <p>The timer stays paused until the GM resumes it.</p>}
  </div>;
}

type ClockEditorProps = TableToolControls & {
  clock?: TableClock;
  onClose?: () => void;
};

function ClockEditor(controls: ClockEditorProps) {
  const { tools, clock, busy, send, onClose } = controls;
  const initial = { label: clock?.label ?? "", segments: clock?.segments ?? 6, color: clock?.color ?? "gold", revision: clock?.updatedAt ?? null };
  const { draft, update, reset, notice } = useTableDraft(activityKey(controls, "table-clock", clock?.id ?? "new"), initial,
    (value): value is typeof initial => validClockDraft(value, clock), busy, clock ? onClose : undefined);
  const { label, segments, color } = draft;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const id = useId();
  const stale = clock && (clock.updatedAt !== draft.revision ||
    tools.clocks.find((item) => item.id === clock.id)?.updatedAt !== clock.updatedAt);
  function finish() { reset(); onClose?.(); }
  return <form className="table-tools-stack" onSubmit={async (event) => {
    event.preventDefault();
    if (busy || !label.trim() || stale || confirmDelete) return;
    const saved = await send(clock ? { action: "clock.edit", ...tableTarget(clock), label, color }
      : { action: "clock.add", expectedUpdatedAt: tools.updatedAt, label, color, segments });
    if (saved) finish();
  }}>
    <div className="table-tools-clock-editor">
      <ToolRing segmented value={clock ? clock.filled : 0} max={segments} color={color}>
        <strong>{clock ? clock.filled : 0}/{segments}</strong>
      </ToolRing>
      <div className="table-tools-stack">
        <label>Clock name<input required maxLength={60} disabled={busy || confirmDelete} value={label} placeholder="The alarm is raised" onChange={(event) => update({ label: event.target.value })} /></label>
        {!clock && <label>Segments<select value={segments} disabled={busy} onChange={(event) => update({ segments: Number(event.target.value) })}>
          {Array.from({ length: 11 }, (_, index) => <option key={index} value={index + 2}>{index + 2}</option>)}
        </select></label>}
      </div>
    </div>
    <fieldset className="table-clock-colors" disabled={busy || confirmDelete}>
      <legend>Color</legend>
      {(["gold", "jade", "ember", "sky"] as const).map((tone) => <label key={tone} data-color={tone}>
        <input type="radio" name={id} value={tone} checked={color === tone} onChange={() => update({ color: tone })} />
        <span aria-hidden="true">{color === tone && <Check size={13} />}</span>
        {tone.charAt(0).toUpperCase() + tone.slice(1)}
      </label>)}
    </fieldset>
    {stale && <p role="alert">This clock changed. Go back to see the latest progress. Discard your draft before editing the new version.</p>}
    {clock && confirmDelete ? <>
      <p>Remove “{clock.label}” and its progress for everyone?</p>
      <div className="table-tools-buttons">
        <button type="button" className="ghost-button" onClick={() => setConfirmDelete(false)}>Keep clock</button>
        <button type="button" className="ghost-button table-danger" disabled={busy || stale}
          onClick={async () => { if (!busy && !stale && await send({ action: "clock.remove", ...tableTarget(clock) })) finish(); }}>Remove clock</button>
      </div>
    </> : <div className="table-tools-buttons">
      {clock && <button type="button" disabled={busy || stale} className="ghost-button table-danger" onClick={() => setConfirmDelete(true)}>Delete</button>}
      {onClose && <button type="button" className="ghost-button" disabled={busy} onClick={onClose}>Back</button>}
      <button type="submit" className="primary-button" disabled={busy || !label.trim() || stale}>
        {clock ? "Save clock" : "Add clock"}
      </button>
    </div>}
    {!clock && <p>Progress clocks are shared and saved with the campaign.</p>}
    {!confirmDelete && notice}
  </form>;
}

export function TableClocksPanel(props: TableToolControls) {
  const { tools, busy, send, canManage } = props;
  const [editing, setEditing] = useState<TableClock | "new">();
  if (canManage && (editing || !tools.clocks.length)) {
    return <ClockEditor {...props} key={editing && editing !== "new" ? editing.id : "add"}
      clock={editing && editing !== "new" ? editing : undefined}
      onClose={editing || tools.clocks.length ? () => setEditing(undefined) : undefined} />;
  }
  if (!tools.clocks.length) return <div className="table-tools-empty">
    <ChartPie size={30} aria-hidden="true" /><h3>No progress clocks</h3><p>Track goals and dangers here once the GM adds a clock.</p>
  </div>;
  return <div className="table-tools-stack">
    <div className="table-tools-meta">
      <h4>Progress clocks · {tools.clocks.length}</h4>
      {canManage && <button type="button" className="ghost-button" disabled={busy || tools.clocks.length >= 24}
        onClick={() => setEditing("new")}><Plus size={15} aria-hidden="true" /> New clock</button>}
    </div>
    <ul className="table-clock-list">
      {tools.clocks.map((clock) => {
        const { id, label, color, segments, filled } = clock;
        const complete = filled === segments;
        return <li key={id}>
          <div role="meter" aria-label={label} aria-valuemin={0} aria-valuenow={filled} aria-valuemax={segments}>
            <ToolRing segmented value={filled} max={segments} color={color}><strong>{filled}/{segments}</strong></ToolRing>
          </div>
          <div className="table-clock-title">
            <strong>{label}</strong>
            <span aria-live="polite">{complete ? "Complete" : (segments - filled) + " left"}</span>
          </div>
          {canManage && <div className="table-clock-controls">
            <button type="button" aria-label={"Reduce " + label} disabled={busy || !filled} className="ghost-button"
              onClick={() => void send({ action: "clock.set", ...tableTarget(clock), filled: filled - 1 })}>
              <Minus size={16} aria-hidden="true" />
            </button>
            <button type="button" aria-label={"Advance " + label} disabled={busy || complete} className="ghost-button"
              onClick={() => void send({ action: "clock.set", ...tableTarget(clock), filled: filled + 1 })}>
              <Plus size={16} aria-hidden="true" />
            </button>
            <button type="button" aria-label={"Edit " + label} disabled={busy} className="icon-button" onClick={() => setEditing(clock)}>
              <Pencil size={15} aria-hidden="true" />
            </button>
          </div>}
        </li>;
      })}
    </ul>
  </div>;
}
