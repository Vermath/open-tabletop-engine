import type { McpGrant } from "@open-tabletop/api-contracts";
import { canManageOrganization } from "./organizations.js";
import { isServerAdminUser } from "./request-access.js";
import type { StateStore } from "./store.js";

type Access = "signedIn" | NonNullable<McpGrant["administration"]>;

// These are independent of a particular campaign. No account credentials,
// session minting, worker leases, storage restores or provider sign-ins.
export const workspaceTools = new Map<string, [string, Access, string]>([
  ["create_campaign", ["postCampaigns", "signedIn", "Create a campaign as its owner in your current workspace."]],
  ["workspace_defaults", ["getOrganizationWorkspaceDefaults", "signedIn", "Read defaults for new campaigns in the current workspace."]],
  ["workspace_members", ["getOrganizationMembers", "signedIn", "Read the current workspace roster."]],
  ["workspace_invites", ["getOrganizationInvites", "workspace", "Read the current workspace's invitations."]],
  ["workspace_add_member", ["postOrganizationMembers", "workspace", "Add an existing user to this workspace."]],
  ["workspace_update_member", ["patchOrganizationMembersMemberId", "workspace", "Change a workspace member's role."]],
  ["workspace_remove_member", ["deleteOrganizationMembersMemberId", "workspace", "Remove a workspace member and their campaign memberships."]],
  ["admin_set_defaults", ["patchOrganizationWorkspaceDefaults", "server", "Change the active workspace's defaults."]],
  ["admin_users", ["getAdminUsers", "server", "List server accounts and status."]],
  ["admin_update_user", ["patchAdminUsersUserId", "server", "Update a user's server account and access."]],
  ["admin_sessions", ["getAdminSessions", "server", "List active server sessions."]],
  ["admin_revoke_session", ["deleteAdminSessionsSessionId", "server", "Revoke the specified server session."]],
  ["admin_session_risk", ["getAdminSessionsRisk", "server", "Review server session risk."]],
  ["admin_revoke_risky_sessions", ["postAdminSessionsRiskRevoke", "server", "Revoke reviewed high-risk sessions."]],
  ["admin_audit", ["getAdminAuditLogs", "server", "Inspect the server audit trail."]],
  ["admin_jobs", ["getAdminJobs", "server", "List server jobs."]],
  ["admin_job", ["getAdminJobsJobId", "server", "Read a job and its current state."]],
  ["admin_retry_job", ["postAdminJobsJobIdRetry", "server", "Retry a failed job."]],
  ["admin_cancel_job", ["postAdminJobsJobIdCancel", "server", "Cancel a server job."]],
  ["admin_operations", ["getAdminOperationsMetrics", "server", "Read operational metrics for this server."]],
  ["admin_ai_operations", ["getAdminAiOperations", "server", "Read AI operational status."]],
  ["admin_ai_policy", ["getAdminAiPolicy", "server", "Read installation-wide AI policy."]],
  ["admin_update_ai_policy", ["patchAdminAiPolicy", "server", "Change installation-wide AI policy."]],
  ["admin_ai_evaluations", ["getAdminAiEvaluations", "server", "Read AI evaluations across campaigns."]],
  ["admin_plugin_reviews", ["getAdminPluginsReviews", "server", "List plugin trust reviews."]],
  ["admin_review_plugin", ["patchAdminPluginsReviewsReviewKey", "server", "Update a plugin trust review."]],
  ["admin_plugins", ["getAdminPluginsOperations", "server", "Read plugin operation diagnostics."]],
  ["admin_systems", ["getAdminSystemsOperations", "server", "Read installed rules system status."]],
  ["admin_rendering", ["getAdminRenderingOperations", "server", "Read rendering diagnostics."]],
  ["admin_asset_storage", ["getAdminAssetsStorage", "server", "Inspect asset storage."]],
  ["admin_asset_integrity", ["getAdminAssetsIntegrity", "server", "Review asset integrity."]],
  ["admin_storage", ["getAdminStorageOperations", "server", "Inspect server storage health."]],
  ["admin_retention", ["getAdminRetentionOperations", "server", "Review retention policy and eligible records."]],
]);

export function workspaceAccess(store: StateStore, userId: string, organizationId: string | undefined, administration: unknown) {
  const server = administration === "server" && isServerAdminUser(store, userId);
  const workspace = organizationId !== undefined && (server || administration === "workspace") && canManageOrganization(store, organizationId, userId);
  return (access: Access) => access === "signedIn" || (access === "server" ? server : workspace);
}
