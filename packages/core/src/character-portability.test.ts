import { describe, expect, it } from "vitest";
import { canTranslateCharacterFile, supportsCharacterFiles } from "./character-file-systems.js";
import { projectCharacterDraft } from "./character-portability.js";

describe("portable character projection", () => {
  it("permits same-system moves or a reviewed conversion between the two fantasy systems", () => {
    expect(canTranslateCharacterFile("mystic-noir", "mystic-noir")).toBe(true);
    expect(canTranslateCharacterFile("dnd-5e-srd", "generic-fantasy")).toBe(true);
    expect(canTranslateCharacterFile("generic-fantasy", "dnd-5e-srd")).toBe(true);
    expect(canTranslateCharacterFile("mystic-noir", "stellar-frontiers")).toBe(false);
    expect(canTranslateCharacterFile("custom", "custom")).toBe(false);
    expect(supportsCharacterFiles()).toBe(false);
  });

  it("keeps comparisons separate and excludes arbitrary nested payloads, override intent and identity", () => {
    const result = projectCharacterDraft({
      name: " Ari ", id: "source", ownerUserId: "source", permissions: { hidden: ["source"] },
      data: {
        level: "3", armorClass: 19, proficiencyBonus: 6, effectiveSpeed: 20,
        armorClassIntent: { reason: "source" }, calculationOverrides: ["source"],
        hp: { current: 3, max: 8, memo: "source" }, hitDice: { current: 1, max: 3, size: "d10", nested: "source" },
        attributes: { strength: 12, password: "source" },
        spellcasting: { cantrips: ["fire-bolt"], source: "source", ability: "source" },
        resources: JSON.parse('{"constructor":{"current":1},"__proto__":{"max":2},"focus":{"max":2,"current":0,"recovery":"short","memo":"source"}}')
      },
      items: [{ entryId: "dagger", attuned: true, equipped: true, ownerUserId: "source" }],
      conditions: [{ id: "prone", note: "source" }]
    }, "dnd-5e-srd");
    expect(result.draft).toEqual({
      name: "Ari", calculated: { armorClass: 19, proficiencyBonus: 6, effectiveSpeed: 20 },
      data: {
        level: 3, hp: { current: 3, max: 8 }, hitDice: { current: 1, max: 3, size: "d10" },
        attributes: { strength: 12 }, cantrips: ["fire-bolt"], resources: { focus: { max: 2, current: 0, recovery: "short" } }
      },
      items: [{ entryId: "dagger", quantity: 1, equipped: true }], conditions: ["prone"]
    });
    expect(result.omitted).toEqual(expect.arrayContaining(["resources", "armorClassIntent", "calculationOverrides"]));
    expect(JSON.stringify(result.draft)).not.toContain('"source"');
  });

  it("bounds lists before catalog work and never infers a quantity from invalid input", () => {
    expect(() => projectCharacterDraft({ name: "Kit", items: Array(257).fill("torch") }, "generic-fantasy")).toThrow(/256/);
    expect(() => projectCharacterDraft({ name: "Kit", conditions: Array(65).fill("prone") }, "dnd-5e-srd")).toThrow(/64/);
    const result = projectCharacterDraft({ name: "Kit", items: [{ entryId: "torch", quantity: -1 }] }, "generic-fantasy");
    expect(result.draft.items).toEqual([]);
    expect(result.omitted).toContain("items");
  });
});

describe("portable training and carried links", () => {
  const project = (data: Record<string, unknown>, items?: unknown[]) =>
    projectCharacterDraft({ name: "Arden", data, items }, "dnd-5e-srd");

  it("filters nested state, keeps the order of classes and remaps only file-local links", () => {
    const { draft, omitted } = project({
      class: "rogue", level: 4,
      classes: [{ className: "Rogue", level: 3, id: "PRIVATE" }, { className: "Warlock", level: 1 }],
      hitDicePools: [{ className: "Rogue", current: 2, custom: "PRIVATE" }, { className: "Warlock", current: 0 }],
      pactSlots: { level1: { current: 0, max: 1, hidden: "PRIVATE" } },
      weaponMasteries: [{ weaponId: "dagger", grant: "PRIVATE" }, { className: "Rogue", weaponId: "itm_PRIVATE" }],
      subclasses: { Rogue: "thief", Warlock: "campaign-item:PRIVATE" },
    }, [
      { entryId: "shortbow", ammunitionIndex: 2 }, { entryId: "itm_PRIVATE" },
      { entryId: "arrows", parentIndex: 3, parentItemId: "PRIVATE", ammunitionSpent: 3 },
      { entryId: "quiver" }, { entryId: "arrows", parentIndex: 1 },
      { entryId: "light", spellcastingClass: "bard", prepared: true, classSpell: true, alwaysPrepared: true, cost: 0 },
    ]);
    expect(draft.data).toMatchObject({
      class: "Rogue", subclasses: { Rogue: "thief" }, weaponMasteriesByClass: { Rogue: ["dagger"] },
      classes: [{ className: "Rogue", level: 3 }, { className: "Warlock", level: 1 }],
      hitDicePools: [{ className: "Rogue", current: 2 }, { className: "Warlock", current: 0 }],
      pactSlots: { level1: { current: 0, max: 1 } },
    });
    expect(draft.items).toEqual([
      { entryId: "shortbow", quantity: 1, ammunitionIndex: 1 }, { entryId: "arrows", quantity: 1, parentIndex: 2 },
      { entryId: "quiver", quantity: 1 }, { entryId: "arrows", quantity: 1 },
      { entryId: "light", quantity: 1, spellcastingClass: "Bard", prepared: true },
    ]);
    expect(omitted).toContain("inventory links");
    expect(JSON.stringify(draft)).not.toMatch(/PRIVATE|alwaysPrepared|ammunitionSpent/);
    expect(projectCharacterDraft(draft, "dnd-5e-srd").draft).toEqual(draft);
  });

  it("cannot silently flatten class splits, invent a class, or move more dice than earned", () => {
    const rogue = { className: "Rogue", level: 3 };
    expect(() => project({ classes: [rogue, rogue] })).toThrow(/each class once/);
    expect(() => project({ level: 4, classes: [rogue] })).toThrow(/add up/);
    expect(() => project({ classes: [rogue, { className: "Local class", level: 1 }] })).toThrow(/campaign rules/);
    expect(() => project({ classes: [rogue], hitDicePools: [{ ...rogue, current: 4 }] })).toThrow(/remaining dice/);
  });
});
