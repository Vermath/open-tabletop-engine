import type { ScheduleCommand } from "@open-tabletop/api-contracts";
import { CalendarDays, Plus, X } from "lucide-react";
import { useId, useMemo, useState } from "react";
import type { CampaignSessionInfo } from "./api.js";
import { deviceTimeZone, localDay, localMinute, localTime, matchingInstants, timeZones, weekLater } from "./table-schedule-time.js";

interface Option { local: string; instant?: string }

function initialOptions(session: CampaignSessionInfo, zone: string, now: number): Option[] {
  if (session.scheduledFor && Date.parse(session.scheduledFor) > now) {
    return [{ local: localMinute(session.scheduledFor, zone), instant: session.scheduledFor }];
  }
  const local = weekLater(localMinute(new Date(now).toISOString(), zone).slice(0, 10) + "T19:00");
  return [{ local }, { local: weekLater(local) }];
}

function resolveOption(row: Option, zone: string) {
  const matches = matchingInstants(row.local, zone);
  const instant = matches.length === 1 ? matches[0] : matches.find((time) => time === row.instant);
  return { ...row, instant, matches };
}

interface ComposerProps {
  session: CampaignSessionInfo;
  now: number;
  busy: boolean;
  onSend(command: ScheduleCommand): Promise<boolean>;
  onClose(): void;
}

export function ScheduleComposer({ session, now, busy, onSend, onClose }: ComposerProps) {
  const id = useId();
  const [revision, setRevision] = useState(session.updatedAt);
  const [label, setLabel] = useState("Session " + session.number);
  const [duration, setDuration] = useState("180");
  const [zone, setZone] = useState(deviceTimeZone);
  const zones = useMemo(() => timeZones(deviceTimeZone()), []);
  const [options, setOptions] = useState(() => initialOptions(session, zone, now));
  const rows = useMemo(() => options.map((row) => resolveOption(row, zone)), [options, zone]);
  const times = rows.flatMap(({ instant }) => instant ? [instant] : []);
  const duplicate = times.length !== new Set(times).size;
  const past = times.some((time) => Date.parse(time) <= now);
  const stale = revision !== session.updatedAt;
  const durationMinutes = Number(duration);
  const valid = !duplicate && !past && !stale && times.length === options.length && !!label.trim()
    && Number.isInteger(durationMinutes) && durationMinutes >= 15 && durationMinutes <= 1440;
  const single = options.length === 1;

  function change(index: number, next: Option) {
    setOptions((current) => current.map((row, i) => i === index ? next : row));
  }

  return <>
    <form id={id} className="table-tools-content" onSubmit={(event) => {
      event.preventDefault();
      if (busy || !valid) return;
      void onSend({ action: "schedule.publish", sessionId: session.id, expectedUpdatedAt: revision,
        label: label.trim(), timeZone: zone, durationMinutes, times });
    }}>
      <div className="table-tools-stack">
        <p>Share one time for RSVPs or several to ask when people can play. Only the public name and times go to the table.</p>
        <label>Public name<input value={label} required maxLength={60} disabled={busy} onChange={(event) => setLabel(event.target.value)} /></label>
        <div className="table-date-settings">
          <label>Time zone<select value={zone} disabled={busy} onChange={(event) => {
            setZone(event.target.value);
            setOptions(options.map(({ local }) => ({ local })));
          }}>
            {zones.map((value) => <option value={value} key={value}>{value.replaceAll("_", " ")}</option>)}
          </select></label>
          <label>Minutes<input type="number" min={15} max={1440} required inputMode="numeric" value={duration} disabled={busy}
            onChange={(event) => setDuration(event.target.value)} /></label>
        </div>
        {rows.map(({ local, matches, instant }, index) => <div key={index} className="table-date-card">
          <div className="table-date-input">
            <label>Option {index + 1}<input type="datetime-local" required disabled={busy} value={local}
              onChange={(event) => change(index, { local: event.target.value })} /></label>
            {!single && <button type="button" disabled={busy} className="icon-button" aria-label={"Remove option " + (index + 1)}
              onClick={() => setOptions(options.filter((_, i) => i !== index))}><X size={16} aria-hidden="true" /></button>}
          </div>
          {local && !matches.length && <p role="alert">That time doesn’t exist in this zone. Try another time.</p>}
          {matches.length > 1 ? <fieldset className="table-date-disambiguate">
            <legend>The clocks go back. Which time do you mean?</legend>
            {matches.map((time, which) => <label key={time}>
              <input type="radio" name={id + index} disabled={busy} value={time} checked={time === instant} onChange={() => change(index, { local, instant: time })} />
              {which ? "Second" : "First"} · {localTime(time, zone)}
            </label>)}
          </fieldset> : instant && <p>{localDay(instant, zone)} · {localTime(instant, zone)}</p>}
        </div>)}
        {rows.length < 6 && <button className="ghost-button" type="button" disabled={busy} onClick={() => {
          setOptions([...options, { local: weekLater(options.at(-1)!.local) }]);
        }}><Plus size={15} aria-hidden="true" /> Add another date</button>}
        {duplicate && <p role="alert">Choose different times for each option.</p>}
        {past && <p role="alert">Choose upcoming dates.</p>}
        {single && <p>The shared time will also be saved in your session plan.</p>}
        {stale && <div className="table-tools-stack">
          <p role="alert">The session changed elsewhere. Its saved time is {session.scheduledFor
            ? localDay(session.scheduledFor, zone) + " · " + localTime(session.scheduledFor, zone) : "still open"}.</p>
          <button type="button" className="ghost-button" onClick={() => setRevision(session.updatedAt)}>Keep my options for the updated plan</button>
        </div>}
      </div>
    </form>
    <footer>
      <button type="button" className="ghost-button" onClick={onClose}>Cancel</button>
      <button type="submit" form={id} className="primary-button" disabled={busy || !valid}>
        <CalendarDays size={16} aria-hidden="true" /> {single ? "Open RSVPs" : "Ask availability"}
      </button>
    </footer>
  </>;
}
