import {
  type AuthIdentity, createTimestamped, type EmailOutboxMessage, nowIso, type OAuthLoginState, type PasswordResetToken,
  type PermissionName, type User, type UserSession,
} from "@open-tabletop/core";
import type { FastifyReply, FastifyRequest } from "fastify";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { pruneExpiredPasswordResetTokens } from "./admin-identity-operations.js";
import { appendSystemAuditLog, base64Url, flushStore, hashSessionToken, isOptionalString, safeStringEqual } from "./app-values.js";
import { passwordResetTtlMs, passwordResetUrl, sanitizeReturnTo } from "./auth-links.js";
import { legacyUserHeaderEnabled } from "./auth-runtime-config.js";
import { BoundedPasswordVerifier } from "./auth-security.js";
import { deliverEmailMessage, emailWebhookUrl } from "./email-outbox.js";
import { oidcJsonRequest } from "./oidc-http-security.js";
import { discoverOidc, type OidcDiscoveryDocument, oidcHttpSecurityOptions, type OidcProviderConfig } from "./oidc-provider.js";
import { appendSetCookie, createUserSession, sessionCookieSecure } from "./request-access.js";
import { DurableMutationCoordinator, runPhasedAuthMutation } from "./request-durability.js";
import { badRequest, forbidden, unauthorized } from "./route-errors.js";
import { isRecord } from "./route-input.js";
import { sessionCredentialFromRequest } from "./session-transport-auth.js";
import type { StateStore } from "./store.js";
import { isDisabledUser, isTotpEnabled, normalizeDisplayName, normalizeEmail } from "./user-profile.js";

export const AUTH_DUMMY_PASSWORD_HASH = "scrypt:open-tabletop-login-timing:QolQTrS3N3nn0ZKOxvK8ocMGR3Mv14FcDCIpIxcT0PU";

interface OidcTokenResponse {
  access_token?: string;
  token_type?: string;
  id_token?: string;
  expires_in?: number;
}

interface OidcClaims {
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
  preferred_username?: unknown;
}

export async function createOidcAuthorization(request: FastifyRequest, store: StateStore, config: OidcProviderConfig, requestedReturnTo: string | undefined, coordinator: DurableMutationCoordinator): Promise<{ authorizationUrl: string; expiresAt: string; provider: Pick<OidcProviderConfig, "issuer" | "clientId" | "scope" | "displayName" | "redirectUri">; transactionToken: string }> {
  const discovery = await discoverOidc(config);
  return runPhasedAuthMutation(request, store, coordinator, () => {
    const stateToken = `oss_${randomBytes(32).toString("base64url")}`;
    const nonce = randomBytes(32).toString("base64url");
    const codeVerifier = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const oauthState = createTimestamped("oauth", { provider: "oidc" as const, issuer: config.issuer, stateHash: hashSessionToken(stateToken), codeVerifier, nonceHash: hashSessionToken(nonce), redirectUri: config.redirectUri, returnTo: sanitizeReturnTo(requestedReturnTo), expiresAt }) satisfies OAuthLoginState;
    store.state.oauthStates.push(oauthState);
    pruneExpiredOAuthStates(store);
    store.save();
    flushStore(store);

    const url = new URL(discovery.authorization_endpoint);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("client_id", config.clientId);
    url.searchParams.set("redirect_uri", config.redirectUri);
    url.searchParams.set("scope", config.scope);
    url.searchParams.set("state", stateToken);
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("code_challenge", base64Url(createHash("sha256").update(codeVerifier).digest()));
    url.searchParams.set("code_challenge_method", "S256");

    return { authorizationUrl: url.toString(), expiresAt, provider: { issuer: config.issuer, clientId: config.clientId, scope: config.scope, displayName: config.displayName, redirectUri: config.redirectUri }, transactionToken: stateToken };
  });
}

