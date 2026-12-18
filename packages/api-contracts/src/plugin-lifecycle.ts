import type { PermissionName } from "./domain-types.js";

/** A campaign manager can inspect effects without reading plugin values or proposal bodies. */
export interface CampaignPluginInstallation {
  pluginId: string;
  name: string;
  version?: string;
  revision: string;
  grantCount: number;
  permissions: PermissionName[];
  storage?: { entries: number; bytes: number };
  pending: number;
  approved: number;
  warning?: string;
  /** Prevent removal or discarding a recovery when the caller lacks authority. */
  blocked?: string;
  /** Prevent saving a recovery or restoring it, as appropriate. */
  recoveryBlocked?: string;
  recovery?: { id: string; removedAt: string; expiresAt: string; closedProposals: number };
}

export interface CampaignPluginReview {
  campaignId: string;
  campaignUpdatedAt: string;
  recoveryDays: number;
  recoveryLimit: number;
  items: CampaignPluginInstallation[];
}

interface CampaignPluginConfirmation {
  expectedUpdatedAt: string;
  expectedRevision: string;
  expectedUserId: string;
  confirmPluginId: string;
}

export type CampaignPluginCommand = CampaignPluginConfirmation & (
  | { action: "uninstall"; keepRecovery: boolean }
  | { action: "restore" | "discard"; recoveryId: string }
);

/** A retry receipt carries no configuration or executable grant data. */
export interface CampaignPluginReceipt {
  campaignId: string;
  pluginId: string;
  action: CampaignPluginCommand["action"];
  campaignUpdatedAt: string;
  grantCount: number;
  storageEntries: number;
  closedProposals: number;
  recoveryId?: string;
  recoverableUntil?: string;
}

const text = { type: "string" };
const id = { ...text, minLength: 1, maxLength: 256 };
const revision = { ...text, pattern: "^[a-f0-9]{64}$" };
const date = { ...text, format: "date-time" };
const count = { type: "integer", minimum: 0 };
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) =>
  ({ type: "object", additionalProperties: false, properties, required });
const confirmation = { expectedUpdatedAt: date, expectedRevision: revision, expectedUserId: id, confirmPluginId: id };
const item = object({
  pluginId: id, name: text, version: text, revision, grantCount: count,
  permissions: { type: "array", items: text }, storage: object({ entries: count, bytes: count }),
  pending: count, approved: count, warning: text, blocked: text, recoveryBlocked: text,
  recovery: object({ id, removedAt: date, expiresAt: date, closedProposals: count }),
}, ["pluginId", "name", "revision", "grantCount", "permissions", "pending", "approved"]);

export const pluginLifecycleSchemas = {
  CampaignPluginReview: object({
    campaignId: id, campaignUpdatedAt: date, recoveryDays: count, recoveryLimit: count, items: { type: "array", items: item },
  }),
  CampaignPluginCommand: {
    description: "Use the reviewed campaign and installation revisions. Removal never changes server packages.",
    oneOf: [
      object({ ...confirmation, action: { ...text, enum: ["uninstall"] }, keepRecovery: { type: "boolean" } }),
      object({ ...confirmation, action: { ...text, enum: ["restore", "discard"] }, recoveryId: id }),
    ],
  },
  CampaignPluginReceipt: object({
    campaignId: id, pluginId: id, action: { ...text, enum: ["uninstall", "restore", "discard"] },
    campaignUpdatedAt: date, grantCount: count, storageEntries: count, closedProposals: count, recoveryId: id, recoverableUntil: date,
  }, ["campaignId", "pluginId", "action", "campaignUpdatedAt", "grantCount", "storageEntries", "closedProposals"]),
};
