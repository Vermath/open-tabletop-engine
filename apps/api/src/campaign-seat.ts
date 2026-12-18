import type { EngineState } from "@open-tabletop/core";
import { isRecord } from "./route-input.js";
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

/** Check a browser's seat before replay as well as before a new mutation. A
 * reviewed pre-upgrade retry may already have a receipt for this same body
 * without expectedSeat. No other field can change for that receipt to match. */
export function reviewedTablePost(state: EngineState, userId: string, path: string | undefined, body: unknown) {
  if ((path !== "/api/v1/chat/messages" && path !== "/api/v1/dice/roll") || !isRecord(body) || body.expectedSeat === undefined) return;
  const { expectedSeat, ...legacy } = body;
  if (!isRecord(expectedSeat) || typeof body.campaignId !== "string" || body.expectedUserId !== userId) return false;
  const member = activeCampaignSeat(state, body.campaignId, userId)?.member;
  if (!member || member.id !== expectedSeat.id || member.role !== expectedSeat.role || member.createdAt !== expectedSeat.createdAt) return false;
  return legacy;
}
