import type { JournalEntry } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { canReadJournalEntry, journalPayloadForUser, visibleCampaignJournals } from "./campaign-record-access.js";
import { MemoryStateStore } from "./store.js";

it("matches individual journal reads for each audience, including hidden parents and cross-campaign links", () => {
  const store = new MemoryStateStore();
  const gm = "usr_demo_gm", player = "usr_demo_player", campaignId = "camp_demo";
  const entry = (id: string, options: Partial<JournalEntry> = {}): JournalEntry => ({
    campaignId, id, title: id, body: "Notes", visibility: "public", visibleToUserIds: [], visibleToActorIds: [], tags: [],
    createdBy: gm, updatedBy: gm, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", ...options,
  });
  const hidden = entry("hidden", { visibility: "gm_only" });
  store.state.journals = [
    entry("hidden", { campaignId: "other" }), hidden, entry("elsewhere", { campaignId: "other" }),
    entry("first", { parentId: "hidden", canonReviewNote: "For GM only", links: ["hidden", "public", "missing", "elsewhere"].map(
      targetId => ({ id: "link-" + targetId, targetType: "journal", targetId }),
    ) }),
    entry("public", { parentId: "missing" }), entry("child", { parentId: "elsewhere" }),
  ];
  for (const user of [gm, player]) {
    const expected = store.state.journals
      .filter(row => row.campaignId === campaignId && canReadJournalEntry(store, user, row))
      .map(row => journalPayloadForUser(store, user, row));
    const actual = visibleCampaignJournals(store, user, campaignId);
    expect(actual).toEqual(expected);
    const first = actual.find(row => row.id === "first")!;
    expect(first.links?.map(link => link.targetId)).toEqual(user === gm ? ["hidden", "public"] : ["public"]);
    expect(first.parentId).toBe(user === gm ? "hidden" : undefined);
  }
  hidden.visibility = "public";
  expect(visibleCampaignJournals(store, player, campaignId).find(row => row.id === "first")?.parentId).toBe("hidden");
});