export async function completeOidcCallback(request: FastifyRequest, store: StateStore, config: OidcProviderConfig, code: string, stateToken: string, coordinator: DurableMutationCoordinator): Promise<{ token: string; session: UserSession; user: User; identity: AuthIdentity; returnTo?: string }> {
  const oauthState = await runPhasedAuthMutation(request, store, coordinator, () => {
    pruneExpiredOAuthStates(store);
    const stateHash = hashSessionToken(stateToken);
    const stateIndex = store.state.oauthStates.findIndex((state) => state.provider === "oidc" && state.issuer === config.issuer && state.stateHash === stateHash && Date.parse(state.expiresAt) > Date.now());
    if (stateIndex < 0) throw new Error("Unknown or expired OIDC state");
    const consumed = store.state.oauthStates.splice(stateIndex, 1)[0]!;
    store.save();
    flushStore(store);
    return consumed;
  });
  const discovery = await discoverOidc(config);
  const token = await exchangeOidcCode(config, discovery, oauthState, code);
  const claims = await fetchOidcUserInfo(config, discovery, token);
  return runPhasedAuthMutation(request, store, coordinator, () => {
    const { user, identity } = upsertOidcUser(store, config, claims);
    if (isDisabledUser(user)) throw new Error("User account is disabled");
    const session = createUserSession(store, user.id);
    store.save();
    flushStore(store);
    return { token: session.token, session: session.session, user, identity, returnTo: oauthState.returnTo };
  });
}

async function exchangeOidcCode(config: OidcProviderConfig, discovery: OidcDiscoveryDocument, oauthState: OAuthLoginState, code: string): Promise<OidcTokenResponse> {
  const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: oauthState.redirectUri, client_id: config.clientId, code_verifier: oauthState.codeVerifier });
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  if (config.clientSecret && config.tokenAuth === "client_secret_basic") {
    headers.authorization = `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`;
  } else if (config.clientSecret && config.tokenAuth === "client_secret_post") {
    body.set("client_secret", config.clientSecret);
  }

  const token = await oidcJsonRequest<OidcTokenResponse>(discovery.token_endpoint, { method: "POST", headers, body: body.toString() }, oidcHttpSecurityOptions(config));
  if (!token.access_token) throw new Error("Token endpoint did not return an access token");
  return token;
}

async function fetchOidcUserInfo(config: OidcProviderConfig, discovery: OidcDiscoveryDocument, token: OidcTokenResponse): Promise<{ subject: string; email?: string; emailVerified: boolean; displayName: string }> {
  const claims = await oidcJsonRequest<OidcClaims>(discovery.userinfo_endpoint!, { headers: { authorization: `Bearer ${token.access_token}` } }, oidcHttpSecurityOptions(config));
  if (typeof claims.sub !== "string" || claims.sub.length === 0) throw new Error("UserInfo response is missing sub");
  const claimedEmail = typeof claims.email === "string" ? normalizeEmail(claims.email) : undefined;
  const emailVerified = claims.email_verified === true;
  const name = typeof claims.name === "string" ? normalizeDisplayName(claims.name) : undefined;
  const preferredUsername = typeof claims.preferred_username === "string" ? normalizeDisplayName(claims.preferred_username) : undefined;
  return { subject: claims.sub, ...(emailVerified && claimedEmail ? { email: claimedEmail } : {}), emailVerified, displayName: name ?? preferredUsername ?? claimedEmail?.split("@")[0] ?? claims.sub };
}

function upsertOidcUser(store: StateStore, config: OidcProviderConfig, claims: { subject: string; email?: string; emailVerified: boolean; displayName: string }): { user: User; identity: AuthIdentity } {
  // Only the literal OIDC boolean claim is trusted for email ownership. Keep
  // this check at the account-link boundary as defense in depth even though
  // fetchOidcUserInfo also withholds unverified email claims.
  const verifiedEmail = claims.emailVerified === true ? claims.email : undefined;
  const existingIdentity = store.state.identities.find((identity) => identity.provider === "oidc" && identity.issuer === config.issuer && identity.subject === claims.subject);
  if (existingIdentity) {
    const user = store.state.users.find((item) => item.id === existingIdentity.userId);
    if (!user) throw new Error("OIDC identity points to a missing user");
    const conflictingUser = verifiedEmail ? store.state.users.find((item) => item.id !== user.id && normalizeEmail(item.email) === verifiedEmail) : undefined;
    if (verifiedEmail && !conflictingUser) {
      if (user.email !== verifiedEmail) {
        user.email = verifiedEmail;
        user.updatedAt = nowIso();
      }
      existingIdentity.email = verifiedEmail;
    }
    existingIdentity.updatedAt = nowIso();
    return { user, identity: existingIdentity };
  }

  const matchingEmailUser = verifiedEmail ? store.state.users.find((item) => normalizeEmail(item.email) === verifiedEmail) : undefined;
  const privilegedEmailCollision = matchingEmailUser ? oidcEmailLinkTargetIsPrivileged(store, matchingEmailUser) : false;
  let user = privilegedEmailCollision ? undefined : matchingEmailUser;
  const linkedByVerifiedEmail = Boolean(user);
  if (!user) {
    user = createTimestamped("usr", {
      displayName: claims.displayName,
      // Never auto-link or duplicate the email of a privileged local account.
      // The isolated SSO identity can be explicitly associated out-of-band
      // after an administrator verifies both principals.
      email: privilegedEmailCollision ? undefined : verifiedEmail,
    }) satisfies User;
    store.state.users.push(user);
  }
  const identity = createTimestamped("ident", { userId: user.id, provider: "oidc" as const, issuer: config.issuer, subject: claims.subject, email: privilegedEmailCollision ? undefined : verifiedEmail }) satisfies AuthIdentity;
  store.state.identities.push(identity);
  appendSystemAuditLog(store, { action: "auth.oidc.identity.link", targetType: "user", targetId: user.id, after: { identityId: identity.id, linkMode: linkedByVerifiedEmail ? "verified_email" : privilegedEmailCollision ? "privileged_email_collision_isolated" : "isolated_oidc_user", verifiedEmailAccepted: Boolean(verifiedEmail && !privilegedEmailCollision) } });
  return { user, identity };
}

