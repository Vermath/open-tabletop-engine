import type { Campaign } from "@open-tabletop/core";
import type { CampaignMemberInfo } from "./api.js";
import { localDraftKeyForSeat } from "./table-seat.js";

const fields = ["name", "description", "defaultSystemId", "visibility"] as const;
export type CampaignSettingsEdits = Partial<Pick<Campaign, typeof fields[number]>>;
export type CampaignSettingsDraft = CampaignSettingsEdits & { revision: string };

export function campaignSettingsKey(campaign?: Campaign, seat?: CampaignMemberInfo) {
  if (!campaign?.createdAt || !seat?.updatedAt || seat.campaignId !== campaign.id || !seat.permissions.includes("campaign.update")) return;
  return localDraftKeyForSeat("campaign-settings", seat, seat.updatedAt, campaign.createdAt);
}

/** Settings with gameplay or access implications stay in this editor only. */
export function campaignTextDraft(draft?: CampaignSettingsDraft): CampaignSettingsDraft | undefined {
  if (!draft || (draft.name === undefined && draft.description === undefined)) return;
  const { revision, name, description } = draft;
  return { revision, ...(name !== undefined && { name }), ...(description !== undefined && { description }) };
}

export function validCampaignText(value: unknown): value is CampaignSettingsDraft {
  if (!value || typeof value !== "object" || !("revision" in value) ||
      typeof value.revision !== "string" || !value.revision || value.revision.length > 64) return false;
  return ("name" in value || "description" in value) && Object.entries(value).every(([key, field]) =>
    key === "revision" || (typeof field === "string" && (
      (key === "name" && field.length <= 160) || (key === "description" && field.length <= 20_000)
    )));
}

/** Keep the initial revision until the editor explicitly reviews newer settings. */
export function editCampaignSettings(campaign: Campaign, patch: CampaignSettingsEdits, prior?: CampaignSettingsDraft) {
  const next = { ...prior, ...patch, revision: prior?.revision ?? campaign.updatedAt };
  if (next.revision === campaign.updatedAt) {
    for (const field of fields) if (next[field] === campaign[field]) delete next[field];
  }
  return fields.some((field) => next[field] !== undefined) ? next : undefined;
}
