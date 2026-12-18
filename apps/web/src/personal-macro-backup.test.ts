import { afterEach, describe, expect, it, vi } from "vitest";
import { addPersonalMacros, personalLibrary, personalLimit, readPersonalMacros, repairPersonalLibrary, updatePersonalMacros, type MacroEntry } from "./dice-macro-state.js";
import { personalMacroBackup, readMacroBackup, reviewMacroBackup } from "./personal-macro-backup.js";

const entry: MacroEntry = {
  scope: "device", id: "original", updatedAt: "2026-12-01T12:00:00Z",
  name: "Hidden watch", formula: "/gmroll 1d20+@ask.bonus", visibility: "gm_only",
};
const backup = personalMacroBackup([entry]);
const file = (value: unknown) => new Blob([JSON.stringify(value)]);

function setup() {
  const storage = new Map<string, string>();
  const write = vi.fn((key: string, value: string) => storage.set(key, value));
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: write });
  return { storage, write };
}

afterEach(() => vi.unstubAllGlobals());

describe("personal macro files", () => {
  it("only exports formulas, names and audiences from this device", async () => {
    const exported = personalMacroBackup([entry, { ...entry, scope: "campaign", name: "Shared" }]);
    expect(exported.macros).toEqual([{ name: entry.name, formula: entry.formula, visibility: entry.visibility }]);
    expect(await readMacroBackup(file(exported))).toEqual(exported.macros);
  });

  it("refuses a different format, bogus syntax, damaged audience, unsafe public roll or an oversized file", async () => {
    for (const value of [null, {}, { ...backup, version: 2 }, { ...backup, macros: [] },
      { ...backup, macros: [entry, { ...entry, formula: "@any.property" }] },
      { ...backup, macros: [{ ...entry, visibility: "private" }] },
      { ...backup, macros: [{ ...entry, visibility: "public" }] },
      { ...backup, macros: Array(personalLimit + 1).fill(entry) },
    ]) await expect(readMacroBackup(file(value))).rejects.toThrow();
    const text = vi.fn();
    await expect(readMacroBackup({ size: 2 ** 22, text })).rejects.toThrow("2 MB");
    expect(text).not.toHaveBeenCalled();
  });

  it("keeps originals, creates new IDs, skips repeated entries and writes the whole selection once", async () => {
    const { write } = setup();
    updatePersonalMacros("local", undefined, entry);
    const original = readPersonalMacros("local");
    const copy = { ...entry, id: "injected", scope: "campaign", formula: "1d8", actorId: "secret" };
    const values = await readMacroBackup(file({ ...backup, macros: [entry, copy, copy, { ...entry, name: "Second" }] }));
    const additions = reviewMacroBackup(values, original);
    expect(additions).toHaveLength(2);
    write.mockClear();
    addPersonalMacros("local", original, additions);
    expect(write).toHaveBeenCalledOnce();
    const current = readPersonalMacros("local");
    expect(current).toHaveLength(3);
    expect(current[0]).toMatchObject({ name: entry.name, formula: "1d8", scope: "device", visibility: "gm_only" });
    expect(current[2]).toEqual(original[0]);
    expect(new Set(current.map((row) => row.id)).size).toBe(3);
    expect(write.mock.calls[0]?.[1]).not.toMatch(/injected|secret/);
    expect(reviewMacroBackup(values, current)).toEqual([]);
  });

  it("leaves storage alone after a competing edit, damaged local record, invalid entry or limit error", () => {
    const { write, storage } = setup();
    storage.set("local", JSON.stringify([entry]));
    expect(() => addPersonalMacros("local", [], [entry])).toThrow("changed");
    const original = readPersonalMacros("local");
    expect(() => addPersonalMacros("local", original, Array(personalLimit).fill(entry))).toThrow("limit");
    expect(() => addPersonalMacros("local", original, [entry, { ...entry, name: "" }])).toThrow();
    storage.set("local", JSON.stringify([entry, null]));
    expect(() => addPersonalMacros("local", original, [entry])).toThrow("unreadable");
    expect(write).not.toHaveBeenCalled();
  });

  it("preserves unsupported or unreadable files and repairs only an exact reviewed copy", () => {
    const { write, storage } = setup();
    for (const damaged of ["", "{", "null", '{"version":99}', JSON.stringify([entry, entry])]) {
      storage.set("local", damaged);
      expect(personalLibrary("local").damaged).toBe(damaged);
      expect(() => addPersonalMacros("local", [], [entry])).toThrow("repair");
      expect(() => updatePersonalMacros("local", undefined, entry)).toThrow("repair");
      storage.set("local", damaged + " ");
      expect(() => repairPersonalLibrary("local", damaged)).toThrow("changed");
    }
    expect(write).not.toHaveBeenCalled();
    storage.set("local", "{");
    repairPersonalLibrary("local", "{");
    expect(personalLibrary("local")).toEqual({ entries: [] });
    expect(() => repairPersonalLibrary("local", "{")).toThrow("changed");
  });

  it("does not report success when storage drops a save, import or repair", () => {
    const { write, storage } = setup();
    write.mockImplementation(() => storage);
    expect(() => updatePersonalMacros("local", undefined, entry)).toThrow("could not save");
    expect(() => addPersonalMacros("local", [], [entry])).toThrow("could not save");
    storage.set("local", "malformed");
    expect(() => repairPersonalLibrary("local", "malformed")).toThrow("could not save");
    expect(storage.get("local")).toBe("malformed");
    vi.stubGlobal("localStorage", undefined);
    expect(personalLibrary("local")).toEqual({ entries: [], blocked: true });
  });
});
