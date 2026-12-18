import {
  createEvent, createTimestamped, rejectProposal, type Campaign, type CampaignPluginCommand,
  type CampaignPluginInstallation, type CampaignPluginReceipt, type CampaignPluginReview,
  type EngineEvent, type PermissionGrant, type PluginStorageEntry, type Proposal, type StoredPluginRecovery,
} from "@open-tabletop/core";
import { canCampaign } from "./campaign-record-access.js";
import {
  pluginCoreCompatibilityBlock, pluginGrantIdentityBlock, pluginReviewForDisplay,
  pluginReviewInstallBlockForReview, pluginVersionFromGrant, reviewedPluginPermissions,
} from "./plugin-catalog.js";
import { pluginPackageIdentityChecksum, type PluginRuntimeRegistry } from "./plugin-runtime.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { hashStableJson } from "./stable-json.js";
import type { StateStore } from "./store.js";

const recoveryDays = 7;
const recoveryLimit = 12;
const maxBackupBytes = 1_048_576;

export function currentRecoveries(store: StateStore, campaign: Campaign, now = Date.now()) {
  return store.state.pluginRecoveries.filter((record) => record.campaignId === campaign.id &&
    record.campaignCreatedAt === campaign.createdAt && record.organizationId === campaign.organizationId &&
    Date.parse(record.expiresAt) > now);
}

/** Purge only this campaign's expired or superseded local undo data, never on a GET. */
export function prunePluginRecoveries(store: StateStore, campaign: Campaign, now = Date.now()) {
  const keep = new Set(currentRecoveries(store, campaign, now));
  store.state.pluginRecoveries = store.state.pluginRecoveries.filter((record) => record.campaignId !== campaign.id || keep.has(record));
}

interface Installation {
  pluginId: string;
  grants: PermissionGrant[];
  storage: PluginStorageEntry[];
  proposals: Proposal[];
  recovery?: StoredPluginRecovery;
}

function installations(store: StateStore, campaign: Campaign, now: number) {
  const rows = new Map<string, Installation>();
  function row(pluginId: string) {
    const current = rows.get(pluginId);
    if (current) return current;
    const item: Installation = { pluginId, grants: [], storage: [], proposals: [] };
    rows.set(pluginId, item);
    return item;
  }
  for (const grant of store.state.permissionGrants) {
    if (grant.campaignId === campaign.id && grant.subjectType === "plugin") row(grant.subjectId).grants.push(grant);
  }
  for (const entry of store.state.pluginStorage) {
    if (entry.campaignId === campaign.id) row(entry.pluginId).storage.push(entry);
  }
  for (const proposal of store.state.proposals) {
    if (proposal.campaignId === campaign.id && proposal.createdByType === "plugin" && proposal.sourceId &&
      (proposal.status === "approved" || proposal.status === "pending")) row(proposal.sourceId).proposals.push(proposal);
  }
  const recoveries = currentRecoveries(store, campaign, now);
  const items = [...rows.values()];
  for (const recovery of recoveries) {
    items.push({ pluginId: recovery.pluginId, grants: [recovery.grant], storage: recovery.storage, proposals: [], recovery });
  }
  return { rows, recoveries, items };
}

function backupProblem(grant: PermissionGrant | undefined, item: Installation, existing: StoredPluginRecovery[], now: number) {
  if (!grant || item.grants.length !== 1) return "Recovery requires one reviewed grant.";
  if (grant.expiresAt && !(Date.parse(grant.expiresAt) > now)) return "An expired grant cannot be restored.";
  if (!pluginVersionFromGrant(grant) || !grant.metadata?.packageId || !grant.metadata.checksum) {
    return "The grant lacks an exact package identity.";
  }
  if (existing.some((row) => row.pluginId === item.pluginId)) return "Discard the earlier recovery first.";
  if (existing.length >= recoveryLimit) return "The recovery list is full. Discard an older recovery to free a slot.";
  if (Buffer.byteLength(JSON.stringify([grant, item.storage])) > maxBackupBytes) return "Recovery holds up to 1 MiB per plugin.";
}

