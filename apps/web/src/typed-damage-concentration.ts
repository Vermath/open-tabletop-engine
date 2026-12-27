import type { Dnd5eSrdConcentrationCheck } from "@open-tabletop/api-contracts";
import type { PreparedTypedDamageResponse } from "./actor-action-review.js";
import type { DamagePlan, DamageSaveOutcome } from "./typed-damage-plan.js";

// Used by the live action review and map templates as well as the damage form.
type Target = PreparedTypedDamageResponse["batch"]["targets"][number];

export function concentrationCheck(target: Target): (Dnd5eSrdConcentrationCheck & { passed: boolean }) | undefined {
  const value = target.preview.details?.concentrationCheck;
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const check = value as Record<string, unknown>;
  if (check.actorId !== target.actorId || typeof check.expectedActorUpdatedAt !== "string" || !check.expectedActorUpdatedAt ||
      typeof check.damage !== "number" || !Number.isSafeInteger(check.damage) || check.damage <= 0 ||
      typeof check.dc !== "number" || !Number.isInteger(check.dc) || check.dc < 10 || check.dc > 30 ||
      typeof check.passed !== "boolean") return;
  return { actorId: target.actorId, expectedActorUpdatedAt: check.expectedActorUpdatedAt, damage: check.damage, dc: check.dc, passed: check.passed };
}

export function reviewConcentration(plan: DamagePlan, target: Target, outcome: DamageSaveOutcome) {
  if (plan.request.formula) throw new Error("The server did not return the rolled total. Check the damage input again.");
  const check = concentrationCheck(target);
  if (outcome === "end") {
    if (target.preview.details?.concentrationCleanup !== "linked-effects") throw new Error("Check which effects need to end.");
  } else if (!check || check.passed) throw new Error("Check the pending Constitution save.");
  const saves = (plan.request.successfulConcentrationSaves ?? []).filter((entry) => entry.actorId !== target.actorId);
  if (check && outcome === "pass") {
    const { passed: _passed, ...success } = check;
    saves.push(success);
  }
  const next: DamagePlan = {
    ...plan, request: { ...plan.request, successfulConcentrationSaves: saves },
    ...(outcome !== "pass" ? { ended: [...(plan.ended ?? []), target.actorId] } : {})
  };
  const reason = outcome === "end" ? "Incapacitation ends concentration"
    : outcome === "fail" && check ? "Failed DC " + check.dc + " Constitution save after " + check.damage + " damage" : undefined;
  return { next, reason };
}
