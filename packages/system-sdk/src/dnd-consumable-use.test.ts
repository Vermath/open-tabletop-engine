import type { Actor, Combat, Item } from "@open-tabletop/api-contracts";
import { dnd5ePotionEffect } from "@open-tabletop/api-contracts/dnd-gear";
import { expect, it } from "vitest";
import {
  DND_5E_SRD_DAMAGE_TYPE_IDS, dnd5eGearStack, dnd5eInventoryMetadata, dnd5eSrdActionRolls, dnd5eSrdActorDamageDefenses,
  dnd5eSrdCompendiumEntry, dnd5eSrdResolveDamageComponents, resolveDnd5eSrdAction,
  advanceDnd5eSrdEffectLifecycle, applyDnd5eSrdRest, endDnd5eSrdPotionEffects, evaluateDnd5eSrdEffectSchedules,
} from "./index.js";
import { timestampedFixture } from "./test-fixtures.js";

const actor: Actor = timestampedFixture({
  id: "scout", campaignId: "table", type: "character", systemId: "dnd-5e-srd", name: "Scout", permissions: {},
  data: { class: "Rogue", level: 3, hp: { current: 5, max: 14 }, temporaryHitPoints: 3 },
});
const ally: Actor = { ...actor, id: "ally", name: "Ally", data: {
  hp: { current: 0, max: 12 }, lifeState: "unconscious", conditions: ["unconscious"], deathSaves: { successes: 1, failures: 2 },
} };
const combat: Combat = timestampedFixture({
  id: "combat", campaignId: actor.campaignId, active: true, round: 1, turnIndex: 0,
  combatants: [actor, ally].map(({ id, name }) => ({
    id: "turn-" + id, actorId: id, tokenId: "token-" + id, name, initiative: id === actor.id ? 15 : 7, defeated: false,
  })),
});

function dose(entryId = "potion-of-healing", quantity = 2) {
  const entry = dnd5eSrdCompendiumEntry(entryId)!;
  const item: Item = timestampedFixture({
    id: "first-aid-kit-2", campaignId: actor.campaignId, actorId: actor.id, systemId: actor.systemId,
    name: entry.name, type: entry.type, data: { ...dnd5eGearStack(entry.data, quantity), compendiumId: entry.id },
  });
  const roll = dnd5eSrdActionRolls(actor, [item])[0]!;
  return {
    actor, items: [item], roll, combat, targets: [{ actor, rollTotal: 10 }], options: { applyEffect: true, consumeResources: true },
  };
}

it.each([
  ["potion-of-healing", "2d4+2"], ["potion-of-healing-greater", "4d4+4"],
  ["potion-of-healing-superior", "8d4+8"], ["potion-of-healing-supreme", "10d4+20"],
])("drinks %s for a Bonus Action and one dose, capping HP without spending temporary HP", (id, formula) => {
  const use = dose(id);
  const result = resolveDnd5eSrdAction(use);
  expect(result.blocked).toBeUndefined();
  expect(result.action.kind).toBe("bonusAction");
  expect(result.rolls[0]?.formula).toBe(formula);
  expect(result.effects[0]).toMatchObject({ type: "healing", targetActorId: actor.id, before: 5, after: 14 });
  expect(result.resourceConsumption).toEqual([expect.objectContaining({ type: "itemQuantity", key: use.items[0]!.id, amount: 1, remaining: 1 })]);
  expect(dnd5eInventoryMetadata(result.itemUpdates[0]!).quantity).toBe(1);
  const after = result.actorUpdates[0]!.after;
  expect(after).toMatchObject({ hp: { current: 14 }, temporaryHitPoints: 3 });
  const repeated = resolveDnd5eSrdAction({ ...use, actor: { ...actor, data: after }, items: result.itemUpdates });
  expect(repeated.blocked?.code).toBe("bonus_action_already_used");
  expect(repeated.itemUpdates).toEqual([]);
  expect(repeated.actorUpdates).toEqual([]);
  expect(dnd5eInventoryMetadata(use.items[0]!).quantity).toBe(2);
});

