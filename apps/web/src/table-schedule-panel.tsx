import type { ScheduleAnswer, TableSchedule } from "@open-tabletop/api-contracts";
import { CalendarDays, CalendarPlus, Check } from "lucide-react";
import { useState } from "react";
import type { TableToolControls } from "./table-tools-common.js";
import { downloadSessionCalendar } from "./table-schedule-calendar.js";
import { deviceTimeZone, durationLabel, localDay, localTime } from "./table-schedule-time.js";
import { nextSharedDate } from "./table-tools-state.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";
import "./table-schedule.css";

const choices: ScheduleAnswer[] = ["yes", "maybe", "no"];
const titles = { yes: "Yes", maybe: "Maybe", no: "No" };

export function DateHeading({ schedule }: { schedule: TableSchedule }) {
  const confirmed = schedule.times.length === 1;
  const zone = deviceTimeZone();
  return <div className="table-date-header">
    <div className="table-tools-meta">
      <span><CalendarDays aria-hidden="true" size={15} /> {confirmed ? "Confirmed" : "Availability poll"}</span>
      <span>{durationLabel(schedule.durationMinutes)}</span>
    </div>
    <h3>{schedule.label}</h3>
    <p>Times in {zone.replaceAll("_", " ")}</p>
    {confirmed && <button type="button" className="ghost-button" onClick={() => downloadSessionCalendar(schedule)}>
      <CalendarPlus aria-hidden="true" size={16} /> Save calendar file (.ics)
    </button>}
  </div>;
}

export function DateOption({ schedule, index }: { schedule: TableSchedule; index: number }) {
  const time = schedule.times[index]!;
  const counts = schedule.counts[index]!;
  const zone = deviceTimeZone();
  return <div className="table-date-option">
    <time dateTime={time}><strong>{localDay(time, zone)}</strong> <span>{localTime(time, zone)}</span></time>
    <p>{counts.yes} yes · {counts.maybe} maybe · {counts.no} no</p>
  </div>;
}

interface Draft {
  answers: Array<ScheduleAnswer | null>;
  revision: string | null;
}

function MyReply({ schedule, busy, send, now, seat }: Pick<TableToolControls, "busy" | "send" | "seat"> & { schedule: TableSchedule; now: number }) {
  const { times, myReply } = schedule;
  const [draft, setDraft, device] = useDeviceDraft<Draft | undefined>(
    localDraftKeyForSeat("session-reply", seat, schedule.id), undefined, (value): value is Draft => {
      const saved = value as Draft | null;
      return !!saved && Array.isArray(saved.answers) && saved.answers.length === times.length
        && saved.answers.every((item) => item === null || choices.includes(item))
        && (saved.revision === null || typeof saved.revision === "string");
    });
  const confirmed = times.length === 1;
  const revision = myReply?.updatedAt ?? null;
  const stale = !!draft && draft.revision !== revision;
  const answers = draft?.answers ?? myReply?.answers ?? times.map(() => null);
  const closed = times.every((item) => Date.parse(item) <= now);
  const canSave = !busy && !closed && !stale && answers.every((answer) => !!answer)
    && answers.some((answer, index) => answer !== myReply?.answers[index]);
  const disabled = busy || stale || closed;

  async function submit() {
    if (!canSave) return;
    const saved = await send({
      action: "schedule.reply", id: schedule.id, expectedUpdatedAt: revision,
      answers: answers.filter((item): item is ScheduleAnswer => !!item),
    });
    if (saved) device.reset(undefined);
  }

  return <div className="table-tools-stack">
    <DateHeading schedule={schedule} />
    {!closed && <p>GMs see your name and reply. Other members see totals.</p>}
    <DeviceDraftNotice status={device.status} />
    {!closed && !confirmed && <div className="table-tools-buttons">
      {(["yes", "no"] as const).map((choice) => <button key={choice} type="button" className="ghost-button" disabled={disabled}
        onClick={() => setDraft({ revision, answers: times.map(() => choice) })}>{titles[choice]} to all</button>)}
    </div>}
    {times.map((time, index) => <div className="table-date-card" key={time}>
      <DateOption schedule={schedule} index={index} />
      {!closed && <div className="table-tools-buttons" role="group" aria-label={confirmed ? "Your RSVP" : "Option " + (index + 1)}>
        {choices.map((answer) => <button type="button" key={answer} disabled={disabled}
          className="ghost-button" aria-pressed={answers[index] === answer} onClick={() => {
            const next = [...answers];
            next[index] = answer;
            setDraft({ revision, answers: next });
          }}>
          {answers[index] === answer && <Check aria-hidden="true" size={14} />} {titles[answer]}
        </button>)}
      </div>}
    </div>)}
    {closed ? <p role="status">These dates have passed.</p>
      : stale && !busy ? <div className="table-tools-stack"><p role="alert">You replied elsewhere. Load that reply before making changes.</p>
        <button type="button" className="ghost-button" onClick={() => device.discard(undefined)}>Load saved reply</button></div>
      : <button type="button" className="primary-button" disabled={!canSave} onClick={() => void submit()}>
        {confirmed ? "Save RSVP" : "Save availability"}
      </button>}
    {draft && (!stale || closed) && <button type="button" className="ghost-button" disabled={busy}
      onClick={() => device.discard(undefined)}>Discard draft</button>}
    {!closed && myReply && !draft && <p role="status">{confirmed ? "RSVP saved." : "Availability saved."} You can still change your reply.</p>}
  </div>;
}

export function TableDatesPanel({ tools, seat, busy, send, now, canManage, selection }: TableToolControls & {
  now: number;
  selection?: [string, (id: string) => void];
}) {
  const ownSelection = useState("");
  const [id, setId] = selection ?? ownSelection;
  const schedules = tools.schedules;
  const active = schedules.find((item) => item.id === id) ?? nextSharedDate(schedules, now) ?? schedules[0];
  if (!active) return <div className="table-tools-empty">
    <CalendarDays aria-hidden="true" size={30} /><h3>No shared dates</h3>
    <p>{canManage ? "Open a planned session in Prep to ask for availability or collect RSVPs."
      : "When a GM shares dates, you can reply here and save a calendar file."}</p>
  </div>;
  return <div className="table-tools-stack">
    {schedules.length > 1 && <label>Shared session<select value={active.id} onChange={(event) => setId(event.target.value)}>
      {schedules.map((item) => <option key={item.id} value={item.id}>
        {item.label} · {item.times.length === 1 ? "RSVP" : "Availability"}{item.myReply ? " saved" : ""}
      </option>)}
    </select></label>}
    <div onFocusCapture={() => setId(active.id)}>
      <MyReply key={active.id} schedule={active} seat={seat} busy={busy} now={now} send={send} />
    </div>
  </div>;
}
