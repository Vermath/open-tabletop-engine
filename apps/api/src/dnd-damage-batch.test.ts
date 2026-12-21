import { emptyState, type Actor, type Combat } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import { resolveDamageBatch, type DamageBatchHit } from "./dnd-damage-batch.js";

const now = "2026-12-16T02:37:00.000Z";
const stamp = { campaignId: "table", createdAt: now, updatedAt: now };
function sheet(id: string, data: Actor["data"] = {}, type = "character"): Actor {
  return { ...stamp, id, name: id, permissions: {}, type, systemId: "dnd-5e-srd", data: { hp: { current: 40, max: 40 }, ...data } };
}
function encounter(actors: Actor[]) {
  const state = { ...emptyState(), actors };
  const combat: Combat = {
    ...stamp, id: "combat", active: true, round: 2, turnIndex: 0,
    combatants: actors.map(({ id, name }) => ({ id: "turn-" + id, actorId: id, tokenId: "token-" + id, name, initiative: 5, defeated: false })),
  };
  return { state, campaignId: stamp.campaignId, combat, now, rollSave: vi.fn(() => 10) };
}
const hit = (actorId: string, amount: number): DamageBatchHit => ({ actorId, components: [{ damageType: "fire", amount }] });
const concentration = { rollId: "protection", sourceActorId: "caster", targetActorIds: ["ward"], startedAt: now };

describe("simultaneous D&D damage", () => {
  it("evaluates defenses and saves before removing linked effects and updates a separate tracker copy", () => {
    const input = encounter([
      sheet("caster", { rulesEngine: { concentration }, conditions: ["concentrating"] }),
      sheet("ward", {
        conditions: ["blessed", "prone"], temporaryHp: { current: 5, note: "preserve" },
        rulesEngine: { activeEffects: [{ ...concentration, id: "effect", resistance: ["fire"], ownedConditionIds: ["blessed"] }] },
      }),
    ]);
    input.combat.combatants[0]!.conditions = ["Concentrating"];
    input.combat.combatants[1]!.conditions = ["Blessed:4", "Prone"];
    const before = structuredClone({ state: input.state, combat: input.combat });
    const result = resolveDamageBatch({ ...input, hits: [hit("caster", 26), hit("ward", 21)] });
    expect(input.rollSave).toHaveBeenCalledTimes(1);
    expect(result.outcomes[0]).toMatchObject({ concentration: { dc: 13, total: 10, passed: false }, linkedActorIds: ["ward"] });
    expect(result.outcomes[1]).toMatchObject({
      totalDamage: 10, absorbedByTemporaryHitPoints: 5, hitPointsAfter: 35,
      components: [{ defense: "resistance", adjustedAmount: 10 }],
    });
    expect(result.actors[0]!.data.rulesEngine).not.toHaveProperty("concentration");
    expect(result.actors[1]!.data).toMatchObject({
      hp: { current: 35 }, rulesEngine: { activeEffects: [] }, temporaryHp: { current: 0, note: "preserve" }, conditions: ["prone"],
    });
    expect(result.combat?.combatants[0]!.conditions).toEqual([]);
    expect(result.combat?.combatants[1]!.conditions).toEqual(["prone"]);
    expect({ state: input.state, combat: input.combat }).toEqual(before);
  });

  it("rolls one concentration save per combined hit even through temporary HP, and honors success", () => {
    const input = encounter([sheet("caster", { temporaryHitPoints: 40, rulesEngine: { concentration }, vulnerability: ["cold"] })]);
    const combined = { actorId: "caster", components: [{ amount: 6, damageType: "fire" }, { amount: 7, damageType: "cold" }] };
    const outcome = resolveDamageBatch({ ...input, hits: [combined] });
    expect(outcome.outcomes[0]).toMatchObject({ hitPointsAfter: 40, totalDamage: 20, concentration: { dc: 10, passed: true, total: 10 } });
    expect(outcome.actors[0]!.data).toMatchObject({ temporaryHitPoints: 20, rulesEngine: { concentration } });
    expect(input.rollSave).toHaveBeenCalledTimes(1);
    const manual = resolveDamageBatch({ ...input, hits: [{ ...combined, concentration: "failure" }] });
    expect(manual.actors[0]!.data.rulesEngine).not.toHaveProperty("concentration");
    expect(input.rollSave).toHaveBeenCalledTimes(1);
  });

  it("preserves immunity, handles knockout, a third failure, massive damage and monster death without extra dice", () => {
    const input = encounter([
      sheet("immune", { immunity: ["fire"], rulesEngine: { concentration } }),
      sheet("caster", { rulesEngine: { concentration } }),
      sheet("dying", { hp: { current: 0, max: 10 }, deathSaves: { successes: 1, failures: 2 } }),
      sheet("massive"), sheet("mook", {}, "monster"),
    ]);
    const result = resolveDamageBatch({ ...input, hits: [hit("immune", 20), hit("caster", 40), hit("dying", 3), hit("massive", 80), hit("mook", 40)] });
    expect(result.actors.map(row => row.id)).toEqual(["caster", "dying", "massive", "mook"]);
    expect(result.outcomes[0]).toMatchObject({ totalDamage: 0, components: [{ defense: "immunity" }] });
    expect(result.outcomes[1]).toMatchObject({ lifecycle: { state: "unconscious" }, concentration: { passed: false, automatic: true } });
    expect(result.outcomes[2]).toMatchObject({ lifecycle: { state: "dead", deathSaveFailures: 3 } });
    expect(result.combat?.combatants[2]).toMatchObject({ defeated: true, deathSaveFailures: 3, deathSaveOutcome: "dead" });
    expect(result.outcomes[3]!.lifecycle?.massiveDamage).toBe(true);
    expect(result.actors[3]!.data).toMatchObject({ lifeState: "defeated", conditions: [{ id: "dead", appliedAt: now }] });
    expect(input.rollSave).not.toHaveBeenCalled();
  });

  it("rejects repeated targets, other campaigns and invalid hits without modifying any sheet", () => {
    const actors = [sheet("hero"), { ...sheet("away"), campaignId: "other" }];
    const input = encounter(actors);
    for (const second of [hit("hero", 1), hit("away", 2)]) {
      expect(() => resolveDamageBatch({ ...input, hits: [hit("hero", 10), second] })).toThrow();
    }
    expect(() => resolveDamageBatch({ ...input, hits: [hit("hero", -1)] })).toThrow();
    expect(actors[0]!.data.hp).toEqual({ current: 40, max: 40 });
  });
});
