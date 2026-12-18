import type { User } from "@open-tabletop/core";
import { useLayoutEffect } from "react";
import { readDevicePreference } from "./device-preference.js";
import { activeOfflineUser } from "./offline-sheet.js";
import { tableMount, tableStorageKey } from "./table-path.js";

export const sizes = {
  compact: "Compact (90%)",
  system: "System default (100%)",
  larger: "Larger (115%)",
  largest: "Largest (130%)",
} as const;
export type TextSize = keyof typeof sizes;
type Account = Pick<User, "id" | "createdAt">;

export function validTextSize(value: unknown): value is TextSize {
  return typeof value === "string" && Object.hasOwn(sizes, value);
}

export function textSizeKey(user: Account) {
  return tableStorageKey("otte:text-size:1:" + JSON.stringify([user.id, user.createdAt]));
}

// The offline identity already knows the user ID. Keep only the missing
// generation stamp, so both pages read the very same preference after a
// change or deletion. Never scan storage or copy a profile for offline use.
const generation = "otte:offline-text-generation:1";

export function indexOfflineTextSize(user: Account) {
  try {
    if (tableMount || !activeOfflineUser(user.id)) return;
    const size = readDevicePreference(textSizeKey(user), validTextSize);
    if (size && size !== "system") localStorage.setItem(generation, user.createdAt);
    else localStorage.removeItem(generation);
  } catch { /* The live setting still works if the browser refuses the hint. */ }
}

export function readOfflineTextSize(): TextSize {
  try {
    if (tableMount) return "system";
    const id = localStorage.getItem(tableStorageKey("otte:userId"));
    const createdAt = localStorage.getItem(generation);
    if (id && createdAt && activeOfflineUser(id)) {
      return readDevicePreference(textSizeKey({ id, createdAt }), validTextSize) ?? "system";
    }
  } catch { /* Use the browser default when storage is unavailable. */ }
  return "system";
}

export function useTextSize(size: TextSize) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (size === "system") delete root.dataset.textSize;
    else root.dataset.textSize = size;
    return () => { delete root.dataset.textSize; };
  }, [size]);
}
