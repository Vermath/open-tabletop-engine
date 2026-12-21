import type { Actor, Combat, DndLegendaryTarget } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import { DND_5E_SRD_MONSTER_STAT_BLOCKS } from "./dnd-monster-stat-blocks.js";
import {
  advanceDnd5eSrdLegendaryActions, closingLegendaryActionPrompt, dnd5eSrdMonsterActorData,
  dndLegendaryStrikes, resolveDndLegendaryStrike, spendDnd5eSrdLegendaryAction,
} from "./index.js";

const now = "2026-10-02T14:00:00.000Z";
const battle: Combat = {
  id: "battle", campaignId: "table", active: true, round: 1, turnIndex: 0, createdAt: now, updatedAt: now,
  combatants: ["first", "monster"].map((id, i) => ({ id, tokenId: id, actorId: id, name: id, initiative: 20 - i, defeated: false })),
};
function actor(id: string): Actor {
  return {
    id: "monster", name: "Legend", campaignId: battle.campaignId, systemId: "dnd-5e-srd", type: "monster",
    permissions: {}, data: dnd5eSrdMonsterActorData(id)!, createdAt: now, updatedAt: now,
  };
}
const monster = battle.combatants[1]!;
const option = { optionName: "Fiery Rays", cost: 1, usedAt: now, atTurnEnd: true };

describe("legendary timing and structured strikes", () => {
  it("offers one closing opportunity in a duel, carries the lair pool and refreshes limited options once", () => {
    const dragon = actor("adult-red-dragon");
    const before = structuredClone(dragon);
    expect(closingLegendaryActionPrompt(dragon, battle, monster)).toMatchObject({ remainingUses: 3, inLairUses: 4, atTurnEnd: true });
    expect(dragon).toEqual(before);
    expect(spendDnd5eSrdLegendaryAction(dragon, battle, { ...option, optionName: "Unlisted spell" })).toMatchObject({ ok: false });
    const first = spendDnd5eSrdLegendaryAction(dragon, battle, { ...option, inLair: true });
    expect(first).toMatchObject({ ok: true, maximumUses: 4, remainingUses: 3 });
    if (!first.ok) throw new Error(first.reason);
    dragon.data = first.data;
    expect(closingLegendaryActionPrompt(dragon, battle, monster)).toBeUndefined();
    expect(spendDnd5eSrdLegendaryAction(dragon, battle, { ...option, optionName: "Pounce" })).toMatchObject({ code: "legendary_action_already_spent" });
    const reordered = { ...battle, turnIndex: 1, combatants: [...battle.combatants].reverse() };
    expect(closingLegendaryActionPrompt(dragon, reordered, monster)).toBeUndefined();
    const second = { ...battle, combatants: [{ ...battle.combatants[0]!, id: "second" }, monster] };
    expect(closingLegendaryActionPrompt(dragon, second, monster)?.options).toEqual(["Commanding Presence", "Pounce"]);
    expect(spendDnd5eSrdLegendaryAction(dragon, second, option)).toMatchObject({ ok: false });
    expect(spendDnd5eSrdLegendaryAction(dragon, second, { ...option, optionName: "Pounce", inLair: true })).toMatchObject({ ok: false });
    const own = { ...battle, turnIndex: 1 };
    dragon.data = advanceDnd5eSrdLegendaryActions([dragon], own, "start_turn", now).actorUpdates[0]!.after;
    const next = { ...battle, round: 2 };
    expect(closingLegendaryActionPrompt(dragon, next, monster)).toMatchObject({ remainingUses: 4, options: expect.arrayContaining(["Fiery Rays"]) });
    const later = spendDnd5eSrdLegendaryAction(dragon, next, option);
    if (!later.ok) throw new Error(later.reason);
    dragon.data = later.data;
    expect(advanceDnd5eSrdLegendaryActions([dragon], own, "start_turn", now).actorUpdates).toEqual([]);
  });

  it("never offers an own-turn, inactive, defeated or incapacitated action", () => {
    const beast = actor("aboleth");
    expect(closingLegendaryActionPrompt(beast, { ...battle, turnIndex: 1 }, monster)).toBeUndefined();
    expect(closingLegendaryActionPrompt(beast, { ...battle, active: false }, monster)).toBeUndefined();
    expect(closingLegendaryActionPrompt(beast, battle, { ...monster, defeated: true })).toBeUndefined();
    for (const condition of ["incapacitated", { id: "Stunned" }, "dead"]) {
      expect(closingLegendaryActionPrompt({ ...beast, data: { ...beast.data, conditions: [condition] } }, battle, monster)).toBeUndefined();
    }
    beast.data.hp = { current: 0, max: 100 };
    expect(closingLegendaryActionPrompt(beast, battle, monster)).toBeUndefined();
  });

  it("only offers canonical attack pairs with unambiguous components", () => {
    let count = 0;
    for (const [id, block] of Object.entries(DND_5E_SRD_MONSTER_STAT_BLOCKS)) {
      if (!block.legendaryActions) continue;
      const strikes = dndLegendaryStrikes(actor(id), block.legendaryActions.options);
      if (["kraken", "solar", "lich"].includes(id)) expect(strikes).toHaveLength(0);
      else expect(strikes, id).toHaveLength(id === "mummy-lord" ? 2 : 1);
      for (const strike of strikes) {
        const source = block.actions.find((row) => row.name === strike.name)!;
        expect(strike.components.map((part) => part.formula).join("+")).toEqual(source.damageFormula);
        expect(strike.components.map((part) => part.damageType).join("/")).toEqual(source.damageType);
        count++;
      }
    }
    expect(count).toEqual(26);
    const modified = structuredClone(actor("aboleth"));
    const data = modified.data.monster as { statBlock: { actions: Array<{ name: string; damageFormula: string }> } };
    data.statBlock.actions.find((row) => row.name === "Tentacle")!.damageFormula = "99d20";
    expect(dndLegendaryStrikes(modified, ["Lash"])).toEqual([]);
  });

  it("resolves a hit against AC, doubles each critical damage die, and honors critical protection", () => {
    const strike = dndLegendaryStrikes(actor("adult-red-dragon"), ["Pounce"])[0]!;
    const target: DndLegendaryTarget = { targetActorId: "first", name: strike.name, expectedTargetUpdatedAt: now, mode: "advantage" };
    const dice = [1, 20, 17, 9];
    const resolved = resolveDndLegendaryStrike(strike, target, 40, false, () => dice.shift()!);
    expect(resolved).toMatchObject({
      dice: [1, 20], hit: true, criticalHit: true, total: 34,
      components: [{ damageType: "slashing", formula: "2d10+8", amount: 17 }, { damageType: "fire", formula: "4d4", amount: 9 }],
    });
    expect(resolveDndLegendaryStrike(strike, target, 40, true, () => 20)).toMatchObject({
      hit: true, criticalHit: false, components: [{ formula: "1d10+8" }, { formula: "2d4" }],
    });
    expect(resolveDndLegendaryStrike(strike, { ...target, mode: "disadvantage" }, 1, false, () => 1))
      .toMatchObject({ dice: [1, 1], hit: false, components: [] });
    expect(resolveDndLegendaryStrike(strike, { ...target, mode: "normal" }, 16, false, () => 2))
      .toMatchObject({ dice: [2], hit: true, criticalHit: false, total: 16 });
  });
});
