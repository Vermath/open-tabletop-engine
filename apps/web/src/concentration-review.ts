import type { Dnd5eSrdConcentrationEndResult } from "@open-tabletop/api-contracts";
import type { Actor } from "@open-tabletop/core";
import { actorConcentrationLabel } from "./actor-sheet-data.js";
import type { ConsequenceReviewRequest, ConsequenceReviewSection } from "./consequence-review.js";
import { recordValue, stringValue, titleCaseLabel } from "./sheet-format.js";

export type EndConcentration = (actor: Actor, reason?: string, isCurrent?: () => boolean) => Promise<boolean>;

/** Only show changes authorized by the server. Resolve labels from the current seat. */
export function concentrationEndReview(
  actor: Actor,
  review: NonNullable<Dnd5eSrdConcentrationEndResult["review"]>,
  actors: readonly Actor[]
): ConsequenceReviewRequest {
  const label = actorConcentrationLabel(actor) ?? "Ongoing spell";
  const names = new Map(actors.map((entry) => [entry.id, entry.name]));
  const sections: ConsequenceReviewSection[] = [{
    id: "concentration",
    label: "Character changes",
    items: review.changes.map((change) => {
      const update = review.actorUpdates.find((update) => update.actorId === change.actorId);
      const effects = recordValue(update?.before.rulesEngine).activeEffects;
      const removed = change.removedEffectIds.map((id) => {
        const effect = Array.isArray(effects) ? effects.map(recordValue).find((entry) => entry.id === id) : undefined;
        return stringValue(effect?.label) ?? stringValue(effect?.name) ?? "Active effect";
      });
      const conditions = change.removedConditionIds.map(titleCaseLabel);
      const extra = change.reason === "ended" ? removed.filter((name) => name !== label) : removed;
      return {
        label: change.actorId === actor.id ? actor.name : names.get(change.actorId) ?? "Linked character",
        value: change.reason === "ended" ? "End concentration on " + label : "Clear linked effects",
        detail: [
          ...(extra.length ? ["Remove " + extra.join(", ")] : []),
          ...(conditions.length ? ["Clear " + conditions.join(", ")] : []),
        ].join(" · "),
      };
    })
  }];
  const tracker = review.combatUpdates.flatMap(({ before, after }) => before.combatants.flatMap((combatant) => {
    const next = after.combatants.find((entry) => entry.id === combatant.id);
    if (!next) return [];
    const removed = combatant.conditions?.filter((item) => !next.conditions?.includes(item));
    return removed?.length ? [{ label: combatant.name, value: "Clear " + removed.join(", ") }] : [];
  }));
  if (tracker.length) sections.push({ id: "combat", label: "Combat tracker", items: tracker });
  return {
    title: "End concentration for " + actor.name + "?",
    summary: review.reason === "voluntary"
      ? "This ends the spell and removes its linked effects now."
      : review.reason + ". Confirmation ends the spell now. Damage still needs your separate review.",
    source: "D&D SRD · Concentration",
    sections, confirmLabel: "End concentration",
  };
}
