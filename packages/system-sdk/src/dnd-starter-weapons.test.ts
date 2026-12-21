import { dndStrikeDamage } from "@open-tabletop/api-contracts/dnd-gear";
import { expect, it } from "vitest";
import {
  dnd5eSrdApplyCharacterOrigins, dnd5eSrdCharacterTemplate, dnd5eSrdCompendiumEntry,
  dnd5eSrdQuickRolls, previewDnd5eSrdCharacterOrigins, type Dnd5eSrdCharacterOriginOptions,
} from "./index.js";
import { timestampedFixture } from "./test-fixtures.js";

const choices: Record<string, Dnd5eSrdCharacterOriginOptions> = {
  fighter: { classSkillProficiencies: ["acrobatics", "perception"], weaponMasteryChoices: ["greatsword", "flail", "longbow"], fightingStyle: "defense" },
  paladin: { classSkillProficiencies: ["insight", "medicine"], weaponMasteryChoices: ["longsword", "javelin"],
    classEquipmentChoices: { "holy-symbol": "holy-symbol-amulet" }, classPreparedSpellChoices: ["bless", "cure-wounds"] },
  ranger: { classSkillProficiencies: ["insight", "perception", "survival"], weaponMasteryChoices: ["longbow", "scimitar"],
    classPreparedSpellChoices: ["alarm", "goodberry"] },
  rogue: { classSkillProficiencies: ["acrobatics", "deception", "investigation", "stealth"], weaponMasteryChoices: ["shortbow", "shortsword"],
    rogueExpertiseChoices: ["acrobatics", "deception"], classLanguageChoices: ["abyssal"] },
};

it.each([
  ["fighter", "equipment-a", "equipment-a", "greatsword"],
  ["fighter", "equipment-b", "equipment-a", "scimitar"],
  ["paladin", "equipment-a", "equipment-a", "longsword"],
  ["ranger", "equipment-a", "equipment-a", "longbow"],
  ["rogue", "equipment-a", "equipment-a", "shortbow"],
  ["rogue", "gold", "equipment-a", "spear"],
  ["fighter", "gold", "gold", ""],
])("readies a matching preview and strike for %s with %s and Soldier %s", (id, classEquipmentPackageId, backgroundEquipmentPackageId, ready) => {
  const template = dnd5eSrdCharacterTemplate(id)!;
  const options = {
    backgroundId: "soldier", speciesId: "orc", abilityScoreIncreases: { strength: 2, dexterity: 1 },
    originLanguageChoices: ["draconic", "elvish"], backgroundToolProficiencyChoice: "dice-set",
    classEquipmentPackageId, backgroundEquipmentPackageId, ...choices[id],
  };
  const preview = previewDnd5eSrdCharacterOrigins(template, options);
  expect(preview.issues).toEqual([]);
  const build = dnd5eSrdApplyCharacterOrigins(template, options);
  expect(preview.proposedItems).toEqual(build.items);
  const scope = { campaignId: "table", systemId: template.systemId };
  const actor = timestampedFixture({ ...scope, id: "hero", type: "character", name: id, permissions: {}, data: build.data });
  const items = build.items.map((grant, i) => {
    const entry = dnd5eSrdCompendiumEntry(grant.entryId)!;
    if (entry.data.category !== "weapon") expect(grant.data?.equipped).toBeUndefined();
    return timestampedFixture({ ...scope, id: "gear-" + i, actorId: actor.id, type: entry.type, name: entry.name,
      data: { ...entry.data, ...grant.data, compendiumId: entry.id, quantity: grant.quantity ?? 1 } });
  });
  const weapons = build.items.filter(item => dnd5eSrdCompendiumEntry(item.entryId)?.data.category === "weapon");
  if (!ready) {
    expect(weapons).toEqual([]);
    expect(preview.derived?.details.equipment).toEqual([]);
    return;
  }
  const equipped = weapons.filter(item => item.data?.equipped === true);
  expect(equipped).toMatchObject([{ entryId: ready, data: { startingEquipment: { kind: classEquipmentPackageId === "gold" ? "background" : "class" } } }]);
  const weapon = items[build.items.indexOf(equipped[0]!)]!;
  expect(preview.derived?.details.equipment.filter(item => item.equipped).map(item => item.name)).toEqual([weapon.name]);
  const rolls = dnd5eSrdQuickRolls(actor, items);
  const attack = rolls.find(roll => roll.id === "item-" + weapon.id + "-attack")!;
  expect(preview.derived?.details.actions).toContainEqual(expect.objectContaining({ label: attack.label, formula: attack.formula }));
  expect(dndStrikeDamage(actor.id, attack, items, rolls)?.damage.id).toBe("item-" + weapon.id + "-damage");
});
