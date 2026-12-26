import type { PartyRollChoice, PartyRollRequest } from "@open-tabletop/api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { PartyRollRoster } from "./party-roll-roster.js";
import { emptyPartyRoll, partyOutcome, partyRollDraft, partyRollRetryDraft, pendingPartyRows, reviewedRecipient, reviewPartyRoll, submittedPartyRoll } from "./party-roll-state.js";

const time = "2026-01-01T00:00:00.000Z";
const role = "skill-perception";
const hero: PartyRollChoice = { actorId: "hero", actorName: "Rook", recipientVersion: "a".repeat(64), playerName: "Jules",
  rolls: [{ id: role, label: "Perception" }] };
const seat = { actorId: "hero", actorName: "Rook", userId: "me" };
const hit = { id: "hit", formula: "1d20+3", total: 14 };
const miss = { id: "miss", formula: "1d20+3", total: 13 };
const request: PartyRollRequest = {
  id: "ask", campaignId: "table", rollId: role, label: "Perception", instruction: "Look behind you.",
  createdAt: time, updatedAt: time, challenge: { dc: 14, rule: "half", audience: "gm_only" },
  recipients: [{ ...seat, result: hit }, { ...seat, actorId: "other" }, { ...seat, actorId: "gone", unavailable: true }],
};
const markup = (entry: PartyRollRequest, canManage: boolean) => renderToStaticMarkup(
  <PartyRollRoster entry={entry} canManage={canManage} busy={false} onClose={vi.fn()} onAnswer={vi.fn()} />,
);

it("requires explicit recipient review and omits unset fields", () => {
  const draft = { ...emptyPartyRoll(), key: "a".repeat(36), recipients: [reviewedRecipient(hero)] };
  expect(partyRollDraft(draft)).toBe(true);
  expect(reviewPartyRoll(draft, [hero]).command).toEqual({
    rollId: role, actorIds: [hero.actorId], expectedRecipients: draft.recipients,
  });
  expect(reviewPartyRoll({ ...draft, instruction: "  Look here ", dc: "14" }, [hero]).command).toMatchObject({
    challenge: request.challenge, instruction: "Look here",
  });
  for (const dc of ["0", "101", "2.4", "wrong"]) expect(reviewPartyRoll({ ...draft, dc }, [hero]).command).toBeUndefined();
  for (const invalid of [null, { ...draft, recipients: [null] }, { ...draft, recipients: [...draft.recipients, ...draft.recipients] },
    { ...draft, audience: "public" }, { ...draft, key: "" }, { ...draft, instruction: "a".repeat(181) }]) expect(partyRollDraft(invalid)).toBe(false);
  for (const choices of [[], [{ ...hero, recipientVersion: "b".repeat(64) }], [{ ...hero, rolls: [{ id: "new", label: "New" }] }]]) {
    expect(reviewPartyRoll(draft, choices)).toMatchObject({ command: undefined, stale: true });
  }
});

it("restores ordinary drafts with long or unfinished DC input without approving an invalid check", () => {
  const draft = { ...emptyPartyRoll(), key: "a".repeat(36), recipients: [reviewedRecipient(hero)] };
  for (const dc of ["17.000000", "1.7e00001", "000000017", "1.700000e", "1.2345678", "100.00001"]) {
    const saved = { ...draft, dc };
    expect(partyRollDraft(saved)).toBe(true);
    const review = reviewPartyRoll(saved, [hero]);
    if (Number(dc) === 17) expect(review.command?.challenge?.dc).toBe(17);
    else expect(review.command).toBeUndefined();
    expect(saved.dc).toBe(dc);
  }
  expect(partyRollDraft({ ...draft, dc: "1".repeat(1000) })).toBe(false);
});

it("restores exactly the reviewed request with a normalized DC", () => {
  const key = "session-roll:planned";
  const scout = { ...hero, actorId: "scout", recipientVersion: "b".repeat(64) };
  const draft = {
    ...emptyPartyRoll(), recipients: [reviewedRecipient(scout), reviewedRecipient(hero)],
    rule: "all" as const, audience: "recipients" as const, instruction: "  Check the hinges  ",
  };
  for (const dc of ["17.000000", "1.7e00001", ""]) {
    const command = reviewPartyRoll({ ...draft, dc }, [hero, scout]).command!;
    const retry = partyRollRetryDraft(command, key);
    expect(partyRollDraft(retry, key)).toBe(true);
    expect(retry).toMatchObject({
      dc: dc ? "17" : "", instruction: "Check the hinges", recipients: [reviewedRecipient(hero), reviewedRecipient(scout)],
    });
    expect(submittedPartyRoll(retry)).toEqual(command);
  }
});

it("uses the original roster, rounds half up and distinguishes unanswered slots from failures", () => {
  expect(partyOutcome(request, false)).toBeUndefined();
  expect(partyOutcome(request, true)).toEqual({
    required: 2, successes: 1, failures: 0, pending: 1, unavailable: 1, unanswered: 0, outcome: "Waiting for rolls",
  });
  const closed = { ...request, closedAt: time };
  expect(partyOutcome(closed, true)).toMatchObject({ outcome: "Incomplete", pending: 0, unavailable: 1, unanswered: 1 });
  expect(pendingPartyRows(request)).toHaveLength(1);
  expect(pendingPartyRows(closed)).toHaveLength(0);
  expect(partyOutcome({ ...closed, challenge: { ...request.challenge!, rule: "any" } }, true)).toMatchObject({ required: 1, outcome: "Group succeeds" });
  const answered = { ...request, recipients: request.recipients.map((row) => row.unavailable ? row : { ...row, result: hit }) };
  expect(partyOutcome(answered, true)).toMatchObject({ outcome: "Group succeeds", successes: 2 });
  const strict = { ...answered, challenge: { ...request.challenge!, rule: "all" as const } };
  expect(partyOutcome(strict, true)).toMatchObject({ required: 3, outcome: "Incomplete" });
  expect(partyOutcome({ ...strict, recipients: [{ ...seat, result: miss }, ...strict.recipients.slice(1)] }, true))
    .toMatchObject({ outcome: "Group falls short", failures: 1 });
});

it("never derives group results for a player or shows a hidden DC, even on a stale view", () => {
  const entry = { ...request, recipients: [request.recipients[0]!] };
  expect(markup(entry, false)).toContain("Look behind you.");
  expect(markup(entry, false)).not.toMatch(/DC|GMs only|Group succeeds|Passed|Withdraw request/);
  const revealed = markup({ ...entry, challenge: { ...entry.challenge!, audience: "recipients" } }, false);
  expect(revealed).toContain("DC 14");
  expect(revealed).toContain("Passed");
  expect(revealed).not.toMatch(/Group succeeds|needed from|pending/);
  expect(markup({ ...request, closedAt: time }, false)).not.toContain("Roll Perception");
  expect(markup(request, true)).toContain("Close request");
  expect(markup({ ...request, recipients: [seat] }, true)).toContain("Withdraw request");
});
