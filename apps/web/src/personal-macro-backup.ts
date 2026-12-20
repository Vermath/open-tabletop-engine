import { normalizeMacro, personalLimit, type MacroEntry, type MacroFields } from "./dice-macro-state.js";

const format = "open-tabletop/personal-macros";
const invalid = "Choose a personal macro backup saved by Open Tabletop.";
const sizeLimit = 2 * 1024 * 1024;

export function personalMacroBackup(entries: MacroEntry[]) {
  const macros = entries.filter((row) => row.scope === "device").map(normalizeMacro);
  return { format, version: 1, macros };
}

export async function readMacroBackup(file: Pick<File, "size" | "text">) {
  if (file.size > sizeLimit) throw new Error("Macro backups must be 2 MB or smaller.");
  let value: unknown;
  try { value = JSON.parse(await file.text()); }
  catch { throw new Error(invalid); }
  if (!value || typeof value !== "object" || !("format" in value) || value.format !== format ||
    !("version" in value) || value.version !== 1 || !("macros" in value) || !Array.isArray(value.macros) ||
    value.macros.length > personalLimit || !value.macros.length) throw new Error(invalid);
  return value.macros.map((item, index): MacroFields => {
    if (item && typeof item === "object" && typeof item.name === "string" && typeof item.formula === "string") {
      try { return normalizeMacro(item); }
      catch { /* Identify the invalid row without printing file contents. */ }
    }
    throw new Error(`Check the name, formula and audience for macro ${index + 1}. Nothing was added.`);
  });
}

export function reviewMacroBackup(macros: MacroFields[], personal: MacroEntry[]) {
  const signature = (macro: MacroFields) => JSON.stringify(normalizeMacro(macro));
  const known = new Set(personal.map(signature));
  return macros.filter((item) => {
    const key = signature(item);
    if (known.has(key)) return false;
    known.add(key);
    return true;
  });
}
