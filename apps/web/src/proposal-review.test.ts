import { describe, expect, it } from "vitest";
import type { Proposal } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import { aiResultsForReview, applyProposalChangesToSnapshot, proposalChangesExternalLore, proposalQueueAction, proposalReviewActionLabel, proposalReviewSteps, setProposalHidden, visibleAiAgentProposals } from "./proposal-review.js";

describe("proposal review helpers", () => {
  it("approves pending proposals before applying them", () => {
    expect(proposalReviewSteps({ status: "pending" })).toEqual(["approve", "apply"]);
    expect(proposalReviewActionLabel({ status: "pending" })).toBe("Approve and apply");
  });

  it("applies already-approved proposals without trying to approve them again", () => {
    expect(proposalReviewSteps({ status: "approved" })).toEqual(["apply"]);
    expect(proposalReviewActionLabel({ status: "approved" })).toBe("Apply");
  });

  it("does not offer a review action for terminal proposal states", () => {
    expect(proposalReviewSteps({ status: "applied" })).toEqual([]);
    expect(proposalReviewActionLabel({ status: "applied" })).toBe("Applied");
    expect(proposalReviewSteps({ status: "rejected" })).toEqual([]);
    expect(proposalReviewActionLabel({ status: "rejected" })).toBe("Rejected");
  });

  it("offers status-correct proposal queue actions", () => {
    expect(proposalQueueAction({ status: "draft" })).toBe("readonly");
    expect(proposalQueueAction({ status: "pending" })).toBe("review");
    expect(proposalQueueAction({ status: "approved" })).toBe("review");
    expect(proposalQueueAction({ status: "applied" })).toBe("revert");
    expect(proposalQueueAction({ status: "rejected" })).toBe("readonly");
    expect(proposalQueueAction({ status: "reverted" })).toBe("readonly");
  });

  it("keeps automatic work out of the manual queue only while it is running", () => {
    const encounter = proposalFixture({ id: "encounter" });
    const thread = proposalFixture({ id: "agent", sourceId: "thread" });
    const plugin = proposalFixture({ id: "plugin", createdByType: "plugin", sourceId: "thread" });
    const manual = proposalFixture({ id: "other", sourceId: "previous" });
    const applied = proposalFixture({ id: "map", status: "applied", sourceId: "thread" });
    const candidate = { id: "candidate", text: "Bridge", campaignId: "camp_demo", visibility: "gm_only" as const,
      sourceIds: [], createdAt: encounter.createdAt, updatedAt: encounter.updatedAt };
    const approved = { ...candidate, id: "approved", approvedAt: encounter.createdAt };
    const snapshot = { proposals: [encounter, thread, plugin, manual, applied], memory: [candidate, approved] };
    const run = { autoApprove: true, status: "running" as const, proposalIds: [encounter.id, applied.id], memoryIds: [candidate.id, approved.id] };
    expect(aiResultsForReview(snapshot, [run], "thread")).toEqual({ proposals: [plugin, manual, applied], memory: [approved] });
    for (const status of ["stopped", "failed", "done", "waiting"] as const) {
      expect(aiResultsForReview(snapshot, [{ ...run, status }])).toEqual(snapshot);
    }
    expect(aiResultsForReview(snapshot, [{ ...run, autoApprove: false }])).toEqual(snapshot);
  });

  it("hides agent proposals as soon as an action starts", () => {
    const pending = proposalFixture({ id: "prop_pending", status: "pending", title: "Pending board edit" });
    const approved = proposalFixture({ id: "prop_approved", status: "approved", title: "Approved board edit" });

    const visible = visibleAiAgentProposals([pending, approved], [{ proposalIds: ["prop_pending", "prop_approved"] }], new Set(["prop_pending"]));

    expect(visible.map((proposal) => proposal.id)).toEqual(["prop_approved"]);
  });

  it("can restore a proposal after an action request fails", () => {
    const proposal = proposalFixture({ id: "prop_retry" });
    const hidden = setProposalHidden(new Set(), proposal.id, true);

    expect(visibleAiAgentProposals([proposal], [{ proposalIds: [proposal.id] }], hidden)).toEqual([]);
    expect(visibleAiAgentProposals([proposal], [{ proposalIds: [proposal.id] }], setProposalHidden(hidden, proposal.id, false))).toEqual([proposal]);
  });

  it("identifies proposal changes whose state is loaded outside the main snapshot", () => {
    expect(proposalChangesExternalLore(proposalFixture({ changesJson: [{ entity: "world", action: "create", data: { id: "world-1" } }] }))).toBe(true);
    expect(proposalChangesExternalLore(proposalFixture({ changesJson: [{ entity: "handout", action: "update", id: "handout-1", data: { title: "Updated" } }] }))).toBe(true);
    expect(proposalChangesExternalLore(proposalFixture({ changesJson: [{ entity: "scene", action: "update", id: "scene-1", data: { name: "Updated" } }] }))).toBe(false);
  });

  it("does not keep terminal proposals in the agent action list", () => {
    const applied = proposalFixture({ id: "prop_applied", status: "applied", title: "Applied board edit" });
    const rejected = proposalFixture({ id: "prop_rejected", status: "rejected", title: "Rejected board edit" });

    const visible = visibleAiAgentProposals([applied, rejected], [{ proposalIds: ["prop_applied", "prop_rejected"] }]);

    expect(visible).toEqual([]);
  });

  it("surfaces reviewable plugin proposals without requiring an AI message reference", () => {
    const pluginProposal = proposalFixture({ id: "prop_plugin", createdByType: "plugin", title: "Example Macro Plugin: /spark" });
    const unrelatedUserProposal = proposalFixture({ id: "prop_user", createdByType: "user", title: "Manual campaign edit" });

    const visible = visibleAiAgentProposals([unrelatedUserProposal, pluginProposal], []);

    expect(visible.map((proposal) => proposal.id)).toEqual(["prop_plugin"]);
  });

  it("applies returned proposal changes into the local snapshot", () => {
    const proposal = proposalFixture({
      id: "prop_apply",
      status: "applied",
      updatedAt: "2026-05-24T04:00:00.000Z",
      changesJson: [
        { entity: "scene", action: "update", id: "scn_demo", data: { name: "AI-built chamber", backgroundAssetId: "asset_map" } },
        { entity: "token", action: "create", data: { id: "tok_ai", sceneId: "scn_demo", name: "AI Guard", x: 200, y: 240 } },
        { entity: "diceMacro", action: "create", data: { id: "mac_ai", campaignId: "camp_demo", name: "AI Damage", formula: "1d8+2", visibility: "public" } },
        { entity: "fogPreset", action: "create", data: { id: "fogp_ai", campaignId: "camp_demo", name: "AI Fog", regions: [] } }
      ]
    });
    const snapshot = snapshotFixture({
      scenes: [{ id: "scn_demo", name: "Old chamber", backgroundAssetId: undefined } as Snapshot["scenes"][number]],
      tokens: [],
      proposals: [proposalFixture({ id: "prop_apply", status: "approved" })]
    });

    const next = applyProposalChangesToSnapshot(snapshot, proposal);

    expect(next.scenes.find((scene) => scene.id === "scn_demo")).toMatchObject({ name: "AI-built chamber", backgroundAssetId: "asset_map", updatedAt: "2026-05-24T04:00:00.000Z" });
    expect(next.tokens).toEqual([expect.objectContaining({ id: "tok_ai", sceneId: "scn_demo", name: "AI Guard" })]);
    expect(next.diceMacros).toEqual([expect.objectContaining({ id: "mac_ai", name: "AI Damage" })]);
    expect(next.fogPresets).toEqual([expect.objectContaining({ id: "fogp_ai", name: "AI Fog" })]);
    expect(next.proposals.find((item) => item.id === "prop_apply")).toMatchObject({ status: "applied" });
  });

  it("is idempotent when realtime delivered created records before apply completed", () => {
    const proposal = proposalFixture({
      id: "prop_realtime_race",
      status: "applied",
      changesJson: [
        { entity: "token", action: "create", data: { id: "tok_ai", sceneId: "scn_demo", name: "Draft Guard", x: 200, y: 240 } }
      ]
    });
    const authoritativeToken = {
      id: "tok_ai",
      sceneId: "scn_demo",
      name: "Server-normalized Guard",
      x: 200,
      y: 240,
      ownerUserIds: ["usr_demo_gm"]
    } as Snapshot["tokens"][number];
    const snapshot = snapshotFixture({ tokens: [authoritativeToken] });

    const once = applyProposalChangesToSnapshot(snapshot, proposal);
    const twice = applyProposalChangesToSnapshot(once, proposal);

    expect(twice.tokens).toEqual([authoritativeToken]);
    expect(twice.tokens.filter((token) => token.id === "tok_ai")).toHaveLength(1);
  });
});

