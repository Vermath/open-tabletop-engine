import type { RollableTable } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import Editor from "./rollable-table-editor.js";
import { probabilityLabel, tableOdds, validTableEntry } from "./rollable-table-odds.js";
import { exportTablePreset, parseTablePreset } from "./rollable-table-preset.js";
import { TablePreview } from "./rollable-table-preview.js";
import { tableStarters } from "./rollable-table-starters.js";
import { RollableTablesPanel, tableEdits } from "./rollable-tables-panel.js";
import { choice, validTableChoice } from "./table-collection-preferences.js";
import { maxPresetBytes, readPresetFile } from "./tabular-preset.js";

const entry = (text: string, weight = 1) => ({ text, weight });
const publicTable: RollableTable = {
  id: "town", campaignId: "campaign", name: "Town", category: "rumor", visibility: "public",
  entries: [entry("River", 2), entry("Shore")], createdAt: "1", updatedAt: "1",
};
const secret: RollableTable = { ...publicTable, id: "priv", name: "Hidden", visibility: "gm_only", entries: [entry("Never show")] };

describe("weighted table preparation", () => {
  it("leaves projected rows alone on a rename and includes deliberate row edits", () => {
    const draft = {
      name: "In town", visibility: publicTable.visibility, category: publicTable.category,
      entries: publicTable.entries.map(row => ({ ...row })),
    };
    expect(tableEdits(publicTable, draft)).toEqual({ name: "In town", category: "rumor", visibility: "public" });
    const linked = { ...draft, entries: [{ ...draft.entries[0]!, link: { kind: "journal" as const, id: "clue" } }, draft.entries[1]!] };
    expect(tableEdits(publicTable, linked)).toEqual(linked);
    expect(tableEdits({ ...publicTable, ...linked }, draft)).toEqual(draft);
    expect(tableEdits(publicTable, { ...draft, entries: [entry("Shore")] })).toHaveProperty("entries");
    expect(tableEdits(publicTable, { ...draft, entries: [entry("River", 1), entry("Shore")] })).toHaveProperty("entries");
  });

  it("detects headered CSV and TSV, preserves valid quoting and supports either order without headers", () => {
    expect(parseTablePreset('\uFEFFWeight,Result\r\n2,"Red, blue"\r\n3,"A ""bell""\r\nrings."\r\n')).toEqual([
      entry("Red, blue", 2), entry('A "bell"\nrings.', 3),
    ]);
    expect(parseTablePreset("entry\tweight\nAmber\t5\nSpruce\t")).toEqual([entry("Amber", 5), entry("Spruce")]);
    expect(parseTablePreset("2,Clock\n3,Spring")).toEqual([entry("Clock", 2), entry("Spring", 3)]);
    expect(parseTablePreset("Clock\t2\nSpring\t3")).toEqual([entry("Clock", 2), entry("Spring", 3)]);
    expect(parseTablePreset("text\nSalt\n\nTin", "csv")).toEqual([entry("Salt"), entry("Tin")]);
  });

  it("accepts a plain list, optional weights, punctuation and explicit overrides", () => {
    expect(parseTablePreset("Rock, sand and shells\n\n Torch | 4 \n 2 | Bell\n")).toEqual([
      entry("Rock, sand and shells"), entry("Torch", 4), entry("Bell", 2),
    ]);
    expect(parseTablePreset("Parchment, 4", "list")).toEqual([entry("Parchment, 4")]);
    expect(parseTablePreset("   \r\n ")).toEqual([]);
  });

  it("converts inclusive, contiguous d6 and d100 ranges, including 00, without expanding all faces", () => {
    expect(parseTablePreset("d6\n1–2 | Chalk\n3–5 | Wax\n6 | A lantern")).toEqual([entry("Chalk", 2), entry("Wax", 3), entry("A lantern")]);
    expect(parseTablePreset("d%\n01–25 Copper\n26-98: Silver\n99—00 | Gold")).toEqual([entry("Copper", 25), entry("Silver", 73), entry("Gold", 2)]);
    expect(parseTablePreset("1-4 A\n5 B")).toEqual([entry("A", 4), entry("B")]);
    for (const line of ["d6\n1–2 First\n4–6 Last", "d6\n1–3 First\n3–6 Last", "d6\n1–5 Short", "d0\n1 A", "d10001\n1–10001 Bad"]) {
      expect(() => parseTablePreset(line)).toThrow();
    }
  });

  it("reports malformed, inconsistent or oversized input before applying anything", () => {
    for (const bad of [
      "result,weight\n", "weight\n2", "text,other\nBad,1", "result,weight\n\"unterminated,1",
      "result,weight\nA,2,extra", "a | 1 | 2", "a | 0", "a | 1.1", "result,weight\nTea,1e2",
      "result,weight\n,2", "\t2", "result,weight\nX,10001", "w".repeat(501),
      Array.from({ length: 101 }, (_, i) => String(i)).join("\n"), "木".repeat(Math.ceil(maxPresetBytes / 3)),
    ]) expect(() => parseTablePreset(bad, bad.startsWith("weight") ? "csv" : "auto"), bad.slice(0, 30)).toThrow();
    expect(validTableEntry(entry("X".repeat(500), 10000))).toBe(true);
    for (const example of [entry("", 1), entry(" ", 1), entry("X", 1.5), entry("X", 10001)]) expect(validTableEntry(example)).toBe(false);
  });

  it("round-trips formula-like data, invisible prefixes, apostrophes and multiline text with CSV and TSV", () => {
    const labels = ["=SUM(A1)", "+1", "-8", "@map", "＝A", "＋A", "＠x", "－x", "'=Dawn", "'Bell", "\u200B=Leak", 'a,b"\t\nnext'];
    const rows = labels.map((label, i) => entry(label, i + 1));
    for (const format of ["csv", "tsv"] as const) {
      const exported = exportTablePreset(rows, format);
      for (const label of labels.slice(0, -1)) expect(exported).toContain("\"'" + label + '"');
      expect(parseTablePreset(exported)).toEqual(rows);
    }
  });

  it("limits files before reading and allows repair after a load error", async () => {
    const text = vi.fn();
    await expect(readPresetFile({ size: maxPresetBytes + 1, text } as unknown as File)).rejects.toThrow(/256 KiB/);
    expect(text).not.toHaveBeenCalled();
    await expect(readPresetFile(new File([" "], "empty.txt"))).rejects.toThrow(/empty/);
    expect(await readPresetFile(new File(["hello"], "Hello.CSV"))).toEqual({ format: "csv", source: "hello" });
  });

  it("combines repeated results by canonical spelling and retains disjoint ranges and exact tickets", () => {
    const odds = tableOdds([entry("Hélix", 4), entry("Candle", 2), entry(" He\u0301lix ", 1), entry("")]);
    expect(odds).toEqual({ total: 7, incomplete: 1, duplicates: 1, outcomes: [
      { text: "Hélix", weight: 5, chance: "71.43%", ranges: ["1–4", "7"] },
      { text: "Candle", weight: 2, chance: "28.57%", ranges: ["5–6"] },
    ] });
    expect(probabilityLabel(1, 1_000_000)).toBe("<0.01%");
    expect(probabilityLabel(999_999, 1_000_000)).toBe(">99.99%");
    expect(probabilityLabel(1, 1)).toBe("100%");
  });

  it("offers nine distinct d20 tables across three genres and all supported categories", () => {
    const tables = tableStarters.flatMap(({ tables }) => tables);
    expect(new Set(tables.map((table) => table.name))).toHaveLength(9);
    for (const group of tableStarters) {
      expect(group.tables.map((row) => row.category)).toEqual(["loot", "encounter", "rumor"]);
      for (const table of group.tables) {
        expect(tableOdds(table.entries)).toMatchObject({ total: 20, incomplete: 0, duplicates: 0 });
        expect(parseTablePreset(exportTablePreset(table.entries, "csv"))).toEqual(table.entries);
      }
    }
  });
});

