import type { Actor, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  dnd5eSrdCalculationExplanation, dnd5eSrdCharacterTemplate, dnd5eSrdCompendiumEntry,
  dnd5eSrdInitiativeFormula, dnd5eSrdInitiativeRoll, dnd5eSrdMonsterActorData, dnd5eSrdSheet,
  previewDnd5eSrdCharacterOrigins, resolveDnd5eSrdAction
} from "./index.js";
import { timestampedFixture } from "./test-fixtures.js";

function hero(data: Record<string, unknown> = {}): Actor {
  return timestampedFixture({
    id: "hero", campaignId: "camp", systemId: "dnd-5e-srd", ownerUserId: "player",
    name: "Scout", type: "character" as const, permissions: {}, data: { attributes: { dexterity: 14 }, ...data }
  });
}

function gear(entryId: string): Item {
  const entry = dnd5eSrdCompendiumEntry(entryId)!;
  return timestampedFixture({
    id: `private-${entryId}`, campaignId: "camp", systemId: "dnd-5e-srd", actorId: "hero",
    type: "item" as const, name: entry.name, data: { ...entry.data, equipped: true }
  });
}

function initiative(actor: Actor, items: Item[] = []) {
  return dnd5eSrdCalculationExplanation(actor, items).fields.find((field) => field.id === "initiative")!;
}

describe("D&D initiative", () => {
  it("shows Criminal's Alert bonus in creation, sheet, calculation and resolved action", () => {
    const preview = previewDnd5eSrdCharacterOrigins(dnd5eSrdCharacterTemplate("fighter")!, {
      backgroundId: "criminal", speciesId: "orc", abilityScoreIncreases: { dexterity: 2, constitution: 1 },
      standardArrayAssignment: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 },
      classSkillProficiencies: ["athletics", "perception"], originLanguageChoices: ["draconic", "elvish"], classLanguageChoices: [],
      classEquipmentPackageId: "equipment-a", backgroundEquipmentPackageId: "equipment-a",
      weaponMasteryChoices: ["greatsword", "handaxe", "flail"], fightingStyle: "defense"
    });
    expect(preview.issues).toEqual([]);
    expect(preview.derived?.details?.initiative).toBe("1d20+5");
    const actor = hero(preview.proposedData);
    const roll = dnd5eSrdSheet(actor).quickRolls.find((row) => row.id === "initiative")!;
    expect(roll).toMatchObject({ formula: "1d20+5", metadata: { alertBonus: 2 } });
    expect(initiative(actor).terms).toContainEqual(expect.objectContaining({ signedValue: 2, source: expect.objectContaining({ name: "Alert" }) }));
    expect(resolveDnd5eSrdAction({ actor, roll }).rolls[0]?.formula).toBe("1d20+5");
  });

  it("adds proficiency just once at total character level and preserves exact monster bonuses", () => {
    const classes = [{ className: "Rogue", level: 11 }, { className: "Barbarian", level: 6 }];
    const actor = hero({ classes, feats: ["Alert", "alert"], features: ["Feral Instinct"] });
    expect(dnd5eSrdInitiativeRoll(actor)).toMatchObject({ formula: "1d20+8", metadata: { alertBonus: 6 } });
    expect(dnd5eSrdInitiativeRoll(hero({ background: "Criminal", conditions: ["alert"] })).formula).toBe("1d20+2");
    const monster = hero({ ...dnd5eSrdMonsterActorData("aboleth"), feats: ["Alert"] });
    expect(dnd5eSrdInitiativeRoll(monster)).toMatchObject({ formula: "1d20+7", metadata: { statBlockBonus: 7 } });
    expect(dnd5eSrdInitiativeRoll(monster).metadata).not.toHaveProperty("alertBonus");
  });

  it("grants Feral Instinct at Barbarian 7 and combines it with Champion and conditions without stacking", () => {
    const classes = [{ className: "Fighter", level: 3 }, { className: "Barbarian", level: 7 }];
    const feral = dnd5eSrdInitiativeRoll(hero({ classes }));
    expect(feral).toMatchObject({ formula: "2d20kh1+2", metadata: { feature: "Feral Instinct" } });
    expect(dnd5eSrdInitiativeFormula(feral, true)).toBe("1d20+2");
    const actor = hero({ classes, subclasses: { Fighter: "Champion" }, feats: ["Alert"],
      conditions: ["invisible", "poisoned", { id: "exhaustion", level: 2 }] });
    const cancelled = dnd5eSrdInitiativeRoll(actor);
    expect(cancelled).toMatchObject({
      formula: "1d20+2",
      metadata: { d20Mode: "normal", advantageSources: ["Remarkable Athlete", "Feral Instinct", "Invisible"],
        disadvantageSources: ["Poisoned"], alertBonus: 4, conditionPenalty: -4 }
    });
    expect(initiative(actor).terms[0]?.label).toMatch(/Remarkable Athlete.*Feral Instinct.*Invisible.*Poisoned/);
    expect(dnd5eSrdInitiativeFormula(cancelled, true)).toBe("1d20+2");
  });

  it("honors incapacitation including inherited effects and adds surprise only once", () => {
    expect(dnd5eSrdInitiativeFormula(dnd5eSrdInitiativeRoll(hero()), true)).toBe("2d20kl1+2");
    for (const condition of ["incapacitated", "stunned", "paralyzed", "unconscious"]) {
      const roll = dnd5eSrdInitiativeRoll(hero({ conditions: [condition] }));
      expect(roll).toMatchObject({ formula: "2d20kl1+2", metadata: { conditionSources: [condition] } });
      expect(dnd5eSrdInitiativeFormula(roll, true)).toBe("2d20kl1+2");
    }
  });

  it("uses active gear only, keeping its identity in the private calculation", () => {
    const rod = gear("rod-of-alertness"), shield = gear("sentinel-shield"), weapon = gear("weapon-of-warning");
    const actor = hero({ attunedItemIds: [rod.id, weapon.id] });
    expect(dnd5eSrdInitiativeRoll(hero(), [rod, weapon]).formula).toBe("1d20+2");
    for (const item of [rod, shield, weapon]) {
      const roll = dnd5eSrdInitiativeRoll(actor, [item]);
      expect(roll).toMatchObject({ formula: "2d20kh1+2", metadata: { advantageSources: ["Equipped item"] } });
      expect(JSON.stringify(roll)).not.toContain(item.id);
      expect(JSON.stringify(roll)).not.toContain(item.name);
      expect(dnd5eSrdSheet(actor, [item]).quickRolls.find((row) => row.id === "initiative")).toEqual(roll);
      expect(initiative(actor, [item]).terms).toContainEqual(expect.objectContaining({ source: expect.objectContaining({ id: item.id, name: item.name }) }));
    }
    expect(dnd5eSrdInitiativeRoll(actor, [
      { ...rod, data: { ...rod.data, equipped: false } }, { ...shield, data: { ...shield.data, quantity: 0 } },
      { ...weapon, actorId: "other" }, { ...shield, campaignId: "other" }
    ]).formula).toBe("1d20+2");
    expect(dnd5eSrdInitiativeRoll(hero({ conditions: ["poisoned"] }), [shield]).formula).toBe("1d20+2");
  });
});
