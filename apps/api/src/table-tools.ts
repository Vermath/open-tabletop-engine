import { createHash } from "node:crypto";
import {
  createId, nowIso, type CampaignMember, type EngineState, type StoredTableTools, type TableClock,
  type TablePoll, type TableTimer, type TableTools, type TableToolsCommand, type TableToolsUpdate,
} from "@open-tabletop/core";
import { nextRevisionTimestamp } from "./revision-timestamp.js";

export const TABLE_CLOCK_LIMIT = 24;
const initialRevision = new Date(0).toISOString();

export class TableToolsError extends Error {
  constructor(readonly status: 400 | 409, message: string) {
    super(message);
  }
}

function invalid(message: string): never {
  throw new TableToolsError(400, message);
}

function conflict(message = "The table changed. Review the latest state and try again."): never {
  throw new TableToolsError(409, message);
}

function validText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit && !!value.trim() && !/[\u0000-\u001f\u007f]/.test(value);
}

function numeric(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maximum;
}

function color(value: unknown): value is TableClock["color"] {
  return value === "gold" || value === "jade" || value === "ember" || value === "sky";
}

export function validArchivedTableClock(record: Record<string, unknown>): boolean {
  return validText(record.id, 256) && validText(record.label, 60) && color(record.color) && numeric(record.segments, 2, 12)
    && numeric(record.filled, 0, record.segments)
    && Object.keys(record).every((key) => ["id", "campaignId", "createdAt", "updatedAt", "label", "segments", "filled", "color"].includes(key));
}

/** OpenAPI validates the action's shape and limits before these domain checks. */
export function tableToolsCommand(command: TableToolsCommand): TableToolsCommand {
  if ("id" in command && !validText(command.id, 256)) invalid("Choose a current activity.");
  if (command.action === "poll.start") {
    if (!validText(command.question, 160)) invalid("Enter a question of up to 160 characters.");
    const choices = command.choices.map((item) => item.trim());
    if (!command.choices.every((item) => validText(item, 80)) || new Set(choices.map((item) => item.toLowerCase())).size !== choices.length) {
      invalid("Enter 2–6 different options of up to 80 characters each.");
    }
    return { ...command, question: command.question.trim(), choices };
  }
  if ("label" in command) {
    if (!validText(command.label, 60)) invalid("Enter a name of up to 60 characters.");
    return { ...command, label: command.label.trim() };
  }
  return command;
}

function seatedPlayers(state: EngineState, campaignId: string) {
  const enabled = new Set(state.users.filter((user) => !user.disabledAt).map((user) => user.id));
  return new Map(state.members.filter((member) => member.campaignId === campaignId && member.role === "player" && enabled.has(member.userId))
    .map((member) => [member.id, member.userId]));
}

type StoredPoll = NonNullable<StoredTableTools["poll"]>;

function ballotKey(poll: StoredPoll, memberId: string, userId: string): string {
  // Concealed tallies survive membership removal, so the same account rejoining
  // must be able to revise its original ballot without casting a second one.
  return poll.concealed ? createHash("sha256").update(JSON.stringify([poll.id, userId])).digest("hex") : memberId;
}

function countVotes(poll: StoredPoll, players: Map<string, string>): number[] {
  const counts = poll.choices.map(() => 0);
  for (const vote of poll.votes) {
    // Removing a seat must not let a GM subtract its ballot from a concealed tally.
    if (poll.concealed || players.has(vote.seatKey)) counts[vote.choice]! += 1;
  }
  return counts;
}

function visiblePoll(poll: StoredPoll, players: Map<string, string>, userId: string): TablePoll {
  const { id, createdAt, updatedAt, closedAt, question, choices, concealed } = poll;
  const seat = Array.from(players).find(([, playerId]) => playerId === userId);
  const key = seat && ballotKey(poll, seat[0], userId);
  const mine = key && poll.votes.find((vote) => vote.seatKey === key);
  const counts = poll.finalCounts ?? (concealed ? undefined : countVotes(poll, players));
  return {
    id, createdAt, updatedAt, question, choices, concealed,
    totalVotes: counts ? counts.reduce((total, n) => total + n, 0) : poll.votes.length,
    ...(closedAt && { closedAt }),
    ...(mine && { myVote: { choice: mine.choice, updatedAt: mine.updatedAt } }),
    ...(counts && { counts }),
    ...(!concealed && { votes: poll.votes.flatMap(({ seatKey, choice }) => {
      const voter = players.get(seatKey);
      return voter ? [{ userId: voter, choice }] : [];
    }) }),
  };
}

