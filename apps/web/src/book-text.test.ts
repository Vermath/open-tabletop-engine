import { describe, expect, it } from "vitest";
import { bookPages, pageLines, readBookText, type TextPiece } from "./book-text.js";

const piece = (str: string, x: number, y: number, size = 10, width = str.length * 5): TextPiece => ({ str, transform: [size, 0, 0, size, x, y], width, height: size });

describe("taking the text out of a book", () => {
  it("keeps two columns apart and puts words back together", () => {
    const lines = pageLines([
      piece("Tidewardens guard", 50, 700), { ...piece(" ", 135, 700, 0), width: 3 }, piece("harbors.", 138, 700), piece("They build Tide.", 50, 688),
      piece("Second column", 320, 700), piece("starts here.", 320, 688),
    ]);
    expect(lines.map((line) => line.text)).toEqual(["Tidewardens guard harbors.", "They build Tide.", "Second column", "starts here."]);
  });

  it("keeps the cells of a table row apart", () => {
    expect(pageLines([piece("1st", 50, 500), piece("+2", 120, 500), piece("Rising Tide", 200, 500), piece("2nd", 50, 488), piece("+2", 120, 488)]).map((line) => line.text))
      .toEqual(["1st | +2 | Rising Tide", "2nd | +2"]);
    // A small gap is a space that the PDF left out. No gap is one word in two pieces.
    expect(pageLines([piece("Riptide", 50, 400), piece("bites", 88, 400), piece("!", 113, 400)])[0]!.text).toBe("Riptide bites!");
  });

  it("marks headings by their size compared with the whole book", () => {
    const line = (text: string, size: number) => ({ text, size });
    const pages = bookPages([
      { page: 1, lines: [line("Undertow", 14), line("Dark water drags everyone in the area under. ".repeat(3), 10), line("12", 18)] },
      { page: 2, lines: [line("All large text here is still a heading only when it is short. ".repeat(2), 14)] },
    ]);
    expect(pages[0]!.text.split("\n")[0]).toBe("# Undertow");
    expect(pages[0]!.text).toMatch(/\n12$/);
    expect(pages[1]!.text).not.toContain("#");
  });

  it("refuses anything that isn't a PDF", async () => {
    await expect(readBookText(new File(["hello"], "book.pdf"), new AbortController().signal, () => undefined)).rejects.toThrow("Choose a PDF file.");
  });
});
