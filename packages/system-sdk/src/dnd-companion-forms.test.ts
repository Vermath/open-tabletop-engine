import type { Actor, DndControlledCreatureCreateRequest, Item } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  dnd5eSrdCompendiumEntry, dnd5eSrdMonsterActorData, dnd5eSrdQuickRolls, dnd5eSrdSheet,
  dndControlledCreatureActionHandoff, dndControlledCreatureHandoffRequestErrors,
} from "./index.js";
import { timestampedFixture } from "./test-fixtures.js";

function review(spell: string, level?: number) {
  const actor: Actor = timestampedFixture({
    id: "caster", type: "character", campaignId: "table", systemId: "dnd-5e-srd", name: "Itzel", ownerUserId: "player",
    data: { class: spell === "find-steed" ? "Paladin" : "Wizard", level: 13, attributes: { intelligence: 18, charisma: 16 } }, permissions: {},
  });
  const item: Item = timestampedFixture({
    id: "granted", actorId: actor.id, campaignId: actor.campaignId, systemId: actor.systemId,
    name: "Renamed spell", type: "spell", data: { ...dnd5eSrdCompendiumEntry(spell)!.data, prepared: true },
  });
  const roll = dnd5eSrdQuickRolls(actor, [item]).find((row) => row.id === "spell-granted-effect");
  expect(roll).toBeDefined();
  const handoff = dndControlledCreatureActionHandoff({
    actor, items: [item], roll: roll!, spellSlotLevel: level, sceneId: "scene", controllerUserId: "player",
    token: { x: 50, y: 50, width: 50, height: 50, disposition: "friendly" },
  })!;
  const request = structuredClone(handoff.prefill) as DndControlledCreatureCreateRequest;
  expect(handoff.forms?.length).toBeGreaterThan(0);
  expect(dndControlledCreatureHandoffRequestErrors(handoff, request)).toEqual([]);
  return { actor, handoff, request };
}

describe("Reviewed companion stat blocks", () => {
  it("offers all eleven familiar forms and the other CR 0 beasts without attacks or changes to the catalog", () => {
    const { actor, handoff, request } = review("find-familiar");
    const original = dnd5eSrdMonsterActorData("owl");
    const forms = handoff.forms!;
    expect(forms.map(({ id }) => id)).toEqual(expect.arrayContaining([
      "bat", "cat", "frog", "hawk", "lizard", "octopus", "owl", "rat", "raven", "spider", "weasel", "badger",
    ]));
    expect(forms.map(({ id }) => id)).not.toContain("wolf");
    for (const form of forms) expect(form.data).toMatchObject({ xp: 0, challengeRating: "0", monster: { statBlock: { actions: [] } } });
    const owl = forms.find(({ id }) => id === "owl")!;
    request.actor.name = "Clover";
    request.actor.data = structuredClone(owl.data);
    const statBlock = (request.actor.data.monster as { statBlock: Record<string, unknown> }).statBlock;
    statBlock.creatureType = "Fiend";
    expect(dndControlledCreatureHandoffRequestErrors(handoff, request)).toEqual([]);
    const sheet = dnd5eSrdSheet({ ...actor, ...request.actor });
    expect(sheet.data).toMatchObject({ armorClass: owl.data.armorClass, monster: { statBlock: { speed: "5 ft., Fly 60 ft." } } });
    expect(sheet.quickRolls.some((row) => /attack|damage/i.test(row.label))).toBe(false);
    statBlock.creatureType = "Giant";
    expect(dndControlledCreatureHandoffRequestErrors(handoff, request)).toEqual([expect.stringContaining("creature types")]);
    statBlock.creatureType = "Fey";
    request.actor.data.hp = { current: 80, max: 80 };
    expect(dndControlledCreatureHandoffRequestErrors(handoff, request)).toEqual([expect.stringContaining("stat block changed")]);
    expect(dnd5eSrdMonsterActorData("owl")).toEqual(original);
  });

  it("binds the steed's spirit and slam damage to the approved slot", () => {
    const { actor, handoff, request } = review("find-steed", 4);
    request.actor.data = handoff.forms!.find((option) => option.name === "Fey steed")!.data;
    expect(dndControlledCreatureHandoffRequestErrors(handoff, request)).toEqual([]);
    const sheet = dnd5eSrdSheet({ ...actor, ...request.actor });
    expect(sheet.data).toMatchObject({ armorClass: 14, hp: { max: 45 }, monster: { statBlock: { speed: "60 ft., Fly 60 ft." } } });
    expect(sheet.quickRolls).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "Otherworldly Slam Attack", formula: "1d20+8" }),
      expect.objectContaining({ label: "Otherworldly Slam Damage", formula: "1d8+4", metadata: expect.objectContaining({ damageType: "psychic" }) }),
    ]));
    expect(review("find-steed").request.actor.data).toMatchObject({ armorClass: 12, hp: { max: 25 }, monster: { statBlock: { speed: "60 ft." } } });
  });

  it("binds Rend and the reviewed breath type, DC and dragon defenses to the caster's stats", () => {
    const { actor, handoff, request } = review("summon-dragon", 7);
    request.actor.data = handoff.forms!.find(({ id }) => id === "dragon-cold")!.data;
    expect(dndControlledCreatureHandoffRequestErrors(handoff, request)).toEqual([]);
    expect(request.actor.data).toMatchObject({
      hp: { current: 70, max: 70 }, armorClass: 21, resistances: ["acid", "cold", "fire", "lightning", "poison"],
      monster: { statBlock: { actions: [
        { name: "Rend", damageFormula: "1d6+11", attackBonus: 9 },
        { name: "Breath Weapon", damageType: "cold", save: { ability: "dexterity", dc: 17, success: "half" } },
      ] } },
    });
    const sheet = dnd5eSrdSheet({ ...actor, ...request.actor });
    expect(sheet.quickRolls.map((row) => row.label)).toContain("Rend Attack");
    expect(sheet.data.monsterMultiattack).toMatchObject({
      remaining: 4, next: ["monster-rend-attack", "monster-breath-weapon-damage"],
    });
  });
});
