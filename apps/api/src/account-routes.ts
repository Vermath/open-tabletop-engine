/** Sign-in, registration, passwords, MFA, OIDC, sessions and profiles. */
import {
  type Campaign, type CampaignMember, createTimestamped, type EngineState, nowIso, type OrganizationMember,
  type OrganizationWorkspace, type Scene, type User,
} from "@open-tabletop/core";
import { DND_5E_SRD_SYSTEM_ID } from "@open-tabletop/system-sdk";
import type { FastifyInstance } from "fastify";
import {
  allowPasswordlessDevelopmentLogin, attachOidcTransactionCookie, AUTH_DUMMY_PASSWORD_HASH, authenticationCapacityExceeded,
  clearOidcTransactionCookie, completeOidcCallback, confirmPasswordReset, createOidcAuthorization, findLoginUser,
  findUsablePasswordResetToken, generateRecoveryCodes, generateTotpSecret, isUsablePassword,
  isValidLoginInput, loginThrottleAccount, oidcTransactionTokenFromHeaders, publicIdentity, publicRegistrationEnabled,
  setUserPasswordHash, ssoRedirectUrl, totpUri, verifyLoginMfa, consumeTotpCode,
} from "./account-auth.js";
import { createPasswordResetRecords, publicSession } from "./admin-identity-operations.js";
import { equalOpaqueTokens, flushStore, hashSessionToken } from "./app-values.js";
import type { ArchiveAssetRestoreTransaction } from "./archive-asset-restore.js";
import type { AssetStorage } from "./asset-storage.js";
import { serverAdminRuntimePosture } from "./auth-runtime-config.js";
import { BoundedPasswordVerifier, LoginAttemptThrottle } from "./auth-security.js";
import type { CampaignRouteDependencies } from "./campaign-routes.js";
import { stageEmberVaultStarter } from "./demo-presentation.js";
import { deliverEmailMessage, emailDeliveryConfigured, reserveEmailDeliveries } from "./email-outbox.js";
import { oidcProviderConfig } from "./oidc-provider.js";
import {
  organizationCampaigns, organizationInviteInfos, organizationMemberInfos, organizationWorkspaceForRequest,
  organizationWorkspaceInfos, publicCampaignMember,
} from "./organizations.js";
import {
  appendAuthLoginFailureAudit, attachSessionCookie, authenticationClientIp, clearSessionCookie, createOrganizationMember,
  createOrganizationWorkspace, createUserSession, deferSessionCookieActivation, findSessionFromCredential, isServerAdminUser,
  loginThrottleDecisionSymbol, markSessionCookieDeferred, pruneExpiredSessions, requireSessionUser, requireUser,
  revokeSessionFamily, sessionCookieDeferred, sessionFromRequest,
} from "./request-access.js";
import { DurableMutationCoordinator, runPhasedAuthMutation } from "./request-durability.js";
import { normalizeUserProfilePatch, type UserProfilePatchBody } from "./request-patches.js";
import { requireExpectedRevision } from "./resource-revision.js";
import { nextRevisionTimestamp } from "./revision-timestamp.js";
import { badRequest, conflict, errorMessage, forbidden, notFound, unauthorized } from "./route-errors.js";
import { opaqueHeaderText } from "./route-input.js";
import { appendServerAuditLog } from "./server-audit.js";
import { cookieSessionBearerMarker, sessionCredentialFromRequest } from "./session-transport-auth.js";
import type { StateStore } from "./store.js";
import { DEFAULT_SYSTEM_ID } from "./system-catalog.js";
import { isDisabledUser, isTotpEnabled, normalizeDisplayName, normalizeEmail, publicMfaInfo, publicUser } from "./user-profile.js";

export interface AccountRouteDependencies {
  store: StateStore;
  assetStorage: AssetStorage;
  ingestVaultAsset: CampaignRouteDependencies["ingestVaultAsset"];
  passwordVerifier: BoundedPasswordVerifier;
  durableMutations: DurableMutationCoordinator;
  loginAttemptThrottle: LoginAttemptThrottle;
  disconnectRealtimeSession: (sessionId: string) => void;
}

