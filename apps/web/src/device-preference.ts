import { useState, useSyncExternalStore, type SetStateAction } from "react";
import { tableStorageKey } from "./table-path.js";

export function devicePreferenceKey(kind: string, campaignId: string, userId: string, ...scope: string[]) {
  const parts = [campaignId, userId, ...scope].map(encodeURIComponent);
  return tableStorageKey("otte:preference:" + encodeURIComponent(kind) + ":v1:" + parts.join(":"));
}

type Validate<T> = (value: unknown) => value is T;

/** Preferences are replaceable UI state. Drafts containing authored work use useDeviceDraft instead. */
export function readDevicePreference<T>(key: string | undefined, validate: Validate<T>): T | undefined {
  if (!key) return;
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw.length > 16384) return;
    const parsed: unknown = JSON.parse(raw);
    if (validate(parsed)) return parsed;
  } catch { /* Storage may be blocked, or the saved value may be unreadable. */ }
}

export function writeDevicePreference<T>(key: string | undefined, value: T): boolean {
  if (!key) return false;
  try {
    const raw = JSON.stringify(value);
    if (raw === undefined || raw.length > 16384) return false;
    localStorage.setItem(key, raw);
    return true;
  } catch { return false; }
}

/** Never write a default on mount. In particular a new seat cannot inherit the previous seat's values. */
export function devicePreference<T>(key: string | undefined, initial: T, validate: Validate<T>) {
  const saved = readDevicePreference(key, validate);
  let state = { value: saved === undefined ? initial : saved, resetVersion: 0 };
  const subscribers = new Set<() => void>();
  const notify = () => subscribers.forEach((subscriber) => subscriber());
  // A deliberate clear also resets open views. Ignore edits in another tab
  // and delayed deletion events that would replace a newer local choice.
  function onStorage(event: StorageEvent) {
    if (!key || event.newValue !== null || (event.key !== null && event.key !== key)) return;
    try {
      if ((event.storageArea && event.storageArea !== localStorage) || localStorage.getItem(key) !== null) return;
    } catch { return; }
    state = { value: initial, resetVersion: state.resetVersion + 1 };
    notify();
  }
  const set = (update: SetStateAction<T>) => {
    const next = typeof update === "function" ? (update as (previous: T) => T)(state.value) : update;
    if (Object.is(next, state.value)) return false;
    state = { ...state, value: next };
    const saved = validate(next) && writeDevicePreference(key, next);
    notify();
    return saved;
  };
  return {
    key, set, get: () => state.value, snapshot: () => state,
    subscribe(subscriber: () => void) {
      if (key && !subscribers.size && typeof window !== "undefined") window.addEventListener("storage", onStorage);
      subscribers.add(subscriber);
      return () => {
        subscribers.delete(subscriber);
        if (key && !subscribers.size && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
      };
    },
  };
}

export function useDevicePreference<T>(key: string | undefined, initial: T, validate: Validate<T>) {
  const [bound, changeScope] = useState(() => devicePreference(key, initial, validate));
  const preference = key === bound.key ? bound : devicePreference(key, initial, validate);
  if (preference !== bound) changeScope(preference);
  const state = useSyncExternalStore(preference.subscribe, preference.snapshot, preference.snapshot);
  return [state.value, preference.set, state.resetVersion] as const;
}
