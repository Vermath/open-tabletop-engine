import type { User, UserMfaSettings, UserPreferences } from "@open-tabletop/core";

export interface PublicMfaInfo {
  totpEnabled: boolean;
  totpPending: boolean;
  recoveryCodeCount: number;
  enabledAt?: string;
  lastVerifiedAt?: string;
}

export type PublicUser = Omit<User, "passwordHash" | "mfa" | "scim"> & { mfa?: PublicMfaInfo };

export function defaultUserPreferences(): UserPreferences {
  return { theme: "midnight", dice3dEnabled: true, reducedMotion: false, chatNotifications: "mentions" };
}

export function publicMfaInfo(mfa: UserMfaSettings | undefined): PublicMfaInfo {
  return { totpEnabled: isTotpEnabled(mfa), totpPending: Boolean(mfa?.totpSecret && mfa.totpPendingAt && !mfa.totpEnabledAt), recoveryCodeCount: mfa?.recoveryCodeHashes?.length ?? 0, enabledAt: mfa?.totpEnabledAt, lastVerifiedAt: mfa?.lastVerifiedAt };
}

export function publicUser(user: User): PublicUser {
  const { passwordHash: _passwordHash, mfa, scim: _scim, ...safeUser } = user;
  const safeMfa = mfa ? publicMfaInfo(mfa) : undefined;
  return { ...safeUser, preferences: { ...defaultUserPreferences(), ...user.preferences }, ...(safeMfa ? { mfa: safeMfa } : {}) };
}

export function isTotpEnabled(mfa: UserMfaSettings | undefined): mfa is UserMfaSettings & { totpSecret: string; totpEnabledAt: string } {
  return Boolean(mfa?.totpSecret && mfa.totpEnabledAt);
}

export function isDisabledUser(user: User): boolean {
  return Boolean(user.disabledAt);
}

export function normalizeEmail(value: unknown): string | undefined {
  const email = typeof value === "string" ? value.trim().toLowerCase() : undefined;
  if (!email || !email.includes("@") || email.length > 254) return undefined;
  return email;
}

export function normalizeDisplayName(value: unknown): string | undefined {
  const displayName = typeof value === "string" ? value.trim() : undefined;
  return displayName && displayName.length <= 80 ? displayName : undefined;
}
