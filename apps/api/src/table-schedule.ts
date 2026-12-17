import {
  createId, hasPermission, type CampaignMember, type CampaignSession, type EngineState,
  type ScheduleCommand, type StoredTableSchedule, type StoredTableTools, type TableSchedule,
} from "@open-tabletop/core";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { answer, conflict, current, invalid } from "./table-tools-validation.js";

export function schedulesForUser(state: EngineState, tools: StoredTableTools | undefined, userId: string): TableSchedule[] {
  if (!tools?.schedules?.length) return [];
  const { campaignId } = tools;
  const enabled = new Set(state.users.filter((user) => !user.disabledAt).map((user) => user.id));
  const seats = state.members.filter((row) => row.campaignId === campaignId && row.role !== "plugin"
    && row.role !== "ai_assistant" && enabled.has(row.userId));
  const member = seats.find((row) => row.userId === userId);
  if (!member) return [];
  const planner = ["owner", "gm", "assistant_gm"].includes(member.role) && hasPermission({
    userId, campaignId, permission: "campaign.update", members: state.members, grants: state.permissionGrants,
  });
  const people = new Map(seats.map((seat) => [seat.id, seat.userId]));
  return tools.schedules.map((schedule) => {
    const { id, createdAt, updatedAt, sessionId, label, times, timeZone, durationMinutes } = schedule;
    const counts = times.map(() => ({ yes: 0, maybe: 0, no: 0 }));
    const mine = schedule.replies.find((reply) => reply.seatKey === member.id);
    const replies = schedule.replies.flatMap(({ seatKey, answers }) => {
      const responder = people.get(seatKey);
      if (!responder) return [];
      answers.forEach((choice, index) => { counts[index]![choice] += 1; });
      return planner ? [{ userId: responder, answers }] : [];
    });
    return {
      id, createdAt, updatedAt, label, times, timeZone, durationMinutes, counts,
      ...(mine && { myReply: { answers: mine.answers, updatedAt: mine.updatedAt } }),
      ...(planner && { sessionId, replies }),
    };
  });
}

function futureTime(value: string): string {
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time % 60_000 !== 0) invalid("Choose a time to the nearest minute.");
  if (time <= Date.now()) invalid("Choose an upcoming time.");
  const iso = new Date(time).toISOString();
  if (iso.length !== 24) invalid("Choose a valid calendar year.");
  return iso;
}

function canonicalZone(zone: string): string {
  if (!/^[a-zA-Z]/.test(zone)) invalid("Choose a named time zone.");
  try { return new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone; }
  catch { return invalid("Choose a valid time zone."); }
}

function confirmedDate(session: CampaignSession, userId: string, date: string) {
  Object.assign(session, { scheduledFor: date, updatedBy: userId, updatedAt: nextRevisionTimestamp(session.updatedAt) });
}

export function applyScheduleCommand(
  state: EngineState, member: CampaignMember, tools: StoredTableTools, command: ScheduleCommand, updatedAt: string,
): void {
  const { campaignId, userId } = member;
  const schedules = tools.schedules ?? [];
  const identity = () => ({ id: createId("date"), createdAt: updatedAt, updatedAt, replies: [] });
  const planned = (id: string, revision: string) => {
    const session = state.campaignSessions.find((item) => item.campaignId === campaignId && item.id === id);
    if (!session || session.status !== "planned" || session.updatedAt !== revision) {
      conflict("The session plan changed. Review it before sharing dates.");
    }
    return session;
  };

  if (command.action === "schedule.publish") {
    const session = planned(command.sessionId, command.expectedUpdatedAt);
    if (schedules.some((item) => item.sessionId === session.id)) conflict("Withdraw this session’s shared dates before replacing them.");
    if (schedules.length >= 12) conflict("Finish or withdraw an existing date to share another session.");
    const times = command.times.map(futureTime);
    if (new Set(times).size !== times.length) invalid("Choose different times for each option.");
    const timeZone = canonicalZone(command.timeZone);
    const schedule: StoredTableSchedule = {
      ...identity(), sessionId: session.id, label: command.label, durationMinutes: command.durationMinutes, timeZone, times,
    };
    if (times.length === 1) confirmedDate(session, userId, times[0]!);
    tools.schedules = [...schedules, schedule];
    return;
  }

  const selected = schedules.find((schedule) => schedule.id === command.id);
  if (command.action === "schedule.reply") {
    if (!selected || !selected.times.some((time) => Date.parse(time) > Date.now())) conflict("These dates are no longer open.");
    if (command.answers.length !== selected.times.length) invalid("Give an answer for every proposed time.");
    answer(selected.replies, { seatKey: member.id, answers: command.answers, updatedAt }, command.expectedUpdatedAt);
    selected.updatedAt = updatedAt;
    return;
  }

  const schedule = current(selected, command);
  if (command.action === "schedule.withdraw") {
    tools.schedules = schedules.filter((item) => item !== schedule);
    return;
  }
  if (schedule.sessionId !== command.sessionId || schedule.times.length < 2) conflict();
  const session = planned(command.sessionId, command.expectedSessionUpdatedAt);
  const chosen = schedule.times[command.choice];
  if (!chosen) invalid("Choose one of the proposed times.");
  const confirmed = futureTime(chosen);
  confirmedDate(session, userId, confirmed);
  // A fresh RSVP request prevents a delayed availability reply joining the final event.
  Object.assign(schedule, identity(), { times: [confirmed] });
}

/** Keep archive dry runs detached from live votes and retire dates for replaced or started sessions. */
export function retireSharedDates(state: EngineState, sessions: CampaignSession[]): boolean {
  if (!sessions.length || !state.tableTools.some((row) => row.schedules?.length)) return false;
  const retired = new Set(sessions.map((session) => session.id));
  let changed = false;
  state.tableTools = state.tableTools.map((entry) => {
    if (!entry.schedules?.some((schedule) => retired.has(schedule.sessionId))) return entry;
    changed = true;
    return {
      ...entry, updatedAt: nextRevisionTimestamp(entry.updatedAt),
      schedules: entry.schedules.filter((schedule) => !retired.has(schedule.sessionId)),
    };
  });
  return changed;
}
