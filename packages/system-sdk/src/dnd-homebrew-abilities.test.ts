import type { Actor, Combat, DndHomebrewInput, Item } from "@open-tabletop/api-contracts";
import { dndSpellEffects } from "@open-tabletop/api-contracts/dnd-spell-effects";
import { describe, expect, it } from "vitest";
import {
  applyDnd5eSrdAdvancement, applyDnd5eSrdFeat, applyDnd5eSrdRest, buildDndCustomContent, dnd5eSrdActionFormula, dnd5eSrdQuickRolls, dnd5eSrdTurnActionLedger, dndHomebrewEquipmentData, grantDnd5eSrdActionSurge, missingHomebrewAbilities, planDndHomebrew,
  resolveDnd5eSrdAction, useDnd5eSrdAction, type DndCustomContentKind,
} from "./index.js";
import { DND_5E_SRD_RAGE_EFFECT_KIND, DND_5E_SRD_RAGE_EFFECT_VERSION, dnd5eSrdRageActionBlock } from "./dnd-rage-lifecycle.js";
import { advanceDnd5eSrdEffectLifecycle } from "./dnd-effect-lifecycle.js";
import { DND_5E_SRD_RAGE_ROLL_ID } from "./dnd-roll-identifiers.js";
import { timestampedFixture } from "./test-fixtures.js";

function draft(kind: DndCustomContentKind, name: string, data: Record<string, unknown>) {
  return buildDndCustomContent({
    id: "campaign-item:" + name.toLowerCase().replaceAll(" ", "-"), kind, name, summary: "From a book.",
    sourceName: "Test book", sourceVersion: "1", contentVersion: "1", license: { usage: "private_home_game", name: "Private" },
    data: { description: "Description", ...data },
  });
}
function entry(...args: Parameters<typeof draft>) {
  const result = draft(...args);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.entry;
}

const blank: Actor = timestampedFixture({
  id: "act", campaignId: "camp", systemId: "dnd-5e-srd", type: "character", name: "Uther", data: {}, permissions: {},
});
const create: Extract<DndHomebrewInput["target"], { mode: "create" }> = {
  mode: "create", name: blank.name, classSkills: ["athletics", "insight"],
  standardArrayAssignment: { strength: 15, dexterity: 10, constitution: 14, intelligence: 8, wisdom: 12, charisma: 13 },
};
const crusader = entry("class", "Crusader", {
  hitDie: "d10", primaryAbilities: ["strength"], savingThrows: ["strength", "wisdom"], skillChoiceCount: 2,
  skillProficiencies: ["Athletics", "Insight", "Religion"], spellcastingProgression: "none",
  multiclassPrerequisites: [{ ability: "strength", minimum: 13 }],
  resources: [
    { name: "Holy Power", maximum: [{ level: 1, max: 3 }, { level: 2, max: 5 }], recovery: "none", startsEmpty: true },
    { name: "Mana", maximum: [{ level: 1, max: 4 }], recovery: "long" },
  ],
  features: [
    { level: 1, name: "Crusader Strike", description: "Build power.", ability: { timing: "action", range: "Touch", attackType: "melee",
      damageFormula: "1d8", damageType: "radiant", levelScaling: [{ level: 2, formula: "2d8" }], resourceGain: { resource: "holyPower", amount: 1 } } },
    { level: 1, name: "Hammer of Justice", description: "Stun.", ability: { timing: "bonus", range: "60 feet", saveAbility: "constitution",
      damageFormula: "1d6", damageType: "radiant", conditions: ["stunned"], conditionDuration: "1 minute", repeatSave: true, resourceCost: { resource: "mana", amount: 2 } } },
    { level: 1, name: "Devotion Aura", description: "Stand firm.", passive: { boost: { armorClass: 1 }, resistance: ["necrotic"], conditionImmunity: ["frightened"] } },
    { level: 2, name: "Word of Glory", description: "Heal.", ability: { timing: "action", range: "30 ft", healingFormula: "2d8", resourceCost: { resource: "holyPower", amount: 3 } } },
  ],
});

