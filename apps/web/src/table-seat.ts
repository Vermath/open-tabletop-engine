import type { CampaignMember } from "@open-tabletop/core";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { devicePreferenceKey } from "./device-preference.js";
import { localDraftKey } from "./local-draft-storage.js";

/** A reassigned role or newly issued seat must not inherit previous drafts. */
export function seatStorageScope(member: CampaignMember) {
  return [member.campaignId, member.userId, member.id, member.role, member.createdAt] as const;
}

/** Call with a verified seat and only after the tool's own permission checks. */
function scopedKey(makeKey: typeof devicePreferenceKey) {
  return (kind: string, member?: CampaignMemberInfo, ...scope: string[]) => {
    if (!member?.active || member.userId !== member.user.id) return;
    const seat = seatStorageScope(member);
    if (seat.every(Boolean)) return makeKey(kind, ...seat, ...scope);
  };
}

export const localDraftKeyForSeat = scopedKey(localDraftKey);
export const devicePreferenceKeyForSeat = scopedKey(devicePreferenceKey);

/** Recheck the receiving snapshot. An HTTP response or socket update may
 * arrive after a campaign switch, account change or membership refresh. */
export function activeTableSeat(current: Snapshot, campaignId: string, userId: string, epoch?: number) {
  const scope = current.membershipScope;
  if (epoch !== undefined && scope?.sessionEpoch !== epoch) return;
  if (current.session?.user.id !== userId || (scope && (scope.campaignId !== campaignId || scope.userId !== userId))) return;
  return current.members.find((seat) => seat.active && seat.user.id === userId && seat.campaignId === campaignId &&
    (epoch === undefined || seat.userId === userId));
}
