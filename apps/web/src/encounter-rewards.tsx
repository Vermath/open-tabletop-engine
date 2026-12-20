import type { Combat } from "@open-tabletop/core";
import { Trophy } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import type { CampaignMemberInfo } from "./api.js";
import { rewardDraftKey } from "./encounter-split.js";

const Dialog = lazy(() => import("./encounter-reward-dialog.js"));

export interface RewardControls {
  rewardSeat?: CampaignMemberInfo;
  onShowRewardActor?(actorId: string): void;
  onRefresh(): Promise<void>;
}

export function EncounterRewards({ combat, controls }: { combat: Combat; controls: RewardControls }) {
  const [open, setOpen] = useState(false);
  const { rewardSeat: seat, onShowRewardActor, onRefresh } = controls;
  const draftKey = rewardDraftKey(seat, combat.id);
  if (!seat || !draftKey || combat.campaignId !== seat.campaignId) return null;
  const settled = combat.rewards?.some((row) => row.settlement);
  return <>
    {settled ? <span className="status-pill">Rewards distributed</span> :
      <button type="button" className="ghost-button small encounter-start" onClick={() => setOpen(true)}>
        <Trophy size={15} aria-hidden="true" />Encounter rewards
      </button>}
    {open && <Suspense fallback={<p role="status">Opening rewards…</p>}>
      <Dialog key={draftKey} combat={combat} userId={seat.userId} draftKey={draftKey} onClose={() => setOpen(false)}
        onShow={onShowRewardActor} onRefresh={onRefresh} />
    </Suspense>}
  </>;
}
