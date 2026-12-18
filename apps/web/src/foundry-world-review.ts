import {
  checkFoundryDraft, foundryAdapterId, foundryLimits, foundryNameKey, type FoundryDraft,
  type MapAsset, type RollableTableInput
} from "@open-tabletop/core";
import type { ContentImportDraftEntity, ContentImportPreviewSource } from "./content-import-data.js";
import { convertFoundryActor, convertFoundryItem, convertFoundryJournal, convertFoundryTable } from "./foundry-world-documents.js";
import { convertFoundryScene } from "./foundry-world-scene.js";
import { resolveWorldArt, ReviewNotes, type WorldChoices, type WorldSource } from "./foundry-world-source.js";
import { counted } from "./foundry-world-status.js";

export type FoundryCandidate = {
  index: number;
  origin: string;
  name: string;
  kind: FoundryDraft["kind"];
  document?: FoundryDraft;
  error?: string;
  notes: ReviewNotes;
  bytes: number;
};

export type FoundryEdits = {
  omitted: ReadonlySet<number>;
  names: ReadonlyMap<number, string>;
  categories: ReadonlyMap<number, RollableTableInput["category"]>;
  omittedItems: ReadonlyMap<number, ReadonlySet<number>>;
  matchSrd: boolean;
};

export const emptyFoundryEdits: FoundryEdits = {
  omitted: new Set(), names: new Map(), categories: new Map(), omittedItems: new Map(), matchSrd: true
};
const encoder = new TextEncoder();

export function reviewFoundryWorld(source: WorldSource, assets: MapAsset[], choices: WorldChoices) {
  const { resolve, media } = resolveWorldArt(assets, choices.links);
  const rows = source.documents.map(({ kind, origin, record }, index): FoundryCandidate => {
    const notes = new ReviewNotes();
    const name = notes.text(record.name, "Name", kind === "rollable_table" ? 100 : 160);
    const common = { index, origin, name, kind, notes };
    try {
      if (!name) throw new Error("The source document needs a readable name.");
      let document: FoundryDraft;
      switch (kind) {
        case "scene": document = { name, kind, data: convertFoundryScene(record, name, notes, choices, resolve) }; break;
        case "actor": document = { name, kind, data: convertFoundryActor(record, name, notes, resolve) }; break;
        case "item": document = { name, kind, data: convertFoundryItem(record, notes) }; break;
        case "journal": document = { name, kind, data: convertFoundryJournal(record, notes) }; break;
        case "rollable_table": document = { name, kind, data: convertFoundryTable(record, notes) }; break;
      }
      checkFoundryDraft(document);
      const bytes = encoder.encode(JSON.stringify(document)).length;
      return { ...common, document, bytes };
    } catch (error) {
      return { ...common, error: error instanceof Error ? error.message : "Unsupported record.", bytes: 0 };
    }
  });
  return { rows, media: [...media.values()] };
}

export function foundryDraftName(row: FoundryCandidate, edits: FoundryEdits) {
  return edits.names.get(row.index) ?? row.name;
}

export function uniqueFoundryNames(rows: FoundryCandidate[], edits: FoundryEdits, existing: Set<string>) {
  const used = new Set(existing);
  const names = new Map(edits.names);
  for (const row of rows) {
    if (!row.document || edits.omitted.has(row.index)) continue;
    const original = foundryDraftName(row, edits).trim() || row.name;
    let name = original, suffix = 2;
    while (used.has(foundryNameKey(row.kind, name))) {
      const ending = " (" + suffix++ + ")";
      name = original.slice(0, (row.kind === "rollable_table" ? 100 : 160) - ending.length).trimEnd() + ending;
    }
    names.set(row.index, name);
    used.add(foundryNameKey(row.kind, name));
  }
  return { ...edits, names };
}

