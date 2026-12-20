import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";

type BuilderScope = { seat?: CampaignMemberInfo; campaignId: string } & (
  { kind: "sheet-builder"; userId: string; canManage: boolean } |
  { kind: "encounter-builder"; systemId: string; canSave: boolean }
);

export function builderDraftKey(scope: BuilderScope) {
  const { seat, campaignId } = scope;
  if (!seat || seat.campaignId !== campaignId || !seat.permissions.includes("campaign.read")) return;
  if (scope.kind === "sheet-builder") {
    if (scope.userId !== seat.userId || !scope.canManage || !seat.permissions.includes("campaign.update")) return;
    return localDraftKeyForSeat(scope.kind, seat);
  }
  if (!scope.systemId || !scope.canSave || !seat.permissions.includes("combat.manage")) return;
  return localDraftKeyForSeat(scope.kind, seat, scope.systemId);
}

// Builder inputs are plain text. Links and local file references stay in the
// editor, along with previews, file-based work and any setup operation.
export function plainBuilderText(text: string, max: number) {
  return text.length <= max && !/(?:\/\/|(?:https?|ftp|file|blob|data|mailto|javascript):|\bwww\.|\]\s*\()/i.test(text);
}
