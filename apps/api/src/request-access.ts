import {
  type AuditLog, type CampaignMember, createTimestamped, type EngineState, hasPermission, nowIso, type OrganizationMember,
  type OrganizationMemberRole, type OrganizationWorkspace, type PermissionName, permissionsForRole, type Scene, type User,
  type UserSession,
} from "@open-tabletop/core";
import type { FastifyReply, FastifyRequest } from "fastify";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { hashSessionToken } from "./app-values.js";
import { sessionTtlDays } from "./auth-links.js";
import { legacyUserHeaderEnabled, publicAuthRuntimeConfig, serverAdminUserIds } from "./auth-runtime-config.js";
import { proxyClientIdentity, trustedProxyHopsFromEnv } from "./auth-security.js";
import { canCampaign, canScenePermission } from "./campaign-record-access.js";
import type { RealtimeClient } from "./realtime.js";
import { forbidden, unauthorized } from "./route-errors.js";
import { envBoolean } from "./runtime-settings.js";
import {
  clearSessionCookieHeader, sessionCookieHeader, type SessionCredential, sessionCredentialFromRequest,
} from "./session-transport-auth.js";
import type { StateStore } from "./store.js";
import { DEFAULT_SYSTEM_ID } from "./system-catalog.js";
import { isDisabledUser } from "./user-profile.js";
import type { WorkerJobExecution } from "./worker-route-access.js";

export const loginThrottleDecisionSymbol = Symbol("otte.loginThrottleDecision");

export const operationsRequestStartedAtSymbol = Symbol("otte.operationsRequestStartedAt");

export const legacyUserHeaderAuditScopes = new AsyncLocalStorage<Set<string>>();

export const ALL_PERMISSIONS: PermissionName[] = ["campaign.read", "campaign.update", "campaign.delete", "world.read", "world.create", "world.update", "world.delete", "scene.read", "scene.create", "scene.update", "scene.delete", "scene.activate", "token.read", "token.create", "token.update", "token.move", "token.delete", "token.reveal", "actor.read", "actor.create", "actor.update", "actor.delete", "actor.readPrivate", "actor.updateOwned", "journal.read", "journal.readSecret", "journal.create", "journal.update", "journal.delete", "handout.read", "handout.readSecret", "handout.create", "handout.update", "handout.delete", "chat.read", "chat.write", "chat.moderate", "combat.manage", "plugin.install", "plugin.configure", "dice.roll", "ai.use", "ai.readPublicMemory", "ai.readGmMemory", "ai.proposeChanges", "ai.applyChanges"];

export function activeOrganizationIdForUser(store: StateStore, userId: string, requestedOrganizationId?: string): string | undefined {
  return selectedOrganization(store, userId, requestedOrganizationId)?.id;
}

export function permissionsForUser(store: StateStore, userId: string, campaignId: string): PermissionName[] {
  return ALL_PERMISSIONS.filter((permission) => canCampaign(store, userId, campaignId, permission));
}

function defaultOrganizationWorkspaceInput(ownerUserId: string): Omit<OrganizationWorkspace, "id" | "createdAt" | "updatedAt"> {
  return { name: "Default Workspace", ownerUserId, defaultSystemId: DEFAULT_SYSTEM_ID, defaultCampaignVisibility: "private", defaultPermissionTemplate: "standard", defaultInviteRole: "player", defaultSceneName: "Opening Scene", defaultSceneFolder: "session-0", defaultSceneWidth: 1200, defaultSceneHeight: 800, defaultSceneGridSize: 50, onboardingTitle: "Welcome to the Table", onboardingBody: "Use this handout for table rules, safety notes, and first-session goals." };
}

export function createOrganizationWorkspace(ownerUserId: string, input: Partial<Omit<OrganizationWorkspace, "id" | "ownerUserId" | "createdAt" | "updatedAt">> = {}): OrganizationWorkspace {
  return createTimestamped("org", { ...defaultOrganizationWorkspaceInput(ownerUserId), ...input, ownerUserId }) satisfies OrganizationWorkspace;
}

export function createOrganizationMember(organizationId: string, userId: string, role: OrganizationMemberRole): OrganizationMember {
  return createTimestamped("orgmem", { organizationId, userId, role }) satisfies OrganizationMember;
}

