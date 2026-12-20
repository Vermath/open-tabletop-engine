import type { CardSymbol, CustomCard } from "@open-tabletop/core";
import { cardSymbols } from "./card-deck-art.js";
import { checkPresetSize, delimiters, downloadPreset, exportPresetRows, presetRows, readPresetCell, type PresetFormat } from "./tabular-preset.js";

export const maxCards = 200;
export { maxPresetBytes } from "./tabular-preset.js";
const columns = ["name", "text", "symbol", "copies"] as const;

export function validCard({ name, text, copies }: CustomCard) {
  return Boolean(name.trim()) && !/[\r\n]/.test(name) && name.length <= 80 && (text?.length ?? 0) <= 240 &&
    Number.isInteger(copies) && copies > 0 && copies <= maxCards;
}

function readRows(source: string, format: PresetFormat): CustomCard[] {
  const rows = presetRows(source, format);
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
    const text = readPresetCell(value("text"));
    return { name: readPresetCell(value("name")), ...(text ? { text } : {}), symbol: symbol as CardSymbol, copies: Number(copies) };
  });
}

/** Pasted lists use one name per line. A recognized header switches to structured records. */
export function parseCardPreset(source: string, format?: PresetFormat): CustomCard[] {
  checkPresetSize(source);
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

export function exportCardPreset(cards: CustomCard[], format: PresetFormat) {
  return exportPresetRows(columns, cards.map((card) => columns.map((key) => String(card[key] ?? ""))), format);
}

export function downloadCardPreset(name: string, cards: CustomCard[], format: PresetFormat) {
  downloadPreset(name, "cards", format, exportCardPreset(cards, format));
}
