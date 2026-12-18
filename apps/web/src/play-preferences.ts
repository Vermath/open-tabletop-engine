import type { User, UserPreferences } from "@open-tabletop/core";
import { useMemo, useSyncExternalStore } from "react";
import { devicePreference } from "./device-preference.js";
import { tableStorageKey } from "./table-path.js";
import { isUiTheme } from "./ui-theme.js";

type DeviceProfile = { sync: true } | { sync: false; preferences: UserPreferences };

/** Appearance and input settings are personal across campaigns on this table. Never store the profile. */
export function playPreferencesKey(user: Pick<User, "id" | "createdAt">) {
  return tableStorageKey("otte:play-preferences:1:" + JSON.stringify([user.id, user.createdAt]));
}

export function validDeviceProfile(value: unknown): value is DeviceProfile {
  if (!value || typeof value !== "object") return false;
  const choice = value as DeviceProfile;
  if (choice.sync === true) return Object.keys(choice).length === 1;
  if (choice.sync !== false || !choice.preferences || Object.keys(choice).length !== 2) return false;
  const { theme, dice3dEnabled, chatNotifications, reducedMotion, interfaceSounds } = choice.preferences;
  return isUiTheme(theme) && typeof dice3dEnabled === "boolean" && typeof reducedMotion === "boolean"
    && ["all", "mentions", "none"].includes(chatNotifications)
    && (interfaceSounds === undefined || (typeof interfaceSounds?.enabled === "boolean" && Number.isFinite(interfaceSounds.volume)
      && interfaceSounds.volume >= 0 && interfaceSounds.volume <= 1 && Object.keys(interfaceSounds).length === 2))
    && Object.keys(choice.preferences).every((key) => ["theme", "dice3dEnabled", "reducedMotion", "chatNotifications", "interfaceSounds"].includes(key));
}

export function usePlayPreferences(user?: User) {
  const key = user && playPreferencesKey(user);
  const store = useMemo(() => devicePreference<DeviceProfile | undefined>(key, undefined, validDeviceProfile), [key]);
  const choice = useSyncExternalStore(store.subscribe, store.get, store.get);
  function apply(target: User) {
    const latest = store.get();
    return latest && !latest.sync && user?.id === target.id ? { ...target, preferences: latest.preferences } : target;
  }
  return { apply, current: store.get, set: store.set, sync: choice?.sync ?? false };
}
