import type { CampaignMemberInfo } from "./api.js";
import type { StoredCharacterCreatorDraft } from "./character-creator-dialog.js";
import { type DraftStorage, localDraftKey, openDraftCopy } from "./local-draft-storage.js";
import { localDraftKeyForSeat } from "./table-seat.js";

export function characterDraftKey(member?: CampaignMemberInfo, planning = false, direct = false) {
  if (planning || direct) return member?.role === "player" && member.permissions.includes("actor.updateOwned") &&
    member.permissions.includes("actor.read") && member.permissions.includes("campaign.read")
    ? localDraftKeyForSeat(planning ? "character-plan" : "player-character", member) : undefined;
  return member?.permissions.includes("actor.create") && member.permissions.includes("campaign.read")
    ? localDraftKeyForSeat("character-creator", member) : undefined;
}

/** Previous releases scoped creator drafts to a user and campaign. Only offer an
 * explicit move if the draft is newer than this membership and its permissions. */
export function characterDraftStore(member?: CampaignMemberInfo, storage?: DraftStorage, planning = false, direct = false) {
  const key = characterDraftKey(member, planning, direct);
  const device = openDraftCopy<StoredCharacterCreatorDraft>(key, storage);
  const previous = !planning && !direct && member && key && device.initial.status === "missing"
    ? openDraftCopy<StoredCharacterCreatorDraft>(localDraftKey("character-creator", member.campaignId, member.userId), storage)
    : undefined;
  const savedAt = previous?.initial.status === "ready" ? Date.parse(previous.initial.savedAt) : NaN;
  const legacy = member && savedAt >= Date.parse(member.createdAt) && savedAt >= Date.parse(member.updatedAt) ? previous : undefined;
  return {
    initial: (legacy ?? device).initial,
    legacy: !!legacy,
    discard: () => (legacy ?? device).change() === "idle",
    resume(validated: StoredCharacterCreatorDraft) {
      if (!legacy) return device.unchanged();
      if (!legacy.unchanged() || device.change(validated) !== "saved") return false;
      // The new copy is readable before the previous key is removed.
      if (legacy.change() === "idle") return true;
      // A different tab may have edited the old key during the move. Roll
      // back only our exact write. A newer copy at either key must survive.
      device.change();
      return false;
    },
    // Submissions use the current seat key, even after resuming a legacy draft.
    clearSubmitted: () => device.change() === "idle",
    change: device.change,
  };
}
export type CharacterDraftStore = ReturnType<typeof characterDraftStore>;
