import type { BeyondBookInfo, BeyondCopyFile } from "@open-tabletop/api-contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BeyondBook, fileParts, leftToBuild } from "./dnd-beyond-copy.js";

const book: BeyondBookInfo = { sourceId: 2, name: "Tides", counts: { spell: 40, item: 3 }, included: { spell: 38, item: 3 } };

describe("a D&D Beyond copy", () => {
  it("offers only what the app doesn't have yet", () => {
    expect(leftToBuild(book, ["spell", "item"], false)).toBe(2);
    expect(leftToBuild(book, ["spell", "item"], true)).toBe(43);
    expect(leftToBuild(book, ["item"], false)).toBe(0);
    const markup = renderToStaticMarkup(<BeyondBook book={book} busy={false} onBuild={() => undefined} />);
    expect(markup).toContain("40 spells, 3 items");
    expect(markup).toContain("Also build the 41 the app already has");
    expect(markup).toContain("Build 2 with the AI");
    expect(renderToStaticMarkup(<BeyondBook book={{ ...book, counts: { item: 3 }, included: { item: 3 } }} busy={false} onBuild={() => undefined} />)).toContain("Nothing left to build");
  });

  it("sends a big file in parts without losing a book", () => {
    const file: BeyondCopyFile = { format: "open-tabletop-dndbeyond-copy", version: 1, copiedAt: "", names: "x", books: [4, 4, 9, 1, 1].map((size, index) => ({ sourceId: index, name: "Book " + index, data: "a".repeat(size) })) };
    const parts = fileParts(file, 8);
    expect(parts.map((part) => part.books.map((row) => row.sourceId))).toEqual([[0, 1], [2], [3, 4]]);
    expect(parts.every((part) => part.names === "x" && part.version === 1)).toBe(true);
    expect(fileParts({ ...file, books: [] })).toEqual([]);
  });
});
