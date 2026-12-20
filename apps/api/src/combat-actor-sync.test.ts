import { createTimestamped, type Actor, type Combat } from "@open-tabletop/core";
import { expect, it } from "vitest";
import { campaignActorsInOrder } from "./system-actor-access.js";
import { appendCombatantConditions, syncCombatDefeatedFromActorIds, syncDnd5eSrdResolvedConditionToCombat } from "./combat-actor-sync.js";

const campaignId = "campaign";

function actor(id: string, hp: number): Actor {
  return {
    ...createTimestamped("act", {
      campaignId,
      systemId: "generic-fantasy",
      type: "character",
      name: id,
      data: { hp: { current: hp } },
      permissions: {},
    }),
    id,
  };
}

function combatFor(...actors: Actor[]): Combat {
  return createTimestamped("combat", {
    campaignId,
    round: 1,
    turnIndex: 0,
    active: true,
    combatants: actors.map(({ id }, index) => ({
      id: "participant-" + index,
      tokenId: "token-" + index,
      actorId: id,
      name: id,
      initiative: 10,
      defeated: false,
      conditions: [],
    })),
  });
}

it("retains the broadcast order and syncs every combatant linked to a selected in-campaign actor", () => {
  const first = actor("first", 0);
  const other = actor("second", 0);
  const prototypeName = actor("__proto__", 3);
  const records = [{ ...first, campaignId: "other" }, first, actor("first", 5), other, prototypeName];
  const ids = new Set([prototypeName.id, "missing", first.id]);
  const ordered = campaignActorsInOrder(records, campaignId, ids);
  expect(ordered).toEqual([prototypeName, first]);
  expect(ordered[1]).toBe(first);
  const combat = combatFor(first, other, first, prototypeName);
  expect(syncCombatDefeatedFromActorIds(combat, records, [...ids])).toBe(true);
  expect(combat.combatants.map((combatant) => combatant.defeated)).toEqual([true, false, true, false]);
  expect(syncCombatDefeatedFromActorIds(combat, records, [...ids])).toBe(false);
  first.data.hp = { current: 2 };
  expect(syncCombatDefeatedFromActorIds(combat, records, [first.id])).toBe(true);
  expect(combat.combatants.every((combatant) => !combatant.defeated)).toBe(true);
});

it("normalizes new condition names once and avoids extra combat changes for equivalent durations", () => {
  const first = actor("first", 2);
  const combat = combatFor(first);
  const participant = combat.combatants[0]!;
  const condition = { actorId: first.id, operation: "apply", conditionId: "PRONE", durationRounds: 2 };
  expect(appendCombatantConditions(participant, [" blinded ", "Blinded"])).toBe(true);
  expect(syncDnd5eSrdResolvedConditionToCombat(combat, condition)).toBe(true);
  expect(syncDnd5eSrdResolvedConditionToCombat(combat, condition)).toBe(false);
  expect(appendCombatantConditions(participant, ["PRONE:2", " "])).toBe(false);
  expect(participant.conditions).toEqual(["blinded", "prone:2"]);
});