describe("table views", () => {
  it("restores a reviewed mix without auto-posting and blocks missing or reclassified tables", () => {
    const primary = choice(publicTable), second = choice(secret);
    const mix = { primary, setup: { mode: "Mix", second } };
    expect(validTableChoice(mix)).toBe(true);
    for (const setup of [
      { mode: "Mix", second: secret }, { mode: "Mix", second, third: second }, { mode: "Mix", second: primary },
      { mode: "Mix", third: second }, { mode: "Unique", count: 8 }, { mode: "One", second },
      { mode: "Unique", count: 2, entries: [] }, { mode: "One", audience: "public" },
    ]) expect(validTableChoice({ primary, setup })).toBe(false);
    const mutate = vi.fn(), setItem = vi.fn();
    const panel = (tables: RollableTable[], canManage = true) => renderToStaticMarkup(
      <RollableTablesPanel choiceKey="picker" tables={tables} expanded onExpand={vi.fn()} canDraw canManage={canManage} mutate={mutate} />,
    );
    let saved = JSON.stringify(mix);
    vi.stubGlobal("localStorage", { getItem: () => saved, setItem });
    try {
      const ready = panel([secret, publicTable]);
      expect(ready).toContain("Draw GM only");
      expect(ready).not.toContain("Draw to chat");
      expect(ready).toContain("Second table");
      for (const blocked of [
        panel([publicTable]), panel([secret, publicTable], false), panel([publicTable, { ...secret, visibility: "public" }]),
      ]) {
        expect(blocked).toContain("Choose again before drawing");
        expect(blocked).not.toContain("Draw to chat");
      }
      expect(panel([secret, publicTable], false)).not.toMatch(/Hidden|Never show|priv/);
      const changed = panel([{ ...publicTable, visibility: "gm_only" }, secret]);
      expect(changed).toContain("Choose a table to continue");
      expect(changed).not.toMatch(/Draw to chat|Draw GM only/);
      saved = JSON.stringify({ primary, setup: { mode: "Unique", count: 2 } });
      expect(panel([secret, publicTable])).toContain("Different results");
      expect(mutate).not.toHaveBeenCalled();
      expect(setItem).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });

  it("omits private options and manager actions from a player's draw panel", () => {
    const panel = (canManage: boolean, canDraw: boolean) => renderToStaticMarkup(
      <RollableTablesPanel tables={[secret, publicTable]} expanded onExpand={vi.fn()} canDraw={canDraw} canManage={canManage} mutate={async () => undefined} />,
    );
    expect(panel(false, false)).toBe("");
    const player = panel(false, true);
    for (const text of ["Town", "Draw to chat", "Odds", "Unique"]) expect(player).toContain(text);
    for (const text of ["Hidden", "Never show", "Draw GM only", "Mix", "New table", "Edit table", "Delete table"]) expect(player).not.toContain(text);
    const manager = panel(true, true);
    for (const text of ["Hidden", "Mix", "Draw GM only", "New table"]) expect(manager).toContain(text);
    expect(manager).not.toContain("Draw to chat");
  });

  it("shows exact weighted ranges as text, escapes HTML and preserves a read-only view", () => {
    const html = renderToStaticMarkup(<TablePreview entries={[entry("<script>"), entry("Second", 3)]} heading="Odds" />);
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("Roll 2–4");
    expect(html).toContain("75%");
    const preview = renderToStaticMarkup(<Editor active readOnly source={publicTable} changed={false} busy={false} close={vi.fn()} save={vi.fn()} error="" />);
    expect(preview).toContain("Public table");
    expect(preview).not.toContain("Save table");
    expect(preview).not.toContain("Export CSV");
  });

  it("keeps a stale draft readable, exportable and unsavable until a fresh definition is loaded", () => {
    const html = renderToStaticMarkup(<Editor active readOnly={false} source={secret} changed loadLatest={vi.fn()} busy={false} close={vi.fn()} save={vi.fn()} error="" />);
    expect(html).toContain("Never show");
    expect(html).toContain("Export CSV");
    expect(html).toContain("Load latest table");
    expect(html).toMatch(/<button type="submit"[^>]*disabled=""[^>]*>Save table/);
  });
});
