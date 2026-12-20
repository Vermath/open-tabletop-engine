import type { EngineState } from "@open-tabletop/core";
import { isDisabledUser } from "./user-profile.js";

/** Recheck the intended recipient, including while they're disconnected.
 * A campaign row may outlive workspace access. Role and action permission
 * checks belong to the caller. */
export function activeCampaignSeat(state: EngineState, campaignId: string, userId: string) {
  const member = state.members.find((row) => row.campaignId === campaignId && row.userId === userId);
  const campaign = state.campaigns.find((row) => row.id === campaignId);
  const user = state.users.find((row) => row.id === userId);
  if (!member || !campaign || !user || isDisabledUser(user)) return;
  const org = campaign.organizationId;
  if (org && !state.organizationMembers.some((row) => row.organizationId === org && row.userId === userId) &&
      !state.organizations.some((row) => row.id === org && row.ownerUserId === userId)) return;
  return { campaign, user, member };
}
