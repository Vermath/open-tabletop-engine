import { sortTimestampsDesc } from "./operation-summary.js";
import { createId, nowIso, type CampaignWebhookDelivery, type CampaignWebhookEnvelopeV1, type CampaignWebhookSubscription } from "@open-tabletop/core";
import type { StateStore } from "./store.js";

export const CAMPAIGN_WEBHOOK_QUEUE_MAX_PENDING_DELIVERIES = 512;
export const CAMPAIGN_WEBHOOK_SUBSCRIPTION_LIMIT_PER_CAMPAIGN = 25;
export const CAMPAIGN_WEBHOOK_ROTATION_IDEMPOTENCY_RETENTION = 32;
const CAMPAIGN_WEBHOOK_DELIVERY_RETENTION_PER_WEBHOOK = 500;
const CAMPAIGN_WEBHOOK_DELIVERY_RETENTION_PER_CAMPAIGN = 5_000;

function nextRevisionTimestamp(current: string): string {
  const now = Date.now();
  const currentTime = Date.parse(current);
  return new Date(Number.isFinite(currentTime) && currentTime >= now ? currentTime + 1 : now).toISOString();
}

export function createCampaignWebhookDelivery(
  store: StateStore,
  webhook: CampaignWebhookSubscription,
  envelope: CampaignWebhookEnvelopeV1,
  options: { retryOfDeliveryId?: string; initiatedByUserId?: string } = {},
): CampaignWebhookDelivery {
  let latestCreatedAt: string | undefined;
  let latestAttempt = 0;
  for (const row of store.state.campaignWebhookDeliveries) {
    if (row.webhookId !== webhook.id) continue;
    if (row.eventId === envelope.eventId) latestAttempt = Math.max(latestAttempt, row.attempt);
    if (latestCreatedAt === undefined || row.createdAt > latestCreatedAt) latestCreatedAt = row.createdAt;
  }
  const createdAt = latestCreatedAt ? nextRevisionTimestamp(latestCreatedAt) : nowIso();
  const delivery: CampaignWebhookDelivery = {
    id: createId("whdel"),
    campaignId: webhook.campaignId,
    webhookId: webhook.id,
    eventId: envelope.eventId,
    eventType: envelope.eventType,
    occurredAt: envelope.occurredAt,
    resourceType: envelope.resource?.type,
    resourceId: envelope.resource?.id,
    attempt: latestAttempt + 1,
    status: "queued",
    retryOfDeliveryId: options.retryOfDeliveryId,
    initiatedByUserId: options.initiatedByUserId,
    createdAt,
    updatedAt: createdAt,
  };
  store.state.campaignWebhookDeliveries.push(delivery);
  pruneCampaignWebhookLedgers(store, delivery);
  return delivery;
}

function retainedCampaignWebhookDeliveryIds(deliveries: CampaignWebhookDelivery[], limit: number): Set<string> {
  // Callers pass only an over-limit, filtered copy. Never reorder the stored ledger.
  const ordered = deliveries.sort(sortTimestampsDesc);
  const byId = new Map(ordered.map((delivery) => [delivery.id, delivery]));
  const queued = ordered.filter((delivery) => delivery.status === "queued");
  const keep = new Set(queued.map((delivery) => delivery.id));
  let terminalCount = 0;
  const keepTerminalChain = (delivery: CampaignWebhookDelivery | undefined) => {
    let candidate = delivery;
    while (candidate) {
      if (candidate.status === "queued") keep.add(candidate.id);
      else if (!keep.has(candidate.id)) {
        if (terminalCount >= limit) return;
        keep.add(candidate.id);
        terminalCount += 1;
      }
      candidate = candidate.retryOfDeliveryId ? byId.get(candidate.retryOfDeliveryId) : undefined;
    }
  };
  for (const delivery of queued) keepTerminalChain(delivery);
  for (const delivery of ordered) {
    if (terminalCount >= limit) break;
    keepTerminalChain(delivery);
  }
  return keep;
}

export function pruneCampaignWebhookDeliveryLedger(store: StateStore, webhookId: string): void {
  const deliveries = store.state.campaignWebhookDeliveries
    .filter((candidate) => candidate.webhookId === webhookId);
  if (deliveries.length <= CAMPAIGN_WEBHOOK_DELIVERY_RETENTION_PER_WEBHOOK) return;
  const keep = retainedCampaignWebhookDeliveryIds(deliveries, CAMPAIGN_WEBHOOK_DELIVERY_RETENTION_PER_WEBHOOK);
  store.state.campaignWebhookDeliveries = store.state.campaignWebhookDeliveries.filter((candidate) => candidate.webhookId !== webhookId || keep.has(candidate.id));
}

export function pruneCampaignWebhookCampaignLedger(store: StateStore, campaignId: string): void {
  const deliveries = store.state.campaignWebhookDeliveries
    .filter((candidate) => candidate.campaignId === campaignId);
  if (deliveries.length <= CAMPAIGN_WEBHOOK_DELIVERY_RETENTION_PER_CAMPAIGN) return;
  const keep = retainedCampaignWebhookDeliveryIds(deliveries, CAMPAIGN_WEBHOOK_DELIVERY_RETENTION_PER_CAMPAIGN);
  store.state.campaignWebhookDeliveries = store.state.campaignWebhookDeliveries.filter((candidate) => candidate.campaignId !== campaignId || keep.has(candidate.id));
}

export function pruneCampaignWebhookLedgers(store: StateStore, delivery: Pick<CampaignWebhookDelivery, "webhookId" | "campaignId">): void {
  const rows = store.state.campaignWebhookDeliveries;
  if (rows.length <= CAMPAIGN_WEBHOOK_DELIVERY_RETENTION_PER_WEBHOOK) return;
  let webhookCount = 0;
  let campaignCount = 0;
  for (const row of rows) {
    if (row.webhookId === delivery.webhookId) webhookCount++;
    if (row.campaignId === delivery.campaignId) campaignCount++;
  }
  if (webhookCount > CAMPAIGN_WEBHOOK_DELIVERY_RETENTION_PER_WEBHOOK) {
    pruneCampaignWebhookDeliveryLedger(store, delivery.webhookId);
  }
  // Campaign pruning must use the ledger left by webhook pruning.
  if (campaignCount > CAMPAIGN_WEBHOOK_DELIVERY_RETENTION_PER_CAMPAIGN) {
    pruneCampaignWebhookCampaignLedger(store, delivery.campaignId);
  }
}
