/** Campaign members, ownership and invites. */
import {
  type CampaignInvite, type CampaignMember, type CampaignPresence, createEvent, createTimestamped, type EngineEvent, type EngineState, nowIso,
  type OrganizationMember, type User, type UserRole,
} from "@open-tabletop/core";
import type { FastifyInstance } from "fastify";
import { type InviteCredentials, inviteAuthenticationUsesExplicitCredentials, prepareInviteAuthentication, verifyLoginMfa } from "./account-auth.js";
import { publicSession } from "./admin-identity-operations.js";
import type { CampaignOwnershipTransferBody } from "./ai-threads.js";
import { flushStore, hashSessionToken } from "./app-values.js";
import { BoundedPasswordVerifier, LoginAttemptThrottle } from "./auth-security.js";
import { canCampaign } from "./campaign-record-access.js";
import {
  assignableInviteRole, campaignMemberList, canManageOrganization, createCampaignInvite, publicCampaignMember, publicInvite,
  updateCampaignMemberRole,
} from "./organizations.js";
import {
  appendAuthLoginFailureAudit, attachSessionCookie, authenticationClientIp, canAccessOrganization, createOrganizationMember,
  createUserSession, currentUserId, deferSessionCookieActivation, findSessionFromCredential, isActiveUserId, isServerAdminUser, markSessionCookieDeferred,
  memberSessionInfo, requireCampaignActiveOrganization, requireCampaignPermission, requireUser, sessionCookieDeferred,
} from "./request-access.js";
import { DurableMutationCoordinator, type EngineEventDispatchOptions, runPhasedAuthMutation } from "./request-durability.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, forbidden, notFound, unauthorized } from "./route-errors.js";
import { normalizeNonEmptyString, opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import { sessionCredentialFromRequest } from "./session-transport-auth.js";
import type { StateStore } from "./store.js";
import { isDisabledUser, normalizeEmail, publicUser } from "./user-profile.js";

export interface CampaignMemberRouteDependencies {
  store: StateStore;
  campaignPresence: (campaignId: string, viewerId: string) => CampaignPresence[];
  broadcast: (event: EngineEvent, options?: EngineEventDispatchOptions) => void;
  loginAttemptThrottle: LoginAttemptThrottle;
  durableMutations: DurableMutationCoordinator;
  passwordVerifier: BoundedPasswordVerifier;
}

export function registerCampaignMemberRoutes(
  app: FastifyInstance,
  { store, campaignPresence, broadcast, loginAttemptThrottle, durableMutations, passwordVerifier }: CampaignMemberRouteDependencies,
): void {
  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/members", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    // SCIM sources name identity-provider groups and mappings; only campaign managers need them.
    const includeSource = canCampaign(store, currentUserId(store, request.headers)!, request.params.campaignId, "campaign.update");
    return campaignMemberList(store, request.params.campaignId, includeSource);
  });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/presence", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.read");
    if (allowed !== true) return allowed;
    return { campaignId: request.params.campaignId, generatedAt: nowIso(), presences: campaignPresence(request.params.campaignId, currentUserId(store, request.headers)!) };
  });

  app.post<{ Params: { campaignId: string }; Body: CampaignOwnershipTransferBody }>("/api/v1/campaigns/:campaignId/ownership-transfer", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, campaign.id);
    if (activeOrganization !== true) return activeOrganization;
    if (campaign.ownerUserId !== userId) return forbidden(reply, "Only the current campaign owner can transfer ownership");

    const idempotencyKey = opaqueHeaderText(request.headers["idempotency-key"]);
    if (!idempotencyKey) return badRequest(reply, "Campaign ownership transfer requires an Idempotency-Key header");
    const expectedUpdatedAt = normalizeNonEmptyString(request.body?.expectedUpdatedAt);
    if (!expectedUpdatedAt) return badRequest(reply, "expectedUpdatedAt must be a non-empty string");
    if (!Number.isFinite(Date.parse(expectedUpdatedAt))) return badRequest(reply, "expectedUpdatedAt must be a valid date-time");
    if (expectedUpdatedAt !== campaign.updatedAt) {
      return reply.code(409).send({ error: "conflict", code: "stale_write", message: "Campaign changed after this ownership transfer was prepared. Review the latest state and retry.", resourceType: "campaign", resourceId: campaign.id, expectedUpdatedAt, currentUpdatedAt: campaign.updatedAt, current: campaign });
    }

    const targetUserId = normalizeNonEmptyString(request.body?.targetUserId);
    if (!targetUserId) return badRequest(reply, "targetUserId must be a non-empty string");
    if (targetUserId === userId) return badRequest(reply, "Campaign ownership must be transferred to a different member");
    if (!isActiveUserId(store, targetUserId)) return badRequest(reply, "The new campaign owner must be an active user");
    const ownerMembers = store.state.members.filter((member) => member.campaignId === campaign.id && member.role === "owner");
    const previousOwnerMember = ownerMembers.find((member) => member.userId === userId);
    if (!previousOwnerMember || ownerMembers.length !== 1) return conflict(reply, "Campaign owner membership is inconsistent and must be repaired before ownership can be transferred");
    const newOwnerMember = store.state.members.find((member) => member.campaignId === campaign.id && member.userId === targetUserId);
    if (!newOwnerMember) return badRequest(reply, "The new campaign owner must already be a member of this campaign");
    if (newOwnerMember.source?.type === "scim_group") return conflict(reply, "SCIM-managed campaign members cannot become campaign owners");
    const reason = request.body?.reason;
    if (reason !== undefined && typeof reason !== "string") return badRequest(reply, "reason must be a string");
    if (typeof reason === "string" && reason.length > 160) return badRequest(reply, "reason must be 160 characters or fewer");

    const previousTargetRole = newOwnerMember.role;
    const updatedAt = nextRevisionTimestamp(campaign.updatedAt, previousOwnerMember.updatedAt, newOwnerMember.updatedAt);
    campaign.ownerUserId = targetUserId;
    campaign.updatedAt = updatedAt;
    previousOwnerMember.role = "gm";
    previousOwnerMember.updatedAt = updatedAt;
    newOwnerMember.role = "owner";
    newOwnerMember.updatedAt = updatedAt;
    appendServerAuditLog(store, userId, { campaignId: campaign.id, action: "campaign.owner.transfer", targetType: "campaign", targetId: campaign.id, before: { ownerUserId: userId, ownerMemberId: previousOwnerMember.id, targetMemberId: newOwnerMember.id, targetRole: previousTargetRole }, after: { ownerUserId: targetUserId, previousOwnerRole: previousOwnerMember.role, targetRole: newOwnerMember.role, reason: reason?.trim() } });
    store.save();
    broadcast(createEvent({ campaignId: campaign.id, type: "campaign.updated", actorUserId: userId, targetId: campaign.id, payload: campaign }));
    broadcast(createEvent({ campaignId: campaign.id, type: "campaign.member.updated", actorUserId: userId, targetId: previousOwnerMember.id, payload: previousOwnerMember }));
    broadcast(createEvent({ campaignId: campaign.id, type: "campaign.member.updated", actorUserId: userId, targetId: newOwnerMember.id, payload: newOwnerMember }));
    return { campaign, previousOwner: memberSessionInfo(store, previousOwnerMember), newOwner: memberSessionInfo(store, newOwnerMember) };
  });

  app.patch<{ Params: { campaignId: string; memberId: string }; Body: { role?: unknown } }>("/api/v1/campaigns/:campaignId/members/:memberId", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const member = store.state.members.find((item) => item.id === request.params.memberId && item.campaignId === request.params.campaignId);
    if (!member) return notFound(reply, "Campaign member not found");
    if (member.role === "owner") return forbidden(reply, "The campaign owner role cannot be changed");
    if (member.source?.type === "scim_group") return conflict(reply, "SCIM-managed campaign members must be changed through their group mapping");
    const userId = currentUserId(store, request.headers)!;
    if (member.userId === userId) return forbidden(reply, "Campaign members cannot change their own role");
    const role = assignableInviteRole(request.body?.role);
    if (!role) return badRequest(reply, "role must be gm, assistant_gm, player, or observer");
    const before = { role: member.role };
    updateCampaignMemberRole(store, member, role);
    appendServerAuditLog(store, userId, { campaignId: member.campaignId, action: "campaign.member.update", targetType: "campaign_member", targetId: member.id, before, after: { role: member.role, userId: member.userId } });
    store.save();
    broadcast(createEvent({ campaignId: member.campaignId, type: "campaign.member.updated", actorUserId: userId, targetId: member.id, payload: member }));
    return memberSessionInfo(store, member);
  });

  app.delete<{ Params: { campaignId: string; memberId: string } }>("/api/v1/campaigns/:campaignId/members/:memberId", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    const index = store.state.members.findIndex((item) => item.id === request.params.memberId && item.campaignId === request.params.campaignId);
    const member = store.state.members[index];
    if (!member) return notFound(reply, "Campaign member not found");
    if (member.role === "owner" || store.state.campaigns.some((campaign) => campaign.id === member.campaignId && campaign.ownerUserId === member.userId)) return forbidden(reply, "The campaign owner cannot be removed");
    if (member.source?.type === "scim_group") return conflict(reply, "SCIM-managed campaign members must be removed through their group mapping");
    const userId = currentUserId(store, request.headers)!;
    if (member.userId === userId) return forbidden(reply, "Campaign members cannot remove their own access");
    store.state.members.splice(index, 1);
    store.state.permissionGrants = store.state.permissionGrants.filter((grant) => !(grant.campaignId === member.campaignId && grant.subjectType === "user" && grant.subjectId === member.userId));
    const campaignSceneIds = new Set(store.state.scenes.filter((scene) => scene.campaignId === member.campaignId).map((scene) => scene.id));
    for (const token of store.state.tokens) {
      if (!campaignSceneIds.has(token.sceneId) || !token.ownerUserIds?.includes(member.userId)) continue;
      token.ownerUserIds = token.ownerUserIds.filter((id) => id !== member.userId);
      token.updatedAt = nowIso();
    }
    appendServerAuditLog(store, userId, { campaignId: member.campaignId, action: "campaign.member.remove", targetType: "campaign_member", targetId: member.id, before: { userId: member.userId, role: member.role }, after: { removed: true } });
    store.save();
    broadcast(createEvent({ campaignId: member.campaignId, type: "campaign.member.left", actorUserId: userId, targetId: member.id, payload: member }));
    return memberSessionInfo(store, member);
  });

  app.get<{ Params: { campaignId: string } }>("/api/v1/campaigns/:campaignId/invites", async (request, reply) => {
    const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
    if (allowed !== true) return allowed;
    return store.state.invites.filter((invite) => invite.campaignId === request.params.campaignId).map(publicInvite);
  });

  app.post<{ Params: { campaignId: string }; Body: { email?: string; role?: UserRole; expiresInDays?: number } }>("/api/v1/campaigns/:campaignId/invites", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const campaign = store.state.campaigns.find((item) => item.id === request.params.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, campaign.id);
    if (activeOrganization !== true) return activeOrganization;
    if (!campaign.organizationId || !canManageOrganization(store, campaign.organizationId, userId)) {
      const allowed = requireCampaignPermission(store, reply, request.headers, request.params.campaignId, "campaign.update");
      if (allowed !== true) return allowed;
    }
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Campaign invite creation requires an Idempotency-Key header");
    const invite = createCampaignInvite(store, campaign, userId, request.body ?? {});
    if (!invite.ok) return badRequest(reply, invite.error);
    store.save();
    return invite.value;
  });

  app.post<{ Params: { inviteId: string } }>("/api/v1/invites/:inviteId/revoke", async (request, reply) => {
    const invite = store.state.invites.find((item) => item.id === request.params.inviteId);
    if (!invite) return notFound(reply, "Invite not found");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const campaign = store.state.campaigns.find((item) => item.id === invite.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    const activeOrganization = requireCampaignActiveOrganization(store, reply, request.headers, userId, campaign.id);
    if (activeOrganization !== true) return activeOrganization;
    if (!campaign.organizationId || !canManageOrganization(store, campaign.organizationId, userId)) {
      const allowed = requireCampaignPermission(store, reply, request.headers, invite.campaignId, "campaign.update");
      if (allowed !== true) return allowed;
    }
    if (!invite.acceptedAt) {
      invite.revokedAt = nowIso();
      invite.updatedAt = invite.revokedAt;
      store.save();
    }
    return publicInvite(invite);
  });

  app.get<{ Querystring: { token?: string } }>("/api/v1/invites/preview", async (request, reply) => {
    const token = request.query.token?.trim();
    if (!token) return badRequest(reply, "Invite token is required");
    const invite = store.state.invites.find((item) => item.tokenHash === hashSessionToken(token));
    if (!invite) return unauthorized(reply, "Invite token is invalid");
    const campaign = store.state.campaigns.find((item) => item.id === invite.campaignId);
    if (!campaign) return notFound(reply, "Campaign not found");
    return { invite: publicInvite(invite), campaign: { id: campaign.id, name: campaign.name, description: campaign.description }, expectedUpdatedAt: invite.updatedAt };
  });

  app.post<{ Body: InviteCredentials & { token?: string; expectedUpdatedAt?: string; expectedUserId?: string } }>("/api/v1/invites/accept", async (request, reply) => {
    const token = request.body.token?.trim();
    if (!token) return badRequest(reply, "Invite token is required");
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Accepting an invite requires an Idempotency-Key header");
    const { expectedUserId } = request.body;
    const credential = sessionCredentialFromRequest(undefined, request.headers);
    const explicit = inviteAuthenticationUsesExplicitCredentials(request.body);
    const authenticatedInviteSession = explicit ? undefined : findSessionFromCredential(store, credential);
    if (expectedUserId !== undefined) {
      // A sibling tab can replace the cookie after the player reviews the account.
      // Never use a user ID, login credentials or a development header as proof.
      if (explicit || request.body.mfaCode !== undefined || request.body.recoveryCode !== undefined) {
        return badRequest(reply, "Use a signed-in session or account credentials separately");
      }
      if (authenticatedInviteSession?.userId !== expectedUserId || !isActiveUserId(store, expectedUserId)) {
        return unauthorized(reply, "The signed-in account changed. Check your account before joining.");
      }
    }
    const inviteTokenHash = hashSessionToken(token);
    const initialInvite = store.state.invites.find((item) => item.tokenHash === inviteTokenHash);
    if (!initialInvite) return unauthorized(reply, "Invite token is invalid");
    if (initialInvite.revokedAt) return forbidden(reply, "Invite has been revoked");
    if (initialInvite.acceptedAt) return conflict(reply, "Invite has already been accepted");
    if (Date.parse(initialInvite.expiresAt) <= Date.now()) return forbidden(reply, "Invite has expired");
    if (initialInvite.email && request.body.email !== undefined && normalizeEmail(request.body.email) !== initialInvite.email) return forbidden(reply, "Invite is restricted to a different email");

    if (!authenticatedInviteSession) {
      const inviteThrottle = loginAttemptThrottle.consume({
        account: normalizeEmail(request.body.email) ?? request.body.userId,
        network: authenticationClientIp(request),
      });
      if (!inviteThrottle.allowed) {
        reply.header("Retry-After", String(inviteThrottle.retryAfterSeconds));
        if (inviteThrottle.auditRecommended) {
          await runPhasedAuthMutation(request, store, durableMutations, () => {
            appendAuthLoginFailureAudit(store, { reason: `invite_throttled:${inviteThrottle.limitedBy.join(",")}`, statusCode: 429 });
            store.save();
            flushStore(store);
          });
        }
        return reply.code(429).send({ error: "login_rate_limited", message: "Too many authentication attempts. Try again later.", retryAfterSeconds: inviteThrottle.retryAfterSeconds, limitedBy: inviteThrottle.limitedBy });
      }
    }

    const checkRevision = (invite: CampaignInvite) => requireExpectedRevision(reply, {
      resourceType: "campaign_invite", resourceId: invite.id, currentUpdatedAt: invite.updatedAt,
      expectedUpdatedAt: request.body.expectedUpdatedAt, current: publicInvite(invite), label: "Campaign invite"
    });
    // Reject a stale preview independently of the account choice. The
    // revision is checked again after asynchronous password work.
    if (request.body.accountMode !== undefined) {
      const revision = checkRevision(initialInvite);
      if (revision !== true) return revision;
    }
    const prepared = await prepareInviteAuthentication(store, request.headers, request.body, reply, passwordVerifier);
    if (prepared.kind === "reply") return prepared.response;
    const outcome = await runPhasedAuthMutation(request, store, durableMutations, () => {
      const invite = store.state.invites.find((item) => item.tokenHash === inviteTokenHash);
      if (!invite) return { status: "reply" as const, reply: unauthorized(reply, "Invite token is invalid") };
      if (invite.revokedAt) return { status: "reply" as const, reply: forbidden(reply, "Invite has been revoked") };
      if (invite.acceptedAt) return { status: "reply" as const, reply: conflict(reply, "Invite has already been accepted") };
      if (Date.parse(invite.expiresAt) <= Date.now()) return { status: "reply" as const, reply: forbidden(reply, "Invite has expired") };
      const inviteRevision = checkRevision(invite);
      if (inviteRevision !== true) return { status: "reply" as const, reply: inviteRevision };
      const campaign = store.state.campaigns.find((item) => item.id === invite.campaignId);
      if (!campaign) return { status: "reply" as const, reply: notFound(reply, "Campaign not found") };

      let user: User | undefined;
      if (prepared.kind === "session") {
        const session = findSessionFromCredential(store, credential);
        user = session?.id === prepared.sessionId && session.userId === prepared.userId
          ? store.state.users.find((item) => item.id === session.userId) : undefined;
        if (!user) return { status: "reply" as const, reply: unauthorized(reply, "Unknown user session") };
      } else if (prepared.kind === "existing") {
        user = store.state.users.find((item) => item.id === prepared.userId && item.passwordHash === prepared.passwordHash);
        if (!user) return { status: "reply" as const, reply: unauthorized(reply, "Login credentials changed; retry invite acceptance") };
        if (user.passwordResetRequired) return { status: "reply" as const, reply: forbidden(reply, "Password reset required") };
        const mfaResult = verifyLoginMfa(user, request.body.mfaCode, request.body.recoveryCode);
        if (mfaResult === "required") return { status: "reply" as const, reply: reply.code(401).send({ error: "mfa_required", message: "MFA code required", mfaRequired: true, userId: user.id }) };
        if (mfaResult === "invalid") return { status: "reply" as const, reply: unauthorized(reply, "Invalid MFA code") };
      } else {
        if (store.state.users.some((item) => normalizeEmail(item.email) === prepared.email)) {
          return { status: "reply" as const, reply: request.body.accountMode === "new"
            ? unauthorized(reply, "Invalid login credentials")
            : conflict(reply, "An account now exists for this email; sign in and retry the invite") };
        }
        user = createTimestamped("usr", { displayName: prepared.displayName, email: prepared.email, passwordHash: prepared.passwordHash }) satisfies User;
        store.state.users.push(user);
      }
      if (isDisabledUser(user)) return { status: "reply" as const, reply: forbidden(reply, "User account is disabled") };
      if (invite.email && normalizeEmail(user.email) !== invite.email) return { status: "reply" as const, reply: forbidden(reply, "Invite is restricted to a different email") };

      let member = store.state.members.find((item) => item.campaignId === invite.campaignId && item.userId === user.id);
      if (!member) {
        member = createTimestamped("mem", { campaignId: invite.campaignId, userId: user.id, role: invite.role }) satisfies CampaignMember;
        store.state.members.push(member);
      } else if (campaign.ownerUserId !== user.id && member.role !== "owner") {
        // Refresh the seat before restoring workspace access, even if its role
        // stays the same. Only currently visible plans follow that revision.
        const role = inviteRaisesRole(member.role, invite.role) ? invite.role : member.role;
        updateCampaignMemberRole(store, member, role);
      }
      invite.acceptedAt = nowIso();
      invite.acceptedByUserId = user.id;
      invite.updatedAt = invite.acceptedAt;
      if (campaign.organizationId) {
        const state = store.state as EngineState & { organizationMembers?: OrganizationMember[] };
        state.organizationMembers ??= [];
        if (!state.organizationMembers.some((organizationMember) => organizationMember.organizationId === campaign.organizationId && organizationMember.userId === user!.id)) {
          state.organizationMembers.push(createOrganizationMember(campaign.organizationId, user.id, "member"));
        }
      }
      const { token: sessionToken, session } = createUserSession(store, user.id);
      if (sessionCookieDeferred(request.headers)) deferSessionCookieActivation(session);
      if (campaign.organizationId && canAccessOrganization(store, campaign.organizationId, user.id)) session.activeOrganizationId = campaign.organizationId;
      store.save();
      flushStore(store);
      return { status: "accepted" as const, sessionToken, session, user: publicUser(user), accountKey: normalizeEmail(user.email) ?? user.id, serverAdmin: isServerAdminUser(store, user.id), invite: publicInvite(invite), membership: memberSessionInfo(store, member), campaign, member, campaignId: invite.campaignId };
    });
    if (outcome.status === "reply") return outcome.reply;
    if (!authenticatedInviteSession) loginAttemptThrottle.resetAccount(outcome.accountKey);
    broadcast(createEvent({ campaignId: outcome.campaignId, type: "campaign.member.joined", actorUserId: outcome.user.id, targetId: outcome.user.id, payload: outcome.member }));
    if (!sessionCookieDeferred(request.headers)) attachSessionCookie(reply, outcome.sessionToken, outcome.session);
    else markSessionCookieDeferred(reply);
    return { token: outcome.sessionToken, session: publicSession(outcome.session), user: outcome.user, serverAdmin: outcome.serverAdmin, invite: outcome.invite, membership: publicCampaignMember(outcome.membership), campaign: outcome.campaign };
  });
}

// Accepting an invite can add access. Reductions require the explicit role
// management endpoint, including for members provisioned by an identity provider.
function inviteRaisesRole(current: UserRole, invited: UserRole): boolean {
  const roles: UserRole[] = ["observer", "player", "assistant_gm", "gm"];
  const rank = roles.indexOf(current);
  return rank >= 0 && roles.indexOf(invited) > rank;
}
