// Canonical public data contracts. See ../TYPE_CONTRACT_NOTICE.md.
export type PartyRestKind = "short" | "long";

export interface PartyRestTarget {
  actorId: string;
  expectedActorUpdatedAt: string;
}

/** Ordered by the owner. Stop spending as soon as HP reaches its maximum. */
export interface PartyRestChoice {
  hitDice: { className?: string }[];
  sorcerousRestoration?: boolean;
}

export interface PartyRestRecovery {
  hp: { before: number; after: number; max: number };
  changes: { pool: string; before: number; after: number }[];
  spent: { className: string; size: string; roll: number; modifier: number; healed: number }[];
  effects: string[];
}

export interface PartyRestParticipant extends PartyRestTarget {
  /** A reply compares this revision, so another seat can answer at the same time. */
  updatedAt: string;
  stale?: boolean;
  canChoose?: boolean;
  pools?: { className: string; size: string; current: number; max: number }[];
  awaitingOwner?: boolean;
  choice?: PartyRestChoice;
  recovery?: PartyRestRecovery;
}

export interface PartyRest {
  id: string;
  updatedAt: string;
  phase: "inviting" | "review" | "applied" | "cancelled";
  restType: PartyRestKind;
  participants: PartyRestParticipant[];
  appliedCount?: number;
}

export type PartyRestCommand = { expectedUpdatedAt: string; expectedUserId: string } & (
  | { action: "invite"; targets: PartyRestTarget[] }
  | { action: "choose"; id: string; actorId: string; choice: PartyRestChoice }
  | { action: "prepare"; restType: PartyRestKind; targets: (PartyRestTarget & { skipStaleChoice?: boolean })[] }
  | { action: "apply" | "cancel"; id: string }
);

/** One live operation per campaign. No request, consent or review travels in campaign files. */
export interface StoredPartyRestParticipant extends PartyRestTarget {
  updatedAt: string;
  binding: string;
  choice?: PartyRestChoice;
  rolls?: { className?: string; roll: number }[];
  resultHash?: string;
  recovery?: PartyRestRecovery;
}

export interface StoredPartyRest extends Omit<PartyRest, "participants"> {
  campaignId: string;
  createdAt: string;
  participants: StoredPartyRestParticipant[];
}

const text = { type: "string" };
const revision = { type: "string", format: "date-time" };
const flag = { type: "boolean" };
const number = { type: "number" };
const kind = { type: "string", enum: ["short", "long"] };
function object(properties: Record<string, unknown>, required: string[] = Object.keys(properties)) {
  return { type: "object", additionalProperties: false, required, properties };
}
const target = { actorId: text, expectedActorUpdatedAt: revision };
const targets = (prepare: boolean) => ({
  type: "array", minItems: 1, maxItems: 24,
  items: object({ ...target, ...(prepare && { skipStaleChoice: flag }) }, Object.keys(target)),
});
const choice = object({
  hitDice: { type: "array", maxItems: 20, items: object({ className: { type: "string", minLength: 1, maxLength: 128 } }, []) },
  sorcerousRestoration: flag,
}, ["hitDice"]);
const recovery = object({
  hp: object({ before: number, after: number, max: number }),
  changes: { type: "array", items: object({ pool: text, before: number, after: number }) },
  spent: { type: "array", items: object({ className: text, size: text, roll: number, modifier: number, healed: number }) },
  effects: { type: "array", items: text },
});
const participant = object({
  ...target, updatedAt: revision, stale: flag, canChoose: flag, awaitingOwner: flag, choice, recovery,
  pools: { type: "array", items: object({ className: text, size: text, current: number, max: number }) },
}, ["actorId", "expectedActorUpdatedAt", "updatedAt"]);
const command = (action: PartyRestCommand["action"], fields: Record<string, unknown>) =>
  object({ action: { type: "string", enum: [action] }, expectedUpdatedAt: revision, expectedUserId: text, ...fields });

export const partyRestSchemas = {
  PartyRest: object({
    id: text, updatedAt: revision, phase: { type: "string", enum: ["inviting", "review", "applied", "cancelled"] },
    restType: kind, participants: { type: "array", items: participant }, appliedCount: { type: "integer" },
  }, ["id", "updatedAt", "phase", "restType", "participants"]),
  PartyRestCommand: { oneOf: [
    command("invite", { targets: targets(false) }),
    command("choose", { id: text, actorId: text, choice }),
    command("prepare", { restType: kind, targets: targets(true) }),
    command("apply", { id: text }), command("cancel", { id: text }),
  ] },
} as const;
