import { useMemo, useState, useSyncExternalStore, type SetStateAction } from "react";
import { inspectLocalDraft, removeLocalDraft, writeLocalDraft } from "./local-draft-storage.js";

export type DeviceDraftStatus = "idle" | "restored" | "saved" | "failed" | "conflict";

interface DraftSnapshot<T> {
  value: T;
  status: DeviceDraftStatus;
}

type Initial<T> = T | (() => T);
type Validate<T> = (value: unknown) => value is T;
type ForStorage<T> = (value: T) => T | undefined;

/** A single editor bound to one device key. Reads and edits never send a request. */
export function createDeviceDraft<T>(key: string | undefined, initial: Initial<T>, validate: Validate<T>, forStorage?: ForStorage<T>) {
  const read = () => key ? inspectLocalDraft<unknown>(key) : { status: "missing" as const };
  const stored = read();
  let expected = JSON.stringify(stored);
  let current: DraftSnapshot<T> = stored.status === "ready" && validate(stored.value)
    ? { value: stored.value, status: "restored" }
    : { value: typeof initial === "function" ? (initial as () => T)() : initial,
        status: stored.status === "missing" ? "idle" : "conflict" };
  const listeners = new Set<() => void>();

  function persist(value: T | undefined): DeviceDraftStatus {
    if (!key) return "idle";
    // Never clear or overwrite a different tab's edits or a newer format.
    if (current.status === "conflict" || JSON.stringify(read()) !== expected) return "conflict";
    if (value === undefined) removeLocalDraft(key);
    else if (!writeLocalDraft(key, value)) return "failed";
    const latest = read();
    if (value === undefined && latest.status !== "missing") return "failed";
    if (value !== undefined && (latest.status !== "ready" || JSON.stringify(latest.value) !== JSON.stringify(value))) return "failed";
    expected = JSON.stringify(latest);
    return value === undefined ? "idle" : "saved";
  }

  function update(value: T, discard: boolean) {
    current = { value, status: persist(discard ? undefined : forStorage ? forStorage(value) : value) };
    listeners.forEach((notify) => notify());
  }

  return {
    key,
    snapshot: () => current,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    setValue(action: SetStateAction<T>) {
      const value = typeof action === "function" ? (action as (previous: T) => T)(current.value) : action;
      if (!Object.is(value, current.value)) update(value, false);
    },
    reset(value: T, submitted: DraftSnapshot<T>) {
      // A late success must leave subsequent local edits intact.
      if (submitted === current) update(value, true);
    },
  };
}

/**
 * Pass a localDraftKey scoped to the signed-in seat, campaign and editor, or
 * undefined for memory only. Use setValue only for user edits. After discard
 * or a successful explicit submission, call device.reset(nextBaseline).
 * Optional forStorage is bound once per key. Return undefined to erase the
 * stored copy and keep the active editor value in memory only.
 */
export function useDeviceDraft<T>(key: string | undefined, initial: Initial<T>, validate: Validate<T>, forStorage?: ForStorage<T>) {
  const [bound, switchEditor] = useState(() => createDeviceDraft(key, initial, validate, forStorage));
  // Change scope during render so no child can display or submit the old seat's draft.
  const editor = bound.key === key ? bound : createDeviceDraft(key, initial, validate, forStorage);
  if (editor !== bound) switchEditor(editor);
  const snapshot = useSyncExternalStore(editor.subscribe, editor.snapshot, editor.snapshot);
  const device = useMemo(() => ({
    status: snapshot.status,
    reset: (next: T) => editor.reset(next, snapshot),
  }), [editor, snapshot]);
  return [snapshot.value, editor.setValue, device] as const;
}

export function DeviceDraftNotice({ status }: { status: DeviceDraftStatus }) {
  if (status === "idle") return null;
  if (status === "conflict") return <small role="alert" className="creator-error">
    Another version of this draft is on this device. Your changes are only in this editor.
  </small>;
  if (status === "failed") return <small role="alert" className="creator-error">
    Could not update the draft on this device. Keep this editor open.
  </small>;
  return <small role="status">{status === "restored" ? "Draft restored from this device." : "Draft saved on this device."}</small>;
}
