import { describe, expect, it } from "vitest";
import type { Proposal } from "@open-tabletop/core";
import type { Snapshot } from "./api.js";
import { AiDecisions, aiResultsForReview, appliedProposalSceneId, applyProposalChangesToSnapshot, proposalApplicationState, proposalChangesExternalLore, proposalQueueAction, proposalReviewActionLabel, proposalReviewSteps, recordMemoryDecision, recordProposalDecision, setProposalHidden, visibleAiAgentProposals } from "./proposal-review.js";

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

  it("opens only a single visible scene belonging to an applied result in this campaign", () => {
    const scene = { campaignId: "camp_demo", id: "scene" };
    const create = { entity: "scene" as const, action: "create" as const, data: scene };
    const update = { entity: "scene" as const, action: "update" as const, id: scene.id, data: { name: "New map" } };
    const applied = proposalFixture({ status: "applied", changesJson: [create] });
    expect(appliedProposalSceneId(applied, [scene])).toBe(scene.id);
    expect(appliedProposalSceneId({ ...applied, changesJson: [update] }, [scene])).toBe(scene.id);
    expect(appliedProposalSceneId(applied, [])).toBeUndefined();
    expect(appliedProposalSceneId(applied, [{ ...scene, campaignId: "elsewhere" }])).toBeUndefined();
    expect(appliedProposalSceneId({ ...applied, changesJson: [create, { ...update, id: "other" }] }, [scene])).toBeUndefined();
    expect(appliedProposalSceneId({ ...applied, changesJson: [{ ...update, action: "delete" }] }, [scene])).toBeUndefined();
    for (const status of ["draft", "pending", "approved", "reverted", "rejected"] as const) {
      expect(appliedProposalSceneId({ ...applied, status }, [scene])).toBeUndefined();
    }
  });

  it("records memory approvals and deletions only against the revision that was submitted", () => {
    const fact = { id: "fact", text: "Bridge", campaignId: "camp_demo", visibility: "gm_only" as const,
      sourceIds: [], createdAt: "2026-02-01", updatedAt: "2026-02-01" };
    const approved = { ...fact, status: "approved" as const, updatedAt: "2026-02-02" };
    const newer = { ...fact, text: "Ferry", updatedAt: "2026-02-03" };
    const other = { ...fact, campaignId: "another" };
    expect(recordMemoryDecision([fact, other], fact, approved)).toEqual([approved, other]);
    expect(recordMemoryDecision([fact, other], fact, null)).toEqual([other]);
    expect(recordMemoryDecision([newer], fact, approved)).toEqual([newer]);
    expect(recordMemoryDecision([newer], fact, null)).toEqual([newer]);
    expect(recordMemoryDecision([], fact, approved)).toEqual([]);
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

  it("keeps a decision pending across new chats without hiding history or unrelated reviews", () => {
    let pending: ReadonlySet<string> = new Set();
    const decisions = new AiDecisions((ids) => { pending = ids; });
    const draft = proposalFixture({ id: "draft" });
    const other = proposalFixture({ id: "other" });
    const visible = (proposal: Proposal) => aiResultsForReview({ proposals: [proposal, other], memory: [] }, [], undefined, pending).proposals;
    const decision = decisions.begin(draft.id, () => true)!;
    expect(decision.inChat()).toBe(true);
    expect(visible(draft)).toEqual([other]);
    decisions.resetChat();
    expect(decision.inChat()).toBe(false);
    expect(decision.inWorkspace()).toBe(true);
    expect(decisions.begin(draft.id, () => true)).toBeUndefined();
    expect(visible({ ...draft, status: "approved" })).toEqual([other]);
    for (const status of ["applied", "rejected"] as const) {
      const committed = { ...draft, status };
      expect(visible(committed)).toEqual([committed, other]);
      expect(visibleAiAgentProposals(visible(committed), [])).toEqual([other]);
    }
    decision.finish();
    expect(pending.size).toBe(0);
  });

  it("shares the Results decision lock with Agent without reporting to a chat", () => {
    const decisions = new AiDecisions(() => {});
    const seat = new AbortController();
    const result = decisions.begin("draft", () => !seat.signal.aborted, "studio")!;
    expect(result.inChat()).toBe(false);
    decisions.resetChat();
    expect(result.canReport()).toBe(true);
    expect(decisions.begin("draft", () => true)).toBeUndefined();
    seat.abort();
    expect(result.canReport()).toBe(false);
    result.finish();
    expect(decisions.begin("draft", () => true)?.inChat()).toBe(true);
  });

  it("silences late workspace results and permits a retry only after the old decision settles", () => {
    let pending: ReadonlySet<string> = new Set();
    const decisions = new AiDecisions((ids) => { pending = ids; });
    const seat = new AbortController();
    const first = decisions.begin("draft", () => !seat.signal.aborted)!;
    seat.abort();
    expect(first.inWorkspace()).toBe(false);
    expect(first.inChat()).toBe(false);
    expect(decisions.begin("other", () => false)).toBeUndefined();
    const other = decisions.begin("other", () => true)!;
    expect(decisions.begin("draft", () => true)).toBeUndefined();
    first.finish();
    expect([...pending]).toEqual(["other"]);
    const retry = decisions.begin("draft", () => true)!;
    expect(retry.inChat()).toBe(true);
    expect([...pending]).toEqual(["other", "draft"]);
    other.finish();
    retry.finish();
    expect(pending.size).toBe(0);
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

  it("keeps the approved revision for an apply retry without applying changes to the board", () => {
    const draft = proposalFixture({ changesJson: [{ entity: "scene", action: "update", id: "scene", data: { name: "Edited" } }] });
    const snapshot = snapshotFixture({ proposals: [draft], scenes: [{ id: "scene", name: "Original" } as Snapshot["scenes"][number]] });
    const approved = { ...draft, status: "approved" as const, updatedAt: "2026-05-24T03:00:01.000Z" };
    const next = recordProposalDecision(snapshot, approved);
    expect(next.proposals).toEqual([approved]);
    expect(proposalReviewSteps(next.proposals[0]!)).toEqual(["apply"]);
    expect(next.scenes).toBe(snapshot.scenes);
    expect(next.scenes[0]?.name).toBe("Original");
    expect(snapshot.proposals[0]?.status).toBe("pending");
    const rejected = { ...approved, status: "rejected" as const, updatedAt: "2026-05-24T03:00:02.000Z" };
    const final = recordProposalDecision(next, rejected);
    expect(final.proposals).toEqual([rejected]);
    expect(final.scenes).toBe(snapshot.scenes);
    expect(visibleAiAgentProposals(final.proposals, [])).toEqual([]);
  });

  it("ignores a late approval after a newer edit, removal or terminal decision", () => {
    const approved = proposalFixture({ status: "approved" });
    for (const proposals of [
      [], [proposalFixture({ updatedAt: "2026-05-24T03:00:02.000Z" })], [proposalFixture({ campaignId: "other" })],
      [proposalFixture({ status: "applied" })], [proposalFixture({ status: "reverted" })], [proposalFixture({ status: "rejected" })],
    ]) {
      const snapshot = snapshotFixture({ proposals });
      expect(recordProposalDecision(snapshot, approved)).toBe(snapshot);
    }
  });

  it("does not recreate a scene when a second GM undoes the proposal before the apply response arrives", () => {
    const applied = proposalFixture({
      status: "applied",
      changesJson: [{ entity: "scene", action: "create", data: { id: "bridge", name: "Bridge" } }]
    });
    for (const current of [
      { ...applied, status: "reverted" as const, updatedAt: "2026-05-24T03:00:01.000Z" },
      { ...applied, status: "reverted" as const },
      { ...applied, updatedAt: "2026-05-24T03:00:02.000Z" }
    ]) {
      const snapshot = snapshotFixture({ proposals: [current] });
      expect(proposalApplicationState(snapshot, applied)).toBe(current.status === "reverted" ? "reverted" : "superseded");
      expect(applyProposalChangesToSnapshot(snapshot, applied)).toBe(snapshot);
    }
  });

  it("does not replay the same application over a later edit or deletion", () => {
    const applied = proposalFixture({
      status: "applied",
      changesJson: [
        { entity: "scene", action: "update", id: "bridge", data: { name: "Bridge" } },
        { entity: "token", action: "create", data: { id: "guard" } }
      ]
    });
    const scene = { id: "bridge", name: "New name" } as Snapshot["scenes"][number];
    const snapshot = snapshotFixture({ proposals: [applied], scenes: [scene] });
    expect(proposalApplicationState(snapshot, applied)).toBe("current");
    expect(applyProposalChangesToSnapshot(snapshot, applied)).toBe(snapshot);
  });

  it("records a fresh application without overwriting newer records delivered separately", () => {
    const applied = proposalFixture({
      status: "applied",
      changesJson: [
        { entity: "token", action: "update", id: "moved", data: { x: 10 } },
        { entity: "token", action: "delete", id: "replaced", data: {} },
        { entity: "token", action: "update", id: "other", data: { x: 30 } }
      ]
    });
    const tokens = ["moved", "replaced", "other"].map((id) => ({
      id, x: 20, updatedAt: id === "other" ? "2026-05-24T02:00:00.000Z" : "2026-05-24T03:00:01.000Z"
    })) as Snapshot["tokens"];
    const snapshot = snapshotFixture({ proposals: [proposalFixture({ status: "approved" })], tokens });
    expect(proposalApplicationState(snapshot, applied)).toBe("new");
    const next = applyProposalChangesToSnapshot(snapshot, applied);
    expect(next.proposals).toEqual([applied]);
    expect(next.tokens).toEqual([tokens[0], tokens[1], { ...tokens[2], x: 30, updatedAt: applied.updatedAt }]);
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
