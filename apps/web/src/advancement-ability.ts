import { dnd5eAbilities } from "@open-tabletop/api-contracts/domain-types";
import type { ProgressionFeat } from "@open-tabletop/api-contracts/character-progression";
import { formatNumber, numericValue, titleCaseLabel } from "./sheet-format.js";

export interface AdvancementAbilityAllocationStatus {
  allowedAbilities: string[];
  abilityPoints: number;
  pointsSpent: number;
  maximumScore: number;
  complete: boolean;
  error?: string;
}

export function abilityAllocationStatus(
  attributes: Record<string, unknown>,
  feat: Pick<ProgressionFeat, "name" | "abilityPoints" | "abilityChoices" | "maximumScore">,
  allocations: Record<string, number>,
): AdvancementAbilityAllocationStatus {
  const abilityPoints = Math.max(0, Math.floor(numericValue(feat.abilityPoints, 0)));
  const maximumScore = Math.max(1, Math.floor(numericValue(feat.maximumScore, 20)));
  const allowedAbilities = feat.abilityChoices.length > 0 ? [...feat.abilityChoices] : [...dnd5eAbilities];
  let pointsSpent = 0;
  let allocationError: string | undefined;

  for (const [ability, amount] of Object.entries(allocations)) {
    if (!Number.isInteger(amount) || amount <= 0) {
      allocationError = `${titleCaseLabel(ability)} must use positive whole points.`;
      break;
    }
    if (!allowedAbilities.includes(ability)) {
      allocationError = `${feat.name} cannot increase ${titleCaseLabel(ability)}.`;
      break;
    }
    pointsSpent += amount;
    const currentScore = numericValue(attributes[ability], 10);
    if (currentScore + amount > maximumScore) {
      allocationError = `${titleCaseLabel(ability)} cannot exceed ${formatNumber(maximumScore)} with ${feat.name}.`;
      break;
    }
  }

  if (!allocationError && pointsSpent > abilityPoints) {
    allocationError = `${feat.name} grants only ${formatNumber(abilityPoints)} ability point${abilityPoints === 1 ? "" : "s"}.`;
  }
  if (!allocationError && pointsSpent < abilityPoints) {
    const remaining = abilityPoints - pointsSpent;
    allocationError = `Allocate ${formatNumber(remaining)} more ability point${remaining === 1 ? "" : "s"}.`;
  }

  return {
    allowedAbilities,
    abilityPoints,
    pointsSpent,
    maximumScore,
    complete: !allocationError && pointsSpent === abilityPoints,
    ...(allocationError ? { error: allocationError } : {})
  };
}
