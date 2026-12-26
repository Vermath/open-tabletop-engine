import type { CampaignWebhookDelivery, CampaignWebhookSubscription } from "@open-tabletop/core";
import { describe, expect, it } from "vitest";
import { createCampaignWebhookDelivery, pruneCampaignWebhookLedgers } from "./campaign-webhook-ledger.js";
import { MemoryStateStore } from "./store.js";

const timestamp = "2026-01-01T00:00:00.000Z";
function delivery(i: number, webhookId = "hook"): CampaignWebhookDelivery {
  return {
    id: `delivery_${i}`, campaignId: "campaign", webhookId, eventId: `event_${i}`, eventType: "campaign.updated",
    occurredAt: timestamp, attempt: 1, status: "delivered", createdAt: timestamp, updatedAt: timestamp,
  };
}

describe("webhook delivery retention", () => {
  it.each([500, 5_000])("retains order, queued deliveries and ancestors at the %i terminal limit", (limit) => {
    const store = new MemoryStateStore();
    const row = (i: number) => delivery(i, limit === 500 ? "hook" : `hook_${i % 11}`);
    const other = { ...delivery(-1, "other"), campaignId: "other" };
    const rows = Array.from({ length: limit - 1 }, (_, i) => row(i));
    const target = rows[0]!;
    store.state.campaignWebhookDeliveries = [other, ...rows];
    const original = store.state.campaignWebhookDeliveries;
    pruneCampaignWebhookLedgers(store, target);
    expect(store.state.campaignWebhookDeliveries).toBe(original);
    const tied = row(limit - 1);
    original.push(tied);
    pruneCampaignWebhookLedgers(store, target);
    expect(store.state.campaignWebhookDeliveries).toBe(original);
    // A new entry comes last in storage, first by time. Earlier ties win.
    const newest = { ...row(limit), createdAt: "2027-01-01T00:00:00.000Z" };
    original.push(newest);
    pruneCampaignWebhookLedgers(store, target);
    expect(store.state.campaignWebhookDeliveries.map((entry) => entry.id)).toEqual(
      [other, ...rows, newest].map((entry) => entry.id),
    );
    // With a queued retry, even the oldest parent precedes other terminal rows.
    const retry = { ...row(limit + 1), webhookId: tied.webhookId, status: "queued" as const, retryOfDeliveryId: tied.id };
    store.state.campaignWebhookDeliveries = [retry, other, ...rows, tied, newest];
    pruneCampaignWebhookLedgers(store, target);
    expect(store.state.campaignWebhookDeliveries.map((entry) => entry.id)).toEqual(
      [retry, other, ...rows.slice(0, -1), tied, newest].map((entry) => entry.id),
    );
  });

  it("advances the webhook clock and per-event attempt independently in an unsorted ledger", () => {
    const store = new MemoryStateStore();
    const prior = { ...delivery(0), attempt: 5 };
    const latest = { ...delivery(1), attempt: 8, createdAt: "2100-01-01T00:00:00.000Z" };
    store.state.campaignWebhookDeliveries = [
      latest, prior, { ...delivery(2), eventId: prior.eventId, attempt: 3 },
      { ...delivery(3, "other"), eventId: prior.eventId, attempt: 9, createdAt: "2110-01-01T00:00:00.000Z" },
    ];
    const webhook: CampaignWebhookSubscription = {
      id: prior.webhookId, campaignId: prior.campaignId, name: "fixture", url: "https://example.test",
      eventTypes: ["campaign.updated"], enabled: true, signingSecret: "", secretHint: "",
      createdByUserId: "gm", updatedByUserId: "gm", createdAt: timestamp, updatedAt: timestamp,
    };
    const created = createCampaignWebhookDelivery(store, webhook, {
      version: "1.0", eventId: prior.eventId, eventType: prior.eventType, occurredAt: timestamp, campaignId: prior.campaignId,
    });
    expect(created).toMatchObject({ attempt: 6, createdAt: "2100-01-01T00:00:00.001Z" });
  });
});
