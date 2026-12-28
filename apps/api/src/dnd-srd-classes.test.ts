import type { DndControlledCreatureCreateRequest } from "@open-tabletop/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "./fixtures/legacy-build-app.js";
import { createSrdGame, endDndControlledCreature, injectPreparedDndControlledAction } from "./fixtures/srd-game.js";
import { MemoryStateStore } from "./store.js";

const authHeaders = { "x-user-id": "usr_demo_gm" };
let app: Awaited<ReturnType<typeof buildApp>>;
let store: MemoryStateStore;
let srd: ReturnType<typeof createSrdGame>;

// Isolate each class so every durable mutation clones only its own campaign.
beforeEach(async () => {
  store = new MemoryStateStore();
  app = await buildApp({ store });
  srd = createSrdGame(app, store);
});
afterEach(async () => { await app?.close(); });

describe("D&D SRD class progression", () => {
  it("applies species traits, origin choices and background restrictions", async () => {
    const dwarfFighter = await srd.createCharacter({ templateId: "fighter", name: "SRD Dwarf Fighter", ownerUserId: "usr_demo_player", speciesId: "dwarf" });
    expect(dwarfFighter.statusCode).toBe(200);
    expect(dwarfFighter.json().actor.data.hp).toEqual({ current: 13, max: 13 });
    expect(dwarfFighter.json().sheet.quickRolls).toEqual(expect.arrayContaining([expect.objectContaining({ id: "species-dwarf-stonecunning", metadata: expect.objectContaining({ rangeFt: 60 }) })]));
    const stonecunning = await srd.roll(dwarfFighter.json().actor.id, { rollId: "species-dwarf-stonecunning", consumeResources: true });
    expect(stonecunning.statusCode).toBe(200);
    expect(stonecunning.json().usage.consumed).toEqual([{ type: "resource", key: "stonecunning", label: "Stonecunning", amount: 1, remaining: 1 }]);

    const dragonbornFighter = await srd.createCharacter({ templateId: "fighter", name: "SRD Dragonborn Fighter", ownerUserId: "usr_demo_player", speciesId: "dragonborn" });
    expect(dragonbornFighter.statusCode).toBe(200);
    const dragonbornAdvance = await srd.advance(dragonbornFighter.json().actor.id, "fighter", 5);
    expect(dragonbornAdvance.json().actor.data.resources).toEqual(expect.objectContaining({ breathWeapon: { current: 2, max: 3, recovery: "long" }, draconicFlight: { current: 1, max: 1, recovery: "long" } }));
    expect(dragonbornAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "species-dragonborn-breath-weapon", formula: "2d10", metadata: expect.objectContaining({ save: expect.objectContaining({ ability: "dexterity", dc: 13 }) }) }),
        expect.objectContaining({ id: "species-draconic-flight", formula: "0", metadata: expect.objectContaining({ flySpeed: 30 }) })
      ])
    );
    const dragonbornBreath = await srd.roll(dragonbornFighter.json().actor.id, { rollId: "species-dragonborn-breath-weapon", consumeResources: true });
    expect(dragonbornBreath.statusCode).toBe(200);
    expect(dragonbornBreath.json().usage.consumed).toEqual([{ type: "resource", key: "breathWeapon", label: "Breath Weapon", amount: 1, remaining: 1 }]);

    const humanFighter = await srd.createCharacter({ templateId: "fighter", name: "SRD Human Fighter", ownerUserId: "usr_demo_player", speciesId: "human", skillProficiency: "perception", originFeat: "Skilled" });
    expect(humanFighter.statusCode).toBe(200);
    expect(humanFighter.json().actor.data.origin).toEqual(expect.objectContaining({ speciesId: "human", humanSkillProficiency: "perception", humanOriginFeat: "Skilled", resourceful: true }));
    expect(humanFighter.json().actor.data.skillProficiencies).toEqual(["athletics", "intimidation", "perception"]);
    expect(humanFighter.json().actor.data.feats).toEqual(["Savage Attacker", "Skilled"]);
    expect(humanFighter.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "species-human-resourceful", formula: "0", metadata: expect.objectContaining({ grants: "Heroic Inspiration" }) }),
        expect.objectContaining({ id: "species-human-skillful", formula: "0", metadata: expect.objectContaining({ skillProficiency: "perception", selected: true }) }),
        expect.objectContaining({ id: "species-human-versatile", formula: "0", metadata: expect.objectContaining({ originFeat: "Skilled" }) }),
        expect.objectContaining({ id: "skill-perception", formula: "1d20+2" })
      ])
    );
    const humanLongRest = await srd.rest(humanFighter.json().actor.id, { restType: "long" });
    expect(humanLongRest.statusCode).toBe(200);
    expect(humanLongRest.json().actor.data.heroicInspiration).toBe(true);
    expect(humanLongRest.json().rest.recovered).toEqual(expect.objectContaining({ heroicInspiration: true }));

    const highElfWizard = await srd.createCharacter({ templateId: "wizard", name: "SRD High Elf Wizard", ownerUserId: "usr_demo_player", speciesId: "elf", elfLineage: "high", elfCantrip: "minor-illusion", speciesSpellcastingAbility: "charisma" });
    expect(highElfWizard.statusCode).toBe(200);
    expect(highElfWizard.json().actor.data.origin).toEqual(
      expect.objectContaining({
        speciesId: "elf",
        elfLineage: "high-elf",
        elfCantrip: "minor-illusion",
        elfLevel3Spell: "detect-magic",
        elfLevel5Spell: "misty-step",
        speciesSpellcastingAbility: "charisma"
      })
    );
    expect(highElfWizard.json().items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: "Minor Illusion", data: expect.objectContaining({ trait: "Elven Lineage", speciesSpell: true, spellcastingAbility: "charisma" }) }),
        expect.objectContaining({ name: "Detect Magic", data: expect.objectContaining({ minimumCharacterLevel: 3, speciesSpellResource: "elfLineageLevel3" }) }),
        expect.objectContaining({ name: "Misty Step", data: expect.objectContaining({ minimumCharacterLevel: 5, speciesSpellResource: "elfLineageLevel5" }) })
      ])
    );
    expect(highElfWizard.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "species-elf-elven-lineage", metadata: expect.objectContaining({ lineage: "high-elf", cantrip: "minor-illusion" }) }),
        expect.objectContaining({ id: "species-elf-fey-ancestry", formula: "0" }),
        expect.objectContaining({ id: "species-elf-trance", formula: "0" }),
        expect.objectContaining({ label: "Minor Illusion Effect", formula: "0" })
      ])
    );

    const halflingRogue = await srd.createCharacter({ templateId: "rogue", name: "SRD Halfling Rogue", ownerUserId: "usr_demo_player", speciesId: "halfling" });
    expect(halflingRogue.statusCode).toBe(200);
    expect(halflingRogue.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "species-halfling-luck", formula: "0" }),
        expect.objectContaining({ id: "species-halfling-brave", formula: "0" }),
        expect.objectContaining({ id: "species-halfling-nimbleness", formula: "0" }),
        expect.objectContaining({ id: "species-halfling-naturally-stealthy", formula: "0" })
      ])
    );

    const invalidOrigin = await srd.createCharacter({
      templateId: "wizard",
      backgroundId: "criminal",
      abilityScoreIncreases: { strength: 2, constitution: 1 }
    });
    expect(invalidOrigin.statusCode).toBe(400);
    expect(invalidOrigin.json().message).toContain("Criminal ability increases");
  });

  it("recovers wizard spell slots and overchannels as an Evoker", async () => {
    const seedWizardSpellcasting = (actorId: string) => {
      const actor = store.state.actors.find((candidate) => candidate.id === actorId);
      if (!actor) throw new Error(`Missing Wizard test actor: ${actorId}`);
      actor.data = {
        ...actor.data,
        spellcasting: {
          className: "Wizard",
          ability: "intelligence",
          preparedSpellCapacity: 4,
          preparedSpellCapacityLevel: 1,
          preparedSpells: ["burning-hands", "detect-magic", "magic-missile", "shield"],
          spellbookSpells: ["alarm", "burning-hands", "charm-person", "detect-magic", "magic-missile", "shield"],
          changeTiming: "long-rest"
        }
      };
    };

    const wizard = await srd.createCharacter({ templateId: "wizard", name: "SRD Wizard", ownerUserId: "usr_demo_player" });
    expect(wizard.statusCode, wizard.body).toBe(200);
    expect(wizard.json().actor.data).toEqual(
      expect.objectContaining({
        features: expect.arrayContaining(["Spellcasting", "Ritual Adept", "Arcane Recovery"]),
        resources: { arcaneRecovery: { current: 1, max: 1, recovery: "long" } },
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } }
      })
    );
    seedWizardSpellcasting(wizard.json().actor.id);
    const storedWizard = store.state.actors.find((actor) => actor.id === wizard.json().actor.id)!;
    storedWizard.data = { ...storedWizard.data, spellSlots: { level1: { current: 0, max: 2, recovery: "long" } } };
    const arcaneRecoveryRest = await srd.rest(wizard.json().actor.id, { restType: "short", arcaneRecovery: { level1: 1 } });
    expect(arcaneRecoveryRest.statusCode).toBe(200);
    expect(arcaneRecoveryRest.json().rest.recovered).toEqual(
      expect.objectContaining({
        spellSlots: { level1: 1 },
        arcaneRecovery: { totalLevels: 1, limit: 1 },
        resourcesSpent: { arcaneRecovery: 1 }
      })
    );
    expect(arcaneRecoveryRest.json().actor.data.resources).toEqual({ arcaneRecovery: { current: 0, max: 1, recovery: "long" } });
    expect(arcaneRecoveryRest.json().actor.data.spellSlots).toEqual({ level1: { current: 1, max: 2, recovery: "long" } });
    const depletedArcaneRecovery = await srd.rest(wizard.json().actor.id, { restType: "short", arcaneRecovery: { level1: 1 } });
    expect(depletedArcaneRecovery.statusCode).toBe(200);
    expect(depletedArcaneRecovery.json()).toEqual(
      expect.objectContaining({
        status: "blocked",
        blockers: expect.arrayContaining([expect.objectContaining({ message: expect.stringContaining("Arcane Recovery is unavailable") })])
      })
    );
    const wizardLongRest = await srd.rest(wizard.json().actor.id, { restType: "long" });
    expect(wizardLongRest.statusCode).toBe(200);
    expect(wizardLongRest.json().actor.data.resources).toEqual({ arcaneRecovery: { current: 1, max: 1, recovery: "long" } });
    expect(wizardLongRest.json().actor.data.spellSlots).toEqual({ level1: { current: 2, max: 2, recovery: "long" } });

    const levelFourteenWizard = await srd.createCharacter({ templateId: "wizard", name: "SRD Level Fourteen Evoker", ownerUserId: "usr_demo_player" });
    expect(levelFourteenWizard.statusCode).toBe(200);
    seedWizardSpellcasting(levelFourteenWizard.json().actor.id);
    const levelFourteenWizardAdvance = await srd.advance(levelFourteenWizard.json().actor.id, "wizard", 14);
    expect(levelFourteenWizardAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 14,
        features: expect.arrayContaining(["Evoker", "Potent Cantrip", "Sculpt Spells", "Empowered Evocation", "Overchannel"]),
        resources: expect.objectContaining({ overchannel: { current: 1, max: 1, recovery: "long" } })
      })
    );
    expect(levelFourteenWizardAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-evoker-potent-cantrip", formula: "0", metadata: expect.objectContaining({ saveDc: 16 }) }),
        expect.objectContaining({ id: "feature-evoker-sculpt-spells", formula: "0", metadata: expect.objectContaining({ protectedCreatureCountFormula: "1 + spell level" }) }),
        expect.objectContaining({ id: "feature-evoker-empowered-evocation", formula: "3", metadata: expect.objectContaining({ damageBonus: 3 }) }),
        expect.objectContaining({ id: "feature-evoker-overchannel", formula: "0", metadata: expect.objectContaining({ resource: "overchannel", maximizesDamageDice: true }) }),
        expect.objectContaining({ label: "Fire Bolt Damage", formula: "3d10+3" })
      ])
    );
    const overchannelRoll = await srd.roll(levelFourteenWizard.json().actor.id, { rollId: "feature-evoker-overchannel", consumeResources: true });
    expect(overchannelRoll.statusCode).toBe(200);
    expect(overchannelRoll.json().roll.formula).toBe("0");
    expect(overchannelRoll.json().usage.consumed).toEqual([{ type: "resource", key: "overchannel", label: "Overchannel", amount: 1, remaining: 0 }]);
  });

  it("spends and recovers Rage and resolves Berserker attacks", async () => {
    const barbarian = await srd.createCharacter({ templateId: "barbarian", name: "SRD Barbarian", ownerUserId: "usr_demo_player" });
    expect(barbarian.statusCode).toBe(200);
    expect(barbarian.json().actor.data).toEqual(
      expect.objectContaining({
        features: ["Rage", "Unarmored Defense", "Weapon Mastery"],
        hitDice: { current: 1, max: 1, size: "d12" },
        resources: { rage: { current: 2, max: 2, recovery: "short" } },
        saveProficiencies: ["strength", "constitution"]
      })
    );
    expect(barbarian.json().sheet.inventory.map((item: { name: string }) => item.name)).toEqual(["Spear"]);
    expect(barbarian.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "save-strength", formula: "1d20+5" }),
        expect.objectContaining({ id: "feature-rage", formula: "0", metadata: expect.objectContaining({ resource: "rage", damageBonus: 2, damageBonusRollId: "feature-rage-damage-bonus" }) }),
        expect.objectContaining({ id: "feature-rage-damage-bonus", formula: "2", metadata: expect.objectContaining({ bonusDamage: 2, damageType: "Weapon" }) })
      ])
    );

    const levelFiveBarbarian = await srd.createCharacter({ templateId: "barbarian", name: "SRD Level Five Barbarian", ownerUserId: "usr_demo_player" });
    expect(levelFiveBarbarian.statusCode).toBe(200);
    const levelFiveBarbarianAdvance = await srd.advance(levelFiveBarbarian.json().actor.id, "barbarian", 5);
    expect(levelFiveBarbarianAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 5,
        features: expect.arrayContaining(["Rage", "Danger Sense", "Reckless Attack", "Path of the Berserker", "Frenzy", "Extra Attack", "Fast Movement"]),
        resources: { rage: { current: 2, max: 3, recovery: "short" } },
        combat: expect.objectContaining({ attacksPerAction: 2, fastMovement: { bonusFt: 10, armorRestriction: "not wearing Heavy armor" } })
      })
    );
    expect(levelFiveBarbarianAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "save-dexterity", formula: "2d20kh1+1", metadata: expect.objectContaining({ d20Mode: "advantage", advantageSources: ["Danger Sense"], disadvantageSources: [], advantage: true, feature: "Danger Sense", exceptConditions: ["Incapacitated"] }) }),
        expect.objectContaining({ id: "feature-reckless-attack", formula: "0", metadata: expect.objectContaining({ drawback: "attack rolls against you have Advantage during that time" }) }),
        expect.objectContaining({ id: "feature-berserker-frenzy-damage", formula: "2d6", metadata: expect.objectContaining({ diceEqualToRageDamageBonus: 2, requires: ["Rage active", "Reckless Attack"] }) }),
        expect.objectContaining({ id: "feature-rage-damage-bonus", formula: "2", metadata: expect.objectContaining({ bonusDamage: 2 }) })
      ])
    );
    const levelFourteenBarbarian = await srd.createCharacter({ templateId: "barbarian", name: "SRD Level Fourteen Berserker", ownerUserId: "usr_demo_player" });
    expect(levelFourteenBarbarian.statusCode).toBe(200);
    const levelFourteenBarbarianAdvance = await srd.advance(levelFourteenBarbarian.json().actor.id, "barbarian", 14);
    expect(levelFourteenBarbarianAdvance.json().actor.data.features).toEqual(expect.arrayContaining(["Mindless Rage", "Retaliation", "Intimidating Presence"]));
    expect(levelFourteenBarbarianAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-berserker-frenzy-damage", formula: "3d6", metadata: expect.objectContaining({ diceEqualToRageDamageBonus: 3 }) }),
        expect.objectContaining({ id: "feature-berserker-mindless-rage", formula: "0", metadata: expect.objectContaining({ immunity: ["Charmed", "Frightened"] }) }),
        expect.objectContaining({ id: "feature-berserker-retaliation", formula: "0", metadata: expect.objectContaining({ actionEconomy: "Reaction", rangeFt: 5 }) }),
        expect.objectContaining({ id: "feature-berserker-intimidating-presence", formula: "0", metadata: expect.objectContaining({ actionEconomy: "Bonus Action", area: { type: "Emanation", rangeFt: 30 }, save: expect.objectContaining({ ability: "wisdom" }) }) })
      ])
    );

    const barbarianTarget = await srd.createTarget("SRD Barbarian Target", 10);
    expect(barbarianTarget.statusCode).toBe(200);

    const rage = await srd.roll(barbarian.json().actor.id, { rollId: "feature-rage", consumeResources: true });
    expect(rage.statusCode).toBe(200);
    expect(rage.json().roll.formula).toBe("0");
    expect(rage.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-rage", metadata: expect.objectContaining({ resource: "rage", damageBonus: 2 }) }));
    expect(rage.json().usage.consumed).toEqual([{ type: "resource", key: "rage", label: "Rage", amount: 1, remaining: 1 }]);
    expect(store.state.actors.find((actor) => actor.id === barbarian.json().actor.id)?.data.resources).toEqual({ rage: { current: 1, max: 2, recovery: "short" } });

    const endFirstRage = await srd.roll(barbarian.json().actor.id, { rollId: "feature-rage-end", consumeResources: true });
    expect(endFirstRage.statusCode).toBe(200);

    const rageAgain = await srd.roll(barbarian.json().actor.id, { rollId: "feature-rage", consumeResources: true });
    expect(rageAgain.statusCode).toBe(200);
    expect(rageAgain.json().usage.consumed).toEqual([{ type: "resource", key: "rage", label: "Rage", amount: 1, remaining: 0 }]);

    const endSecondRage = await srd.roll(barbarian.json().actor.id, { rollId: "feature-rage-end", consumeResources: true });
    expect(endSecondRage.statusCode).toBe(200);

    const depletedRage = await srd.roll(barbarian.json().actor.id, { rollId: "feature-rage", consumeResources: true });
    expect(depletedRage.statusCode).toBe(409);
    expect(depletedRage.json().message).toContain("Insufficient rage");

    const barbarianShortRest = await srd.rest(barbarian.json().actor.id, { restType: "short" });
    expect(barbarianShortRest.statusCode).toBe(200);
    expect(barbarianShortRest.json().actor.data.resources).toEqual({ rage: { current: 1, max: 2, recovery: "short" } });
    expect(barbarianShortRest.json().rest.recovered.resources).toEqual(expect.objectContaining({ rage: 1 }));

    const barbarianLongRest = await srd.rest(barbarian.json().actor.id, { restType: "long" });
    expect(barbarianLongRest.statusCode).toBe(200);
    expect(barbarianLongRest.json().actor.data.resources).toEqual({ rage: { current: 2, max: 2, recovery: "short" } });

    const rageDamage = await srd.roll(levelFiveBarbarian.json().actor.id, { rollId: "feature-rage-damage-bonus", applyEffect: true, targetActorId: barbarianTarget.json().id }, authHeaders);
    expect(rageDamage.statusCode).toBe(409);
    expect(rageDamage.json().message).toContain("unsupported damage type weapon");
    expect(store.state.actors.find((actor) => actor.id === barbarianTarget.json().id)?.data.hp).toEqual({ current: 10, max: 12 });

    const recklessAttack = await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${levelFiveBarbarian.json().actor.id}/roll`,
      headers: { "x-user-id": "usr_demo_player" },
      payload: { rollId: "feature-reckless-attack" }
    });
    expect(recklessAttack.statusCode).toBe(200);
    expect(recklessAttack.json().roll.formula).toBe("0");
    expect(recklessAttack.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-reckless-attack", formula: "0", metadata: expect.objectContaining({ advantage: { attacksUsing: "Strength", until: "start of your next turn" } }) }));

    const berserkerFrenzy = await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${levelFiveBarbarian.json().actor.id}/roll`,
      headers: { "x-user-id": "usr_demo_player" },
      payload: { rollId: "feature-berserker-frenzy-damage" }
    });
    expect(berserkerFrenzy.statusCode).toBe(200);
    expect(berserkerFrenzy.json().roll.formula).toBe("2d6");
    expect(berserkerFrenzy.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-berserker-frenzy-damage", metadata: expect.objectContaining({ diceEqualToRageDamageBonus: 2 }) }));

    const intimidatingPresence = await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${levelFourteenBarbarian.json().actor.id}/roll`,
      headers: { "x-user-id": "usr_demo_player" },
      payload: { rollId: "feature-berserker-intimidating-presence" }
    });
    expect(intimidatingPresence.statusCode).toBe(200);
    expect(intimidatingPresence.json().roll.formula).toBe("0");
    expect(intimidatingPresence.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-berserker-intimidating-presence", metadata: expect.objectContaining({ restoreUse: { resource: "rage", actionRequired: false } }) }));
  });

  it("tracks Bardic Inspiration, Cutting Words and short rest recovery", async () => {
    const bard = await srd.createCharacter({ templateId: "bard", name: "SRD Bard", ownerUserId: "usr_demo_player" });
    expect(bard.statusCode).toBe(200);
    expect(bard.json().actor.data).toEqual(
      expect.objectContaining({
        features: ["Bardic Inspiration", "Spellcasting"],
        hitDice: { current: 1, max: 1, size: "d8" },
        resources: { bardicInspiration: { current: 3, max: 3, recovery: "long" } },
        saveProficiencies: ["dexterity", "charisma"],
        skillProficiencies: ["performance", "persuasion", "perception"],
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } }
      })
    );
    expect(bard.json().sheet.spells.map((item: { name: string }) => item.name)).toEqual(["Healing Word"]);
    expect(bard.json().sheet.inventory.map((item: { name: string }) => item.name)).toEqual(["Dagger"]);
    expect(bard.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "save-charisma", formula: "1d20+5" }),
        expect.objectContaining({ id: "skill-performance", formula: "1d20+5" }),
        expect.objectContaining({ id: "feature-bardic-inspiration", formula: "1d6", metadata: expect.objectContaining({ resource: "bardicInspiration", die: "d6", recovery: "long" }) }),
        expect.objectContaining({ label: "Healing Word Healing", formula: "2d4+3" })
      ])
    );

    const levelFiveBard = await srd.createCharacter({ templateId: "bard", name: "SRD Level Five Bard", ownerUserId: "usr_demo_player" });
    expect(levelFiveBard.statusCode).toBe(200);
    const levelFiveBardAdvance = await srd.advance(levelFiveBard.json().actor.id, "bard", 5);
    expect(levelFiveBardAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 5,
        features: expect.arrayContaining(["Bardic Inspiration", "Jack of All Trades", "Font of Inspiration"]),
        resources: { bardicInspiration: { current: 3, max: 3, recovery: "short" } },
        spellSlots: {
          level1: { current: 2, max: 4, recovery: "long" },
          level2: { current: 2, max: 3, recovery: "long" },
          level3: { current: 2, max: 2, recovery: "long" }
        }
      })
    );
    expect(levelFiveBardAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "skill-athletics", formula: "1d20+1", metadata: { feature: "Jack of All Trades", bonus: 1 } }),
        expect.objectContaining({ id: "feature-bardic-inspiration", formula: "1d8", metadata: expect.objectContaining({ die: "d8", recovery: "short" }) }),
        expect.objectContaining({ id: "feature-font-of-inspiration", formula: "0", metadata: expect.objectContaining({ resource: "bardicInspiration" }) }),
        expect.objectContaining({ id: "feature-lore-cutting-words", formula: "1d8", metadata: expect.objectContaining({ resource: "bardicInspiration", action: "Reaction", range: 60 }) })
      ])
    );

    const levelFourteenBard = await srd.createCharacter({ templateId: "bard", name: "SRD Level Fourteen Lore Bard", ownerUserId: "usr_demo_player" });
    expect(levelFourteenBard.statusCode).toBe(200);
    const levelFourteenBardAdvance = await srd.advance(levelFourteenBard.json().actor.id, "bard", 14);
    expect(levelFourteenBardAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 14,
        features: expect.arrayContaining(["College of Lore", "Cutting Words", "Magical Discoveries", "Peerless Skill"])
      })
    );
    expect(levelFourteenBardAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-lore-cutting-words", formula: "1d10", metadata: expect.objectContaining({ die: "d10" }) }),
        expect.objectContaining({ id: "feature-lore-magical-discoveries", formula: "0", metadata: expect.objectContaining({ spellCount: 2, maxSpellLevel: 7 }) }),
        expect.objectContaining({ id: "feature-lore-peerless-skill", formula: "1d10", metadata: expect.objectContaining({ conditionalExpenditure: expect.any(String) }) })
      ])
    );

    const bardicInspiration = await srd.roll(bard.json().actor.id, { rollId: "feature-bardic-inspiration", consumeResources: true });
    expect(bardicInspiration.statusCode).toBe(200);
    expect(bardicInspiration.json().roll.formula).toBe("1d6");
    expect(bardicInspiration.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-bardic-inspiration", metadata: expect.objectContaining({ resource: "bardicInspiration", die: "d6" }) }));
    expect(bardicInspiration.json().usage.consumed).toEqual([{ type: "resource", key: "bardicInspiration", label: "Bardic Inspiration", amount: 1, remaining: 2 }]);
    expect(store.state.actors.find((actor) => actor.id === bard.json().actor.id)?.data.resources).toEqual({ bardicInspiration: { current: 2, max: 3, recovery: "long" } });

    const storedBard = store.state.actors.find((actor) => actor.id === bard.json().actor.id)!;
    storedBard.data = { ...storedBard.data, resources: { bardicInspiration: { current: 0, max: 3, recovery: "long" } } };
    const depletedBardicInspiration = await srd.roll(bard.json().actor.id, { rollId: "feature-bardic-inspiration", consumeResources: true });
    expect(depletedBardicInspiration.statusCode).toBe(409);
    expect(depletedBardicInspiration.json().message).toContain("Insufficient bardic inspiration");

    const storedLevelFiveBard = store.state.actors.find((actor) => actor.id === levelFiveBard.json().actor.id)!;
    storedLevelFiveBard.data = {
      ...storedLevelFiveBard.data,
      resources: { bardicInspiration: { current: 4, max: 5, recovery: "short" } },
      spellSlots: {
        level1: { current: 1, max: 4, recovery: "long" },
        level2: { current: 3, max: 3, recovery: "long" },
        level3: { current: 2, max: 2, recovery: "long" }
      }
    };
    const cuttingWords = await srd.roll(levelFiveBard.json().actor.id, { rollId: "feature-lore-cutting-words", consumeResources: true });
    expect(cuttingWords.statusCode).toBe(200);
    expect(cuttingWords.json().roll.formula).toBe("1d8");
    expect(cuttingWords.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-lore-cutting-words", metadata: expect.objectContaining({ action: "Reaction", range: 60 }) }));
    expect(cuttingWords.json().usage.consumed).toEqual([{ type: "resource", key: "bardicInspiration", label: "Bardic Inspiration", amount: 1, remaining: 3 }]);
    storedLevelFiveBard.data = {
      ...storedLevelFiveBard.data,
      resources: { bardicInspiration: { current: 4, max: 5, recovery: "short" } },
      spellSlots: {
        level1: { current: 1, max: 4, recovery: "long" },
        level2: { current: 3, max: 3, recovery: "long" },
        level3: { current: 2, max: 2, recovery: "long" }
      }
    };
    const fontOfInspiration = await srd.roll(levelFiveBard.json().actor.id, { rollId: "feature-font-of-inspiration", consumeResources: true });
    expect(fontOfInspiration.statusCode).toBe(200);
    expect(fontOfInspiration.json().roll.formula).toBe("0");
    expect(fontOfInspiration.json().usage).toEqual(expect.objectContaining({ slotLevel: 1 }));
    expect(fontOfInspiration.json().usage.consumed).toEqual([{ type: "spellSlot", key: "level1", label: "Level 1 Spell Slot", amount: 1, remaining: 0 }]);
    expect(store.state.actors.find((actor) => actor.id === levelFiveBard.json().actor.id)?.data.resources).toEqual({ bardicInspiration: { current: 5, max: 5, recovery: "short" } });
    expect(store.state.actors.find((actor) => actor.id === levelFiveBard.json().actor.id)?.data.spellSlots).toEqual({
      level1: { current: 0, max: 4, recovery: "long" },
      level2: { current: 3, max: 3, recovery: "long" },
      level3: { current: 2, max: 2, recovery: "long" }
    });
    storedLevelFiveBard.data = { ...storedLevelFiveBard.data, resources: { bardicInspiration: { current: 0, max: 5, recovery: "short" } } };
    const bardShortRest = await srd.rest(levelFiveBard.json().actor.id, { restType: "short" });
    expect(bardShortRest.statusCode).toBe(200);
    expect(bardShortRest.json().actor.data.resources).toEqual({ bardicInspiration: { current: 5, max: 5, recovery: "short" } });
    expect(bardShortRest.json().rest.recovered.resources).toEqual(expect.objectContaining({ bardicInspiration: 5 }));
  });

  it("uses Lay on Hands, Divine Smite, Faithful Steed and Holy Nimbus", async () => {
    const paladin = await srd.createCharacter({ templateId: "paladin", name: "SRD Paladin", ownerUserId: "usr_demo_player" });
    expect(paladin.statusCode).toBe(200);
    expect(paladin.json().actor.data).toEqual(
      expect.objectContaining({
        features: ["Lay On Hands", "Spellcasting", "Weapon Mastery"],
        hitDice: { current: 1, max: 1, size: "d10" },
        resources: { layOnHands: { current: 5, max: 5, recovery: "long" } },
        saveProficiencies: ["wisdom", "charisma"],
        skillProficiencies: ["athletics", "persuasion"],
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } }
      })
    );
    expect(paladin.json().sheet.inventory.map((item: { name: string }) => item.name)).toEqual(["Longsword"]);
    expect(paladin.json().sheet.spells.map((item: { name: string }) => item.name)).toEqual(["Cure Wounds"]);
    expect(paladin.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "save-charisma", formula: "1d20+4" }),
        expect.objectContaining({ id: "skill-athletics", formula: "1d20+5" }),
        expect.objectContaining({ id: "feature-lay-on-hands-healing", formula: "5", metadata: expect.objectContaining({ resource: "layOnHands", pool: 5 }) })
      ])
    );

    const levelFivePaladin = await srd.createCharacter({ templateId: "paladin", name: "SRD Level Five Paladin", ownerUserId: "usr_demo_player" });
    expect(levelFivePaladin.statusCode).toBe(200);
    const levelFivePaladinAdvance = await srd.advance(levelFivePaladin.json().actor.id, "paladin", 5);
    expect(levelFivePaladinAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 5,
        features: expect.arrayContaining(["Lay On Hands", "Paladin's Smite", "Oath of Devotion", "Sacred Weapon", "Extra Attack", "Faithful Steed"]),
        resources: {
          layOnHands: { current: 5, max: 25, recovery: "long" },
          paladinsSmite: { current: 1, max: 1, recovery: "long" },
          channelDivinity: { current: 2, max: 2, recovery: "short" },
          faithfulSteed: { current: 1, max: 1, recovery: "long" }
        },
        spellSlots: {
          level1: { current: 2, max: 4, recovery: "long" },
          level2: { current: 2, max: 2, recovery: "long" }
        },
        combat: expect.objectContaining({ attacksPerAction: 2 })
      })
    );
    expect(levelFivePaladinAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-divine-smite-damage", formula: "2d8", metadata: expect.objectContaining({ freeCastResource: "paladinsSmite" }) }),
        expect.objectContaining({ id: "feature-faithful-steed", formula: "0", metadata: expect.objectContaining({ resource: "faithfulSteed" }) }),
        expect.objectContaining({ id: "feature-devotion-sacred-weapon", formula: "0", metadata: expect.objectContaining({ resource: "channelDivinity", attackBonus: 2 }) }),
        expect.objectContaining({ label: "Longsword Damage", metadata: expect.objectContaining({ activation: "on-hit", attacksPerAction: 2, feature: "Extra Attack" }) })
      ])
    );

    const levelTwentyPaladin = await srd.createCharacter({ templateId: "paladin", name: "SRD Level Twenty Devotion Paladin", ownerUserId: "usr_demo_player" });
    expect(levelTwentyPaladin.statusCode).toBe(200);
    const levelTwentyPaladinAdvance = await srd.advance(levelTwentyPaladin.json().actor.id, "paladin", 20);
    expect(levelTwentyPaladinAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 20,
        features: expect.arrayContaining(["Oath of Devotion", "Sacred Weapon", "Aura of Devotion", "Smite of Protection", "Holy Nimbus"]),
        resources: expect.objectContaining({ holyNimbus: { current: 1, max: 1, recovery: "long" } })
      })
    );
    expect(levelTwentyPaladinAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-devotion-aura", formula: "0", metadata: expect.objectContaining({ conditionImmunity: "Charmed" }) }),
        expect.objectContaining({ id: "feature-devotion-smite-of-protection", formula: "0", metadata: expect.objectContaining({ benefit: "Half Cover" }) }),
        expect.objectContaining({ id: "feature-devotion-holy-nimbus-damage", formula: "8", metadata: expect.objectContaining({ resource: "holyNimbus", damageType: "Radiant" }) })
      ])
    );

    const paladinTarget = await srd.createTarget("SRD Paladin Target", 3, "usr_demo_player");
    expect(paladinTarget.statusCode).toBe(200);

    const paladinSmiteTarget = await srd.createTarget("SRD Paladin Smite Target", 10, "usr_demo_player");
    expect(paladinSmiteTarget.statusCode).toBe(200);

    const layOnHands = await srd.roll(paladin.json().actor.id, { rollId: "feature-lay-on-hands-healing", resourceAmount: 4, consumeResources: true, applyEffect: true, targetActorId: paladinTarget.json().id });
    expect(layOnHands.statusCode).toBe(200);
    expect(layOnHands.json().roll.formula).toBe("4");
    expect(layOnHands.json().usage.consumed).toEqual([{ type: "resource", key: "layOnHands", label: "Lay On Hands", amount: 4, remaining: 1 }]);
    expect(layOnHands.json().effect).toEqual(expect.objectContaining({ type: "healing", targetActorId: paladinTarget.json().id, pool: "hp", before: 3, max: 12, amount: 4, after: 7 }));
    expect(store.state.actors.find((actor) => actor.id === paladin.json().actor.id)?.data.resources).toEqual({ layOnHands: { current: 1, max: 5, recovery: "long" } });

    const depletedLayOnHands = await srd.roll(paladin.json().actor.id, { rollId: "feature-lay-on-hands-healing", resourceAmount: 2, consumeResources: true });
    expect(depletedLayOnHands.statusCode).toBe(409);
    expect(depletedLayOnHands.json().message).toContain("Insufficient lay on hands");

    const divineSmite = await srd.roll(levelFivePaladin.json().actor.id, { rollId: "feature-divine-smite-damage", spellSlotLevel: 2, consumeResources: true, applyEffect: true, targetActorId: paladinSmiteTarget.json().id });
    expect(divineSmite.statusCode).toBe(200);
    expect(divineSmite.json().roll.formula).toBe("3d8");
    expect(divineSmite.json().usage).toEqual(expect.objectContaining({ slotLevel: 2 }));
    expect(divineSmite.json().usage.consumed).toEqual([{ type: "spellSlot", key: "level2", label: "Level 2 Spell Slot", amount: 1, remaining: 1 }]);
    expect(divineSmite.json().effect).toEqual(expect.objectContaining({ type: "damage", targetActorId: paladinSmiteTarget.json().id, pool: "hp", before: 10, max: 12 }));
    expect(store.state.actors.find((actor) => actor.id === levelFivePaladin.json().actor.id)?.data.spellSlots).toEqual({
      level1: { current: 2, max: 4, recovery: "long" },
      level2: { current: 1, max: 2, recovery: "long" }
    });

    const freeDivineSmite = await srd.roll(levelFivePaladin.json().actor.id, { rollId: "feature-divine-smite-damage", useFreeResource: true, consumeResources: true });
    expect(freeDivineSmite.statusCode).toBe(200);
    expect(freeDivineSmite.json().roll.formula).toBe("2d8");
    expect(freeDivineSmite.json().usage.consumed).toEqual([{ type: "resource", key: "paladinsSmite", label: "Paladin's Smite", amount: 1, remaining: 0 }]);

    const sacredWeapon = await srd.roll(levelFivePaladin.json().actor.id, { rollId: "feature-devotion-sacred-weapon", consumeResources: true });
    expect(sacredWeapon.statusCode).toBe(200);
    expect(sacredWeapon.json().roll.formula).toBe("0");
    expect(sacredWeapon.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-devotion-sacred-weapon", metadata: expect.objectContaining({ resource: "channelDivinity", attackBonus: 2 }) }));
    expect(sacredWeapon.json().usage.consumed).toEqual([{ type: "resource", key: "channelDivinity", label: "Channel Divinity", amount: 1, remaining: 1 }]);

    const faithfulSteed = await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${levelFivePaladin.json().actor.id}/roll`,
      headers: { ...authHeaders, "idempotency-key": "faithful-steed-prepare" },
      payload: { rollId: "feature-faithful-steed", spellSlotLevel: 2, consumeResources: true, prepare: true, controlledCreature: { sceneId: "scn_vault_entry", token: { x: 100, y: 100, width: 50, height: 50, disposition: "friendly" } } }
    });
    expect(faithfulSteed.statusCode).toBe(200);
    const faithfulSteedRequest = { ...structuredClone(faithfulSteed.json().controlledCreatureHandoff.prefill), manualReviewConfirmed: true };
    const faithfulSteedPreview = await app.inject({ method: "POST", url: "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/controlled-creatures/preview", headers: authHeaders, payload: faithfulSteedRequest });
    expect(faithfulSteedPreview.statusCode).toBe(200);
    const confirmedFaithfulSteed = await app.inject({ method: "POST", url: "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/controlled-creatures", headers: { ...authHeaders, "idempotency-key": "faithful-steed-confirm" }, payload: { request: faithfulSteedRequest, previewToken: faithfulSteedPreview.json().previewToken, expectedUpdatedAt: faithfulSteedPreview.json().requiredRevisions } });
    expect(confirmedFaithfulSteed.statusCode, confirmedFaithfulSteed.body).toBe(200);
    expect(confirmedFaithfulSteed.json().records).toEqual(expect.arrayContaining([expect.objectContaining({ controllerActorId: levelFivePaladin.json().actor.id, kind: "persistent_companion", status: "active" })]));
    expect(store.state.actors.find((actor) => actor.id === levelFivePaladin.json().actor.id)?.data.resources).toEqual({
      layOnHands: { current: 5, max: 25, recovery: "long" },
      paladinsSmite: { current: 0, max: 1, recovery: "long" },
      channelDivinity: { current: 1, max: 2, recovery: "short" },
      faithfulSteed: { current: 0, max: 1, recovery: "long" }
    });

    const paladinLongRest = await srd.rest(levelFivePaladin.json().actor.id, { restType: "long" });
    expect(paladinLongRest.statusCode).toBe(200);
    expect(paladinLongRest.json().actor.data.resources).toEqual({
      layOnHands: { current: 25, max: 25, recovery: "long" },
      paladinsSmite: { current: 1, max: 1, recovery: "long" },
      channelDivinity: { current: 2, max: 2, recovery: "short" },
      faithfulSteed: { current: 1, max: 1, recovery: "long" }
    });
    expect(paladinLongRest.json().actor.data.spellSlots).toEqual({
      level1: { current: 4, max: 4, recovery: "long" },
      level2: { current: 2, max: 2, recovery: "long" }
    });

    const holyNimbus = await srd.roll(levelTwentyPaladin.json().actor.id, { rollId: "feature-devotion-holy-nimbus-damage", consumeResources: true });
    expect(holyNimbus.statusCode).toBe(200);
    expect(holyNimbus.json().roll.formula).toBe("8");
    expect(holyNimbus.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-devotion-holy-nimbus-damage", metadata: expect.objectContaining({ resource: "holyNimbus", damageType: "Radiant" }) }));
    expect(holyNimbus.json().usage.consumed).toEqual([{ type: "resource", key: "holyNimbus", label: "Holy Nimbus", amount: 1, remaining: 0 }]);
  });

  it("uses and ends druid Wild Shape and Wild Companion forms", async () => {
    const druid = await srd.createCharacter({ templateId: "druid", name: "SRD Druid", ownerUserId: "usr_demo_player" });
    expect(druid.statusCode).toBe(200);
    expect(druid.json().actor.data).toEqual(
      expect.objectContaining({
        features: ["Spellcasting", "Druidic", "Primal Order"],
        hitDice: { current: 1, max: 1, size: "d8" },
        resources: {},
        saveProficiencies: ["intelligence", "wisdom"],
        skillProficiencies: ["nature", "survival"],
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } }
      })
    );
    expect(druid.json().sheet.inventory.map((item: { name: string }) => item.name)).toEqual(["Quarterstaff"]);
    expect(druid.json().sheet.spells.map((item: { name: string }) => item.name)).toEqual(["Cure Wounds"]);
    expect(druid.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "save-wisdom", formula: "1d20+5" }),
        expect.objectContaining({ id: "skill-nature", formula: "1d20+3" }),
        expect.objectContaining({ id: "skill-survival", formula: "1d20+5" }),
        expect.objectContaining({ label: "Cure Wounds Healing", formula: "2d8+3" })
      ])
    );

    const levelFiveDruid = await srd.createCharacter({ templateId: "druid", name: "SRD Level Five Druid", ownerUserId: "usr_demo_player" });
    expect(levelFiveDruid.statusCode).toBe(200);
    const levelFiveDruidAdvance = await srd.advance(levelFiveDruid.json().actor.id, "druid", 5);
    expect(levelFiveDruidAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 5,
        features: expect.arrayContaining(["Wild Shape", "Wild Companion", "Druid Subclass", "Circle of the Land", "Circle of the Land Spells", "Land's Aid", "Wild Resurgence"]),
        resources: {
          wildShape: { current: 2, max: 2, recovery: "short" },
          wildResurgence: { current: 1, max: 1, recovery: "long" }
        },
        spellSlots: {
          level1: { current: 2, max: 4, recovery: "long" },
          level2: { current: 2, max: 3, recovery: "long" },
          level3: { current: 2, max: 2, recovery: "long" }
        }
      })
    );
    expect(levelFiveDruidAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-wild-shape", formula: "0", metadata: expect.objectContaining({ resource: "wildShape", maxUses: 2, temporaryHitPoints: 5, maxChallengeRating: "1/2", durationHours: 2 }) }),
        expect.objectContaining({ id: "feature-wild-companion", formula: "0", metadata: expect.objectContaining({ spell: "Find Familiar", resource: "wildShape" }) }),
        expect.objectContaining({ id: "feature-wild-resurgence-wild-shape", formula: "0", metadata: expect.objectContaining({ restores: "wildShape", cost: "spell slot" }) }),
        expect.objectContaining({ id: "feature-wild-resurgence-spell-slot", formula: "0", metadata: expect.objectContaining({ resource: "wildResurgence", restores: "level1 spell slot" }) })
      ])
    );

    const wildShape = await injectPreparedDndControlledAction(app, {
      method: "POST",
      url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${levelFiveDruid.json().actor.id}/roll`,
      headers: { "x-user-id": "usr_demo_player" },
      payload: { rollId: "feature-wild-shape", consumeResources: true }
    }, (prefill) => ({
      ...prefill,
      actor: { ...prefill.actor!, name: "Reviewed Wolf", type: "beast", data: { ...prefill.actor?.data, armorClass: 13, speed: 40 } },
      transformation: { ...prefill.transformation!, equipmentCarryover: "suppress" },
      manualReviewConfirmed: true
    }) as DndControlledCreatureCreateRequest);
    expect(wildShape.prepared.statusCode).toBe(200);
    expect(wildShape.lifecyclePreview?.statusCode).toBe(200);
    expect(wildShape.confirmed?.statusCode).toBe(200);
    expect(wildShape.prepared.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-wild-shape", formula: "0", metadata: expect.objectContaining({ resource: "wildShape", temporaryHitPoints: 5 }) }));
    expect(store.state.actors.find((actor) => actor.id === levelFiveDruid.json().actor.id)?.data.resources).toEqual({
      wildShape: { current: 1, max: 2, recovery: "short" },
      wildResurgence: { current: 1, max: 1, recovery: "long" }
    });
    if (!wildShape.confirmed || !wildShape.base) throw new Error("Expected confirmed Wild Shape lifecycle");
    const endedWildShape = await endDndControlledCreature(app, wildShape.base, wildShape.confirmed.json().records[0].linkedActorId, { "x-user-id": "usr_demo_player" }, "wild-shape-end");
    expect(endedWildShape.statusCode).toBe(200);

    const wildCompanion = await injectPreparedDndControlledAction(app, {
      method: "POST",
      url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${levelFiveDruid.json().actor.id}/roll`,
      headers: authHeaders,
      payload: { rollId: "feature-wild-companion", spellSlotLevel: 1, consumeResources: true, controlledCreature: { sceneId: "scn_vault_entry", token: { x: 150, y: 100, width: 50, height: 50, disposition: "friendly" } } }
    }, (prefill) => ({ ...prefill, manualReviewConfirmed: true }) as DndControlledCreatureCreateRequest);
    expect(wildCompanion.confirmed?.statusCode).toBe(200);
    expect(store.state.actors.find((actor) => actor.id === levelFiveDruid.json().actor.id)?.data.spellSlots).toEqual(expect.objectContaining({ level1: { current: 1, max: 4, recovery: "long" } }));
    if (!wildCompanion.confirmed || !wildCompanion.base) throw new Error("Expected confirmed Wild Companion lifecycle");
    const endedWildCompanion = await endDndControlledCreature(app, wildCompanion.base, wildCompanion.confirmed.json().records[0].linkedActorId, authHeaders, "wild-companion-end-slot");
    expect(endedWildCompanion.statusCode).toBe(200);

    const wildCompanionWithShape = await injectPreparedDndControlledAction(app, {
      method: "POST",
      url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${levelFiveDruid.json().actor.id}/roll`,
      headers: authHeaders,
      payload: { rollId: "feature-wild-companion", spellSlotLevel: 1, useFreeResource: true, consumeResources: true, controlledCreature: { sceneId: "scn_vault_entry", token: { x: 200, y: 100, width: 50, height: 50, disposition: "friendly" } } }
    }, (prefill) => ({ ...prefill, manualReviewConfirmed: true }) as DndControlledCreatureCreateRequest);
    expect(wildCompanionWithShape.confirmed?.statusCode).toBe(200);
    expect(store.state.actors.find((actor) => actor.id === levelFiveDruid.json().actor.id)?.data.resources).toEqual({
      wildShape: { current: 0, max: 2, recovery: "short" },
      wildResurgence: { current: 1, max: 1, recovery: "long" }
    });
    if (!wildCompanionWithShape.confirmed || !wildCompanionWithShape.base) throw new Error("Expected confirmed Wild Companion free-use lifecycle");
    const endedFreeWildCompanion = await endDndControlledCreature(app, wildCompanionWithShape.base, wildCompanionWithShape.confirmed.json().records[0].linkedActorId, authHeaders, "wild-companion-end-shape");
    expect(endedFreeWildCompanion.statusCode).toBe(200);

    const depletedWildShape = await srd.roll(levelFiveDruid.json().actor.id, { rollId: "feature-wild-shape", consumeResources: true });
    expect(depletedWildShape.statusCode).toBe(409);
    expect(depletedWildShape.json().message).toContain("Insufficient wild shape");

    const wildShapeResurgence = await srd.roll(levelFiveDruid.json().actor.id, { rollId: "feature-wild-resurgence-wild-shape", consumeResources: true });
    expect(wildShapeResurgence.statusCode).toBe(200);
    expect(wildShapeResurgence.json().usage).toEqual(expect.objectContaining({ slotLevel: 1 }));
    expect(wildShapeResurgence.json().usage.consumed).toEqual([{ type: "spellSlot", key: "level1", label: "Level 1 Spell Slot", amount: 1, remaining: 0 }]);
    expect(store.state.actors.find((actor) => actor.id === levelFiveDruid.json().actor.id)?.data.resources).toEqual({
      wildShape: { current: 1, max: 2, recovery: "short" },
      wildResurgence: { current: 1, max: 1, recovery: "long" }
    });

    const storedLevelFiveDruid = store.state.actors.find((actor) => actor.id === levelFiveDruid.json().actor.id)!;
    storedLevelFiveDruid.data = {
      ...storedLevelFiveDruid.data,
      resources: {
        wildShape: { current: 1, max: 2, recovery: "short" },
        wildResurgence: { current: 1, max: 1, recovery: "long" }
      },
      spellSlots: {
        level1: { current: 3, max: 4, recovery: "long" },
        level2: { current: 2, max: 3, recovery: "long" },
        level3: { current: 2, max: 2, recovery: "long" }
      }
    };
    const wildSpellSlot = await srd.roll(levelFiveDruid.json().actor.id, { rollId: "feature-wild-resurgence-spell-slot", consumeResources: true });
    expect(wildSpellSlot.statusCode).toBe(200);
    expect(wildSpellSlot.json().usage).toEqual(expect.objectContaining({ slotLevel: 1 }));
    expect(wildSpellSlot.json().usage.consumed).toEqual([
      { type: "resource", key: "wildShape", label: "Wild Shape", amount: 1, remaining: 0 },
      { type: "resource", key: "wildResurgence", label: "Wild Resurgence", amount: 1, remaining: 0 }
    ]);
    expect(store.state.actors.find((actor) => actor.id === levelFiveDruid.json().actor.id)?.data.spellSlots).toEqual({
      level1: { current: 4, max: 4, recovery: "long" },
      level2: { current: 2, max: 3, recovery: "long" },
      level3: { current: 2, max: 2, recovery: "long" }
    });

    const druidShortRest = await srd.rest(levelFiveDruid.json().actor.id, { restType: "short" });
    expect(druidShortRest.statusCode).toBe(200);
    expect(druidShortRest.json().actor.data.resources).toEqual({
      wildShape: { current: 1, max: 2, recovery: "short" },
      wildResurgence: { current: 0, max: 1, recovery: "long" }
    });
    expect(druidShortRest.json().rest.recovered.resources).toEqual(expect.objectContaining({ wildShape: 1 }));

    const druidLongRest = await srd.rest(levelFiveDruid.json().actor.id, { restType: "long" });
    expect(druidLongRest.statusCode).toBe(200);
    expect(druidLongRest.json().actor.data.resources).toEqual({
      wildShape: { current: 2, max: 2, recovery: "short" },
      wildResurgence: { current: 1, max: 1, recovery: "long" }
    });
    expect(druidLongRest.json().actor.data.spellSlots).toEqual({
      level1: { current: 4, max: 4, recovery: "long" },
      level2: { current: 3, max: 3, recovery: "long" },
      level3: { current: 2, max: 2, recovery: "long" }
    });
  });

  it("tracks Hunter's Mark spell slots, Favored Enemy and Superior Defense", async () => {
    const ranger = await srd.createCharacter({ templateId: "ranger", name: "SRD Ranger", ownerUserId: "usr_demo_player" });
    expect(ranger.statusCode).toBe(200);
    expect(ranger.json().actor.data).toEqual(
      expect.objectContaining({
        features: ["Spellcasting", "Favored Enemy", "Weapon Mastery"],
        hitDice: { current: 1, max: 1, size: "d10" },
        resources: { favoredEnemy: { current: 2, max: 2, recovery: "long" } },
        saveProficiencies: ["strength", "dexterity"],
        skillProficiencies: ["nature", "perception", "survival"],
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } }
      })
    );
    expect(ranger.json().sheet.inventory.map((item: { name: string }) => item.name)).toEqual(["Longbow", "Scimitar", "Shortsword", "Studded Leather Armor"]);
    expect(ranger.json().sheet.spells.map((item: { name: string }) => item.name)).toEqual(["Hunter's Mark", "Cure Wounds"]);
    expect(ranger.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "save-dexterity", formula: "1d20+5" }),
        expect.objectContaining({ id: "skill-perception", formula: "1d20+4" }),
        expect.objectContaining({ id: "feature-hunters-mark-damage", formula: "1d6", metadata: expect.objectContaining({ activation: "on-hit", damageType: "Force" }) }),
        expect.objectContaining({ label: "Longbow Damage", formula: "1d8+3" })
      ])
    );

    const levelFiveRanger = await srd.createCharacter({ templateId: "ranger", name: "SRD Level Five Ranger", ownerUserId: "usr_demo_player" });
    expect(levelFiveRanger.statusCode).toBe(200);
    const levelFiveRangerAdvance = await srd.advance(levelFiveRanger.json().actor.id, "ranger", 5);
    expect(levelFiveRangerAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 5,
        features: expect.arrayContaining(["Favored Enemy", "Deft Explorer", "Fighting Style", "Ranger Subclass", "Extra Attack"]),
        resources: { favoredEnemy: { current: 2, max: 3, recovery: "long" } },
        spellSlots: {
          level1: { current: 2, max: 4, recovery: "long" },
          level2: { current: 2, max: 2, recovery: "long" }
        },
        combat: expect.objectContaining({ attacksPerAction: 2 })
      })
    );
    expect(levelFiveRangerAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-hunter-lore", formula: "0", metadata: expect.objectContaining({ reveals: ["Immunities", "Resistances", "Vulnerabilities"] }) }),
        expect.objectContaining({ id: "feature-hunter-prey", formula: "1d8", metadata: expect.objectContaining({ swapsOnRest: ["short", "long"] }) }),
        expect.objectContaining({ id: "feature-hunters-mark-damage", formula: "1d6", metadata: expect.objectContaining({ activation: "on-hit", damageType: "Force" }) }),
        expect.objectContaining({ label: "Longbow Damage", metadata: expect.objectContaining({ activation: "on-hit", attacksPerAction: 2, feature: "Extra Attack" }) })
      ])
    );

    const levelFifteenRanger = await srd.createCharacter({ templateId: "ranger", name: "SRD Level Fifteen Hunter", ownerUserId: "usr_demo_player" });
    expect(levelFifteenRanger.statusCode).toBe(200);
    const levelFifteenRangerAdvance = await srd.advance(levelFifteenRanger.json().actor.id, "ranger", 15);
    expect(levelFifteenRangerAdvance.json().actor.data.features).toEqual(expect.arrayContaining(["Hunter", "Hunter's Lore", "Hunter's Prey", "Defensive Tactics", "Superior Hunter's Prey", "Superior Hunter's Defense"]));
    expect(levelFifteenRangerAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-hunter-defensive-tactics", metadata: expect.objectContaining({ choices: expect.arrayContaining([expect.objectContaining({ id: "escape-the-horde" }), expect.objectContaining({ id: "multiattack-defense" })]) }) }),
        expect.objectContaining({ id: "feature-hunter-superior-prey", formula: "1d6", metadata: expect.objectContaining({ secondaryTarget: { rangeFt: 30, requiresSight: true } }) }),
        expect.objectContaining({ id: "feature-hunter-superior-defense", formula: "0", metadata: expect.objectContaining({ actionEconomy: "Reaction" }) })
      ])
    );
    const superiorDefenseRoll = await srd.roll(levelFifteenRanger.json().actor.id, { rollId: "feature-hunter-superior-defense", consumeResources: true });
    expect(superiorDefenseRoll.statusCode).toBe(200);
    expect(superiorDefenseRoll.json().roll.formula).toBe("0");
    expect(superiorDefenseRoll.json().usage.consumed).toEqual([]);

    const rangerTarget = await srd.createTarget("SRD Ranger Mark Target", 10, "usr_demo_player");
    expect(rangerTarget.statusCode).toBe(200);

    const rangerId = levelFiveRanger.json().actor.id;
    const mark = store.state.items.find((item) => item.actorId === rangerId && item.data.compendiumId === "hunters-mark")!;
    const cast = `spell-${mark.id}-effect`;
    const huntersMarkFree = await srd.roll(rangerId, { rollId: cast, useFreeResource: true, consumeResources: true, targetActorId: rangerTarget.json().id });
    expect(huntersMarkFree.statusCode, huntersMarkFree.body).toBe(200);
    expect(huntersMarkFree.json().roll.formula).toBe("0");
    expect(huntersMarkFree.json().usage.consumed).toEqual([{ type: "resource", key: "favoredEnemy", label: "Favored Enemy", amount: 1, remaining: 1 }]);
    expect(huntersMarkFree.json().effect).toBeUndefined();
    const current = () => store.state.actors.find((actor) => actor.id === rangerId)!.data;
    const concentration = () => (current().rulesEngine as Record<string, unknown>).concentration;
    const started = structuredClone(concentration());
    expect(started).toMatchObject({ rollId: cast, targetActorIds: [rangerTarget.json().id] });
    for (const applyEffect of [true, false]) {
      const hit = await srd.roll(rangerId, { rollId: "feature-hunters-mark-damage", useFreeResource: true, consumeResources: true, applyEffect, targetActorId: rangerTarget.json().id });
      expect(hit.statusCode, hit.body).toBe(200);
      expect(hit.json().roll.formula).toBe("1d6");
      expect(hit.json().usage.consumed).toEqual([]);
      if (applyEffect) expect(hit.json().effect).toMatchObject({ type: "damage", targetActorId: rangerTarget.json().id, pool: "hp", before: 10, max: 12 });
      expect(current().resources).toMatchObject({ favoredEnemy: { current: 1 } });
      expect(concentration()).toEqual(started);
    }
    const huntersMarkSlot = await srd.roll(rangerId, { rollId: cast, spellSlotLevel: 2, consumeResources: true });
    expect(huntersMarkSlot.statusCode).toBe(200);
    expect(huntersMarkSlot.json().usage).toEqual(expect.objectContaining({ slotLevel: 2 }));
    expect(huntersMarkSlot.json().usage.consumed).toEqual([{ type: "spellSlot", key: "level2", label: "Level 2 Spell Slot", amount: 1, remaining: 1 }]);

    const storedLevelFiveRanger = store.state.actors.find((actor) => actor.id === levelFiveRanger.json().actor.id)!;
    storedLevelFiveRanger.data = {
      ...storedLevelFiveRanger.data,
      resources: { favoredEnemy: { current: 0, max: 3, recovery: "long" } },
      spellSlots: { level1: { current: 0, max: 4, recovery: "long" }, level2: { current: 0, max: 2, recovery: "long" } }
    };
    const depletedFavoredEnemy = await srd.roll(levelFiveRanger.json().actor.id, { rollId: cast, useFreeResource: true, consumeResources: true });
    expect(depletedFavoredEnemy.statusCode).toBe(409);
    expect(depletedFavoredEnemy.json().message).toContain("Insufficient favored enemy");

    const rangerLongRest = await srd.rest(levelFiveRanger.json().actor.id, { restType: "long" });
    expect(rangerLongRest.statusCode).toBe(200);
    expect(rangerLongRest.json().actor.data.resources).toEqual({ favoredEnemy: { current: 3, max: 3, recovery: "long" } });
    expect(rangerLongRest.json().actor.data.spellSlots).toEqual({
      level1: { current: 4, max: 4, recovery: "long" },
      level2: { current: 2, max: 2, recovery: "long" }
    });
  });

  it("spends monk Focus and resolves Open Hand techniques and Quivering Palm", async () => {
    const monk = await srd.createCharacter({ templateId: "monk", name: "SRD Monk", ownerUserId: "usr_demo_player" });
    expect(monk.statusCode).toBe(200);
    expect(monk.json().actor.data).toEqual(
      expect.objectContaining({
        features: ["Martial Arts", "Unarmored Defense"],
        hitDice: { current: 1, max: 1, size: "d8" },
        resources: {},
        saveProficiencies: ["strength", "dexterity"],
        skillProficiencies: ["acrobatics", "stealth"],
        spellSlots: {}
      })
    );
    expect(monk.json().sheet.data).toEqual(expect.objectContaining({ armorClass: 15, armorClassDetails: expect.objectContaining({ armorName: "Unarmored Defense" }) }));
    expect(monk.json().sheet.inventory.map((item: { name: string }) => item.name)).toEqual(["Spear", "Dagger", "Musical Instrument"]);
    expect(monk.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "save-dexterity", formula: "1d20+5" }),
        expect.objectContaining({ id: "skill-acrobatics", formula: "1d20+5" }),
        expect.objectContaining({ id: "tool-musical-instrument", formula: "1d20+2" }),
        expect.objectContaining({ id: "feature-martial-arts-damage", formula: "1d6+3", metadata: expect.objectContaining({ martialArtsDie: "d6" }) }),
        expect.objectContaining({ label: "Spear Damage", formula: "1d6+3", metadata: expect.objectContaining({ martialArts: { die: "d6", dexterousAttacks: true } }) })
      ])
    );

    const levelFiveMonk = await srd.createCharacter({ templateId: "monk", name: "SRD Level Five Monk", ownerUserId: "usr_demo_player" });
    expect(levelFiveMonk.statusCode).toBe(200);
    const levelFiveMonkAdvance = await srd.advance(levelFiveMonk.json().actor.id, "monk", 5);
    expect(levelFiveMonkAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 5,
        features: expect.arrayContaining(["Monk's Focus", "Flurry of Blows", "Patient Defense", "Step of the Wind", "Uncanny Metabolism", "Deflect Attacks", "Monk Subclass", "Warrior of the Open Hand", "Open Hand Technique", "Extra Attack", "Stunning Strike"]),
        resources: {
          focus: { current: 2, max: 5, recovery: "short" },
          uncannyMetabolism: { current: 1, max: 1, recovery: "long" }
        },
        combat: expect.objectContaining({ attacksPerAction: 2, unarmoredMovement: { bonusFt: 10, armorRestriction: "not wearing armor or wielding a Shield" } })
      })
    );
    expect(levelFiveMonkAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-martial-arts-damage", formula: "1d8+3", metadata: expect.objectContaining({ martialArtsDie: "d8" }) }),
        expect.objectContaining({ id: "feature-flurry-of-blows", formula: "0", metadata: expect.objectContaining({ resource: "focus", unarmedStrikes: 2 }) }),
        expect.objectContaining({ id: "feature-uncanny-metabolism-healing", formula: "1d8+5", metadata: expect.objectContaining({ resource: "uncannyMetabolism", focusRestoredTo: 5 }) }),
        expect.objectContaining({ id: "feature-deflect-attacks-damage", formula: "2d8+3", metadata: expect.objectContaining({ reductionFormula: "1d10+3+5", save: { ability: "dexterity", dc: 13 } }) }),
        expect.objectContaining({ id: "feature-stunning-strike", formula: "0", metadata: expect.objectContaining({ save: { ability: "constitution", dc: 13 } }) }),
        expect.objectContaining({ id: "feature-open-hand-technique", formula: "0", metadata: expect.objectContaining({ options: expect.arrayContaining([expect.objectContaining({ name: "Addle" }), expect.objectContaining({ name: "Push", save: { ability: "strength", dc: 13 } }), expect.objectContaining({ name: "Topple", save: { ability: "dexterity", dc: 13 }, condition: "Prone" })]) }) }),
        expect.objectContaining({ label: "Spear Damage", formula: "1d8+3", metadata: expect.objectContaining({ attacksPerAction: 2, feature: "Extra Attack" }) })
      ])
    );

    const levelSeventeenMonk = await srd.createCharacter({ templateId: "monk", name: "SRD Level Seventeen Open Hand Monk", ownerUserId: "usr_demo_player" });
    expect(levelSeventeenMonk.statusCode).toBe(200);
    const levelSeventeenMonkAdvance = await srd.advance(levelSeventeenMonk.json().actor.id, "monk", 17);
    expect(levelSeventeenMonkAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 17,
        features: expect.arrayContaining(["Warrior of the Open Hand", "Open Hand Technique", "Wholeness of Body", "Fleet Step", "Quivering Palm"]),
        resources: expect.objectContaining({
          focus: { current: 2, max: 17, recovery: "short" },
          uncannyMetabolism: { current: 1, max: 1, recovery: "long" },
          wholenessOfBody: { current: 2, max: 3, recovery: "long" }
        })
      })
    );
    expect(levelSeventeenMonkAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-open-hand-wholeness-of-body", formula: "1d12+3", metadata: expect.objectContaining({ resource: "wholenessOfBody", maxUses: 3 }) }),
        expect.objectContaining({ id: "feature-open-hand-fleet-step", formula: "0", metadata: expect.objectContaining({ followupAction: "Step of the Wind" }) }),
        expect.objectContaining({ id: "feature-open-hand-quivering-palm-damage", formula: "10d12", metadata: expect.objectContaining({ resource: "focus", cost: 4, save: { ability: "constitution", dc: 17 }, damageType: "Force" }) })
      ])
    );

    const monkTarget = await srd.createTarget("SRD Monk Target", 10, "usr_demo_player");
    expect(monkTarget.statusCode).toBe(200);

    const flurryOfBlows = await srd.roll(levelFiveMonk.json().actor.id, { rollId: "feature-flurry-of-blows", consumeResources: true });
    expect(flurryOfBlows.statusCode).toBe(200);
    expect(flurryOfBlows.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-flurry-of-blows", metadata: expect.objectContaining({ resource: "focus", unarmedStrikes: 2 }) }));
    expect(flurryOfBlows.json().usage.consumed).toEqual([{ type: "resource", key: "focus", label: "Focus Point", amount: 1, remaining: 1 }]);

    const openHandTechnique = await srd.roll(levelFiveMonk.json().actor.id, { rollId: "feature-open-hand-technique", consumeResources: true });
    expect(openHandTechnique.statusCode).toBe(200);
    expect(openHandTechnique.json().roll.formula).toBe("0");
    expect(openHandTechnique.json().usage.consumed).toEqual([]);

    const deflectAttacks = await srd.roll(levelFiveMonk.json().actor.id, { rollId: "feature-deflect-attacks-damage", consumeResources: true, applyEffect: true, targetActorId: monkTarget.json().id, saveOutcomes: { [monkTarget.json().id]: "failure" } });
    expect(deflectAttacks.statusCode).toBe(200);
    expect(deflectAttacks.json().roll.formula).toBe("2d8+3");
    expect(deflectAttacks.json().usage.consumed).toEqual([{ type: "resource", key: "focus", label: "Focus Point", amount: 1, remaining: 0 }]);
    expect(deflectAttacks.json().effect).toEqual(expect.objectContaining({ type: "damage", targetActorId: monkTarget.json().id, pool: "hp", before: 10, max: 12 }));

    const depletedFocus = await srd.roll(levelFiveMonk.json().actor.id, { rollId: "feature-stunning-strike", consumeResources: true });
    expect(depletedFocus.statusCode).toBe(409);
    expect(depletedFocus.json().message).toContain("Insufficient focus point");

    const monkShortRest = await srd.rest(levelFiveMonk.json().actor.id, { restType: "short" });
    expect(monkShortRest.statusCode).toBe(200);
    expect(monkShortRest.json().actor.data.resources).toEqual({
      focus: { current: 5, max: 5, recovery: "short" },
      uncannyMetabolism: { current: 1, max: 1, recovery: "long" }
    });
    expect(monkShortRest.json().rest.recovered.resources).toEqual(expect.objectContaining({ focus: 5 }));

    const stunningStrike = await srd.roll(levelFiveMonk.json().actor.id, { rollId: "feature-stunning-strike", consumeResources: true, applyEffect: true, targetActorId: monkTarget.json().id, saveOutcomes: { [monkTarget.json().id]: "failure" } });
    expect(stunningStrike.statusCode).toBe(200);
    expect(stunningStrike.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-stunning-strike", metadata: expect.objectContaining({ failure: expect.objectContaining({ condition: "Stunned" }) }) }));
    expect(stunningStrike.json().usage.consumed).toEqual([{ type: "resource", key: "focus", label: "Focus Point", amount: 1, remaining: 4 }]);
    expect(stunningStrike.json().effect).toEqual(expect.objectContaining({ type: "condition", targetActorId: monkTarget.json().id, conditionId: "stunned", conditionName: "Stunned" }));
    expect(store.state.actors.find((actor) => actor.id === monkTarget.json().id)?.data.conditions).toEqual(
      expect.arrayContaining([{ id: "stunned", appliedAt: expect.any(String) }])
    );

    const uncannyMetabolism = await srd.roll(levelFiveMonk.json().actor.id, { rollId: "feature-uncanny-metabolism-healing", consumeResources: true, applyEffect: true });
    expect(uncannyMetabolism.statusCode).toBe(200);
    expect(uncannyMetabolism.json().roll.formula).toBe("1d8+5");
    expect(uncannyMetabolism.json().usage.consumed).toEqual([{ type: "resource", key: "uncannyMetabolism", label: "Uncanny Metabolism", amount: 1, remaining: 0 }]);
    expect(uncannyMetabolism.json().actor.data.resources).toEqual({
      focus: { current: 5, max: 5, recovery: "short" },
      uncannyMetabolism: { current: 0, max: 1, recovery: "long" }
    });

    const monkLongRest = await srd.rest(levelFiveMonk.json().actor.id, { restType: "long" });
    expect(monkLongRest.statusCode).toBe(200);
    expect(monkLongRest.json().actor.data.resources).toEqual({
      focus: { current: 5, max: 5, recovery: "short" },
      uncannyMetabolism: { current: 1, max: 1, recovery: "long" }
    });

    const openHandLongRest = await srd.rest(levelSeventeenMonk.json().actor.id, { restType: "long" });
    expect(openHandLongRest.statusCode).toBe(200);
    expect(openHandLongRest.json().actor.data.resources).toEqual(expect.objectContaining({
      focus: { current: 17, max: 17, recovery: "short" },
      wholenessOfBody: { current: 3, max: 3, recovery: "long" }
    }));

    const wholenessOfBody = await srd.roll(levelSeventeenMonk.json().actor.id, { rollId: "feature-open-hand-wholeness-of-body", consumeResources: true });
    expect(wholenessOfBody.statusCode).toBe(200);
    expect(wholenessOfBody.json().roll.formula).toBe("1d12+3");
    expect(wholenessOfBody.json().usage.consumed).toEqual([{ type: "resource", key: "wholenessOfBody", label: "Wholeness of Body", amount: 1, remaining: 2 }]);

    const quiveringPalm = await srd.roll(levelSeventeenMonk.json().actor.id, { rollId: "feature-open-hand-quivering-palm-damage", consumeResources: true });
    expect(quiveringPalm.statusCode).toBe(200);
    expect(quiveringPalm.json().roll.formula).toBe("10d12");
    expect(quiveringPalm.json().usage.consumed).toEqual([{ type: "resource", key: "focus", label: "Focus Point", amount: 4, remaining: 13 }]);
  });

  it("converts sorcery points, applies Metamagic and unlocks Dragon Wings", async () => {
    const sorcerer = await srd.createCharacter({ templateId: "sorcerer", name: "SRD Sorcerer", ownerUserId: "usr_demo_player" });
    expect(sorcerer.statusCode).toBe(200);
    expect(sorcerer.json().actor.data).toEqual(
      expect.objectContaining({
        features: ["Spellcasting", "Innate Sorcery"],
        hitDice: { current: 1, max: 1, size: "d6" },
        resources: { innateSorcery: { current: 2, max: 2, recovery: "long" } },
        saveProficiencies: ["constitution", "charisma"],
        skillProficiencies: ["arcana", "persuasion"],
        spellSlots: { level1: { current: 2, max: 2, recovery: "long" } }
      })
    );
    expect(sorcerer.json().sheet.inventory.map((item: { name: string }) => item.name)).toEqual(["Spear", "Dagger", "Arcane Focus"]);
    expect(sorcerer.json().sheet.spells.map((item: { name: string }) => item.name)).toEqual(["Sorcerous Burst", "Chromatic Orb", "Shield"]);
    expect(sorcerer.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "save-constitution", formula: "1d20+4" }),
        expect.objectContaining({ id: "save-charisma", formula: "1d20+5" }),
        expect.objectContaining({ id: "skill-arcana", formula: "1d20+2" }),
        expect.objectContaining({ id: "feature-innate-sorcery", formula: "0", metadata: expect.objectContaining({ resource: "innateSorcery", spellSaveDc: 14 }) }),
        expect.objectContaining({ label: "Sorcerous Burst Attack", formula: "1d20+5", metadata: expect.objectContaining({ attackType: "spell", ability: "charisma" }) }),
        expect.objectContaining({ label: "Sorcerous Burst Damage", formula: "1d8" }),
        expect.objectContaining({ label: "Chromatic Orb Attack", formula: "1d20+5", metadata: expect.objectContaining({ attackType: "spell", ability: "charisma" }) }),
        expect.objectContaining({ label: "Chromatic Orb Damage", formula: "3d8" })
      ])
    );

    const levelFiveSorcerer = await srd.createCharacter({ templateId: "sorcerer", name: "SRD Level Five Sorcerer", ownerUserId: "usr_demo_player" });
    expect(levelFiveSorcerer.statusCode).toBe(200);
    const levelFiveSorcererAdvance = await srd.advance(levelFiveSorcerer.json().actor.id, "sorcerer", 5);
    expect(levelFiveSorcererAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 5,
        features: expect.arrayContaining(["Font of Magic", "Metamagic", "Sorcerer Subclass", "Draconic Sorcery", "Draconic Resilience", "Draconic Spells", "Sorcerous Restoration"]),
        resources: {
          innateSorcery: { current: 2, max: 2, recovery: "long" },
          sorceryPoints: { current: 2, max: 5, recovery: "long" },
          sorcerousRestoration: { current: 1, max: 1, recovery: "long" }
        },
        spellSlots: {
          level1: { current: 2, max: 4, recovery: "long" },
          level2: { current: 2, max: 3, recovery: "long" },
          level3: { current: 2, max: 2, recovery: "long" }
        }
      })
    );
    expect(levelFiveSorcererAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-innate-sorcery", formula: "0", metadata: expect.objectContaining({ spellSaveDc: 15 }) }),
        expect.objectContaining({ id: "feature-convert-spell-slot-to-sorcery-points", formula: "0", metadata: expect.objectContaining({ max: 5, availableSlotLevels: [1, 2, 3] }) }),
        expect.objectContaining({ id: "feature-create-spell-slot", formula: "0", metadata: expect.objectContaining({ availableSlotLevels: [1, 2, 3] }) }),
        expect.objectContaining({ id: "feature-metamagic-empowered-spell", formula: "0", metadata: expect.objectContaining({ cost: 1 }) }),
        expect.objectContaining({ id: "feature-metamagic-quickened-spell", formula: "0", metadata: expect.objectContaining({ cost: 2 }) }),
        expect.objectContaining({ id: "feature-draconic-resilience", formula: "0", metadata: expect.objectContaining({ hitPointMaximumBonus: 5, unarmoredArmorClass: 15 }) })
      ])
    );

    const levelEighteenSorcerer = await srd.createCharacter({ templateId: "sorcerer", name: "SRD Level Eighteen Draconic Sorcerer", ownerUserId: "usr_demo_player" });
    expect(levelEighteenSorcerer.statusCode).toBe(200);
    const levelEighteenSorcererAdvance = await srd.advance(levelEighteenSorcerer.json().actor.id, "sorcerer", 18);
    expect(levelEighteenSorcererAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 18,
        features: expect.arrayContaining(["Draconic Sorcery", "Elemental Affinity", "Dragon Wings", "Dragon Companion"]),
        resources: expect.objectContaining({
          dragonWings: { current: 1, max: 1, recovery: "long" },
          dragonCompanion: { current: 1, max: 1, recovery: "long" }
        })
      })
    );
    expect(levelEighteenSorcererAdvance.json().sheet.data.armorClassDetails).toEqual(expect.objectContaining({ armorName: "Draconic Resilience", value: 16 }));
    expect(levelEighteenSorcererAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-draconic-elemental-affinity", formula: "3", metadata: expect.objectContaining({ damageBonus: 3 }) }),
        expect.objectContaining({ id: "feature-draconic-wings", formula: "0", metadata: expect.objectContaining({ resource: "dragonWings", flySpeedFt: 60 }) }),
        expect.objectContaining({ id: "feature-draconic-companion", formula: "0", metadata: expect.objectContaining({ resource: "dragonCompanion", spell: "summon-dragon" }) })
      ])
    );
    const dragonWings = await srd.roll(levelEighteenSorcerer.json().actor.id, { rollId: "feature-draconic-wings", consumeResources: true });
    expect(dragonWings.statusCode).toBe(200);
    expect(dragonWings.json().usage.consumed).toEqual([{ type: "resource", key: "dragonWings", label: "Dragon Wings", amount: 1, remaining: 0 }]);

    const innateSorcery = await srd.roll(levelFiveSorcerer.json().actor.id, { rollId: "feature-innate-sorcery", consumeResources: true });
    expect(innateSorcery.statusCode).toBe(200);
    expect(innateSorcery.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-innate-sorcery", metadata: expect.objectContaining({ spellSaveDc: 15, spellAttackAdvantage: true }) }));
    expect(innateSorcery.json().usage.consumed).toEqual([{ type: "resource", key: "innateSorcery", label: "Innate Sorcery", amount: 1, remaining: 1 }]);

    const quickenedSpell = await srd.roll(levelFiveSorcerer.json().actor.id, { rollId: "feature-metamagic-quickened-spell", consumeResources: true });
    expect(quickenedSpell.statusCode).toBe(200);
    expect(quickenedSpell.json().usage.consumed).toEqual([{ type: "resource", key: "sorceryPoints", label: "Sorcery Points", amount: 2, remaining: 0 }]);

    const storedLevelFiveSorcerer = store.state.actors.find((actor) => actor.id === levelFiveSorcerer.json().actor.id)!;
    storedLevelFiveSorcerer.data = {
      ...storedLevelFiveSorcerer.data,
      resources: {
        innateSorcery: { current: 2, max: 2, recovery: "long" },
        sorceryPoints: { current: 2, max: 5, recovery: "long" },
        sorcerousRestoration: { current: 1, max: 1, recovery: "long" }
      },
      spellSlots: {
        level1: { current: 2, max: 4, recovery: "long" },
        level2: { current: 2, max: 3, recovery: "long" },
        level3: { current: 2, max: 2, recovery: "long" }
      }
    };
    const createdSlot = await srd.roll(levelFiveSorcerer.json().actor.id, { rollId: "feature-create-spell-slot", spellSlotLevel: 1, consumeResources: true });
    expect(createdSlot.statusCode).toBe(200);
    expect(createdSlot.json().usage.consumed).toEqual([{ type: "resource", key: "sorceryPoints", label: "Sorcery Points", amount: 2, remaining: 0 }]);
    expect(createdSlot.json().actor.data.spellSlots).toEqual({
      level1: { current: 3, max: 4, recovery: "long" },
      level2: { current: 2, max: 3, recovery: "long" },
      level3: { current: 2, max: 2, recovery: "long" }
    });

    storedLevelFiveSorcerer.data = {
      ...storedLevelFiveSorcerer.data,
      resources: {
        innateSorcery: { current: 2, max: 2, recovery: "long" },
        sorceryPoints: { current: 3, max: 5, recovery: "long" },
        sorcerousRestoration: { current: 1, max: 1, recovery: "long" }
      },
      spellSlots: {
        level1: { current: 3, max: 4, recovery: "long" },
        level2: { current: 2, max: 3, recovery: "long" },
        level3: { current: 2, max: 2, recovery: "long" }
      }
    };
    const convertedSlot = await srd.roll(levelFiveSorcerer.json().actor.id, { rollId: "feature-convert-spell-slot-to-sorcery-points", spellSlotLevel: 2, consumeResources: true });
    expect(convertedSlot.statusCode).toBe(200);
    expect(convertedSlot.json().usage).toEqual(expect.objectContaining({ slotLevel: 2 }));
    expect(convertedSlot.json().usage.consumed).toEqual([{ type: "spellSlot", key: "level2", label: "Level 2 Spell Slot", amount: 1, remaining: 1 }]);
    expect(convertedSlot.json().actor.data.resources).toEqual({
      innateSorcery: { current: 2, max: 2, recovery: "long" },
      sorceryPoints: { current: 5, max: 5, recovery: "long" },
      sorcerousRestoration: { current: 1, max: 1, recovery: "long" }
    });

    storedLevelFiveSorcerer.data = {
      ...storedLevelFiveSorcerer.data,
      resources: {
        innateSorcery: { current: 2, max: 2, recovery: "long" },
        sorceryPoints: { current: 1, max: 5, recovery: "long" },
        sorcerousRestoration: { current: 1, max: 1, recovery: "long" }
      }
    };
    const depletedSorceryPoints = await srd.roll(levelFiveSorcerer.json().actor.id, { rollId: "feature-metamagic-quickened-spell", consumeResources: true });
    expect(depletedSorceryPoints.statusCode).toBe(409);
    expect(depletedSorceryPoints.json().message).toContain("Insufficient sorcery points");

    storedLevelFiveSorcerer.data = {
      ...storedLevelFiveSorcerer.data,
      resources: {
        innateSorcery: { current: 0, max: 2, recovery: "long" },
        sorceryPoints: { current: 0, max: 5, recovery: "long" },
        sorcerousRestoration: { current: 1, max: 1, recovery: "long" }
      }
    };
    const sorcererShortRest = await srd.rest(levelFiveSorcerer.json().actor.id, { restType: "short" });
    expect(sorcererShortRest.statusCode).toBe(200);
    expect(sorcererShortRest.json().actor.data.resources).toEqual({
      innateSorcery: { current: 0, max: 2, recovery: "long" },
      sorceryPoints: { current: 2, max: 5, recovery: "long" },
      sorcerousRestoration: { current: 0, max: 1, recovery: "long" }
    });
    expect(sorcererShortRest.json().rest.recovered).toEqual(expect.objectContaining({ resources: { sorceryPoints: 2 }, sorcerousRestoration: { restoredSorceryPoints: 2, limit: 2 }, resourcesSpent: { sorcerousRestoration: 1 } }));

    const sorcererLongRest = await srd.rest(levelFiveSorcerer.json().actor.id, { restType: "long" });
    expect(sorcererLongRest.statusCode).toBe(200);
    expect(sorcererLongRest.json().actor.data.resources).toEqual({
      innateSorcery: { current: 2, max: 2, recovery: "long" },
      sorceryPoints: { current: 5, max: 5, recovery: "long" },
      sorcerousRestoration: { current: 1, max: 1, recovery: "long" }
    });
    expect(sorcererLongRest.json().actor.data.spellSlots).toEqual({
      level1: { current: 4, max: 4, recovery: "long" },
      level2: { current: 3, max: 3, recovery: "long" },
      level3: { current: 2, max: 2, recovery: "long" }
    });
  });

  it("resolves Hex, Magical Cunning and Hurl Through Hell for warlocks", async () => {
    const warlock = await srd.createCharacter({ templateId: "warlock", name: "SRD Warlock", ownerUserId: "usr_demo_player" });
    expect(warlock.statusCode).toBe(200);
    expect(warlock.json().actor.data).toEqual(
      expect.objectContaining({
        features: ["Eldritch Invocations", "Pact Magic"],
        hitDice: { current: 1, max: 1, size: "d8" },
        resources: {},
        saveProficiencies: ["wisdom", "charisma"],
        skillProficiencies: ["arcana", "intimidation"],
        spellSlots: { level1: { current: 1, max: 1, recovery: "short" } }
      })
    );
    expect(warlock.json().sheet.inventory.map((item: { name: string }) => item.name)).toEqual(["Leather Armor", "Sickle", "Dagger", "Arcane Focus"]);
    expect(warlock.json().sheet.spells.map((item: { name: string }) => item.name)).toEqual(["Eldritch Blast", "Hex"]);
    expect(warlock.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "save-charisma", formula: "1d20+5" }),
        expect.objectContaining({ id: "skill-intimidation", formula: "1d20+5" }),
        expect.objectContaining({ id: "feature-eldritch-invocations", formula: "0", metadata: expect.objectContaining({ known: 1 }) }),
        expect.objectContaining({ label: "Eldritch Blast Attack", formula: "1d20+5", metadata: expect.objectContaining({ attackType: "spell", ability: "charisma" }) }),
        expect.objectContaining({ label: "Eldritch Blast Damage", formula: "1d10" }),
        expect.objectContaining({ label: "Hex Damage", formula: "1d6" })
      ])
    );

    const levelFiveWarlock = await srd.createCharacter({ templateId: "warlock", name: "SRD Level Five Warlock", ownerUserId: "usr_demo_player" });
    expect(levelFiveWarlock.statusCode).toBe(200);
    const levelFiveWarlockAdvance = await srd.advance(levelFiveWarlock.json().actor.id, "warlock", 5);
    expect(levelFiveWarlockAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 5,
        features: expect.arrayContaining(["Eldritch Invocations", "Pact Magic", "Magical Cunning", "Warlock Subclass", "Fiend Patron", "Dark One's Blessing", "Fiend Spells", "Ability Score Improvement"]),
        resources: { magicalCunning: { current: 1, max: 1, recovery: "long" } },
        spellSlots: { level3: { current: 2, max: 2, recovery: "short" } }
      })
    );
    expect(levelFiveWarlockAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-eldritch-invocations", formula: "0", metadata: expect.objectContaining({ known: 5 }) }),
        expect.objectContaining({ id: "feature-magical-cunning", formula: "0", metadata: expect.objectContaining({ maxRecoveredSlots: 1, pactMagic: { slotLevel: 3, maxSlots: 2, recovery: "short" } }) }),
        expect.objectContaining({ id: "feature-fiend-dark-ones-blessing", formula: "8", metadata: expect.objectContaining({ temporaryHitPoints: 8 }) })
      ])
    );

    const levelFourteenWarlock = await srd.createCharacter({ templateId: "warlock", name: "SRD Level Fourteen Fiend Warlock", ownerUserId: "usr_demo_player" });
    expect(levelFourteenWarlock.statusCode).toBe(200);
    const levelFourteenWarlockAdvance = await srd.advance(levelFourteenWarlock.json().actor.id, "warlock", 14);
    expect(levelFourteenWarlockAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 14,
        features: expect.arrayContaining(["Fiend Patron", "Dark One's Blessing", "Dark One's Own Luck", "Fiendish Resilience", "Hurl Through Hell"]),
        resources: expect.objectContaining({
          fiendLuck: { current: 3, max: 3, recovery: "long" },
          hurlThroughHell: { current: 1, max: 1, recovery: "long" }
        })
      })
    );
    expect(levelFourteenWarlockAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-fiend-dark-ones-own-luck", formula: "1d10", metadata: expect.objectContaining({ resource: "fiendLuck", maxUses: 3 }) }),
        expect.objectContaining({ id: "feature-fiendish-resilience", formula: "0", metadata: expect.objectContaining({ excludedDamageTypes: ["Force"] }) }),
        expect.objectContaining({ id: "feature-fiend-hurl-through-hell-damage", formula: "8d10", metadata: expect.objectContaining({ resource: "hurlThroughHell", damageType: "Psychic", save: { ability: "charisma", dc: 16 } }) })
      ])
    );
    const hurlThroughHell = await srd.roll(levelFourteenWarlock.json().actor.id, { rollId: "feature-fiend-hurl-through-hell-damage", consumeResources: true });
    expect(hurlThroughHell.statusCode).toBe(200);
    expect(hurlThroughHell.json().usage.consumed).toEqual([{ type: "resource", key: "hurlThroughHell", label: "Hurl Through Hell", amount: 1, remaining: 0 }]);

    const warlockHex = levelFiveWarlock.json().items.find((item: { name: string }) => item.name === "Hex");
    const hexDamage = await srd.roll(levelFiveWarlock.json().actor.id, { rollId: `spell-${warlockHex.id}-damage`, consumeResources: true });
    expect(hexDamage.statusCode).toBe(200);
    expect(hexDamage.json().usage).toEqual(expect.objectContaining({ slotLevel: 3 }));
    expect(hexDamage.json().usage.consumed).toEqual([{ type: "pactSlot", key: "level3", label: "Level 3 Pact Magic Slot", amount: 1, remaining: 1 }]);

    const storedLevelFiveWarlock = store.state.actors.find((actor) => actor.id === levelFiveWarlock.json().actor.id)!;
    storedLevelFiveWarlock.data = {
      ...storedLevelFiveWarlock.data,
      resources: { magicalCunning: { current: 1, max: 1, recovery: "long" } },
      spellSlots: { level3: { current: 0, max: 2, recovery: "short" } }
    };
    const magicalCunning = await srd.roll(levelFiveWarlock.json().actor.id, { rollId: "feature-magical-cunning", consumeResources: true });
    expect(magicalCunning.statusCode).toBe(200);
    expect(magicalCunning.json().usage.consumed).toEqual([{ type: "resource", key: "magicalCunning", label: "Magical Cunning", amount: 1, remaining: 0 }]);
    expect(magicalCunning.json().actor.data.resources).toEqual({ magicalCunning: { current: 0, max: 1, recovery: "long" } });
    expect(magicalCunning.json().actor.data.spellSlots).toEqual({ level3: { current: 1, max: 2, recovery: "short" } });

    storedLevelFiveWarlock.data = {
      ...storedLevelFiveWarlock.data,
      resources: { magicalCunning: { current: 0, max: 1, recovery: "long" } },
      spellSlots: { level3: { current: 0, max: 2, recovery: "short" } }
    };
    const depletedMagicalCunning = await srd.roll(levelFiveWarlock.json().actor.id, { rollId: "feature-magical-cunning", consumeResources: true });
    expect(depletedMagicalCunning.statusCode).toBe(409);
    expect(depletedMagicalCunning.json().message).toContain("Insufficient magical cunning");

    const warlockShortRest = await srd.rest(levelFiveWarlock.json().actor.id, { restType: "short" });
    expect(warlockShortRest.statusCode).toBe(200);
    expect(warlockShortRest.json().actor.data.resources).toEqual({ magicalCunning: { current: 0, max: 1, recovery: "long" } });
    expect(warlockShortRest.json().actor.data.spellSlots).toEqual({ level3: { current: 2, max: 2, recovery: "short" } });
    expect(warlockShortRest.json().rest.recovered.spellSlots).toEqual({ level3: 2 });

    const warlockLongRest = await srd.rest(levelFiveWarlock.json().actor.id, { restType: "long" });
    expect(warlockLongRest.statusCode).toBe(200);
    expect(warlockLongRest.json().actor.data.resources).toEqual({ magicalCunning: { current: 1, max: 1, recovery: "long" } });
    expect(warlockLongRest.json().actor.data.spellSlots).toEqual({ level3: { current: 2, max: 2, recovery: "short" } });
  });

  it("applies Sneak Attack and Cunning Strike for rogues", async () => {
    const rogue = await srd.createCharacter({ templateId: "rogue", name: "SRD Rogue", ownerUserId: "usr_demo_player" });
    expect(rogue.statusCode).toBe(200);
    expect(rogue.json().actor.data).toEqual(
      expect.objectContaining({
        features: ["Expertise", "Sneak Attack", "Thieves' Cant", "Weapon Mastery"],
        saveProficiencies: ["dexterity", "intelligence"],
        skillExpertise: ["stealth", "sleight-of-hand"],
        toolProficiencies: ["thieves-tools"]
      })
    );
    expect(rogue.json().sheet.inventory.map((item: { name: string }) => item.name)).toEqual(["Dagger", "Shortbow"]);
    expect(rogue.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "save-dexterity", formula: "1d20+5" }),
        expect.objectContaining({ id: "skill-stealth", formula: "1d20+7" }),
        expect.objectContaining({ id: "tool-thieves-tools", formula: "1d20+5" }),
        expect.objectContaining({ id: "feature-sneak-attack-damage", formula: "1d6", metadata: expect.objectContaining({ limit: "once per turn" }) })
      ])
    );

    const levelFiveRogue = await srd.createCharacter({ templateId: "rogue", name: "SRD Level Five Rogue", ownerUserId: "usr_demo_player" });
    expect(levelFiveRogue.statusCode).toBe(200);
    const levelFiveRogueAdvance = await srd.advance(levelFiveRogue.json().actor.id, "rogue", 5);
    expect(levelFiveRogueAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 5,
        features: expect.arrayContaining(["Thief", "Fast Hands", "Second-Story Work", "Cunning Action", "Steady Aim", "Cunning Strike", "Uncanny Dodge"])
      })
    );
    expect(levelFiveRogueAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-sneak-attack-damage", formula: "3d6", metadata: expect.objectContaining({ cunningStrike: expect.objectContaining({ saveDc: 14, reducedSneakAttackFormula: "2d6" }) }) }),
        expect.objectContaining({ id: "feature-cunning-strike", formula: "0", metadata: expect.objectContaining({ saveDc: 14, sneakAttackDice: 3 }) }),
        expect.objectContaining({ id: "feature-thief-fast-hands", formula: "0", metadata: expect.objectContaining({ actionEconomy: "Bonus Action", grantedBy: "Cunning Action" }) }),
        expect.objectContaining({ id: "feature-thief-second-story-work", formula: "0", metadata: expect.objectContaining({ climbSpeedFt: 30, jumpDistanceBonusFt: 3 }) })
      ])
    );

    const levelSeventeenRogue = await srd.createCharacter({ templateId: "rogue", name: "SRD Level Seventeen Thief", ownerUserId: "usr_demo_player" });
    expect(levelSeventeenRogue.statusCode).toBe(200);
    const levelSeventeenRogueAdvance = await srd.advance(levelSeventeenRogue.json().actor.id, "rogue", 17);
    expect(levelSeventeenRogueAdvance.json().actor.data.features).toEqual(expect.arrayContaining(["Supreme Sneak", "Use Magic Device", "Thief's Reflexes"]));
    expect(levelSeventeenRogueAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-thief-supreme-sneak", formula: "0", metadata: expect.objectContaining({ stealthAdvantage: true, movementLimitFt: 15 }) }),
        expect.objectContaining({ id: "feature-thief-use-magic-device", formula: "1d6", metadata: expect.objectContaining({ attunementLimit: 4, charges: { die: "1d6", noChargeExpendedOn: 6 } }) }),
        expect.objectContaining({ id: "feature-thief-reflexes", formula: "0", metadata: expect.objectContaining({ trigger: "first round of combat" }) })
      ])
    );

    const rogueTarget = await srd.createTarget("SRD Rogue Target", 10);
    expect(rogueTarget.statusCode).toBe(200);

    const pendingSneakAttack = await srd.roll(levelFiveRogue.json().actor.id, { rollId: "feature-sneak-attack-damage", applyEffect: true, targetActorId: rogueTarget.json().id }, authHeaders);
    expect(pendingSneakAttack.statusCode).toBe(409);
    expect(pendingSneakAttack.json()).toMatchObject({
      message: expect.stringContaining("Choose one option"),
      resolution: { action: { kind: "free", metadata: { activation: "on-hit" } }, pendingChoice: { kind: "damageType", options: ["Bludgeoning", "Piercing", "Slashing"] } }
    });
    expect(store.state.actors.find((actor) => actor.id === rogueTarget.json().id)?.data.hp).toEqual({ current: 10, max: 12 });

    const sneakAttack = await srd.roll(levelFiveRogue.json().actor.id, { rollId: "feature-sneak-attack-damage", applyEffect: true, effectChoice: "Piercing", targetActorId: rogueTarget.json().id }, authHeaders);
    expect(sneakAttack.statusCode).toBe(200);
    expect(sneakAttack.json().resolution).toMatchObject({ action: { kind: "free", metadata: { activation: "on-hit" } }, effects: [expect.objectContaining({ type: "damage", damageType: "piercing", effectChoice: "Piercing", choiceKind: "damageType" })] });
    expect(Number((store.state.actors.find((actor) => actor.id === rogueTarget.json().id)?.data.hp as { current: number }).current)).toBeLessThan(10);

    const cunningStrike = await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${levelFiveRogue.json().actor.id}/roll`,
      headers: { "x-user-id": "usr_demo_player" },
      payload: { rollId: "feature-cunning-strike" }
    });
    expect(cunningStrike.statusCode).toBe(200);
    expect(cunningStrike.json().roll.formula).toBe("0");
    expect(cunningStrike.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-cunning-strike", formula: "0", metadata: expect.objectContaining({ saveDc: 14, sneakAttackDice: 3 }) }));
  });

  it("resolves Channel Divinity, Preserve Life and Sear Undead for clerics", async () => {
    const levelTwoCleric = await srd.createCharacter({ templateId: "cleric", name: "SRD Level Two Cleric", ownerUserId: "usr_demo_player" });
    expect(levelTwoCleric.statusCode).toBe(200);
    const levelTwoClericAdvance = await srd.advance(levelTwoCleric.json().actor.id, "cleric", 2);
    expect(levelTwoClericAdvance.statusCode).toBe(200);
    expect(levelTwoClericAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 2,
        features: expect.arrayContaining(["Channel Divinity", "Divine Spark", "Turn Undead"]),
        resources: { channelDivinity: { current: 2, max: 2, recovery: "short" } }
      })
    );
    expect(levelTwoClericAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-divine-spark-healing", formula: "1d8+3", metadata: expect.objectContaining({ resource: "channelDivinity", rangeFt: 30 }) }),
        expect.objectContaining({ id: "feature-divine-spark-damage", formula: "1d8+3", metadata: expect.objectContaining({ save: { ability: "constitution", dc: 13, success: "half" } }) }),
        expect.objectContaining({ id: "feature-turn-undead", formula: "0", metadata: expect.objectContaining({ save: { ability: "wisdom", dc: 13 } }) })
      ])
    );

    const levelThreeLifeCleric = await srd.createCharacter({ templateId: "cleric", name: "SRD Level Three Life Cleric", ownerUserId: "usr_demo_player" });
    expect(levelThreeLifeCleric.statusCode).toBe(200);
    const levelThreeLifeClericAdvance = await srd.advance(levelThreeLifeCleric.json().actor.id, "cleric", 3);
    expect(levelThreeLifeClericAdvance.json().actor.data.features).toEqual(expect.arrayContaining(["Life Domain", "Disciple of Life", "Life Domain Spells", "Preserve Life"]));
    expect(levelThreeLifeClericAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-life-disciple-of-life", formula: "3", metadata: expect.objectContaining({ healingBonus: "2 + spell slot level" }) }),
        expect.objectContaining({ id: "feature-life-preserve-life", formula: "15", metadata: expect.objectContaining({ resource: "channelDivinity", target: "Bloodied creatures" }) }),
        expect.objectContaining({ label: "Cure Wounds Healing", formula: "2d8+3+3" })
      ])
    );

    const levelFiveCleric = await srd.createCharacter({ templateId: "cleric", name: "SRD Level Five Cleric", ownerUserId: "usr_demo_player" });
    expect(levelFiveCleric.statusCode).toBe(200);
    const levelFiveClericAdvance = await srd.advance(levelFiveCleric.json().actor.id, "cleric", 5);
    expect(levelFiveClericAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 5,
        features: expect.arrayContaining(["Life Domain", "Disciple of Life", "Preserve Life", "Channel Divinity", "Divine Spark", "Turn Undead", "Sear Undead"]),
        resources: { channelDivinity: { current: 2, max: 2, recovery: "short" } }
      })
    );
    expect(levelFiveClericAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-turn-undead", formula: "0", metadata: expect.objectContaining({ searUndead: { formula: "3d8", damageType: "Radiant" } }) }),
        expect.objectContaining({ id: "feature-sear-undead-damage", formula: "3d8", metadata: expect.objectContaining({ trigger: "Turn Undead failed save", damageType: "Radiant" }) }),
        expect.objectContaining({ id: "feature-life-preserve-life", formula: "25" }),
        expect.objectContaining({ label: "Cure Wounds Healing", formula: "2d8+3+3" })
      ])
    );

    const levelSeventeenLifeCleric = await srd.createCharacter({ templateId: "cleric", name: "SRD Level Seventeen Life Cleric", ownerUserId: "usr_demo_player" });
    expect(levelSeventeenLifeCleric.statusCode).toBe(200);
    const levelSeventeenLifeClericAdvance = await srd.advance(levelSeventeenLifeCleric.json().actor.id, "cleric", 17);
    expect(levelSeventeenLifeClericAdvance.json().actor.data.features).toEqual(expect.arrayContaining(["Blessed Healer", "Supreme Healing"]));
    expect(levelSeventeenLifeClericAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-life-blessed-healer", formula: "3", metadata: expect.objectContaining({ selfHealing: "2 + spell slot level" }) }),
        expect.objectContaining({ id: "feature-life-supreme-healing", formula: "0", metadata: expect.objectContaining({ maximizeHealingDice: true }) }),
        expect.objectContaining({ label: "Cure Wounds Healing", formula: expect.stringMatching(/^16\+\d+\+3$/) })
      ])
    );

    const divineSparkTarget = await srd.createTarget("SRD Divine Spark Target", 3);
    expect(divineSparkTarget.statusCode).toBe(200);

    const searUndeadTarget = await srd.createTarget("SRD Sear Undead Target", 10);
    expect(searUndeadTarget.statusCode).toBe(200);

    const preserveLife = await srd.roll(levelThreeLifeCleric.json().actor.id, { rollId: "feature-life-preserve-life", consumeResources: true }, authHeaders);
    expect(preserveLife.statusCode).toBe(200);
    expect(preserveLife.json().roll.formula).toBe("15");
    expect(preserveLife.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-life-preserve-life", metadata: expect.objectContaining({ target: "Bloodied creatures", maximumPerTarget: "half Hit Point maximum" }) }));
    expect(preserveLife.json().usage.consumed).toEqual([{ type: "resource", key: "channelDivinity", label: "Channel Divinity", amount: 1, remaining: 1 }]);

    const searTurnUndead = await srd.roll(levelFiveCleric.json().actor.id, { rollId: "feature-turn-undead", consumeResources: true }, authHeaders);
    expect(searTurnUndead.statusCode).toBe(200);
    expect(searTurnUndead.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-turn-undead", metadata: expect.objectContaining({ searUndead: { formula: "3d8", damageType: "Radiant" } }) }));
    expect(searTurnUndead.json().usage.consumed).toEqual([{ type: "resource", key: "channelDivinity", label: "Channel Divinity", amount: 1, remaining: 1 }]);

    const searUndeadDamage = await srd.roll(levelFiveCleric.json().actor.id, { rollId: "feature-sear-undead-damage", applyEffect: true, targetActorId: searUndeadTarget.json().id }, authHeaders);
    expect(searUndeadDamage.statusCode).toBe(200);
    expect(searUndeadDamage.json().roll.formula).toBe("3d8");
    expect(searUndeadDamage.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-sear-undead-damage", formula: "3d8", metadata: expect.objectContaining({ damageType: "Radiant" }) }));
    expect(searUndeadDamage.json().effect).toEqual(expect.objectContaining({ type: "damage", targetActorId: searUndeadTarget.json().id, pool: "hp", before: 10, max: 12 }));
    expect(store.state.actors.find((actor) => actor.id === searUndeadTarget.json().id)?.data.hp).toEqual({ current: searUndeadDamage.json().effect.after, max: 12 });

    const divineSpark = await srd.roll(levelTwoCleric.json().actor.id, { rollId: "feature-divine-spark-healing", consumeResources: true, applyEffect: true, targetActorId: divineSparkTarget.json().id }, authHeaders);
    expect(divineSpark.statusCode).toBe(200);
    expect(divineSpark.json().roll.formula).toBe("1d8+3");
    expect(divineSpark.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-divine-spark-healing", formula: "1d8+3", metadata: expect.objectContaining({ resource: "channelDivinity" }) }));
    expect(divineSpark.json().usage.consumed).toEqual([{ type: "resource", key: "channelDivinity", label: "Channel Divinity", amount: 1, remaining: 1 }]);
    expect(divineSpark.json().effect).toEqual(expect.objectContaining({ type: "healing", targetActorId: divineSparkTarget.json().id, pool: "hp", before: 3, max: 12 }));

    const turnUndead = await srd.roll(levelTwoCleric.json().actor.id, { rollId: "feature-turn-undead", consumeResources: true }, authHeaders);
    expect(turnUndead.statusCode).toBe(200);
    expect(turnUndead.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-turn-undead", formula: "0", metadata: expect.objectContaining({ save: { ability: "wisdom", dc: 13 } }) }));
    expect(turnUndead.json().usage.consumed).toEqual([{ type: "resource", key: "channelDivinity", label: "Channel Divinity", amount: 1, remaining: 0 }]);

    const depletedChannelDivinity = await srd.roll(levelTwoCleric.json().actor.id, { rollId: "feature-divine-spark-damage", consumeResources: true }, authHeaders);
    expect(depletedChannelDivinity.statusCode).toBe(409);
    expect(depletedChannelDivinity.json().message).toContain("Insufficient channel divinity");

    const clericShortRest = await srd.rest(levelTwoCleric.json().actor.id, { restType: "short" }, authHeaders);
    expect(clericShortRest.statusCode).toBe(200);
    expect(clericShortRest.json().actor.data.resources).toEqual({ channelDivinity: { current: 1, max: 2, recovery: "short" } });
    expect(clericShortRest.json().rest.recovered.resources).toEqual(expect.objectContaining({ channelDivinity: 1 }));
  });

  it("tracks Second Wind, Action Surge, Tactical Mind and weapon attacks for fighters", async () => {
    const fighter = await srd.createCharacter({ templateId: "fighter", name: "SRD Fighter", ownerUserId: "usr_demo_player" });
    expect(fighter.statusCode).toBe(200);
    expect(fighter.json().actor.data.resources).toEqual({ secondWind: { current: 2, max: 2, recovery: "short" } });
    expect(fighter.json().sheet.quickRolls).toEqual(expect.arrayContaining([expect.objectContaining({ id: "feature-second-wind-healing", label: "Second Wind Healing", formula: "1d10+1" })]));
    const storedFighter = store.state.actors.find((actor) => actor.id === fighter.json().actor.id)!;
    storedFighter.data = { ...storedFighter.data, hp: { current: 4, max: 12 } };

    const secondWind = await srd.roll(fighter.json().actor.id, { rollId: "feature-second-wind-healing", consumeResources: true, applyEffect: true });
    expect(secondWind.statusCode).toBe(200);
    expect(secondWind.json().roll.formula).toBe("1d10+1");
    expect(secondWind.json().usage).toEqual(expect.objectContaining({ systemId: "dnd-5e-srd" }));
    expect(secondWind.json().usage.consumed).toEqual([{ type: "resource", key: "secondWind", label: "Second Wind", amount: 1, remaining: 1 }]);
    expect(secondWind.json().effect).toEqual(expect.objectContaining({ type: "healing", targetActorId: fighter.json().actor.id, pool: "hp", before: 4, max: 12 }));
    expect(store.state.actors.find((actor) => actor.id === fighter.json().actor.id)?.data.resources).toEqual({ secondWind: { current: 1, max: 2, recovery: "short" } });

    const secondWindAgain = await srd.roll(fighter.json().actor.id, { rollId: "feature-second-wind-healing", consumeResources: true });
    expect(secondWindAgain.statusCode).toBe(200);
    expect(secondWindAgain.json().usage.consumed).toEqual([{ type: "resource", key: "secondWind", label: "Second Wind", amount: 1, remaining: 0 }]);

    const depletedSecondWind = await srd.roll(fighter.json().actor.id, { rollId: "feature-second-wind-healing", consumeResources: true });
    expect(depletedSecondWind.statusCode).toBe(409);
    expect(depletedSecondWind.json().message).toBe("Insufficient second wind");

    const shortRest = await srd.rest(fighter.json().actor.id, { restType: "short" });
    expect(shortRest.statusCode).toBe(200);
    expect(shortRest.json().actor.data.resources).toEqual({ secondWind: { current: 1, max: 2, recovery: "short" } });
    expect(shortRest.json().rest.recovered.resources).toEqual(expect.objectContaining({ secondWind: 1 }));

    const storedFighterAfterShortRest = store.state.actors.find((actor) => actor.id === fighter.json().actor.id)!;
    storedFighterAfterShortRest.data = { ...storedFighterAfterShortRest.data, resources: { secondWind: { current: 0, max: 2, recovery: "short" } } };
    const longRest = await srd.rest(fighter.json().actor.id, { restType: "long" });
    expect(longRest.statusCode).toBe(200);
    expect(longRest.json().actor.data.resources).toEqual({ secondWind: { current: 2, max: 2, recovery: "short" } });

    const levelTwoFighter = await srd.createCharacter({ templateId: "fighter", name: "SRD Level Two Fighter", ownerUserId: "usr_demo_player" });
    expect(levelTwoFighter.statusCode).toBe(200);
    const levelTwoAdvance = await srd.advance(levelTwoFighter.json().actor.id, "fighter", 2);
    expect(levelTwoAdvance.statusCode).toBe(200);
    expect(levelTwoAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 2,
        features: expect.arrayContaining(["Action Surge", "Tactical Mind"]),
        resources: {
          secondWind: { current: 2, max: 2, recovery: "short" },
          actionSurge: { current: 1, max: 1, recovery: "short" }
        }
      })
    );
    expect(levelTwoAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "feature-action-surge", label: "Action Surge", formula: "0" }),
        expect.objectContaining({ id: "feature-tactical-mind-bonus", label: "Tactical Mind Bonus", formula: "1d10" })
      ])
    );

    const actionSurge = await srd.roll(levelTwoFighter.json().actor.id, { rollId: "feature-action-surge", consumeResources: true });
    expect(actionSurge.statusCode).toBe(200);
    expect(actionSurge.json().roll.formula).toBe("0");
    expect(actionSurge.json().quickRoll).toEqual(expect.objectContaining({ id: "feature-action-surge", formula: "0" }));
    expect(actionSurge.json().usage.consumed).toEqual([{ type: "resource", key: "actionSurge", label: "Action Surge", amount: 1, remaining: 0 }]);
    expect(store.state.actors.find((actor) => actor.id === levelTwoFighter.json().actor.id)?.data.resources).toEqual({
      secondWind: { current: 2, max: 2, recovery: "short" },
      actionSurge: { current: 0, max: 1, recovery: "short" }
    });

    const depletedActionSurge = await srd.roll(levelTwoFighter.json().actor.id, { rollId: "feature-action-surge", consumeResources: true });
    expect(depletedActionSurge.statusCode).toBe(409);
    expect(depletedActionSurge.json().message).toBe("Insufficient action surge");

    const tacticalMindFailedCheck = await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${levelTwoFighter.json().actor.id}/roll`,
      headers: { "x-user-id": "usr_demo_player" },
      payload: { rollId: "ability-strength" }
    });
    expect(tacticalMindFailedCheck.statusCode).toBe(200);
    const tacticalMindFailedRoll = tacticalMindFailedCheck.json().roll as { id: string; total: number };
    const tacticalMind = await srd.roll(levelTwoFighter.json().actor.id, { rollId: "feature-tactical-mind-bonus", consumeResources: true, tacticalMindCheck: { failedCheckRollId: tacticalMindFailedRoll.id, dc: tacticalMindFailedRoll.total + 1 } });
    expect(tacticalMind.statusCode).toBe(200);
    expect(tacticalMind.json().roll.formula).toBe("1d10");
    expect(tacticalMind.json().usage.consumed).toEqual([{ type: "resource", key: "secondWind", label: "Second Wind", amount: 1, remaining: 1 }]);

    const storedLevelTwoFighter = store.state.actors.find((actor) => actor.id === levelTwoFighter.json().actor.id)!;
    storedLevelTwoFighter.data = {
      ...storedLevelTwoFighter.data,
      resources: {
        secondWind: { current: 0, max: 2, recovery: "short" },
        actionSurge: { current: 0, max: 1, recovery: "short" }
      }
    };
    const levelTwoShortRest = await srd.rest(levelTwoFighter.json().actor.id, { restType: "short" });
    expect(levelTwoShortRest.statusCode).toBe(200);
    expect(levelTwoShortRest.json().actor.data.resources).toEqual({
      secondWind: { current: 1, max: 2, recovery: "short" },
      actionSurge: { current: 1, max: 1, recovery: "short" }
    });
    expect(levelTwoShortRest.json().rest.recovered.resources).toEqual(expect.objectContaining({ secondWind: 1, actionSurge: 1 }));

    const levelFiveFighter = await srd.createCharacter({ templateId: "fighter", name: "SRD Level Five Fighter", ownerUserId: "usr_demo_player" });
    expect(levelFiveFighter.statusCode).toBe(200);
    const levelFiveAdvance = await srd.advance(levelFiveFighter.json().actor.id, "fighter", 5);
    const levelFiveLongsword = levelFiveFighter.json().items.find((item: { name: string }) => item.name === "Longsword");
    const levelFiveLongswordAttackRollId = `item-${levelFiveLongsword.id}-attack`;
    const levelFiveLongswordRollId = `item-${levelFiveLongsword.id}-damage`;
    expect(levelFiveAdvance.json().actor.data).toEqual(
      expect.objectContaining({
        level: 5,
        features: expect.arrayContaining(["Champion", "Improved Critical", "Remarkable Athlete", "Extra Attack", "Tactical Shift"]),
        combat: expect.objectContaining({ attacksPerAction: 2, tacticalShift: { movementFt: 15, opportunityAttacks: false } })
      })
    );
    expect(levelFiveAdvance.json().sheet.quickRolls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "initiative", label: "Initiative", formula: "2d20kh1+1", metadata: expect.objectContaining({ feature: "Remarkable Athlete", advantage: true }) }),
        expect.objectContaining({ id: "skill-athletics", label: "Athletics Check", formula: "2d20kh1+7", metadata: expect.objectContaining({ feature: "Remarkable Athlete", advantage: true }) }),
        expect.objectContaining({ id: "feature-champion-critical-range", label: "Improved Critical", formula: "0", metadata: expect.objectContaining({ minimumD20: 19, range: "19-20" }) }),
        expect.objectContaining({ id: "feature-champion-remarkable-athlete", label: "Remarkable Athlete", formula: "0", metadata: expect.objectContaining({ criticalHitMovement: { movementFt: 15, opportunityAttacks: false } }) }),
        expect.objectContaining({ id: "feature-second-wind-healing", formula: "1d10+5", metadata: expect.objectContaining({ action: "Bonus Action", tacticalShift: { movementFt: 15, opportunityAttacks: false } }) }),
        expect.objectContaining({ id: levelFiveLongswordAttackRollId, formula: "1d20+7", metadata: expect.objectContaining({ attacksPerAction: 2, feature: "Extra Attack", attackType: "weapon", proficiencyBonus: 3, criticalHitOn: "19-20", criticalRange: expect.objectContaining({ minimumD20: 19 }) }) }),
        expect.objectContaining({ id: levelFiveLongswordRollId, formula: "1d8+4", metadata: expect.objectContaining({ activation: "on-hit", attacksPerAction: 2, feature: "Extra Attack" }) })
      ])
    );
    const levelFiveWeaponAttackRoll = await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${levelFiveFighter.json().actor.id}/roll`,
      headers: { "x-user-id": "usr_demo_player" },
      payload: { rollId: levelFiveLongswordAttackRollId }
    });
    expect(levelFiveWeaponAttackRoll.statusCode).toBe(200);
    expect(levelFiveWeaponAttackRoll.json().quickRoll).toEqual(expect.objectContaining({ id: levelFiveLongswordAttackRollId, formula: "1d20+7", metadata: expect.objectContaining({ attacksPerAction: 2, feature: "Extra Attack", criticalHitOn: "19-20" }) }));
    const levelFiveWeaponRoll = await app.inject({
      method: "POST",
      url: `/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/${levelFiveFighter.json().actor.id}/roll`,
      headers: { "x-user-id": "usr_demo_player" },
      payload: { rollId: levelFiveLongswordRollId }
    });
    expect(levelFiveWeaponRoll.statusCode).toBe(200);
    expect(levelFiveWeaponRoll.json().quickRoll).toEqual(expect.objectContaining({ id: levelFiveLongswordRollId, formula: "1d8+4", metadata: expect.objectContaining({ activation: "on-hit", attacksPerAction: 2, feature: "Extra Attack" }) }));
  });

  it("purchases a healer's kit and ammunition with item quantities and charges", async () => {
    const gearBuyer = await srd.createCharacter({ templateId: "fighter", name: "SRD Gear Buyer", ownerUserId: "usr_demo_player" });
    expect(gearBuyer.statusCode).toBe(200);
    const healersKitPurchase = await srd.purchase(gearBuyer.json().actor.id, "healers-kit", 1);
    expect(healersKitPurchase.statusCode).toBe(200);
    expect(healersKitPurchase.json().purchase).toEqual(expect.objectContaining({ entryId: "healers-kit", quantity: 1, unitCostGp: 5, totalCostGp: 5, currency: { gp: 45, sp: 0, cp: 0 } }));
    expect(healersKitPurchase.json().item).toEqual(expect.objectContaining({ name: "Healer's Kit", data: expect.objectContaining({ uses: 10, stabilizesAtZeroHp: true, purchasedForGp: 5 }) }));
    const arrowsPurchase = await srd.purchase(gearBuyer.json().actor.id, "arrows", 2);
    expect(arrowsPurchase.statusCode).toBe(200);
    expect(arrowsPurchase.json().purchase).toEqual(expect.objectContaining({ entryId: "arrows", quantity: 2, unitCostGp: 1, totalCostGp: 2, currency: { gp: 43, sp: 0, cp: 0 } }));
    expect(arrowsPurchase.json().item).toEqual(expect.objectContaining({ name: "Arrows", data: expect.objectContaining({ quantity: 40, weightLb: 0.05, purchasedForGp: 2, ammunition: "arrow", amountPerPurchase: 20, storage: "quiver" }) }));
  });
});