function start() {
  const plan = planDndHomebrew(blank, [], { target: create }, [crusader]);
  const actor = { ...blank, data: plan.data };
  const items = plan.items.map((item, index): Item => timestampedFixture({
    id: "itm_" + index, campaignId: "camp", systemId: actor.systemId, actorId: actor.id, ...item,
  }));
  return { plan, actor, items };
}
const pool = (data: Record<string, unknown>, key: string) => (data.resources as Record<string, { current: number; max: number }>)[key]!;
const rollFor = (items: Item[], name: string, kind: string) => "spell-" + items.find((item) => item.name === name)!.id + "-" + kind;

describe("book abilities", () => {
  it("gives a new hero the level's abilities, pools and lasting bonuses", () => {
    const { plan, actor, items } = start();
    expect(items.map((item) => item.name)).toEqual(["Crusader Strike", "Hammer of Justice"]);
    expect(pool(actor.data, "holyPower")).toMatchObject({ current: 0, max: 3 });
    expect(pool(actor.data, "mana")).toMatchObject({ current: 4, max: 4 });
    expect(plan.preview.changes.join(" ")).toMatch(/Holy Power · builds up to 3/);
    expect(dndSpellEffects(actor.data).map(({ name, boost, passive }) => ({ name, boost, passive }))).toEqual([
      { name: "Devotion Aura", boost: { armorClass: 1 }, passive: true },
    ]);
    const rolls = dnd5eSrdQuickRolls(actor, items);
    expect(rolls.find((roll) => roll.id === rollFor(items, "Crusader Strike", "damage"))?.formula).toBe("1d8");
    expect(rolls.find((roll) => roll.id === rollFor(items, "Hammer of Justice", "damage"))?.metadata).toMatchObject({
      condition: "Stunned", save: { ability: "constitution" },
    });
  });

  it("builds, spends and refuses points", () => {
    const { actor, items } = start();
    const attack = rollFor(items, "Crusader Strike", "attack");
    let data = actor.data;
    for (let i = 0; i < 4; i++) data = useDnd5eSrdAction({ ...actor, data }, items, attack).data;
    expect(pool(data, "holyPower").current).toBe(3);
    const hammer = rollFor(items, "Hammer of Justice", "damage");
    const once = useDnd5eSrdAction({ ...actor, data }, items, hammer);
    expect(once.consumed).toMatchObject([{ type: "resource", key: "mana", amount: 2, remaining: 2 }]);
    const twice = useDnd5eSrdAction({ ...actor, data: once.data }, items, hammer);
    expect(() => useDnd5eSrdAction({ ...actor, data: twice.data }, items, hammer)).toThrow(/Insufficient mana/i);
    const rested = applyDnd5eSrdRest({ ...actor, data: twice.data }, "long").data;
    expect([pool(rested, "holyPower").current, pool(rested, "mana").current]).toEqual([0, 4]);
  });

  it("damages, stuns and respects a passive immunity in one use", () => {
    const { actor, items } = start();
    const foe: Actor = { ...blank, id: "foe", name: "Ghoul", data: { hp: { current: 20, max: 20 }, attributes: {} } };
    const roll = dnd5eSrdQuickRolls(actor, items).find((row) => row.id === rollFor(items, "Hammer of Justice", "damage"))!;
    const use = (saveOutcome: "failure" | "success") => resolveDnd5eSrdAction({
      actor, items, roll, targets: [{ actor: foe, items: [], rollTotal: 5, saveOutcome }], now: "2026-01-01T00:00:00.000Z",
      options: { commit: true, applyEffect: true, consumeResources: true },
    });
    const failed = use("failure");
    expect(failed.blocked).toBeUndefined();
    const after = failed.actorUpdates.find((row) => row.actorId === "foe")!.after;
    expect(after).toMatchObject({ hp: { current: 15 }, conditions: [expect.objectContaining({ id: "stunned" })] });
    expect(failed.actorUpdates.find((row) => row.actorId === actor.id)!.after.resources).toMatchObject({ mana: { current: 2 } });
    expect(use("success").conditions).toEqual([]);
  });

  it("lets Action Surge pay for a second ability, but not for a second spell", () => {
    const { actor, items } = start();
    const combat: Combat = timestampedFixture({
      id: "cmb", campaignId: "camp", sceneId: "scn", active: true, round: 1, turnIndex: 0,
      combatants: [{ id: "cbt", actorId: actor.id, tokenId: "tok", name: actor.name, initiative: 10, conditions: [], defeated: false }],
    });
    const surged = (rollId: string) => grantDnd5eSrdActionSurge({
      ...actor.data, rulesEngine: { actionEconomy: { standardActions: { cmb: { round: 1, turnIndex: 0, actorId: actor.id, actionsUsed: 0, actionSurgeGrants: 0, uses: [] } } } },
    }, actor.id, rollId, combat, "2026-01-01T00:00:00.000Z").data;
    const ward: Item = { ...items[0]!, id: "itm_spell", name: "Spark", data: { ...items[0]!.data, homebrewAbility: undefined, resourceGain: undefined } };
    const owned = [...items, ward];
    const act = (data: Actor["data"], name: string) => resolveDnd5eSrdAction({
      actor: { ...actor, data }, items: owned, combat, now: "2026-01-01T00:00:00.000Z", options: { commit: true },
      roll: dnd5eSrdQuickRolls({ ...actor, data }, owned).find((row) => row.id === rollFor(owned, name, "attack"))!,
    });
    const once = (name: string) => {
      const result = act(surged("feature-action-surge"), name);
      expect(result.blocked).toBeUndefined();
      return result.actorUpdates.find((row) => row.actorId === actor.id)!.after;
    };
    const afterStrike = once("Crusader Strike");
    expect(dnd5eSrdTurnActionLedger(afterStrike, combat, actor.id)).not.toHaveProperty("magicActionUsed");
    expect(act(afterStrike, "Crusader Strike").blocked).toBeUndefined();
    expect(act(afterStrike, "Spark").blocked).toBeUndefined();
    expect(act(once("Spark"), "Spark").blocked).toMatchObject({ code: "magic_action_used" });
  });

  it("gives a spell bought with points to a hero without spell slots", () => {
    const spell = (resourceCost?: object) => entry("spell", "Mana Ward", {
      level: 1, school: "abjuration", castingTime: "1 action", range: "Self", duration: "1 minute", components: { verbal: true }, classes: [], boost: { armorClass: 1 }, resourceCost,
    });
    expect(() => planDndHomebrew(blank, [], { target: create }, [crusader, spell()])).toThrow("needs a level 1 spell slot");
    const plan = planDndHomebrew(blank, [], { target: create }, [crusader, spell({ resource: "mana", amount: 2 })]);
    expect(plan.items.map((item) => item.name)).toContain("Mana Ward");
    expect(plan.preview.changes.join(" ")).toContain("costs 2 mana.");
  });

  it("adds the next level's abilities and grows what is there", () => {
    const { actor, items } = start();
    const next = applyDnd5eSrdAdvancement(actor, "level-up");
    expect(missingHomebrewAbilities({ ...actor, data: next }, items).map((item) => item.name)).toEqual(["Word of Glory"]);
    const rolls = dnd5eSrdQuickRolls({ ...actor, data: next }, items);
    expect(rolls.find((roll) => roll.id === rollFor(items, "Crusader Strike", "damage"))?.formula).toBe("2d8");
    expect(pool(next, "holyPower").max).toBe(5);
  });

  it("names the exact field that needs repair", () => {
    const bad = draft("class", "Broken", { ...crusader.data, features: [{ level: 1, name: "Boom", description: "Text",
      ability: { timing: "action", range: "60 ft", damageFormula: "2d6", script: "alert(1)", areaEffect: { shape: "blob", sizeFt: 20 } } }] });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.errors.map((error) => error.path)).toEqual(expect.arrayContaining([
      "data.features.0.ability.script", "data.features.0.ability.damageFormula", "data.features.0.ability.areaEffect",
    ]));
  });

  /** The way a grant puts a campaign spell on a sheet. */
  const ward = (id: string, owner: Actor, data: Record<string, unknown>): Item => {
    const spell = entry("spell", "Ward", { description: "Text", level: 1, school: "abjuration", castingTime: "1 action", range: "30 ft", duration: "1 minute", classes: [], components: { verbal: true }, ...data });
    return timestampedFixture({ id, campaignId: "camp", systemId: owner.systemId, actorId: owner.id, type: "spell", name: "Ward",
      data: { ...dndHomebrewEquipmentData(spell, owner), compendiumId: spell.id, prepared: true } });
  };
  const castOn = (caster: Actor, item: Item, target: Actor, now: string) => resolveDnd5eSrdAction({
    actor: caster, items: [item], roll: dnd5eSrdQuickRolls(caster, [item]).find((row) => row.id === "spell-" + item.id + "-effect")!,
    targets: [{ actor: target, items: [], rollTotal: 0 }], now, options: { commit: true, applyEffect: true },
  });
  const foe = (data: Record<string, unknown> = {}): Actor => ({ ...blank, id: "foe", name: "Ghoul", data: { hp: { current: 20, max: 20 }, attributes: {}, ...data } });
  const landed = (result: ReturnType<typeof castOn>) => {
    expect(result.blocked).toBeUndefined();
    return result.actorUpdates.find((row) => row.actorId === "foe")!.after;
  };

  it("doesn't add up two casters' copies of one spell", () => {
    const { actor } = start();
    const second = { ...actor, id: "second" };
    const boost = { armorClass: 2 };
    const once = landed(castOn(actor, ward("itm_a", actor, { boost }), foe(), "2026-01-01T00:00:00.000Z"));
    const twice = landed(castOn(second, ward("itm_b", second, { boost }), foe(once), "2026-01-01T00:01:00.000Z"));
    expect(dndSpellEffects(twice).map((row) => row.boost)).toEqual([boost]);
  });

  it("makes a target vulnerable without any damage of its own", () => {
    const { actor } = start();
    const after = landed(castOn(actor, ward("itm_a", actor, { vulnerability: ["fire"] }), foe(), "2026-01-01T00:00:00.000Z"));
    expect(after.rulesEngine).toMatchObject({ activeEffects: [{ vulnerability: ["fire"] }] });
  });

  const battle = (round: number, ...ids: string[]) => timestampedFixture({
    id: "battle", campaignId: "camp", active: true, turnIndex: 0, round,
    combatants: ids.map((id) => ({ id: "turn-" + id, tokenId: "token-" + id, actorId: id, name: id, initiative: 10, defeated: false })),
  });

  it("asks for the repeat save at the end of each of the target's turns", () => {
    const { actor, items } = start();
    const roll = dnd5eSrdQuickRolls(actor, items).find((row) => row.id === rollFor(items, "Hammer of Justice", "damage"))!;
    const result = resolveDnd5eSrdAction({
      actor, items, roll, targets: [{ actor: foe(), items: [], rollTotal: 5, saveOutcome: "failure" }], now: "2026-01-01T00:00:00.000Z",
      combat: battle(1, actor.id, "foe"), options: { commit: true, applyEffect: true, consumeResources: true },
    });
    const effects = (result.actorUpdates.find((row) => row.actorId === "foe")!.after.rulesEngine as { activeEffects: unknown[] }).activeEffects;
    expect(effects).toMatchObject([{ schedule: { timing: "end_turn", anchorActorId: "foe", repeatSave: { ability: "constitution", endsOn: "success" } } }]);
  });

  it("ends a timed resistance on its round", () => {
    const { actor } = start();
    const item = ward("itm_a", actor, { resistance: ["fire"] });
    const data = landed(resolveDnd5eSrdAction({
      actor, items: [item], roll: dnd5eSrdQuickRolls(actor, [item]).find((row) => row.id === "spell-itm_a-effect")!,
      targets: [{ actor: foe(), items: [], rollTotal: 0 }], now: "2026-01-01T00:00:00.000Z", combat: battle(3, actor.id, "foe"), options: { commit: true, applyEffect: true },
    }));
    const [effect] = (data.rulesEngine as { activeEffects: Record<string, unknown>[] }).activeEffects;
    expect(effect).toMatchObject({ resistance: ["fire"], expiresAtRound: 13 });
    const updates = (round: number) => advanceDnd5eSrdEffectLifecycle([foe(data)], battle(round, actor.id, "foe"), { phase: "start_round" }).actorUpdates;
    expect(updates(12)).toEqual([]);
    expect(updates(13)).toHaveLength(1);
  });

  it("casts a spell bought with points at its own level, whatever slot is asked for", () => {
    const { actor } = start();
    const item = ward("itm_a", actor, { damageFormula: "2d6", damageType: "fire", upcastFormula: "1d6", resourceCost: { resource: "mana", amount: 1 } });
    expect(dnd5eSrdActionFormula(actor, [item], "spell-itm_a-damage", { spellSlotLevel: 5 })).toBe("2d6");
    const free = { ...item, data: { ...item.data, resourceCost: undefined } };
    expect(dnd5eSrdActionFormula(actor, [free], "spell-itm_a-damage", { spellSlotLevel: 5 })).toBe("2d6+4d6");
  });

  it("keeps Disciple of Life for healing that spends a spell slot", () => {
    const { actor } = start();
    const cleric = { ...actor, data: { ...actor.data, class: "Cleric", level: 3, classes: [{ className: "Cleric", level: 3 }], subclass: "Life Domain" } };
    const slot = ward("itm_a", cleric, { healingFormula: "2d8" });
    const points = ward("itm_a", cleric, { healingFormula: "2d8", resourceCost: { resource: "mana", amount: 1 } });
    expect(dnd5eSrdActionFormula(cleric, [slot], "spell-itm_a-healing", {})).toBe("2d8+3");
    expect(dnd5eSrdActionFormula(cleric, [points], "spell-itm_a-healing", {})).toBe("2d8");
  });

  it("fills the pool a feat brings when it is taken at a level", () => {
    const feat = entry("feat", "Runeblade", { category: "general", benefits: [{ name: "Runes", description: "Text" }], resources: [{ name: "Runes", maximum: [{ level: 1, max: 3 }], recovery: "long" }] });
    const { data: fresh } = planDndHomebrew(blank, [], { target: create, featsForAdvancement: true }, [crusader, feat]);
    const hero = { ...blank, data: { ...fresh, level: 4, classes: [{ className: "Crusader", level: 4 }], resources: { ...fresh.resources as object, mana: { ...pool(fresh, "mana"), current: 1 } } } };
    const data = applyDnd5eSrdFeat(hero, feat.id, { advancement: { nextClassLevel: 4, nextCharacterLevel: 4 } });
    expect(pool(data, "runes")).toMatchObject({ current: 3, max: 3 });
    expect(pool(data, "mana")).toMatchObject({ current: 1 });
  });

  it("lets a raging hero use abilities, but not one that needs concentration", () => {
    const { actor, items } = start();
    const strike = items.find((item) => item.name === "Crusader Strike")!;
    const raging = { ...actor, data: { ...actor.data, rulesEngine: { activeEffects: [{ id: "rage", kind: DND_5E_SRD_RAGE_EFFECT_KIND, lifecycleVersion: DND_5E_SRD_RAGE_EFFECT_VERSION, rollId: DND_5E_SRD_RAGE_ROLL_ID }] } } };
    const roll = { id: "spell-" + strike.id + "-damage" };
    expect(dnd5eSrdRageActionBlock(raging, strike, roll)).toBeUndefined();
    expect(dnd5eSrdRageActionBlock(raging, { ...strike, data: { ...strike.data, concentration: true } }, roll)).toMatchObject({ code: "rage_concentration_blocked" });
  });
});
