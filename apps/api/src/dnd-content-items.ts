import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { createTimestamped, type Campaign, type Item } from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { StateStore } from "./store.js";
import type { AuthenticatedCampaignRoutes } from "./campaign-route-types.js";

export function requireContentEditor(
  { store, requireCampaignPermission, requireUser }: AuthenticatedCampaignRoutes,
  request: Pick<FastifyRequest<{ Params: { campaignId: string } }>, "headers" | "params">,
  reply: FastifyReply,
) {
  const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
  return allowed === true ? requireUser(store, reply, request.headers) : allowed;
}

/** A new content item and its campaign revision advance together. */
export function createContentItem(store: StateStore, campaign: Campaign, { type, name, data }: Pick<Item, "type" | "name" | "data">): Item {
  const changedAt = nextRevisionTimestamp(campaign.updatedAt);
  const item = createTimestamped("itm", { campaignId: campaign.id, systemId: DND_5E_SRD_SYSTEM_ID, type, name, data });
  item.updatedAt = changedAt;
  campaign.updatedAt = changedAt;
  store.state.items.push(item);
  return item;
}