export function ensureOrganizationOwnerMember(store: StateStore, workspace: OrganizationWorkspace): void {
  const state = store.state as EngineState & { organizationMembers?: OrganizationMember[] };
  state.organizationMembers ??= [];
  const existing = state.organizationMembers.find((member) => member.organizationId === workspace.id && member.userId === workspace.ownerUserId);
  if (!existing) state.organizationMembers.push(createOrganizationMember(workspace.id, workspace.ownerUserId, "owner"));
}

export function organizationWorkspaceRecordForRequest(store: StateStore, userId: string, headers: Record<string, string | string[] | undefined>): OrganizationWorkspace {
  const session = sessionFromRequest(store, undefined, headers);
  return organizationWorkspaceRecordForUser(store, userId, session?.activeOrganizationId);
}

// Older SQLite stores loaded each collection in ID order. Keep that default
// for unpinned sessions without sorting records or changing history order.
function firstWorkspaceByRecordId<T extends { id: string }>(rows: readonly T[], resolveWorkspace: (row: T) => OrganizationWorkspace | undefined) {
  let firstId: string | undefined;
  let selected: OrganizationWorkspace | undefined;
  for (const row of rows) {
    if (firstId !== undefined && row.id >= firstId) continue;
    const workspace = resolveWorkspace(row);
    if (!workspace) continue;
    firstId = row.id;
    selected = workspace;
  }
  return selected;
}

function selectedOrganization(store: StateStore, userId: string, requestedId?: string): OrganizationWorkspace | undefined {
  const { organizations = [], organizationMembers = [], members, campaigns } = store.state;
  const workspace = (id?: string) => id ? organizations.find((row) => row.id === id) : undefined;
  const requested = workspace(requestedId);
  if (requested && canAccessOrganization(store, requested.id, userId)) return requested;
  return firstWorkspaceByRecordId(organizations, (row) => row.ownerUserId === userId ? row : undefined)
    ?? firstWorkspaceByRecordId(organizationMembers, (row) => row.userId === userId ? workspace(row.organizationId) : undefined)
    ?? firstWorkspaceByRecordId(members, (row) => {
      if (row.userId !== userId) return;
      return workspace(campaigns.find((campaign) => campaign.id === row.campaignId)?.organizationId);
    });
}

export function organizationWorkspaceRecordForUser(store: StateStore, userId: string, activeOrganizationId?: string): OrganizationWorkspace {
  const selected = selectedOrganization(store, userId, activeOrganizationId);
  const workspace = selected ?? createOrganizationWorkspace(userId);
  if (!selected) (store.state.organizations ??= []).push(workspace);
  if (workspace.ownerUserId === userId || workspace.id === activeOrganizationId) ensureOrganizationOwnerMember(store, workspace);
  return workspace;
}

export function canAccessOrganization(store: StateStore, organizationId: string, userId: string): boolean {
  const state = store.state as EngineState & { organizations?: OrganizationWorkspace[]; organizationMembers?: OrganizationMember[] };
  return Boolean(state.organizations?.some((workspace) => workspace.id === organizationId && workspace.ownerUserId === userId) || state.organizationMembers?.some((member) => member.organizationId === organizationId && member.userId === userId));
}

export function realtimeClientAuthorizationIsCurrent(store: StateStore, client: RealtimeClient): boolean {
  if (!client.userId || !client.campaignId || !isActiveUserId(store, client.userId)) return false;
  if (!canCampaign(store, client.userId, client.campaignId, "campaign.read")) return false;
  if (!client.sessionId) return true;
  const session = store.state.sessions.find((candidate) => candidate.id === client.sessionId && candidate.userId === client.userId && Date.parse(candidate.expiresAt) > Date.now());
  if (!session) return false;
  const campaign = store.state.campaigns.find((candidate) => candidate.id === client.campaignId);
  if (!campaign) return false;
  return !campaign.organizationId || activeOrganizationIdForUser(store, client.userId, session.activeOrganizationId) === campaign.organizationId;
}

