import { templateTargets, type Actor, type DiceRoll, type SceneAnnotation, type Token } from "@open-tabletop/core";
import type { Snapshot } from "../api.js";
import type { PreparedTypedDamageResponse } from "../actor-action-review.js";
import type { EndConcentration } from "../concentration-review.js";
import type { useConsequenceReview } from "../consequence-review.js";
import { concentrationCheck, reviewConcentration } from "../typed-damage-concentration.js";
import type { DamagePlan } from "../typed-damage-plan.js";

export interface TemplateSave {
  damage: number;
  outcomeLabel: string;
}

/** Private, in-memory context from a single click on the area review. */
export interface TemplateHit {
  annotation: SceneAnnotation;
  tokens: readonly Token[];
  targets: readonly Actor[];
  roll: Pick<DiceRoll, "formula" | "total">;
  label: string;
  saves?: ReadonlyMap<string, TemplateSave>;
  separate?: readonly { name: string; amount: number; outcomeLabel?: string }[];
}

/** Recheck the placement and all selected pieces, including links to shared sheets. */
export function templateHitCurrent(hit: Pick<TemplateHit, "annotation" | "tokens" | "targets">, sceneId: string, snapshot: Pick<Snapshot, "scenes" | "tokens" | "actors">) {
  if (sceneId !== hit.annotation.sceneId) return false;
  const scene = snapshot.scenes.find((entry) => entry.id === sceneId);
  const area = scene?.annotations.find((entry) => entry.id === hit.annotation.id);
  if (!scene || !area || area.updatedAt !== hit.annotation.updatedAt) return false;
  if (area.expiresAt && Date.parse(area.expiresAt) <= Date.now()) return false;
  const current = templateTargets(scene, area, snapshot.tokens);
  const saved = new Set(area.affectedTokenIds);
  if (current.length !== saved.size || current.some((token) => !saved.has(token.id))) return false;
  const selected = new Set(hit.annotation.affectedTokenIds);
  if (selected.size !== hit.tokens.length) return false;
  const byId = new Map(current.map((token) => [token.id, token]));
  if (hit.tokens.some((token) => {
    const live = byId.get(token.id);
    return !selected.has(token.id) || !live || live.actorId !== token.actorId || live.updatedAt !== token.updatedAt;
  })) return false;
  return hit.targets.every((actor) => snapshot.actors.some((entry) =>
    entry.id === actor.id && entry.campaignId === actor.campaignId && !("redacted" in entry && entry.redacted === true)));
}

export function assertTemplateCurrent(isCurrent: () => boolean) {
  if (!isCurrent()) throw new Error("The scene or affected figures changed. Refresh the template and check the targets.");
}

interface SaveReview {
  prepare(request: DamagePlan["request"]): Promise<PreparedTypedDamageResponse>;
  choose: ReturnType<typeof useConsequenceReview>["choose"];
  currentActor(actorId: string): Actor | undefined;
  endConcentration: EndConcentration;
  isCurrent(): boolean;
}

/** Only the initial caller rolls. Further previews use the same hit and each
 * recipient's original save, even when a linked spell must end first. */
export async function reviewTemplateConcentration(hit: TemplateHit, initialPlan: DamagePlan, actions: SaveReview) {
  const { isCurrent } = actions;
  const ids = [initialPlan.actorId, ...(initialPlan.request.targetActorIds ?? [])];
  let plan = initialPlan;
  for (let round = 0; round <= ids.length * 3; round++) {
    assertTemplateCurrent(isCurrent);
    const prepared = await actions.prepare(plan.request);
    assertTemplateCurrent(isCurrent);
    // A saved roll belongs to that sheet revision. Ending a spell is the one
    // reviewed change that intentionally carries it forward to a new preview.
    if (hit.saves && !plan.ended?.length && hit.targets.some((actor) => {
      const revision = prepared.preparation?.actorUpdatedAt[actor.id];
      return actions.currentActor(actor.id)?.updatedAt !== actor.updatedAt || (revision && revision !== actor.updatedAt);
    })) throw new Error("A character changed after the save. Check the template and resolve saves again.");
    const { targets } = prepared.batch;
    if (targets.length !== ids.length || targets.some((target, index) => target.actorId !== ids[index])) {
      throw new Error("The reviewed characters changed. Check the template targets.");
    }
    if (prepared.status === "ready" && prepared.preparation) return { prepared, preparation: prepared.preparation, plan };
    const pending = targets.filter((target) => target.preview.blockers?.length);
    // An explicitly ended spell may have changed an earlier recipient's defenses.
    // Discard invalidated outcomes and ask again using the original damage roll.
    const prior = plan.request.successfulConcentrationSaves;
    if (plan.ended?.length && prior?.length) {
      const stale = new Set(pending.filter(({ preview }) => preview.blockers?.some(({ code }) =>
        code === "rules.concentration_check_changed")).map(({ actorId }) => actorId));
      const retained = prior.filter(({ actorId }) => !stale.has(actorId));
      if (retained.length < prior.length) {
        plan = { ...plan, request: { ...plan.request, successfulConcentrationSaves: retained } };
        continue;
      }
    }
    const unsupported = pending.find(({ preview }) => preview.blockers?.some(({ code }) =>
      code !== "rules.save_required" && code !== "rules.concentration_cleanup_required"));
    const unavailable = unsupported ?? pending.find((target) =>
      target.preview.details?.concentrationCleanup !== "linked-effects" && concentrationCheck(target)?.passed !== false);
    if (!pending.length || unavailable) {
      throw new Error(unavailable?.preview.blockers?.[0]?.message ?? prepared.blockers[0]?.message ?? "Template damage is not ready to apply.");
    }
    for (const target of pending) {
      assertTemplateCurrent(isCurrent);
      const check = concentrationCheck(target);
      const actor = actions.currentActor(target.actorId);
      if (!actor || (check && check.expectedActorUpdatedAt !== actor.updatedAt)) {
        throw new Error("A character changed. Check the template and damage again.");
      }
      const original = hit.saves?.get(actor.id);
      const decision = check ? await actions.choose({
        title: "Concentration for " + target.actorName,
        summary: "Roll a DC " + check.dc + " Constitution save at the table.",
        notice: "HP stays unchanged until the final damage review. A failed save opens a separate review to end the spell.",
        source: "D&D SRD · Concentration",
        sections: [{ id: "hit", label: hit.label, items: [
          { label: "Damage roll", value: hit.roll.formula + " = " + hit.roll.total },
          ...(original ? [{ label: "Template save", value: original.outcomeLabel }] : []),
          { label: "After defenses", value: check.damage + " damage", detail: "Before temporary HP" }
        ] }],
        isCurrent, cancelLabel: "Cancel damage", confirmLabel: "Record success",
      }, "Review failed save") : "alternative";
      assertTemplateCurrent(isCurrent);
      if (decision === "cancel") throw new Error("Template damage cancelled.");
      const { next, reason } = reviewConcentration(plan, target, !check ? "end" : decision === "confirm" ? "pass" : "fail");
      plan = next;
      if (reason) {
        if (!await actions.endConcentration(actor, reason, isCurrent)) throw new Error("Template damage cancelled. HP is unchanged.");
        // A spell may alter defenses on later characters. Get current checks before asking.
        break;
      }
    }
  }
  throw new Error("Concentration changed during review. Check the affected characters again.");
}
