import {
  type CampaignWebhookDelivery, type CampaignWebhookEnvelopeV1, type CampaignWebhookSubscription, nowIso,
} from "@open-tabletop/core";
import { pruneCampaignWebhookCampaignLedger, pruneCampaignWebhookDeliveryLedger } from "./campaign-webhook-ledger.js";
import { campaignWebhookSignedRequest, type CampaignWebhookTransport, type CampaignWebhookTransportResult } from "./campaign-webhooks.js";
import type { StateStore } from "./store.js";

export function recoverInterruptedCampaignWebhookDeliveries(store: StateStore): number {
  const queued = store.state.campaignWebhookDeliveries.filter((delivery) => delivery.status === "queued");
  for (const delivery of queued) failCampaignWebhookDelivery(delivery, { errorCode: "interrupted" });
  for (const webhookId of new Set(queued.map((delivery) => delivery.webhookId))) {
    pruneCampaignWebhookDeliveryLedger(store, webhookId);
  }
  for (const campaignId of new Set(queued.map((delivery) => delivery.campaignId))) {
    pruneCampaignWebhookCampaignLedger(store, campaignId);
  }
  return queued.length;
}

interface CampaignWebhookSendOutcome {
  result: CampaignWebhookTransportResult;
  durationMs: number;
}

export function currentQueuedCampaignWebhookDelivery(
  store: StateStore,
  revision: Pick<CampaignWebhookDelivery, "id" | "campaignId" | "webhookId" | "updatedAt">,
): CampaignWebhookDelivery | undefined {
  return store.state.campaignWebhookDeliveries.find((delivery) =>
    delivery.id === revision.id
    && delivery.campaignId === revision.campaignId
    && delivery.webhookId === revision.webhookId
    && delivery.status === "queued"
    && delivery.updatedAt === revision.updatedAt
  );
}

export async function sendCampaignWebhook(transport: CampaignWebhookTransport, webhook: CampaignWebhookSubscription, envelope: CampaignWebhookEnvelopeV1): Promise<CampaignWebhookSendOutcome> {
  const startedAt = Date.now();
  const request = campaignWebhookSignedRequest(envelope, webhook.signingSecret);
  let result: CampaignWebhookTransportResult;
  try {
    result = await transport.send({ url: webhook.url, ...request });
  } catch {
    result = { ok: false, errorCode: "network_error" };
  }
  const durationMs = Math.max(0, Date.now() - startedAt);
  return { result, durationMs };
}

export function completeCampaignWebhookDelivery(delivery: CampaignWebhookDelivery, outcome: CampaignWebhookSendOutcome): CampaignWebhookDelivery {
  if (!outcome.result.ok) return failCampaignWebhookDelivery(delivery, outcome.result, outcome.durationMs);
  const deliveredAt = nowIso();
  Object.assign(delivery, { status: "delivered" as const, responseStatus: outcome.result.responseStatus, responseBytes: outcome.result.responseBytes, durationMs: outcome.durationMs, deliveredAt, failedAt: undefined, errorCode: undefined, updatedAt: deliveredAt });
  return delivery;
}

export function failCampaignWebhookDelivery(delivery: CampaignWebhookDelivery, result: { responseStatus?: number; responseBytes?: number; errorCode?: string }, durationMs = 0): CampaignWebhookDelivery {
  const failedAt = nowIso();
  Object.assign(delivery, { status: "failed" as const, responseStatus: result.responseStatus, responseBytes: result.responseBytes, durationMs, failedAt, deliveredAt: undefined, errorCode: result.errorCode ?? "network_error", updatedAt: failedAt });
  return delivery;
}
