export function isLocalhostUrl(url: URL): boolean {
  return url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1";
}

export function sanitizeReturnTo(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    const allowedOrigins = new Set([process.env.OTTE_WEB_ORIGIN, ...(process.env.OTTE_OIDC_ALLOWED_RETURN_ORIGINS?.split(",") ?? [])].map((origin) => origin?.trim().replace(/\/+$/, "")).filter((origin): origin is string => Boolean(origin)));
    if (isLocalhostUrl(url) || allowedOrigins.has(url.origin)) return url.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

export function passwordResetUrl(token: string, requestedReturnTo: string | undefined): string | undefined {
  const configured = process.env.OTTE_PASSWORD_RESET_URL?.trim();
  const returnTo = configured || sanitizeReturnTo(requestedReturnTo) || (process.env.OTTE_WEB_ORIGIN ? `${process.env.OTTE_WEB_ORIGIN.replace(/\/+$/, "")}/reset-password` : undefined);
  if (!returnTo) return undefined;
  try {
    const url = new URL(returnTo);
    url.searchParams.set("token", token);
    return url.toString();
  } catch {
    return undefined;
  }
}

export function passwordResetTtlMs(): number {
  const value = Number(process.env.OTTE_PASSWORD_RESET_TTL_MINUTES);
  const minutes = Number.isFinite(value) ? Math.max(5, Math.min(24 * 60, value)) : 60;
  return minutes * 60 * 1000;
}

export function sessionTtlDays(): number {
  const value = Number(process.env.OTTE_SESSION_TTL_DAYS);
  return Number.isFinite(value) ? Math.max(1, Math.min(90, value)) : 7;
}
