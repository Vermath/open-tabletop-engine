import type { TableSchedule } from "@open-tabletop/api-contracts";
import { dateLocale } from "./i18n.js";

const day = 86_400_000;

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export function timeZones(zone: string): string[] {
  const names = Intl.supportedValuesOf?.("timeZone") ?? [];
  return Array.from(new Set([zone, "UTC", ...names]));
}

function wallClock(timeZone: string) {
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone, calendar: "gregory", numberingSystem: "latn", hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  return (ms: number) => {
    const parts = Object.fromEntries(format.formatToParts(ms).map(({ type, value }) => [type, value]));
    return parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute;
  };
}

export function localMinute(instant: string, timeZone: string): string {
  return wallClock(timeZone)(Date.parse(instant));
}

/** Probe both sides of the local date, then verify every candidate by round-trip.
 * A skipped wall time has no instant. A repeated one requires an explicit offset. */
export function matchingInstants(local: string, timeZone: string): string[] {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local)) return [];
  const naive = Date.parse(local + "Z");
  if (!Number.isFinite(naive) || new Date(naive).toISOString().slice(0, 16) !== local) return [];
  const wall = wallClock(timeZone);
  const offsets = new Set([-1, 0, 1].map((index) => {
    const sample = naive + index * day;
    return Date.parse(wall(sample) + "Z") - sample;
  }));
  return Array.from(offsets, (offset) => naive - offset)
    .filter((time) => Number.isFinite(time) && wall(time) === local)
    .map((time) => new Date(time).toISOString()).sort();
}

export function weekLater(local: string): string {
  const next = Date.parse(local + "Z") + day * 7;
  return Number.isFinite(next) ? new Date(next).toISOString().slice(0, 16) : "";
}

export function localDay(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(dateLocale(), {
    timeZone, weekday: "short", month: "short", day: "numeric", year: "numeric",
  }).format(Date.parse(iso));
}

export function localTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(dateLocale(), {
    timeZone, hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(Date.parse(iso));
}

export function durationLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return [hours ? hours + " hr" : "", remainder ? remainder + " min" : ""].filter(Boolean).join(" ");
}

/** Equal support stays tied. The GM makes the final choice. */
export function bestTimes(schedule: TableSchedule, now: number): number[] {
  const eligible = schedule.counts.map(({ yes, maybe }, index) => ({ yes, maybe, index }))
    .filter(({ index }) => Date.parse(schedule.times[index]!) > now)
    .sort((a, b) => b.yes - a.yes || b.maybe - a.maybe);
  const best = eligible[0];
  if (!best || !best.yes && !best.maybe) return [];
  return eligible.filter(({ yes, maybe }) => yes === best.yes && maybe === best.maybe).map(({ index }) => index);
}
