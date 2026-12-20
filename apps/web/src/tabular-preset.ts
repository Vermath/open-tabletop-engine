import { parseDelimitedRows } from "./content-import-data.js";

export const maxPresetBytes = 256 * 1024;
export const delimiters = { csv: ",", tsv: "\t" } as const;
export type PresetFormat = keyof typeof delimiters;
const spreadsheetPrefix = /^[\p{Cc}\p{Cf}\p{Z}]*[=+@'\-＝＋＠－]/u;

export function checkPresetSize(source: string) {
  if (source.length > maxPresetBytes || new TextEncoder().encode(source).byteLength > maxPresetBytes) {
    throw new Error("Use up to 256 KiB of text.");
  }
}

export function presetRows(source: string, format: PresetFormat) {
  return parseDelimitedRows(source, delimiters[format], true).filter((row) => row.some((cell) => cell.trim()));
}

export function readPresetCell(value: string) {
  const cell = value.trim();
  return cell.startsWith("'") && spreadsheetPrefix.test(cell.slice(1)) ? cell.slice(1) : cell;
}

export function exportPresetRows(columns: readonly string[], rows: string[][], format: PresetFormat) {
  const delimiter = delimiters[format];
  // Protect formula-like text and quote every data field. Doubling an original
  // apostrophe makes this reversible, even for an entry named "'=Dawn".
  function cell(value: string) {
    const text = value.trim();
    return '"' + (spreadsheetPrefix.test(text) ? "'" : "") + text.replaceAll('"', '""') + '"';
  }
  return [columns.join(delimiter), ...rows.map((row) => row.map(cell).join(delimiter)), ""].join("\r\n");
}

export async function readPresetFile(file: File) {
  if (file.size > maxPresetBytes) throw new Error("Choose a file up to 256 KiB.");
  const source = await file.text();
  if (!source.trim()) throw new Error("That file is empty.");
  const format: PresetFormat | undefined = /\.csv$/i.test(file.name) ? "csv" : /\.tsv$/i.test(file.name) ? "tsv" : undefined;
  return { source, format };
}

export function downloadPreset(name: string, fallback: string, format: PresetFormat, text: string) {
  const type = format === "csv" ? "text/csv" : "text/tab-separated-values";
  const blob = new Blob(["\uFEFF", text], { type: type + ";charset=utf-8" });
  const anchor = document.createElement("a");
  const url = URL.createObjectURL(blob);
  anchor.href = url;
  anchor.download = (name.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-") || fallback) + "." + format;
  anchor.click();
  URL.revokeObjectURL(url);
}
