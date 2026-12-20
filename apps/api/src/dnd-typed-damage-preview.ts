import type { Dnd5eSrdTypedDamageInput } from "@open-tabletop/api-contracts";
import type { Actor, Combat, EngineState, Item } from "@open-tabletop/core";
import { endDnd5eSrdConcentration, previewDnd5eSrdRules, type Dnd5eSrdEffectLifecycleResult } from "@open-tabletop/system-sdk";
import { dndControlledCreatureEntries } from "./dnd-controlled-creatures.js";
import { isRecord } from "./route-input.js";

export type TypedDamageRequest = Dnd5eSrdTypedDamageInput;

export function typedDamageBodyError(body: Record<string, unknown>): string | undefined {
  if (body.criticalHit !== undefined && typeof body.criticalHit !== "boolean") return "Typed damage criticalHit must be true or false";
  if (body.amount !== undefined && (typeof body.amount !== "number" || !Number.isFinite(body.amount))) return "Typed damage amount must be a finite number";
  if (body.formula !== undefined && typeof body.formula !== "string") return "Typed damage formula must be a string";
  if (body.components !== undefined) {
    if (body.damageType !== undefined || body.amount !== undefined || body.formula !== undefined || body.targetDamages !== undefined) return "Provide typed components separately from a single damage type, amount, formula or target amounts";
    if (!Array.isArray(body.components) || body.components.length === 0 || body.components.length > 50) return "Typed damage supports 1 to 50 components";
    for (const component of body.components) {
      if (!isRecord(component) || typeof component.amount !== "number" || !Number.isSafeInteger(component.amount) || component.amount < 0 ||
          typeof component.damageType !== "string" || !component.damageType.trim() || component.damageType.length > 80) {
        return "Every damage component requires a non-negative whole amount and a damage type of 1 to 80 characters";
      }
    }
  } else if (typeof body.damageType !== "string" && (!Array.isArray(body.damageType) || body.damageType.some((value) => typeof value !== "string"))) return "Typed damage damageType must be a string or an array of strings";
  if (body.items !== undefined) return "Typed damage items are resolved from the stored actor and cannot be supplied by the client";
  if (body.targetActorIds !== undefined && (!Array.isArray(body.targetActorIds) || body.targetActorIds.some((value) => typeof value !== "string" || !value.trim()))) return "Typed damage targetActorIds must contain non-empty actor IDs";
  if (Array.isArray(body.targetActorIds) && body.targetActorIds.length > 50) return "Typed damage supports at most 50 targets";
  if (body.targetDamages !== undefined && !Array.isArray(body.targetDamages)) return "Typed damage targetDamages must be an array";
  if (Array.isArray(body.targetDamages)) {
    if (body.targetDamages.length > 50) return "Typed damage supports at most 50 target damage entries";
    const targetDamageIds = new Set<string>();
    for (const entry of body.targetDamages) {
      if (!isRecord(entry) || typeof entry.actorId !== "string" || !entry.actorId.trim()) return "Each typed damage target entry requires an actorId";
      if (targetDamageIds.has(entry.actorId.trim())) return "Typed damage targetDamages actor IDs must be unique";
      targetDamageIds.add(entry.actorId.trim());
      if (typeof entry.amount !== "number" || !Number.isFinite(entry.amount) || entry.amount < 0) return "Each typed damage target amount must be a finite non-negative number";
      if (entry.damageType !== undefined && typeof entry.damageType !== "string" && (!Array.isArray(entry.damageType) || entry.damageType.some((value) => typeof value !== "string"))) return "Each typed damage target damageType must be a string or an array of strings";
    }
  }
  if (body.successfulConcentrationSave !== undefined) return "Use successfulConcentrationSaves to record one outcome per actor";
  if (body.successfulConcentrationSaves !== undefined) {
    const saves = body.successfulConcentrationSaves;
    if (!Array.isArray(saves) || saves.length > 50) return "Typed damage supports at most 50 concentration saves";
    const seen = new Set<string>();
    for (const save of saves) {
      if (!isRecord(save) || typeof save.actorId !== "string" || !save.actorId.trim() ||
          typeof save.expectedActorUpdatedAt !== "string" || !save.expectedActorUpdatedAt.trim() ||
          typeof save.damage !== "number" || !Number.isSafeInteger(save.damage) || save.damage <= 0 ||
          typeof save.dc !== "number" || !Number.isInteger(save.dc) || save.dc < 10 || save.dc > 30) {
        return "Every successful concentration save needs the recipient, revision, post-defense damage and DC";
      }
      if (seen.has(save.actorId)) return "Each recipient may report only one concentration save per hit";
      seen.add(save.actorId);
    }
  }
  return undefined;
}

export function isTypedDamageRequest(body: unknown): body is TypedDamageRequest {
  return isRecord(body) && body.operation === "typed-damage" && !typedDamageBodyError(body);
}

type SyncCombat = (combat: Combat, lifecycle: Dnd5eSrdEffectLifecycleResult) => boolean;

function hasConcentration(data: Actor["data"]) {
  return isRecord(data.rulesEngine) && isRecord(data.rulesEngine.concentration) && Object.keys(data.rulesEngine.concentration).length > 0;
}

/** A KO may drop concentration directly only if there is no other cleanup to review. */
function concentrationCleanup(state: EngineState, actor: Actor, syncCombat: SyncCombat) {
  if (dndControlledCreatureEntries(state, actor.campaignId).some(({ record }) =>
    record.status === "active" && record.concentration?.sourceActorId === actor.id
  )) return "controlled-creatures";
  const actors = state.actors.filter((candidate) => candidate.campaignId === actor.campaignId && candidate.systemId === actor.systemId);
  const lifecycle = endDnd5eSrdConcentration(actors, actor.id);
  if (lifecycle.actorUpdates.some((entry) => entry.actorId !== actor.id) ||
      lifecycle.changes.some((entry) => entry.removedConditionIds.length > 0) ||
      state.combats.some((combat) => combat.active && combat.campaignId === actor.campaignId && syncCombat(structuredClone(combat), lifecycle))) {
    return "linked-effects";
  }
  return undefined;
}

/** Share target resolution and linked-effect checks between every preview and the durable commit. */
export function previewTypedDamageTarget(
  state: EngineState,
  actor: Actor,
  items: Item[],
  body: TypedDamageRequest,
  syncCombat: SyncCombat
) {
  const { targetActorIds: _targets, targetDamages, successfulConcentrationSaves, ...hit } = body;
  const ruling = targetDamages?.find((entry) => entry.actorId === actor.id);
  const successfulConcentrationSave = successfulConcentrationSaves?.find((entry) => entry.actorId === actor.id);
  const preview = previewDnd5eSrdRules({
    ...hit, actor, items, successfulConcentrationSave,
    ...(ruling ? { amount: ruling.amount, damageType: ruling.damageType ?? hit.damageType } : {})
  });
  if (preview.proposedData && hasConcentration(actor.data) && !hasConcentration(preview.proposedData)) {
    const cleanup = concentrationCleanup(state, actor, syncCombat);
    if (cleanup) {
      preview.status = "blocked";
      preview.details = { ...preview.details, concentrationCleanup: cleanup };
      preview.blockers.push({
        path: "/rulesEngine/concentration",
        code: "rules.concentration_cleanup_required",
        message: cleanup === "controlled-creatures"
          ? "End concentration through Controlled creatures to remove linked tokens before applying this hit."
          : "Review concentration and linked effects before applying this hit."
      });
    }
  }
  return { actor, preview };
}
