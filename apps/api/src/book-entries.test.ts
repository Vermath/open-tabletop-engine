import type { BookReadingPage, DndCustomContentKind } from "@open-tabletop/api-contracts";
import { dndCustomContentKinds } from "@open-tabletop/api-contracts/domain-types";
import { describe, expect, it } from "vitest";
import { bookEntryProblems, bookUnrolledParts } from "./book-check.js";
import { bookDraft, bookReferences, queueBookBatches, pagesForEntries, checkBookDraft, crossCheckNotes, bookSections, mergeFoundEntries, nextBookBatch, readFoundEntries, withoutBrokenPieces } from "./book-entries.js";
import { bookKindGuides } from "./book-guide.js";

const example = (kind: DndCustomContentKind) => {
  const { name, summary, data } = bookKindGuides[kind].example;
  return bookDraft({ bookName: "Practice book", kind, name, summary, data, byHand: [] });
};
const page = (number: number, length = 1_000): BookReadingPage => ({ page: number, text: "a".repeat(length) });

describe("what the AI is told", () => {
  it.each(dndCustomContentKinds)("shows an example %s that the engine accepts and can run", (kind) => {
    const checked = checkBookDraft(example(kind));
    expect(checked).toMatchObject({ ok: true });
    if (!checked.ok) return;
    // Nothing in the example may be dropped in silence, or the AI would learn a field that does nothing.
    expect(checked.draft.data).toMatchObject(JSON.parse(JSON.stringify(bookKindGuides[kind].example.data)));
    expect(bookEntryProblems(checked.draft)).toEqual([]);
  });

  it("tells the GM which dice nothing rolls", () => {
    for (const kind of dndCustomContentKinds) expect(bookUnrolledParts(example(kind)), kind).toEqual([]);
    const { data } = bookKindGuides.feat.example;
    const [row] = data.benefits as Array<{ name: string; description: string }>;
    expect(bookUnrolledParts({ ...example("feat"), data: { ...data, benefits: [{ name: row!.name, description: row!.description }] } })).toEqual([row!.name]);
    expect(bookUnrolledParts({ ...example("spell"), name: "Mist", data: { description: "It deals 3d8 cold damage." } })).toEqual(["Mist"]);
  });
});

