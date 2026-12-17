import type { CardSymbol, CustomCard } from "@open-tabletop/core";
import { cardSymbols } from "./card-deck-art.js";
import { parseDelimitedRows } from "./content-import-data.js";

export const maxCards = 200;
export const maxPresetBytes = 256 * 1024;
const columns = ["name", "text", "symbol", "copies"] as const;
type Format = "csv" | "tsv";
const delimiters = { csv: ",", tsv: "\t" };
const spreadsheetPrefix = /^[=+@'\-＝＋＠－]/u;

export function validCard({ name, text, copies }: CustomCard) {
  return Boolean(name.trim()) && !/[\r\n]/.test(name) && name.length <= 80 && (text?.length ?? 0) <= 240 &&
    Number.isInteger(copies) && copies > 0 && copies <= maxCards;
}

function readText(value: string) {
  const cell = value.trim();
  return cell.startsWith("'") && spreadsheetPrefix.test(cell.slice(1)) ? cell.slice(1) : cell;
}

function readRows(source: string, format: Format): CustomCard[] {
  const rows = parseDelimitedRows(source, delimiters[format], true).filter((row) => row.some((cell) => cell.trim()));
  const header = rows.shift()?.map((field) => field.trim().toLowerCase()) ?? [];
  if (!header.includes("name") || new Set(header).size !== header.length || header.some((field) => !columns.some((name) => field === name))) {
    throw new Error("Use a header with name and optional text, symbol and copies columns.");
  }
  if (rows.length > maxCards) throw new Error("A deck holds up to 200 cards.");
  return rows.map((row, i) => {
    const value = (key: typeof columns[number]) => row[header.indexOf(key)]?.trim() ?? "";
    if (row.length > header.length) throw new Error(`Too many fields on card ${i + 1}. Quote any text containing commas.`);
    const symbol = value("symbol").toLowerCase() || cardSymbols[i % cardSymbols.length]!;
    if (!cardSymbols.includes(symbol as CardSymbol)) throw new Error(`Unknown symbol on card ${i + 1}. Use ${cardSymbols.join(", ")}.`);
    const copies = value("copies") || "1";
    if (!/^\d{1,3}$/.test(copies)) throw new Error(`Use a whole number of copies on card ${i + 1}.`);
    const text = readText(value("text"));
    return { name: readText(value("name")), ...(text ? { text } : {}), symbol: symbol as CardSymbol, copies: Number(copies) };
  });
}

/** Pasted lists use one name per line. A recognized header switches to structured records. */
export function parseCardPreset(source: string, format?: Format): CustomCard[] {
  if (source.length > maxPresetBytes) throw new Error("Use up to 256 KiB of text.");
  const body = source.trim();
  if (!body) return [];
  const firstLine = body.split(/[\r\n]/, 1)[0]!.toLowerCase().replaceAll('"', "");
  const detected = format ?? (["csv", "tsv"] as const).find((key) => {
    const fields = firstLine.split(delimiters[key]);
    return fields.length > 1 && fields.some((field) => field.trim() === "name");
  });
  const cards = detected ? readRows(body, detected) : body.split(/\r\n?|\n/).filter((line) => line.trim()).map((line, i) => {
    const [name, ...detail] = line.split("|");
    const text = detail.join("|").trim();
    return { name: name!.trim(), ...(text ? { text } : {}), symbol: cardSymbols[i % cardSymbols.length]!, copies: 1 };
  });
  if (!cards.length) throw new Error("Add at least one row below the header.");
  const invalid = cards.findIndex((card) => !validCard(card));
  if (invalid >= 0) throw new Error(`Check card ${invalid + 1}. Use a name up to 80 characters, text up to 240 and 1–200 copies.`);
  if (cards.reduce((sum, card) => sum + card.copies, 0) > maxCards) throw new Error("A deck holds up to 200 cards including copies.");
  return cards;
}

export function exportCardPreset(cards: CustomCard[], format: Format) {
  const delimiter = delimiters[format];
  // Quote every cell and protect leading spreadsheet operators. Doubling an original
  // apostrophe makes the guard reversible, even on a card named "'=Dawn".
  function cell(value: string) {
    const text = value.trim();
    return '"' + (spreadsheetPrefix.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"';
  }
  const rows = cards.map((card) => columns.map((key) => cell(String(card[key] ?? ""))).join(delimiter));
  return [columns.join(delimiter), ...rows, ""].join("\r\n");
}

export function downloadCardPreset(name: string, cards: CustomCard[], format: Format) {
  const type = format === "csv" ? "text/csv" : "text/tab-separated-values";
  const blob = new Blob(["\uFEFF", exportCardPreset(cards, format)], { type: type + ";charset=utf-8" });
  const anchor = document.createElement("a");
  const url = URL.createObjectURL(blob);
  anchor.href = url;
  anchor.download = (name.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-") || "cards") + "." + format;
  anchor.click();
  URL.revokeObjectURL(url);
}
