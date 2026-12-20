import type { CampaignMember } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { activeOfflineUser, prepareOfflineRemoval } from "./offline-sheet.js";
import { tableMount, tableStorageKey } from "./table-path.js";

const prefix = tableStorageKey("otte:personal-notes:1:");
const pointer = tableStorageKey("otte:offline-notebook:1");
export { pointer as offlineNotebookPointer };
export const sessionOnlyMarker = "session-only";

export function notebookKey({ campaignId, userId, id, createdAt, role }: CampaignMember) {
  return prefix + JSON.stringify([campaignId, userId, id, createdAt, role]);
}

export function canUseNotebook(seat: CampaignMemberInfo) {
  return seat.active && seat.userId === seat.user.id && seat.permissions.includes("campaign.read")
    && seat.permissions.includes("journal.read");
}

function notebookIdentity(key: string): { campaignId: string; userId: string } | undefined {
  if (tableMount || !key.startsWith(prefix)) return;
  let scope: unknown;
  try { scope = JSON.parse(key.slice(prefix.length)); } catch { return; }
  if (!Array.isArray(scope) || scope.length !== 5 || !scope.every(part => typeof part === "string" && part)
    || key !== prefix + JSON.stringify(scope)) return;
  return { campaignId: scope[0], userId: scope[1] };
}

/** Only a verified owner can open a notebook. A blocked read allows recovery
 * of unsaved text in an already open editor, never access to saved entries. */
export function offlineNotebookOwner(key: string, change?: StorageEvent): "active" | "revoked" | "unavailable" {
  const userId = notebookIdentity(key)?.userId;
  if (!userId) return "revoked";
  // Honor a sign-out or account switch even if reads fail or a later login has already completed.
  if (change && (change.key === null
    || (change.key === tableStorageKey("otte:userId") && change.newValue !== userId)
    || (change.key === tableStorageKey("otte:sessionTransport") && change.newValue !== "cookie"))) {
    try { if (change.storageArea === localStorage) return "revoked"; } catch { return "revoked"; }
  }
  try { return activeOfflineUser(userId) ? "active" : "revoked"; }
  catch { return "unavailable"; }
}

// Only an explicit choice in the live workspace can enable this shortcut.
// Never enumerate notebook keys or duplicate the writing in a second store.
export function readOfflineNotebook() {
  try {
    if (tableMount) return;
    const key = localStorage.getItem(pointer);
    if (!key || offlineNotebookOwner(key) !== "active") return;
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

export function prepareOfflineNotebookRemoval(userId: string | null) {
  return prepareOfflineRemoval(pointer, key => notebookIdentity(key)?.userId === userId);
}

export function reconcileOfflineNotebook(userId: string, campaigns: { id: string }[], selectedId?: string,
  members?: CampaignMemberInfo[], memberships?: CampaignMember[]) {
  const key = readOfflineNotebook();
  if (!key) return;
  const identity = notebookIdentity(key);
  if (identity?.userId !== userId) return;
  // Only the selected campaign has a full permissions projection. The session
  // still identifies role changes and replacement seats in other campaigns.
  const authorized = identity.campaignId === selectedId
    ? members?.some(seat => canUseNotebook(seat) && notebookKey(seat) === key)
    : !memberships || memberships.some(seat => notebookKey(seat) === key);
  if (!authorized || !campaigns.some(c => c.id === identity.campaignId)) {
    prepareOfflineRemoval(pointer, current => current === key)();
  }
}
