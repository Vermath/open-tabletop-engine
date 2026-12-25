import type { BookReadingPage } from "@open-tabletop/api-contracts";
import { bookReadingLimits } from "@open-tabletop/api-contracts/book-readings";
import { openPdfDocument } from "./pdf-document.js";

const fileLimit = 400 * 1024 * 1024;

/** The parts of a PDF.js text item that say where it stands. */
export interface TextPiece { str: string; transform: number[]; width: number; height: number; hasEOL?: boolean }
export interface TextLine { text: string; size: number }

/** Puts the pieces of a page back into lines, in the order the book was written, so columns stay apart. */
export function pageLines(pieces: readonly TextPiece[]): TextLine[] {
  const lines: TextLine[] = [];
  let line: { text: string; size: number; y: number; end: number } | undefined;
  const finish = () => {
    const text = line?.text.replace(/[ \t\u00a0]+/g, " ").trim();
    if (line && text) lines.push({ text, size: line.size });
    line = undefined;
  };
  for (const { str, transform, width, height, hasEOL } of pieces) {
    const [, , , , x = 0, y = 0] = transform;
    const size = height || Math.hypot(transform[2] ?? 0, transform[3] ?? 0);
    if (str.trim()) {
      const gap = line ? x - line.end : 0;
      // A new height or a step back to the left starts a new line.
      if (line && (Math.abs(y - line.y) > Math.max(size, line.size) * 0.5 || gap < -Math.max(size, line.size))) finish();
      if (line) {
        // A wide gap is a table column. Small ones are ordinary spaces that the PDF left out.
        line.text += (gap > line.size * 1.8 ? " | " : gap > line.size * 0.15 ? " " : "") + str;
        line.size = Math.max(line.size, size);
        line.end = x + width;
      } else line = { text: str, size, y, end: x + width };
    } else if (line && str) line.text += " ";
    if (hasEOL) finish();
  }
  finish();
  return lines;
}

/** Marks larger lines as headings, so the AI sees the book's structure. */
export function bookPages(book: ReadonlyArray<{ page: number; lines: readonly TextLine[] }>): BookReadingPage[] {
  const letters = new Map<number, number>();
  for (const { lines } of book) for (const { text, size } of lines) {
    const rounded = Math.round(size * 2) / 2;
    letters.set(rounded, (letters.get(rounded) ?? 0) + text.length);
  }
  const body = [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  return book.map(({ page, lines }) => ({
    page,
    text: lines.map(({ text, size }) => (size >= body * 1.15 && text.length <= 80 && /\p{L}{2}/u.test(text) ? "# " : "") + text).join("\n").slice(0, bookReadingLimits.pageCharacters),
  }));
}

export interface BookText { pages: BookReadingPage[]; /** Pages without any text, such as full-page art or scans. */ empty: number }

/** Takes the text out of a PDF on this device. Only the text leaves it. */
export async function readBookText(file: File, signal: AbortSignal, progress: (page: number, pages: number) => void): Promise<BookText> {
  if (!file.size || file.size > fileLimit) throw new Error("Choose a PDF of up to 400 MB.");
  if (!String.fromCharCode(...new Uint8Array(await file.slice(0, 1024).arrayBuffer())).includes("%PDF-")) throw new Error("Choose a PDF file.");
  const { document, close } = await openPdfDocument(file, signal);
  try {
    if (document.numPages > bookReadingLimits.pages) throw new Error(`This PDF has ${document.numPages} pages. Split it into parts of up to ${bookReadingLimits.pages}.`);
    const book: Array<{ page: number; lines: TextLine[] }> = [];
    for (let number = 1; number <= document.numPages; number++) {
      signal.throwIfAborted();
      progress(number, document.numPages);
      const page = await document.getPage(number);
      try {
        const { items } = await page.getTextContent();
        book.push({ page: number, lines: pageLines(items.flatMap((item) => "str" in item ? [item] : [])) });
      } finally { page.cleanup(); }
    }
    const pages = bookPages(book).filter(({ text }) => text.trim());
    const letters = pages.reduce((sum, { text }) => sum + text.length, 0);
    if (letters < 200 || letters / document.numPages < 40) throw new Error("This PDF is made of pictures, so there is no text to read. Run text recognition (OCR) on it first, then try again.");
    if (letters > bookReadingLimits.totalCharacters) throw new Error("This book is too long to read in one go. Split the PDF in two.");
    return { pages, empty: document.numPages - pages.length };
  } finally { close(); }
}
