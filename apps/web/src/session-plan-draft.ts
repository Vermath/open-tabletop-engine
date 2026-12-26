import { validRunSteps } from "@open-tabletop/api-contracts";
import { useEffect, useMemo, useState } from "react";
import type { CampaignMemberInfo, CampaignSessionInfo } from "./api.js";
import type { SessionDraft } from "./session-desk-panel.js";
import { localDraftKeyForSeat } from "./table-seat.js";
import { createDeviceDraft, useDraftEditor } from "./use-device-draft.js";

export interface DeviceSessionPlan {
  draft: SessionDraft;
  timeZone: string;
  requestKey: string;
}

function boundedIds(ids: unknown): ids is string[] {
  return Array.isArray(ids) && ids.length <= 100 && ids.every((value) =>
    typeof value === "string" && !!value.trim() && value.length <= 256);
}

export function validSessionPlan(value: unknown, session?: CampaignSessionInfo): value is DeviceSessionPlan {
  if (!value || typeof value !== "object") return false;
  const { draft, timeZone, requestKey } = value as DeviceSessionPlan;
  return typeof timeZone === "string" && timeZone.length <= 100
    && typeof requestKey === "string" && /^[a-f0-9-]{36}$/.test(requestKey)
    && !!draft && typeof draft === "object" && draft.id === session?.id
    && (session ? typeof draft.expectedUpdatedAt === "string" && Number.isFinite(Date.parse(draft.expectedUpdatedAt))
      : draft.expectedUpdatedAt === undefined)
    && typeof draft.title === "string" && draft.title.length <= 160
    && typeof draft.agenda === "string" && draft.agenda.length <= 20_000
    && (draft.runSteps === undefined || validRunSteps(draft.runSteps, { draft: true }))
    && typeof draft.notes === "string" && draft.notes.length <= 20_000
    && typeof draft.scheduledFor === "string" && draft.scheduledFor.length <= 32
    && (draft.savedTime === undefined || typeof draft.savedTime === "string" && Number.isFinite(Date.parse(draft.savedTime)))
    && boundedIds(draft.sceneIds) && boundedIds(draft.encounterIds);
}

function openPlan(key?: string, session?: CampaignSessionInfo) {
  return createDeviceDraft<DeviceSessionPlan | undefined>(key, undefined, (value): value is DeviceSessionPlan => validSessionPlan(value, session));
}

export type LivePlan = ReturnType<typeof openPlan>;

/** Keep the live plan with the seat while the editor, banner and runner trade
 * places. This also retains edits when the browser cannot store a copy. */
export function useLivePlan(seat: CampaignMemberInfo | undefined, session: CampaignSessionInfo | undefined, epoch: number) {
  const key = session?.status === "live" && seat?.campaignId === session.campaignId && seat.permissions.includes("campaign.update")
    ? localDraftKeyForSeat("session-plan", seat, session.id) : undefined;
  const [version, reload] = useState(0);
  // A server revision changes the baseline, never the identity of the draft.
  const plan = useMemo(() => key ? openPlan(key, session) : undefined, [key, epoch, version]);
  useEffect(() => {
    if (!plan) return;
    const sync = (event: StorageEvent) => {
      if (event.key !== null && event.key !== plan.key) return;
      const { status } = plan.snapshot();
      // Never replace this tab's own edits, including a failed device write.
      if (status === "idle" || status === "restored") reload((value) => value + 1);
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [plan]);
  return plan;
}

export function usePlanEditor(key?: string, session?: CampaignSessionInfo, live?: LivePlan) {
  const shared = key && live?.key === key ? live : undefined;
  const [bound, bind] = useState(() => shared ?? openPlan(key, session));
  const current = shared ?? (bound.key === key ? bound : openPlan(key, session));
  if (current !== bound) bind(current);
  return useDraftEditor(current);
}