export function memberSessionInfo(store: StateStore, member: CampaignMember): CampaignMember & { user: Pick<User, "id" | "displayName" | "email">; active: boolean; permissions: PermissionName[] } {
  const user = store.state.users.find((item) => item.id === member.userId);
  const grantPermissions = store.state.permissionGrants
    .filter((grant) => {
      if (grant.campaignId !== member.campaignId) return false;
      if (grant.expiresAt && Date.parse(grant.expiresAt) <= Date.now()) return false;
      if (grant.subjectType === "user" && grant.subjectId === member.userId) return true;
      return grant.subjectType === "role" && grant.subjectId === member.role;
    })
    .flatMap((grant) => grant.permissions);
  return { ...member, user: { id: member.userId, displayName: user?.displayName ?? member.userId, email: user?.email }, active: Boolean(user && !user.disabledAt), permissions: [...new Set([...permissionsForRole(member.role), ...grantPermissions])] };
}

export function authenticationClientIp(request: FastifyRequest): string {
  return proxyClientIdentity({
    remoteAddress: request.socket.remoteAddress,
    forwardedFor: request.headers["x-forwarded-for"],
    trustedProxyHops: trustedProxyHopsFromEnv(),
    relay: {
      clientId: request.headers["x-otte-relay-client"],
      proof: request.headers["x-otte-relay-client-proof"],
      secret: process.env.OTTE_RELAY_CLIENT_SECRET,
    },
  }).ip;
}

export function sessionCookieSecure(): boolean {
  const secure = envBoolean("OTTE_SESSION_COOKIE_SECURE", process.env.NODE_ENV === "production");
  if (process.env.NODE_ENV === "production" && !secure && !envBoolean("OTTE_ALLOW_INSECURE_LOCAL_SESSION_COOKIE", false)) return true;
  return secure;
}

export function attachSessionCookie(reply: FastifyReply, token: string, session: UserSession): void {
  const maxAgeSeconds = Math.max(60, Math.floor((Date.parse(session.expiresAt) - Date.now()) / 1_000));
  appendSetCookie(reply, sessionCookieHeader(token, { secure: sessionCookieSecure(), maxAgeSeconds }));
  reply.header("x-otte-session-transport", "cookie");
  reply.header("cache-control", "no-store");
}

export function sessionCookieDeferred(headers: Record<string, string | string[] | undefined>): boolean {
  const value = headers["x-otte-defer-session-cookie"];
  return !Array.isArray(value) && value === "1";
}

export function markSessionCookieDeferred(reply: FastifyReply): void {
  reply.header("x-otte-session-transport", "deferred");
  reply.header("cache-control", "no-store");
}

export function deferSessionCookieActivation(session: UserSession): void {
  session.deferredCookieSessionExpiresAt = session.expiresAt;
  session.expiresAt = new Date(Math.min(Date.parse(session.expiresAt), Date.now() + 5 * 60 * 1_000)).toISOString();
  session.updatedAt = nowIso();
}

export function clearSessionCookie(reply: FastifyReply): void {
  const secure = sessionCookieSecure();
  appendSetCookie(reply, clearSessionCookieHeader({ secure }));
  appendSetCookie(reply, clearSessionCookieHeader({ secure: !secure }));
  reply.header("cache-control", "no-store");
}

export function appendSetCookie(reply: FastifyReply, value: string): void {
  const existing = reply.getHeader("set-cookie");
  const values = existing === undefined ? [] : Array.isArray(existing) ? existing.map(String) : [String(existing)];
  reply.header("set-cookie", [...values, value]);
}

export function workerExecutionUserId(store: StateStore, reply: FastifyReply, execution: WorkerJobExecution): string | FastifyReply {
  const userId = execution.job.createdByUserId;
  if (!userId || !isActiveUserId(store, userId)) return forbidden(reply, "Worker job creator is unavailable");
  return userId;
}

export function currentUserId(store: StateStore, headers: Record<string, string | string[] | undefined>): string | undefined {
  const credential = sessionCredentialFromRequest(undefined, headers);
  const session = sessionFromCredential(store, credential);
  if (session && isActiveUserId(store, session.userId)) return session.userId;
  if (credential.status !== "none") return undefined;
  const header = headers["x-user-id"];
  const userId = Array.isArray(header) ? header[0] : header;
  if (!legacyUserHeaderEnabled()) {
    if (userId) appendLegacyUserHeaderAuditLog(store, userId, "header", "blocked");
    return undefined;
  }
  if (userId && isActiveUserId(store, userId)) {
    appendLegacyUserHeaderAuditLog(store, userId, "header", "accepted");
    return userId;
  }
  return undefined;
}

