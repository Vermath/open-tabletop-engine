import { rollableTableLimits as limits } from "@open-tabletop/api-contracts/rollable-table-draw";
import type { RollableTableEntry } from "@open-tabletop/core";
import { checkPresetSize, delimiters, exportPresetRows, presetRows, readPresetCell, type PresetFormat } from "./tabular-preset.js";

export type TableFormat = "auto" | "list" | "ranges" | PresetFormat;
const resultHeaders = ["result", "text", "entry"];
const dieHeader = /^d(\d+|%)$/i;
const integer = /^\d+$/;

function detect(source: string): Exclude<TableFormat, "auto"> {
  const firstLine = source.split(/[\r\n]/, 1)[0]!;
  const line = firstLine.trim();
  if (dieHeader.test(line) || /^\d+\s*[-–—]\s*\d+[\s|:]/u.test(line)) return "ranges";
  if (firstLine.includes("\t")) return "tsv";
  if (line.includes(",") && (line.startsWith('"') || /^\d+\s*,|,\s*\d+$/.test(line) ||
    line.split(",").some((field) => ["weight", ...resultHeaders].includes(field.trim().toLowerCase())))) return "csv";
  return "list";
}

function result(value: string, index: number, weight: string | number = 1): RollableTableEntry {
  const text = value.trim();
  if (!text || text.length > limits.text) throw new Error(`Use 1–500 characters for result ${index + 1}.`);
  if (!integer.test(String(weight)) || Number(weight) < 1 || Number(weight) > limits.weight) {
    throw new Error(`Use a whole weight from 1 to 10000 for result ${index + 1}.`);
  }
  return { text, weight: Number(weight) };
}

function readDelimited(source: string, format: PresetFormat) {
  const rows = presetRows(source, format);
  const header = rows[0]?.map((cell) => cell.trim().toLowerCase()) ?? [];
  const hasHeader = header.some((field) => resultHeaders.includes(field) || field === "weight");
  const textColumn = hasHeader ? header.findIndex((field) => resultHeaders.includes(field))
    : header.length === 2 && integer.test(header[0]!) && !integer.test(header[1]!) ? 1 : 0;
  const weightColumn = header.length === 2 ? 1 - textColumn : undefined;
  if (header.length > 2 || textColumn < 0 || (hasHeader && weightColumn !== undefined && header[weightColumn] !== "weight")) {
    throw new Error("Use a result column and an optional weight column. Quote text containing the delimiter.");
  }
  if (hasHeader) rows.shift();
  if (!rows.length) throw new Error("Add at least one row below the header.");
  return rows.map((row, i) => {
    if (row.length > header.length) throw new Error(`Too many fields in result ${i + 1}. Quote text containing the delimiter.`);
    return result(readPresetCell(row[textColumn] ?? ""), i, weightColumn === undefined ? 1 : row[weightColumn]?.trim() || 1);
  });
}

function readRanges(lines: string[]): RollableTableEntry[] {
  const header = dieHeader.exec(lines[0]!);
  const sides = header?.[1] === "%" ? 100 : Number(header?.[1]);
  if (header) {
    if (!Number.isInteger(sides) || sides < 1 || sides > limits.weight * limits.rows) throw new Error("Choose a die from d1 to d1000000.");
    lines.shift();
  }
  const value = (text: string) => text === "00" && sides === 100 ? 100 : Number(text);
  let next = 1;
  const entries = lines.map((line, i) => {
    const range = /^(\d+)(?:\s*[-–—]\s*(\d+))?(?:\s*[|:]\s*|\s+)(.+)$/u.exec(line);
    if (!range) throw new Error(`Start result ${i + 1} with a face or range, such as 3–5 | A rusted key.`);
    const start = value(range[1]!);
    const end = value(range[2] ?? range[1]!);
    if (start !== next || end < start) throw new Error(`Start result ${i + 1} at ${next}. Cover each face once in ascending order.`);
    next = end + 1;
    return result(range[3]!, i, end - start + 1);
  });
  if (header && next - 1 !== sides) throw new Error(`This die ends at ${sides}. Your ranges end at ${next - 1}.`);
  return entries;
}

export function parseTablePreset(source: string, format: TableFormat = "auto"): RollableTableEntry[] {
  checkPresetSize(source);
  if (!source.trim()) return [];
  // Keep tabs at the edges of TSV rows. An empty first cell must not silently
  // promote a numeric weight to a result.
  const body = source.replace(/^\uFEFF/, "").replace(/^(?:[ ]*[\r\n])+/, "");
  const mode = format === "auto" ? detect(body) : format;
  const lines = () => body.split(/\r\n?|\n/).map((line) => line.trim()).filter(Boolean);
  const entries = mode === "ranges" ? readRanges(lines()) : mode === "list" ? lines().map((line, i) => {
    const [first, second, ...extra] = line.split("|").map((field) => field.trim());
    if (extra.length) throw new Error(`Use one vertical bar per result. Check result ${i + 1}.`);
    return second !== undefined && integer.test(first!) && !integer.test(second)
      ? result(second, i, first) : result(first!, i, second);
  }) : readDelimited(body, mode);
  if (entries.length > limits.rows) throw new Error("Keep each table to 100 results.");
  return entries;
}

export function exportTablePreset(entries: RollableTableEntry[], format: PresetFormat) {
  return exportPresetRows(["result", "weight"], entries.map(({ text, weight }) => [text, String(weight)]), format);
}
