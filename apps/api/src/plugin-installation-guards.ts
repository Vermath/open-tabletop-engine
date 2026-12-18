import type { IdempotencyRecord, PermissionGrant, Proposal, ProposalChange } from "@open-tabletop/core";
import type { FastifyRequest } from "fastify";
import { findPluginGrant, pluginCoreCompatibilityBlock, pluginGrantIdentityBlock, pluginReviewForDisplay,
  pluginReviewInstallBlockForReview, pluginVersionFromGrant, reviewedPluginPermissions } from "./plugin-catalog.js";
import type { PluginRuntimeRegistry } from "./plugin-runtime.js";
import { normalizePluginStorageKey, normalizePluginStorageValue, pluginStorageEntries } from "./plugin-storage.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

export function installationRevision(grant: PermissionGrant): string {
  return hashStableJson([grant.id, grant.updatedAt, grant.campaignId, grant.subjectId, grant.expiresAt, grant.permissions, grant.metadata]);
}

export function installationIsCurrent(store: StateStore, campaignId: string, pluginId: string, revision: string) {
  const grant = findPluginGrant(store, campaignId, pluginId);
  return !!grant && installationRevision(grant) === revision;
}

/** Snapshot recipients at publication. A later install, grant edit or undo cannot inherit queued events. */
export function pluginEventRecipients(store: StateStore, campaignId: string, excluded: ReadonlySet<string>) {
  const recipients = new Map<string, string>();
  for (const grant of store.state.permissionGrants) {
    if (grant.subjectType !== "plugin" || grant.campaignId !== campaignId || excluded.has(grant.subjectId) ||
      recipients.has(grant.subjectId) || grant.expiresAt && !(Date.parse(grant.expiresAt) > Date.now())) continue;
    recipients.set(grant.subjectId, installationRevision(grant));
  }
  return recipients;
}

function pluginReceiptScope(store: StateStore, request: FastifyRequest) {
  const route = request.routeOptions.url;
  if (route === "/api/v1/proposals/:proposalId/approve" || route === "/api/v1/proposals/:proposalId/apply") {
    const { proposalId } = request.params as { proposalId: string };
    const proposal = store.state.proposals.find((row) => row.id === proposalId);
    return proposal?.createdByType === "plugin" && proposal.sourceId
      ? { campaignId: proposal.campaignId, pluginId: proposal.sourceId } : undefined;
  }
  if (route !== "/api/v1/campaigns/:campaignId/plugins/:pluginId/chat-command" &&
    route !== "/api/v1/campaigns/:campaignId/plugins/:pluginId/storage/:key") return;
  return request.params as { campaignId: string; pluginId: string };
}

export function pluginReceiptRevision(store: StateStore, request: FastifyRequest): string | undefined {
  const scope = pluginReceiptScope(store, request);
  if (!scope) return;
  const { campaignId, pluginId } = scope;
  const grant = findPluginGrant(store, campaignId, pluginId);
  return grant && installationRevision(grant);
}

export function stalePluginReceipt(store: StateStore, request: FastifyRequest, record: IdempotencyRecord) {
  const scope = pluginReceiptScope(store, request);
  if (!scope) return record.pluginInstallationRevision !== undefined;
  const grant = findPluginGrant(store, scope.campaignId, scope.pluginId);
  if (!grant) return true;
  return record.pluginInstallationRevision !== undefined
    ? record.pluginInstallationRevision !== installationRevision(grant)
    : record.createdAt < grant.updatedAt;
}

function storageRevision(store: StateStore, campaignId: string, pluginId: string) {
  return hashStableJson(pluginStorageEntries(store, campaignId, pluginId).map((row) => [row.id, row.updatedAt]));
}

