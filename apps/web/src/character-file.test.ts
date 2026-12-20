import { describe, expect, it } from "vitest";
import { characterCsvExample, maxCharacterFileBytes, parseCharacterFile } from "./character-file.js";

const dnd = "dnd-5e-srd";
const portable = {
  format: "open-tabletop.character", version: 1, systemId: dnd, name: "Rain", calculated: { armorClass: 14, proficiencyBonus: 2 },
  data: { class: "Wizard", level: 2, species: "Elf", attributes: { intelligence: 16 }, hp: { current: 9, max: 12 } },
  items: [{ entryId: "dagger", quantity: 1, equipped: true }], conditions: ["prone"]
};

describe("character file adapters", () => {
  it("reads a portable file and keeps ownership and version data out of the draft", () => {
    const { draft, warnings } = parseCharacterFile(JSON.stringify({ ...portable, ownerUserId: "former" }), dnd);
    const { format, version, systemId, ...fields } = portable;
    expect(draft).toEqual(fields);
    expect(warnings).toContainEqual(expect.stringContaining("Ownership"));
  });

  it("previews supported cross-system conversions and refuses unrelated ranks", () => {
    const source = JSON.stringify(portable);
    const result = parseCharacterFile(source, "generic-fantasy");
    expect(result.draft.data).toMatchObject({ class: "Wizard", level: 2 });
    expect(result.draft.data).not.toHaveProperty("species");
    expect(result.draft.calculated).toEqual({});
    expect(result.warnings.join(" ")).toMatch(/Converting.*species/);
    expect(() => parseCharacterFile(source, "mystic-noir")).toThrow(/game with that system/);
    expect(() => parseCharacterFile(JSON.stringify({ ...portable, version: 2 }), dnd)).toThrow(/version 1/);
    expect(() => parseCharacterFile(JSON.stringify({ ...portable, calculated: [] }), dnd)).toThrow(/version 1/);
    expect(() => parseCharacterFile(JSON.stringify({ ...portable, actor: { name: "Other" } }), dnd)).toThrow(/version 1/);
  });

  it("accepts wrapped and flat JSON, namespaced spell pools and item references without sending source metadata", () => {
    const wrapped = {
      actor: { id: "PRIVATE", name: "Frost", data: {
        class: "Wizard", level: 3, hp: { current: 2, max: 15 }, abilities: { intelligence: 16 },
        spellbook: [{ name: "Fire Bolt", description: "PRIVATE" }], spellSlots: { "1": { current: 2, max: 3, extra: "PRIVATE" } },
        armorClass: 20, armorClassIntent: { reason: "PRIVATE" }, gmNotes: "PRIVATE"
      } },
      items: [{ id: "PRIVATE", data: { compendiumId: "dagger", quantity: 2, equipped: true, gmNotes: "PRIVATE" } }],
      conditions: [{ id: "prone", appliedBy: "PRIVATE" }]
    };
    const { draft } = parseCharacterFile(JSON.stringify(wrapped), dnd);
    expect(JSON.stringify(draft)).not.toContain("PRIVATE");
    expect(draft).toMatchObject({
      name: "Frost", calculated: { armorClass: 20 }, conditions: ["prone"],
      items: [{ entryId: "dagger", quantity: 2, equipped: true }],
      data: { attributes: { intelligence: 16 }, spellbook: ["Fire Bolt"], spellSlots: { "1": { current: 2, max: 3 } } }
    });
    expect(parseCharacterFile('{"name":"Frost","level":2,"class":"Fighter"}', dnd).draft.data).toEqual({ level: 2, class: "Fighter" });
  });

  it("carries XP while excluding local item IDs and flagging condition stacks and attunement", () => {
    const source = parseCharacterFile(JSON.stringify({
      name: "Violet", xp: 5650,
      items: [{ id: "itm_PRIVATE", name: "Custom gear" }, { entryId: "dagger", attuned: true }, "campaign-item:PRIVATE"],
      conditions: [{ id: "exhaustion", level: 2 }]
    }), dnd);
    expect(source.draft.data.xp).toBe(5650);
    expect(source.draft.items).toEqual([{ entryId: "dagger", quantity: 1 }]);
    expect(source.warnings.join(" ")).toMatch(/condition levels.*attunement/);
    expect(JSON.stringify(source)).not.toContain("PRIVATE");
    expect(parseCharacterFile("name,xp,level\nViolet,5650,4", dnd).draft.data.xp).toBe(5650);
  });

  it("reads a locally exported attribute list and drops comments and unrelated rows", () => {
    const attributes = [
      { name: "character_name", current: "Topaz" }, { name: "class", current: "Ranger" }, { name: "level", current: "4" },
      { name: "hp", current: "0", max: "25" }, { name: "DEX", current: "15" }, { name: "Armor Class", value: 18 },
      { name: "notes", current: "PRIVATE" }
    ];
    for (const file of [attributes, { attributes }, { attribs: attributes }]) {
      const source = parseCharacterFile(JSON.stringify(file), dnd);
      expect(source.draft).toMatchObject({
        name: "Topaz", calculated: { armorClass: 18 }, data: { hp: { current: 0, max: 25 }, attributes: { dexterity: 15 }, level: 4 }
      });
      expect(source.warnings).toContainEqual(expect.stringContaining("1 unrecognized sheet field"));
      expect(JSON.stringify(source)).not.toContain("PRIVATE");
    }
  });

  it("reads quoted CSV with BOM, newlines, escaped quotes and commas", () => {
    const source = parseCharacterFile('\uFEFFname,hp,hp_max,str,notes\r\n"West, ""Crow""",0,10,14,"a\nb"\r\n', dnd);
    expect(source.draft).toMatchObject({
      name: 'West, "Crow"', data: { hp: { current: 0, max: 10 }, attributes: { strength: 14 } }
    });
  });

  it.each(["dnd-5e-srd", "generic-fantasy", "stellar-frontiers", "mystic-noir"])("ships a valid %s spreadsheet example", (systemId) => {
    const source = parseCharacterFile(characterCsvExample(systemId), systemId);
    expect(source.warnings).toEqual([]);
    expect(source.draft.data.level ?? source.draft.data.rank).toBe(2);
  });

  it.each([
    ["name,hp\nRowan,2\nFinch,3", "one character row"],
    ["name,hp\nRowan", "same number"],
    ["name,HP,Hit Points\nRowan,5,6", "Duplicate"],
    ["name,hp\nRowan,=6+4", "Formulas"],
    ['name,hp\n"Rowan,4', "quoted"],
    ['{"name":"Empty","notes":"Only comments"}', "No supported"],
    ['{"_id":"a","type":"character","system":{"attributes":{}}}', "Import Foundry documents"],
    ["https://example.test/characters/example", "local files"],
    ["x".repeat(maxCharacterFileBytes + 1), "2 MB"]
  ])("rejects an invalid source (%#)", (source, message) => {
    expect(() => parseCharacterFile(source, dnd)).toThrow(message);
  });
});
