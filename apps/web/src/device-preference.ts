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
  let current = saved === undefined ? initial : saved;
  const subscribers = new Set<() => void>();
  const set = (update: SetStateAction<T>) => {
    const next = typeof update === "function" ? (update as (previous: T) => T)(current) : update;
    if (Object.is(next, current)) return false;
    current = next;
    const saved = validate(next) && writeDevicePreference(key, next);
    subscribers.forEach((notify) => notify());
    return saved;
  };
  return {
    key, set, get: () => current,
    subscribe(notify: () => void) {
      subscribers.add(notify);
      return () => { subscribers.delete(notify); };
    },
  };
}

export function useDevicePreference<T>(key: string | undefined, initial: T, validate: Validate<T>) {
  const [bound, changeScope] = useState(() => devicePreference(key, initial, validate));
  const preference = key === bound.key ? bound : devicePreference(key, initial, validate);
  if (preference !== bound) changeScope(preference);
  const value = useSyncExternalStore(preference.subscribe, preference.get, preference.get);
  return [value, preference.set] as const;
}