export function tableToolsForUser(state: EngineState, campaignId: string, userId: string): TableTools {
  const entry = state.tableTools.find((item) => item.campaignId === campaignId);
  const players = entry?.readyCheck || entry?.poll ? seatedPlayers(state, campaignId) : new Map<string, string>();
  const check = entry?.readyCheck;
  return {
    campaignId, updatedAt: entry?.updatedAt ?? initialRevision, serverNow: nowIso(),
    pauseRequestedAt: entry?.pauseRequestedAt ?? null,
    readyCheck: check ? {
      id: check.id, createdAt: check.createdAt, updatedAt: check.updatedAt,
      ...(check.closedAt && { closedAt: check.closedAt }),
      responses: check.responses.flatMap(({ seatKey, answer, updatedAt }) => {
        const responder = players.get(seatKey);
        return responder ? [{ userId: responder, answer, updatedAt }] : [];
      }),
    } : null,
    poll: entry?.poll ? visiblePoll(entry.poll, players, userId) : null,
    recentPolls: entry?.recentPolls ?? [],
    timer: entry?.timer ?? null,
    clocks: state.tableClocks.filter((clock) => clock.campaignId === campaignId),
  };
}

export function tableToolsForEvent(state: EngineState, campaignId: string, userId: string, safety: boolean): TableToolsUpdate {
  if (!safety) return tableToolsForUser(state, campaignId, userId);
  const entry = state.tableTools.find((item) => item.campaignId === campaignId);
  return {
    campaignId, updatedAt: entry?.updatedAt ?? initialRevision, serverNow: nowIso(),
    pauseRequestedAt: entry?.pauseRequestedAt ?? null, timer: entry?.timer ?? null,
  };
}

function current<T extends { id: string; updatedAt: string }>(item: T | undefined, target: { id: string; expectedUpdatedAt: string }): T {
  if (!item || item.id !== target.id || item.updatedAt !== target.expectedUpdatedAt) conflict();
  return item;
}

function freeze(timer: TableTimer, updatedAt: string): TableTimer | undefined {
  if (!timer.endsAt) return;
  const remainingMs = Math.min(timer.seconds * 1000, Date.parse(timer.endsAt) - Date.now());
  if (remainingMs <= 0) return;
  const { id, createdAt, label, seconds } = timer;
  return { id, createdAt, updatedAt, label, seconds, remainingMs };
}

function startCountdown(timer: Pick<TableTimer, "id" | "createdAt" | "label" | "seconds">, updatedAt: string, ms = timer.seconds * 1000): TableTimer {
  const { id, createdAt, label, seconds } = timer;
  return { id, createdAt, updatedAt, label, seconds, endsAt: new Date(Date.now() + ms).toISOString() };
}

function answer<T extends { seatKey: string; updatedAt: string }>(rows: T[], row: T, expectedUpdatedAt: string | null) {
  const index = rows.findIndex((candidate) => candidate.seatKey === row.seatKey);
  if ((rows[index]?.updatedAt ?? null) !== expectedUpdatedAt) conflict("Your answer changed elsewhere. Review it and try again.");
  if (index === -1) rows.push(row);
  else rows[index] = row;
}

