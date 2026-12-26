/** Turns AI answers about a book into checked entries. Nothing here talks to a provider or the store. */
import type { BookFoundEntry, BookReadingPage, DndCustomContentKind, RulebookDraft, StoredBookEntry } from "@open-tabletop/api-contracts";
import { dndCustomContentKinds } from "@open-tabletop/api-contracts/domain-types";
import { dndResourceKey } from "@open-tabletop/api-contracts/dnd-mechanics";
import { buildDndCustomContent, type DndCustomContentIssue } from "@open-tabletop/system-sdk";
import { isRecord } from "./route-input.js";

type Fields = Record<string, unknown>;

const sectionPages = 8;
const sectionCharacters = 40_000;

/** Neighbouring sections share a page, so nothing is lost where one ends. */
export function bookSections(pages: readonly BookReadingPage[]): Array<{ first: number; last: number }> {
  const sections: Array<{ first: number; last: number }> = [];
  for (let start = 0; start < pages.length;) {
    let end = start, size = pages[start]!.text.length;
    while (end + 1 < pages.length && end + 1 - start < sectionPages && size + pages[end + 1]!.text.length <= sectionCharacters) size += pages[++end]!.text.length;
    sections.push({ first: pages[start]!.page, last: pages[end]!.page });
    if (end === pages.length - 1) break;
    start = end > start ? end : end + 1;
  }
  return sections;
}