/** Authentication-only lookup for paths that cannot mutate session or audit state. */
export function currentUserIdWithoutSessionTouch(store: StateStore, headers: Record<string, string | string[] | undefined>, requestUrl?: string): string | undefined {
  const credential = sessionCredentialFromRequest(requestUrl, headers);
  const session = findSessionFromCredential(store, credential);
  if (session && isActiveUserId(store, session.userId)) return session.userId;
  if (credential.status !== "none" || !legacyUserHeaderEnabled()) return undefined;
  const url = new URL(requestUrl ?? "/", "http://localhost");
  const queryUserId = url.searchParams.get("userId");
  const header = headers["x-user-id"];
  const userId = Array.isArray(header) ? header[0] : header;
  if (queryUserId && isActiveUserId(store, queryUserId)) return queryUserId;
  return userId && isActiveUserId(store, userId) ? userId : undefined;
}

export function userIdFromRequest(store: StateStore, requestUrl: string | undefined, headers: Record<string, string | string[] | undefined>): string | undefined {
  const credential = sessionCredentialFromRequest(requestUrl, headers);
  const session = sessionFromCredential(store, credential);
  if (session && isActiveUserId(store, session.userId)) return session.userId;
  if (credential.status !== "none") return undefined;
  const url = new URL(requestUrl ?? "/api/v1/realtime", "http://localhost");
  const queryUserId = url.searchParams.get("userId");
  const header = headers["x-user-id"];
  const headerUserId = Array.isArray(header) ? header[0] : header;
  if (!legacyUserHeaderEnabled()) {
    if (queryUserId) appendLegacyUserHeaderAuditLog(store, queryUserId, "query", "blocked");
    else if (headerUserId) appendLegacyUserHeaderAuditLog(store, headerUserId, "header", "blocked");
    return undefined;
  }
  if (queryUserId && isActiveUserId(store, queryUserId)) {
    appendLegacyUserHeaderAuditLog(store, queryUserId, "query", "accepted");
    return queryUserId;
  }
  if (headerUserId && isActiveUserId(store, headerUserId)) {
    appendLegacyUserHeaderAuditLog(store, headerUserId, "header", "accepted");
    return headerUserId;
  }
  return undefined;
}

export function createUserSession(store: StateStore, userId: string): { token: string; session: UserSession } {
  const token = `ots_${randomBytes(32).toString("base64url")}`;
  const now = nowIso();
  const expiresAt = new Date(Date.now() + sessionTtlDays() * 24 * 60 * 60 * 1000).toISOString();
  const session = createTimestamped("sess", { userId, tokenHash: hashSessionToken(token), expiresAt, lastSeenAt: now }) satisfies UserSession;
  store.state.sessions.push(session);
  return { token, session };
}

function appendLegacyUserHeaderAuditLog(store: StateStore, userId: string, source: "header" | "query", status: "accepted" | "blocked"): void {
  const scope = legacyUserHeaderAuditScopes.getStore();
  const auditKey = `${source}:${status}:${userId}`;
  if (scope?.has(auditKey)) return;
  scope?.add(auditKey);
  store.state.auditLogs.push(createTimestamped("audit", { actorUserId: status === "accepted" ? userId : undefined, actorType: "user" as const, action: "auth.legacyUserHeader", targetType: "auth_compatibility", targetId: userId, after: { source, status, mode: publicAuthRuntimeConfig(store).legacyUserHeader.mode } }) satisfies AuditLog);
}

export function appendAuthLoginFailureAudit(store: StateStore, input: { userId?: string; reason: string; statusCode: number }): void {
  store.state.auditLogs.push(createTimestamped("audit", { actorUserId: input.userId, actorType: "user" as const, action: "auth.login.failed", targetType: "auth_login", targetId: input.userId, after: { userKnown: Boolean(input.userId), reason: input.reason, statusCode: input.statusCode } }) satisfies AuditLog);
}

export function sessionFromRequest(store: StateStore, requestUrl: string | undefined, headers: Record<string, string | string[] | undefined>): UserSession | undefined {
  return sessionFromCredential(store, sessionCredentialFromRequest(requestUrl, headers));
}

