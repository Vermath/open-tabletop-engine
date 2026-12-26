import { afterEach, describe, expect, it, vi } from "vitest";
import { realtimeWebSocketUrl } from "./realtime-connection.js";
import { inviteCode, recordShareUrl, relayMount, tableApiBase, tableInviteUrl, tableStorageKey } from "./table-path.js";
import { isWorkspaceAddress } from "./workspace-route.js";

const origin = "https://relay.test";
const tableSlug = "tbl_synthetic_public_table_A";
const first = "/t/" + tableSlug;
const second = "/t/tbl_synthetic_public_table_B";
const publicUrl = origin + first;
const current = { state: "connected" as const, relayBaseUrl: origin, tableSlug, publicUrl, inviteUrl: publicUrl + "/join?invite=example" };
const link = "/#/c/camp_demo/live/scn_one";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe("table-specific browser addresses", () => {
  it("extracts just an invitation code from the current server and publication", () => {
    const token = "oti_ab-Z_34";
    const link = "/join?invite=oti_ab%2DZ_34";
    for (const mount of ["", first]) {
      for (const value of [token, mount + link, origin + mount + link, origin + mount + link + "#extra"]) {
        expect(inviteCode("  " + value + "\n", origin, mount)).toBe(token);
      }
    }
    for (const value of [
      "", "oti_", "ots_login", "opr_reset", "oti_test?x=1", "oti_secret other", "https://[", "javascript:alert(1)",
      "https://elsewhere.test" + first + link, "http://relay.test" + first + link,
      "https://other.test@relay.test" + first + link, origin + link, origin + second + link,
      origin + first + link + "&invite=oti_second", origin + first + link + "&token=opr_other",
      publicUrl + "/join?invite=oti_%3Fsecret", publicUrl + "/?invite=" + token
    ]) expect(inviteCode(value, origin, first)).toBe("");
  });

  it("recognizes only the documented relay path, independent of search and fragment", () => {
    for (const suffix of ["", "/", "/join", "/?table-display", link]) expect(relayMount(new URL(publicUrl + suffix).pathname)).toBe(first);
    for (const path of ["/", "/other" + first, "/t/user", "/t/tbl_short", first + "%2Fother"]) expect(relayMount(path)).toBe("");
    expect(isWorkspaceAddress(new URL(publicUrl + link))).toBe(true);
    expect(isWorkspaceAddress(new URL(publicUrl + "/join?invite=example"))).toBe(false);
    expect(isWorkspaceAddress(new URL(publicUrl + "/?table-display"))).toBe(false);
  });

  it("uses the active table for web and WebSocket traffic and preserves standalone configuration", () => {
    const apiBase = tableApiBase("https://configured.test", new URL(publicUrl + "/join?invite=example"));
    expect(apiBase).toBe(publicUrl);
    expect(realtimeWebSocketUrl({ apiBase, origin, campaignId: "camp_demo" }))
      .toBe("wss://relay.test" + first + "/api/v1/realtime?campaignId=camp_demo");
    expect(tableApiBase("https://configured.test", new URL(origin))).toBe("https://configured.test");
    expect(tableInviteUrl("/join?invite=example", origin, first)).toBe(publicUrl + "/join?invite=example");
  });

  it("copies a published desktop link without the invite, local origin or unrelated query", () => {
    const local = "http://127.0.0.1:4444";
    expect(recordShareUrl(local, link, current)).toBe(publicUrl + link);
    expect(recordShareUrl(local, link, { ...current, state: "stopped" })).toBe(local + link);
    expect(recordShareUrl(local, link, { ...current, publicUrl: origin + second })).toBe(local + link);
    expect(recordShareUrl(local, link, { ...current, publicUrl: "https://other.test" + first })).toBe(local + link);
    expect(recordShareUrl(local, link, { ...current, publicUrl: publicUrl + "?extra=secret" })).toBe(publicUrl + link);
    const isolated = "https://" + tableSlug.replace("_", "-") + ".relay.test";
    const share = { ...current, relayBaseUrl: "https://share.relay.test" };
    expect(recordShareUrl(local, link, { ...share, publicUrl: isolated.toLowerCase() })).toBe(local + link);
    const slug = "tbl_" + "0123456789ab".repeat(3);
    const own = "https://" + slug.replace("_", "-") + ".relay.test";
    expect(recordShareUrl(local, link, { ...share, tableSlug: slug, publicUrl: own })).toBe(own + link);
    expect(recordShareUrl(local, link, { ...share, tableSlug: slug, publicUrl: own.replace("relay.test", "other.test") })).toBe(local + link);
  });

  it("explains a stopped share without losing status, response details or server advice", async () => {
    vi.stubGlobal("location", new URL(publicUrl + link));
    vi.resetModules();
    const { assertApiCompatibility, loadInvitePreview, loginPasswordSession, registerSession } = await import("./api.js");
    const offline = { error: "host_offline" };
    const text = JSON.stringify(offline);
    const request = vi.fn()
      .mockResolvedValueOnce(new Response(text, { status: 503 }))
      .mockResolvedValueOnce(new Response(text, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ error: "table_expired" }, { status: 410 }))
      .mockResolvedValueOnce(Response.json({ error: "rate_limited", message: "Try again in 20 seconds." }, { status: 429 }));
    vi.stubGlobal("fetch", request);
    await expect(assertApiCompatibility()).rejects.toThrow("The host is offline");
    const user = { email: "player@example.test", password: "fixture", displayName: "Player" };
    await expect(registerSession(user)).rejects.toMatchObject({
      name: "ApiError", status: 503, body: offline, responseText: text, message: expect.stringContaining("The host is offline")
    });
    await expect(loadInvitePreview("test")).rejects.toThrow(/original tab open.*notes and draft.*new table address or an invitation/);
    await expect(loginPasswordSession(user)).rejects.toThrow("Try again in 20 seconds.");
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("binds links, drafts, selection, authentication and assets to one publication", async () => {
    vi.stubGlobal("location", new URL(publicUrl + link));
    const data = new Map<string, string>([
      ["otte:userId", "root"], ["otte:sessionTransport", "cookie"], ["otte:selectedSceneId", "root-scene"],
      [tableStorageKey("otte:sessionTransport", second), "cookie"], [tableStorageKey("otte:userId", second), "other"]
    ]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key)
    });
    vi.resetModules();
    const { getSessionToken, getSessionUserId, assetBlobUrl } = await import("./api.js");
    const { initialStoredId, persistStoredId } = await import("./startup-state.js");
    const { localDraftKey } = await import("./local-draft-storage.js");
    const { workspaceSharePath } = await import("./workspace-route.js");
    expect(getSessionToken()).toBe("");
    expect(getSessionUserId()).not.toBe("other");
    expect(initialStoredId("otte:selectedSceneId", "fresh")).toBe("fresh");
    persistStoredId("otte:selectedSceneId", "mine");
    expect(data.get(first + ":otte:selectedSceneId")).toBe("mine");
    expect(data.get("otte:selectedSceneId")).toBe("root-scene");
    expect(workspaceSharePath("camp_demo", "scene", "scn_one")).toBe(first + link);
    expect(localDraftKey("journal", "campaign", "seat")).toMatch(new RegExp("^" + first + ":"));
    const url = "/api/v1/assets/art/blob";
    expect(assetBlobUrl({ url } as Parameters<typeof assetBlobUrl>[0])).toBe(publicUrl + url);
  });
});
