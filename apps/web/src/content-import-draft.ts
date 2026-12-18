import type { ContentImportEntityKind } from "@open-tabletop/core";
import { contentImportAdapterPresets, type ContentImportAdapterPresetId } from "./content-import-data.js";

export const importKinds: ContentImportEntityKind[] = ["journal", "handout", "actor", "item", "encounter"];
type Entry = { kind: ContentImportEntityKind; name: string; body: string };
export type ImportDraft = Entry & {
  queued: Entry[];
  adapter: ContentImportAdapterPresetId;
  config: string;
  sourceName: string;
};

export function adapterDefaults(adapter: ContentImportAdapterPresetId) {
  const preset = contentImportAdapterPresets.find((candidate) => candidate.id === adapter)!;
  const config = adapter === "csv_items" ? "columns=name,body;delimiter=,;kind=item" : adapter === "srd_json" ? "entries[].name,entries[].summary" : "";
  return { adapter, sourceName: preset.sourceName, config };
}

export function emptyImportDraft(): ImportDraft {
  return { kind: "journal", name: "", body: "", queued: [], ...adapterDefaults("manual") };
}

function validEntry(value: unknown): value is Entry {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<Entry>;
  return !!row.kind && importKinds.includes(row.kind) && typeof row.name === "string" && typeof row.body === "string";
}

export function validImportDraft(value: unknown): value is ImportDraft {
  if (!validEntry(value)) return false;
  const row = value as Partial<ImportDraft>;
  return typeof row.config === "string" && typeof row.sourceName === "string" &&
    contentImportAdapterPresets.some((preset) => preset.id === row.adapter) &&
    Array.isArray(row.queued) && row.queued.every((item) => validEntry(item) && item.name.trim());
}

// Rebuild each record from its visible fields. Structured file data and URLs
// never enter a pasted-text draft or return as hidden preview payload fields.
export const importEntry = ({ kind, name, body }: Entry): Entry => ({ kind, name: name.trim(), body });
export function storedImportDraft({ kind, name, body, queued, adapter, config, sourceName }: ImportDraft) {
  if (!name && !body && !queued.length && adapter === "manual" && !config && sourceName === adapterDefaults("manual").sourceName) return;
  return { kind, name, body, queued: queued.map(importEntry), adapter, config, sourceName };
}

export function queueImportEntry(draft: ImportDraft): ImportDraft {
  if (draft.adapter !== "manual" || !draft.name.trim()) return draft;
  return { ...draft, name: "", body: "", queued: [...draft.queued, importEntry(draft)] };
}

// A completed adapter preview consumes only its own text. An unfinished
// manual batch, or edits made after clicking Preview, still belong to the GM.
export function afterImportPreview(current: ImportDraft, submitted: ImportDraft): ImportDraft {
  if (current !== submitted) {
    if (submitted.adapter !== "manual" || !submitted.queued.length) return current;
    const consumed = new Set(submitted.queued);
    const queued = current.queued.filter((entry) => !consumed.has(entry));
    return queued.length === current.queued.length ? current : { ...current, queued };
  }
  if (current.adapter === "manual" && !current.name.trim() && current.body) return { ...current, queued: [] };
  return { ...emptyImportDraft(), kind: current.kind, queued: current.adapter === "manual" ? [] : current.queued };
}
