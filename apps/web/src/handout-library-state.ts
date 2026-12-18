import type { Actor, Handout, MapAsset } from "@open-tabletop/core";
import type { CampaignMemberInfo, Snapshot } from "./api.js";
import { activeTableSeat } from "./table-seat.js";

export type HandoutLibraryItem = Handout & Required<Pick<Handout, "visibleToUserIds" | "visibleToActorIds" | "tags" | "readByUserIds">>;
export type HandoutLibraryUpdate = (current: HandoutLibraryItem[]) => HandoutLibraryItem[];

function hasLibraryAccess(seat: CampaignMemberInfo) {
  return seat.active && seat.userId === seat.user.id && seat.permissions.includes("handout.read") && seat.permissions.includes("campaign.read");
}

function inAudience(item: HandoutLibraryItem, seat: CampaignMemberInfo, actors: Actor[]) {
  if (item.campaignId !== seat.campaignId) return false;
  if (item.visibility === "public") return true;
  if (item.visibility === "specific_players") return item.visibleToUserIds.includes(seat.userId);
  return item.visibility === "specific_characters" && actors.some((actor) =>
    actor.campaignId === seat.campaignId && actor.ownerUserId === seat.userId && item.visibleToActorIds.includes(actor.id));
}

/** The library can outlive a character assignment or a permission refresh by one render. */
export function handoutsForSeat(snapshot: Pick<Snapshot, "actors" | "handouts">, seat?: CampaignMemberInfo) {
  if (!seat || !hasLibraryAccess(seat)) return [];
  const secrets = seat.permissions.includes("handout.readSecret");
  return snapshot.handouts?.filter((item) => secrets ? item.campaignId === seat.campaignId : inAudience(item, seat, snapshot.actors)) ?? [];
}

/** A late read receipt must never repopulate another account's library. */
export function updateHandoutsForSeat(current: Snapshot, seat: CampaignMemberInfo | undefined, epoch: number, update: HandoutLibraryUpdate) {
  if (!seat || !current.handouts) return current;
  const member = activeTableSeat(current, seat.campaignId, seat.userId, epoch);
  if (!member || member.id !== seat.id || member.role !== seat.role || member.createdAt !== seat.createdAt || !hasLibraryAccess(member)) return current;
  const handouts = update(current.handouts);
  if (handouts === current.handouts || handouts.some((item) => item.campaignId !== member.campaignId)) return current;
  return { ...current, handouts };
}

function sameRevision(a: HandoutLibraryItem, b: HandoutLibraryItem) {
  return a.campaignId === b.campaignId && a.id === b.id && a.updatedAt === b.updatedAt;
}

function combinedReaders(item: HandoutLibraryItem, receipt: HandoutLibraryItem) {
  return [...new Set([...item.readByUserIds, ...receipt.readByUserIds])];
}

export function upsertHandoutItem(items: HandoutLibraryItem[], updated: HandoutLibraryItem, prependNew = false) {
  const index = items.findIndex((item) => item.id === updated.id && item.campaignId === updated.campaignId);
  const existing = items[index];
  // PATCH may finish after a socket removal. Only a create can add a row.
  if (!existing) return prependNew ? [updated, ...items] : items;
  if (existing.updatedAt > updated.updatedAt) return items;
  const next = items.slice();
  next[index] = sameRevision(existing, updated)
    ? { ...updated, readByUserIds: combinedReaders(existing, updated) }
    : updated;
  return next;
}

export function mergeHandoutReadReceipt(items: HandoutLibraryItem[], receipt: HandoutLibraryItem) {
  return items.map((item) => sameRevision(item, receipt) ? { ...item, readByUserIds: combinedReaders(item, receipt) } : item);
}

/** A change to access, assets or linked content needs the full seat projection. */
export function handoutEventUpdate(items: HandoutLibraryItem[], type: string, payload: unknown): HandoutLibraryUpdate | undefined {
  if (type !== "handout.updated" || !payload || typeof payload !== "object") return;
  const entry = payload as HandoutLibraryItem;
  const prior = items.find((item) => item.id === entry.id && item.campaignId === entry.campaignId);
  if (!prior || typeof entry.updatedAt !== "string" || typeof entry.title !== "string" || typeof entry.body !== "string"
    || entry.visibility !== prior.visibility || !Array.isArray(entry.tags) || !Array.isArray(entry.readByUserIds)
    || !Array.isArray(entry.visibleToActorIds) || !Array.isArray(entry.visibleToUserIds) || !Array.isArray(entry.assetIds)
    || entry.assetIds.length !== prior.assetIds.length || entry.assetIds.some((asset, i) => asset !== prior.assetIds[i])) return;
  return (current) => upsertHandoutItem(current, entry);
}

export function handoutAudience(item: HandoutLibraryItem, members: CampaignMemberInfo[], actors: Actor[]) {
  const players = members.filter((member) => member.role === "player" && hasLibraryAccess(member) && inAudience(item, member, actors));
  return { count: players.length, opened: players.filter((member) => item.readByUserIds.includes(member.userId)) };
}

/** Mirror the upload and media requirements for the saved presentation preview. */
export function handoutPresentationImages(item: HandoutLibraryItem, assets: MapAsset[], now = Date.now()) {
  return assets.filter((asset) => asset.campaignId === item.campaignId && item.assetIds.includes(asset.id)
    && asset.storage && /^image\/(png|jpeg|gif|webp|avif)$/i.test(asset.mimeType)
    && asset.lifecycle?.status !== "deleted" && (!asset.lifecycle?.expiresAt || Date.parse(asset.lifecycle.expiresAt) > now));
}
