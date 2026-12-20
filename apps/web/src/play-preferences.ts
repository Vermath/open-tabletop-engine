import type { User, UserPreferences } from "@open-tabletop/core";
import { useMemo, useSyncExternalStore } from "react";
import { readDevicePreference, writeDevicePreference } from "./device-preference.js";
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

// The sync decision controls what we may send. Unlike a view preference, an
// opt-out must take effect in other tabs, even before their storage event.
export function playPreferenceStore(key?: string) {
  let value = readDevicePreference(key, validDeviceProfile);
  let stored = JSON.stringify(value);
  let externalVersion = 0;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(listener => listener());
  function current() {
    const saved = readDevicePreference(key, validDeviceProfile);
    const encoded = JSON.stringify(saved);
    if (stored !== encoded) {
      stored = encoded;
      value = saved;
      externalVersion++;
      notify();
    }
    return value;
  }
  function onStorage(event: StorageEvent) {
    if (event.key === key || event.key === null) current();
  }
  return {
    current, get: () => value, version: () => externalVersion,
    set(next: DeviceProfile) {
      value = next;
      const saved = validDeviceProfile(next) && writeDevicePreference(key, next);
      // When storage is blocked, keep this tab's choices in memory.
      if (saved) stored = JSON.stringify(next);
      notify();
      return saved;
    },
    subscribe(listener: () => void) {
      if (key && !listeners.size) window.addEventListener("storage", onStorage);
      listeners.add(listener);
      current();
      return () => {
        listeners.delete(listener);
        if (key && !listeners.size) window.removeEventListener("storage", onStorage);
      };
    }
  };
}

export function usePlayPreferences(user?: User) {
  const key = user && playPreferencesKey(user);
  const store = useMemo(() => playPreferenceStore(key), [key]);
  const choice = useSyncExternalStore(store.subscribe, store.get, store.get);
  const version = store.version();
  function apply(target: User) {
    const latest = store.get();
    return latest && !latest.sync && user?.id === target.id ? { ...target, preferences: latest.preferences } : target;
  }
  return { apply, current: store.current, set: store.set, sync: choice?.sync ?? false, changedElsewhere: () => store.version() !== version };
}
