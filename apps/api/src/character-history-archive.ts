import type { StoredCharacterHistory } from "@open-tabletop/api-contracts";
import type { EngineState } from "@open-tabletop/core";
import { isRecord } from "./route-input.js";

export const historyLimit = 32;

function text(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 240 && !/[\u0000-\u001f\u007f]/u.test(value);
}
function date(value: unknown) {
  return text(value) && Number.isFinite(Date.parse(value));
}
function labels(value: unknown) {
  return Array.isArray(value) && value.length <= 256 && value.every(text);
}

/** A file may describe earlier choices. It can never provide a command or inverse. */
export function validArchivedHistory(history: Record<string, unknown>) {
  if (!Object.keys(history).every((key) => ["id", "campaignId", "actorId", "systemId", "createdAt", "updatedAt", "entries", "olderCount"].includes(key))
    || !Array.isArray(history.entries) || !history.entries.length || history.entries.length > historyLimit
    || typeof history.olderCount !== "number" || !Number.isSafeInteger(history.olderCount) || history.olderCount < 0) return false;
  const ids = new Set<string>();
  for (const row of history.entries) {
    if (!isRecord(row) || !Object.keys(row).every((key) => ["id", "recordedAt", "undoneAt", "title", "choices", "changes", "addedSpells", "updatedSpells", "fromArchive"].includes(key))
      || !text(row.id) || ids.has(row.id) || !text(row.title) || !date(row.recordedAt)
      || (row.undoneAt !== undefined && !date(row.undoneAt)) || (row.fromArchive !== undefined && typeof row.fromArchive !== "boolean")
      || !labels(row.choices) || !labels(row.addedSpells) || !labels(row.updatedSpells)
      || !Array.isArray(row.changes) || row.changes.length > 96 || !row.changes.every((change) =>
        isRecord(change) && Object.keys(change).length === 3 && text(change.label) && text(change.before) && text(change.after))) return false;
    ids.add(row.id);
  }
  return true;
}

export function importedCharacterHistory({ checkpoint: _checkpoint, ...history }: StoredCharacterHistory): StoredCharacterHistory {
  return { ...history, entries: history.entries.map((row) => ({ ...row, fromArchive: true })) };
}

export function historiesMatchActors(state: EngineState, incoming: EngineState): boolean {
  if (!incoming.characterHistories.length) return true;
  const actors = new Map(incoming.actors.map((actor) => [actor.id, actor]));
  const existing = new Map(state.characterHistories.map((row) => [row.id, row]));
  const ids = new Map(state.characterHistories.map((row) => [row.actorId, row.id]));
  for (const row of incoming.characterHistories) {
    const actor = actors.get(row.actorId);
    const prior = existing.get(row.id);
    if (!actor || actor.campaignId !== row.campaignId || actor.systemId !== row.systemId
      || (prior && (prior.actorId !== row.actorId || prior.campaignId !== row.campaignId))
      || (ids.has(row.actorId) && ids.get(row.actorId) !== row.id)) return false;
    ids.set(row.actorId, row.id);
  }
  return true;
}
