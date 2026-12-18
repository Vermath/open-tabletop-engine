import { createEvent, type EngineEvent } from "@open-tabletop/core";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { appendServerAuditLog, type ServerAuditLogInput } from "./server-audit.js";

interface RecordChange extends Pick<ServerAuditLogInput, "action" | "targetType" | "before"> {
  after: unknown;
  event: EngineEvent["type"];
  payload?: unknown;
}

/** Preserve the audit, save, broadcast order for a single record change. */
export function saveCampaignRecord(
  { store, broadcast }: Pick<CampaignRouteDependencies, "store" | "broadcast">,
  actorUserId: string,
  record: { campaignId: string; id: string },
  { event, payload = record, ...audit }: RecordChange
) {
  const { campaignId, id: targetId } = record;
  appendServerAuditLog(store, actorUserId, { ...audit, campaignId, targetId });
  store.save();
  broadcast(createEvent({ campaignId, type: event, actorUserId, targetId, payload }));
}
