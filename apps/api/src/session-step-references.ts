import type { CampaignSessionStep } from "@open-tabletop/core";

const targets = { scene: "scenes", encounter: "encounters", handout: "handouts" } as const;
type Target = typeof targets[keyof typeof targets] | "actors";

/** Soft links. Deleted material leaves the GM's written instructions intact. */
export function sessionStepReferences(steps?: CampaignSessionStep[]) {
  const references: Array<{ collection: Target; id: string; stepId: string }> = [];
  for (const step of steps ?? []) {
    if ("targetId" in step && step.targetId) {
      references.push({ collection: targets[step.kind], id: step.targetId, stepId: step.id });
    } else if (step.kind === "roll") {
      for (const row of step.recipients ?? []) references.push({ collection: "actors", id: row.actorId, stepId: step.id });
    }
  }
  return references;
}