function oidcEmailLinkTargetIsPrivileged(store: StateStore, user: User): boolean {
  if (user.serverAdmin || user.disabledAt) return true;
  if (store.state.organizationMembers.some((member) => member.userId === user.id && (member.role === "owner" || member.role === "admin"))) return true;
  if (store.state.campaigns.some((campaign) => campaign.ownerUserId === user.id)) return true;
  if (store.state.members.some((member) => member.userId === user.id && (member.role === "owner" || member.role === "gm" || member.role === "assistant_gm"))) return true;
  const privilegedPermissions = new Set<PermissionName>(["campaign.update", "campaign.delete", "plugin.install", "plugin.configure", "combat.manage", "token.reveal", "ai.applyChanges"]);
  const now = Date.now();
  return store.state.permissionGrants.some((grant) => grant.subjectType === "user" && grant.subjectId === user.id && (!grant.expiresAt || Date.parse(grant.expiresAt) > now) && grant.permissions.some((permission) => privilegedPermissions.has(permission)));
}

export function publicIdentity(identity: AuthIdentity): Omit<AuthIdentity, "createdAt" | "updatedAt"> {
  return { id: identity.id, userId: identity.userId, provider: identity.provider, issuer: identity.issuer, subject: identity.subject, email: identity.email };
}

function pruneExpiredOAuthStates(store: StateStore): void {
  const now = Date.now();
  store.state.oauthStates = store.state.oauthStates.filter((state) => Date.parse(state.expiresAt) > now);
}

export function ssoRedirectUrl(returnTo: string, token: string, userId: string): string {
  const url = new URL(returnTo);
  url.hash = new URLSearchParams({ ssoToken: token, ssoUserId: userId }).toString();
  return url.toString();
}

export function findLoginUser(store: StateStore, input: { userId?: string; email?: string }): User | undefined {
  const email = normalizeEmail(input.email);
  if (email !== undefined) return store.state.users.find((user) => normalizeEmail(user.email) === email);
  if (input.userId && legacyUserHeaderEnabled()) return store.state.users.find((user) => user.id === input.userId);
  return undefined;
}

export function isValidLoginInput(value: unknown): value is { userId?: string; email?: string; password?: string; mfaCode?: string; recoveryCode?: string } {
  if (!isRecord(value)) return false;
  return [value.userId, value.email, value.password, value.mfaCode, value.recoveryCode].every(isOptionalString);
}

export function loginThrottleAccount(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  const email = typeof value.email === "string" ? normalizeEmail(value.email) : undefined;
  if (email) return email;
  return typeof value.userId === "string" ? value.userId : undefined;
}

export function allowPasswordlessDevelopmentLogin(input: { password?: string; mfaCode?: string; recoveryCode?: string }): boolean {
  return process.env.NODE_ENV !== "production" && input.password === undefined && input.mfaCode === undefined && input.recoveryCode === undefined;
}

type PreparedInviteAuthentication =
  | { kind: "session"; sessionId: string; userId: string }
  | { kind: "existing"; userId: string; passwordHash?: string }
  | { kind: "new"; email: string; displayName: string; passwordHash: string }
  | { kind: "reply"; response: FastifyReply };

export interface InviteCredentials {
  accountMode?: "existing" | "new";
  userId?: string;
  email?: string;
  displayName?: string;
  password?: string;
  mfaCode?: string;
  recoveryCode?: string;
}