function describeInstallation(
  store: StateStore, registry: PluginRuntimeRegistry, campaign: Campaign, userId: string, item: Installation,
  all: ReturnType<typeof installations>, now: number,
): CampaignPluginInstallation {
  const { pluginId, grants, storage, proposals, recovery } = item;
  const grant = grants[0];
  const version = pluginVersionFromGrant(grant);
  const plugin = version ? registry.find(pluginId, version) : undefined;
  const warning = !grant ? "No installation grant remains." :
    grants.length > 1 ? "Multiple grants exist for this plugin. Removal closes them together." :
    grant.expiresAt && !(Date.parse(grant.expiresAt) > now) ? "The installation grant has expired." :
    !version ? "No package version was recorded." :
    !plugin ? "The installed package is missing from this server." :
    pluginGrantIdentityBlock(grant, plugin) ? "The package no longer matches the reviewed version." :
    !plugin.trust.installable ? "The server trust policy blocks this package." :
    pluginReviewInstallBlockForReview(plugin, pluginReviewForDisplay(store, plugin)) ? "Marketplace review blocks this package." :
    pluginCoreCompatibilityBlock(plugin) ? "This version is incompatible with the server." :
    !reviewedPluginPermissions(plugin, grant.permissions) ? "The grant exceeds the current manifest." : undefined;
  const canConfigure = canCampaign(store, userId, campaign.id, "plugin.configure");
  const blocked = campaign.archivedAt ? "Restore the campaign before managing plugins." :
    storage.length && !canConfigure ? "Managing stored data requires plugin.configure." :
    proposals.length && !canCampaign(store, userId, campaign.id, "ai.applyChanges")
      ? "Closing outstanding proposals requires ai.applyChanges." : undefined;
  const recoveryBlocked = !recovery ? backupProblem(grant, item, all.recoveries, now) :
    all.rows.has(pluginId) ? "This campaign has newer plugin data. Undo cannot replace it." :
    grant?.campaignId !== campaign.id || grant.subjectType !== "plugin" || grant.subjectId !== pluginId ||
      storage.some((entry) => entry.campaignId !== campaign.id || entry.pluginId !== pluginId)
      ? "The saved installation belongs to a different scope." : warning;
  // The review must change even when configuration or proposal edits leave the campaign timestamp alone.
  const revision = hashStableJson({
    campaignId: campaign.id, pluginId, grants, recoveryId: recovery?.id, expiresAt: recovery?.expiresAt,
    storage: storage.map(({ id, updatedAt }) => [id, updatedAt]).sort(),
    proposals: proposals.map(({ id, updatedAt, status }) => [id, updatedAt, status]).sort(),
    checksum: plugin && pluginPackageIdentityChecksum(plugin), warning, recoveryBlocked,
  });
  const pending = proposals.filter((row) => row.status === "pending").length;
  return {
    pluginId, name: plugin?.name ?? pluginId, version, revision, grantCount: grants.length,
    permissions: [...new Set(grants.flatMap((entry) => entry.permissions))].sort(),
    storage: canConfigure ? {
      entries: storage.length, bytes: storage.reduce((sum, entry) => sum + Buffer.byteLength(JSON.stringify(entry.value) ?? ""), 0),
    } : undefined,
    pending, approved: proposals.length - pending, warning, blocked, recoveryBlocked,
    recovery: recovery && { id: recovery.id, removedAt: recovery.createdAt, expiresAt: recovery.expiresAt, closedProposals: recovery.closedProposals },
  };
}

export function campaignPluginReview(
  store: StateStore, registry: PluginRuntimeRegistry, campaign: Campaign, userId: string, now = Date.now(),
): CampaignPluginReview {
  const all = installations(store, campaign, now);
  return {
    campaignId: campaign.id, campaignUpdatedAt: campaign.updatedAt, recoveryDays, recoveryLimit,
    items: all.items.map((item) => describeInstallation(store, registry, campaign, userId, item, all, now))
      .sort((a, b) => Number(!!a.recovery) - Number(!!b.recovery) || a.name.localeCompare(b.name)),
  };
}

function closeProposals(proposals: Proposal[], userId: string) {
  for (const proposal of proposals) {
    const rejected = rejectProposal(proposal, userId);
    const entry = rejected.history!.at(-1)!;
    entry.auditAction = "plugin.uninstall";
    entry.note = "Closed when this plugin was removed from the campaign.";
    entry.at = rejected.updatedAt = nextRevisionTimestamp(proposal.updatedAt);
    Object.assign(proposal, rejected);
  }
}

