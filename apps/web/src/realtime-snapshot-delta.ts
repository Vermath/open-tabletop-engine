export const realtimeHistoryLimit = 200;

export function upsertRealtimeRecord<T extends { id: string }>(records: readonly T[], next: T): T[] {
  return records.some((record) => record.id === next.id)
    ? records.map((record) => (record.id === next.id ? next : record))
    : [...records, next];
}

/** Compare values received from the JSON API, including separately parsed copies. */
export function sameSnapshotValue(current: unknown, next: unknown): boolean {
  return Object.is(current, next) || JSON.stringify(current) === JSON.stringify(next);
}

export function changesRealtimeRecord<T extends { updatedAt: string }>(current: T | undefined, next: T): boolean {
  return !current || next.updatedAt > current.updatedAt ||
    (next.updatedAt === current.updatedAt && !sameSnapshotValue(current, next));
}

/** A repeated delivery or an old revision keeps the existing array and its records. */
export function upsertNewestRealtimeRecord<T extends { id: string; updatedAt: string }>(records: T[], next: T): T[] {
  return upsertNewestRealtimeRecords(records, [next]);
}

type VersionedRecord = { id: string; updatedAt: string };

export function upsertNewestRealtimeRecords<T extends VersionedRecord>(
  records: T[], updates: readonly T[], { replaceOnly = false }: { replaceOnly?: boolean } = {}
): T[] {
  if (!updates.length) return records;
  const byId = new Map(updates.map((record) => [record.id, record]));
  let merged = records;
  for (const [index, current] of records.entries()) {
    const next = byId.get(current.id);
    if (!next) continue;
    byId.delete(current.id);
    if (!changesRealtimeRecord(current, next)) continue;
    if (merged === records) merged = [...records];
    merged[index] = next;
  }
  return byId.size > 0 && !replaceOnly ? [...merged, ...byId.values()] : merged;
}

/** Delayed action, reward and undo receipts may arrive after newer edits or deletes. */
export function mergeActorChanges<S extends Record<"actors" | "items" | "combats", VersionedRecord[]>>(
  current: S,
  changes: { actors?: readonly S["actors"][number][]; items?: readonly S["items"][number][]; combat?: S["combats"][number] }
): S {
  const actors = upsertNewestRealtimeRecords(current.actors, changes.actors ?? [], { replaceOnly: true });
  const items = upsertNewestRealtimeRecords(current.items, changes.items ?? [], { replaceOnly: true });
  const combats = upsertNewestRealtimeRecords(current.combats, changes.combat ? [changes.combat] : [], { replaceOnly: true });
  return actors === current.actors && items === current.items && combats === current.combats
    ? current
    : { ...current, actors, items, combats };
}

/** Keep newest-first collections ordered while rejecting an older revision. */
export function upsertNewestPrependedRealtimeRecord<T extends { id: string; updatedAt: string }>(records: readonly T[], next: T): T[] {
  const current = records.find((record) => record.id === next.id);
  if (current && current.updatedAt > next.updatedAt) return [...records];
  return current ? records.map((record) => (record.id === next.id ? next : record)) : [next, ...records];
}

export function upsertBoundedRealtimeRecord<T extends { id: string }>(records: readonly T[], next: T, limit = realtimeHistoryLimit): T[] {
  const updated = upsertRealtimeRecord(records, next);
  return updated.length > limit ? updated.slice(updated.length - limit) : updated;
}

export function removeRealtimeRecord<T extends { id: string }>(records: readonly T[], id: string): T[] {
  return records.filter((record) => record.id !== id);
}