export function inviteAuthenticationUsesExplicitCredentials(input: InviteCredentials): boolean {
  return input.accountMode !== undefined || input.userId !== undefined || input.email !== undefined || input.displayName !== undefined || input.password !== undefined;
}

export async function prepareInviteAuthentication(store: StateStore, headers: Record<string, string | string[] | undefined>, input: InviteCredentials, reply: FastifyReply, passwordVerifier: BoundedPasswordVerifier): Promise<PreparedInviteAuthentication> {
  if (!inviteAuthenticationUsesExplicitCredentials(input)) {
    const credential = sessionCredentialFromRequest(undefined, headers);
    if (credential.status === "valid") {
      const tokenHash = hashSessionToken(credential.token);
      const session = store.state.sessions.find((item) => item.tokenHash === tokenHash && Date.parse(item.expiresAt) > Date.now());
      if (!session) return { kind: "reply", response: unauthorized(reply, "Unknown user session") };
      return { kind: "session", sessionId: session.id, userId: session.userId };
    }
  }

  const existingUser = findLoginUser(store, input);
  // Keep token-only and legacy clients working. An explicit account choice
  // must never fall back to the other operation, even with a session cookie.
  if (input.accountMode !== undefined) {
    if (input.accountMode !== "existing" && input.accountMode !== "new") return { kind: "reply", response: badRequest(reply, "Choose an existing or new account") };
    if (input.userId !== undefined || !normalizeEmail(input.email)) return { kind: "reply", response: badRequest(reply, "A valid email is required") };
    if (!isUsablePassword(input.password)) return { kind: "reply", response: badRequest(reply, "Password must be at least 8 characters") };
    if (input.accountMode === "existing" ? !existingUser?.passwordHash : existingUser) {
      // Match the password work and generic failure of an incorrect login.
      const work = await passwordVerifier.hash(input.password);
      if (work.status !== "hashed") return { kind: "reply", response: authenticationCapacityExceeded(reply) };
      return { kind: "reply", response: unauthorized(reply, "Invalid login credentials") };
    }
  }
  if (existingUser) {
    if (!input.accountMode && existingUser.passwordResetRequired) return { kind: "reply", response: forbidden(reply, "Password reset required") };
    if (!existingUser.passwordHash && !allowPasswordlessDevelopmentLogin(input)) return { kind: "reply", response: unauthorized(reply, "Invalid login credentials") };
    if (existingUser.passwordHash) {
      const verification = await passwordVerifier.verify(input.password ?? "", existingUser.passwordHash);
      if (verification.status === "saturated") return { kind: "reply", response: authenticationCapacityExceeded(reply) };
      if (!verification.ok) return { kind: "reply", response: unauthorized(reply, "Invalid login credentials") };
    }
    return { kind: "existing", userId: existingUser.id, passwordHash: existingUser.passwordHash };
  }
  if (input.userId) return { kind: "reply", response: unauthorized(reply, "Unknown login identity") };

  const email = normalizeEmail(input.email);
  if (!email) return { kind: "reply", response: badRequest(reply, "A valid email is required") };
  if (!isUsablePassword(input.password)) return { kind: "reply", response: badRequest(reply, "Password must be at least 8 characters") };
  const displayName = normalizeDisplayName(input.displayName) ?? email.split("@")[0] ?? "Player";
  const passwordHash = await passwordVerifier.hash(input.password);
  if (passwordHash.status !== "hashed") return { kind: "reply", response: authenticationCapacityExceeded(reply) };
  return { kind: "new", email, displayName, passwordHash: passwordHash.hash };
}

export async function issuePasswordReset(store: StateStore, user: User, requestedByUserId: string | undefined, requestedReturnTo: string | undefined): Promise<{ reset: PasswordResetToken; email: EmailOutboxMessage; token: string }> {
  if (!user.email) throw new Error("User does not have an email address");
  pruneExpiredPasswordResetTokens(store);
  const token = `opr_${randomBytes(32).toString("base64url")}`;
  const reset = createTimestamped("reset", { userId: user.id, email: normalizeEmail(user.email)!, tokenHash: hashSessionToken(token), expiresAt: new Date(Date.now() + passwordResetTtlMs()).toISOString(), requestedByUserId }) satisfies PasswordResetToken;
  store.state.passwordResetTokens.push(reset);

  const resetUrl = passwordResetUrl(token, requestedReturnTo);
  const email = createTimestamped("email", { to: reset.email, subject: "Reset your OpenTabletop password", text: [`A password reset was requested for ${user.displayName}.`, resetUrl ? `Open this link to reset your password: ${resetUrl}` : `Use this reset token: ${token}`, "If you did not request this, you can ignore this message."].join("\n\n"), status: "pending" as const, provider: emailWebhookUrl() ? ("webhook" as const) : ("outbox" as const), metadata: { kind: "password_reset", userId: user.id, resetId: reset.id } }) satisfies EmailOutboxMessage;
  store.state.emailOutbox.push(email);
  await deliverEmailMessage(email);
  return { reset, email, token };
}

