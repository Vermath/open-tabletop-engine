import type { CampaignMemberInfo, Snapshot } from "./api.js";

/** Both the live launcher and tool finder must see the same requests. */
export function partyRollsForSeat(
  snapshot: Pick<Snapshot, "partyRollRequests" | "actors">,
  member: CampaignMemberInfo,
  canManage: boolean,
  canRoll: boolean
) {
  const { campaignId, userId, role } = member;
  const requests = (snapshot.partyRollRequests ?? []).filter((entry) => entry.campaignId === campaignId);
  if (canManage) return requests;
  if (role !== "player" || !canRoll || !requests.length) return [];
  const owned = new Set(snapshot.actors.filter((actor) =>
    actor.campaignId === campaignId && actor.type === "character" && actor.ownerUserId === userId
  ).map((actor) => actor.id));
  return requests.flatMap((entry) => {
    const recipients = entry.recipients.filter((row) => row.userId === userId && owned.has(row.actorId));
    return recipients.length ? [{ ...entry, recipients, challenge: entry.challenge?.audience === "recipients" ? entry.challenge : undefined }] : [];
  });
}
