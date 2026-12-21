import { createTimestamped } from "@open-tabletop/core";
import { dnd5eSrdMonsterActorData, type RulesActionResolutionResult } from "@open-tabletop/system-sdk";
import { describe, expect, it } from "vitest";
import { campaignId, duel, gm, player, route, systemId } from "./fixtures/strike-duel.js";

async function separateDamage(options: { sword?: boolean; equipped?: boolean; rollOnly?: boolean } = {}) {
  const t = await duel(20);
  const attack = options.sword ? "item-sword" : "monster-bite";
  if (!options.sword) Object.assign(t.actor("hero"), { type: "monster", data: dnd5eSrdMonsterActorData("giant-spider")! });
  Object.assign(t.actor("foe").data, { resistance: ["piercing"] });
  const ward = createTimestamped("itm", {
    id: "private-ward", name: "Ward", campaignId, systemId, actorId: "foe", type: "item" as const,
    data: { equipped: Boolean(options.equipped), immunity: ["poison", "slashing"] }
  });
  t.store.state.items.push(ward);
  const hit = await t.review(player, { rollId: attack + "-attack", strike: false, consumeResources: false });
  expect(hit.statusCode, hit.body.slice(0, 240)).toBe(200);
  expect((await t.apply(player)).statusCode).toBe(200);
  const expectedUpdatedAt = t.actor("hero").updatedAt;
  const review = await t.post(route, {
    rollId: attack + "-damage", targetActorId: "foe", expectedUpdatedAt, prepare: true, applyEffect: !options.rollOnly
  }, player);
  expect(review.statusCode, review.body.slice(0, 240)).toBe(200);
  const preparedPreviewKey = review.json().preparation.preparedPreviewKey;
  const response = await t.post(route, { expectedUpdatedAt, preparedPreviewKey }, player);
  expect(response.statusCode, response.body.slice(0, 240)).toBe(200);
  for (const receipt of [review, response]) expect(receipt.body).not.toMatch(/private-ward|strikeEquipment/);
  expect(t.generated).toHaveBeenCalledTimes(2);
  return { ...t, ward, review: review.json(), submitted: response.json(), pending: t.store.state.combats[0]!.actions?.[0] };
}

describe("GM confirmation of separate damage", () => {
  it.each(["bite", "sword"])("rejects %s damage when the target equips a ward during review", async (attack) => {
    const t = await separateDamage({ sword: attack === "sword" });
    expect(t.submitted.combatAction.status).toBe("pending_gm");
    const change = await t.app.inject({
      method: "PATCH", url: "/api/v1/items/" + t.ward.id, headers: { "x-user-id": gm, "idempotency-key": "equip-ward" },
      payload: { expectedUpdatedAt: t.ward.updatedAt, data: { ...t.ward.data, equipped: true }, manualOverrideReason: "Activate the ward" }
    });
    expect(change.statusCode, change.body.slice(0, 240)).toBe(200);
    const result = await t.confirm(t.pending!);
    expect(result.statusCode).toBe(409);
    expect(result.json().message).toMatch(/Equipment.*Reject/);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
    expect(t.store.state.rolls.filter((roll) => roll.actorId === "hero")).toHaveLength(1);
    expect(t.generated).toHaveBeenCalledTimes(2);
  });

  it("applies the reviewed critical split once, despite unrelated gear changes and a retried confirmation", async () => {
    const t = await separateDamage({ equipped: true });
    const { piercing, poison } = t.review.resolution.action.metadata.damageBreakdown;
    expect(t.review.rolls[0]).toMatchObject({ formula: "2d8+3+4d6", total: piercing + poison });
    expect(t.submitted.combatAction.resolution.action.metadata.damageBreakdown).toEqual({ piercing, poison });
    t.store.state.items.push({ ...t.ward, id: "other-ward", actorId: "another" });
    const confirmed = await t.confirm(t.pending!);
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.body).not.toContain("strikeEquipment");
    expect(confirmed.json().combatAction.resolution.action.metadata.damageBreakdown).toEqual({ piercing, poison });
    expect((await t.confirm(t.pending!)).headers["idempotency-replayed"]).toBe("true");
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 - Math.floor(piercing / 2) });
    const rolls = t.store.state.rolls.filter((roll) => roll.actorId === "hero");
    expect(rolls).toHaveLength(2);
    expect(rolls[1]).toMatchObject({ terms: t.review.rolls[0].terms, total: piercing + poison });
    expect(t.generated).toHaveBeenCalledTimes(2);
  });

  it("requires fresh review of legacy pending damage missing its equipment revision", async () => {
    const t = await separateDamage();
    delete (t.pending!.resolution as RulesActionResolutionResult).action.metadata.strikeEquipment;
    expect((await t.confirm(t.pending!)).statusCode).toBe(409);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
    expect(t.generated).toHaveBeenCalledTimes(2);
  });

  it("keeps a roll-only follow-up out of the approval queue", async () => {
    const t = await separateDamage({ rollOnly: true });
    expect(t.pending).toBeUndefined();
    expect(t.submitted.roll.terms).toEqual(t.review.rolls[0].terms);
    expect(t.actor("foe").data.hp).toMatchObject({ current: 30 });
  });
});
