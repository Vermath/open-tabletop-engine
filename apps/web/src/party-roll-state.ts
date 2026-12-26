import type { PartyRollChallenge, PartyRollChoice, PartyRollCreate, PartyRollRequest } from "@open-tabletop/api-contracts";

export const partyRules = { any: "At least one", half: "At least half", all: "Everyone" };

type Reviewed = NonNullable<PartyRollCreate["expectedRecipients"]>[number];
type ReviewedPartyRoll = PartyRollCreate & { expectedRecipients: Reviewed[] };

export interface PartyRollDraft {
  rollId: string;
  recipients: Reviewed[];
  instruction: string;
  dc: string;
  rule: PartyRollChallenge["rule"];
  audience: PartyRollChallenge["audience"];
  key: string;
}

export function emptyPartyRoll(rollId = "skill-perception"): PartyRollDraft {
  return { rollId, recipients: [], instruction: "", dc: "", rule: "half", audience: "gm_only", key: "" };
}

export function partyRollDraft(value: unknown, plannedKey?: string): value is PartyRollDraft {
  if (!value || typeof value !== "object") return false;
  const draft = value as PartyRollDraft;
  return typeof draft.key === "string" && (plannedKey ? draft.key === plannedKey : /^[a-f0-9-]{36}$/.test(draft.key))
    && typeof draft.rollId === "string" && draft.rollId.length <= 200
    && typeof draft.instruction === "string" && draft.instruction.length <= 180
    // Ordinary drafts retain raw number input, including precision and
    // unfinished exponents. Only submission requires an integer from 1 to 100.
    && typeof draft.dc === "string" && draft.dc.length <= 256
    && (draft.rule === "any" || draft.rule === "half" || draft.rule === "all")
    && (draft.audience === "gm_only" || draft.audience === "recipients")
    && Array.isArray(draft.recipients) && draft.recipients.length <= 100
    && draft.recipients.every((row) => row && typeof row.actorId === "string" && row.actorId.length <= 200
      && typeof row.recipientVersion === "string" && /^[a-f0-9]{64}$/.test(row.recipientVersion))
    && new Set(draft.recipients.map((row) => row.actorId)).size === draft.recipients.length;
}

export function reviewedRecipient({ actorId, recipientVersion }: PartyRollChoice): Reviewed {
  return { actorId, recipientVersion };
}

/** A retry uses the approved command, including its normalized difficulty. */
export function partyRollRetryDraft(command: ReviewedPartyRoll, key: string): PartyRollDraft {
  const { rollId, instruction, challenge, expectedRecipients } = command;
  return {
    ...emptyPartyRoll(rollId), key, recipients: expectedRecipients, instruction: instruction ?? "",
    ...(challenge && { ...challenge, dc: String(challenge.dc) }),
  };
}

/** Retry with the exact versions reviewed at submission, even if roster order
 * has changed. The server checks these versions before creating a new request. */
export function submittedPartyRoll(draft: PartyRollDraft): ReviewedPartyRoll | undefined {
  const dc = Number(draft.dc);
  if (!draft.rollId || !draft.recipients.length || (draft.dc && (!Number.isInteger(dc) || dc < 1 || dc > 100))) return;
  const instruction = draft.instruction.trim();
  return {
    rollId: draft.rollId, actorIds: draft.recipients.map((row) => row.actorId),
    expectedRecipients: draft.recipients.map(({ actorId, recipientVersion }) => ({ actorId, recipientVersion })),
    ...(instruction && { instruction }),
    ...(draft.dc && { challenge: { dc, rule: draft.rule, audience: draft.audience } }),
  };
}

export function reviewPartyRoll(draft: PartyRollDraft, choices?: PartyRollChoice[]) {
  const checks = Array.from(new Map(choices?.flatMap((row) => row.rolls.map((check) => [check.id, check] as const))).values());
  const rollId = checks.some((check) => check.id === draft.rollId) ? draft.rollId : checks[0]?.id ?? "";
  const eligible = choices?.filter((row) => row.rolls.some((check) => check.id === rollId)) ?? [];
  const selected = eligible.filter((choice) => draft.recipients.some((row) =>
    row.actorId === choice.actorId && row.recipientVersion === choice.recipientVersion));
  const stale = !!choices && (selected.length !== draft.recipients.length || (!!selected.length && draft.rollId !== rollId));
  const dc = Number(draft.dc);
  const difficultyValid = draft.dc === "" || (Number.isInteger(dc) && dc >= 1 && dc <= 100);
  const command = !stale && selected.length && selected.length <= 100
    ? submittedPartyRoll({ ...draft, rollId, recipients: selected }) : undefined;
  return { rollId, checks, eligible, selected, stale, difficultyValid, command };
}

export function pendingPartyRows(request: PartyRollRequest) {
  return request.closedAt ? [] : request.recipients.filter((row) => !row.result && !row.unavailable);
}

/** Only the manager has the full original roster. Missing answers never count as failures. */
export function partyOutcome(request: PartyRollRequest, canManage: boolean) {
  if (!canManage || !request.challenge || !request.recipients.length) return;
  const { rule, dc } = request.challenge;
  const { recipients } = request;
  const required = rule === "any" ? 1 : rule === "half" ? Math.ceil(recipients.length / 2) : recipients.length;
  const results = recipients.flatMap((row) => row.result ?? []);
  const successes = results.filter(({ total }) => total >= dc).length;
  const failures = results.length - successes;
  const pending = pendingPartyRows(request).length;
  const unavailable = recipients.filter((row) => row.unavailable && !row.result).length;
  const unanswered = recipients.length - results.length - pending - unavailable;
  const outcome = successes >= required ? "Group succeeds" : recipients.length - failures < required ? "Group falls short"
    : pending ? "Waiting for rolls" : "Incomplete";
  return { outcome, required, successes, failures, pending, unavailable, unanswered };
}
