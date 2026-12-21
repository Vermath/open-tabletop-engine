import type { Actor, Combat, Item } from "@open-tabletop/api-contracts";
import { expect, it } from "vitest";
import { dnd5eGearStack, dnd5eInventoryMetadata, dnd5eSrdActionRolls, dnd5eSrdCompendiumEntry, resolveDnd5eSrdAction } from "./index.js";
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
    rulesEngine: { activeEffects: [{ resistance: ["fire"], duration: "1 hour" }] },
  });
});
