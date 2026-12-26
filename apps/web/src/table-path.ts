import type { DesktopShareStatus } from "./desktop-api.js";

/** A desktop table is published at /t/<public table slug>. Never infer a mount from a query or fragment. */
export function relayMount(pathname: string): string {
  return /^\/t\/tbl_[a-zA-Z0-9_-]{20,128}(?=\/|$)/.exec(pathname)?.[0] ?? "";
}

// A new publication is a different app instance, even if its campaign and user IDs match.
export const tableMount = relayMount(globalThis.location?.pathname ?? "/");
export const tableRoot = tableMount + "/";

export function tableStorageKey(key: string, mount = tableMount) {
  return mount ? mount + ":" + key : key;
}

export function tableApiBase(configured: string | undefined, location: Pick<Location, "origin" | "pathname"> = globalThis.location) {
  const mount = relayMount(location?.pathname ?? "/");
  return mount ? location.origin + mount : configured ?? "";
}

/** Keep the current public table path when the API returns a root-relative invite. */
export function tableInviteUrl(acceptUrl: string, origin: string, mount = tableMount) {
  const url = new URL(acceptUrl, origin);
  if (mount && url.pathname === "/join") return origin + mount + url.pathname + url.search;
  return url.toString();
}

/** Parse a pasted link locally. Invitation secrets belong to one server and,
 * on a shared relay origin, one publication. Never follow a pasted URL. */
export function inviteCode(value: string, origin = window.location.origin, mount = tableMount): string {
  const text = value.trim();
  const valid = /^oti_[A-Za-z0-9_-]{1,128}$/;
  if (valid.test(text)) return text;
  if (!/^https?:\/\//i.test(text) && !text.startsWith(mount + "/join?")) return "";
  try {
    const url = new URL(text, origin);
    if (url.origin !== origin || url.username || url.password || url.pathname !== mount + "/join" || url.searchParams.size !== 1) return "";
    const code = url.searchParams.get("invite") ?? "";
    return valid.test(code) ? code : "";
  } catch {
    return "";
  }
}

/** Desktop sharing must use the verified public table, never an invitation with a token. */
export function recordShareUrl(origin: string, path: string, relay?: DesktopShareStatus) {
  if (relay?.state === "connected" && relay.tableSlug && relay.publicUrl) {
    try {
      const remote = new URL(relay.publicUrl);
      const base = new URL(relay.relayBaseUrl);
      const mount = relayMount(remote.pathname);
      if (remote.protocol === "https:" && remote.origin === base.origin
        && mount === "/t/" + relay.tableSlug && remote.pathname === mount) return remote.origin + mount + path;
      // A relay with isolated origins publishes each table on its own host name.
      const label = relay.tableSlug.replace("_", "-") + ".";
      const domain = remote.hostname.slice(label.length);
      if (remote.protocol === "https:" && /^tbl_[a-zA-Z0-9_-]{20,128}$/.test(relay.tableSlug) && remote.pathname === "/"
        && remote.hostname.startsWith(label) && remote.port === base.port && domain.includes(".")
        && (base.hostname === domain || base.hostname.endsWith("." + domain))) return remote.origin + path;
    } catch { /* Local links still work when the desktop cannot resolve the current relay. */ }
  }
  return origin + path;
}
