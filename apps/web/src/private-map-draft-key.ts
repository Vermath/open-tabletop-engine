import type { Scene } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";

export function canPreparePrivateMap(scene: Scene, seat?: CampaignMemberInfo): seat is CampaignMemberInfo {
  return !!seat?.active && seat.user.id === seat.userId && seat.campaignId === scene.campaignId &&
    (seat.role === "owner" || seat.role === "gm") && seat.permissions.includes("scene.read") &&
    seat.permissions.includes("scene.update") && seat.permissions.includes("campaign.update") && seat.permissions.includes("token.reveal");
}

/** A new grant of the same role must not recover an earlier GM's private
 * editing state. Scene revisions are checked on resume, separately. */
export function privateMapDraftKey(kind: string, scene: Scene, seat?: CampaignMemberInfo) {
  if (!canPreparePrivateMap(scene, seat) || !seat.updatedAt || !scene.id || !scene.createdAt) return;
  return localDraftKeyForSeat(kind, seat, seat.updatedAt, scene.id, scene.createdAt);
}
