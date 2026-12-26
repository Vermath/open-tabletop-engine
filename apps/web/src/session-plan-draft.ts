import { validRunSteps } from "@open-tabletop/api-contracts";
import type { CampaignSessionInfo } from "./api.js";
import type { SessionDraft } from "./session-desk-panel.js";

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