function proposalFixture(overrides: Partial<Proposal> = {}): Proposal {
  return {
    id: "prop_fixture",
    campaignId: "camp_demo",
    createdByType: "ai",
    title: "Proposal fixture",
    summary: "Fixture proposal",
    status: "pending",
    changesJson: [],
    diffJson: {},
    approvalRequired: true,
    createdAt: "2026-05-24T03:00:00.000Z",
    updatedAt: "2026-05-24T03:00:00.000Z",
    ...overrides
  };
}

function snapshotFixture(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    campaigns: [],
    organizations: [],
    organizationMembers: [],
    organizationInvites: [],
    members: [],
    presences: [],
    eventSequence: 0,
    realtimeRecovery: "refetch_snapshot_on_gap",
    scenes: [],
    fogPresets: [],
    assets: [],
    tokens: [],
    actors: [],
    items: [],
    journals: [],
    chat: [],
    rolls: [],
    diceMacros: [],
    audioTracks: [],
    encounters: [],
    combats: [],
    combatAudit: [],
    proposals: [],
    contentImports: [],
    memory: [],
    aiThreads: [],
    aiToolCalls: [],
    plugins: [],
    systems: [],
    characterTemplates: [],
    ...overrides,
    worldRecords: overrides.worldRecords ?? [],
    worldRelations: overrides.worldRelations ?? [],
    calculationOverrides: overrides.calculationOverrides ?? []
  };
}
