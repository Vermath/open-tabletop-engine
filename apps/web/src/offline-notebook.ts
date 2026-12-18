import type { CampaignMemberInfo } from "./api.js";
import { activeOfflineUser } from "./offline-sheet.js";
import { tableMount, tableStorageKey } from "./table-path.js";

const prefix = tableStorageKey("otte:personal-notes:1:");
const pointer = tableStorageKey("otte:offline-notebook:1");
export { pointer as offlineNotebookPointer };
export const sessionOnlyMarker = "session-only";

export function notebookKey({ campaignId, userId, id, createdAt, role }: CampaignMemberInfo) {
  return prefix + JSON.stringify([campaignId, userId, id, createdAt, role]);
}

export function canUseNotebook(seat: CampaignMemberInfo) {
  return seat.active && seat.userId === seat.user.id && seat.permissions.includes("campaign.read")
    && seat.permissions.includes("journal.read");
}

/** Identity guard for a draft that's already open. It cannot grant notebook access. */
export function activeNotebookOwner(key: string | null): key is string {
  try {
    if (tableMount || !key?.startsWith(prefix)) return false;
    const scope: unknown = JSON.parse(key.slice(prefix.length));
    return Array.isArray(scope) && scope.length === 5 && scope.every(part => typeof part === "string" && part)
      && key === prefix + JSON.stringify(scope) && activeOfflineUser(scope[1]);
  } catch { return false; }
}

// Only an explicit choice in the live workspace can enable this shortcut.
// Never enumerate notebook keys or duplicate the writing in a second store.
export function readOfflineNotebook() {
  try {
    if (tableMount) return;
    const key = localStorage.getItem(pointer);
    if (!activeNotebookOwner(key)) return;
    if (localStorage.getItem(key) !== sessionOnlyMarker) return key;
  } catch { /* The notebook stays private when browser storage is unavailable. */ }
}

export function allowOfflineNotebook(seat: CampaignMemberInfo) {
  try {
    if (tableMount || !canUseNotebook(seat) || !activeOfflineUser(seat.userId)) return false;
    const key = notebookKey(seat);
    if (localStorage.getItem(key) === sessionOnlyMarker) return false;
    localStorage.setItem(pointer, key);
    return readOfflineNotebook() === key;
  } catch { return false; }
}

/** Removing the offline shortcut never erases the player's notes. */
export function forgetOfflineNotebook(expected?: string) {
  try {
    if (expected && localStorage.getItem(pointer) !== expected) return true;
    localStorage.removeItem(pointer);
    return localStorage.getItem(pointer) === null;
  } catch { return false; }
}

export function reconcileOfflineNotebook(userId: string, campaigns: { id: string }[], selectedId?: string, members?: CampaignMemberInfo[]) {
  const key = readOfflineNotebook();
  if (!key) return;
  const [campaign, author] = JSON.parse(key.slice(prefix.length)) as string[];
  if (author !== userId || !campaigns.some(c => c.id === campaign)
    || (campaign === selectedId && !members?.some(seat => canUseNotebook(seat) && notebookKey(seat) === key))) {
    forgetOfflineNotebook(key);
  }
}