it("allows an ally at zero HP to receive a drink, without letting them act or duplicating the dose", () => {
  const use = dose();
  const helped = resolveDnd5eSrdAction({ ...use, targets: [{ actor: ally, rollTotal: 7 }] });
  expect(helped.actorUpdates.find(update => update.actorId === ally.id)?.after).toMatchObject({
    hp: { current: 7 }, lifeState: "conscious", deathSaves: { successes: 0, failures: 0 }, conditions: [],
  });
  expect(helped.resourceConsumption[0]?.amount).toBe(1);
  for (const data of [ally.data, { lifeState: "dead" }, { conditions: ["dead"] }]) {
    const blocked = resolveDnd5eSrdAction({ ...use, actor: { ...actor, data } });
    expect(blocked.blocked?.code).toBe("cannot_drink");
    expect(blocked.itemUpdates).toEqual([]);
  }
  const multiple = resolveDnd5eSrdAction({ ...use, targets: [...use.targets, { actor: ally, rollTotal: 7 }] });
  expect(multiple.blocked?.code).toBe("single_dose");
  expect(multiple.actorUpdates).toEqual([]);
  expect(multiple.itemUpdates).toEqual([]);
});

it("keeps a pure roll separate, rejects free healing and conditions, empty stacks and off-turn use", () => {
  for (const drink of [dose(), dose("potion-of-invisibility")]) {
    const free = resolveDnd5eSrdAction({ ...drink, options: { applyEffect: true } });
    expect(free.blocked?.code).toBe("consumable_cost");
    expect(free.actorUpdates).toEqual([]);
    expect(free.itemUpdates).toEqual([]);
    const preview = resolveDnd5eSrdAction({ ...drink, combat: undefined, options: { consumeResources: false } });
    expect(preview.blocked).toBeUndefined();
    expect(preview.effects).toEqual([]);
    expect(preview.resourceConsumption).toEqual([]);
    const offTurn = resolveDnd5eSrdAction({ ...drink, combat: { ...combat, turnIndex: 1 } });
    expect(offTurn.blocked?.code).toBe("bonus_action_out_of_turn");
    expect(offTurn.actorUpdates).toEqual([]);
    expect(offTurn.itemUpdates).toEqual([]);
  }
  const last = resolveDnd5eSrdAction(dose("potion-of-invisibility", 1));
  expect(last.effects[0]).toMatchObject({ type: "condition", conditionId: "invisible" });
  const invisible = { ...actor, data: last.actorUpdates[0]!.after };
  expect(invisible.data).toMatchObject({
    rulesEngine: { activeEffects: [{ srdPotionId: "potion-of-invisibility", potionCombatId: combat.id, expiresAtRound: 601 }] },
  });
  const expiry = advanceDnd5eSrdEffectLifecycle([invisible], { ...combat, round: 601 }, { phase: "start_round", now: "2026-12-20T22:00:00Z" });
  expect(expiry.actorUpdates[0]!.after.conditions).toEqual([]);
  expect(dnd5eSrdActionRolls(actor, last.itemUpdates)).toEqual([]);
  const empty = resolveDnd5eSrdAction({ ...dose("potion-of-invisibility"), items: last.itemUpdates });
  expect(empty.blocked?.code).toBe("resource_unavailable");
  expect(empty.actorUpdates).toEqual([]);
});

it("applies the agreed resistance and duration to one target at the displayed cost", () => {
  const use = dose("potion-of-resistance");
  expect(use.roll.metadata).toMatchObject({ action: "bonus", duration: "1 hour", resistanceChoice: expect.arrayContaining(["fire"]) });
  const result = resolveDnd5eSrdAction({ ...use, options: { ...use.options, effectChoice: "fire" } });
  expect(result.action.kind).toBe("bonusAction");
  expect(result.blocked).toBeUndefined();
  expect(result.resourceConsumption).toMatchObject([{ type: "itemQuantity", amount: 1, remaining: 1 }]);
  expect(result.rolls[0]?.formula).toBe(use.roll.formula);
  expect(result.effects).toMatchObject([{ type: "utility", effectChoice: "fire", duration: "1 hour" }]);
  expect(result.actorUpdates[0]?.after).toMatchObject({
    rulesEngine: { activeEffects: [{ resistance: ["fire"], duration: "1 hour", potionCombatId: combat.id, expiresAtRound: 601 }] },
  });
});

