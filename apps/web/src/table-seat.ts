import type { Snapshot } from "./api.js";

/** Recheck the receiving snapshot. An HTTP response or socket update may
 * arrive after a campaign switch, account change or membership refresh. */
export function activeTableSeat(current: Snapshot, campaignId: string, userId: string) {
  const scope = current.membershipScope;
  if (current.session?.user.id !== userId || (scope && (scope.campaignId !== campaignId || scope.userId !== userId))) return;
  return current.members.find((seat) => seat.active && seat.user.id === userId && seat.campaignId === campaignId);
}
