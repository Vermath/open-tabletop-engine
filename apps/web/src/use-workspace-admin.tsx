import { DeferredPanel, LazyAdminPanel } from "./deferred-panels.js";
import type { EmailOutboxMessage, OrganizationMemberRole, OrganizationWorkspace } from "@open-tabletop/core";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiGet, createAdminScimGroupRoleMapping, deleteAdminScimGroupRoleMapping, getSessionTransportEpoch, loadAdminMaintenance, loadAdminSnapshot, loadOrganizationMembers, removeOrganizationMember, updateOrganizationMemberRole, updateWorkspaceDefaults, upsertOrganizationMember, type AdminPluginReviewInfo, type AdminScimGroupRoleMapping, type AdminScimGroupRoleMappingInput, type AdminSessionInfo, type AdminSnapshot, type AdminUserInfo, type OrganizationMemberInfo, type PluginReviewStatus, type Snapshot } from "./api.js";
import { type WorkspaceBoundRequest } from "./workspace-bound-action.js";
import { scimMappingLabel } from "./admin-panel-utils.js";
import { applyConfirmedJob, type AdminRefresh } from "./admin-maintenance.js";
import { cleanupAdminStoredAssets, migrateAdminStoredAssets, purgeAdminAssetCdnCache, quarantineAdminAssetIntegrityFailures } from "./admin-asset-client.js";
import { failStaleAdminAiThreads, failStaleAdminAiToolCalls, rejectStaleAdminAiProposals, retryAdminAiToolCall as requestRetryAdminAiToolCall } from "./admin-ai-client.js";
import { issueAdminPasswordReset as requestAdminPasswordReset, pruneExpiredPasswordResets as requestPruneExpiredPasswordResets, retryAdminEmail as requestRetryAdminEmail, retryAllAdminEmails as requestRetryAllAdminEmails, revokeAdminRiskSessions as requestRevokeAdminRiskSessions, revokeAdminSession as requestRevokeAdminSession, revokeAdminUserSessions as requestRevokeAdminUserSessions, updateAdminUser } from "./admin-identity-client.js";
import { syncAdminPluginRegistry, updateAdminPluginReview } from "./admin-plugin-client.js";
import { sharedMutationIdempotencyKey } from "./shared-mutation.js";
import { type ManageCategoryId, type WorkspaceMode } from "./workspace-types.js";
import type { RefObject } from "react";
import type { RefreshWorkspace, SnapshotUpdates, WorkspaceRequests, WorkspaceSelection } from "./use-workspace-requests.js";

interface WorkspaceAdminOptions extends SnapshotUpdates {
  snapshot: Pick<Snapshot, "session" | "campaigns" | "systems" | "workspaceDefaults" | "organizationMembers">;
  requests: Pick<WorkspaceRequests, "runWorkspaceBoundAction" | "beginAppendMutation" | "completeAppendMutation">;
  realtimeSelectionRef: RefObject<WorkspaceSelection>;
  refresh: RefreshWorkspace;
  invalidateInFlightRefreshes(): void;
  campaignId: string;
  currentUserId: string;
  manageCategory: ManageCategoryId;
  workspaceMode: WorkspaceMode;
  blankCanvasDemoOpen: boolean;
}

