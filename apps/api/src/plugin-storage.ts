import { createTimestamped, type PluginStorageEntry, type ProposalChange } from "@open-tabletop/core";
import type { PluginChatCommandResult } from "./plugin-runtime.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { cloneJsonValue } from "./stable-json.js";
import type { StateStore } from "./store.js";

export const PLUGIN_STORAGE_MAX_VALUE_BYTES = 16 * 1024;

export function pluginStorageEntries(store: StateStore, campaignId: string, pluginId: string): PluginStorageEntry[] {
  return store.state.pluginStorage.filter((entry) => entry.campaignId === campaignId && entry.pluginId === pluginId).sort((left, right) => left.key.localeCompare(right.key));
}

export function pluginStorageSnapshot(store: StateStore, campaignId: string, pluginId: string): Array<{ key: string; value: unknown; updatedAt: string }> {
  return pluginStorageEntries(store, campaignId, pluginId).map((entry) => ({ key: entry.key, value: cloneJsonValue(entry.value), updatedAt: entry.updatedAt }));
}

export function publicPluginStorageEntry(entry: PluginStorageEntry): Record<string, unknown> {
  return { id: entry.id, campaignId: entry.campaignId, pluginId: entry.pluginId, key: entry.key, value: cloneJsonValue(entry.value), updatedByType: entry.updatedByType, updatedById: entry.updatedById, createdAt: entry.createdAt, updatedAt: entry.updatedAt };
}

export function upsertPluginStorageEntry(store: StateStore, campaignId: string, pluginId: string, key: string, value: unknown, updatedByType: "user" | "plugin", updatedById: string): PluginStorageEntry {
  const existing = store.state.pluginStorage.find((entry) => entry.campaignId === campaignId && entry.pluginId === pluginId && entry.key === key);
  if (existing) {
    existing.value = cloneJsonValue(value);
    existing.updatedByType = updatedByType;
    existing.updatedById = updatedById;
    existing.updatedAt = nextRevisionTimestamp(existing.updatedAt);
    return existing;
  }
  const entry = createTimestamped("pstore", { campaignId, pluginId, key, value: cloneJsonValue(value), updatedByType, updatedById }) satisfies PluginStorageEntry;
  store.state.pluginStorage.push(entry);
  return entry;
}

export function deletePluginStorageEntry(store: StateStore, campaignId: string, pluginId: string, key: string): PluginStorageEntry | undefined {
  const index = store.state.pluginStorage.findIndex((entry) => entry.campaignId === campaignId && entry.pluginId === pluginId && entry.key === key);
  if (index < 0) return undefined;
  return store.state.pluginStorage.splice(index, 1)[0];
}

export function pluginStorageProposalChanges(store: StateStore, campaignId: string, pluginId: string, storage: PluginChatCommandResult["storage"]): { changes: ProposalChange[]; summary: { set: Array<{ key: string; size: number }>; deleted: string[] } } {
  const changes: ProposalChange[] = [];
  const summary = { set: [] as Array<{ key: string; size: number }>, deleted: [] as string[] };
  if (!storage) return { changes, summary };
  for (const [rawKey, rawValue] of Object.entries(storage.set ?? {})) {
    const key = normalizePluginStorageKey(rawKey);
    if (!key) throw new Error(`Invalid plugin storage key: ${rawKey}`);
    const value = normalizePluginStorageValue(rawValue);
    if (!value.ok) throw new Error(value.error);
    const existing = store.state.pluginStorage.find((entry) => entry.campaignId === campaignId && entry.pluginId === pluginId && entry.key === key);
    if (existing) {
      changes.push({ entity: "pluginStorage", action: "update", id: existing.id, data: { value: cloneJsonValue(value.value), updatedByType: "plugin", updatedById: pluginId } });
    } else {
      changes.push({ entity: "pluginStorage", action: "create", data: createTimestamped("pstore", { campaignId, pluginId, key, value: cloneJsonValue(value.value), updatedByType: "plugin" as const, updatedById: pluginId }) });
    }
    summary.set.push({ key, size: pluginStorageValueSize(value.value) });
  }
  for (const rawKey of storage.delete ?? []) {
    const key = normalizePluginStorageKey(rawKey);
    if (!key) throw new Error(`Invalid plugin storage key: ${rawKey}`);
    const existing = store.state.pluginStorage.find((entry) => entry.campaignId === campaignId && entry.pluginId === pluginId && entry.key === key);
    if (!existing) continue;
    changes.push({ entity: "pluginStorage", action: "delete", id: existing.id, data: {} });
    summary.deleted.push(key);
  }
  return { changes, summary };
}

export function normalizePluginStorageKey(value: string): string | undefined {
  const key = value.trim();
  return /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/.test(key) ? key : undefined;
}

export function normalizePluginStorageValue(value: unknown): { ok: true; value: unknown } | { ok: false; error: string } {
  const text = JSON.stringify(value);
  if (text === undefined) return { ok: false, error: "Plugin storage value must be JSON serializable" };
  if (Buffer.byteLength(text, "utf8") > PLUGIN_STORAGE_MAX_VALUE_BYTES) return { ok: false, error: "Plugin storage value is limited to 16 KiB of JSON" };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, error: "Plugin storage value must be JSON serializable" };
  }
}

export function pluginStorageValueSize(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}
