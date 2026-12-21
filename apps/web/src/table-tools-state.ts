import type { TableClock, TableSchedule, TableTimer, TableTools, TableToolsUpdate } from "@open-tabletop/api-contracts";
import type { Snapshot } from "./api.js";

export type { TableToolsUpdate } from "@open-tabletop/api-contracts";
export type TableToolsTab = "ready" | "poll" | "timer" | "clocks" | "dates" | "rest" | "rules";
export type ReceivedTableTools = TableTools & { receivedAt: number };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function timestamp(value: unknown): boolean {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

/** Only a safety update may omit the other activities. */
export function isTableToolsUpdate(value: unknown): value is TableToolsUpdate {
  if (!record(value) || typeof value.campaignId !== "string" || !timestamp(value.updatedAt) || !timestamp(value.serverNow)
    || !(value.pauseRequestedAt === null || timestamp(value.pauseRequestedAt))) return false;
  const { timer, clocks, readyCheck, poll, recentPolls, schedules } = value;
  if (timer !== null && (!record(timer) || typeof timer.seconds !== "number" || !(timestamp(timer.endsAt) || typeof timer.remainingMs === "number"))) return false;
  if (!("clocks" in value)) return Object.keys(value).every((key) => ["campaignId", "updatedAt", "serverNow", "pauseRequestedAt", "timer"].includes(key));
  return Array.isArray(clocks) && Array.isArray(recentPolls)
    && Array.isArray(schedules) && schedules.every((item) => record(item) && Array.isArray(item.times)
      && item.times.length && item.times.every(timestamp) && Array.isArray(item.counts)
      && item.times.length === item.counts.length && item.counts.every(record))
    && (readyCheck === null || (record(readyCheck) && Array.isArray(readyCheck.responses)))
    && (poll === null || (record(poll) && Array.isArray(poll.choices)));
}

/** A late POST must not override a more recent socket update or another seat's private ballot. */
export function withTableTools(snapshot: Snapshot, update: TableToolsUpdate, userId: string): Snapshot {
  const current = snapshot.tableTools;
  if (!current || current.campaignId !== update.campaignId || snapshot.session?.user.id !== userId
    || current.updatedAt > update.updatedAt
    || (current.updatedAt === update.updatedAt && current.serverNow >= update.serverNow)) return snapshot;
  return { ...snapshot, tableTools: { ...current, ...update, receivedAt: Date.now() } };
}

/** Use elapsed time since receipt so skewed device clocks still agree about the deadline. */
export function countdownMs(tools: Pick<ReceivedTableTools, "timer" | "receivedAt" | "serverNow">, now = Date.now()): number {
  const { timer } = tools;
  if (!timer) return 0;
  if (timer.remainingMs !== undefined) return timer.remainingMs;
  const elapsed = Math.max(0, now - tools.receivedAt);
  return Math.max(0, Math.min(timer.seconds * 1000, Date.parse(timer.endsAt) - Date.parse(tools.serverNow) - elapsed));
}

export function countdownLabel(seconds: number): string {
  const pad = (n: number) => n.toString().padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  return (hours ? hours + ":" : "") + pad(Math.floor((seconds % 3600) / 60)) + ":" + pad(seconds % 60);
}

export function tableTarget(item: { id: string; updatedAt: string }) {
  return { id: item.id, expectedUpdatedAt: item.updatedAt };
}

export function timerStatus(timer: TableTimer, seconds: number): string {
  if (!seconds) return "Time’s up";
  return timer.endsAt ? "Running" : "Paused";
}

export function latestClock(clocks: TableClock[]) {
  return clocks.reduce<TableClock | undefined>((latest, clock) => !latest || latest.updatedAt < clock.updatedAt ? clock : latest, undefined);
}

export function serverTime(tools: ReceivedTableTools): number {
  return Date.parse(tools.serverNow) + Math.max(0, Date.now() - tools.receivedAt);
}

export function nextSharedDate(schedules: TableSchedule[], now: number): TableSchedule | undefined {
  const upcoming = schedules.filter((item) => item.times.some((time) => Date.parse(time) > now));
  return upcoming.find((item) => !item.myReply) ?? upcoming[0];
}

export interface TableToolsStatus {
  tab: TableToolsTab;
  text: string;
  description: string;
  tone?: "pause" | "prompt" | "done";
}

export function tableToolsStatus(tools: TableTools, playerId: string | undefined, playerCount: number, seconds: number, now = Date.parse(tools.serverNow)): TableToolsStatus {
  const { readyCheck, poll, timer, clocks } = tools;
  if (tools.pauseRequestedAt) {
    return { tab: "ready", text: "Pause", description: "Pause requested. Check in with the table.", tone: "pause" };
  }
  if (playerId && readyCheck && !readyCheck.closedAt && !readyCheck.responses.some((row) => row.userId === playerId)) {
    return { tab: "ready", text: "Ready?", description: "The GM started a ready check.", tone: "prompt" };
  }
  if (playerId && poll && !poll.closedAt && !poll.myVote) {
    return { tab: "poll", text: "Vote", description: "New poll. " + poll.question, tone: "prompt" };
  }
  if (timer) {
    return {
      tab: "timer", text: seconds ? countdownLabel(seconds) : "Time’s up",
      description: timer.label + " · " + timerStatus(timer, seconds),
      tone: !seconds ? "done" : seconds <= 10 && timer.endsAt ? "prompt" : undefined,
    };
  }
  if (readyCheck && !readyCheck.closedAt) {
    const ready = readyCheck.responses.filter((row) => row.answer === "ready").length;
    const wait = readyCheck.responses.length - ready;
    const text = wait ? wait + " waiting" : ready + "/" + playerCount + " ready";
    return { tab: "ready", text, description: "Ready check · " + text, tone: wait ? "prompt" : ready && ready === playerCount ? "done" : undefined };
  }
  if (poll) {
    const text = poll.closedAt ? "Results" : poll.totalVotes + (poll.totalVotes === 1 ? " vote" : " votes");
    return { tab: "poll", text, description: poll.question + " · " + text, tone: poll.closedAt ? "done" : undefined };
  }
  const next = nextSharedDate(tools.schedules, now);
  if (next && !next.myReply) {
    const text = next.times.length === 1 ? "RSVP" : "Dates?";
    return { tab: "dates", text, description: text + " · " + next.label, tone: "prompt" };
  }
  const clock = latestClock(clocks);
  if (clock) {
    const text = clock.filled + "/" + clock.segments;
    return { tab: "clocks", text, description: clock.label + " · " + text, tone: clock.filled === clock.segments ? "done" : undefined };
  }
  if (next) return { tab: "dates", text: "Dates", description: next.label + " · Reply saved" };
  return { tab: "ready", text: "", description: "Ready checks, polls, timer, progress clocks, dates and pause requests" };
}
