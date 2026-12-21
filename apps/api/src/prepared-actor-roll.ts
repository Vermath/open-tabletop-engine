import { isStringRecord, isRecord } from "./route-input.js";
import { matchesCampaignRevisions } from "./resource-revision.js";
import type { DndWeaponTargetingInput } from "@open-tabletop/api-contracts";
import type { Combat, DiceRoll, DiceRollFairness, DndControlledCreatureCreatePrefill, EngineState } from "@open-tabletop/core";
import type { rollFormula } from "@open-tabletop/dice-engine";
import type { RulesActionResolutionResult, RulesSaveOutcome, Dnd5eSrdWeaponMasteryUse } from "@open-tabletop/system-sdk";
import { verifyDiceRollRecord as verifyFairDiceRollRecord } from "./fair-dice.js";

export interface SystemActorRollBody {
  [key: string]: unknown;
  rollId?: string;
  ability?: string;
  visibility?: "public" | "gm_only" | "whisper";
  consumeResources?: boolean;
  applyEffect?: boolean;
  targetActorId?: string;
  spellSlotLevel?: number;
  resourceAmount?: number;
  useFreeResource?: boolean;
  ritualCast?: boolean;
  usePactSlot?: boolean;
  targetActorIds?: string[];
  effectChoice?: string;
  saveOutcomes?: Record<string, RulesSaveOutcome>;
  weaponMastery?: Dnd5eSrdWeaponMasteryUse;
  weaponTargeting?: DndWeaponTargetingInput;
  reactionUse?: boolean;
  sneakAttackEligible?: boolean;
  lightExtraAttack?: boolean;
  strike?: boolean;
  savageAttacker?: boolean;
  tacticalMindCheck?: { failedCheckRollId: string; dc: number };
  rechargeCheck?: number;
  commit?: boolean;
  preview?: boolean;
  prepare?: boolean;
  preparedPreviewKey?: string;
  continuationId?: string;
  expectedUpdatedAt?: string;
  controlledCreature?: {
    sceneId?: string;
    token?: DndControlledCreatureCreatePrefill["token"];
  };
}

export interface FairActionRollResult {
  resolutionRoll: RulesActionResolutionResult["rolls"][number];
  rolled: ReturnType<typeof rollFormula>;
  fairness: DiceRollFairness;
}

function isFairActionRollResult(value: unknown): value is FairActionRollResult {
  if (!isRecord(value) || !isRecord(value.resolutionRoll) || !isRecord(value.rolled) || !isRecord(value.fairness)) return false;
  if (
    typeof value.resolutionRoll.formula !== "string" ||
    !Array.isArray(value.rolled.terms) ||
    typeof value.rolled.total !== "number" ||
    !Number.isFinite(value.rolled.total)
  )
    return false;
  return verifyFairDiceRollRecord({
    id: "prepared-action-roll",
    formula: value.resolutionRoll.formula,
    terms: value.rolled.terms as DiceRoll["terms"],
    total: value.rolled.total,
    fairness: value.fairness as unknown as DiceRollFairness,
  }).verified;
}

export interface VerifiedActorRoll {
  request: SystemActorRollBody;
  preparedAt: string;
  actorUpdatedAt: Record<string, string>;
  itemUpdatedAt: Record<string, string>;
  combatUpdatedAt?: string;
  rolledResults: FairActionRollResult[];
  resolutionHash: string;
}

type RollRevisions = Pick<VerifiedActorRoll, "actorUpdatedAt" | "itemUpdatedAt" | "combatUpdatedAt">;
type RollStep = Pick<FairActionRollResult["resolutionRoll"], "formula" | "targetActorId"> & { rollId?: string };

export function reviewedRollConflict(
  state: Pick<EngineState, "actors" | "items">,
  campaignId: string,
  review: RollRevisions,
  activeCombat?: Pick<Combat, "updatedAt">,
): string | undefined {
  if (!matchesCampaignRevisions(state.actors, campaignId, review.actorUpdatedAt)) {
    return "An actor changed after the D&D action was reviewed; review the action again";
  }
  if (!matchesCampaignRevisions(state.items, campaignId, review.itemUpdatedAt)) {
    return "An item changed after the D&D action was reviewed; review the action again";
  }
  if (review.combatUpdatedAt !== undefined && activeCombat?.updatedAt !== review.combatUpdatedAt) {
    return "Combat changed after the D&D action was reviewed; review the action again";
  }
  return undefined;
}

/** Reviewed dice are positional. Reuse them only for the same formulas and targets, in order. */
export function sameReviewedRolls(review: readonly { resolutionRoll: RollStep }[], rolls: readonly RollStep[]): boolean {
  if (review.length !== rolls.length) return false;
  return review.every(({ resolutionRoll }, index) => {
    const current = rolls[index]!;
    return current.formula === resolutionRoll.formula && current.targetActorId === resolutionRoll.targetActorId && current.rollId === resolutionRoll.rollId;
  });
}

type RollOrigin = {
  actorId: string;
  preparedPreviewKey: string;
} & ({ kind: "roll"; expectedUpdatedAt: unknown } | { kind: "controlled-creature" });

/** The roll command and the controlled-creature handoff consume the same verified results. */
export function verifyPreparedActorRoll(
  preparation: Record<string, unknown>,
  expected: RollOrigin,
): { value: VerifiedActorRoll } | { error: string } {
  const invalid = { error: "Prepared D&D action is invalid; review the action again" };
  if (
    preparation.preparedPreviewKey !== expected.preparedPreviewKey ||
    preparation.sourceActorId !== expected.actorId ||
    typeof preparation.preparedAt !== "string" ||
    !isRecord(preparation.request) ||
    !isRecord(preparation.revisions) ||
    !isStringRecord(preparation.revisions.actorUpdatedAt) ||
    !isStringRecord(preparation.revisions.itemUpdatedAt) ||
    (preparation.revisions.combatUpdatedAt !== undefined && typeof preparation.revisions.combatUpdatedAt !== "string") ||
    !Array.isArray(preparation.rolledResults) ||
    typeof preparation.resolutionHash !== "string"
  )
    return invalid;
  if (
    expected.kind === "roll" &&
    (typeof expected.expectedUpdatedAt !== "string" || expected.expectedUpdatedAt !== preparation.revisions.actorUpdatedAt[expected.actorId])
  ) {
    return { error: "The commit actor revision does not match the reviewed D&D action" };
  }
  if (!preparation.rolledResults.every(isFairActionRollResult)) {
    return expected.kind === "roll" ? { error: "Prepared D&D action predates verifiable rolls; review the action again" } : invalid;
  }
  return {
    value: {
      request: structuredClone(preparation.request) as SystemActorRollBody,
      preparedAt: preparation.preparedAt,
      actorUpdatedAt: structuredClone(preparation.revisions.actorUpdatedAt),
      itemUpdatedAt: structuredClone(preparation.revisions.itemUpdatedAt),
      ...(typeof preparation.revisions.combatUpdatedAt === "string" ? { combatUpdatedAt: preparation.revisions.combatUpdatedAt } : {}),
      rolledResults: structuredClone(preparation.rolledResults),
      resolutionHash: preparation.resolutionHash,
    },
  };
}
