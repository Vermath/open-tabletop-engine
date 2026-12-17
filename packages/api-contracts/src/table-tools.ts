// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
import type { ID, Timestamps } from "./domain-types.js";

interface TableActivity extends Timestamps {
  id: ID;
}

export interface TableClock extends TableActivity {
  campaignId: ID;
  label: string;
  segments: number;
  filled: number;
  color: "gold" | "jade" | "ember" | "sky";
}

/** Count down to the server deadline. A paused timer instead has fixed milliseconds remaining. */
export type TableTimer = TableActivity & { label: string; seconds: number } & (
  | { endsAt: string; remainingMs?: never }
  | { remainingMs: number; endsAt?: never }
);

interface ReadyResponse {
  answer: "ready" | "wait";
  updatedAt: string;
}

export interface TableReadyCheck extends TableActivity {
  closedAt?: string;
  responses: Array<ReadyResponse & { userId: ID }>;
}

interface PollDefinition {
  question: string;
  choices: string[];
  concealed: boolean;
}

interface Ballot {
  choice: number;
  updatedAt: string;
}

export interface TablePoll extends TableActivity, PollDefinition {
  closedAt?: string;
  totalVotes: number;
  /** Only the caller's own selection and revision. Choice indices start at zero. */
  myVote?: Ballot;
  /** Only present for open voting by name, including its final results. */
  votes?: Array<{ userId: ID; choice: number }>;
  /** Concealed voting releases totals only after the GM closes the poll. */
  counts?: number[];
}

export interface TablePollResult {
  id: ID;
  closedAt: string;
  question: string;
  choices: string[];
  counts: number[];
}

export interface TableTools {
  campaignId: ID;
  updatedAt: string;
  serverNow: string;
  pauseRequestedAt: string | null;
  readyCheck: TableReadyCheck | null;
  poll: TablePoll | null;
  recentPolls: TablePollResult[];
  timer: TableTimer | null;
  clocks: TableClock[];
}

/** A safety update contains no roll call or ballot data, even during a public vote. */
export type TableToolsUpdate = TableTools | Pick<TableTools, "campaignId" | "updatedAt" | "serverNow" | "pauseRequestedAt" | "timer">;

interface Target {
  id: ID;
  expectedUpdatedAt: string;
}

/** Starting an activity uses the tools revision. A response uses just this seat's previous revision. */
export type TableToolsCommand =
  | { action: "pause.request" }
  | { action: "pause.resolve" | "ready.start" | "poll.clearHistory"; expectedUpdatedAt: string }
  | { action: "ready.answer"; id: ID; answer: ReadyResponse["answer"]; expectedUpdatedAt: string | null }
  | ({ action: "poll.start"; expectedUpdatedAt: string } & PollDefinition)
  | { action: "poll.vote"; id: ID; choice: number; expectedUpdatedAt: string | null }
  | { action: "timer.start"; label: string; seconds: number; expectedUpdatedAt: string }
  | ({ action: "clock.add"; expectedUpdatedAt: string } & Pick<TableClock, "label" | "segments" | "color">)
  | ({ action: "clock.edit" } & Target & Pick<TableClock, "label" | "color">)
  | ({ action: "clock.set"; filled: number } & Target)
  | ({ action: "ready.close" | "ready.dismiss" | "poll.close" | "poll.dismiss" | "timer.pause" | "timer.resume" | "timer.restart" | "timer.clear" | "clock.remove" } & Target);

/** Installation-local rows. Membership IDs, ballots and retry identities never enter archives. */
export interface StoredTableTools extends TableActivity {
  campaignId: ID;
  pauseRequestedAt?: string;
  readyCheck?: TableActivity & {
    closedAt?: string;
    responses: Array<ReadyResponse & { seatKey: ID }>;
  };
  poll?: TableActivity & PollDefinition & {
    closedAt?: string;
    /** Membership ID for named votes, poll-scoped account digest for concealed votes. */
    votes: Array<Ballot & { seatKey: ID }>;
    finalCounts?: number[];
  };
  recentPolls: TablePollResult[];
  timer?: TableTimer;
  receipts: Array<{ keyHash: string; inputHash: string }>;
}

