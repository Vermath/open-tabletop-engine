import { createTimestamped } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { reviewedRollConflict, sameReviewedRolls, verifyPreparedActorRoll } from "./prepared-actor-roll.js";

const revision = "2030-04-05T12:00:00.000Z";
const origin = { actorId: "actor", preparedPreviewKey: "preview" };
const roll = { ...origin, kind: "roll" as const, expectedUpdatedAt: revision };
const summon = { ...origin, kind: "controlled-creature" as const };

it("matches only the reviewed campaign records, including missing items, actors and active combat", () => {
  const campaignId = "campaign";
  const shared = { campaignId, systemId: "dnd-5e-srd", data: {} };
  const actor = { ...createTimestamped("act", { ...shared, name: "Caster", type: "character", permissions: {} }), id: "actor", updatedAt: revision };
  const item = { ...createTimestamped("itm", { ...shared, name: "Spell", type: "spell" }), id: "spell", updatedAt: revision };
  const state = { actors: [{ ...actor, campaignId: "another" }, actor], items: [item, { ...item, id: "unrelated" }] };
  const review = preparation().revisions;
  const combat = { updatedAt: revision };
  expect(reviewedRollConflict(state, campaignId, review, combat)).toBeUndefined();
  expect(reviewedRollConflict(state, campaignId, review)).toMatch(/^Combat changed/);
  state.items.shift();
  expect(reviewedRollConflict(state, campaignId, review)).toMatch(/^An item changed/);
  actor.updatedAt = "2030-04-05T12:00:01.000Z";
  expect(reviewedRollConflict(state, campaignId, review)).toMatch(/^An actor changed/);
  state.actors.pop();
  expect(reviewedRollConflict(state, campaignId, review)).toMatch(/^An actor changed/);
  expect(reviewedRollConflict(state, campaignId, { actorUpdatedAt: {}, itemUpdatedAt: {} })).toBeUndefined();
});

it("compares reviewed dice by target, formula and position", () => {
  const first = { formula: "1d20+4", targetActorId: "first" };
  const second = { formula: "1d20+4", targetActorId: "second" };
  const review = [first, second].map((resolutionRoll) => ({ resolutionRoll }));
  expect(sameReviewedRolls(review, [first, second])).toBe(true);
  expect(sameReviewedRolls(review, [second, first])).toBe(false);
  expect(sameReviewedRolls(review, [first, { ...second, formula: "1d8" }])).toBe(false);
  expect(sameReviewedRolls(review, [first])).toBe(false);
  expect(sameReviewedRolls(review, [first, second, first])).toBe(false);
});

function preparation() {
  return {
    preparedPreviewKey: origin.preparedPreviewKey,
    sourceActorId: origin.actorId,
    preparedAt: revision,
    request: { rollId: "open-summon", targetActorIds: ["target"], usePactSlot: true },
    revisions: { actorUpdatedAt: { actor: revision }, itemUpdatedAt: { spell: revision }, combatUpdatedAt: revision },
    rolledResults: [],
    resolutionHash: "resolution",
  };
}

it("verifies the same request and copies the reviewed values in both actor roll paths", () => {
  const source = preparation();
  const direct = verifyPreparedActorRoll(source, roll);
  const handoff = verifyPreparedActorRoll(source, summon);
  expect(direct).toEqual(handoff);
  expect(direct).toMatchObject({ value: { request: source.request, ...source.revisions, resolutionHash: "resolution" } });
  source.request.targetActorIds.push("later");
  source.revisions.itemUpdatedAt.spell = "later";
  expect(direct).toMatchObject({ value: { request: { targetActorIds: ["target"] }, itemUpdatedAt: { spell: revision } } });
});

it("rejects mismatches before accepting a handoff and retains a direct roll's revision conflict", () => {
  for (const invalid of [
    { preparedPreviewKey: "other" },
    { sourceActorId: "other" },
    { revisions: { actorUpdatedAt: { actor: revision }, itemUpdatedAt: { spell: 0 } } },
    { resolutionHash: null },
    { rolledResults: [{ resolutionRoll: {}, fairness: {}, rolled: {} }] },
  ]) {
    const value = { ...preparation(), ...invalid };
    expect(verifyPreparedActorRoll(value, roll)).toHaveProperty("error");
    expect(verifyPreparedActorRoll(value, summon)).toHaveProperty("error");
  }
  const stale = { ...preparation(), rolledResults: [{}] };
  expect(verifyPreparedActorRoll(stale, { ...roll, expectedUpdatedAt: "outdated" })).toMatchObject({
    error: expect.stringContaining("actor revision"),
  });
  expect(verifyPreparedActorRoll(stale, roll)).toMatchObject({ error: expect.stringContaining("verifiable rolls") });
});
