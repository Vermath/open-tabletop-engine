import type { Dice3dPreferenceEnvironment } from "./dice-3d.js";
import { tableInviteUrl, tableRoot, tableStorageKey } from "./table-path.js";

export function initialResetToken(): string {
  return new URLSearchParams(window.location.search).get("token") ?? "";
}

export function dice3dPreferenceEnvironment(): Dice3dPreferenceEnvironment {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return {
    prefersReducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    saveData: Boolean(connection?.saveData),
    hardwareConcurrency: navigator.hardwareConcurrency
  };
}

export function initialInviteToken(): string {
  const tokens = new URLSearchParams(window.location.search).getAll("invite");
  return tokens.length === 1 ? tokens[0]! : "";
}

export type HostSetup = "campaign" | "ember-vault";

// Only SSO needs to carry the selection across a redirect. Keep it in this
// tab, single-use and short lived. It grants no permissions or credentials.
export function rememberSsoSetup(setup?: HostSetup) {
  try {
    const key = tableStorageKey("otte:ssoSetup");
    if (setup) sessionStorage.setItem(key, JSON.stringify({ setup, expires: Date.now() + 10 * 60_000 }));
    else sessionStorage.removeItem(key);
  } catch { /* Sign-in still works when tab storage is unavailable. */ }
}

export function takeSsoSetup(): HostSetup | undefined {
  try {
    const key = tableStorageKey("otte:ssoSetup");
    const stored = sessionStorage.getItem(key);
    if (!stored) return;
    sessionStorage.removeItem(key);
    const { setup, expires } = JSON.parse(stored);
    if (typeof expires === "number" && expires > Date.now() && (setup === "campaign" || setup === "ember-vault")) return setup;
  } catch { /* Ignore expired, invalid or unavailable storage. */ }
}

export function initialResetMode(): boolean {
  return window.location.pathname.endsWith("/reset-password") || initialResetToken().startsWith("opr_");
}

export function clearResetUrl(): void {
  const nextPath = window.location.pathname.endsWith("/reset-password") ? tableRoot : window.location.pathname;
  window.history.replaceState(null, "", nextPath || "/");
}

export function clearJoinUrl(): void {
  if (window.location.pathname.endsWith("/join") || new URLSearchParams(window.location.search).has("invite")) {
    window.history.replaceState(null, "", tableRoot);
  }
}

export function absoluteInviteUrl(acceptUrl: string): string {
  return tableInviteUrl(acceptUrl, window.location.origin);
}

export function initialStoredId(key: string, fallback: string): string {
  try {
    return localStorage.getItem(tableStorageKey(key)) || fallback;
  } catch {
    return fallback;
  }
}

export function persistStoredId(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(tableStorageKey(key), value);
    else localStorage.removeItem(tableStorageKey(key));
  } catch {
    // Selection persistence is a convenience; private-mode storage failures should not block the table.
  }
}

export function initialStoredPanelFlag(key: string, fallback: boolean): boolean {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? fallback : stored === "true";
  } catch {
    return fallback;
  }
}

export function persistStoredPanelFlag(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Storage may be unavailable in private sessions; the preference is non-essential.
  }
}

export function mfaCredential(value: string): { mfaCode?: string; recoveryCode?: string } {
  const credential = value.trim();
  if (!credential) return {};
  return /^\d{6}$/.test(credential) ? { mfaCode: credential } : { recoveryCode: credential };
}