export function inspectFoundrySelection(rows: FoundryCandidate[], edits: FoundryEdits, existing: Set<string>, systemId: string) {
  const names = new Set(existing);
  const conflicts = new Map<number, string>();
  const actors = new Set<string>();
  const selected: FoundryDraft[] = [];
  let total = 2, children = 0;
  for (const row of rows) {
    if (!row.document || edits.omitted.has(row.index)) continue;
    const name = foundryDraftName(row, edits).trim();
    const doc = row.document;
    const key = foundryNameKey(doc.kind, name);
    if (!name || name.length > (doc.kind === "rollable_table" ? 100 : 160)) conflicts.set(row.index, "Enter a valid name.");
    if (names.has(key)) conflicts.set(row.index, "Name already in use. Rename or skip this record.");
    names.add(key);
    if ((doc.kind === "actor" || doc.kind === "item") && !["dnd-5e-srd", "generic-fantasy"].includes(systemId)) {
      conflicts.set(row.index, "Actors and items require a D&D SRD or Generic Fantasy campaign.");
    }
    if (doc.kind === "actor") {
      const id = doc.data.sourceId;
      if (id && actors.has(id)) conflicts.set(row.index, "Duplicate source actor ID. Select one copy for token links.");
      if (id) actors.add(id);
      children += doc.data.items.length - (edits.omittedItems.get(row.index)?.size ?? 0);
    }
    if (doc.kind === "scene") children += doc.data.tokens.length;
    const draft: FoundryDraft = doc.kind === "rollable_table"
      ? { ...doc, name, data: { ...doc.data, category: edits.categories.get(row.index) ?? doc.data.category } }
      : { ...doc, name };
    if (draft.kind === "actor") {
      const skip = edits.omittedItems.get(row.index);
      const items = draft.data.items.filter((_, index) => !skip?.has(index)).map((item) => edits.matchSrd ? item : { ...item, matchSrd: false });
      draft.data = { ...draft.data, items };
    } else if (draft.kind === "item" && !edits.matchSrd) draft.data = { ...draft.data, matchSrd: false };
    total += 1 + (draft.data === doc.data && name === row.name ? row.bytes : encoder.encode(JSON.stringify(draft)).length);
    selected.push(draft);
  }
  const unlinked = selected.reduce((count, draft) => draft.kind === "scene"
    ? count + draft.data.tokens.filter((token) => token.actorSourceId && !actors.has(token.actorSourceId)).length : count, 0);
  const limit = selected.length > foundryLimits.selected ? "Select up to 250 documents." :
    children > foundryLimits.totalChildren ? "Select up to 1,000 embedded items and tokens." :
    total > foundryLimits.batchBytes ? "Select fewer documents to stay under 900 KiB after conversion." : "";
  return { selected, conflicts, total, unlinked, limit };
}

export function foundryPreviewRequest(selected: FoundryDraft[], sourceName: string) {
  const entities: ContentImportDraftEntity[] = selected.map(({ kind, name, data }) => ({ kind, name, data, body: "" }));
  const source: ContentImportPreviewSource = {
    sourceType: "adapter", adapterId: foundryAdapterId, sourceName: sourceName.trim(),
    license: { name: "User-provided private table content", usage: "private_home_game" },
  };
  return { entities, source };
}

export function foundrySummary(draft: FoundryDraft) {
  switch (draft.kind) {
    case "actor": return `${draft.data.type === "character" ? "Character" : "NPC"} · ${draft.data.hp.current}/${draft.data.hp.max} HP · ${counted(draft.data.items.length, "item")}`;
    case "item": return `${draft.data.type} · quantity ${draft.data.quantity}`;
    case "scene": return [`${draft.data.width} × ${draft.data.height}`, counted(draft.data.walls.length, "barrier"),
      counted(draft.data.lights.length, "light"), counted(draft.data.tokens.length, "token")].join(" · ");
    case "journal": return counted(draft.data.body.length, "character") + " · GM only";
    case "rollable_table": return counted(draft.data.entries.length, "weighted result") + " · GM only";
  }
}