describe("putting a book together", () => {
  it("covers every page once and lets neighbours share the page between them", () => {
    const sections = bookSections(Array.from({ length: 20 }, (_, index) => page(index + 3)));
    expect(sections).toEqual([{ first: 3, last: 10 }, { first: 10, last: 17 }, { first: 17, last: 22 }]);
    // Two very long pages don't fit together, and still nothing is skipped or repeated for ever.
    expect(bookSections([page(1, 30_000), page(2, 30_000), page(9, 10)])).toEqual([{ first: 1, last: 1 }, { first: 2, last: 9 }]);
  });

  it("reads loose answers, and joins an entry that two workers saw", () => {
    const answer = { entries: [
      { kind: "Race", name: " Reefborn ", firstPage: 4, lastPage: 99 }, { kind: "archetype", name: "Oath of the Deep", firstPage: 5, lastPage: 5, parent: "Tidewarden", pools: ["Tide", "Tide"] },
      { kind: "chapter", name: "Ports" }, { kind: "spell", name: "???" }, "junk",
    ] };
    const first = readFoundEntries(answer, 1, 8)!;
    expect(first).toEqual([
      { kind: "species", name: "Reefborn", pages: [4, 5, 6, 7, 8] },
      { kind: "subclass", name: "Oath of the Deep", pages: [5], parent: "Tidewarden", pools: ["Tide"] },
    ]);
    const second = readFoundEntries({ entries: [{ kind: "species", name: "REEFBORN (continued)", firstPage: 8, lastPage: 9 }] }, 8, 15)!;
    expect(mergeFoundEntries([...first, ...second]).find((entry) => entry.kind === "species")).toMatchObject({ name: "Reefborn", pages: [4, 5, 6, 7, 8, 9] });
    expect(readFoundEntries({ nothing: true }, 1, 2)).toBeUndefined();
  });

  it("starts with the largest pieces and batches small ones that sit close together", () => {
    const row = (kind: DndCustomContentKind, name: string, number: number) => ({ id: name, readingId: "r", kind, name, pages: [number], order: number, state: "waiting" as const, notes: [], byHand: [], createdAt: "", updatedAt: "" });
    const waiting = [...Array.from({ length: 8 }, (_, index) => row("spell", "s" + index, 10 + index)), row("class", "Tidewarden", 40)];
    expect(nextBookBatch(waiting).map((entry) => entry.name)).toEqual(["Tidewarden"]);
    expect(nextBookBatch(waiting.slice(0, 8)).map((entry) => entry.name)).toEqual(["s0", "s1", "s2", "s3", "s4", "s5"]);
    expect(nextBookBatch([row("spell", "a", 1), row("spell", "b", 90)]).map((entry) => entry.name)).toEqual(["a", "b"]);
    expect(nextBookBatch([])).toEqual([]);
  });

  it("reserves stable batches once, keeps a wide lead and stops at the first page overflow", () => {
    const row = (id: string, order: number, pages: number[]) => ({
      id, readingId: "r", kind: "spell" as const, name: id, pages, order, state: "waiting" as const,
      notes: [], byHand: [], createdAt: "", updatedAt: "",
    });
    const rows = [row("wide", 1, [1, 2, 3, 4, 5, 6, 7]), row("first", 2, [3, 5, 7, 9]), row("second", 2, [10, 20, 21]), row("last", 3, [5])];
    const take = queueBookBatches(rows);
    expect(take()).toEqual([rows[0]]);
    expect(take()).toEqual([rows[1]]);
    const pair = take();
    expect(pair).toEqual(rows.slice(2));
    expect(take()).toEqual([]);
    const pages = [5, 6, 10, 11, 20, 21, 22].map((n) => page(n));
    expect(pagesForEntries(pair, pages).map((p) => p.page)).toEqual([5, 6, 10, 20, 21, 22]);
    expect(pagesForEntries(pair, pages, true).map((p) => p.page)).toEqual([5, 10, 20, 21]);
    // An interrupted run completed the first reservation only.
    expect(queueBookBatches(rows.slice(1))()).toEqual([rows[1]]);
  });

  it("reuses one class and resource index, with costs before gains and duplicate references suppressed", () => {
    const subclass = { name: "Tide", kind: "subclass" as const, draft: { ...example("subclass"), data: {
      parentClass: "Tíde Warden", resourceGain: { resource: "ebb" },
      choices: ["wave", "known", "wave"].map((resource) => ({ resourceCost: { resource } })),
    } } };
    const source = { kind: "class" as const, name: "Old name", draft: { ...example("class"), name: "TÍDE WARDEN", data: { resources: [{ key: "known", name: "Known" }] } } };
    const refs = bookReferences([source, subclass]);
    expect(crossCheckNotes(subclass, refs)).toEqual([expect.stringContaining('"wave"'), expect.stringContaining('"ebb"')]);
    expect(crossCheckNotes(source, refs)).toEqual([]);
    expect(crossCheckNotes(subclass, bookReferences([subclass]))).toEqual([
      expect.stringContaining('"wave"'), expect.stringContaining('"known"'), expect.stringContaining('"ebb"'), expect.stringContaining("Tíde Warden"),
    ]);
  });

  it("keeps the rest of an entry when one piece can't be used", () => {
    const draft = example("class");
    const features = structuredClone(draft.data.features) as Array<{ name: string; ability?: Record<string, unknown> }>;
    features.find((row) => row.name === "Breaker")!.ability!.damageFormula = "lots";
    const broken = { ...draft, data: { ...draft.data, features } };
    expect(checkBookDraft(broken).ok).toBe(false);
    const rest = withoutBrokenPieces(broken)!;
    expect(rest.removed).toEqual(["Breaker"]);
    const kept = rest.draft.data.features as typeof features;
    expect(kept.map((row) => row.name).sort()).toEqual(features.map((row) => row.name).sort());
    expect(kept.find((row) => row.name === "Breaker")!.ability).toBeUndefined();
    expect(kept.find((row) => row.name === "Mending Wave")!.ability).toBeDefined();
  });

  it("notices a pool or a class that the book never gives", () => {
    const row = (kind: DndCustomContentKind) => ({ kind, name: bookKindGuides[kind].example.name, draft: example(kind) });
    const oath = row("subclass");
    expect(crossCheckNotes(oath, [oath, row("class")])).toEqual([]);
    expect(crossCheckNotes(oath, [oath])).toEqual([expect.stringContaining('"tide"'), expect.stringContaining("Tidewarden")]);
  });
});
