import { emptyState } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { saveCampaignRecord } from "./campaign-record-write.js";

const record = { campaignId: "camp", id: "entry", title: "Map" };
const change = {
  targetType: "world_record", action: "world.record.update", event: "world.updated" as const,
  before: { title: "Old" }, after: { title: record.title }
};

describe("campaign record writes", () => {
  it("saves the audit before notifying listeners and keeps the audit separate from the event", () => {
    const state = emptyState();
    const save = vi.fn(() => {
      expect(state.auditLogs).toMatchObject([{
        campaignId: "camp", actorUserId: "gm", targetType: "world_record", targetId: record.id,
        action: "world.record.update", before: change.before, after: change.after
      }]);
    });
    const broadcast = vi.fn(() => { expect(save).toHaveBeenCalledOnce(); });
    saveCampaignRecord({ store: { state, save, replace: vi.fn() }, broadcast }, "gm", record, change);
    expect(broadcast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      campaignId: "camp", actorUserId: "gm", targetId: record.id, type: change.event, payload: record
    }));
  });

  it("does not announce changes when saving fails", () => {
    const store = { state: emptyState(), save() { throw new Error("disk full"); }, replace: vi.fn() };
    const broadcast = vi.fn();
    expect(() => saveCampaignRecord({ store, broadcast }, "gm", record, change)).toThrow("disk full");
    expect(broadcast).not.toHaveBeenCalled();
  });
});