const timestamp = { type: "string", format: "date-time" };
const id = { type: "string", minLength: 1 };
const activity = { id, createdAt: timestamp, updatedAt: timestamp };
const revision = { expectedUpdatedAt: timestamp };
const target = { id, ...revision };
const nullable = (schema: object) => ({ anyOf: [schema, { type: "null" }] });
const text = (maxLength: number) => ({ type: "string", minLength: 1, maxLength, pattern: "\\S" });
const integer = (minimum: number, maximum?: number) => ({ type: "integer", minimum, ...(maximum === undefined ? {} : { maximum }) });
const array = (items: object) => ({ type: "array", items });
function shape<T extends Record<string, object>>(properties: T, optional: string[] = []) {
  return { type: "object", additionalProperties: false, required: Object.keys(properties).filter((key) => !optional.includes(key)), properties };
}
function command(actions: TableToolsCommand["action"][], fields: Record<string, object> = {}) {
  return shape({ action: { type: "string", enum: actions }, ...fields });
}

const answer = { type: "string", enum: ["ready", "wait"] };
const choice = integer(0, 5);
const question = text(160);
const choices = { ...array(text(80)), minItems: 2, maxItems: 6, uniqueItems: true };
const counts = { ...array(integer(0)), minItems: 2, maxItems: 6 };
const poll = { question, choices, concealed: { type: "boolean" } };
const clock = { label: text(60), color: { type: "string", enum: ["gold", "jade", "ember", "sky"] } };
const segments = integer(2, 12);
const filled = integer(0, 12);
const timer = { label: text(60), seconds: integer(1, 86400) };

export const tableToolsSchemas = {
  TableToolsCommand: {
    description: "Use the tools revision to start or clear history, the activity revision to edit, pauseRequestedAt to resolve, or the seat's last response revision (null for the first) to answer.",
    oneOf: [
      command(["pause.request"]),
      command(["pause.resolve", "ready.start", "poll.clearHistory"], revision),
      command(["ready.answer"], { id, answer, expectedUpdatedAt: nullable(timestamp) }),
      command(["poll.start"], { ...poll, ...revision }),
      command(["poll.vote"], { id, choice, expectedUpdatedAt: nullable(timestamp) }),
      command(["timer.start"], { ...timer, ...revision }),
      command(["clock.add"], { ...clock, segments, ...revision }),
      command(["clock.edit"], { ...clock, ...target }),
      command(["clock.set"], { ...target, filled }),
      command(["ready.close", "ready.dismiss", "poll.close", "poll.dismiss", "timer.pause", "timer.resume", "timer.restart", "timer.clear", "clock.remove"], target),
    ],
  },
  TableClock: shape({ ...activity, campaignId: id, ...clock, segments, filled }),
  TableTimer: { oneOf: [
    shape({ ...activity, ...timer, endsAt: timestamp }),
    shape({ ...activity, ...timer, remainingMs: integer(1, 86400000) }),
  ] },
  TableReadyCheck: shape({
    ...activity, closedAt: timestamp, responses: array(shape({ userId: id, updatedAt: timestamp, answer })),
  }, ["closedAt"]),
  TablePoll: shape({
    ...activity, ...poll, closedAt: timestamp, totalVotes: integer(0),
    myVote: shape({ choice, updatedAt: timestamp }), votes: array(shape({ userId: id, choice })), counts,
  }, ["closedAt", "myVote", "votes", "counts"]),
  TableTools: shape({
    campaignId: id, updatedAt: timestamp, serverNow: timestamp, pauseRequestedAt: nullable(timestamp),
    readyCheck: nullable({ $ref: "#/components/schemas/TableReadyCheck" }),
    poll: nullable({ $ref: "#/components/schemas/TablePoll" }),
    recentPolls: { ...array(shape({ id, closedAt: timestamp, question, choices, counts })), maxItems: 5 },
    timer: nullable({ $ref: "#/components/schemas/TableTimer" }),
    clocks: array({ $ref: "#/components/schemas/TableClock" }),
  }),
};
