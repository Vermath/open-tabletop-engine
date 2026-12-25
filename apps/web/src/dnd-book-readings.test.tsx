import type { BookReadingDetails, BookReadingEntry, BookReadingInfo, RulebookDraft } from "@open-tabletop/api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BookReview, draftLines, matchingEntries, readingText } from "./dnd-book-readings.js";

const draft = (kind: RulebookDraft["kind"], name: string, data: Record<string, unknown>): RulebookDraft => ({
  kind, name, summary: name + " in short.", sourceName: "Tides", sourceVersion: "1", contentVersion: "1", license: { name: "Mine", usage: "private_home_game" }, data,
});
const entry = (id: string, state: BookReadingEntry["state"], more: Partial<BookReadingEntry> = {}): BookReadingEntry => ({ id, kind: "spell", name: id, pages: [4], state, notes: [], byHand: [], ...more });
const counts = { waiting: 0, ready: 0, by_hand: 0, look: 0, failed: 0 };
const info: BookReadingInfo = {
  id: "bkr", name: "Tides", pageCount: 40, status: "reading", phase: "finding", sections: { done: 2, total: 6 }, skipped: [], counts, kinds: {}, createdAt: "", updatedAt: "",
};
const book: BookReadingDetails = {
  ...info, status: "ready", phase: "done", counts: { ...counts, ready: 1, look: 1, failed: 1 }, kinds: { spell: 2, class: 1 }, skipped: [{ first: 8, last: 15 }],
  entries: [
    entry("Undertow", "ready", { draft: draft("spell", "Undertow", { level: 2, school: "conjuration", range: "120 ft", damageFormula: "4d6", damageType: "cold", saveAbility: "strength", description: "Dark water." }) }),
    entry("Tidewarden", "look", {
      kind: "class", pages: [2, 3, 4], notes: ["The save is Wisdom."], byHand: ["Track the moon yourself."],
      draft: draft("class", "Tidewarden", { hitDie: "d10", features: [{ level: 1, name: "Breaker", description: "Shove.", ability: { timing: "bonus", range: "30 ft", damageFormula: "2d8", damageType: "cold" } }] }),
    }),
    entry("Riptide", "failed", { notes: ["Its rules weren’t there."] }),
  ],
};

describe("a book the AI is reading", () => {
  it("says where it stands in plain words", () => {
    expect(readingText(info)).toBe("Finding what’s in the book. Looked through 2 of 6 parts.");
    expect(readingText({ ...info, phase: "building", counts: { ...counts, waiting: 3, ready: 1 } })).toBe("Built 1 of 4 entries.");
    expect(readingText({ ...info, status: "paused", problem: "The AI account has reached its usage limit." })).toBe("Paused. The AI account has reached its usage limit. Looked through 2 of 6 parts.");
    expect(readingText(book)).toBe("1 entry works by itself, 1 to look at, 1 didn’t work.");
    expect(readingText({ ...info, status: "ready", phase: "done" })).toBe("The AI found no rules in this book.");
    expect(readingText({ ...info, status: "ready", phase: "done", skipped: [{ first: 1, last: 8 }] })).toBe("The AI couldn’t look through this book. Try again.");
  });

  it("opens on what needs a look and never offers a failed entry for saving", () => {
    const markup = renderToStaticMarkup(<BookReview book={book} busy={false} left={new Set(["Undertow"])} onLeft={() => undefined} onSave={() => undefined} onRetry={() => undefined} />);
    expect(markup).toContain("The save is Wisdom.");
    expect(markup).toContain("Track the moon yourself.");
    expect(markup).toContain("PDF pages 2–4");
    expect(markup).toContain("PDF pages 8 to 15");
    expect(markup).toContain("Bonus action · 30 ft");
    expect(markup).not.toContain("Dark water.");
    expect(markup).toContain("Left out (1)");
    expect(markup).toContain("Save 1 entry<");
  });

  it("filters by state, kind, name and what was left out", () => {
    const names = (filter: Partial<Parameters<typeof matchingEntries>[1]>) => matchingEntries(book.entries, { state: "", kind: "", search: "", left: new Set(["Undertow"]), ...filter }).map((row) => row.name);
    expect(names({})).toHaveLength(3);
    expect(names({ state: "failed" })).toEqual(["Riptide"]);
    expect(names({ state: "out" })).toEqual(["Undertow"]);
    expect(names({ kind: "class" })).toEqual(["Tidewarden"]);
    expect(names({ search: " RIP " })).toEqual(["Riptide"]);
  });

  it("shows a spell the way it will work", () => {
    expect(draftLines(book.entries[0]!.draft!)).toEqual(["Level 2 conjuration · Range 120 ft", "Strength save · 4d6 cold"]);
  });
});
