import type { AreaSpellImpact } from "@open-tabletop/api-contracts";
import { createTimestamped, type Actor, type Item } from "@open-tabletop/core";
import {
  applyDnd5eSrdCondition, dnd5eSrdActorDamageDefenses, dnd5eSrdConditionImmunities,
  dnd5eSrdMonsterActorData, dnd5eSrdMonsterDefenseUpdate, dnd5eSrdResolveDamageComponents,
} from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import { applyHomebrewAftermath, applySpellCondition, type SpellSheets } from "./spell-aftermath.js";
import { MemoryStateStore } from "./store.js";

// Grouped independently by condition from the System Reference Document 5.2.1,
// pp. 250–364, Wizards of the Coast LLC, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).
// https://media.dndbeyond.com/compendium-images/srd/5.2/SRD_CC_v5.2.1.pdf
const immune: Record<string, string[]> = {
  blinded: [
    "death-dog", "ettin", "gelatinous-cube", "gray-ooze", "hydra", "shrieker-fungus", "violet-fungus",
  ],
  charmed: [
    "animated-armor", "balor", "black-pudding", "clay-golem", "death-dog", "deva", "doppelganger", "ettin",
    "flesh-golem", "flying-sword", "gelatinous-cube", "ghast", "ghost", "ghoul", "gray-ooze", "guardian-naga",
    "homunculus", "hydra", "iron-golem", "lemure", "lich", "mummy", "mummy-lord", "night-hag", "ochre-jelly",
    "planetar", "rug-of-smothering", "shield-guardian", "shrieker-fungus", "solar", "specter",
    "sphinx-of-lore", "sphinx-of-valor", "stone-golem", "swarm-of-bats", "swarm-of-crawling-claws",
    "swarm-of-insects", "swarm-of-piranhas", "swarm-of-rats", "swarm-of-ravens", "swarm-of-venomous-snakes",
    "violet-fungus", "wraith",
  ],
  deafened: [
    "animated-armor", "black-pudding", "death-dog", "ettin", "flying-sword", "gelatinous-cube", "gray-ooze",
    "hydra", "ochre-jelly", "rug-of-smothering", "shambling-mound", "shrieker-fungus", "violet-fungus",
  ],
  exhaustion: [
    "air-elemental", "animated-armor", "black-pudding", "clay-golem", "deva", "earth-elemental",
    "fire-elemental", "flesh-golem", "flying-sword", "gargoyle", "gelatinous-cube", "ghast", "ghost", "ghoul",
    "gorgon", "gray-ooze", "ice-mephit", "invisible-stalker", "iron-golem", "lich", "magma-mephit", "mummy",
    "mummy-lord", "ochre-jelly", "ogre-zombie", "planetar", "rug-of-smothering", "shadow", "shambling-mound",
    "shield-guardian", "skeleton", "solar", "specter", "steam-mephit", "stone-golem",
    "swarm-of-crawling-claws", "water-elemental", "wight", "will-o-wisp", "wraith", "zombie",
  ],
  frightened: [
    "animated-armor", "balor", "bearded-devil", "black-pudding", "clay-golem", "cloaker", "death-dog", "deva",
    "ettin", "flesh-golem", "flying-sword", "gelatinous-cube", "ghost", "gray-ooze", "hydra", "iron-golem",
    "knight", "kraken", "lemure", "lich", "mummy", "mummy-lord", "nalfeshnee", "ochre-jelly", "planetar",
    "rug-of-smothering", "shadow", "shield-guardian", "shrieker-fungus", "solar", "sphinx-of-lore",
    "sphinx-of-valor", "stone-golem", "swarm-of-bats", "swarm-of-crawling-claws", "swarm-of-insects",
    "swarm-of-piranhas", "swarm-of-rats", "swarm-of-ravens", "swarm-of-venomous-snakes", "violet-fungus",
  ],
  grappled: [
    "air-elemental", "black-pudding", "fire-elemental", "ghost", "gray-ooze", "invisible-stalker", "kraken",
    "ochre-jelly", "shadow", "specter", "swarm-of-bats", "swarm-of-crawling-claws", "swarm-of-insects",
    "swarm-of-piranhas", "swarm-of-rats", "swarm-of-ravens", "swarm-of-venomous-snakes", "water-elemental",
    "will-o-wisp", "wraith",
  ],
  incapacitated: ["swarm-of-crawling-claws"],
  paralyzed: [
    "air-elemental", "animated-armor", "clay-golem", "earth-elemental", "fire-elemental", "flesh-golem",
    "flying-sword", "ghost", "guardian-naga", "invisible-stalker", "iron-golem", "kraken", "lich", "mummy",
    "mummy-lord", "rug-of-smothering", "shadow", "shield-guardian", "specter", "stone-golem", "swarm-of-bats",
    "swarm-of-crawling-claws", "swarm-of-insects", "swarm-of-piranhas", "swarm-of-rats", "swarm-of-ravens",
    "swarm-of-venomous-snakes", "water-elemental", "will-o-wisp", "wraith", "xorn",
  ],
  petrified: [
    "air-elemental", "animated-armor", "clay-golem", "cockatrice", "earth-elemental", "fire-elemental",
    "flesh-golem", "flying-sword", "gargoyle", "ghost", "gorgon", "invisible-stalker", "iron-golem",
    "rug-of-smothering", "shadow", "shield-guardian", "specter", "stone-golem", "swarm-of-bats",
    "swarm-of-crawling-claws", "swarm-of-insects", "swarm-of-piranhas", "swarm-of-rats", "swarm-of-ravens",
    "swarm-of-venomous-snakes", "water-elemental", "will-o-wisp", "wraith", "xorn",
  ],
  poisoned: [
    "adult-green-dragon", "air-elemental", "ancient-green-dragon", "animated-armor", "azer-sentinel", "balor",
    "barbed-devil", "bearded-devil", "bone-devil", "chain-devil", "chuul", "clay-golem", "dretch",
    "earth-elemental", "erinyes", "fire-elemental", "flesh-golem", "flying-sword", "gargoyle", "ghast",
    "ghost", "ghoul", "glabrezu", "green-dragon-wyrmling", "guardian-naga", "hezrou", "homunculus",
    "horned-devil", "ice-devil", "ice-mephit", "imp", "invisible-stalker", "iron-golem", "lemure", "lich",
    "magma-mephit", "mummy", "mummy-lord", "nalfeshnee", "ogre-zombie", "quasit", "rug-of-smothering",
    "shadow", "shield-guardian", "skeleton", "solar", "specter", "steam-mephit", "stone-golem",
    "swarm-of-crawling-claws", "vrock", "water-elemental", "wight", "will-o-wisp", "wraith", "xorn",
    "young-green-dragon", "zombie",
  ],
  prone: [
    "air-elemental", "black-pudding", "fire-elemental", "gelatinous-cube", "ghost", "gibbering-mouther",
    "gray-ooze", "invisible-stalker", "mimic", "ochre-jelly", "shadow", "specter", "swarm-of-bats",
    "swarm-of-crawling-claws", "swarm-of-insects", "swarm-of-piranhas", "swarm-of-rats", "swarm-of-ravens",
    "swarm-of-venomous-snakes", "water-elemental", "will-o-wisp", "wraith",
  ],
  restrained: [
    "air-elemental", "black-pudding", "fire-elemental", "ghost", "gray-ooze", "guardian-naga",
    "invisible-stalker", "kraken", "ochre-jelly", "shadow", "specter", "swarm-of-bats",
    "swarm-of-crawling-claws", "swarm-of-insects", "swarm-of-piranhas", "swarm-of-rats", "swarm-of-ravens",
    "swarm-of-venomous-snakes", "water-elemental", "will-o-wisp", "wraith",
  ],
  stunned: [
    "death-dog", "ettin", "hydra", "swarm-of-bats", "swarm-of-crawling-claws", "swarm-of-insects",
    "swarm-of-piranhas", "swarm-of-rats", "swarm-of-ravens", "swarm-of-venomous-snakes",
  ],
  unconscious: [
    "air-elemental", "death-dog", "earth-elemental", "ettin", "fire-elemental", "hydra", "invisible-stalker",
    "shadow", "specter", "water-elemental", "will-o-wisp", "wraith",
  ],
};