it("grants resistance on drinking a dose, never by carrying the stack", () => {
  const use = dose("potion-of-invulnerability");
  const carried = { ...use.items[0]!, data: { ...use.items[0]!.data, resistance: ["fire"], equipped: true } };
  expect(dnd5eSrdActorDamageDefenses(actor, [carried, ...use.items]).resistance).toEqual([]);
  expect(use.roll.metadata).toMatchObject({ resistance: ["all"], duration: "1 minute" });
  const result = resolveDnd5eSrdAction(use);
  expect(result.effects).toMatchObject([{ type: "utility", duration: "1 minute" }]);
  const recipient = { ...actor, data: result.actorUpdates[0]!.after };
  expect(dnd5eSrdActorDamageDefenses(recipient, result.itemUpdates).resistance).toEqual(DND_5E_SRD_DAMAGE_TYPE_IDS);
  expect(dnd5eSrdResolveDamageComponents(recipient, [], [
    { amount: 5, damageType: "fire" }, { amount: 8, damageType: "piercing" },
  ])).toMatchObject({ totalDamage: 6 });
  const phase = { phase: "start_round" as const, now: "2026-12-20T22:00:00Z" };
  for (const current of [{ ...combat, id: "another", round: 11 }, { ...combat, round: 10 }, { ...combat, round: 11 }]) {
    const due = current.id === combat.id && current.round === 11;
    const tick = advanceDnd5eSrdEffectLifecycle([recipient], current, phase);
    const preview = evaluateDnd5eSrdEffectSchedules([recipient], current, phase);
    expect(preview.actorUpdates).toHaveLength(due ? 1 : 0);
    expect(tick.actorUpdates).toHaveLength(due ? 1 : 0);
    if (due) expect(dnd5eSrdActorDamageDefenses({ ...actor, data: tick.actorUpdates[0]!.after }).resistance).toEqual([]);
  }
});

function drink(source: Actor, entry: string, second: number) {
  const use = dose(entry);
  const result = resolveDnd5eSrdAction({
    ...use, actor: source, targets: [{ actor: source, rollTotal: 0 }], combat: undefined,
    now: "2026-12-20T22:00:0" + second + "Z",
    options: { ...use.options, ...(entry === "potion-of-resistance" && { effectChoice: "fire" }) },
  });
  expect(result.blocked).toBeUndefined();
  const next = { ...source, data: result.actorUpdates[0]!.after };
  const effects = (next.data.rulesEngine as { activeEffects: unknown[] }).activeEffects;
  const effect = dnd5ePotionEffect(effects.at(-1));
  expect(effect?.srdPotionId).toBe(entry);
  return { next, id: effect!.id };
}

it("removes only the chosen source, including on a rest, while preserving passive and magical defenses", () => {
  const base = { ...actor, data: { ...actor.data, resistance: ["cold"], rulesEngine: {
    activeEffects: [{ id: "spell", rollId: "spell-ward-effect", resistance: ["acid"] }],
  } } };
  const fire = drink(base, "potion-of-resistance", 1);
  const all = drink(fire.next, "potion-of-invulnerability", 2);
  expect(endDnd5eSrdPotionEffects(all.next.data, { id: "spell" }).ended).toEqual([]);
  const ended = endDnd5eSrdPotionEffects(all.next.data, { id: all.id });
  expect(ended.ended).toEqual(["Potion of Invulnerability"]);
  expect(dnd5eSrdActorDamageDefenses({ ...actor, data: ended.data }).resistance).toEqual(["cold", "acid", "fire"]);
  expect(endDnd5eSrdPotionEffects(ended.data, { id: all.id }).ended).toEqual([]);
  for (const kind of ["short", "long"] as const) {
    const rested = applyDnd5eSrdRest(all.next, kind);
    expect(rested.recovered.potionsEnded).toEqual(["Potion of Resistance", "Potion of Invulnerability"]);
    expect(dnd5eSrdActorDamageDefenses({ ...actor, data: rested.data }).resistance).toEqual(["cold", "acid"]);
  }
});

it("removes Invisible only when it was granted by a drink and its last owner ends", () => {
  const original = drink({ ...actor, data: { ...actor.data, conditions: ["invisible"] } }, "potion-of-invisibility", 1);
  expect(endDnd5eSrdPotionEffects(original.next.data, "rest").data.conditions).toMatchObject([{ id: "invisible" }]);
  const first = drink(actor, "potion-of-invisibility", 1);
  const second = drink(first.next, "potion-of-invisibility", 2);
  const one = endDnd5eSrdPotionEffects(second.next.data, { id: first.id });
  expect(one.data.conditions).toMatchObject([{ id: "invisible" }]);
  expect(endDnd5eSrdPotionEffects(one.data, { id: second.id }).data.conditions).toEqual([]);
  expect(applyDnd5eSrdRest(second.next, "short").data.conditions).toEqual([]);
});