function restoreInstallation(store: StateStore, record: StoredPluginRecovery) {
  // Fresh identities keep old storage writes, event deliveries and proposal inverses stale after undo.
  const { campaignId, pluginId, grant } = record;
  const restored = createTimestamped("grant", {
    campaignId, subjectId: pluginId, subjectType: "plugin" as const, permissions: [...grant.permissions],
    metadata: structuredClone(grant.metadata), expiresAt: grant.expiresAt,
  });
  restored.updatedAt = nextRevisionTimestamp(grant.updatedAt);
  store.state.permissionGrants.push(restored);
  for (const source of record.storage) {
    const entry = createTimestamped("pstore", {
      campaignId, pluginId, key: source.key, value: structuredClone(source.value),
      updatedByType: source.updatedByType, updatedById: source.updatedById,
    });
    entry.updatedAt = nextRevisionTimestamp(source.updatedAt);
    store.state.pluginStorage.push(entry);
  }
}

type Result = { receipt: CampaignPluginReceipt } | { error: string; status: 403 | 409 };

/** Invoked only after the campaign installation permission, actor, request key and revision checks. */
export function changeCampaignPlugin(
  store: StateStore, registry: PluginRuntimeRegistry, campaign: Campaign, pluginId: string, userId: string,
  command: CampaignPluginCommand, broadcast: (event: EngineEvent) => void, now = Date.now(),
): Result {
  const all = installations(store, campaign, now);
  const item = command.action === "uninstall" ? all.rows.get(pluginId)
    : all.items.find((entry) => entry.pluginId === pluginId && entry.recovery?.id === command.recoveryId);
  if (!item) return { status: 409, error: "This installation changed or expired. Review the campaign again." };
  const review = describeInstallation(store, registry, campaign, userId, item, all, now);
  if (review.blocked) return { status: 403, error: review.blocked };
  if (review.revision !== command.expectedRevision || campaign.updatedAt !== command.expectedUpdatedAt) {
    return { status: 409, error: "The campaign, plugin data or outstanding proposals changed. Review again before continuing." };
  }
  if (review.recoveryBlocked && (command.action === "restore" || command.action === "uninstall" && command.keepRecovery)) {
    return { status: 409, error: review.recoveryBlocked };
  }
  prunePluginRecoveries(store, campaign, now);
  const { storage, grants, proposals, recovery } = item;
  let saved: StoredPluginRecovery | undefined;
  if (command.action === "uninstall") {
    if (command.keepRecovery) {
      saved = createTimestamped("plugundo", {
        campaignId: campaign.id, pluginId, organizationId: campaign.organizationId, campaignCreatedAt: campaign.createdAt,
        grant: structuredClone(grants[0]!), storage: structuredClone(storage), closedProposals: proposals.length,
        expiresAt: new Date(now + recoveryDays * 86_400_000).toISOString(),
      });
      store.state.pluginRecoveries.push(saved);
    }
    store.state.permissionGrants = store.state.permissionGrants.filter((grant) =>
      grant.campaignId !== campaign.id || grant.subjectType !== "plugin" || grant.subjectId !== pluginId);
    store.state.pluginStorage = store.state.pluginStorage.filter((entry) =>
      entry.campaignId !== campaign.id || entry.pluginId !== pluginId);
    closeProposals(proposals, userId);
  } else {
    if (command.action === "restore") restoreInstallation(store, recovery!);
    store.state.pluginRecoveries = store.state.pluginRecoveries.filter((row) => row !== recovery);
  }
  campaign.updatedAt = nextRevisionTimestamp(campaign.updatedAt);
  const receipt: CampaignPluginReceipt = {
    campaignId: campaign.id, pluginId, action: command.action, campaignUpdatedAt: campaign.updatedAt,
    grantCount: grants.length, storageEntries: storage.length, closedProposals: proposals.length,
    recoveryId: saved?.id ?? recovery?.id, recoverableUntil: saved?.expiresAt,
  };
  store.state.auditLogs.push(createTimestamped("audit", {
    campaignId: campaign.id, actorType: "user" as const, actorUserId: userId, action: "plugin." + command.action,
    targetType: "plugin", targetId: pluginId, after: { ...receipt, version: review.version },
  }));
  store.save();
  for (const proposal of proposals) {
    broadcast(createEvent({ campaignId: campaign.id, type: "proposal.rejected", actorUserId: userId, targetId: proposal.id, payload: proposal }));
  }
  broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
  return { receipt };
}