const kindNames: Record<string, DndCustomContentKind> = {
  race: "species", subrace: "species", lineage: "species", ancestry: "species", archetype: "subclass", specialization: "subclass", creature: "monster",
  npc: "monster", equipment: "item", weapon: "item", armor: "item", "magic item": "item", "magic-item": "item", cantrip: "spell", disease: "condition",
};
const cleaned = (value: unknown, limit: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
export const bookNameKey = (name: string) => name.normalize("NFKD").toLowerCase().replace(/\(cont(?:inued|\.|’d|'d)?\)/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function readFoundEntries(answer: unknown, first: number, last: number): BookFoundEntry[] | undefined {
  if (!isRecord(answer) || !Array.isArray(answer.entries)) return;
  return answer.entries.slice(0, 400).flatMap((row): BookFoundEntry[] => {
    if (!isRecord(row)) return [];
    const word = cleaned(row.kind, 40).toLowerCase();
    const kind = dndCustomContentKinds.find((entry) => entry === word) ?? kindNames[word];
    const name = cleaned(row.name, 120);
    if (!kind || !bookNameKey(name)) return [];
    const within = (value: unknown, other: number) => typeof value === "number" && Number.isInteger(value) ? Math.min(last, Math.max(first, value)) : other;
    const from = within(row.firstPage, first), to = Math.max(from, within(row.lastPage, from));
    const parent = cleaned(row.parent, 80);
    const pools = Array.isArray(row.pools) ? [...new Set(row.pools.map((pool) => cleaned(pool, 60)).filter(Boolean))].slice(0, 12) : [];
    return [{
      kind, name, pages: Array.from({ length: to - from + 1 }, (_, index) => from + index),
      ...(kind === "subclass" && parent && { parent }), ...(pools.length && { pools }),
    }];
  });
}

const pagesPerEntry = 40;

/** One entry can be found in two sections, or in two places in the book. */
export function mergeFoundEntries(found: readonly BookFoundEntry[]): BookFoundEntry[] {
  const merged = new Map<string, BookFoundEntry>();
  for (const entry of found) {
    const key = entry.kind + ":" + bookNameKey(entry.name);
    const known = merged.get(key);
    if (!known) { merged.set(key, { ...entry, pages: [...entry.pages] }); continue; }
    known.pages = [...new Set([...known.pages, ...entry.pages])].sort((a, b) => a - b).slice(0, pagesPerEntry);
    if (!known.parent && entry.parent) known.parent = entry.parent;
    if (entry.pools) known.pools = [...new Set([...known.pools ?? [], ...entry.pools])];
  }
  return [...merged.values()].sort((a, b) => a.pages[0]! - b.pages[0]!);
}

/** The largest pieces start first, because the last one to finish decides how long a book takes. */
const buildOrder: DndCustomContentKind[] = ["class", "subclass", "species", "feat", "background", "spell", "monster", "item", "rule", "condition"];
const together: Record<DndCustomContentKind, number> = { class: 1, subclass: 1, species: 2, background: 3, monster: 2, feat: 4, spell: 6, item: 6, rule: 3, condition: 5 };

/** One stable ordering for a single run. Taking a batch reserves its rows before the worker awaits. */
export function queueBookBatches(waiting: readonly StoredBookEntry[]): () => StoredBookEntry[] {
  const ordered = [...waiting].sort((a, b) => buildOrder.indexOf(a.kind) - buildOrder.indexOf(b.kind) || a.order - b.order);
  let cursor = 0;
  return () => {
    const lead = ordered[cursor];
    if (!lead) return [];
    cursor++;
    const batch = [lead], pages = new Set(lead.pages);
    while (cursor < ordered.length && batch.length < together[lead.kind]) {
      const entry = ordered[cursor]!;
      if (entry.kind !== lead.kind) break;
      for (const page of entry.pages) pages.add(page);
      // A wide lead is fine. Leave the first entry that does not fit for the next worker.
      if (pages.size > 6) break;
      batch.push(entry);
      cursor++;
    }
    return batch;
  };
}

export function nextBookBatch(waiting: readonly StoredBookEntry[]): StoredBookEntry[] {
  return queueBookBatches(waiting)();
}

/** The pages of these entries. In a real book also the page after each, where a long entry often ends. */
export function pagesForEntries(entries: ReadonlyArray<Pick<StoredBookEntry, "pages">>, pages: readonly BookReadingPage[], exact = false): BookReadingPage[] {
  const wanted = new Set(entries.flatMap((entry) => exact ? entry.pages : [...entry.pages, entry.pages.at(-1)! + 1]));
  return pages.filter(({ page }) => wanted.has(page));
}

export interface WrittenEntry { ref: number; missing?: true; ok?: boolean; name: string; summary: string; data?: Fields; byHand: string[]; problems: string[] }

export function readWrittenEntries(answer: unknown): WrittenEntry[] | undefined {
  if (!isRecord(answer) || !Array.isArray(answer.entries)) return;
  const sentences = (value: unknown) => (Array.isArray(value) ? value : []).map((line) => cleaned(line, 400)).filter(Boolean).slice(0, 20);
  return answer.entries.slice(0, 40).flatMap((row): WrittenEntry[] => {
    if (!isRecord(row) || !Number.isInteger(row.ref)) return [];
    return [{
      ref: row.ref as number, ...(row.missing === true && { missing: true as const }), ...(typeof row.ok === "boolean" && { ok: row.ok }),
      name: cleaned(row.name, 120), summary: cleaned(row.summary, 600), ...(isRecord(row.data) && { data: row.data }), byHand: sentences(row.byHand), problems: sentences(row.problems),
    }];
  });
}

const firstSentence = (value: unknown) => /^.{1,199}?[.!?](?=\s|$)/.exec(cleaned(value, 600))?.[0] ?? cleaned(value, 200);

export function bookDraft(input: { bookName: string; kind: DndCustomContentKind; name: string; summary: string; data: Fields; byHand: readonly string[] }): RulebookDraft {
  const own = cleaned(input.data.manualAdjudication, 2_000);
  const notes = [own, ...input.byHand.filter((line) => !own.includes(line))].filter(Boolean).join("\n").slice(0, 2_000);
  const { manualAdjudication: _notes, ...data } = input.data;
  return {
    kind: input.kind, name: input.name, summary: input.summary || firstSentence(input.data.description) || input.name,
    sourceName: input.bookName, sourceVersion: "1", contentVersion: "1", license: { name: "My own copy, for my table", usage: "private_home_game" },
    data: { ...data, ...(notes && { manualAdjudication: notes }) },
  };
}

export type CheckedBookDraft = { ok: true; draft: RulebookDraft } | { ok: false; errors: DndCustomContentIssue[] };

/** The same check that a GM's own entry goes through. What it returns is exactly what a campaign would get. */
export function checkBookDraft(draft: RulebookDraft): CheckedBookDraft {
  const built = buildDndCustomContent({ ...draft, id: "book-entry" });
  if (!built.ok) return { ok: false, errors: built.errors };
  const { customContentKind: _kind, builderSchemaVersion: _version, ...data } = built.entry.data as Fields;
  return { ok: true, draft: { ...draft, data: JSON.parse(JSON.stringify(data)) as Fields } };
}

export const issueLines = (errors: readonly DndCustomContentIssue[]) => [...new Set(errors.map(({ path, message }) => message.startsWith(path) ? message : path + ": " + message))].slice(0, 30);

function owner(data: Fields, path: string): { holder: Fields | unknown[]; key: string } | undefined {
  const parts = path.split(".").slice(1);
  // A broken ability, passive, trigger list or roll goes as a whole. Half of one could do something the book never says.
  const piece = parts.findIndex((part) => ["ability", "passive", "triggers", "roll"].includes(part));
  const own = piece >= 0 ? parts.slice(0, piece + 1) : parts[0] === "resources" ? parts.slice(0, 2) : parts.slice(0, 1);
  let holder: unknown = data;
  for (const part of own.slice(0, -1)) holder = Array.isArray(holder) ? holder[Number(part)] : isRecord(holder) ? holder[part] : undefined;
  const key = own.at(-1);
  return key !== undefined && (Array.isArray(holder) || isRecord(holder)) ? { holder: holder as Fields | unknown[], key } : undefined;
}

/** Take out the automation that still doesn't pass, so the rest of the entry works and the rule stays as text. */
export function withoutBrokenPieces(draft: RulebookDraft): { draft: RulebookDraft; removed: string[] } | undefined {
  const data = structuredClone(draft.data);
  const removed: string[] = [];
  for (let round = 0; round < 40; round++) {
    const checked = checkBookDraft({ ...draft, data });
    if (checked.ok) return { draft: checked.draft, removed: [...new Set(removed)] };
    let changed = false;
    for (const { path } of checked.errors) {
      if (!path.startsWith("data.")) continue;
      const found = owner(data, path);
      if (!found) continue;
      const { holder, key } = found;
      if (Array.isArray(holder)) {
        if (!(Number(key) in holder)) continue;
        holder.splice(Number(key), 1);
      } else {
        if (!(key in holder)) continue;
        delete holder[key];
      }
      const row = isRecord(holder) && typeof holder.name === "string" ? holder.name : key;
      removed.push(row);
      changed = true;
      break;
    }
    if (!changed) return;
  }
}

const mentions = (value: unknown, key: string): Fields[] => {
  if (Array.isArray(value)) return value.flatMap((entry) => mentions(entry, key));
  if (!isRecord(value)) return [];
  return [...(isRecord(value[key]) ? [value[key] as Fields] : []), ...Object.values(value).flatMap((entry) => mentions(entry, key))];
};

const srdClasses = ["barbarian", "bard", "cleric", "druid", "fighter", "monk", "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard"];

type BookReferenceEntry = Pick<StoredBookEntry, "kind" | "name" | "draft">;

/** Valid only while finalizing this set of drafts. A retry may change classes or resources. */
export function bookReferences(all: readonly BookReferenceEntry[]) {
  const pools = new Set<string>();
  const classes = new Set(srdClasses);
  for (const { kind, name, draft } of all) {
    if (kind === "class") classes.add(bookNameKey(draft?.name ?? name));
    if (Array.isArray(draft?.data.resources)) {
      for (const pool of draft.data.resources) if (isRecord(pool) && typeof pool.key === "string") pools.add(pool.key);
    }
  }
  return { pools, classes };
}

/** Things no single worker can see: a pool nobody has, or a class that isn't there. */
export function crossCheckNotes(entry: Pick<StoredBookEntry, "kind" | "draft">, all: readonly BookReferenceEntry[] | ReturnType<typeof bookReferences>): string[] {
  if (!entry.draft) return [];
  const notes: string[] = [];
  const { pools, classes } = "classes" in all ? all : bookReferences(all);
  const used = new Set([...mentions(entry.draft.data, "resourceCost"), ...mentions(entry.draft.data, "resourceGain")].map((row) => String(row.resource)));
  for (const key of used) if (!pools.has(key)) notes.push(`It uses the pool "${key}", but nothing in this book gives a character that pool.`);
  const parent = entry.kind === "subclass" ? String(entry.draft.data.parentClass ?? "") : "";
  if (parent && !classes.has(bookNameKey(parent))) notes.push(`Its class, ${parent}, isn't in this book. Characters can take it once a class with that name is in the campaign.`);
  return notes;
}

export const bookPools = (names: readonly string[]) => names.flatMap((name) => {
  const key = dndResourceKey(name);
  return key ? [{ name, key }] : [];
});

/** Headings of the whole book, as marked by the browser when it took out the text. */
export function bookHeadings(pages: readonly BookReadingPage[]): BookReadingPage[] {
  return pages.flatMap(({ page, text }) => text.split("\n").flatMap((line) => {
    const heading = /^#+ +(.{2,80})$/.exec(line.trim())?.[1];
    return heading ? [{ page, text: heading }] : [];
  }));
}
