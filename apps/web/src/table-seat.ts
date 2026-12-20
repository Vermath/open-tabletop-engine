import type { CampaignMemberInfo, Snapshot } from "./api.js";

/** Avoid replaying a previous membership’s events after a role change or seat replacement. */
export function seatStorageScope(member: CampaignMemberInfo) {
  return [member.campaignId, member.userId, member.id, member.role, member.createdAt] as const;
}

/** Recheck the receiving snapshot. An HTTP response or socket update may
 * arrive after a campaign switch, account change or membership refresh. */
export function activeTableSeat(current: Snapshot, campaignId: string, userId: string, epoch?: number) {
  const scope = current.membershipScope;
  if (epoch !== undefined && scope?.sessionEpoch !== epoch) return;
  if (current.session?.user.id !== userId || (scope && (scope.campaignId !== campaignId || scope.userId !== userId))) return;
  return current.members.find((seat) => seat.active && seat.user.id === userId && seat.campaignId === campaignId &&
    (epoch === undefined || seat.userId === userId));
}
