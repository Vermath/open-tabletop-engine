import { emptyState, makeArchive, type CampaignArchive, type CampaignSession, type CampaignSessionStep, type Proposal } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { archiveForExportScope, archiveReferenceProtection, archiveWithRegeneratedIds } from "./archive-operations.js";
import { validateCampaignArchiveShape } from "./archive-validation.js";

const campaignId = "camp_west";
const gm = "gm";
const options = { version: "0.2.0", redaction: "portable" } as const;
const stamps = { createdAt: "2026-01-02T12:00:00.000Z", updatedAt: "2026-01-02T13:00:00.000Z" };
const base = { ...stamps, campaignId };

function fixture() {
  const state = emptyState();
  state.campaigns.push({ ...stamps, id: campaignId, ownerUserId: gm, name: "Gates", description: "", visibility: "private", defaultSystemId: "generic" });
  for (const worldId of ["west", "east"]) {
    state.worlds.push({ ...base, id: worldId, name: worldId, description: "" });
    state.handouts.push({ ...base, worldId, id: "letter-" + worldId, title: "Letter", body: "Read aloud", visibility: "gm_only", assetIds: [] });
    state.actors.push({ ...base, worldId, id: "hero-" + worldId, systemId: "generic", name: "Adventurer", type: "character", data: {}, permissions: {} });
  }
  state.encounters.push({ ...base, worldId: "west", id: "watch", name: "Stand watch", summary: "", tokenIds: [] });
  const makePlan = (id: string, runSteps: CampaignSessionStep[]): CampaignSession => ({
    ...base, id, number: 1, status: "planned", title: "West gate", createdBy: gm, updatedBy: gm,
    agenda: "", notes: "", sceneIds: [], encounterIds: [], runSteps,
  });
  const handout = { id: "letter-west", kind: "handout", title: "watch", targetId: "letter-west", note: "hero-west" } as const;
  const check = (id: string): CampaignSessionStep => ({
    id: "listen", kind: "roll", rollId: "watch", title: "Check the gate", instruction: "letter-west",
    recipients: [{ actorId: id, recipientVersion: "a".repeat(64) }],
  });
  state.campaignSessions.push(
    makePlan("west-plan", [handout, check("hero-west"), { id: "fight", title: "Fight", kind: "encounter", targetId: "watch" }]),
    makePlan("mixed-plan", [handout, check("hero-east")]),
    makePlan("missing-plan", [{ ...handout, targetId: "deleted-letter" }]),
    makePlan("no-target", [{ id: "note", title: "Keep this to the GM", kind: "note" }]),
  );
  return makeArchive(state, campaignId);
}

const validate = (archive: CampaignArchive) => validateCampaignArchiveShape(archive, { maxAssetBytes: 1_000_000 });
const references = (archive: CampaignArchive, state = emptyState()) => archiveReferenceProtection(state, archive, {
  requireResolvedReferences: true, hasSystemRuntimeCapability: () => false,
  normalizedEncounterThreatSelections: () => ({ ok: true, value: [] }),
});

describe("private plan archive boundaries", () => {
  it("exports a plan with its world only when every linked resource belongs to that world", () => {
    const scoped = archiveForExportScope(fixture(), { ...options, scope: "world", scopeId: "west" });
    if (!scoped.ok) throw new Error(scoped.error);
    const { archive } = scoped;
    expect(archive.data.campaignSessions.map((row) => row.id)).toEqual(["west-plan"]);
    expect(archive.data.handouts.map((row) => row.id)).toEqual(["letter-west"]);
    expect(archive.data.actors.map((row) => row.id)).toEqual(["hero-west"]);
    expect(archive.data.encounters.map((row) => row.id)).toEqual(["watch"]);
    expect(validate(archive)).toMatchObject({ ok: true });
    expect(references(archive)).toMatchObject({ ok: true });
  });

  it("copies linked resources, clears stale recipients and preserves GM prose and local step IDs", () => {
    const scoped = archiveForExportScope(fixture(), { ...options, scope: "selected_collections", collections: ["campaignSessions"] });
    if (!scoped.ok) throw new Error(scoped.error);
    const { archive } = scoped;
    expect(archive.data.handouts.map((row) => row.id)).toEqual(["letter-west"]);
    expect(archive.data.actors.map((row) => row.id)).toEqual(["hero-west", "hero-east"]);
    expect(archive.data.encounters.map((row) => row.id)).toEqual(["watch"]);
    expect(references(archive)).toMatchObject({ ok: true });
    const copy = archiveWithRegeneratedIds(archive, { userId: gm, organizationId: "org_copy", independent: true });
    expect(copy.data.campaignSessions[0]?.runSteps).toMatchObject([
      { id: "letter-west", title: "watch", note: "hero-west", targetId: copy.data.handouts[0]!.id },
      { rollId: "watch", instruction: "letter-west", recipients: [] },
      { targetId: copy.data.encounters[0]!.id },
    ]);
    const missing = copy.data.campaignSessions[2]!.runSteps![0]!;
    expect("targetId" in missing && missing.targetId).toBeFalsy();
    expect(missing).toMatchObject({ kind: "handout", title: "watch", note: "hero-west" });
    expect(copy.data.campaignSessions[0]?.runSteps).not.toEqual(archive.data.campaignSessions[0]?.runSteps);
    expect(validate(copy)).toMatchObject({ ok: true });
    expect(references(copy)).toMatchObject({ ok: true });
  });

  it("allows deleted soft links but never binds a step to another campaign's handout or recipient", () => {
    const archive = fixture();
    expect(references(archive)).toMatchObject({ ok: true });
    const state = emptyState();
    state.handouts.push({ ...archive.data.handouts[0]!, id: "deleted-letter", campaignId: "camp_other" });
    expect(references(archive, state)).toMatchObject({ ok: false });
    state.handouts = [];
    state.actors.push({ ...archive.data.actors[0]!, campaignId: "camp_other" });
    expect(references(archive, state)).toMatchObject({ ok: false });
  });

  it("keeps private plan content out of imported proposal history", () => {
    const archive = fixture();
    const { id, runSteps } = archive.data.campaignSessions[0]!;
    const proposal: Proposal = {
      ...base, id: "prop", createdByType: "user", title: "Edit", summary: "", status: "applied",
      changesJson: [], diffJson: {}, approvalRequired: true,
    };
    archive.data.proposals.push(proposal);
    expect(validate(archive)).toMatchObject({ ok: true });
    const change = { entity: "campaignSession", action: "update", id, data: { runSteps } } as const;
    for (const fields of [
      { changesJson: [change] }, { inverseChangesJson: [change] },
      { revertGuardsJson: [{ entity: "campaignSession" as const, id, expected: { id, runSteps } }] },
    ]) {
      archive.data.proposals = [{ ...proposal, ...fields }];
      expect(validate(archive)).toMatchObject({ ok: false });
    }
  });
});
