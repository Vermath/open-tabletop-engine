import { seedState, type Actor, type SceneAnnotation } from "@open-tabletop/core";
import { describe, expect, it, vi } from "vitest";
import type { PreparedTypedDamageResponse } from "../actor-action-review.js";
import { typedDamageConsequenceReview } from "../actor-action-review.js";
import type { DamagePlan } from "../typed-damage-plan.js";
import { reviewTemplateConcentration, templateHitCurrent, type TemplateHit } from "./damage.js";

const seed = seedState();
const scene = seed.scenes[0]!;
const caster: Actor = { ...seed.actors[0]!, id: "caster", name: "Aria", systemId: "dnd-5e-srd" };
const ally: Actor = { ...caster, id: "ally", name: "Sparrow" };
const tokens = [caster, ally].map((actor, i) => ({
  ...seed.tokens[0]!, id: "piece-" + actor.id, sceneId: scene.id, actorId: actor.id, x: 250 + i * 50, y: 300
}));
const area: SceneAnnotation = {
  ...scene, id: "area", sceneId: scene.id, createdByUserId: "gm", kind: "template", templateShape: "circle", radius: 150,
  color: "#aaaaaa", points: [{ x: 300, y: 325 }], affectedTokenIds: tokens.map((token) => token.id)
};
const hit: TemplateHit = {
  annotation: area, tokens, targets: [caster, ally], roll: { formula: "4d6", total: 21 }, label: "Dexterity save damage",
  saves: new Map([[caster.id, { damage: 10, outcomeLabel: "Saved Dexterity 17 vs DC 14" }],
    [ally.id, { damage: 21, outcomeLabel: "Failed Dexterity 9 vs DC 14" }]])
};
const plan: DamagePlan = {
  actorId: caster.id, skipped: [], request: {
    operation: "typed-damage", prepare: true, targetActorIds: [ally.id], damageType: "fire", amount: 21,
    targetDamages: [{ actorId: caster.id, amount: 10 }, { actorId: ally.id, amount: 21 }]
  }
};

function target(actor: Actor, status: "passed" | "pending" | "changed" | "ended", adjusted = 10) {
  const check = { actorId: actor.id, expectedActorUpdatedAt: actor.updatedAt, damage: adjusted, dc: 10, passed: status === "passed" };
  return {
    actorId: actor.id, actorName: actor.name, preview: {
      blockers: status === "changed" ? [{ code: "rules.concentration_check_changed", message: "Character changed" }] :
        status === "pending" ? [{ code: "rules.save_required", message: "Roll save" }] : [],
      details: status === "ended" ? {} : { concentrationCheck: check }
    }
  };
}
function preview(...targets: ReturnType<typeof target>[]): PreparedTypedDamageResponse {
  const blockers = targets.flatMap((entry) => entry.preview.blockers);
  return {
    status: blockers.length ? "blocked" : "ready", blockers, batch: { targets },
    preparation: blockers.length ? undefined : { preparedPreviewKey: "exact", actorUpdatedAt: {}, itemUpdatedAt: {} },
  };
}

type Controls = Parameters<typeof reviewTemplateConcentration>[2];
function controls() {
  return {
    isCurrent: vi.fn(() => true),
    prepare: vi.fn<Controls["prepare"]>(),
    currentActor: (id: string) => hit.targets.find((actor) => actor.id === id),
    choose: vi.fn<Controls["choose"]>().mockResolvedValue("confirm"),
    endConcentration: vi.fn<Controls["endConcentration"]>().mockResolvedValue(true)
  };
}

