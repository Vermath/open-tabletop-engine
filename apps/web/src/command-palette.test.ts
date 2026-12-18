import { describe, expect, it, vi } from "vitest";
import { campaignRecordPaletteCommands, filterPaletteCommands, fuzzyScore, movePaletteIndex, paletteDiceFormula, palettePinKey, paletteResults, parsePinnedTools, type PaletteCommand } from "./command-palette.js";

import { toolCommands } from "./tool-commands.js";

const commands: PaletteCommand[] = [
  { id: "ws-live", label: "Go to Live Table", section: "Workspace", keywords: "play board map" },
  { id: "ws-prep", label: "Go to Prep", section: "Workspace", keywords: "scenes assets journals" },
  { id: "scene-vault", label: "Open scene: Vault Entry", section: "Scenes" },
  { id: "scene-crypt", label: "Open scene: Crypt of Embers", section: "Scenes" },
  { id: "theme", label: "Switch theme", section: "Actions", keywords: "midnight ember appearance" }
];

describe("palette dice formula detection", () => {
  it("recognizes bare formulas", () => {
    expect(paletteDiceFormula("1d20+5")).toBe("1d20+5");
    expect(paletteDiceFormula("2d6 + 3")).toBe("2d6 + 3");
    expect(paletteDiceFormula("d20")).toBe("d20");
    expect(paletteDiceFormula("4d6+1d8+2")).toBe("4d6+1d8+2");
  });

  it("strips roll command prefixes", () => {
    expect(paletteDiceFormula("/roll 2d6")).toBe("2d6");
    expect(paletteDiceFormula("/r 1d20+5")).toBe("1d20+5");
  });

  it("rejects plain text and empty queries", () => {
    expect(paletteDiceFormula("vault")).toBe(null);
    expect(paletteDiceFormula("")).toBe(null);
    expect(paletteDiceFormula("d")).toBe(null);
    expect(paletteDiceFormula("20+5")).toBe(null);
  });
});

describe("fuzzy scoring", () => {
  it("matches subsequences and rejects non-matches", () => {
    expect(fuzzyScore("vlt", "vault entry")).not.toBe(null);
    expect(fuzzyScore("xyz", "vault entry")).toBe(null);
  });

  it("ranks word-start and adjacent matches higher", () => {
    const wordStart = fuzzyScore("vault", "open scene: vault entry");
    const scattered = fuzzyScore("vault", "very animated ultra long title");
    expect(wordStart).not.toBe(null);
    expect(scattered).not.toBe(null);
    expect(wordStart!).toBeGreaterThan(scattered!);
  });
});

describe("palette filtering", () => {
  it("returns everything for an empty query", () => {
    expect(filterPaletteCommands(commands, "")).toHaveLength(commands.length);
  });

  it("filters and ranks by label", () => {
    const results = filterPaletteCommands(commands, "vault");
    expect(results[0]?.id).toBe("scene-vault");
  });

  it("matches keywords", () => {
    const results = filterPaletteCommands(commands, "ember");
    const ids = results.map((command) => command.id);
    expect(ids).toContain("theme");
    expect(ids).toContain("scene-crypt");
  });

  it("drops commands that do not match", () => {
    const results = filterPaletteCommands(commands, "journals");
    expect(results.map((command) => command.id)).toEqual(["ws-prep"]);
  });
});

describe("palette index movement", () => {
  it("wraps in both directions", () => {
    expect(movePaletteIndex(0, 1, 3)).toBe(1);
    expect(movePaletteIndex(2, 1, 3)).toBe(0);
    expect(movePaletteIndex(0, -1, 3)).toBe(2);
  });

  it("stays at zero for empty lists", () => {
    expect(movePaletteIndex(5, 1, 0)).toBe(0);
  });
});

describe("campaign-scale record commands", () => {
  const actors = Array.from({ length: 120 }, (_, index) => ({ id: `actor-${index}`, name: `Actor ${index}` }));
  const journals = Array.from({ length: 80 }, (_, index) => ({ id: `journal-${index}`, title: `Journal ${index}`, tags: ["large-campaign"] }));

  it("keeps every accessible actor and journal searchable", () => {
    const commands = campaignRecordPaletteCommands({ actors, journals, includeJournals: true });
    expect(commands).toHaveLength(200);
    expect(filterPaletteCommands(commands, "Actor 119").map((command) => command.id)).toContain("actor:actor-119");
    expect(filterPaletteCommands(commands, "Journal 79").map((command) => command.id)).toContain("journal:journal-79");
  });

  it("does not expose prep-only journal commands to roles without prep access", () => {
    const commands = campaignRecordPaletteCommands({ actors, journals, includeJournals: false });
    expect(commands).toHaveLength(120);
    expect(commands.some((command) => command.id.startsWith("journal:"))).toBe(false);
  });
});