/** Retain administration results across panel changes. Discard them on identity changes. */
export function useWorkspaceAdmin(options: WorkspaceAdminOptions) {
  const {
    snapshot, snapshotRef, setSnapshot, requests, realtimeSelectionRef, refresh, invalidateInFlightRefreshes,
    campaignId, currentUserId, manageCategory, workspaceMode, blankCanvasDemoOpen
  } = options;
  const { runWorkspaceBoundAction, beginAppendMutation, completeAppendMutation } = requests;
  const epoch = getSessionTransportEpoch();
  const organizationId = snapshot.session?.organization?.id;
  const hasAccess = snapshot.session?.serverAdmin && snapshot.session.user.id === currentUserId;
  const scope = JSON.stringify([epoch, organizationId, campaignId, currentUserId]);
  const readVersion = useRef(0);
  const completeScope = useRef<string | undefined>(undefined);
  const maintenanceRead = useRef<AbortController | undefined>(undefined);
  const [report, setAdminSnapshot] = useState<{ scope: string; data: AdminSnapshot }>();
  const adminSnapshot = hasAccess && report?.scope === scope ? report.data : undefined;
  const [adminStatus, setAdminStatus] = useState("Admin idle");
  const [refreshMessage, setRefreshMessage] = useState<string>();
  const registryRevision = refreshMessage ? undefined : adminSnapshot?.pluginOperations.registryRevision ?? adminSnapshot?.pluginReviews.registryRevision;

  function clearAdminSnapshot() {
    readVersion.current++;
    completeScope.current = undefined;
    maintenanceRead.current?.abort();
    maintenanceRead.current = undefined;
    setRefreshMessage(undefined);
    setAdminSnapshot(undefined);
  }

  function clearAdminState() {
    clearAdminSnapshot();
    setAdminStatus("Admin idle");
  }

  useEffect(() => {
    if (!hasAccess) clearAdminState();
  }, [hasAccess]);

  function currentAdmin() {
    const session = snapshotRef.current.session;
    return session?.serverAdmin && session.user.id === currentUserId &&
      session.organization?.id === organizationId && getSessionTransportEpoch() === epoch &&
      realtimeSelectionRef.current.campaignId === campaignId && realtimeSelectionRef.current.userId === currentUserId;
  }

  // A manual refresh and a post-command read can overlap. Only the newest
  // complete report for this session can update the panel or its sync badge.
  async function readAdmin(request: WorkspaceBoundRequest, maintenance = false) {
    const version = ++readVersion.current;
    setRefreshMessage("Loading admin operations");
    // A later maintenance read covers all the same diagnostics. Cancel only
    // superseded reads, never a mutation or a full post-command reload.
    maintenanceRead.current?.abort();
    maintenanceRead.current = maintenance ? request.controller : undefined;
    if (!maintenance) completeScope.current = undefined;
    try {
      if (maintenance) {
        const changes = await loadAdminMaintenance({ signal: request.controller.signal });
        return { version, changes };
      }
      return { version, data: await loadAdminSnapshot({ signal: request.controller.signal }) };
    } catch (error) {
      // A denial invalidates this seat even if another read overtook it.
      // A new session or organization is isolated by currentAdmin().
      const denied = error instanceof ApiError && (error.status === 401 || error.status === 403);
      if (currentAdmin() && (denied || (version === readVersion.current && !request.controller.signal.aborted))) {
        completeScope.current = undefined;
        if (denied) clearAdminSnapshot();
        const retained = adminSnapshot && !denied ? " Previous results are out of date and read-only." : "";
        setRefreshMessage(`Admin refresh failed. ${error instanceof Error ? error.message : String(error)}${retained}`);
      }
      throw error;
    } finally {
      if (maintenanceRead.current === request.controller) maintenanceRead.current = undefined;
    }
  }

  function publishAdmin(read: Awaited<ReturnType<typeof readAdmin>>, status: string) {
    if (!currentAdmin() || read.version !== readVersion.current) return;
    if (read.data) setAdminSnapshot({ scope, data: read.data });
    else setAdminSnapshot((previous) => previous?.scope === scope
      ? { scope, data: { ...previous.data, ...read.changes } } : previous);
    completeScope.current = scope;
    setRefreshMessage(undefined);
    setAdminStatus(status);
  }

  async function refreshAdmin(update?: AdminRefresh) {
    if (!currentAdmin()) return;
    const maintenance = !!update && !!adminSnapshot && completeScope.current === scope;
    if (typeof update === "object") {
      setAdminSnapshot((previous) => previous?.scope === scope
        ? { scope, data: applyConfirmedJob(previous.data, update) } : previous);
    }
    await runWorkspaceBoundAction(
      (request) => readAdmin(request, maintenance),
      (read) => publishAdmin(read, "Admin operations synced")
    );
  }

  async function runWorkspaceAdminAction<T>(task: (request: WorkspaceBoundRequest) => Promise<T>, successMessage: (result: T) => string, options: { refreshWorkspace?: boolean } = {}) {
    await runWorkspaceBoundAction(
      async (request) => {
        const result = await task(request);
        const admin = await readAdmin(request);
        return { result, admin };
      },
      async ({ result, admin }, request) => {
        if (!currentAdmin()) return;
        publishAdmin(admin, successMessage(result));
        if (options.refreshWorkspace) await refresh(request.campaignId, realtimeSelectionRef.current.sceneId, { syncStatus: false });
      }
    );
  }

  function canApplyWorkspace(current: Snapshot, next: OrganizationWorkspace) {
    const latest = current.workspaceDefaults;
    return current.session?.organization?.id === next.id && latest?.id === next.id && latest.updatedAt <= next.updatedAt;
  }

  function withWorkspace(current: Snapshot, next: OrganizationWorkspace) {
    if (!canApplyWorkspace(current, next)) return current;
    return { ...current, workspaceDefaults: next, session: current.session ? { ...current.session, organization: next } : current.session };
  }

  async function updateOrganizationWorkspaceDefaults(input: Partial<OrganizationWorkspace>) {
    const workspace = snapshot.workspaceDefaults;
    if (!workspace || !currentAdmin() || snapshotRef.current.workspaceDefaults?.id !== workspace.id) {
      throw new Error("Reload the workspace before changing its defaults.");
    }
    let confirmed: OrganizationWorkspace | undefined;
    setAdminStatus("Saving workspace defaults");
    try {
      await runWorkspaceBoundAction(
        (request) => {
          // Check the revision that the editor displayed, even if a later
          // snapshot was received between rendering and submitting the form.
          const payload = { ...input, expectedUpdatedAt: workspace.updatedAt };
          return updateWorkspaceDefaults(payload, {
            signal: request.controller.signal,
            idempotencyKey: sharedMutationIdempotencyKey(`organization:update:${workspace.id}`, workspace.updatedAt, payload)
          });
        },
        (next) => {
          if (!currentAdmin()) return;
          // A pending campaign read may already have fetched older session defaults.
          invalidateInFlightRefreshes();
          if (!canApplyWorkspace(snapshotRef.current, next)) {
            throw new Error("Workspace defaults changed elsewhere. Review the current values before saving again.");
          }
          confirmed = next;
          setSnapshot((current) => withWorkspace(current, next));
          setAdminStatus("Workspace defaults saved");
        }
      );
      return confirmed;
    } catch (error) {
      if (currentAdmin()) setAdminStatus("Review workspace defaults before saving again");
      throw error;
    }
  }

  function publishOrganizationMembers(members: OrganizationMemberInfo[], status: string, workspace?: OrganizationWorkspace) {
    if (!currentAdmin()) return;
    invalidateInFlightRefreshes();
    setSnapshot((current) => {
      if (current.session?.organization?.id !== organizationId) return current;
      return { ...(workspace ? withWorkspace(current, workspace) : current), organizationMembers: members };
    });
    setAdminStatus(status);
  }

  async function addOrganizationMember(input: { email: string; role: Exclude<OrganizationMemberRole, "owner"> }) {
    setAdminStatus("Adding organization member");
    await runWorkspaceBoundAction(
      async (request) => {
        const workspace = snapshotRef.current.workspaceDefaults;
        if (!workspace) throw new Error("Reload the workspace before adding a member.");
        const payload = { ...input, expectedOrganizationUpdatedAt: workspace.updatedAt };
        const scope = `organization-member:create:${workspace.id}`;
        const attempt = beginAppendMutation(scope, payload);
        const member = await upsertOrganizationMember(payload, { signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey });
        completeAppendMutation(scope, attempt);
        const [members, updatedWorkspace] = await Promise.all([
          loadOrganizationMembers({ signal: request.controller.signal }),
          apiGet<OrganizationWorkspace>("/api/v1/organization/workspace-defaults", { signal: request.controller.signal })
        ]);
        return { member, members, updatedWorkspace };
      },
      ({ member, members, updatedWorkspace }) => {
        publishOrganizationMembers(members, `Organization member ${member.user.displayName} is ${member.role}`, updatedWorkspace);
      }
    );
  }

  async function updateOrganizationMember(member: OrganizationMemberInfo, role: Exclude<OrganizationMemberRole, "owner">) {
    setAdminStatus("Updating organization member");
    await runWorkspaceBoundAction(
      async (request) => {
        const latest = snapshotRef.current.organizationMembers.find((candidate) => candidate.id === member.id) ?? member;
        const payload = { role, expectedUpdatedAt: latest.updatedAt };
        const updated = await updateOrganizationMemberRole(member.id, role, latest.updatedAt, {
          signal: request.controller.signal,
          idempotencyKey: sharedMutationIdempotencyKey(`organization-member:update:${member.id}`, latest.updatedAt, payload)
        });
        const members = await loadOrganizationMembers({ signal: request.controller.signal });
        return { updated, members };
      },
      ({ updated, members }) => {
        publishOrganizationMembers(members, `Organization member ${updated.user.displayName} is ${updated.role}`);
      }
    );
  }

  async function deleteOrganizationMember(member: OrganizationMemberInfo) {
    setAdminStatus("Removing organization member");
    await runWorkspaceBoundAction(
      async (request) => {
        const latest = snapshotRef.current.organizationMembers.find((candidate) => candidate.id === member.id) ?? member;
        const result = await removeOrganizationMember(member.id, latest.updatedAt, {
          signal: request.controller.signal,
          idempotencyKey: sharedMutationIdempotencyKey(`organization-member:delete:${member.id}`, latest.updatedAt, {})
        });
        const members = await loadOrganizationMembers({ signal: request.controller.signal });
        return { result, members };
      },
      ({ result, members }) => {
        publishOrganizationMembers(members, `Organization member ${member.user.displayName} removed along with ${result.removedCampaignMemberships} campaign memberships`);
      }
    );
  }

  async function disableAdminUser(user: AdminUserInfo) {
    await runWorkspaceAdminAction(
      (request) => updateAdminUser(user, { disabled: true, disabledReason: "Disabled from admin console" }, request.controller.signal),
      () => `${user.displayName} disabled`
    );
  }

  async function enableAdminUser(user: AdminUserInfo) {
    await runWorkspaceAdminAction(
      (request) => updateAdminUser(user, { disabled: false }, request.controller.signal),
      () => `${user.displayName} enabled`
    );
  }

  async function requireAdminPasswordReset(user: AdminUserInfo) {
    await runWorkspaceAdminAction(
      (request) => updateAdminUser(user, { passwordResetRequired: true }, request.controller.signal),
      () => `${user.displayName} must reset password`
    );
  }

  async function issueAdminPasswordReset(user: AdminUserInfo) {
    await runWorkspaceAdminAction(
      (request) => requestAdminPasswordReset(user, `${window.location.origin}/reset-password`, request.controller.signal),
      (reset) => `Queued ${reset.email.status} reset email for ${reset.email.to}`
    );
  }

  async function revokeAdminUserSessions(user: AdminUserInfo) {
    await runWorkspaceAdminAction(
      (request) => requestRevokeAdminUserSessions(user, request.controller.signal),
      (result) => `Revoked ${result.revoked} sessions for ${user.displayName}`
    );
  }

  async function revokeAdminSession(session: AdminSessionInfo) {
    await runWorkspaceAdminAction(
      (request) => requestRevokeAdminSession(session, request.controller.signal),
      () => `Revoked session for ${session.user.displayName}`
    );
  }

  async function revokeAdminRiskSessions() {
    const staleDays = adminSnapshot?.authOperations.sessions.staleDays ?? 30;
    await runWorkspaceAdminAction(
      (request) => requestRevokeAdminRiskSessions(staleDays, request.controller.signal),
      (result) => `Revoked ${result.revoked} of ${result.matched} risk sessions; ${result.remainingRiskSessionCount} remain`
    );
  }

  async function pruneExpiredPasswordResets() {
    await runWorkspaceAdminAction(
      (request) => requestPruneExpiredPasswordResets(request.controller.signal),
      (result) => `Pruned ${result.pruned} of ${result.matched} expired password resets; ${result.expiredRemaining} remain`
    );
  }

  async function retryAdminEmail(email: EmailOutboxMessage) {
    await runWorkspaceAdminAction(
      (request) => requestRetryAdminEmail(email, request.controller.signal),
      (retried) => `Email to ${retried.to} is ${retried.status}`
    );
  }

  async function retryAllAdminEmails() {
    await runWorkspaceAdminAction(
      (request) => requestRetryAllAdminEmails(request.controller.signal),
      (result) => `Retried ${result.retried} emails; ${result.delivered} delivered, ${result.failed} failed, ${result.skipped} skipped`
    );
  }

  async function retryAdminAiToolCall(toolCallId: string, toolName: string) {
    await runWorkspaceAdminAction((request) => requestRetryAdminAiToolCall(toolCallId, request.controller.signal), (result) => `Retried ${result.retried} ${toolName} call; ${result.completed} completed, ${result.failed} failed, ${result.skipped} skipped`);
  }

  async function failStaleAiThreads() {
    await runWorkspaceAdminAction((request) => failStaleAdminAiThreads(request.controller.signal), (result) => `Marked ${result.updated} of ${result.matched} stale AI threads failed`);
  }

  async function failStaleAiToolCalls() {
    await runWorkspaceAdminAction((request) => failStaleAdminAiToolCalls(request.controller.signal), (result) => `Marked ${result.updated} of ${result.matched} stale AI tool calls failed`);
  }

  async function rejectStaleAiProposals(includeApproved = false) {
    await runWorkspaceAdminAction((request) => rejectStaleAdminAiProposals(includeApproved, request.controller.signal), (result) => `Rejected ${result.updated} of ${result.matched} stale ${includeApproved ? "approved" : "pending"} AI proposals`);
  }

  async function cleanupStoredAssetBytes() {
    await runWorkspaceAdminAction(
      (request) => cleanupAdminStoredAssets(request.controller.signal),
      (result) => `Cleaned ${result.deleted} asset objects, marked ${result.missingMarked} missing, skipped ${result.skipped}, failed ${result.failed}`
    );
  }

  async function migrateStoredAssetBytes() {
    await runWorkspaceAdminAction(
      (request) => migrateAdminStoredAssets(request.controller.signal),
      (result) => `Migrated ${result.migrated} assets to ${result.targetProvider}, skipped ${result.skipped}, failed ${result.failed}`
    );
  }

  async function purgeAssetCdnCache(assetId: string, assetName: string, assetUpdatedAt: string) {
    await runWorkspaceAdminAction(
      (request) => purgeAdminAssetCdnCache(
        { assetId, updatedAt: assetUpdatedAt },
        "Purged from admin console",
        request.controller.signal
      ),
      (result) => `${assetName} CDN purge ${result.status}`
    );
  }

  async function quarantineAssetIntegrityFailures() {
    await runWorkspaceAdminAction(
      (request) => quarantineAdminAssetIntegrityFailures("Archived from admin integrity console", request.controller.signal),
      (result) => `Archived ${result.archived} broken ${result.archived === 1 ? "asset" : "assets"}, skipped ${result.skipped}, failed ${result.failed}`,
      { refreshWorkspace: true }
    );
  }

  async function updatePluginReview(review: AdminPluginReviewInfo, status: PluginReviewStatus) {
    await runWorkspaceAdminAction(
      (request) => updateAdminPluginReview(review, status, request.controller.signal),
      () => `${review.plugin.name} ${status}`,
      { refreshWorkspace: true }
    );
  }

  async function syncAdminPluginRegistries() {
    const expectedRegistryRevision = registryRevision;
    if (!expectedRegistryRevision) throw new Error("Refresh server administration before synchronizing plugin registries.");
    await runWorkspaceAdminAction(
      (request) => syncAdminPluginRegistry(expectedRegistryRevision, request.controller.signal),
      (result) => `Synced ${result.registries.length} registries and imported ${result.plugins.length} plugin packages`,
      { refreshWorkspace: true }
    );
  }

  async function createScimGroupRoleMapping(input: AdminScimGroupRoleMappingInput) {
    const scope = `admin-scim-mapping:create:${input.campaignId}`;
    const attempt = beginAppendMutation(scope, input);
    await runWorkspaceAdminAction(
      async (request) => {
        const result = await createAdminScimGroupRoleMapping(input, { signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey });
        completeAppendMutation(scope, attempt);
        return result;
      },
      (result) => `Mapped ${scimMappingLabel(result.mapping)} with ${result.sync.createdMemberships} created, ${result.sync.updatedMemberships} updated`,
      { refreshWorkspace: true }
    );
  }

  async function deleteScimGroupRoleMapping(mapping: AdminScimGroupRoleMapping) {
    const scope = `admin-scim-mapping:delete:${mapping.id}`;
    const attempt = beginAppendMutation(scope, { expectedUpdatedAt: mapping.updatedAt, preparedTargetSetHash: mapping.targetSetHash });
    await runWorkspaceAdminAction(
      async (request) => {
        const result = await deleteAdminScimGroupRoleMapping(mapping, { signal: request.controller.signal, idempotencyKey: attempt.idempotencyKey });
        completeAppendMutation(scope, attempt);
        return result;
      },
      (result) => `Removed ${scimMappingLabel(mapping)} and ${result.removedMemberships} sourced memberships`,
      { refreshWorkspace: true }
    );
  }

  const adminPanel = hasAccess && !blankCanvasDemoOpen && workspaceMode === "manage" && manageCategory === "serverAdmin" ? (
    <DeferredPanel label="server administration">
      <LazyAdminPanel
        key={scope}
        admin={adminSnapshot}
        campaigns={snapshot.campaigns}
        systems={snapshot.systems}
        workspaceDefaults={snapshot.workspaceDefaults}
        organizationMembers={snapshot.organizationMembers}
        currentUserId={currentUserId}
        workspaceKey={`${campaignId}:${currentUserId}`}
        status={refreshMessage ?? adminStatus}
        onRefresh={refreshAdmin}
        onDisableUser={disableAdminUser}
        onEnableUser={enableAdminUser}
        onRequireReset={requireAdminPasswordReset}
        onIssueReset={issueAdminPasswordReset}
        onRevokeUserSessions={revokeAdminUserSessions}
        onRevokeSession={revokeAdminSession}
        onRevokeRiskSessions={revokeAdminRiskSessions}
        onPruneExpiredPasswordResets={pruneExpiredPasswordResets}
        onRetryEmail={retryAdminEmail}
        onRetryAllEmails={retryAllAdminEmails}
        onRetryAiToolCall={retryAdminAiToolCall}
        onFailStaleAiThreads={failStaleAiThreads}
        onFailStaleAiToolCalls={failStaleAiToolCalls}
        onRejectStaleAiProposals={rejectStaleAiProposals}
        onCleanupStoredAssetBytes={cleanupStoredAssetBytes}
        onMigrateStoredAssetBytes={migrateStoredAssetBytes}
        onQuarantineAssetIntegrityFailures={quarantineAssetIntegrityFailures}
        onPurgeAssetCdnCache={purgeAssetCdnCache}
        onUpdatePluginReview={updatePluginReview}
        onSyncPluginRegistries={syncAdminPluginRegistries}
        onUpdateWorkspaceDefaults={updateOrganizationWorkspaceDefaults}
        onAddOrganizationMember={addOrganizationMember}
        onUpdateOrganizationMember={updateOrganizationMember}
        onRemoveOrganizationMember={deleteOrganizationMember}
        onCreateScimMapping={createScimGroupRoleMapping}
        onDeleteScimMapping={deleteScimGroupRoleMapping}
      />
    </DeferredPanel>
  ) : null;

  const adminSynced = Boolean(adminSnapshot) && !refreshMessage;
  return { adminPanel, adminSynced, registryRevision, clearAdminState, clearAdminSnapshot };
}
