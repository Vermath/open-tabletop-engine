import { expect, it } from "vitest";
import { removeCampaignRecords } from "./campaign-records.js";
import { MemoryStateStore } from "./store.js";

it("retires campaign dependents, worker data and inverses without deleting a sibling's records", () => {
  const store = new MemoryStateStore();
  const { state } = store;
  const owned = [
    "worldRecords", "worldRelations", "calculationOverrides", "characterTransfers",
    "dndRulesMutations", "pendingAdvancements",
  ] as const;
  for (const collection of owned) {
    for (const campaignId of ["removed", "kept"]) state[collection].push({ id: collection + campaignId, campaignId } as never);
  }
  for (const campaignId of ["removed", "kept"]) {
    const id = "asset_" + campaignId;
    state.assets.push({ id, campaignId } as never);
    state.campaignArchiveImportOperations.push({
      id: "op_" + campaignId, campaignIds: [campaignId],
      assetSteps: [{ inverseAsset: { id: "inverse_" + campaignId } }],
    } as never);
    state.jobs.push(
      { id: "recap_" + campaignId, type: "ai.session.recap", payload: { campaignId } } as never,
      { id: "export_" + campaignId, type: "campaign.export", exportArtifacts: [{ asset: { id: "archive_" + campaignId, campaignId } }] } as never,
      { id: "import_" + campaignId, type: "campaign.import", payload: { archive: { data: { campaigns: [{ id: campaignId }] } } } } as never,
      { id: "storage_" + campaignId, type: "asset.storage.cleanup", payload: { assetIds: [id] } } as never,
    );
    state.idempotencyRecords.push({ path: "/api/v1/campaigns/" + campaignId + "/actors" } as never);
  }
  state.jobs.push({ id: "global", type: "storage.backup", payload: {} } as never);
  expect(removeCampaignRecords(store, "removed").map((file) => file.id).sort()).toEqual(["archive_removed", "inverse_removed"]);
  for (const collection of owned) {
    expect(state[collection].some((row) => row.campaignId === "removed")).toBe(false);
    expect(state[collection].some((row) => row.campaignId === "kept")).toBe(true);
  }
  expect(state.jobs.map((job) => job.id)).toEqual(["recap_kept", "export_kept", "import_kept", "storage_kept", "global"]);
  expect(state.campaignArchiveImportOperations.map((op) => op.id)).toEqual(["op_kept"]);
  expect(state.idempotencyRecords.map((row) => row.path)).toEqual(["/api/v1/campaigns/kept/actors"]);
});
