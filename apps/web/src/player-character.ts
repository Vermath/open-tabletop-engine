import type { CharacterClaimOption, PlayerCharacterCreation } from "@open-tabletop/api-contracts";
import type { Campaign } from "@open-tabletop/core";
import { useEffect, useState } from "react";
import { apiGet, type CampaignMemberInfo, type Snapshot } from "./api.js";
import { characterDraftKey } from "./character-draft-store.js";

export interface PlayerCreator {
  key: string;
  binding: PlayerCharacterCreation;
  startingLevel: number;
  positions: boolean;
}

export function playerCreator(
  campaign: Campaign | undefined, userId: string, seat: CampaignMemberInfo | undefined,
  systemId: string | undefined, actors: Snapshot["actors"],
): PlayerCreator | undefined {
  const policy = campaign?.characterReviewPolicy;
  const key = characterDraftKey(seat, false, true);
  if (!key || !seat || !campaign || campaign.id !== seat.campaignId || userId !== seat.userId ||
      systemId !== "dnd-5e-srd" || systemId !== campaign.defaultSystemId || policy?.mode !== "optional" || !policy.playerCreation ||
      actors.some(a => a.campaignId === campaign.id && a.type === "character" && a.ownerUserId === userId)) return;
  const { startingLevel, useOfferedPositions: positions } = policy.playerCreation;
  if (positions && (!seat.permissions.includes("scene.read") || !seat.permissions.includes("token.read"))) return;
  return {
    key, startingLevel, positions,
    binding: { memberId: seat.id, memberUpdatedAt: seat.updatedAt, policyUpdatedAt: policy.updatedAt },
  };
}

/** Re-read offers after another player takes one. Never select a different
 * position on a player's behalf when the original choice disappears. */
export function useStartingPositions(campaignId: string, actors: Snapshot["actors"], creator?: PlayerCreator) {
  const [result, setResult] = useState<{ scope: string; positions?: CharacterClaimOption[]; failed?: boolean }>();
  const scope = creator?.positions ? JSON.stringify([campaignId, creator.key, actors.map(a => [a.id, a.updatedAt])]) : undefined;
  useEffect(() => {
    if (!scope) return;
    const controller = new AbortController();
    apiGet<CharacterClaimOption[]>("/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/character-claims", { signal: controller.signal })
      .then(positions => { if (!controller.signal.aborted) setResult({ scope, positions: positions.filter(p => p.offered) }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ scope, failed: true }); });
    return () => controller.abort();
  }, [campaignId, scope]);
  return scope && result?.scope === scope ? result : undefined;
}
