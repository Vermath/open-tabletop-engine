import { useMemo, useState, useSyncExternalStore, type SetStateAction } from "react";
import { openDraftCopy, type DraftWriteStatus } from "./local-draft-storage.js";

export type DeviceDraftStatus = DraftWriteStatus | "restored";

type Removal = "cleanup" | "discard";
interface DraftSnapshot<T> {
  value: T;
  status: DeviceDraftStatus;
  blockedRemoval?: { action: Removal; restored: boolean };
}

// A failed attempt to discard an unreviewed draft must never accept it.
function isRestored(snapshot: DraftSnapshot<unknown>) {
  return snapshot.status === "restored" || snapshot.blockedRemoval?.restored === true;
}

type Initial<T> = T | (() => T);
type Validate<T> = (value: unknown) => value is T;
/** An edit outside the local limit stays in memory without erasing the last saved copy. */
export const keepSavedDraft = Symbol("keepSavedDraft");
type ForStorage<T> = (value: T) => T | undefined | typeof keepSavedDraft;

/** A single editor bound to one device key. Reads and edits never send a request. */
export function createDeviceDraft<T>(key: string | undefined, initial: Initial<T>, validate: Validate<T>, forStorage?: ForStorage<T>) {
  const copy = openDraftCopy<T>(key);
  const stored = copy.initial;
  let current: DraftSnapshot<T> = stored.status === "ready" && validate(stored.value)
    ? { value: stored.value, status: "restored" }
    : { value: typeof initial === "function" ? (initial as () => T)() : initial,
        status: stored.status === "missing" ? "idle" : "conflict" };
  const listeners = new Set<() => void>();

  function persist(value: T | undefined | typeof keepSavedDraft): DeviceDraftStatus {
    if (current.status === "conflict") return "conflict";
    if (value === keepSavedDraft) return key ? "failed" : "idle";
    return copy.change(value);
  }

  function publish(value: T, status: DeviceDraftStatus, blockedRemoval?: DraftSnapshot<T>["blockedRemoval"]) {
    current = blockedRemoval ? { value, status, blockedRemoval } : { value, status };
    listeners.forEach((notify) => notify());
  }

  function clear(value: T, submitted: DraftSnapshot<T>, action: Removal) {
    // A late success must leave subsequent edits intact. A refused discard
    // preserves the writing. A completed submission retires the form anyway.
    if (submitted !== current) return false;
    const status = persist(undefined);
    const preserve = status !== "idle" && action === "discard";
    publish(preserve ? current.value : value, status,
      status === "idle" ? undefined : { action, restored: preserve && isRestored(current) });
    return status === "idle";
  }

  return {
    key,
    snapshot: () => current,
    hasStoredCopy(submitted: DraftSnapshot<T>) {
      return submitted === current && (current.status === "saved" || current.status === "restored") && copy.unchanged();
    },
    review(submitted: DraftSnapshot<T>) {
      if (submitted !== current || current.status === "conflict") return false;
      if (!copy.changed()) return true;
      publish(current.value, "conflict");
      return false;
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    setValue(action: SetStateAction<T>) {
      const value = typeof action === "function" ? (action as (previous: T) => T)(current.value) : action;
      if (!Object.is(value, current.value)) publish(value, persist(forStorage ? forStorage(value) : value));
    },
    reset: (value: T, submitted: DraftSnapshot<T>) => clear(value, submitted, "cleanup"),
    discard: (value: T, submitted: DraftSnapshot<T>) => clear(value, submitted, "discard"),
  };
}

/**
 * Pass a localDraftKey scoped to the signed-in seat, campaign and editor, or
 * undefined for memory only. Use setValue only for user edits. Honor a false
 * result from device.discard(nextBaseline) before leaving a draft. Call
 * device.reset(nextBaseline) after an accepted submission. Its return value
 * reports whether the original copy was cleared, never whether to resubmit.
 * Optional forStorage is bound once per key. Return undefined to erase the
 * stored copy or keepSavedDraft to leave the stored copy untouched.
 */
export function useDeviceDraft<T>(key: string | undefined, initial: Initial<T>, validate: Validate<T>, forStorage?: ForStorage<T>) {
  const [bound, switchEditor] = useState(() => createDeviceDraft(key, initial, validate, forStorage));
  // Change scope during render so no child can display or submit the old seat's draft.
  const editor = bound.key === key ? bound : createDeviceDraft(key, initial, validate, forStorage);
  if (editor !== bound) switchEditor(editor);
  return useDraftEditor(editor);
}

/** A handoff can reserve a copy before opening another editor. Keep the
 * original conflict checks even while that editor's module is loading. */
export function useDraftEditor<T>(editor: ReturnType<typeof createDeviceDraft<T>>) {
  const snapshot = useSyncExternalStore(editor.subscribe, editor.snapshot, editor.snapshot);
  const device = useMemo(() => {
    const failure = snapshot.blockedRemoval && removalNotice(snapshot.blockedRemoval.action, snapshot.status);
    return {
      status: snapshot.status,
      restored: isRestored(snapshot),
      removalNotice: failure,
      notice: failure ?? <DeviceDraftNotice status={snapshot.status} />,
      hasStoredCopy: () => editor.hasStoredCopy(snapshot),
      reset: (next: T) => editor.reset(next, snapshot),
      discard: (next: T) => editor.discard(next, snapshot),
    };
  }, [editor, snapshot]);
  return [snapshot.value, editor.setValue, device] as const;
}

function removalNotice(action: Removal, status: DeviceDraftStatus) {
  if (action === "cleanup") return <small role="alert" className="creator-error">
    A draft may still be on this device. Review it before submitting again.
  </small>;
  return <small role="alert" className="creator-error">
    {status === "conflict"
      ? "Couldn’t discard the draft because the device copy changed. Copy your edits before reloading to review the other version."
      : "Couldn’t remove the draft from this device. Your edits are still here. Check browser storage and try again."}
  </small>;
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
