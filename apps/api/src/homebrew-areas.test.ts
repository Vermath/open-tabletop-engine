import type { Actor, Item } from "@open-tabletop/api-contracts";
import { createTimestamped } from "@open-tabletop/core";
import { buildDndCustomContent, dnd5eSrdActorConditions, dndHomebrewEquipmentData } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { campaignId, gm, health, player, roll } from "./fixtures/area-spells.js";
import { fight } from "./fixtures/spell-fight.js";

type Fight = Awaited<ReturnType<typeof fight>>;
const conditions = (actor: Actor) => dnd5eSrdActorConditions(actor).map((row) => row.id);
const effects = (actor: Actor) => ((actor.data.rulesEngine as { activeEffects?: Array<Record<string, unknown>> } | undefined)?.activeEffects ?? []);

function own(t: Fight, name: string, data: Item["data"]) {
  const item: Item = createTimestamped("item", { systemId: t.caster.systemId, campaignId, actorId: t.caster.id, type: "spell", name, data });
  t.state.items.push(item);
  return item;
}
/** The way a grant puts a campaign spell on a sheet. */
function spell(t: Fight, name: string, data: Record<string, unknown>) {
  const id = "campaign-item:" + name.toLowerCase().replaceAll(" ", "-");
  const draft = buildDndCustomContent({
    id, kind: "spell", name, summary: "From a book.", sourceName: "Test book", sourceVersion: "1", contentVersion: "1",
    license: { usage: "private_home_game", name: "Private" },
    data: { description: "Text", classes: [], school: "evocation", castingTime: "1 action", components: { verbal: true }, ...data },
  });
  if (!draft.ok) throw new Error(JSON.stringify(draft.errors));
  return own(t, name, { ...dndHomebrewEquipmentData(draft.entry, t.caster), compendiumId: id });
}
/** A pinned feat that reacts to its owner. */
function featWith(name: string, triggers: object[]) {
  const draft = buildDndCustomContent({
    id: "campaign-item:" + name.toLowerCase(), kind: "feat", name, summary: "From a book.", sourceName: "Test book", sourceVersion: "1", contentVersion: "1",
    license: { usage: "private_home_game", name: "Private" }, data: { description: "Text", category: "origin", benefits: triggers.map((trigger, index) => ({ name: ["Spellblade", "Busy"][index], description: "Text", triggers: [trigger] })) },
  });
  if (!draft.ok) throw new Error(JSON.stringify(draft.errors));
  return draft.entry;
}
const cast = (t: Fight, item: Item, slot: number, point = { x: 525, y: 325 }, user = player) => t.success(user, { action: "aim", aim: { ...t.aim(slot, item), point } });