function sessionFromCredential(store: StateStore, credential: SessionCredential): UserSession | undefined {
  const session = findSessionFromCredential(store, credential);
  if (!session) return undefined;
  const now = Date.now();
  const previousLastSeenAt = Date.parse(session.lastSeenAt);
  if (!Number.isFinite(previousLastSeenAt) || now - previousLastSeenAt >= SESSION_LAST_SEEN_PERSIST_INTERVAL_MS) {
    session.lastSeenAt = new Date(now).toISOString();
    store.save();
  }
  return session;
}

// Only the MCP transport enters this scope. Internal API calls inherit it,
// while the same bearer on a public REST route can never resolve a session.
export const mcpBearerScope = new AsyncLocalStorage<string>();

export function findSessionFromCredential(store: StateStore, credential: SessionCredential): UserSession | undefined {
  if (credential.status !== "valid") return undefined;
  const tokenHash = hashSessionToken(credential.token);
  const now = Date.now();
  if (credential.token.startsWith("otm_")) {
    if (credential.source !== "authorization" || mcpBearerScope.getStore() !== tokenHash) return undefined;
    return store.state.sessions.find(session => Date.parse(session.expiresAt) > now &&
      session.mcpGrants?.some(grant => grant.tokenHash === tokenHash && Date.parse(grant.expiresAt) > now &&
        grant.organizationId === activeOrganizationIdForUser(store, session.userId, session.activeOrganizationId)));
  }
  return store.state.sessions.find((item) => Date.parse(item.expiresAt) > now && item.tokenHash === tokenHash);
}

export const SESSION_LAST_SEEN_PERSIST_INTERVAL_MS = 60_000;

export function sessionTokenFromRequest(requestUrl: string | undefined, headers: Record<string, string | string[] | undefined>): string | undefined {
  const credential = sessionCredentialFromRequest(requestUrl, headers);
  return credential.status === "valid" ? credential.token : undefined;
}

export function headersWithRequestSessionToken(requestUrl: string | undefined, headers: Record<string, string | string[] | undefined>): Record<string, string | string[] | undefined> {
  const token = sessionTokenFromRequest(requestUrl, headers);
  if (!token) return headers;
  return { ...headers, "x-session-token": token };
}

export function pruneExpiredSessions(store: StateStore): void {
  const now = Date.now();
  store.state.sessions = store.state.sessions.filter((session) => Date.parse(session.expiresAt) > now);
}

export function revokeSessionFamily(store: StateStore, session: UserSession): Set<string> {
  const rootSessionId = session.cookieUpgradeParentSessionId ?? session.id;
  const revokedSessionIds = new Set(
    store.state.sessions
      .filter((candidate) => candidate.id === rootSessionId || candidate.cookieUpgradeParentSessionId === rootSessionId)
      .map((candidate) => candidate.id),
  );
  store.state.sessions = store.state.sessions.filter((candidate) => !revokedSessionIds.has(candidate.id));
  return revokedSessionIds;
}

export function requireUser(store: StateStore, reply: FastifyReply, headers: Record<string, string | string[] | undefined>): string | FastifyReply {
  const userId = currentUserId(store, headers);
  if (!userId) return unauthorized(reply, "Missing session token");
  const user = store.state.users.find((item) => item.id === userId);
  if (!user) return unauthorized(reply, "Unknown user session");
  if (isDisabledUser(user)) return forbidden(reply, "User account is disabled");
  return userId;
}

export function requireSessionUser(store: StateStore, reply: FastifyReply, headers: Record<string, string | string[] | undefined>): { session: UserSession; user: User } | FastifyReply {
  const session = sessionFromRequest(store, undefined, headers);
  if (!session) return unauthorized(reply, "Missing session token");
  const user = store.state.users.find((item) => item.id === session.userId);
  if (!user) return unauthorized(reply, "Unknown user session");
  if (isDisabledUser(user)) return forbidden(reply, "User account is disabled");
  return { session, user };
}

export function requireServerAdmin(store: StateStore, reply: FastifyReply, headers: Record<string, string | string[] | undefined>): string | FastifyReply {
  const userId = requireUser(store, reply, headers);
  if (typeof userId !== "string") return userId;
  if (!isServerAdminUser(store, userId)) return forbidden(reply, "Server admin access required");
  return userId;
}