export function registerAccountRoutes(
  app: FastifyInstance,
  { store, assetStorage, ingestVaultAsset, passwordVerifier, durableMutations, loginAttemptThrottle, disconnectRealtimeSession }: AccountRouteDependencies,
): void {
  app.get("/api/v1/auth/bootstrap", async () => ({ required: store.state.users.length === 0, userCount: store.state.users.length, campaignCount: store.state.campaigns.length, publicRegistration: publicRegistrationEnabled(), emailDelivery: emailDeliveryConfigured(), serverAdmins: serverAdminRuntimePosture(store) }));

  app.post<{ Body: { email?: string; displayName?: string; password?: string; campaignName?: string; campaignDescription?: string; defaultSystemId?: string; starterAdventure?: "ember-vault" } }>("/api/v1/auth/bootstrap", async (request, reply) => {
    if (store.state.users.length > 0) return conflict(reply, "Owner bootstrap has already been completed");
    const body = request.body ?? {};
    const email = normalizeEmail(body.email);
    if (!email) return badRequest(reply, "A valid owner email is required");
    if (!isUsablePassword(body.password)) return badRequest(reply, "Password must be at least 8 characters");
    const displayName = normalizeDisplayName(body.displayName) ?? email.split("@")[0] ?? "Owner";
    const defaultSystemId = body.defaultSystemId?.trim() || DEFAULT_SYSTEM_ID;
    if (body.starterAdventure !== undefined && body.starterAdventure !== "ember-vault") return badRequest(reply, "Unknown starter adventure");
    if (body.starterAdventure && defaultSystemId !== DND_5E_SRD_SYSTEM_ID) return badRequest(reply, "Ember Vault requires the D&D 5.5e SRD rules system");
    const passwordHash = await passwordVerifier.hash(body.password);
    if (passwordHash.status !== "hashed") return authenticationCapacityExceeded(reply);
    const user = createTimestamped("usr", { displayName, email, passwordHash: passwordHash.hash, serverAdmin: true }) satisfies User;
    const workspace = createOrganizationWorkspace(user.id, { name: `${displayName}'s Workspace`, defaultSystemId, defaultCampaignVisibility: "private" });
    const campaign = createTimestamped("camp", { organizationId: workspace.id, ownerUserId: user.id, name: normalizeDisplayName(body.campaignName) ?? "First Campaign", description: body.campaignDescription?.trim() ?? "", defaultSystemId, visibility: "private" as const }) satisfies Campaign;
    const member = createTimestamped("mem", { campaignId: campaign.id, userId: user.id, role: "owner" as const }) satisfies CampaignMember;
    let stagedFiles: ArchiveAssetRestoreTransaction | undefined;
    const createOwner = async () => {
      const adventure = body.starterAdventure
        ? await stageEmberVaultStarter(assetStorage, campaign, user.id, ingestVaultAsset, (transaction) => { stagedFiles = transaction; })
        : undefined;
      const scene = adventure?.scene ?? createTimestamped("scn", { campaignId: campaign.id, name: "First Scene", width: 1200, height: 800, gridType: "square" as const, gridSize: 50, active: true, sortOrder: 0, fog: [], walls: [], lights: [], annotations: [], metadata: {} }) satisfies Scene;
      return runPhasedAuthMutation(request, store, durableMutations, () => {
        if (store.state.users.length > 0) return { status: "conflict" as const };
        store.state.users.push(user);
        (store.state as EngineState & { organizations?: OrganizationWorkspace[] }).organizations ??= [];
        store.state.organizations.push(workspace);
        (store.state as EngineState & { organizationMembers?: OrganizationMember[] }).organizationMembers ??= [];
        store.state.organizationMembers.push(createOrganizationMember(workspace.id, user.id, "owner"));
        store.state.campaigns.push(campaign);
        store.state.members.push(member);
        if (adventure) adventure.publish(store);
        else store.state.scenes.push(scene);
        const { token, session } = createUserSession(store, user.id);
        session.activeOrganizationId = workspace.id;
        if (sessionCookieDeferred(request.headers)) deferSessionCookieActivation(session);
        store.save();
        flushStore(store);
        return { status: "created" as const, token, session, user, workspace, campaign, member, scene };
      });
    };
    let outcome: Awaited<ReturnType<typeof createOwner>> | undefined;
    try {
      outcome = await createOwner();
    } finally {
      // Whatever kept the campaign from being published, its pictures go too.
      if (outcome?.status !== "created") await stagedFiles?.rollback().catch((err) => request.log.warn({ err }, "Unable to remove staged Ember Vault assets"));
    }
    if (outcome.status === "conflict") return conflict(reply, "Owner bootstrap has already been completed");
    if (!sessionCookieDeferred(request.headers)) attachSessionCookie(reply, outcome.token, outcome.session);
    else markSessionCookieDeferred(reply);
    return { token: outcome.token, session: publicSession(outcome.session), user: publicUser(outcome.user), memberships: [outcome.member], serverAdmin: true, serverAdmins: serverAdminRuntimePosture(store), organization: outcome.workspace, campaign: outcome.campaign, scene: outcome.scene };
  });

  app.post<{ Body: { userId?: string; email?: string; password?: string; mfaCode?: string; recoveryCode?: string } }>("/api/v1/auth/login", async (request, reply) => {
    const rawBody: unknown = request.body ?? {};
    const loginThrottle = (Reflect.get(request, loginThrottleDecisionSymbol) as ReturnType<LoginAttemptThrottle["consume"]> | undefined)
      ?? loginAttemptThrottle.consume({ account: loginThrottleAccount(rawBody), network: authenticationClientIp(request) });
    if (!loginThrottle.allowed) {
      reply.header("Retry-After", String(loginThrottle.retryAfterSeconds));
      if (loginThrottle.auditRecommended) {
        await runPhasedAuthMutation(request, store, durableMutations, () => {
          appendAuthLoginFailureAudit(store, { reason: `throttled:${loginThrottle.limitedBy.join(",")}`, statusCode: 429 });
          store.save();
          flushStore(store);
        });
      }
      return reply.code(429).send({ error: "login_rate_limited", message: "Too many login attempts. Try again later.", retryAfterSeconds: loginThrottle.retryAfterSeconds, limitedBy: loginThrottle.limitedBy });
    }
    if (!isValidLoginInput(rawBody)) {
      await runPhasedAuthMutation(request, store, durableMutations, () => {
        appendAuthLoginFailureAudit(store, { reason: "invalid_request", statusCode: 400 });
        store.save();
        flushStore(store);
      });
      return badRequest(reply, "Login fields must be strings");
    }
    const body = rawBody;
    const candidate = findLoginUser(store, body);
    if (!candidate) {
      const verification = await passwordVerifier.verify(body.password ?? "", AUTH_DUMMY_PASSWORD_HASH);
      if (verification.status === "saturated") return authenticationCapacityExceeded(reply);
      await runPhasedAuthMutation(request, store, durableMutations, () => {
        appendAuthLoginFailureAudit(store, { reason: "unknown_identity", statusCode: 401 });
        store.save();
        flushStore(store);
      });
      return unauthorized(reply, "Invalid login credentials");
    }
    const candidatePasswordHash = candidate.passwordHash;
    if (!candidatePasswordHash && !allowPasswordlessDevelopmentLogin(body)) {
      const verification = await passwordVerifier.verify(body.password ?? "", AUTH_DUMMY_PASSWORD_HASH);
      if (verification.status === "saturated") return authenticationCapacityExceeded(reply);
      await runPhasedAuthMutation(request, store, durableMutations, () => {
        appendAuthLoginFailureAudit(store, { userId: candidate.id, reason: "password_auth_unavailable", statusCode: 401 });
        store.save();
        flushStore(store);
      });
      return unauthorized(reply, "Invalid login credentials");
    }
    if (candidatePasswordHash) {
      const verification = await passwordVerifier.verify(body.password ?? "", candidatePasswordHash);
      if (verification.status === "saturated") return authenticationCapacityExceeded(reply);
      if (!verification.ok) {
        await runPhasedAuthMutation(request, store, durableMutations, () => {
          appendAuthLoginFailureAudit(store, { userId: candidate.id, reason: "invalid_credentials", statusCode: 401 });
          store.save();
          flushStore(store);
        });
        return unauthorized(reply, "Invalid login credentials");
      }
    }
    const outcome = await runPhasedAuthMutation(request, store, durableMutations, () => {
      pruneExpiredSessions(store);
      const selectedUser = findLoginUser(store, body);
      const user = selectedUser?.id === candidate.id ? selectedUser : undefined;
      if (!user || user.passwordHash !== candidatePasswordHash) {
        appendAuthLoginFailureAudit(store, { userId: candidate.id, reason: "credentials_changed", statusCode: 401 });
        store.save();
        flushStore(store);
        return { status: "unauthorized" as const };
      }
      if (isDisabledUser(user)) {
        appendAuthLoginFailureAudit(store, { userId: user.id, reason: "disabled_user", statusCode: 403 });
        store.save();
        flushStore(store);
        return { status: "disabled" as const };
      }
      if (user.passwordResetRequired) {
        appendAuthLoginFailureAudit(store, { userId: user.id, reason: "password_reset_required", statusCode: 403 });
        store.save();
        flushStore(store);
        return { status: "password_reset_required" as const };
      }
      const mfaResult = verifyLoginMfa(user, body.mfaCode, body.recoveryCode);
      if (mfaResult !== "ok") {
        appendAuthLoginFailureAudit(store, { userId: user.id, reason: mfaResult === "required" ? "mfa_required" : "invalid_mfa", statusCode: 401 });
        store.save();
        flushStore(store);
        return { status: mfaResult === "required" ? ("mfa_required" as const) : ("invalid_mfa" as const), userId: user.id };
      }
      const { token, session } = createUserSession(store, user.id);
      if (sessionCookieDeferred(request.headers)) deferSessionCookieActivation(session);
      store.save();
      flushStore(store);
      return { status: "authenticated" as const, token, session, user: publicUser(user), memberships: store.state.members.filter((member) => member.userId === user.id).map(publicCampaignMember), serverAdmin: isServerAdminUser(store, user.id), accountKey: normalizeEmail(user.email) ?? user.id };
    });
    if (outcome.status === "unauthorized") return unauthorized(reply, "Invalid login credentials");
    if (outcome.status === "disabled") return forbidden(reply, "User account is disabled");
    if (outcome.status === "password_reset_required") return forbidden(reply, "Password reset required");
    if (outcome.status === "mfa_required") return reply.code(401).send({ error: "mfa_required", message: "MFA code required", mfaRequired: true, userId: outcome.userId });
    if (outcome.status === "invalid_mfa") return unauthorized(reply, "Invalid MFA code");
    if (outcome.status !== "authenticated") return unauthorized(reply, "Invalid login credentials");
    loginAttemptThrottle.resetAccount(outcome.accountKey);
    if (!sessionCookieDeferred(request.headers)) attachSessionCookie(reply, outcome.token, outcome.session);
    else markSessionCookieDeferred(reply);
    return { token: outcome.token, session: publicSession(outcome.session), user: outcome.user, memberships: outcome.memberships, serverAdmin: outcome.serverAdmin };
  });

  app.post<{ Body: { email?: string; displayName?: string; password?: string } }>("/api/v1/auth/register", async (request, reply) => {
    if (!publicRegistrationEnabled()) return forbidden(reply, "Public registration is disabled; use an invite link to join this beta");
    const body = request.body ?? {};
    const email = normalizeEmail(body.email);
    if (!email) return badRequest(reply, "A valid email is required");
    if (!isUsablePassword(body.password)) return badRequest(reply, "Password must be at least 8 characters");
    if (store.state.users.some((user) => normalizeEmail(user.email) === email)) return conflict(reply, "Email is already registered");
    const displayName = normalizeDisplayName(body.displayName) ?? email.split("@")[0] ?? "Player";
    const passwordHash = await passwordVerifier.hash(body.password);
    if (passwordHash.status !== "hashed") return authenticationCapacityExceeded(reply);
    const outcome = await runPhasedAuthMutation(request, store, durableMutations, () => {
      if (!publicRegistrationEnabled()) return { status: "disabled" as const };
      if (store.state.users.some((user) => normalizeEmail(user.email) === email)) return { status: "conflict" as const };
      const user = createTimestamped("usr", { displayName, email, passwordHash: passwordHash.hash }) satisfies User;
      store.state.users.push(user);
      const { token, session } = createUserSession(store, user.id);
      if (sessionCookieDeferred(request.headers)) deferSessionCookieActivation(session);
      store.save();
      flushStore(store);
      return { status: "created" as const, token, session, user, serverAdmin: isServerAdminUser(store, user.id) };
    });
    if (outcome.status === "disabled") return forbidden(reply, "Public registration is disabled; use an invite link to join this beta");
    if (outcome.status === "conflict") return conflict(reply, "Email is already registered");
    if (!sessionCookieDeferred(request.headers)) attachSessionCookie(reply, outcome.token, outcome.session);
    else markSessionCookieDeferred(reply);
    return { token: outcome.token, session: publicSession(outcome.session), user: publicUser(outcome.user), memberships: [], serverAdmin: outcome.serverAdmin };
  });

  // Throttle all addresses equally and do the account lookup only after
  // sending the generic acknowledgement. A slow webhook must neither reveal
  // that an address exists nor block writes while delivery is in flight.
  const resetThrottle = new LoginAttemptThrottle();
  const pendingResets = new Set<Promise<void>>();
  app.addHook("onClose", async () => { await Promise.all(pendingResets); });
  app.post<{ Body: { email?: string; returnTo?: string } }>("/api/v1/auth/password-reset/request", {
    onResponse: async (request, reply) => {
      if (reply.statusCode !== 200) return;
      const email = normalizeEmail(request.body?.email);
      if (!email) return;
      const commit = <T>(operation: () => T) => runPhasedAuthMutation(request, store, durableMutations, operation);
      const task = (async () => {
        const delivery = await commit(() => {
          const user = store.state.users.find(item => normalizeEmail(item.email) === email && !isDisabledUser(item));
          if (!user) return;
          const issued = createPasswordResetRecords(store, user, undefined, request.body.returnTo, {});
          store.save();
          flushStore(store);
          if (issued.email.provider !== "webhook") return;
          return { message: structuredClone(issued.email), release: reserveEmailDeliveries(store, [issued.email]) };
        });
        if (!delivery) return;
        const { message, release } = delivery;
        try {
          const version = message.updatedAt;
          await deliverEmailMessage(message);
          await commit(() => {
            const current = store.state.emailOutbox.find(row => row.id === message.id);
            if (!current || current.updatedAt !== version || current.status !== "pending" ||
                current.deliveryId !== message.deliveryId || current.deliveryAttempts) return;
            Object.assign(current, message);
            store.save();
            flushStore(store);
          });
        } finally {
          release();
        }
      })().catch(() => request.log.error("Unable to persist password reset delivery"));
      pendingResets.add(task);
      void task.finally(() => pendingResets.delete(task));
    },
  }, async (request, reply) => {
    const attempt = resetThrottle.consume({ account: normalizeEmail(request.body?.email), network: authenticationClientIp(request) });
    if (!attempt.allowed || pendingResets.size >= 128) {
      reply.header("Retry-After", String(attempt.retryAfterSeconds || 60));
      return reply.code(429).send({ error: "reset_rate_limited", message: "Too many reset requests. Try again later." });
    }
    return { ok: true };
  });

  const confirmationThrottle = new LoginAttemptThrottle();
  app.post<{ Body: { token?: string; password?: string; mfaCode?: string; recoveryCode?: string } }>("/api/v1/auth/password-reset/confirm", async (request, reply) => {
    const body = request.body ?? {};
    if (!isUsablePassword(body.password)) return badRequest(reply, "Password must be at least 8 characters");
    const reset = findUsablePasswordResetToken(store, body.token);
    if (!reset) return unauthorized(reply, "Unknown or expired password reset token");
    const attempt = confirmationThrottle.consume({ account: reset.userId, network: authenticationClientIp(request) });
    if (!attempt.allowed) {
      reply.header("Retry-After", String(attempt.retryAfterSeconds));
      return reply.code(429).send({ error: "reset_rate_limited", message: "Too many password reset attempts. Try again later." });
    }
    const passwordHash = await passwordVerifier.hash(body.password);
    if (passwordHash.status !== "hashed") return authenticationCapacityExceeded(reply);
    try {
      const login = await runPhasedAuthMutation(request, store, durableMutations, () => {
        const confirmed = confirmPasswordReset(store, body.token, passwordHash.hash, body);
        if ("challenge" in confirmed) return confirmed;
        if (sessionCookieDeferred(request.headers)) deferSessionCookieActivation(confirmed.session);
        store.save();
        flushStore(store);
        return confirmed;
      });
      if ("challenge" in login) {
        return reply.code(401).send({
          error: login.challenge === "required" ? "mfa_required" : "invalid_mfa",
          message: login.challenge === "required" ? "MFA code required" : "Invalid MFA code",
          mfaRequired: true,
        });
      }
      confirmationThrottle.resetAccount(reset.userId);
      if (!sessionCookieDeferred(request.headers)) attachSessionCookie(reply, login.token, login.session);
      else markSessionCookieDeferred(reply);
      return { token: login.token, session: publicSession(login.session), user: publicUser(login.user), memberships: store.state.members.filter((member) => member.userId === login.user.id).map(publicCampaignMember), serverAdmin: isServerAdminUser(store, login.user.id) };
    } catch (error) {
      return unauthorized(reply, errorMessage(error));
    }
  });

  app.post<{ Body: { currentPassword?: string; newPassword?: string } }>("/api/v1/auth/password/change", async (request, reply) => {
    const body = request.body ?? {};
    const credential = sessionCredentialFromRequest(undefined, request.headers);
    const session = findSessionFromCredential(store, credential);
    if (!session) return unauthorized(reply, "Bearer session required");
    const user = store.state.users.find((item) => item.id === session.userId);
    if (!user) return unauthorized(reply, "Unknown user session");
    if (isDisabledUser(user)) return forbidden(reply, "User account is disabled");
    if (!isUsablePassword(body.newPassword)) return badRequest(reply, "Password must be at least 8 characters");
    const currentPasswordHash = user.passwordHash;
    if (currentPasswordHash) {
      const verification = await passwordVerifier.verify(body.currentPassword ?? "", currentPasswordHash);
      if (verification.status === "saturated") return authenticationCapacityExceeded(reply);
      if (!verification.ok) return unauthorized(reply, "Invalid current password");
    }
    const passwordHash = await passwordVerifier.hash(body.newPassword);
    if (passwordHash.status !== "hashed") return authenticationCapacityExceeded(reply);
    const outcome = await runPhasedAuthMutation(request, store, durableMutations, () => {
      const currentSession = findSessionFromCredential(store, credential);
      if (!currentSession || currentSession.id !== session.id) return { status: "unauthorized" as const };
      const currentUser = store.state.users.find((item) => item.id === user.id);
      if (!currentUser || currentUser.passwordHash !== currentPasswordHash) return { status: "credentials_changed" as const };
      if (isDisabledUser(currentUser)) return { status: "disabled" as const };
      setUserPasswordHash(currentUser, passwordHash.hash, false);
      store.state.sessions = store.state.sessions.filter((item) => item.userId !== currentUser.id);
      const { token, session: nextSession } = createUserSession(store, currentUser.id);
      if (sessionCookieDeferred(request.headers)) deferSessionCookieActivation(nextSession);
      store.save();
      flushStore(store);
      return { status: "changed" as const, token, nextSession, user: currentUser };
    });
    if (outcome.status === "unauthorized") return unauthorized(reply, "Bearer session required");
    if (outcome.status === "credentials_changed") return unauthorized(reply, "Login credentials changed; retry password change");
    if (outcome.status === "disabled") return forbidden(reply, "User account is disabled");
    if (!sessionCookieDeferred(request.headers)) attachSessionCookie(reply, outcome.token, outcome.nextSession);
    else markSessionCookieDeferred(reply);
    return { token: outcome.token, session: publicSession(outcome.nextSession), user: publicUser(outcome.user), memberships: store.state.members.filter((member) => member.userId === outcome.user.id).map(publicCampaignMember), serverAdmin: isServerAdminUser(store, outcome.user.id) };
  });

  app.get("/api/v1/auth/mfa", async (request, reply) => {
    const sessionUser = requireSessionUser(store, reply, request.headers);
    if ("send" in sessionUser) return sessionUser;
    return publicMfaInfo(sessionUser.user.mfa);
  });

  app.post<{ Body: { currentPassword?: string } }>("/api/v1/auth/mfa/totp/enroll", async (request, reply) => {
    const body = request.body ?? {};
    const credential = sessionCredentialFromRequest(undefined, request.headers);
    const session = findSessionFromCredential(store, credential);
    if (!session) return unauthorized(reply, "Bearer session required");
    const user = store.state.users.find((item) => item.id === session.userId);
    if (!user) return unauthorized(reply, "Unknown user session");
    if (isDisabledUser(user)) return forbidden(reply, "User account is disabled");
    if (isTotpEnabled(user.mfa)) return conflict(reply, "TOTP MFA is already enabled");
    const currentPasswordHash = user.passwordHash;
    if (currentPasswordHash) {
      const verification = await passwordVerifier.verify(body.currentPassword ?? "", currentPasswordHash);
      if (verification.status === "saturated") return authenticationCapacityExceeded(reply);
      if (!verification.ok) return unauthorized(reply, "Invalid current password");
    }
    const outcome = await runPhasedAuthMutation(request, store, durableMutations, () => {
      const currentSession = findSessionFromCredential(store, credential);
      if (!currentSession || currentSession.id !== session.id) return { status: "unauthorized" as const };
      const currentUser = store.state.users.find((item) => item.id === user.id);
      if (!currentUser || currentUser.passwordHash !== currentPasswordHash) return { status: "credentials_changed" as const };
      if (isDisabledUser(currentUser)) return { status: "disabled" as const };
      if (isTotpEnabled(currentUser.mfa)) return { status: "conflict" as const };
      const secret = generateTotpSecret();
      const now = nowIso();
      currentUser.mfa = { ...(currentUser.mfa ?? {}), totpSecret: secret, totpLastUsedStep: undefined, totpPendingAt: now, totpEnabledAt: undefined, recoveryCodeHashes: [], recoveryCodesUpdatedAt: undefined };
      currentUser.updatedAt = now;
      store.save();
      flushStore(store);
      return { status: "enrolled" as const, secret, user: currentUser };
    });
    if (outcome.status === "unauthorized") return unauthorized(reply, "Bearer session required");
    if (outcome.status === "credentials_changed") return unauthorized(reply, "Login credentials changed; retry MFA enrollment");
    if (outcome.status === "disabled") return forbidden(reply, "User account is disabled");
    if (outcome.status === "conflict") return conflict(reply, "TOTP MFA is already enabled");
    return { secret: outcome.secret, otpauthUrl: totpUri(outcome.user, outcome.secret), mfa: publicMfaInfo(outcome.user.mfa) };
  });

  app.post<{ Body: { code?: string } }>("/api/v1/auth/mfa/totp/confirm", async (request, reply) => {
    const body = request.body ?? {};
    const sessionUser = requireSessionUser(store, reply, request.headers);
    if ("send" in sessionUser) return sessionUser;
    const { session, user } = sessionUser;
    if (!user.mfa?.totpSecret || !user.mfa.totpPendingAt) return badRequest(reply, "No pending TOTP enrollment");
    if (!consumeTotpCode(user.mfa, body.code)) return unauthorized(reply, "Invalid MFA code");
    const recoveryCodes = generateRecoveryCodes();
    const now = nowIso();
    user.mfa = { ...user.mfa, totpPendingAt: undefined, totpEnabledAt: now, recoveryCodeHashes: recoveryCodes.map(hashSessionToken), recoveryCodesUpdatedAt: now, lastVerifiedAt: now };
    user.updatedAt = now;
    store.state.sessions = store.state.sessions.filter((item) => item.userId !== user.id || item.id === session.id);
    store.save();
    return { recoveryCodes, mfa: publicMfaInfo(user.mfa), user: publicUser(user) };
  });

  app.delete<{ Body: { currentPassword?: string; mfaCode?: string; recoveryCode?: string } }>("/api/v1/auth/mfa/totp", async (request, reply) => {
    const body = request.body ?? {};
    const credential = sessionCredentialFromRequest(undefined, request.headers);
    const session = findSessionFromCredential(store, credential);
    if (!session) return unauthorized(reply, "Bearer session required");
    const user = store.state.users.find((item) => item.id === session.userId);
    if (!user) return unauthorized(reply, "Unknown user session");
    if (isDisabledUser(user)) return forbidden(reply, "User account is disabled");
    if (!isTotpEnabled(user.mfa)) return badRequest(reply, "TOTP MFA is not enabled");
    const currentPasswordHash = user.passwordHash;
    if (currentPasswordHash) {
      const verification = await passwordVerifier.verify(body.currentPassword ?? "", currentPasswordHash);
      if (verification.status === "saturated") return authenticationCapacityExceeded(reply);
      if (!verification.ok) return unauthorized(reply, "Invalid current password");
    }
    const outcome = await runPhasedAuthMutation(request, store, durableMutations, () => {
      const currentSession = findSessionFromCredential(store, credential);
      if (!currentSession || currentSession.id !== session.id) return { status: "unauthorized" as const };
      const currentUser = store.state.users.find((item) => item.id === user.id);
      if (!currentUser || currentUser.passwordHash !== currentPasswordHash) return { status: "credentials_changed" as const };
      if (isDisabledUser(currentUser)) return { status: "disabled" as const };
      if (!isTotpEnabled(currentUser.mfa)) return { status: "not_enabled" as const };
      if (verifyLoginMfa(currentUser, body.mfaCode, body.recoveryCode) !== "ok") return { status: "invalid_mfa" as const };
      currentUser.mfa = undefined;
      currentUser.updatedAt = nowIso();
      store.state.sessions = store.state.sessions.filter((item) => item.userId !== currentUser.id || item.id === currentSession.id);
      store.save();
      flushStore(store);
      return { status: "disabled_mfa" as const, user: currentUser };
    });
    if (outcome.status === "unauthorized") return unauthorized(reply, "Bearer session required");
    if (outcome.status === "credentials_changed") return unauthorized(reply, "Login credentials changed; retry MFA removal");
    if (outcome.status === "disabled") return forbidden(reply, "User account is disabled");
    if (outcome.status === "not_enabled") return badRequest(reply, "TOTP MFA is not enabled");
    if (outcome.status === "invalid_mfa") return unauthorized(reply, "Invalid MFA code");
    return { mfa: publicMfaInfo(outcome.user.mfa), user: publicUser(outcome.user) };
  });

  app.get("/api/v1/auth/sessions", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const now = Date.now();
    return store.state.sessions.filter((session) => session.userId === userId && Date.parse(session.expiresAt) > now).map(publicSession);
  });

  app.delete<{ Params: { sessionId: string } }>("/api/v1/auth/sessions/:sessionId", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const session = store.state.sessions.find((item) => item.id === request.params.sessionId && item.userId === userId);
    if (!session) return notFound(reply, "Session not found");
    const currentSession = sessionFromRequest(store, undefined, request.headers);
    const revokedSessionIds = revokeSessionFamily(store, session);
    store.save();
    for (const sessionId of revokedSessionIds) disconnectRealtimeSession(sessionId);
    if (!currentSession || revokedSessionIds.has(currentSession.id)) clearSessionCookie(reply);
    return { ok: true };
  });

  app.get("/api/v1/auth/oidc/config", async (request) => {
    const config = oidcProviderConfig(request.headers);
    if (!config) return { enabled: false };
    return { enabled: true, issuer: config.issuer, clientId: config.clientId, scope: config.scope, displayName: config.displayName, redirectUri: config.redirectUri };
  });

  app.post<{ Body: { returnTo?: string } }>("/api/v1/auth/oidc/start", async (request, reply) => {
    const config = oidcProviderConfig(request.headers);
    if (!config) return badRequest(reply, "OIDC is not configured");
    try {
      const authorization = await createOidcAuthorization(request, store, config, request.body.returnTo, durableMutations);
      attachOidcTransactionCookie(reply, authorization.transactionToken, authorization.expiresAt);
      const { transactionToken: _transactionToken, ...publicAuthorization } = authorization;
      return publicAuthorization;
    } catch (error) {
      return badRequest(reply, errorMessage(error));
    }
  });

  app.get<{ Querystring: { returnTo?: string } }>("/api/v1/auth/oidc/start", async (request, reply) => {
    const config = oidcProviderConfig(request.headers);
    if (!config) return badRequest(reply, "OIDC is not configured");
    try {
      const authorization = await createOidcAuthorization(request, store, config, request.query.returnTo, durableMutations);
      attachOidcTransactionCookie(reply, authorization.transactionToken, authorization.expiresAt);
      return reply.redirect(authorization.authorizationUrl);
    } catch (error) {
      return badRequest(reply, errorMessage(error));
    }
  });

  app.get<{ Querystring: { code?: string; state?: string; error?: string; error_description?: string } }>("/api/v1/auth/oidc/callback", async (request, reply) => {
    const transactionToken = oidcTransactionTokenFromHeaders(request.headers);
    clearOidcTransactionCookie(reply);
    if (request.query.error) return unauthorized(reply, request.query.error_description ?? request.query.error);
    if (!request.query.code || !request.query.state) return badRequest(reply, "OIDC callback requires code and state");
    if (!transactionToken || !equalOpaqueTokens(transactionToken, request.query.state)) return unauthorized(reply, "OIDC callback transaction did not originate in this browser");
    const config = oidcProviderConfig(request.headers);
    if (!config) return badRequest(reply, "OIDC is not configured");
    try {
      const login = await completeOidcCallback(request, store, config, request.query.code, request.query.state, durableMutations);
      attachSessionCookie(reply, login.token, login.session);
      if (login.returnTo) return reply.redirect(ssoRedirectUrl(login.returnTo, cookieSessionBearerMarker, login.user.id));
      return { token: login.token, session: publicSession(login.session), user: publicUser(login.user), memberships: store.state.members.filter((member) => member.userId === login.user.id).map(publicCampaignMember), serverAdmin: isServerAdminUser(store, login.user.id), identity: publicIdentity(login.identity) };
    } catch (error) {
      return unauthorized(reply, `OIDC callback failed: ${errorMessage(error)}`);
    }
  });

  app.post<{ Body: { expectedUserId?: string } }>("/api/v1/auth/session/upgrade-cookie", async (request, reply) => {
    const expectedUserId = request.body?.expectedUserId?.trim();
    if (!expectedUserId) return badRequest(reply, "Cookie upgrade requires the expected user id");
    const credential = sessionCredentialFromRequest(request.url, request.headers);
    if (credential.status !== "valid" || credential.source === "cookie") return unauthorized(reply, "A legacy bearer session is required for cookie upgrade");
    const credentialHash = hashSessionToken(credential.token);
    const now = Date.now();
    const parentSession = store.state.sessions.find((item) => Date.parse(item.expiresAt) > now && item.tokenHash === credentialHash && !item.cookieUpgradeParentSessionId);
    if (!parentSession) return unauthorized(reply, "Legacy session is unknown or expired");
    if (parentSession.userId !== expectedUserId) return unauthorized(reply, "Legacy session does not match the expected user");
    const pendingSiblings = store.state.sessions.filter((item) => item.cookieUpgradeParentSessionId === parentSession.id && Date.parse(item.expiresAt) > now);
    if (pendingSiblings.length >= 4) {
      reply.header("Retry-After", "300");
      return reply.code(429).send({ error: "session_cookie_upgrade_limited", message: "Too many cookie upgrades are awaiting confirmation. Retry after they expire." });
    }
    // A pending cookie is a sibling session, never a rotation of the bearer
    // session itself. Retries therefore cannot invalidate a cookie another
    // tab already received. Confirmation atomically promotes one child and
    // revokes the bearer plus every sibling.
    const created = createUserSession(store, parentSession.userId);
    const session = created.session;
    session.cookieUpgradeParentSessionId = parentSession.id;
    const parentExpiresAt = parentSession.deferredCookieSessionExpiresAt ?? parentSession.expiresAt;
    session.cookieUpgradeExpiresAt = new Date(Math.min(Date.parse(parentExpiresAt), now + 5 * 60 * 1_000)).toISOString();
    session.expiresAt = session.cookieUpgradeExpiresAt;
    session.activeOrganizationId = parentSession.activeOrganizationId;
    session.updatedAt = nowIso();
    store.save();
    attachSessionCookie(reply, created.token, session);
    reply.header("x-otte-session-transport", "cookie-pending-revocation");
    reply.header("cache-control", "no-store");
    return { ok: true, session: publicSession(session), upgradeExpiresAt: session.cookieUpgradeExpiresAt };
  });

  app.post<{ Body: { expectedUserId?: string } }>("/api/v1/auth/session/upgrade-cookie/confirm", async (request, reply) => {
    const expectedUserId = request.body?.expectedUserId?.trim();
    if (!expectedUserId) return badRequest(reply, "Cookie upgrade confirmation requires the expected user id");
    const credential = sessionCredentialFromRequest(request.url, request.headers);
    if (credential.status !== "valid" || credential.source !== "cookie") return unauthorized(reply, "The upgraded session cookie is required");
    const currentHash = hashSessionToken(credential.token);
    const session = store.state.sessions.find((item) => item.tokenHash === currentHash && Date.parse(item.expiresAt) > Date.now());
    if (!session) return unauthorized(reply, "Upgraded session is unknown or expired");
    if (session.userId !== expectedUserId) return unauthorized(reply, "Upgraded session does not match the expected user");
    const now = Date.now();
    const parentSessionId = session.cookieUpgradeParentSessionId;
    if (!parentSessionId && session.cookieUpgradeConfirmedAt) {
      // The first confirmation may have committed even when its response was
      // lost. Only a session marked by that commit is an idempotent retry;
      // an unrelated cookie for the same account must not confirm an upgrade.
      attachSessionCookie(reply, credential.token, session);
      return { ok: true, upgradeConfirmed: true, session: publicSession(session) };
    }
    const parentSession = parentSessionId ? store.state.sessions.find((item) => item.id === parentSessionId) : undefined;
    if (!parentSessionId || !parentSession || parentSession.userId !== session.userId || Date.parse(parentSession.expiresAt) <= now || Date.parse(session.cookieUpgradeExpiresAt ?? "") <= now) {
      return unauthorized(reply, "No pending legacy session upgrade is bound to this cookie");
    }
    store.state.sessions = store.state.sessions.filter((item) =>
      item.id === session.id || (item.id !== parentSessionId && item.cookieUpgradeParentSessionId !== parentSessionId),
    );
    session.expiresAt = parentSession.deferredCookieSessionExpiresAt ?? parentSession.expiresAt;
    delete session.cookieUpgradeParentSessionId;
    delete session.cookieUpgradeExpiresAt;
    session.updatedAt = nowIso();
    session.cookieUpgradeConfirmedAt = session.updatedAt;
    store.save();
    attachSessionCookie(reply, credential.token, session);
    reply.header("x-otte-session-transport", "cookie");
    reply.header("cache-control", "no-store");
    return { ok: true, upgradeConfirmed: true, session: publicSession(session) };
  });

  app.post("/api/v1/auth/logout", async (request, reply) => {
    const session = sessionFromRequest(store, undefined, request.headers);
    if (!session) return unauthorized(reply, "Missing session token");
    const revokedSessionIds = revokeSessionFamily(store, session);
    store.save();
    for (const sessionId of revokedSessionIds) disconnectRealtimeSession(sessionId);
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.get<{ Querystring: { include?: "workspace" } }>("/api/v1/auth/session", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const session = sessionFromRequest(store, undefined, request.headers);
    const user = store.state.users.find((item) => item.id === userId);
    if (!user) return unauthorized(reply, "Unknown user session");
    const organization = organizationWorkspaceForRequest(store, userId, request.headers);
    const campaigns = request.query.include === "workspace" ? organizationCampaigns(store, organization.id, userId) : undefined;
    const current = {
      user: publicUser(user),
      session: session ? publicSession(session) : undefined,
      memberships: store.state.members.filter((member) => member.userId === userId).map(publicCampaignMember),
      serverAdmin: isServerAdminUser(store, userId),
      serverAdmins: serverAdminRuntimePosture(store),
      organization,
      organizations: organizationWorkspaceInfos(store, userId, campaigns && { id: organization.id, campaignCount: campaigns.length }),
    };
    if (!campaigns) return current;
    const organizationInvites = organizationInviteInfos(store, organization.id, userId);
    return {
      ...current,
      workspaceResources: {
        campaigns,
        organizationMembers: organizationMemberInfos(store, organization.id),
        ...(organizationInvites && { organizationInvites }),
      },
    };
  });

  app.get("/api/v1/auth/profile", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    const user = store.state.users.find((item) => item.id === userId);
    if (!user) return unauthorized(reply, "Unknown user session");
    return { user: publicUser(user) };
  });

  app.patch<{ Body: UserProfilePatchBody }>("/api/v1/auth/profile", async (request, reply) => {
    const userId = requireUser(store, reply, request.headers);
    if (typeof userId !== "string") return userId;
    if (!opaqueHeaderText(request.headers["idempotency-key"])) return badRequest(reply, "Profile updates require an Idempotency-Key header");
    const user = store.state.users.find((item) => item.id === userId);
    if (!user) return unauthorized(reply, "Unknown user session");
    const revision = requireExpectedRevision(reply, { resourceType: "user", resourceId: user.id, currentUpdatedAt: user.updatedAt, expectedUpdatedAt: request.body?.expectedUpdatedAt, current: publicUser(user), label: "Profile" });
    if (revision !== true) return revision;
    const normalized = normalizeUserProfilePatch(request.body, user.preferences);
    if (!normalized.ok) return badRequest(reply, normalized.error);
    const changedFields = Object.keys(normalized.value).sort();
    Object.assign(user, normalized.value, { updatedAt: nextRevisionTimestamp(user.updatedAt) });
    appendServerAuditLog(store, userId, { action: "auth.profile.update", targetType: "user", targetId: user.id, after: { changedFields } });
    store.save();
    return { user: publicUser(user) };
  });
}
