import type { CampaignMemberInfo } from "./api.js";

export function rulesReviewSeat(member?: CampaignMemberInfo): member is CampaignMemberInfo {
  if (!member?.active || !(["campaign.read", "actor.read", "scene.read", "token.read", "dice.roll"] as const)
    .every(permission => member.permissions.includes(permission))) return false;
  if (member.role === "player") return true;
  return (member.role === "gm" || member.role === "owner") &&
    (["actor.readPrivate", "actor.update", "combat.manage", "chat.write", "chat.read", "scene.update", "token.reveal"] as const)
      .every(permission => member.permissions.includes(permission));
}