describe("quick access and privacy", () => {
  const context = {
    mode: "live", prep: true, local: false, hasPermission: () => true, focused: false,
    showPanel: vi.fn(), createCharacter: vi.fn(), importMap: vi.fn(), soundboard: vi.fn(),
    shortcuts: vi.fn(), importCharacter: vi.fn(), geometry: vi.fn(), dungeon: vi.fn(),
  } as const;
  const tools = toolCommands(context);

  it.each(["live", "prep"] as const)("opens the %s Journal for a shared notes search", (mode) => {
    const showPanel = vi.fn();
    const commands = toolCommands({ ...context, mode, prep: mode === "prep", showPanel });
    const [match] = filterPaletteCommands(commands, "shared notes");
    expect(match?.id).toBe("tool:journal");
    match?.open?.();
    expect(showPanel).toHaveBeenCalledWith(mode, "journal");
  });

  it("opens the named fog library only from a connected seat with reveal permission", () => {
    const fogPresets = vi.fn();
    const commands = (local: boolean, canReveal: boolean) => toolCommands({
      ...context, local, fogPresets, hasPermission: (name) => name !== "token.reveal" || canReveal
    }).find(({ id }) => id === "tool:fog-presets");
    expect(commands(true, true)).toBeUndefined();
    expect(commands(false, false)).toBeUndefined();
    commands(false, true)?.open?.();
    expect(fogPresets).toHaveBeenCalledOnce();
  });

  it.each(["adv+5", "dis", "4d6kh3", "3d8dl", "1d%", "1d20r1!", "2d6+1d4-4"])("shares dice grammar for %s and shows the audience", (formula) => {
    expect(paletteResults(tools, formula, "", [], "GM only")[0]).toMatchObject({ id: "roll:" + formula, hint: "GM only" });
    expect(paletteResults(tools, formula, "", []).some((entry) => entry.id.startsWith("roll:"))).toBe(false);
    expect(paletteResults(tools, formula, "Tools", [], "Public").some((entry) => entry.id.startsWith("roll:"))).toBe(false);
  });

  it.each(["/gmroll d20", "/r /gmroll d20", "1d20+@str", "/roll /r 1d20", "1001d8", "d0", "d", "2+1"])("never turns %s into a direct roll", (formula) => {
    expect(paletteDiceFormula(formula)).toBe(null);
  });

  it("only remembers tool ids and respects the current seat and campaign", () => {
    const pins = parsePinnedTools('["tool:sessions","roll:1d20","macro:hidden","actor:name","tool:sessions",null,"tool:combat"]');
    expect(pins).toEqual(["tool:sessions", "tool:combat"]);
    expect(parsePinnedTools("{")).toEqual([]);
    expect(palettePinKey("a:b", "c")).not.toBe(palettePinKey("a", "b:c"));
    expect(paletteResults(tools, "", "", pins).slice(0, 2).map(({ id }) => id)).toEqual(pins);
    const player = toolCommands({ ...context, prep: false, hasPermission: () => false, dungeon: undefined, geometry: undefined });
    const available = paletteResults(player, "", "", pins);
    expect(available[0]?.id).toBe("tool:combat");
    expect(available.map((entry) => entry.id)).not.toContain("tool:sessions");
    expect(available.some(({ id }) => /dungeon|geometry|import-|soundboard|create-|chat/.test(id))).toBe(false);
  });

  it("finds natural search terms, matching labels before incidental keywords", () => {
    const names = [...tools, { id: "act", label: "Select actor: Éowyn", section: "Actors" }];
    expect(filterPaletteCommands(names, "eowyn")[0]?.id).toBe("act");
    expect(filterPaletteCommands(names, "lighting dynamic")[0]?.id).toBe("tool:geometry");
    expect(filterPaletteCommands(names, "pdf")[0]?.id).toBe("tool:handouts");
    expect(filterPaletteCommands(names, "character sheet")[0]?.id).toBe("tool:actors");
    expect(context.showPanel).not.toHaveBeenCalled();
    expect(context.dungeon).not.toHaveBeenCalled();
    filterPaletteCommands(names, "rsvp")[0]?.open?.();
    expect(context.showPanel).toHaveBeenCalledWith("prep", "sessions");
  });

  it("keeps available panels in the current workspace and excludes server imports from local play", () => {
    const local = toolCommands({ ...context, mode: "prep", local: true });
    expect(local.some(({ id }) => /soundboard|import-/.test(id))).toBe(false);
    expect(local.find(({ id }) => id === "tool:handouts")?.keywords).not.toContain("pdf");
    local.find(({ id }) => id === "tool:actors")?.open?.();
    expect(context.showPanel).toHaveBeenCalledWith("prep", "actors");
    local.find(({ id }) => id === "tool:combat")?.open?.();
    expect(context.showPanel).toHaveBeenCalledWith("live", "combat");
  });
});