describe("campaign spells on the map", () => {
  it("hits an area with two damage types and stuns whoever fails", async () => {
    const t = await fight();
    const item = spell(t, "Holy Nova", {
      level: 2, range: "120 feet", duration: "Instantaneous", damageFormula: "3d6", damageType: "radiant", upcastFormula: "1d6",
      secondaryDamageFormula: "1d8", secondaryDamageType: "thunder", saveAbility: "constitution", saveSuccess: "half",
      areaEffect: { shape: "sphere", sizeFt: 10 }, conditions: ["stunned"], conditionDuration: "1 minute", repeatSave: true,
    });
    await cast(t, item, 3);
    const pending = await t.pending();
    expect(pending.review).toMatchObject({ ability: "constitution", components: [{ damageType: "radiant", formula: expect.stringMatching(/^3d6\+1d6|^4d6/) }, { damageType: "thunder", formula: "1d8" }] });
    expect(pending.review?.targets.map((row) => row.actorId)).toContain("guard");
    const done = await t.success(gm, roll(pending, { note: "Dice", components: [{ damageType: "radiant", amount: 10 }, { damageType: "thunder", amount: 4 }],
      targets: [{ actorId: "guard", save: "failure" }, { actorId: "immune", save: "success" }] }, true));
    expect(done.result?.impacts.find((row) => row.actorId === "guard")).toMatchObject({ incoming: 14, note: "Stunned" });
    expect(conditions(t.guard.actor)).toContain("stunned");
    expect(conditions(t.protectedTarget.actor)).toEqual([]);
    expect(t.combat().combatants[1]!.conditions).toContain("stunned:10");
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 1 } });
    expect((await t.undo(done.undo!)).statusCode).toBe(200);
    expect(conditions(t.guard.actor)).toEqual([]);
    expect(t.caster.data.spellSlots).toMatchObject({ level3: { current: 2 } });
  });

  it("halves a campaign cantrip for an Evoker's Potent Cantrip, but not a feature's own action", async () => {
    const taken = async (feature: boolean) => {
      const t = await fight();
      t.caster.data.features = ["Potent Cantrip"];
      const item = spell(t, "Bile Burst", { level: 0, range: "120 feet", duration: "Instantaneous", damageFormula: "2d6", damageType: "acid", saveAbility: "dexterity", saveSuccess: "none", areaEffect: { shape: "sphere", sizeFt: 5 } });
      if (feature) item.data.homebrewAbility = "campaign-item:shout:0";
      await cast(t, item, 0);
      const pending = await t.pending();
      const done = await t.success(gm, roll(pending, { damage: 9, note: "Dice", targets: pending.review!.targets.map(({ actorId }) => ({ actorId, save: "success" as const })) }, true));
      return [pending.review?.potent, done.result?.impacts.find((row) => row.actorId === "guard")?.incoming];
    };
    expect(await taken(false)).toEqual([true, 4]);
    expect(await taken(true)).toEqual([undefined, 0]);
  });

  it("keeps consecrated ground on the map, for enemies only and without a save", async () => {
    const t = await fight();
    t.protectedTarget.token.disposition = "friendly";
    const item = spell(t, "Consecration", {
      level: 1, range: "60 ft", duration: "1 minute", damageFormula: "1d8", damageType: "radiant",
      areaEffect: { shape: "cylinder", sizeFt: 15 }, affects: "enemies", zone: { triggers: ["entry", "end"], difficultTerrain: true },
    });
    await cast(t, item, 1);
    const pending = await t.pending();
    expect(pending.review).toMatchObject({ ability: "automatic" });
    const reached = pending.review!.targets.map((row) => row.actorId);
    expect(reached).toContain("guard");
    expect(reached).not.toContain("immune");
    await t.success(gm, roll(pending, { note: "Dice", damage: 5 }, true));
    expect(health(t.guard.actor)).toBe(37); // 2 temporary Hit Points soak first.
    expect(t.zone()).toMatchObject({ ability: "automatic", spell: { custom: { shape: "circle", length: 15, affects: "enemies", rule: { rounds: 10, terrain: true } } } });
    expect((await t.snapshot(player)).combatZones).toMatchObject([{ spell: { custom: { length: 15 } } }]);
    await t.advance(); await t.advance();
    expect(t.zone().pending).toMatchObject([{ cause: "end", targets: [{ actorId: "guard" }] }]);
    await t.settle({ damage: 4, note: "Dice" });
    expect(health(t.guard.actor)).toBe(33);
    await t.walk(t.protectedTarget.token, 900);
    await t.walk(t.protectedTarget.token, 500);
    expect(t.zone().pending).toEqual([]);
  });

  it("ends what an aura gave when its concentration ends", async () => {
    const t = await fight();
    t.guard.token.x = 150;
    const item = spell(t, "Frost Presence", {
      level: 2, range: "Self", duration: "10 minutes", concentration: true, saveAbility: "wisdom",
      areaEffect: { shape: "emanation", sizeFt: 15 }, affects: "enemies", boost: { speedMultiplier: 0.5 }, conditions: ["frightened"],
      zone: { triggers: ["entry", "end"], followsCaster: true, waits: true },
    });
    const receipt = await cast(t, item, 2);
    expect(receipt.status).toBe("applied");
    await t.advance(); await t.advance();
    expect(t.zone().pending).toMatchObject([{ targets: [{ actorId: "guard" }] }]);
    await t.settle({ note: "Dice", targets: [{ actorId: "guard", save: "failure" }] });
    expect(conditions(t.guard.actor)).toContain("frightened");
    expect(effects(t.guard.actor).some((row) => row.kind === "spellBoost" && row.customBoost)).toBe(true);
    await t.endConcentration();
    expect(conditions(t.guard.actor)).toEqual([]);
    expect(effects(t.guard.actor)).toEqual([]);
  });

  it("takes back a condition its area gave twice", async () => {
    const t = await fight();
    t.guard.token.x = 150;
    const item = spell(t, "Dread Presence", {
      level: 2, range: "Self", duration: "10 minutes", concentration: true, saveAbility: "wisdom",
      areaEffect: { shape: "emanation", sizeFt: 15 }, affects: "enemies", conditions: ["frightened"], zone: { triggers: ["entry", "end"], followsCaster: true, waits: true },
    });
    await cast(t, item, 2);
    for (let i = 0; i < 2; i++) {
      await t.advance(); await t.advance();
      while (!t.zone().pending.length) await t.advance();
      await t.settle({ note: "Dice", targets: [{ actorId: "guard", save: "failure" }] });
      expect(conditions(t.guard.actor)).toContain("frightened");
    }
    await t.endConcentration();
    expect(conditions(t.guard.actor)).toEqual([]);
    expect(effects(t.guard.actor)).toEqual([]);
  });

  it("gives Magic Resistance against a lasting spell, but not a lasting ability", async () => {
    const saves = async (feature: boolean) => {
      const t = await fight();
      t.guard.token.x = 150;
      t.guard.actor.data.monster = { statBlock: { traits: [{ name: "Magic Resistance", description: "Advantage on saves against spells." }] } };
      const item = spell(t, "Chilling Aura", {
        level: 0, range: "Self", duration: "10 minutes", saveAbility: "wisdom", damageFormula: "1d6", damageType: "cold",
        areaEffect: { shape: "emanation", sizeFt: 15 }, affects: "enemies", zone: { triggers: ["end"], followsCaster: true, waits: true },
      });
      if (feature) item.data.homebrewAbility = "campaign-item:chill:0";
      await cast(t, item, 0);
      while (!t.zone().pending.length) await t.advance();
      await t.area({ action: "review", triggerId: t.zone().pending[0]!.id, rulings: {} });
      return t.zone().pending[0]!.dice!.map(({ roll }) => roll.formula).filter((formula) => formula.includes("d20"));
    };
    expect(await saves(false)).toEqual([expect.stringMatching(/^2d20kh1/)]);
    expect(await saves(true)).toEqual([expect.stringMatching(/^1d20/)]);
  });

  it("reaches the caster when an aura helps their own side", async () => {
    const t = await fight();
    const item = spell(t, "Mending Tide", {
      level: 2, range: "Self", duration: "10 minutes", boost: { armorClass: 1 },
      areaEffect: { shape: "emanation", sizeFt: 15 }, affects: "allies", zone: { triggers: ["start"], followsCaster: true, waits: true },
    });
    await cast(t, item, 2);
    for (let i = 0; i < 12 && !t.zone().pending.length; i++) await t.advance();
    expect(t.zone().pending).toMatchObject([{ cause: "start", targets: [{ actorId: t.caster.id }] }]);
  });

  it("leaves an emanation behind unless it moves with its caster", async () => {
    const t = await fight();
    const item = spell(t, "Blighted Ground", {
      level: 2, range: "Self", duration: "10 minutes", damageFormula: "1d8", damageType: "necrotic",
      areaEffect: { shape: "emanation", sizeFt: 15 }, zone: { triggers: ["entry", "end"], difficultTerrain: true, waits: true },
    });
    const start = { x: t.origin.x + t.origin.width / 2, y: t.origin.y + t.origin.height / 2 };
    await cast(t, item, 2);
    expect(t.zone()).toMatchObject({ point: start, spell: { custom: { shape: "emanation", length: 15, origin: { body: 2.5, elevation: 0 } } } });
    expect(t.zone().spell?.anchorTokenId).toBeUndefined();
    await t.walk(t.origin, t.origin.x + 500);
    // The caster isn't caught in it, and neither is anyone at the new place.
    expect(t.zone()).toMatchObject({ point: start, pending: [] });
    t.guard.token.x = start.x + 400;
    await t.walk(t.guard.token, start.x + 25);
    expect(t.zone().pending).toMatchObject([{ cause: "entry", targets: [{ actorId: "guard" }] }]);
  });

  it("pays for a class ability with its own points and never offers Counterspell", async () => {
    const t = await fight();
    t.caster.data.resources = { rage: { current: 0, max: 0 }, fury: { current: 5, max: 10, recovery: "none", label: "Fury" } };
    const shout = own(t, "Demoralizing Shout", {
      level: 0, homebrewAbility: "campaign-item:warrior:3", customContentKind: "spell", builderSchemaVersion: "1.0.0", compendiumId: "campaign-item:warrior:3",
      castingTime: "bonus", action: "bonus", range: "self", duration: "1 minute", components: { verbal: false, somatic: false }, classes: [],
      areaEffect: { shape: "emanation", sizeFt: 30 }, affects: "enemies", boost: { attackDie: "-1d4" }, resourceCost: { resource: "fury", amount: 3 },
      spellcastingAbility: "strength", prepared: true, alwaysPrepared: true,
    });
    t.guard.token.x = 150;
    t.learn(t.guard.actor, "counterspell");
    await cast(t, shout, 0);
    const pending = await t.pending();
    expect(pending.review?.counters).toEqual([]);
    const watch = (event: "spellCast" | "actionUsed") => ({ event, program: { target: "source", limit: "none", predicates: [], steps: [{ kind: "resource", resource: "focus", delta: 1 }] } });
    t.caster.data.dnd5eHomebrew = [featWith("Watcher", [watch("spellCast"), watch("actionUsed")])];
    t.caster.data.feats = ["Watcher"];
    Object.assign(t.caster.data.resources as object, { focus: { current: 0, max: 5, recovery: "none", label: "Focus" } });
    await t.success(gm, roll(pending, {}, true));
    // Shouting is an action, but it isn't casting a spell.
    expect(t.state.tableRules[0]!.history.map((row) => row.name)).toEqual(["Busy"]);
    expect(t.caster.data.resources).toMatchObject({ focus: { current: 1 } });
    expect(t.caster.data.resources).toMatchObject({ fury: { current: 2 } });
    expect(effects(t.guard.actor)).toMatchObject([{ kind: "spellBoost", customBoost: { attackDie: "-1d4" } }]);
    await t.advance(); await t.advance();
    expect((await t.post(player, { action: "aim", aim: t.aim(0, shout) })).statusCode).toBe(400);
  });
});
