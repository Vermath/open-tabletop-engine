import { isTableDocumentPath, type TunnelHeaders } from "@open-tabletop/tunnel-protocol";

export interface RelayMount {
  path: string;
  origin: string;
  localOrigin: string;
  cookiePrefix: string;
}

/** The published path belongs to this host connection, never to a browser-provided header. */
export function verifiedRelayMount(options: { relayBaseUrl: string; localWebBaseUrl: string }, table: { slug: string; publicUrl: string }): RelayMount {
  const remote = new URL(table.publicUrl);
  const local = new URL(options.localWebBaseUrl);
  const relay = new URL(options.relayBaseUrl);
  // A relay with isolated origins gives each table its own host name under the relay's domain.
  const label = table.slug.replace("_", "-") + ".";
  const domain = remote.hostname.startsWith(label) ? remote.hostname.slice(label.length) : "";
  const isolated = domain.includes(".") && (relay.hostname === domain || relay.hostname.endsWith("." + domain))
    && remote.protocol === relay.protocol && remote.port === relay.port;
  const path = isolated ? "" : "/t/" + table.slug;
  const secure = remote.protocol === "https:";
  const loopback = remote.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(remote.hostname);
  if ((!secure && !loopback) || (!isolated && remote.origin !== relay.origin) ||
    remote.username || remote.password || remote.search || remote.hash || remote.pathname !== (path || "/") ||
    !/^tbl_[a-zA-Z0-9_-]{20,128}$/.test(table.slug)) throw new Error("Invalid relay table address");
  return { path, origin: remote.origin, localOrigin: local.origin, 
    // __Host- stops a neighboring table's origin from planting a cookie here.
    cookiePrefix: (secure ? isolated ? "__Host-" : "__Secure-" : "") + table.slug + "-" };
}

const appCookie = /^(?:__Host-)?otte_(?:session|oidc_transaction)=/;

/** Preserve the API's origin check on the loopback hop. Never translate an unknown or absent origin. */
export function mountedRequestHeaders(mount: RelayMount, headers: TunnelHeaders): TunnelHeaders | undefined {
  const result: TunnelHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    if (key === "origin") {
      if (value !== mount.origin) return;
      result.origin = mount.localOrigin;
    } else if (key === "cookie") {
      // Only this publication's HttpOnly cookies travel to this desktop.
      const scoped = value.split(";").map((part) => part.trim())
        .filter((cookie) => cookie.startsWith(mount.cookiePrefix))
        .map((cookie) => cookie.slice(mount.cookiePrefix.length)).filter((cookie) => appCookie.test(cookie));
      if (scoped.length) result.cookie = scoped.join("; ");
    } else if (key !== "forwarded" && !key.startsWith("x-forwarded-")) {
      result[key] = value;
    }
  }
  return result;
}

function scopedCookie(mount: RelayMount, cookie: string): string {
  // __Host- requires Path=/, so the public name uses __Secure- and a narrower path.
  const value = cookie.replace(/;\s*(?:domain|path)=[^;]*/gi, "");
  return mount.cookiePrefix + value + "; Path=" + (mount.path || "/")
    + (/;\s*HttpOnly(?:;|$)/i.test(value) ? "" : "; HttpOnly")
    + (mount.origin.startsWith("https:") && !/;\s*Secure(?:;|$)/i.test(value) ? "; Secure" : "");
}

export function mountedResponseHeaders(mount: RelayMount, response: Response): TunnelHeaders {
  const result: TunnelHeaders = {};
  response.headers.forEach((value, key) => {
    if (key === "set-cookie") return;
    if (key === "access-control-allow-origin" && value === mount.localOrigin) value = mount.origin;
    if (key === "location") {
      const redirect = new URL(value, mount.localOrigin);
      if (redirect.origin === mount.localOrigin) value = mount.path + redirect.pathname + redirect.search + redirect.hash;
    }
    result[key] = value;
  });
  // The tunnel carries a single value per header. A login can both clear the
  // transaction and establish a session. Send the session in that case.
  const cookies = response.headers.getSetCookie().filter((cookie) => appCookie.test(cookie));
  const cookie = cookies.find((entry) => /^(?:__Host-)?otte_session=/.test(entry)) ?? cookies[0];
  if (cookie) result["set-cookie"] = scopedCookie(mount, cookie);
  return result;
}

export function isRelayAppShell(path: string, response: Response) {
  return isTableDocumentPath(path)
    && /^text\/html(?:;|$)/i.test(response.headers.get("content-type") ?? "");
}

/** Only the static entry uses absolute paths. Chunks and fonts are relative to their importer. */
export function mountedAppShell(mount: RelayMount, html: string) {
  if (!mount.path) return html;
  return html.replace(/<link\b[^>]*\brel="manifest"[^>]*>/gi, "")
    .replace(/\b(href|src)="\/(?!\/)/g, (_match, attribute: string) => attribute + '="' + mount.path + "/");
}