describe("template damage recovery", () => {
  it("guards the exact placement and selected links, allowing intentional exclusions", () => {
    const snapshot = { scenes: [{ ...scene, annotations: [area] }], actors: [caster, ally], tokens };
    const selection = { ...hit, targets: [caster], tokens: [tokens[0]!], annotation: { ...area, affectedTokenIds: [tokens[0]!.id] } };
    expect(templateHitCurrent(hit, scene.id, snapshot)).toBe(true);
    expect(templateHitCurrent(selection, scene.id, snapshot)).toBe(true);
    expect(templateHitCurrent(hit, "elsewhere", snapshot)).toBe(false);
    expect(templateHitCurrent(hit, scene.id, { ...snapshot, actors: [caster] })).toBe(false);
    expect(templateHitCurrent(hit, scene.id, { ...snapshot, scenes: [{ ...scene, annotations: [] }] })).toBe(false);
    for (const patch of [{ actorId: "new" }, { updatedAt: "moved" }, { x: 999 }]) {
      expect(templateHitCurrent(selection, scene.id, { ...snapshot, tokens: [{ ...tokens[0]!, ...patch }, tokens[1]!] })).toBe(false);
    }
  });

  it("reuses the original roll and private save amounts, then confirms one set of successful saves", async () => {
    const actions = controls();
    actions.prepare.mockResolvedValueOnce(preview(target(caster, "pending"), target(ally, "pending", 21)))
      .mockResolvedValueOnce(preview(target(caster, "passed"), target(ally, "passed", 21)));
    const result = await reviewTemplateConcentration(hit, plan, actions);
    expect(actions.choose).toHaveBeenCalledTimes(2);
    expect(actions.endConcentration).not.toHaveBeenCalled();
    expect(actions.prepare).toHaveBeenCalledTimes(2);
    expect(actions.prepare.mock.calls[1]![0]).toEqual({ ...plan.request, successfulConcentrationSaves: [
      { actorId: caster.id, expectedActorUpdatedAt: caster.updatedAt, damage: 10, dc: 10 },
      { actorId: ally.id, expectedActorUpdatedAt: ally.updatedAt, damage: 21, dc: 10 }
    ] });
    const prompt = actions.choose.mock.calls[0]![0];
    expect(JSON.stringify(prompt)).toContain("Saved Dexterity 17 vs DC 14");
    expect(JSON.stringify(prompt)).not.toContain(ally.name);
    const final = typedDamageConsequenceReview({ prepared: result.prepared, label: hit.label, damageType: "fire", amount: 21, saves: hit.saves, roll: hit.roll });
    expect(JSON.stringify(final.sections)).toContain("4d6 = 21");
    expect(JSON.stringify(final.sections)).toContain("Failed Dexterity 9 vs DC 14");
    expect(JSON.stringify(final.sections)).toContain("DC 10 save recorded");
  });

  it("distinguishes the atomic D&D update from individual changes to unlinked figures", () => {
    const review = typedDamageConsequenceReview({
      prepared: preview(target(caster, "ended"), target(ally, "ended")), label: hit.label, damageType: "fire", amount: 21,
      saves: hit.saves, separate: [{ name: "Guard", amount: 10, outcomeLabel: "Saved Dexterity 14 vs DC 14" }]
    });
    expect(review.summary).toContain("other figures update individually");
    expect(review.confirmLabel).toBe("Apply D&D, then other figures");
    expect(review.sections.find((section) => section.id === "separate")?.items).toEqual([{
      label: "Guard", value: "10 fire before defenses", detail: "Saved Dexterity 14 vs DC 14"
    }]);
  });

  it("rejects a sheet revision changed after a save even when no concentration checks are needed", async () => {
    const actions = controls();
    const prepared = preview(target(caster, "ended"), target(ally, "ended"));
    prepared.preparation!.actorUpdatedAt = { [caster.id]: "new", [ally.id]: ally.updatedAt };
    actions.prepare.mockResolvedValue(prepared);
    await expect(reviewTemplateConcentration(hit, plan, actions)).rejects.toThrow("changed after the save");
    expect(actions.choose).not.toHaveBeenCalled();
    expect(actions.endConcentration).not.toHaveBeenCalled();
  });

  it("asks for a new check when ending a spell invalidates an earlier recipient's defenses", async () => {
    const actions = controls();
    actions.choose.mockResolvedValueOnce("confirm").mockResolvedValueOnce("alternative").mockResolvedValueOnce("confirm");
    actions.prepare.mockResolvedValueOnce(preview(target(caster, "pending", 5), target(ally, "pending", 21)))
      .mockResolvedValueOnce(preview(target(caster, "changed"), target(ally, "ended")))
      .mockResolvedValueOnce(preview(target(caster, "pending"), target(ally, "ended")))
      .mockResolvedValueOnce(preview(target(caster, "passed"), target(ally, "ended")));
    const result = await reviewTemplateConcentration(hit, plan, actions);
    expect(actions.endConcentration).toHaveBeenCalledExactlyOnceWith(ally, "Failed DC 10 Constitution save after 21 damage", actions.isCurrent);
    expect(result.plan.ended).toEqual([ally.id]);
    expect(result.plan.request.successfulConcentrationSaves).toMatchObject([{ actorId: caster.id, damage: 10 }]);
    expect(actions.choose).toHaveBeenCalledTimes(3);
    for (const [body] of actions.prepare.mock.calls) {
      expect(body.amount).toBe(21);
      expect(body.targetDamages).toEqual(plan.request.targetDamages);
    }
  });

  it("never treats stale, cancelled, unsupported or reordered checks as a successful save", async () => {
    const pending = preview(target(caster, "pending"), target(ally, "pending"));
    for (const outcome of ["changed", "cancel", "unsupported", "reordered", "stale"] as const) {
      const actions = controls();
      actions.prepare.mockResolvedValue(outcome === "unsupported" ? preview(target(caster, "changed"), target(ally, "pending")) :
        outcome === "reordered" ? preview(target(ally, "pending"), target(caster, "pending")) :
        outcome === "stale" ? preview(target({ ...caster, updatedAt: "new" }, "pending"), target(ally, "pending")) : pending);
      actions.choose.mockImplementation(async () => {
        if (outcome === "changed") actions.isCurrent.mockReturnValue(false);
        return outcome === "cancel" ? "cancel" : "alternative";
      });
      await expect(reviewTemplateConcentration(hit, plan, actions)).rejects.toThrow();
      expect(actions.prepare).toHaveBeenCalledOnce();
      expect(actions.endConcentration).not.toHaveBeenCalled();
    }
  });
});
