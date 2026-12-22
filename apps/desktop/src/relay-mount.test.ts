import { describe, expect, it } from "vitest";
import { isRelayAppShell, mountedAppShell, mountedRequestHeaders, mountedResponseHeaders, verifiedRelayMount } from "./relay-mount.js";

const options = { relayBaseUrl: "https://relay.test", localWebBaseUrl: "http://127.0.0.1:4173" };
const first = "tbl_synthetic_one_1234567890";
const second = "tbl_synthetic_two_1234567890";
const published = (slug: string) => ({ slug, publicUrl: options.relayBaseUrl + "/t/" + slug });
const mount = verifiedRelayMount(options, published(first));

describe("published desktop table", () => {
  it("rejects inconsistent publication metadata before connecting", () => {
    for (const publicUrl of [published(second).publicUrl, "https://other.test" + mount.path,
      published(first).publicUrl + "?invite=a", published(first).publicUrl + "#fragment",
      "https://user@relay.test" + mount.path]) {
      expect(() => verifiedRelayMount(options, { slug: first, publicUrl })).toThrow("Invalid relay");
    }
    expect(() => verifiedRelayMount(options, published("tbl_short"))).toThrow("Invalid relay");
  });

  it("only maps the active publication’s exact origin for HTTP and WebSocket requests", () => {
    expect(mountedRequestHeaders(mount, { origin: options.relayBaseUrl, "x-forwarded-host": "other.test" }))
      .toEqual({ origin: options.localWebBaseUrl });
    expect(mountedRequestHeaders(mount, {})).toEqual({});
    for (const origin of ["null", options.localWebBaseUrl, "https://other.test", "https://relay.test.example"]) {
      expect(mountedRequestHeaders(mount, { origin })).toBeUndefined();
    }
  });

  it("scopes HttpOnly cookies, preserves Secure and expiry, and excludes unrelated cookies", () => {
    const raw = "__Host-otte_session=example; Path=/; HttpOnly; SameSite=Lax; Max-Age=60; Secure";
    const response = new Response("", { headers: { "set-cookie": raw } });
    const scoped = mountedResponseHeaders(mount, response)["set-cookie"]!;
    expect(scoped).toBe("__Secure-" + first + "-__Host-otte_session=example; HttpOnly; SameSite=Lax; Max-Age=60; Secure; Path=/t/" + first);
    const cookie = [scoped.split(";")[0], "otte_session=other", "preference=test"].join("; ");
    expect(mountedRequestHeaders(mount, { cookie })).toEqual({ cookie: "__Host-otte_session=example" });
    expect(mountedRequestHeaders(verifiedRelayMount(options, published(second)), { cookie })).toEqual({});
    const clear = new Response("", { headers: { "set-cookie": "__Host-otte_session=; Path=/; HttpOnly; Max-Age=0; Secure" } });
    expect(mountedResponseHeaders(mount, clear)["set-cookie"]).toBe("__Secure-" + first + "-__Host-otte_session=; HttpOnly; Max-Age=0; Secure; Path=/t/" + first);
    const unrelated = new Response("", { headers: { "set-cookie": "other=example; Path=/" } });
    expect(mountedResponseHeaders(mount, unrelated)["set-cookie"]).toBeUndefined();
  });

  it("keeps local redirects, static assets and join pages under the public table", () => {
    const redirect = new Response(null, { status: 302, headers: { location: "/join" } });
    expect(mountedResponseHeaders(mount, redirect).location).toBe(mount.path + "/join");
    const shell = new Response("", { headers: { "content-type": "text/html; charset=utf-8" } });
    expect(isRelayAppShell("/join?invite=test", shell)).toBe(true);
    expect(isRelayAppShell("/?table-display", shell)).toBe(true);
    expect(isRelayAppShell("/api/v1/example", shell)).toBe(false);
    expect(isRelayAppShell("/", new Response("plain"))).toBe(false);
    const html = '<link rel="manifest" href="/tabletop.webmanifest"><link href="/assets/style.css"><script src="/assets/app.js"></script>';
    expect(mountedAppShell(mount, html)).toBe('<link href="' + mount.path + '/assets/style.css"><script src="' + mount.path + '/assets/app.js"></script>');
  });

  it("accepts an isolated origin only for this table and this relay", () => {
    const slug = "tbl_" + "0123456789ab".repeat(3);
    const label = slug.replace("_", "-");
    const relay = { ...options, relayBaseUrl: "https://share.example.test" };
    for (const host of [label + ".share.example.test", label + ".example.test"]) {
      const isolated = verifiedRelayMount(relay, { slug, publicUrl: "https://" + host });
      expect(isolated).toMatchObject({ path: "", origin: "https://" + host, cookiePrefix: "__Host-" + slug + "-" });
      const response = new Response("", { headers: { "set-cookie": "__Host-otte_session=example; Path=/; HttpOnly; Secure" } });
      const cookie = mountedResponseHeaders(isolated, response)["set-cookie"]!;
      expect(cookie).toBe("__Host-" + slug + "-__Host-otte_session=example; HttpOnly; Secure; Path=/");
      expect(mountedRequestHeaders(isolated, { cookie: cookie.split(";")[0]!, origin: "https://" + host }))
        .toEqual({ cookie: "__Host-otte_session=example", origin: options.localWebBaseUrl });
      const html = '<link rel="manifest" href="/tabletop.webmanifest"><script src="/assets/app.js"></script>';
      expect(mountedAppShell(isolated, html)).toBe(html);
    }
    for (const publicUrl of ["https://" + label + ".other.test", "https://" + label + ".test", "https://share.example.test",
      "https://" + label + ".example.test/t/" + slug, "https://tbl-" + "f".repeat(36) + ".example.test", "http://" + label + ".example.test"]) {
      expect(() => verifiedRelayMount(relay, { slug, publicUrl })).toThrow("Invalid relay");
    }
  });
});
