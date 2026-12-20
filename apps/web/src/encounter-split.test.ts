import type { EncounterRewardPreview } from "@open-tabletop/api-contracts/encounter-rewards";
import { describe, expect, it } from "vitest";
import { estimateSplit, rewardDraftKey, validSplit } from "./encounter-split.js";
import type { CampaignMemberInfo } from "./api.js";

const prior: EncounterRewardPreview = {
  previewKey: "server-review", combatId: "vault", priorXp: 25, status: "preview", suggestedXp: 100,
  totalXp: 100, totalGp: 0, xpPerActor: 50, gpPerActor: 0, unallocatedXp: 0, unallocatedGp: 0,
  newStash: false, blockers: [], items: [],
  threats: [{ combatantId: "a", included: true, name: "Crow", xp: 25 }, { combatantId: "b", included: true, name: "Hawk", xp: 100 }],
  party: ["Mila", "Venn"].map((name) => ({ actorId: name, name, included: true, inCombat: true,
    xp: 260, level: 1, nextLevelXp: 300, afterXp: 310, readyToLevel: true })),
};

describe("local encounter split", () => {
  it("recalculates remainder, suggested award and advancement without carrying forward authorization", () => {
    const half = estimateSplit(prior, { omitCombatantIds: ["a"], totalGp: 7 });
    expect(half).toMatchObject({ suggestedXp: 75, xpPerActor: 37, unallocatedXp: 1, gpPerActor: 3, unallocatedGp: 1, previewKey: "" });
    expect(half.party.every((actor) => !actor.readyToLevel)).toBe(true);
    expect(estimateSplit(prior, { recipientActorIds: ["Venn"], totalXp: 40 }).party.map((actor) => actor.afterXp)).toEqual([260, 300]);
    expect(prior.party[0]!.afterXp).toBe(310);
    expect(prior.previewKey).toBe("server-review");
  });

  it("refuses changed rosters, impossible assignments, duplicate recipients and non-stack data", () => {
    const item = { name: "Orb", quantity: 2, weightLb: 1.5, recipientActorId: "Mila" };
    expect(estimateSplit(prior, { recipientActorIds: ["Venn"], items: [item] }).blockers.join()).toMatch(/stash/);
    expect(estimateSplit(prior, { recipientActorIds: ["gone"] }).blockers.join()).toMatch(/roster/);
    expect(estimateSplit(prior, { recipientActorIds: [], items: [{ ...item, recipientActorId: undefined }], totalXp: 0 }).blockers).toEqual([]);
    expect(validSplit({ recipientActorIds: ["Mila", "Mila"] })).toBe(false);
    expect(validSplit({ items: [{ ...item, data: {} }] })).toBe(false);
    expect(validSplit({ items: [null] })).toBe(false);
    expect(validSplit({ totalGp: 1.25 })).toBe(false);
    expect(validSplit({ previewKey: "draft" })).toBe(false);
    expect(validSplit({ items: [{ name: "", weightLb: 0, quantity: 0 }] })).toBe(true);
  });

  it("keeps drafts specific to the encounter, campaign and authorized local GM seat", () => {
    const gm = { userId: "u", user: { id: "u" }, id: "seat", role: "gm", active: true, campaignId: "test", createdAt: "today",
      permissions: ["combat.manage", "campaign.update", "actor.read", "actor.readPrivate", "actor.update", "token.reveal"] } as CampaignMemberInfo;
    expect(rewardDraftKey(gm, "c")).toBeTruthy();
    expect(rewardDraftKey(gm, "c")).not.toBe(rewardDraftKey(gm, "next"));
    expect(rewardDraftKey(gm, "c")).not.toBe(rewardDraftKey({ ...gm, id: "new" }, "c"));
    expect(rewardDraftKey({ ...gm, active: false }, "c")).toBeUndefined();
    expect(rewardDraftKey({ ...gm, role: "player" }, "c")).toBeUndefined();
    expect(rewardDraftKey({ ...gm, permissions: ["combat.manage"] }, "c")).toBeUndefined();
  });
});
