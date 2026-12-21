import type { Actor, Combat, Item } from "@open-tabletop/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { dnd5eSrdSheet } from "../../../packages/system-sdk/src/index.js";
import { actionPreviewContinuationTickets, createActionPreviewFingerprint } from "./action-preview-state.js";
import { actorActionConsequenceReview, actorActionRequest } from "./actor-action-review.js";
import { actorActionResourcePlan } from "./actor-action-resources.js";
import { HitFeatures, savageAttackerChoice, useSavageAttacker, weaponFeatureScopes } from "./actor-hit-features.js";
import { savageAttackerReceipt, weaponStrikeOption } from "./weapon-strike.js";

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

describe("Savage Attacker", () => {
  const actor: Actor = { ...rogue, data: { ...rogue.data, feats: ["Savage Attacker"] } };
  const sword: Item = { ...dagger, id: "sword", name: "Longsword", data: {
    equipped: true, category: "weapon", ability: "strength", damage: "1d8", damageType: "slashing",
    versatileDamage: "1d10", properties: ["versatile"]
  } };
  const duel = { ...combat, combatants: [...combat.combatants,
    { actorId: target.id, id: "other-spot", tokenId: "other-token", name: "Guard", initiative: 10, defeated: false }] };
  const rolls = dnd5eSrdSheet(actor, [sword]).quickRolls;
  const attack = rolls.find(r => r.id === "item-sword-attack")!;
  const strike = weaponStrikeOption(actor, target, duel, attack, [sword], rolls)!;
  const choose = (scene = duel, source = actor, other = target, weapon = sword, seat = "player") =>
    savageAttackerChoice(seat, scene, source, other, strike.damage, [weapon], "strike");
  function Choice({ owner = actor }: { owner?: Actor }) {
    return useSavageAttacker(choose(duel, owner)).control || null;
  }

  it("offers an unchecked declaration for a paired weapon on the actor’s own turn only", () => {
    const view = renderToStaticMarkup(<Choice />);
    expect(view).toContain('aria-label="Use Savage Attacker"');
    expect(view).toContain("Once per turn.");
    expect(view).not.toContain("checked");
    const { scope } = choose();
    expect(scope).toBeDefined();
    expect(choose(duel, actor, target, sword, "GM").scope).not.toBe(scope);
    expect(choose(duel, actor, { ...target, updatedAt: "new" }).scope).not.toBe(scope);
    expect(choose(duel, actor, target, { ...sword, updatedAt: "new" }).scope).not.toBe(scope);
    expect(choose(duel, rogue)).toEqual({});
    expect(choose(duel, actor, actor)).toEqual({});
    expect(choose(duel, actor, { ...target, systemId: "generic-fantasy" })).toEqual({});
    expect(choose(duel, actor, target, dagger)).toEqual({});
    expect(choose(combat)).toEqual({});
    expect(choose({ ...duel, active: false })).toEqual({});
    expect(choose({ ...duel, turnIndex: 1 })).toEqual({});
    expect(choose({ ...duel, turnPresentation: {} })).toEqual({});
  });

  it("requires the selected confirmed hit for separate primary and Versatile damage", () => {
    const follow = (id: string, outcome: string, sourceRollId = attack.id) => {
      const ticket = { continuationId: "hit", sourceRollId, targetActorIds: [target.id], allowances: [{ rollId: id }],
        criticalOutcomes: [{ targetActorId: target.id, criticalMinimum: 20, outcome }] };
      const ledger = { actorId: actor.id, round: duel.round, turnIndex: 0, tickets: [ticket] };
      const data = { rulesEngine: { actionEconomy: { continuations: { c: ledger } } } };
      const [armed] = actionPreviewContinuationTickets(data, actor.id, duel, id, [target.id]);
      return savageAttackerChoice("player", duel, actor, target, rolls.find(r => r.id === id), [sword], armed);
    };
    expect(follow(strike.damage.id, "hit").scope).toBeDefined();
    expect(follow(strike.damage.id, "hit").scope).not.toBe(choose().scope);
    expect(follow("item-sword-versatile-damage", "critical-hit").scope).toBeDefined();
    expect(follow(strike.damage.id, "unresolved")).toEqual({});
    expect(follow(strike.damage.id, "miss")).toEqual({});
    expect(follow(strike.damage.id, "hit", "item-other-attack")).toEqual({});
    expect(savageAttackerChoice("player", duel, actor, target, strike.damage, [sword], undefined)).toEqual({});
  });

  it("keeps the spent indication through initiative changes and ignores previous rounds", () => {
    const turn = { actorId: actor.id, round: duel.round, turnIndex: 1, savageAttacker: true };
    const owner = { ...actor, data: { ...actor.data, rulesEngine: { actionEconomy: { standardActions: { c: turn } } } } };
    const view = renderToStaticMarkup(<Choice owner={owner} />);
    expect(view).toContain("Savage Attacker used this turn.");
    expect(view).not.toContain("checkbox");
    expect(choose({ ...duel, round: 2 }, owner).scope).toBeDefined();
  });

  it("changes preview identity and requests the second roll only after explicit opt-in", () => {
    const input = { ...common, actorId: actor.id, actorUpdatedAt: updatedAt,
      rollId: attack.id, targetActorId: target.id, strike: true, applyEffect: false, consumeResources: true };
    const enabled = { ...input, savageAttacker: true };
    expect(createActionPreviewFingerprint(input)).not.toBe(createActionPreviewFingerprint(enabled));
    expect(actorActionRequest(attack.id, updatedAt, enabled, "public")).toMatchObject({ strike: true, savageAttacker: true });
    expect(actorActionRequest(attack.id, updatedAt, input, "public")).not.toHaveProperty("savageAttacker");
  });

  it("summarizes both parts of a strike once and states when the feat will be spent", () => {
    const state = (metadata: Record<string, unknown>) => actorActionConsequenceReview(actor.name, {
      resolution: {
        commitMode: "preview", rollId: attack.id,
        action: { kind: "action", label: "Longsword", metadata },
        actorUpdates: [
          { actorId: actor.id, reason: "action-resolution. action-resolution" },
          { actorId: target.id, reason: "target-effect. concentration-damage" },
        ]
      }
    }).sections.find(row => row.id === "state")!.items.map(item => item.value);
    expect(state({ strike: true, savageAttacker: { totals: [9, 11], kept: 1 } })).toEqual([
      "Use Savage Attacker for this turn", "Apply the target effect. Check concentration after damage",
    ]);
    expect(state({ strike: true })[0]).toBe("Update this character’s sheet");
  });

  it("shows both adjusted totals as reported and never reconstructs a missing comparison", () => {
    const review = (savageAttacker?: unknown) => actorActionConsequenceReview(actor.name, {
      resolution: { commitMode: "preview", rollId: attack.id,
        action: { kind: "action", label: "Longsword", metadata: { strike: true, savageAttacker } } },
      rolls: [{ formula: "2d8+4", total: 12 }]
    }).sections.find(row => row.id === "rolls")?.items;
    // Great Weapon Fighting can raise the kept pool without changing the verified dice.
    expect(review({ totals: [13, 14], kept: 1 })).toMatchObject([
      { value: "2d8+4 = 12" },
      { label: "Savage Attacker", value: "13 or 14 · kept 14", detail: "Adjusted damage before defenses" }
    ]);
    expect(review()).toHaveLength(1);
    expect(review({ totals: [8, 13], kept: 0 })).toHaveLength(1);
    expect(review({ totals: ["hidden", 13], kept: 1 })).toHaveLength(1);
    expect(savageAttackerReceipt({ action: { metadata: { savageAttackerUsed: true } } })).toBeUndefined();
  });
});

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
