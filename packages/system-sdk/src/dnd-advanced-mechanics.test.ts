import type { Actor, Combat, CombatEnvironmentMechanic } from "@open-tabletop/api-contracts";
import { describe, expect, it } from "vitest";
import {
  combatEnvironmentMechanicDue,
  combatEnvironmentTiming,
  dnd5eSrdManagedEndTurnRepeatSaveSchedule,
  evaluateDnd5eSrdEffectSchedules,
  previewDnd5eSrdSpellHelper
} from "./dnd-advanced-mechanics.js";

const timestamp = "2026-07-13T00:00:00.000Z";

function actorWithEffect(effect: Record<string, unknown>): Actor {
  return {
    id: "act_target",
    campaignId: "camp_demo",
    systemId: "dnd-5e-srd",
    ownerUserId: "usr_demo_gm",
    type: "character",
    name: "Target",
    data: {
      conditions: [{ id: "poisoned" }],
      rulesEngine: { activeEffects: [effect] }
    },
    permissions: {},
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

const combat: Combat = {
  id: "cmb_advanced",
  campaignId: "camp_demo",
  active: true,
  round: 3,
  turnIndex: 1,
  combatants: [
    { id: "cmbt_fast", tokenId: "tok_fast", actorId: "act_fast", name: "Fast", initiative: 22, defeated: false },
    { id: "cmbt_target", tokenId: "tok_target", actorId: "act_target", name: "Target", initiative: 18, defeated: false }
  ],
  createdAt: timestamp,
  updatedAt: timestamp
};

describe("D&D advanced effect scheduling", () => {
  it("authors only the explicit bounded end-turn repeat-save lifecycle", () => {
    expect(dnd5eSrdManagedEndTurnRepeatSaveSchedule({
      targetActorId: "act_target",
      repeatSave: "end of each turn",
      saveAbility: "Constitution",
      saveDc: 15,
      durationRounds: 10,
      combat
    })).toEqual({
      timing: "end_turn",
      anchorActorId: "act_target",
      nextRound: 3,
      intervalRounds: 1,
      expiresAtRound: 13,
      repeatSave: { ability: "constitution", dc: 15, endsOn: "success" }
    });
    expect(dnd5eSrdManagedEndTurnRepeatSaveSchedule({
      targetActorId: "act_target",
      repeatSave: "whenever the target takes damage",
      saveAbility: "wisdom",
      durationRounds: 10,
      combat
    })).toBeUndefined();
    expect(dnd5eSrdManagedEndTurnRepeatSaveSchedule({
      targetActorId: "not-in-combat",
      repeatSave: "end of each turn",
      saveAbility: "constitution",
      durationRounds: 10,
      combat
    })).toBeUndefined();
  });

  it("requires an explicit recurring-save outcome and removes owned conditions on success", () => {
    const actor = actorWithEffect({
      id: "effect_poison",
      label: "Persistent poison",
      ownedConditionIds: ["poisoned"],
      schedule: {
        timing: "end_turn",
        anchorActorId: actorWithEffect({}).id,
        nextRound: 3,
        intervalRounds: 1,
        repeatSave: { ability: "constitution", dc: 15, endsOn: "success" }
      }
    });
    const preview = evaluateDnd5eSrdEffectSchedules([actor], combat, { phase: "end_turn", now: timestamp });
    expect(preview).toMatchObject({ canApply: false, unresolvedEventIds: [expect.stringContaining("effect_poison")] });
    expect(preview.events).toEqual([expect.objectContaining({ status: "save_required", saveAbility: "constitution", saveDc: 15 })]);

    const eventId = preview.events[0]!.id;
    const resolved = evaluateDnd5eSrdEffectSchedules([actor], combat, {
      phase: "end_turn",
      now: timestamp,
      saveOutcomes: { [eventId]: "success" }
    });
    expect(resolved.canApply).toBe(true);
    expect(resolved.events).toEqual([expect.objectContaining({ status: "save_succeeded", outcome: "success" })]);
    expect(resolved.actorUpdates[0]?.after).toMatchObject({ conditions: [], rulesEngine: { activeEffects: [] } });
  });

  it("reschedules failed saves and expires absolute-time effects deterministically", () => {
    const actor = actorWithEffect({
      id: "effect_poison",
      label: "Persistent poison",
      ownedConditionIds: ["poisoned"],
      schedule: { timing: "end_turn", anchorActorId: "act_target", nextRound: 3, intervalRounds: 2, remainingTriggers: 2, repeatSave: { ability: "constitution", endsOn: "success" } }
    });
    const preview = evaluateDnd5eSrdEffectSchedules([actor], combat, { phase: "end_turn", now: timestamp });
    const failed = evaluateDnd5eSrdEffectSchedules([actor], combat, {
      phase: "end_turn",
      now: timestamp,
      saveOutcomes: { [preview.events[0]!.id]: "failure" }
    });
    expect(failed.actorUpdates[0]?.after).toMatchObject({
      rulesEngine: { activeEffects: [expect.objectContaining({ schedule: expect.objectContaining({ nextRound: 5, remainingTriggers: 1 }) })] }
    });

    const expiredActor = actorWithEffect({ id: "effect_clock", label: "Clock", ownedConditionIds: ["poisoned"], schedule: { timing: "time", expiresAt: "2026-07-12T23:59:59.000Z" } });
    const expired = evaluateDnd5eSrdEffectSchedules([expiredActor], combat, { phase: "time", now: timestamp });
    expect(expired.events).toEqual([expect.objectContaining({ status: "expired" })]);
    expect(expired.actorUpdates[0]?.after).toMatchObject({ conditions: [], rulesEngine: { activeEffects: [] } });
  });

  it("offers the final end-turn save before a one-round effect expires when the target already acted", () => {
    const appliedAfterTargetTurn: Combat = {
      ...combat,
      turnIndex: 1,
      combatants: [
        { id: "cmbt_target", tokenId: "tok_target", actorId: "act_target", name: "Target", initiative: 22, defeated: false },
        { id: "cmbt_slow", tokenId: "tok_slow", actorId: "act_slow", name: "Slow", initiative: 10, defeated: false },
      ],
    };
    const schedule = dnd5eSrdManagedEndTurnRepeatSaveSchedule({
      targetActorId: "act_target",
      repeatSave: "end of each turn",
      saveAbility: "wisdom",
      saveDc: 14,
      durationRounds: 1,
      combat: appliedAfterTargetTurn,
    });
    expect(schedule).toMatchObject({ nextRound: 4, expiresAtRound: 4 });
    const affected = actorWithEffect({ id: "effect_fear", label: "Brief fear", ownedConditionIds: ["poisoned"], schedule });
    const nextTargetTurn = { ...appliedAfterTargetTurn, round: 4, turnIndex: 0 };

    const preview = evaluateDnd5eSrdEffectSchedules([affected], nextTargetTurn, { phase: "end_turn", now: timestamp });
    expect(preview.events).toEqual([expect.objectContaining({ status: "save_required", saveAbility: "wisdom", saveDc: 14 })]);
    expect(preview.unresolvedEventIds).toEqual([preview.events[0]!.id]);

    const failed = evaluateDnd5eSrdEffectSchedules([affected], nextTargetTurn, {
      phase: "end_turn",
      now: timestamp,
      saveOutcomes: { [preview.events[0]!.id]: "failure" },
    });
    expect(failed.events).toEqual([expect.objectContaining({ status: "save_failed", outcome: "failure" })]);
    expect(failed.actorUpdates[0]?.after).toMatchObject({ conditions: [], rulesEngine: { activeEffects: [] } });

    const succeeded = evaluateDnd5eSrdEffectSchedules([affected], nextTargetTurn, {
      phase: "end_turn",
      now: timestamp,
      saveOutcomes: { [preview.events[0]!.id]: "success" },
    });
    expect(succeeded.events).toEqual([expect.objectContaining({ status: "save_succeeded", outcome: "success" })]);
    expect(succeeded.actorUpdates[0]?.after).toMatchObject({ conditions: [], rulesEngine: { activeEffects: [] } });
  });
});

describe("D&D regional, lair, and specialized spell helpers", () => {
  it("marks initiative-count lair prompts due once per scheduled round", () => {
    const mechanic: CombatEnvironmentMechanic = {
      id: "mech_lair",
      kind: "lair_action",
      name: "Lair pulse",
      description: "Choose an audited lair action.",
      visibility: "gm_only",
      enabled: true,
      schedule: { timing: "initiative_count", initiativeCount: 20, startsAtRound: 1, intervalRounds: 1 },
      options: [],
      triggerCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp
    };
    expect(combatEnvironmentMechanicDue(mechanic, combat)).toBe(true);
    expect(combatEnvironmentMechanicDue({ ...mechanic, lastTriggeredRound: 3 }, combat)).toBe(false);
  });

  it("offers the first matching live turn or the last live turn when the entire roster beats the count", () => {
    const mechanic: CombatEnvironmentMechanic = {
      id: "row", name: "Geyser", kind: "lair_action", visibility: "gm_only", description: "A gust of steam.",
      enabled: true, schedule: { timing: "initiative_count", initiativeCount: 20, startsAtRound: 3, intervalRounds: 2 },
      options: [], triggerCount: 0, createdAt: timestamp, updatedAt: timestamp,
    };
    const combatants = [25, 22, 20, 20, 10].map((initiative, i) => ({
      id: String(i), name: String(i), initiative, tokenId: String(i), defeated: i === 0 || i === 4,
    }));
    const timing = (turnIndex: number, schedule = mechanic.schedule, round = 3) =>
      combatEnvironmentTiming({ ...mechanic, schedule }, { combatants, round, turnIndex });
    expect(timing(1)).toBeUndefined();
    expect(timing(2)).toBe("before");
    expect(timing(3)).toBeUndefined();
    expect(timing(2, mechanic.schedule, 1)).toBeUndefined();
    expect(timing(2, mechanic.schedule, 4)).toBeUndefined();
    expect(timing(2, mechanic.schedule, 5)).toBe("before");
    expect(timing(1, { ...mechanic.schedule, timing: "round_start" })).toBe("before");
    expect(timing(3, { ...mechanic.schedule, timing: "round_end" })).toBe("after");
    expect(timing(3, { ...mechanic.schedule, initiativeCount: 8 })).toBe("after");
    expect(timing(4, { ...mechanic.schedule, initiativeCount: 8 })).toBeUndefined();
    expect(timing(2, { ...mechanic.schedule, timing: "manual" })).toBeUndefined();
    combatants[2]!.defeated = true;
    expect(timing(3)).toBe("before");
  });

  it("builds bounded SRD-backed previews without inferring map targets", () => {
    const missile = previewDnd5eSrdSpellHelper({
      spell: { id: "magic-missile", name: "Magic Missile", data: { level: 1 } },
      casterActorId: "act_caster",
      targetActorIds: ["act_a", "act_b"],
      slotLevel: 2,
      options: { dartAssignments: { act_a: 3, act_b: 1 } }
    });
    expect(missile).toMatchObject({ supported: true, targetLimit: 4, summary: "4 darts allocated across 2 targets." });
    expect(missile.rolls).toEqual([
      expect.objectContaining({ targetActorId: "act_a", formula: "3d4+3" }),
      expect.objectContaining({ targetActorId: "act_b", formula: "1d4+1" })
    ]);

    for (const dartAssignments of [undefined, { missing: 3 }, { act_a: -1, act_b: 4 }]) {
      const extra = previewDnd5eSrdSpellHelper({
        spell: { id: "magic-missile", name: "Magic Missile", data: { level: 1 } },
        casterActorId: "act_caster", targetActorIds: ["act_a", "act_a", "act_b", "act_c", "act_d", "act_e"],
        slotLevel: 1, options: { dartAssignments: dartAssignments as Record<string, number> | undefined },
      });
      expect(extra.warnings.length).toBeGreaterThan(0);
      expect(extra.rolls.map((roll) => roll.formula)).toEqual(["1d4+1", "1d4+1", "1d4+1"]);
    }

    const moonbeam = previewDnd5eSrdSpellHelper({
      spell: { id: "moonbeam", name: "Moonbeam", data: { level: 2, damageFormula: "2d10", upcastFormula: "1d10", save: { ability: "constitution", success: "half" } } },
      casterActorId: "act_caster",
      targetActorIds: ["act_a"],
      slotLevel: 4,
      currentRound: 3
    });
    expect(moonbeam.rolls).toEqual([expect.objectContaining({ formula: "2d10+2d10", targetActorId: "act_a" })]);
    expect(moonbeam.scheduleTemplates[0]).toMatchObject({ schedule: { timing: "end_turn", anchorActorId: "act_a", nextRound: 3, expiresAtRound: 13 } });
    expect(moonbeam.summary).toMatch(/appears.*moves over.*enters.*ends its turn/);
    expect(moonbeam.manualSteps.join(" ")).toContain("once per creature per turn");
    expect(moonbeam.warnings.join(" ")).toContain("DM adjudication");
  });
});