export function pluginProposalStamp(store: StateStore, campaignId: string, pluginId: string, changes: ProposalChange[]) {
  const grant = findPluginGrant(store, campaignId, pluginId);
  if (!grant) throw new Error("The plugin grant changed before its work could be prepared.");
  return {
    installationRevision: installationRevision(grant),
    ...(changes.some((entry) => entry.entity === "pluginStorage") && { storageRevision: storageRevision(store, campaignId, pluginId) }),
  };
}

/** A proposed write, including a bridge request, must address this grant's own storage. */
export function pluginStorageChangeProblem(store: StateStore, campaignId: string, pluginId: string, changes: ProposalChange[]) {
  const writes = changes.filter((entry) => entry.entity === "pluginStorage");
  if (!writes.length) return;
  const grant = findPluginGrant(store, campaignId, pluginId);
  if (!grant?.permissions.includes("plugin.configure")) return "Plugin storage requires plugin.configure.";
  const records = pluginStorageEntries(store, campaignId, pluginId);
  const touched = new Set<string>();
  for (const { id, action, data } of writes) {
    const target = action === "create" ? undefined : records.find((item) => item.id === id);
    const key = action === "create" ? data.key : target?.key;
    if (typeof key !== "string" || !key || normalizePluginStorageKey(key) !== key || touched.has(key) ||
      (action === "create" && (data.campaignId !== campaignId || data.pluginId !== pluginId || records.some((row) => row.key === key))) ||
      (action !== "create" && (!target || Object.keys(data).some((field) => !["value", "updatedByType", "updatedById"].includes(field))))) {
      return "Proposed storage changes must address unique keys owned by this installation.";
    }
    if (action !== "delete") {
      if ((data.updatedByType !== undefined && data.updatedByType !== "plugin") ||
        (data.updatedById !== undefined && data.updatedById !== pluginId) || !normalizePluginStorageValue(data.value).ok) {
        return "The proposed plugin storage value or attribution is invalid.";
      }
    }
    touched.add(key);
  }
}

export function pluginProposalProblem(store: StateStore, registry: PluginRuntimeRegistry, proposal: Proposal, reverting = false) {
  if (proposal.createdByType !== "plugin") return;
  if (reverting && !proposal.inverseChangesJson?.some((row) => row.entity === "pluginStorage")) return;
  const { campaignId, sourceId } = proposal;
  const grant = sourceId && findPluginGrant(store, campaignId, sourceId);
  const plugin = grant && registry.find(grant.subjectId, pluginVersionFromGrant(grant));
  if (!sourceId || !grant || !plugin || !plugin.trust.installable ||
    pluginReviewInstallBlockForReview(plugin, pluginReviewForDisplay(store, plugin)) ||
    pluginCoreCompatibilityBlock(plugin) || pluginGrantIdentityBlock(grant, plugin) ||
    !reviewedPluginPermissions(plugin, grant.permissions)) return "This plugin installation is no longer available.";
  return pluginProposalDataProblem(store, proposal, proposal.changesJson, reverting);
}

/** Every path that prepares plugin-authored changes must still own the grant and the reviewed storage. */
export function pluginProposalDataProblem(store: StateStore, proposal: Proposal, changes: ProposalChange[], reverting = false) {
  if (proposal.createdByType !== "plugin") return;
  const { campaignId, sourceId, diffJson } = proposal;
  const grant = sourceId && findPluginGrant(store, campaignId, sourceId);
  if (!sourceId || !grant) return "This plugin installation is no longer available.";
  if (diffJson.installationRevision !== undefined ? diffJson.installationRevision !== installationRevision(grant)
    : grant.updatedAt > proposal.createdAt || diffJson.checksum !== grant.metadata?.checksum) {
    return "This proposal belongs to an earlier plugin installation.";
  }
  if (reverting) return;
  if (diffJson.storageRevision !== undefined && diffJson.storageRevision !== storageRevision(store, campaignId, sourceId)) {
    return "The plugin’s stored data changed. Run the command again to review a fresh proposal.";
  }
  return pluginStorageChangeProblem(store, campaignId, sourceId, changes);
}