const gm = "usr_demo_gm";
const player = "usr_demo_player";
const now = "2026-01-01T00:00:00.000Z";

function monster(id: string): Actor {
  return createTimestamped("act", {
    campaignId: "camp_demo", systemId: "dnd-5e-srd", type: "monster" as const, name: id, permissions: {},
    ownerUserId: player, data: dnd5eSrdMonsterActorData(id)!,
  });
}

function block(actor: Actor) {
  return (actor.data.monster as { statBlock: Record<string, unknown> }).statBlock;
}

function legacy(id: string) {
  const actor = monster(id);
  delete block(actor).damageDefenses;
  delete block(actor).conditionImmunities;
  return actor;
}

describe("SRD monster defenses", () => {
  it("keeps immune conditions off the sheet and tracker through manual and spell applications", () => {
    const actors = new Map([...new Set(Object.values(immune).flat())].map(id => [id, monster(id)]));
    expect(actors.size).toBe(87);
    expect(Object.values(immune).flat()).toHaveLength(349);
    for (const [id, actor] of actors) {
      const before = structuredClone(actor);
      const expected = Object.keys(immune).filter(condition => immune[condition]!.includes(id));
      expect(dnd5eSrdConditionImmunities(actor).sort(), id).toEqual(expected);
      const sheets: SpellSheets = { actors: new Map([[actor.id, actor]]), inventory: new Map(), changed: new Map() };
      for (const condition of expected) {
        const label = id + " " + condition;
        expect(() => applyDnd5eSrdCondition(actor, condition), label).toThrow(/immune/);
        const impact: AreaSpellImpact = { actorId: actor.id, cover: "none", incoming: 0, defense: "normal",
          damage: 0, hpBefore: 10, hpAfter: 10, absorbed: 0, save: { passed: false } };
        const spell: Item = createTimestamped("itm", {
          campaignId: actor.campaignId, systemId: actor.systemId, type: "spell", name: "Test spell",
          data: { condition, save: { ability: "wisdom" } },
        });
        const cast = { casterId: "caster", rollId: "roll", spellId: spell.id, name: spell.name, startedAt: now };
        applyHomebrewAftermath(sheets, { ...cast, spell, impacts: [impact], dc: 14, now });
        expect(impact.note, label).toMatch(/immune/i);
        if (condition === "prone" || condition === "restrained") {
          expect(applySpellCondition(sheets, { cast, condition, impacts: [impact], dc: 14, now })).toBeUndefined();
          expect(impact.condition, label).toBe("immune");
        }
        expect(sheets.changed.size, label).toBe(0);
      }
      expect(actor).toEqual(before);
    }
    expect(applyDnd5eSrdCondition(monster("commoner"), "poisoned").conditions).toHaveLength(1);
  });

  it("separates intrinsic damage defenses from gear, riders, and the Erinyes rope", () => {
    const loss = (actor: Actor, type: string, items: Item[] = []) =>
      dnd5eSrdResolveDamageComponents(actor, items, [{ amount: 6, damageType: type }]).totalDamage;
    for (const id of ["animated-armor", "flying-sword", "rug-of-smothering"]) {
      for (const type of ["poison", "psychic"]) expect(loss(monster(id), type), id).toBe(0);
    }
    const owl = monster("giant-owl");
    for (const type of ["necrotic", "radiant"]) expect(loss(owl, type)).toBe(3);
    const demon = monster("glabrezu");
    for (const type of ["cold", "fire", "lightning"]) expect(loss(demon, type)).toBe(3);
    expect(loss(demon, "poison")).toBe(0);
    expect(loss(monster("erinyes"), "psychic")).toBe(6);
    expect(dnd5eSrdActorDamageDefenses(monster("nightmare"))).toMatchObject({ resistance: [], immunity: ["fire"] });
    expect(loss(monster("half-dragon"), "fire")).toBe(3);
    const gear = createTimestamped("itm", {
      campaignId: owl.campaignId, systemId: owl.systemId, actorId: owl.id, type: "item", name: "Mantle",
      data: { equipped: true, requiresAttunement: true, resistance: ["necrotic", "cold"] },
    });
    expect(loss(owl, "cold", [gear])).toBe(6);
    owl.data.rulesEngine = { attunedItemIds: [gear.id] };
    expect(loss(owl, "cold", [gear])).toBe(3);
    expect(loss(owl, "necrotic", [gear])).toBe(3);
    expect(loss(legacy("erinyes"), "psychic")).toBe(0);
  });

  it("keeps custom blocks, edits and other actor instances independent", () => {
    const edited = monster("skeleton");
    (block(edited).conditionImmunities as string[]).length = 0;
    (block(edited).damageDefenses as { immunity: string[] }).immunity.length = 0;
    expect(dnd5eSrdConditionImmunities(monster("skeleton"))).toContain("poisoned");
    expect(dnd5eSrdActorDamageDefenses(monster("skeleton")).immunity).toContain("poison");
    expect(dnd5eSrdMonsterDefenseUpdate(edited)).toBeUndefined();
    for (const changes of [{ source: "My version" }, { traits: [{ name: "Psychic Immunity" }] },
      { conditionImmunities: [] }, { damageDefenses: {} }, { creatureType: "Construct" }]) {
      const actor = legacy("skeleton");
      Object.assign(block(actor), changes);
      expect(dnd5eSrdMonsterDefenseUpdate(actor)).toBeUndefined();
    }
    expect(dnd5eSrdMonsterDefenseUpdate(legacy("commoner"))).toBeUndefined();
  });


  it("limits the opt-in repair to matching legacy defenses, a manager and the reviewed revision", async () => {
    const store = new MemoryStateStore();
    const actor = legacy("skeleton");
    actor.data.hp = { current: 1, max: 20 };
    block(actor).initiative = 11;
    actor.data.conditions = [{ id: "poisoned" }];
    store.state.actors.push(actor);
    const before = structuredClone(actor);
    const app = await buildApp({ store });
    try {
      const headers = (id: string, key: string) => ({ "x-user-id": id, "idempotency-key": "monster-defenses:" + key });
      const body = (id: string) => ({ expectedUpdatedAt: before.updatedAt, refreshMonsterDefenses: { expectedUserId: id, confirm: true } });
      const patch = (key: string, payload: object, id = gm) => app.inject({
        method: "PATCH", url: "/api/v1/actors/" + actor.id, headers: headers(id, key), payload,
      });
      const read = () => store.state.actors.find(row => row.id === actor.id)!;
      const sheet = await app.inject({
        method: "GET", url: "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/actors/" + actor.id + "/sheet",
        headers: { "x-user-id": gm },
      });
      expect(sheet.json().data.monsterDefenseUpdate.conditionImmunities).toContain("poisoned");
      expect((await patch("not-manager", body(player), player)).statusCode).toBe(403);
      expect((await patch("wrong-viewer", body(player))).statusCode).toBe(403);
      expect((await patch("combined", { ...body(gm), name: "Other" })).statusCode).toBe(400);
      expect((await patch("old", { ...body(gm), expectedUpdatedAt: now })).statusCode).toBe(409);
      expect(read()).toEqual(before);
      const update = await patch("defenses", body(gm));
      expect(update.statusCode, update.body).toBe(200);
      const replay = await patch("defenses", body(gm));
      expect(replay.headers["idempotency-replayed"]).toBe("true");
      const expected = structuredClone(before.data);
      const stock = block(monster("skeleton"));
      Object.assign(block({ ...before, data: expected }), { damageDefenses: stock.damageDefenses, conditionImmunities: stock.conditionImmunities });
      expect(read().data).toEqual(expected);
      expect((await patch("again", { ...body(gm), expectedUpdatedAt: read().updatedAt })).statusCode).toBe(409);
      const restored = new MemoryStateStore(JSON.parse(JSON.stringify(store.state)));
      const saved = restored.state.actors.find(row => row.id === actor.id)!;
      expect(saved.data).toEqual(expected);
      expect(dnd5eSrdMonsterDefenseUpdate(saved)).toBeUndefined();
      expect(dnd5eSrdConditionImmunities(saved)).toContain("poisoned");
    } finally {
      await app.close();
    }
  });
});
