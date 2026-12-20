import { createEvent, type Actor, type EngineEvent } from "@open-tabletop/core";
import type { CampaignRouteDependencies } from "./campaign-route-types.js";
import { appendServerAuditLog, type ServerAuditLogInput } from "./server-audit.js";

interface RecordChange extends Pick<ServerAuditLogInput, "action" | "targetType" | "before"> {
  after: unknown;
  event: EngineEvent["type"];
  payload?: unknown;
  refreshFor?: (userId: string) => boolean;
}

/** Preserve the audit, save, broadcast order for a single record change. */
export function saveCampaignRecord(
  { store, broadcast }: Pick<CampaignRouteDependencies, "store" | "broadcast">,
  actorUserId: string,
  record: { campaignId: string; id: string },
  { event, payload = record, refreshFor, ...audit }: RecordChange
) {
  const { campaignId, id: targetId } = record;
  appendServerAuditLog(store, actorUserId, { ...audit, campaignId, targetId });
  store.save();
  const notification = createEvent({ campaignId, type: event, actorUserId, targetId, payload });
  if (refreshFor) broadcast(notification, { refreshFor });
  else broadcast(notification);
}

export function broadcastActorUpdated(broadcast: (event: EngineEvent) => void, actor: Actor): void {
  broadcast(createEvent({ campaignId: actor.campaignId, type: "actor.updated", targetId: actor.id, payload: actor }));
}