/** Synchronous inside the durable mutation gate. Validate the target before changing any row. */
export function applyTableToolsCommand(state: EngineState, member: CampaignMember, command: TableToolsCommand): StoredTableTools {
  const { campaignId } = member;
  const prior = state.tableTools.find((row) => row.campaignId === campaignId);
  const updatedAt = nextRevisionTimestamp(prior?.updatedAt ?? initialRevision);
  const entry: StoredTableTools = prior ?? {
    id: createId("tools"), campaignId, createdAt: updatedAt, updatedAt: initialRevision, receipts: [], recentPolls: [],
  };
  const requireLatest = (revision: string) => { if (revision !== entry.updatedAt) conflict(); };
  const activity = (prefix: string) => ({ id: createId(prefix), createdAt: updatedAt, updatedAt });
  const { readyCheck, poll, timer } = entry;
  switch (command.action) {
    case "pause.request":
      if (entry.pauseRequestedAt) return entry;
      entry.pauseRequestedAt = updatedAt;
      if (timer) entry.timer = freeze(timer, updatedAt) ?? timer;
      break;
    case "pause.resolve":
      if (entry.pauseRequestedAt !== command.expectedUpdatedAt) conflict();
      delete entry.pauseRequestedAt;
      break;
    case "ready.start":
      requireLatest(command.expectedUpdatedAt);
      if (readyCheck) conflict("Finish the current ready check first.");
      entry.readyCheck = { ...activity("ready"), responses: [] };
      break;
    case "ready.answer":
      if (!readyCheck || readyCheck.id !== command.id || readyCheck.closedAt) conflict("This ready check has ended.");
      answer(readyCheck.responses, { seatKey: member.id, answer: command.answer, updatedAt }, command.expectedUpdatedAt);
      readyCheck.updatedAt = updatedAt;
      break;
    case "ready.close": case "ready.dismiss": {
      const check = current(readyCheck, command);
      if (command.action === "ready.close" && !check.closedAt) check.closedAt = check.updatedAt = updatedAt;
      else if (command.action === "ready.dismiss" && check.closedAt) delete entry.readyCheck;
      else conflict();
      break;
    }
    case "poll.start":
      requireLatest(command.expectedUpdatedAt);
      if (poll) conflict("Finish the current poll first.");
      entry.poll = { ...activity("poll"), question: command.question, choices: command.choices, concealed: command.concealed, votes: [] };
      break;
    case "poll.vote":
      if (!poll || poll.id !== command.id || poll.closedAt) conflict("This poll has ended.");
      if (command.choice >= poll.choices.length) invalid("Choose an option from this poll.");
      answer(poll.votes, { seatKey: ballotKey(poll, member.id, member.userId), choice: command.choice, updatedAt }, command.expectedUpdatedAt);
      poll.updatedAt = updatedAt;
      break;
    case "poll.close": {
      const active = current(poll, command);
      if (active.closedAt) conflict();
      active.finalCounts = countVotes(active, seatedPlayers(state, campaignId));
      active.closedAt = active.updatedAt = updatedAt;
      if (active.concealed) active.votes = [];
      break;
    }
    case "poll.dismiss": {
      const { id, closedAt, question, choices, finalCounts } = current(poll, command);
      if (!closedAt || !finalCounts) conflict("Close the poll before saving its results.");
      entry.recentPolls = [{ id, closedAt, question, choices, counts: finalCounts }, ...entry.recentPolls].slice(0, 5);
      delete entry.poll;
      break;
    }
    case "poll.clearHistory":
      requireLatest(command.expectedUpdatedAt);
      entry.recentPolls = [];
      break;
    case "timer.start":
      requireLatest(command.expectedUpdatedAt);
      if (entry.pauseRequestedAt) conflict("Check in with the table before starting a timer.");
      if (timer) conflict("Clear the current timer first.");
      entry.timer = startCountdown({ ...activity("timer"), label: command.label, seconds: command.seconds }, updatedAt);
      break;
    case "timer.pause":
      entry.timer = freeze(current(timer, command), updatedAt) ?? conflict("Only a running timer can be paused.");
      break;
    case "timer.resume": case "timer.restart": {
      const selected = current(timer, command);
      if (entry.pauseRequestedAt) conflict("Check in with the table before starting a timer.");
      if (command.action === "timer.resume" && !selected.remainingMs) conflict("Only a paused timer can be resumed.");
      entry.timer = startCountdown(selected, updatedAt, command.action === "timer.resume" ? selected.remainingMs : undefined);
      break;
    }
    case "timer.clear":
      current(timer, command);
      delete entry.timer;
      break;
    case "clock.add":
      requireLatest(command.expectedUpdatedAt);
      if (state.tableClocks.filter((clock) => clock.campaignId === campaignId).length >= TABLE_CLOCK_LIMIT) {
        conflict("Remove a clock to make room for another.");
      }
      state.tableClocks.push({ ...activity("clock"), campaignId, label: command.label, segments: command.segments, color: command.color, filled: 0 });
      break;
    case "clock.edit": case "clock.set": case "clock.remove": {
      const clock = current(state.tableClocks.find((item) => item.campaignId === campaignId && item.id === command.id), command);
      if (command.action === "clock.remove") {
        state.tableClocks.splice(state.tableClocks.indexOf(clock), 1);
      } else {
        if (command.action === "clock.edit") {
          clock.label = command.label;
          clock.color = command.color;
        } else if (command.action === "clock.set") {
          if (command.filled > clock.segments) invalid("The clock cannot fill beyond its last segment.");
          clock.filled = command.filled;
        }
        clock.updatedAt = nextRevisionTimestamp(clock.updatedAt);
      }
      break;
    }
  }
  entry.updatedAt = updatedAt;
  if (!prior) state.tableTools.push(entry);
  return entry;
}
