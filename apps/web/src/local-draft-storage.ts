import { tableStorageKey } from "./table-path.js";

export interface LocalDraftEnvelope<T> {
  version: 1;
  savedAt: string;
  value: T;
}

export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type LocalDraftReadResult<T> =
  | { status: "missing" }
  | { status: "ready"; value: T; savedAt: string }
  | { status: "unsupported"; rawValue: string; version?: unknown }
  | { status: "corrupt"; rawValue: string };

export function localDraftKey(kind: string, ...scope: string[]): string {
  return tableStorageKey(`otte:draft:${kind}:v1:${scope.map((part) => encodeURIComponent(part)).join(":")}`);
}

export function readLocalDraft<T>(key: string, storage: DraftStorage | undefined = browserStorage()): T | undefined {
  const result = inspectLocalDraft<T>(key, storage);
  return result.status === "ready" ? result.value : undefined;
}

/** Reads without deleting data that a newer client or a manual recovery may understand. */
export function inspectLocalDraft<T>(key: string, storage: DraftStorage | undefined = browserStorage()): LocalDraftReadResult<T> {
  if (!storage) return { status: "missing" };
  let rawValue: string | null;
  try {
    rawValue = storage.getItem(key);
  } catch {
    // Some browsers expose the storage object but deny individual reads.
    return { status: "missing" };
  }
  return decodeLocalDraft<T>(rawValue);
}

function decodeLocalDraft<T>(rawValue: string | null): LocalDraftReadResult<T> {
  if (rawValue === null) return { status: "missing" };
  try {
    const parsed = JSON.parse(rawValue) as Partial<LocalDraftEnvelope<T>> | null;
    if (parsed?.version === 1 && parsed.value !== undefined) {
      return { status: "ready", value: parsed.value, savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "" };
    }
    const version = parsed && typeof parsed === "object" ? (parsed as { version?: unknown }).version : undefined;
    return { status: "unsupported", rawValue, ...(version !== undefined ? { version } : {}) };
  } catch {
    return { status: "corrupt", rawValue };
  }
}

function encodeLocalDraft<T>(value: T): string {
  return JSON.stringify({ version: 1, savedAt: new Date().toISOString(), value } satisfies LocalDraftEnvelope<T>);
}

export type DraftWriteStatus = "idle" | "saved" | "failed" | "conflict";

/** Compare the exact copy a user reviewed. Do not reparse the whole draft on every keystroke. */
export function openDeviceCopy(key: string | undefined, storage: DraftStorage | undefined = browserStorage()) {
  function read() {
    if (!key || !storage) return;
    try { return storage.getItem(key); } catch { return; }
  }
  let expected = read();
  function change(encoded: string | null): DraftWriteStatus {
    if (!key) return "idle";
    if (!storage || expected === undefined) return "failed";
    const latest = read();
    if (latest === undefined) return "failed";
    if (latest !== expected) return "conflict";
    // A rejected write may never have left a copy to remove. Only a
    // confirmed absence, both now and at the last read, permits this.
    if (encoded === null && latest === null) return "idle";
    try {
      if (encoded === null) storage.removeItem(key);
      else storage.setItem(key, encoded);
      if (read() !== encoded) return "failed";
      expected = encoded;
      return encoded === null ? "idle" : "saved";
    } catch { return "failed"; }
  }
  // A known absence (null) is part of the baseline. When storage itself
  // is unavailable, keep working in memory without claiming a conflict.
  function changed() {
    const current = read();
    return expected !== undefined && current !== undefined && current !== expected;
  }
  return { key, initial: expected, change, changed, unchanged: () => expected !== undefined && read() === expected };
}

export function openDraftCopy<T>(key: string | undefined, storage?: DraftStorage) {
  const copy = openDeviceCopy(key, storage);
  function change(value?: T): DraftWriteStatus {
    if (!key) return "idle";
    try { return copy.change(value === undefined ? null : encodeLocalDraft(value)); }
    catch { return "failed"; }
  }
  return { ...copy, initial: decodeLocalDraft<T>(copy.initial ?? null), change };
}

export function writeLocalDraft<T>(key: string, value: T, storage: DraftStorage | undefined = browserStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, encodeLocalDraft(value));
    return true;
  } catch {
    // Draft persistence is a recovery aid. Storage quotas or privacy settings
    // must never prevent the editor itself from working.
    return false;
  }
}

export function removeLocalDraft(key: string, storage: DraftStorage | undefined = browserStorage()): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Treat unavailable browser storage as an already-cleared draft.
  }
}

function browserStorage(): Storage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
