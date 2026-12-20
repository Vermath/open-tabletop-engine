import type { Combat, CombatLegendaryActionPrompt, Dnd5eSrdLegendaryActionSpendRequest, Dnd5eSrdLegendaryActionSpendResult, Dnd5eSrdLegendaryActionUse } from "@open-tabletop/core";
import { apiPost, type Snapshot } from "./api.js";
import { formatNumber } from "./sheet-format.js";
import { newMutationAttemptKey } from "./shared-mutation.js";

export type LegendaryChoices = Pick<Dnd5eSrdLegendaryActionSpendRequest, "inLair" | "strike">;
export type SpendLegendary = (
  combat: Combat, prompt: CombatLegendaryActionPrompt, optionName: string, cost: number, choices?: LegendaryChoices
) => Promise<Dnd5eSrdLegendaryActionUse | void>;

export interface LegendaryActionSpendInput {
  snapshot: Pick<Snapshot, "actors" | "combats">;
  combat: Combat;
  prompt: CombatLegendaryActionPrompt;
  optionName: string;
  cost: number;
  choices?: LegendaryChoices;
  isCurrent(): boolean;
  onApplied(result: Dnd5eSrdLegendaryActionSpendResult, status: string): void;
  onError(error: unknown): void;
}

export async function recordLegendaryActionSpend(input: LegendaryActionSpendInput): Promise<Dnd5eSrdLegendaryActionUse | void> {
  const latestCombat = input.snapshot.combats.find((candidate) => candidate.id === input.combat.id && candidate.active);
  const latestPrompt = input.prompt.atTurnEnd ? latestCombat?.turnPresentation?.legendaryAction
    : latestCombat?.legendaryActionPrompts?.find((candidate) => candidate.id === input.prompt.id);
  const latestActor = input.snapshot.actors.find((candidate) => candidate.id === input.prompt.actorId);
  if (!input.isCurrent()) return;
  if (!latestCombat || latestCombat.updatedAt !== input.combat.updatedAt || !latestPrompt ||
      latestPrompt.id !== input.prompt.id || latestPrompt.spentOption || !latestActor ||
      latestActor.campaignId !== latestCombat.campaignId || !latestPrompt.options.includes(input.optionName)) {
    throw new Error("This legendary-action opportunity changed. Review combat and try again.");
  }
  try {
    const result = await apiPost<Dnd5eSrdLegendaryActionSpendResult>(
      `/api/v1/combats/${latestCombat.id}/legendary-actions/${latestActor.id}/spend`,
      { ...input.choices, promptId: latestPrompt.id, optionName: input.optionName, cost: input.cost, expectedActorUpdatedAt: latestActor.updatedAt, expectedCombatUpdatedAt: latestCombat.updatedAt },
      { idempotencyKey: newMutationAttemptKey("legendary-action") }
    );
    if (!input.isCurrent()) return;
    input.onApplied(result, `${result.use.optionName} recorded for ${latestPrompt.actorName}; ${formatNumber(result.use.remainingUses)}/${formatNumber(result.use.maximumUses)} legendary actions remain`);
    return result.use;
  } catch (error) {
    if (input.isCurrent()) input.onError(error);
    throw error;
  }
}
