import { hasPermission, type EngineState, type PermissionName } from "@open-tabletop/core";
import { installationRevision } from "./plugin-installation-guards.js";
import { normalizePluginStorageKey, normalizePluginStorageValue } from "./plugin-storage.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";

/**
 * Existing campaigns keep their live permissions during an import. A portable
 * value or open proposal must belong to the very same installation to follow.
 * Never import a local undo slot or replace a key for a different owner.
 */
export function preserveCampaignPluginGrants(
  state: EngineState, data: EngineState, newCampaignIds: ReadonlySet<string>, userId: string, warnings?: string[],
) {
  data.pluginRecoveries = [];
  if (!data.pluginStorage.length && !data.proposals.some((row) => row.createdByType === "plugin")) return;
  const allowed = (campaignId: string, permission: PermissionName) =>
    hasPermission({ campaignId, permission, userId, members: state.members, grants: state.permissionGrants });
  const scope = (campaignId: string, pluginId: string) => JSON.stringify([campaignId, pluginId]);
  const live = new Set(state.permissionGrants.filter((grant) => grant.subjectType === "plugin" &&
    (!grant.expiresAt || Date.parse(grant.expiresAt) > Date.now())).map(installationRevision));
  const matches = new Map(data.permissionGrants.filter((grant) =>
    grant.subjectType === "plugin" && live.has(installationRevision(grant))).map((grant) =>
    [scope(grant.campaignId, grant.subjectId), grant]));
  const before = data.pluginStorage.length + data.proposals.length;
  const existing = new Map(state.pluginStorage.map((entry) => [entry.id, entry]));
  const key = (row: EngineState["pluginStorage"][number]) => JSON.stringify([row.campaignId, row.pluginId, row.key]);
  const ids = new Map(state.pluginStorage.map((row) => [key(row), row.id]));
  data.pluginStorage = data.pluginStorage.filter((entry) => {
    const current = existing.get(entry.id);
    const occupied = ids.get(key(entry));
    if (current && key(current) !== key(entry) || occupied && occupied !== entry.id) return false;
    if (!newCampaignIds.has(entry.campaignId)) {
      const grant = matches.get(scope(entry.campaignId, entry.pluginId));
      if (!grant?.permissions.includes("plugin.configure") || !allowed(entry.campaignId, "plugin.configure")) return false;
      if (normalizePluginStorageKey(entry.key) !== entry.key || !normalizePluginStorageValue(entry.value).ok) return false;
      if (current) entry.updatedAt = nextRevisionTimestamp(current.updatedAt);
    }
    ids.set(key(entry), entry.id);
    return true;
  });

  // A backup must never re-open an operation already closed at this table.
  const history = new Map(state.proposals.map((row) => [row.id, row]));
  data.proposals = data.proposals.filter((proposal) => {
    if (proposal.createdByType !== "plugin") return true;
    const current = history.get(proposal.id);
    if (current && (current.campaignId !== proposal.campaignId || current.createdByType !== "plugin" ||
      current.sourceId !== proposal.sourceId || current.status !== proposal.status)) return false;
    if (newCampaignIds.has(proposal.campaignId) || !["pending", "approved"].includes(proposal.status)) return true;
    return !!proposal.sourceId && matches.has(scope(proposal.campaignId, proposal.sourceId)) &&
      allowed(proposal.campaignId, "ai.applyChanges");
  });
  if (before !== data.pluginStorage.length + data.proposals.length) {
    warnings?.push("Skipped plugin data or proposals that no longer match the current installation or permissions.");
  }
}
