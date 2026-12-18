import type { ScheduleCommand } from "@open-tabletop/api-contracts";
import { CalendarDays, Plus, X } from "lucide-react";
import { useId, useMemo } from "react";
import type { CampaignSessionInfo } from "./api.js";
import { deviceTimeZone, localDay, localMinute, localTime, matchingInstants, timeZones, weekLater } from "./table-schedule-time.js";
import { DeviceDraftNotice, useDeviceDraft } from "./use-device-draft.js";

interface Option { local: string; instant?: string }
interface DateDraft { revision: string; label: string; duration: string; zone: string; options: Option[] }

export function validDateDraft(value: unknown): value is DateDraft {
  if (!value || typeof value !== "object") return false;
  const { revision, label, duration, zone, options } = value as DateDraft;
  if (typeof zone !== "string" || zone.length > 100) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: zone }); } catch { return false; }
  return typeof revision === "string" && Number.isFinite(Date.parse(revision))
    && typeof label === "string" && label.length <= 60 && typeof duration === "string" && duration.length <= 16
    && Array.isArray(options) && options.length > 0 && options.length <= 6
    && options.every((option) => option && typeof option.local === "string" && option.local.length <= 32
      && (option.instant === undefined || typeof option.instant === "string" && Number.isFinite(Date.parse(option.instant))));
}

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
  draftKey?: string;
  now: number;
  busy: boolean;
  onSend(command: ScheduleCommand): Promise<boolean>;
  onClose(): void;
}

export function ScheduleComposer({ session, now, draftKey, busy, onSend, onClose }: ComposerProps) {
  const id = useId();
  const initial = (): DateDraft => {
    const zone = deviceTimeZone();
    return { revision: session.updatedAt, label: "Session " + session.number, duration: "180",
      zone, options: initialOptions(session, zone, now) };
  };
  const [draft, setDraft, device] = useDeviceDraft(draftKey, initial, validDateDraft);
  const { revision, label, duration, zone, options } = draft;
  const zones = useMemo(() => timeZones(zone), [zone]);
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
    setDraft({ ...draft, options: options.map((row, i) => i === index ? next : row) });
  }

  return <>
    <form id={id} className="table-tools-content" onSubmit={async (event) => {
      event.preventDefault();
      if (busy || !valid) return;
      const saved = await onSend({ action: "schedule.publish", sessionId: session.id, expectedUpdatedAt: revision,
        label: label.trim(), timeZone: zone, durationMinutes, times });
      if (saved) device.reset(initial());
    }}>
      <div className="table-tools-stack">
        <p>Share one time for RSVPs or several to ask when people can play. Only the public name and times go to the table.</p>
        <DeviceDraftNotice status={device.status} />
        <label>Public name<input value={label} required maxLength={60} disabled={busy} onChange={(event) => setDraft({ ...draft, label: event.target.value })} /></label>
        <div className="table-date-settings">
          <label>Time zone<select value={zone} disabled={busy} onChange={(event) => {
            setDraft({ ...draft, zone: event.target.value, options: options.map(({ local }) => ({ local })) });
          }}>
            {zones.map((value) => <option value={value} key={value}>{value.replaceAll("_", " ")}</option>)}
          </select></label>
          <label>Minutes<input type="number" min={15} max={1440} required inputMode="numeric" value={duration} disabled={busy}
            onChange={(event) => setDraft({ ...draft, duration: event.target.value })} /></label>
        </div>
        {rows.map(({ local, matches, instant }, index) => <div key={index} className="table-date-card">
          <div className="table-date-input">
            <label>Option {index + 1}<input type="datetime-local" required disabled={busy} value={local}
              onChange={(event) => change(index, { local: event.target.value })} /></label>
            {!single && <button type="button" disabled={busy} className="icon-button" aria-label={"Remove option " + (index + 1)}
              onClick={() => setDraft({ ...draft, options: options.filter((_, i) => i !== index) })}><X size={16} aria-hidden="true" /></button>}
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
          setDraft({ ...draft, options: [...options, { local: weekLater(options.at(-1)!.local) }] });
        }}><Plus size={15} aria-hidden="true" /> Add another date</button>}
        {duplicate && <p role="alert">Choose different times for each option.</p>}
        {past && <p role="alert">Choose upcoming dates.</p>}
        {single && <p>The shared time will also be saved in your session plan.</p>}
        {stale && <div className="table-tools-stack">
          <p role="alert">The session changed elsewhere. Its saved time is {session.scheduledFor
            ? localDay(session.scheduledFor, zone) + " · " + localTime(session.scheduledFor, zone) : "still open"}.</p>
          <button type="button" className="ghost-button" onClick={() => setDraft({ ...draft, revision: session.updatedAt })}>Keep my options for the updated plan</button>
        </div>}
        {device.status !== "idle" && <button type="button" disabled={busy} className="ghost-button"
          onClick={() => device.discard(initial())}>Discard draft</button>}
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
