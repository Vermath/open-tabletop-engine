import { withoutRunSteps, type CampaignSession } from "@open-tabletop/core";
import { canCampaign } from "./campaign-record-access.js";
import type { StateStore } from "./store.js";

/** Scene activation and combat management do not grant access to a GM's private steps. */
export function sessionForUser(store: StateStore, userId: string, session: CampaignSession): CampaignSession {
  return !session.runSteps || canCampaign(store, userId, session.campaignId, "campaign.update")
    ? session : withoutRunSteps(session);
}