export function confirmPasswordReset(store: StateStore, token: string | undefined, passwordHash: string): { token: string; session: UserSession; user: User } {
  pruneExpiredPasswordResetTokens(store);
  const reset = findUsablePasswordResetToken(store, token);
  if (!reset) throw new Error("Unknown or expired password reset token");
  const user = store.state.users.find((item) => item.id === reset.userId);
  if (!user) throw new Error("Password reset user is missing");
  if (isDisabledUser(user)) throw new Error("User account is disabled");
  setUserPasswordHash(user, passwordHash, false);
  const now = nowIso();
  reset.usedAt = now;
  reset.updatedAt = now;
  store.state.sessions = store.state.sessions.filter((session) => session.userId !== user.id);
  const session = createUserSession(store, user.id);
  return { token: session.token, session: session.session, user };
}

export function findUsablePasswordResetToken(store: StateStore, token: unknown): PasswordResetToken | undefined {
  if (typeof token !== "string" || !/^opr_[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
  const tokenHash = hashSessionToken(token);
  let matched: PasswordResetToken | undefined;
  // Scan the complete bounded reset-token ledger so a plausible token does not
  // reveal its position through an early-exit string comparison.
  for (const candidate of store.state.passwordResetTokens) {
    if (safeStringEqual(candidate.tokenHash, tokenHash)) matched = candidate;
  }
  if (!matched || matched.usedAt || Date.parse(matched.expiresAt) <= Date.now()) return undefined;
  return matched;
}

export function setUserPasswordHash(user: User, passwordHash: string, passwordResetRequired: boolean): void {
  const now = nowIso();
  user.passwordHash = passwordHash;
  user.passwordUpdatedAt = now;
  user.passwordResetRequired = passwordResetRequired;
  user.updatedAt = now;
}

type MfaVerificationResult = "ok" | "required" | "invalid";

export function verifyLoginMfa(user: User, mfaCode: string | undefined, recoveryCode: string | undefined): MfaVerificationResult {
  if (!isTotpEnabled(user.mfa)) return "ok";
  if (verifyTotpCode(user.mfa.totpSecret, mfaCode)) {
    markMfaVerified(user);
    return "ok";
  }
  if (consumeRecoveryCode(user, recoveryCode)) {
    markMfaVerified(user);
    return "ok";
  }
  return mfaCode || recoveryCode ? "invalid" : "required";
}

function markMfaVerified(user: User): void {
  if (!user.mfa) return;
  const now = nowIso();
  user.mfa.lastVerifiedAt = now;
  user.updatedAt = now;
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpUri(user: User, secret: string): string {
  const issuer = "OpenTabletop";
  const label = encodeURIComponent(`${issuer}:${user.email ?? user.displayName}`);
  const params = new URLSearchParams({ secret, issuer, algorithm: "SHA1", digits: "6", period: "30" });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function verifyTotpCode(secret: string | undefined, code: unknown, nowMs = Date.now()): boolean {
  const normalizedCode = typeof code === "string" ? code.trim() : undefined;
  if (!secret || !normalizedCode || !/^\d{6}$/.test(normalizedCode)) return false;
  const counter = Math.floor(nowMs / 30_000);
  for (let offset = -1; offset <= 1; offset += 1) {
    if (totpCode(secret, counter + offset) === normalizedCode) return true;
  }
  return false;
}

function totpCode(secret: string, counter: number): string {
  const counterBytes = Buffer.alloc(8);
  counterBytes.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBytes.writeUInt32BE(counter % 0x100000000, 4);
  const digest = createHmac("sha1", base32Decode(secret)).update(counterBytes).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary = ((digest[offset]! & 0x7f) << 24) | ((digest[offset + 1]! & 0xff) << 16) | ((digest[offset + 2]! & 0xff) << 8) | (digest[offset + 3]! & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

export function generateRecoveryCodes(): string[] {
  return Array.from({ length: 8 }, () => `otr-${randomBytes(4).toString("hex")}-${randomBytes(4).toString("hex")}`);
}

function consumeRecoveryCode(user: User, recoveryCode: string | undefined): boolean {
  const code = normalizeRecoveryCode(recoveryCode);
  const hashes = user.mfa?.recoveryCodeHashes;
  if (!code || !hashes?.length) return false;
  const codeHash = hashSessionToken(code);
  const index = hashes.findIndex((hash: string) => safeStringEqual(hash, codeHash));
  if (index < 0) return false;
  hashes.splice(index, 1);
  user.mfa!.recoveryCodesUpdatedAt = nowIso();
  return true;
}

function normalizeRecoveryCode(value: unknown): string | undefined {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : undefined;
  return normalized || undefined;
}

const base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(input: Buffer): string {
  let output = "";
  let value = 0;
  let bits = 0;
  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += base32Alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
      value &= (1 << bits) - 1;
    }
  }
  if (bits > 0) output += base32Alphabet[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[=\s-]/g, "");
  const bytes: number[] = [];
  let value = 0;
  let bits = 0;
  for (const char of clean) {
    const index = base32Alphabet.indexOf(char);
    if (index < 0) throw new Error("Invalid base32 character");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
      value &= (1 << bits) - 1;
    }
  }
  return Buffer.from(bytes);
}

export function authenticationCapacityExceeded(reply: FastifyReply): FastifyReply {
  reply.header("Retry-After", "1");
  return reply.code(503).send({ error: "authentication_capacity_exceeded", message: "Authentication is busy. Try again shortly." });
}

const plainOidcTransactionCookieName = "otte_oidc_transaction";

const hostOidcTransactionCookieName = "__Host-otte_oidc_transaction";

export function attachOidcTransactionCookie(reply: FastifyReply, token: string, expiresAt: string): void {
  const maxAgeSeconds = Math.max(60, Math.min(600, Math.floor((Date.parse(expiresAt) - Date.now()) / 1_000)));
  const secure = sessionCookieSecure();
  appendSetCookie(reply, [
    `${secure ? hostOidcTransactionCookieName : plainOidcTransactionCookieName}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
    secure ? "Secure" : undefined,
  ].filter((part): part is string => Boolean(part)).join("; "));
  reply.header("cache-control", "no-store");
}

export function clearOidcTransactionCookie(reply: FastifyReply): void {
  const secure = sessionCookieSecure();
  for (const cookieSecure of [secure, !secure]) {
    appendSetCookie(reply, [
      `${cookieSecure ? hostOidcTransactionCookieName : plainOidcTransactionCookieName}=`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      "Max-Age=0",
      "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
      cookieSecure ? "Secure" : undefined,
    ].filter((part): part is string => Boolean(part)).join("; "));
  }
  reply.header("cache-control", "no-store");
}

export function oidcTransactionTokenFromHeaders(headers: Record<string, string | string[] | undefined>): string | undefined {
  const cookieHeaders = headers.cookie === undefined ? [] : Array.isArray(headers.cookie) ? headers.cookie : [headers.cookie];
  const parts = cookieHeaders.flatMap((header) => header.split(";")).map((part) => part.trim());
  const hostValues = parts.filter((part) => part.startsWith(`${hostOidcTransactionCookieName}=`)).map((part) => part.slice(hostOidcTransactionCookieName.length + 1));
  const plainValues = parts.filter((part) => part.startsWith(`${plainOidcTransactionCookieName}=`)).map((part) => part.slice(plainOidcTransactionCookieName.length + 1));
  const values = hostValues.length > 0 ? hostValues : sessionCookieSecure() ? [] : plainValues;
  if (values.length !== 1 || !values[0]) return undefined;
  try {
    return decodeURIComponent(values[0]);
  } catch {
    return undefined;
  }
}

export function isUsablePassword(value: string | undefined): value is string {
  return typeof value === "string" && value.length >= 8;
}

export function publicRegistrationEnabled(): boolean {
  const configured = process.env.OTTE_PUBLIC_REGISTRATION?.trim().toLowerCase();
  if (configured === "true" || configured === "1" || configured === "yes" || configured === "on") return true;
  if (configured === "false" || configured === "0" || configured === "no" || configured === "off") return false;
  return process.env.NODE_ENV !== "production";
}
