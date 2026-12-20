import type { CampaignMemberInfo } from "./api.js";
import { deskKey } from "./audio-cues.js";
import { palettePinKey } from "./command-palette.js";
import { personalMacroKey } from "./dice-macro-state.js";
import { hotbarPagePrefix, hotbarPages, hotbarSize, hotbarStoragePrefix } from "./personal-hotbar-state.js";
import { notebookKey, offlineNotebookPointer, sessionOnlyMarker } from "./offline-notebook.js";
import { tableStorageKey } from "./table-path.js";
import { seatStorageScope } from "./table-seat.js";
import { catchUpKey } from "./table-catch-up-position.js";

export const deviceCategories = {
  notebook: "My notes",
  drafts: "Unsent drafts",
  settings: "View and play settings",
  views: "Named map views",
  shortcuts: "Hotbar and pinned tools",
  macros: "Personal macros",
  audio: "Audio cues and listening settings",
};
export type DeviceCategory = keyof typeof deviceCategories;
type DeviceCopy = { key: string; content: string };
export type DeviceGroup = { category: DeviceCategory; size: number; copies: DeviceCopy[] };
type DeviceStorage = Pick<Storage, "length" | "key" | "getItem" | "removeItem">;

/** Match known namespaces only. Never enumerate values for another user, campaign or published table. */
function categories(seat: CampaignMemberInfo, apiBase: string) {
  const { userId, campaignId } = seat;
  const keys = new Map<string, DeviceCategory>();
  keys.set(notebookKey(seat), "notebook");
  keys.set(catchUpKey(seat), "settings");
  keys.set(personalMacroKey(apiBase, campaignId, userId), "macros");
  keys.set(tableStorageKey(palettePinKey(campaignId, userId)), "shortcuts");
  const hotbar = hotbarStoragePrefix(apiBase, userId, campaignId);
  for (const page of hotbarPages) {
    const prefix = hotbarPagePrefix(hotbar, page);
    for (let i = 0; i < hotbarSize; i++) keys.set(prefix + i, "shortcuts");
  }
  const audio = deskKey(campaignId, userId);
  keys.set(audio + ":listen", "audio");
  keys.set(audio + ":desk", "audio");
  const views = tableStorageKey("otte:views:" + JSON.stringify([apiBase, userId, campaignId]).slice(0, -1) + ",");
  const mount = tableStorageKey("otte:");
  const scope = seatStorageScope(seat).map(encodeURIComponent).join(":");
  const legacy = [campaignId, userId].map(encodeURIComponent).join(":");
  return (key: string): DeviceCategory | undefined => {
    const known = keys.get(key);
    if (known) return known;
    if (key.startsWith(views)) return "views";
    if (!key.startsWith(mount)) return;
    const match = /^(draft|preference):([a-zA-Z0-9_-]+):v1:(.+)$/.exec(key.slice(mount.length));
    if (!match) return;
    const [, family, kind, identity] = match;
    // Prior journal, handout and character drafts used account scope without the seat suffix.
    if (family === "draft" && identity) {
      if (identity === legacy && (kind === "character-creator" || kind === "journal-create")) return "drafts";
      if ((kind === "journal-edit" || kind === "handout") && identity.startsWith(legacy + ":") && identity.split(":").length === 3) return "drafts";
    }
    if (identity !== scope && !identity?.startsWith(scope + ":")) return;
    if (family === "preference" && (kind === "call-push" || kind === "call-mix")) return "audio";
    if (family === "preference" || kind === "dice") return "settings";
    return "drafts";
  };
}

export function readDeviceGroups(seat: CampaignMemberInfo, apiBase: string, storage: DeviceStorage = localStorage): DeviceGroup[] {
  if (!seat.active || seat.userId !== seat.user.id || !seatStorageScope(seat).every(Boolean)) return [];
  const identify = categories(seat, apiBase);
  const byCategory = new Map<DeviceCategory, DeviceCopy[]>();
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key) continue;
    const category = identify(key);
    if (!category) continue;
    const content = storage.getItem(key);
    if (content === null || (category === "notebook" && content === sessionOnlyMarker)) continue;
    const group = byCategory.get(category) ?? [];
    group.push({ key, content });
    byCategory.set(category, group);
  }
  return (Object.keys(deviceCategories) as DeviceCategory[]).flatMap((category) => {
    const copies = byCategory.get(category);
    if (!copies) return [];
    const size = copies.reduce((sum, row) => sum + new Blob([row.content]).size, 0);
    return [{ category, size, copies }];
  });
}

/** Newly created copies matter too: do not claim the whole category was
 * removed if another tab added a draft while the confirmation was open. */
export function reviewedDeviceGroup(groups: DeviceGroup[], reviewed: DeviceGroup) {
  const current = groups.find(group => group.category === reviewed.category);
  const saved = new Map(current?.copies.map(copy => [copy.key, copy.content]));
  if (!current || saved.size !== reviewed.copies.length || reviewed.copies.some(copy => saved.get(copy.key) !== copy.content)) {
    throw new Error("The saved data changed. Review the current copy before clearing it.");
  }
  return current;
}

/** Check every key before the first delete. A stale review must not erase another editor's new work. */
export function clearDeviceGroup(group: DeviceGroup, storage: DeviceStorage = localStorage, removed?: (key: string) => void) {
  function verify(row: DeviceCopy) {
    if (storage.getItem(row.key) !== row.content) throw new Error("The saved data changed. Review the current copy before clearing it.");
  }
  group.copies.forEach(verify);
  for (const row of group.copies) {
    verify(row);
    if (group.category === "notebook" && storage.getItem(offlineNotebookPointer) === row.key) {
      storage.removeItem(offlineNotebookPointer);
      if (storage.getItem(offlineNotebookPointer) === row.key) throw new Error("The browser did not clear the offline shortcut.");
    }
    storage.removeItem(row.key);
    if (storage.getItem(row.key) !== null) throw new Error("The browser did not clear all of the reviewed data.");
    removed?.(row.key);
  }
}
