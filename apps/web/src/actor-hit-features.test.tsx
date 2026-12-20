import type { Actor, Combat, Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dnd5eSrdSheet } from "../../../packages/system-sdk/src/index.js";
import { actionPreviewContinuationTickets, createActionPreviewFingerprint } from "./action-preview-state.js";
import { actorActionRequest } from "./actor-action-review.js";
import { actorActionResourcePlan } from "./actor-action-resources.js";
import { HitFeatures, weaponFeatureScopes } from "./actor-hit-features.js";

const updatedAt = "2026-07-17T10:00:00.000Z";
const common = { createdAt: updatedAt, updatedAt, campaignId: "camp", systemId: "dnd-5e-srd" };
const rogue: Actor = { ...common, name: "Rye", type: "character", permissions: {}, id: "rye",
  data: { class: "Rogue", level: 3, attributes: { dexterity: 16 } } };
const target = { ...rogue, id: "other" };
const dagger: Item = { ...common, actorId: rogue.id, id: "dagger", type: "item", name: "Dagger", data: {
  category: "weapon", ability: "dexterity", damage: "1d4", damageType: "piercing", properties: ["finesse"]
} };
const combat: Combat = { ...common, active: true, id: "c", round: 1, turnIndex: 0,
  combatants: [{ actorId: rogue.id, id: "spot", tokenId: "t", name: rogue.name, initiative: 20, defeated: false }] };

describe("class feature controls", () => {
  const sneakAttackScope = (...args: Parameters<typeof weaponFeatureScopes>) => weaponFeatureScopes(...args).sneak;

  it("offers a Bonus Action only after another Light weapon and fingerprints the choice", () => {
    const weapon = { ...dagger, data: { ...dagger.data, properties: ["light", "finesse"] } };
    const roll = dnd5eSrdSheet(rogue, [weapon]).quickRolls.find(({ id }) => id === "item-dagger-attack")!;
    const scope = (ids: string[], changes = {}, item: Item = weapon) => {
      const turn = { actorId: rogue.id, round: 1, uses: [{ attack: { used: 1, lightWeaponIds: ids } }], ...changes };
      const actor = { ...rogue, data: { rulesEngine: { actionEconomy: { standardActions: { c: turn } } } } };
      return weaponFeatureScopes("seat", combat, actor, target, roll, [item]).light;
    };
    expect(scope(["first"])).toBeDefined();
    expect(scope([dagger.id])).toBeUndefined();
    expect(scope(["first"], { lightExtraAttack: "nick" })).toBeUndefined();
    expect(scope(["first"], { round: 2 })).toBeUndefined();
    expect(scope(["first"], {}, dagger)).toBeUndefined();
    const input = { ...common, actorId: rogue.id, actorUpdatedAt: updatedAt,
      rollId: roll.id, targetActorId: target.id, applyEffect: false, consumeResources: true };
    const confirmed = { ...input, lightExtraAttack: true };
    expect(createActionPreviewFingerprint(input)).not.toBe(createActionPreviewFingerprint(confirmed));
    expect(actorActionRequest(roll.id, updatedAt, confirmed, "public")).toMatchObject({ lightExtraAttack: true });
  });
  it("binds a Sneak Attack ruling to the qualifying weapon, actor, turn, target and preview", () => {
    const rolls = dnd5eSrdSheet(rogue, [dagger]).quickRolls;
    const roll = rolls.find(({ id }) => id === "item-dagger-attack")!;
    const scope = sneakAttackScope("seat", combat, rogue, target, roll, [dagger]);
    expect(scope).toBeDefined();
    expect(sneakAttackScope("seat", combat, rogue, target, roll, [{ ...dagger, updatedAt: "new" }])).not.toBe(scope);
    expect(sneakAttackScope("seat", combat, rogue, { ...target, id: "third" }, roll, [dagger])).not.toBe(scope);
    expect(sneakAttackScope("seat", { ...combat, round: 2 }, rogue, target, roll, [dagger])).not.toBe(scope);
    expect(sneakAttackScope("seat", combat, rogue, rogue, roll, [dagger])).toBeUndefined();
    expect(sneakAttackScope("seat", combat, rogue, target, { ...roll, metadata: {} }, [dagger])).toBeUndefined();
    expect(sneakAttackScope("seat", combat, rogue, target, roll, [])).toBeUndefined();
    const input = { ...common, actorId: rogue.id, actorUpdatedAt: updatedAt,
      rollId: roll.id, targetActorId: target.id, applyEffect: false, consumeResources: true };
    const confirmed = { ...input, sneakAttackEligible: true };
    expect(createActionPreviewFingerprint(input)).not.toBe(createActionPreviewFingerprint(confirmed));
    expect(actorActionRequest(roll.id, updatedAt, confirmed, "public")).toMatchObject({ sneakAttackEligible: true });
    expect(actorActionRequest(roll.id, updatedAt, input, "public")).not.toHaveProperty("sneakAttackEligible");
  });

  it("offers a Sneak Attack shortcut only for one eligible hit in the current turn", () => {
    const rollId = "feature-sneak-attack-damage";
    const ticket = { continuationId: "strike", targetActorIds: ["one", "two"], allowances: [{ rollId, singleTargetIds: ["two"] }] };
    const ledger = { actorId: rogue.id, round: 1, turnIndex: 0, tickets: [ticket] };
    const data = { rulesEngine: { actionEconomy: { continuations: { c: ledger } } } };
    const actor = { ...rogue, data };
    const render = (targetId: string) => renderToStaticMarkup(<HitFeatures actor={actor} combat={combat}
      targetId={targetId} selected="attack" select={vi.fn()} actions={[{ rollId, label: "Sneak Attack", description: "2d6" }]} />);
    expect(render("one")).toBe("");
    expect(render("two")).toContain("Preview Sneak Attack");
    expect(actionPreviewContinuationTickets(data, rogue.id, combat, rollId, ["one", "two"])).toEqual([]);
    expect(actionPreviewContinuationTickets(data, rogue.id, { ...combat, round: 2 }, rollId, ["two"])).toEqual([]);
    const roster = [{ ...combat.combatants[0]!, id: "other-seat", actorId: "other" }, ...combat.combatants];
    expect(actionPreviewContinuationTickets(data, rogue.id, { ...combat, combatants: roster }, rollId, ["two"])).toEqual([]);
    expect(actionPreviewContinuationTickets(data, rogue.id, { ...combat, combatants: roster, turnIndex: 1 }, rollId, ["two"])).toHaveLength(1);
  });

  it("offers Divine Smite with an ordinary slot, Pact Magic or the free cast, even without spell items", () => {
    const caster = { ...rogue, data: { class: "Paladin", level: 5,
      classes: [{ className: "Paladin", level: 2 }, { className: "Warlock", level: 3 }],
      resources: { paladinsSmite: { current: 1, max: 1 } },
      spellSlots: { level1: { current: 2, max: 2 } }, pactSlots: { level2: { current: 1, max: 2 } }
    } };
    const id = "feature-divine-smite-damage";
    const roll = dnd5eSrdSheet(caster, []).quickRolls.find((row) => row.id === id)!;
    const plan = (value: string) => actorActionResourcePlan(caster, [], id, true, value, undefined, roll);
    expect(plan("pact")).toMatchObject({ input: { usePactSlot: true }, control: { selected: { pool: { current: 1, max: 2 } } } });
    expect(plan("1").input).toEqual({ spellSlotLevel: 1 });
    expect(plan("feature").input).toEqual({ useFreeResource: true });
  });
});