export function isServerAdminUser(store: StateStore, userId: string): boolean {
  return isServerAdminUserId(userId) || Boolean(store.state.users.find((user) => user.id === userId && user.serverAdmin && !isDisabledUser(user)));
}

function isServerAdminUserId(userId: string): boolean {
  return serverAdminUserIds().has(userId);
}

export function isActiveUserId(store: StateStore, userId: string): boolean {
  const user = store.state.users.find((item) => item.id === userId);
  return Boolean(user && !isDisabledUser(user));
}

export function requireCampaignPermission(store: StateStore, reply: FastifyReply, headers: Record<string, string | string[] | undefined>, campaignId: string, permission: PermissionName): true | FastifyReply {
  const userId = requireUser(store, reply, headers);
  if (typeof userId !== "string") return userId;
  return requireCampaignPermissionForUser(store, reply, headers, userId, campaignId, permission);
}

export function requireTableDisplayAccess(store: StateStore, reply: FastifyReply, headers: Record<string, string | string[] | undefined>, userId: string, campaignId: string): true | FastifyReply {
  if (!store.state.members.some((member) => member.userId === userId && member.campaignId === campaignId)) {
    return forbidden(reply, "Table display requires campaign membership");
  }
  for (const permission of ["campaign.update", "scene.update", "scene.read", "token.read"] as const) {
    const allowed = requireCampaignPermissionForUser(store, reply, headers, userId, campaignId, permission);
    if (allowed !== true) return allowed;
  }
  return true;
}

export function requireCampaignPermissionForUser(store: StateStore, reply: FastifyReply, headers: Record<string, string | string[] | undefined>, userId: string, campaignId: string, permission: PermissionName): true | FastifyReply {
  const activeOrganization = requireCampaignActiveOrganization(store, reply, headers, userId, campaignId);
  if (activeOrganization !== true) return activeOrganization;
  if (!hasPermission({ userId, campaignId, permission, members: store.state.members, grants: store.state.permissionGrants })) {
    return forbidden(reply, `Missing permission: ${permission}`);
  }
  return true;
}

export function requireCampaignActiveOrganization(store: StateStore, reply: FastifyReply, headers: Record<string, string | string[] | undefined>, userId: string, campaignId: string): true | FastifyReply {
  if (!campaignActiveOrganizationAllowed(store, headers, userId, campaignId)) return forbidden(reply, "Campaign belongs to a different active organization");
  return true;
}

function campaignActiveOrganizationAllowed(store: StateStore, headers: Record<string, string | string[] | undefined>, userId: string, campaignId: string): boolean {
  const campaign = store.state.campaigns.find((item) => item.id === campaignId);
  if (!campaign?.organizationId) return true;
  const workspace = organizationWorkspaceRecordForRequest(store, userId, headers);
  return workspace.id === campaign.organizationId;
}

export function campaignArchiveImportOperationUpdateAllowedForUser(store: StateStore, headers: Record<string, string | string[] | undefined>, userId: string, campaignIds: string[]): boolean {
  return campaignIds.every((campaignId) => campaignActiveOrganizationAllowed(store, headers, userId, campaignId) && canCampaign(store, userId, campaignId, "campaign.update"));
}

export function requireCampaignArchiveImportOperationUpdatePermission(store: StateStore, reply: FastifyReply, headers: Record<string, string | string[] | undefined>, userId: string, campaignIds: string[]): true | FastifyReply {
  for (const campaignId of campaignIds) {
    const allowed = requireCampaignPermissionForUser(store, reply, headers, userId, campaignId, "campaign.update");
    if (allowed !== true) return allowed;
  }
  return true;
}

export function requireScenePermission(store: StateStore, reply: FastifyReply, headers: Record<string, string | string[] | undefined>, scene: Scene, permission: PermissionName): true | FastifyReply {
  const userId = requireUser(store, reply, headers);
  if (typeof userId !== "string") return userId;
  const activeOrganization = requireCampaignActiveOrganization(store, reply, headers, userId, scene.campaignId);
  if (activeOrganization !== true) return activeOrganization;
  return canScenePermission(store, userId, scene, permission) ? true : forbidden(reply, `Missing permission: ${permission}`);
}
