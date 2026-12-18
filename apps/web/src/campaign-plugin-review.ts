import type {
  CampaignPluginCommand, CampaignPluginInstallation, CampaignPluginReceipt, CampaignPluginReview,
} from "@open-tabletop/core";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { formatDateTime, formatNumber } from "./sheet-format.js";

export type PluginAction = CampaignPluginCommand["action"];

export interface PluginDecision {
  action: PluginAction;
  item: CampaignPluginInstallation;
  keepRecovery: boolean;
}

export function campaignPluginReviewPath(campaignId: string) {
  return "/api/v1/campaigns/" + encodeURIComponent(campaignId) + "/plugins/manage";
}

/** Both the write and a network retry describe the exact review visible at confirmation. */
export function preparePluginDecision(review: CampaignPluginReview, userId: string, decision: PluginDecision) {
  const { item, action, keepRecovery } = decision;
  const { pluginId, recovery } = item;
  if (!userId || !review.items.includes(item) || !!recovery !== (action !== "uninstall")) {
    throw new Error("Open the installation review again.");
  }
  if (item.blocked) throw new Error(item.blocked);
  if (item.recoveryBlocked && (action === "restore" || (action === "uninstall" && keepRecovery))) {
    throw new Error(item.recoveryBlocked);
  }
  const confirmation = {
    confirmPluginId: pluginId, expectedUpdatedAt: review.campaignUpdatedAt,
    expectedRevision: item.revision, expectedUserId: userId,
  };
  const payload: CampaignPluginCommand = action === "uninstall"
    ? { ...confirmation, action, keepRecovery } : { ...confirmation, action, recoveryId: recovery!.id };
  const path = "/api/v1/campaigns/" + encodeURIComponent(review.campaignId) + "/plugins/" + encodeURIComponent(pluginId) + "/manage";
  return {
    path, payload,
    idempotencyKey: sharedMutationIdempotencyKey("plugin-" + action, review.campaignUpdatedAt, { path, payload }),
  };
}

export function storageLabel(storage: CampaignPluginInstallation["storage"]) {
  if (!storage) return "Storage restricted";
  if (!storage.entries) return "No stored data";
  const size = storage.bytes >= 1024 ? Math.ceil(storage.bytes / 1024) + " KiB" : formatNumber(storage.bytes) + " B";
  return formatNumber(storage.entries) + (storage.entries === 1 ? " entry" : " entries") + " · " + size;
}

export function proposalsLabel(count: number) {
  return formatNumber(count) + (count === 1 ? " proposal" : " proposals");
}

export function pluginReceiptSummary(name: string, receipt: CampaignPluginReceipt) {
  if (receipt.action === "restore") return name + " restored with its saved permissions and data.";
  if (receipt.action === "discard") return "Recovery for " + name + " discarded.";
  const message = [name + " uninstalled."];
  if (receipt.closedProposals) message.push("Closed " + proposalsLabel(receipt.closedProposals) + ".");
  if (receipt.recoverableUntil) message.push("Restore by " + formatDateTime(receipt.recoverableUntil) + ".");
  return message.join(" ");
}
