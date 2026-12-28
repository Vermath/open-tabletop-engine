import type { MapAsset } from "@open-tabletop/core";
import { notebookKey, offlineNotebookPointer, readOfflineNotebook } from "./offline-notebook.js";
import { offlineSheetKey, readOfflineSheet, saveOfflineSheet } from "./offline-sheet.js";
import { seatStorageScope } from "./table-seat.js";
import { apiMapImageBlob, apiMapVideoBlob } from "./api.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acceptInviteSession, apiChatExport, apiDelete, apiGet, apiPatch, apiPost, apiUploadAsset, assetBlobUrl, assetThumbnailUrl, consumeSsoRedirect, loadSnapshot, loginPasswordSession, loginSession, logoutSession, removeCampaignMember, transferCampaignOwnership, updateCampaignMember, type CampaignMemberInfo } from "./api.js";

describe("abortable API requests", () => {
  beforeEach(() => {
    stubSessionStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uses abortable credentialed video reads with the dedicated display projection", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(async (_path: RequestInfo | URL, _init?: RequestInit) => new Response("map", { headers: { "content-type": "video/webm" } }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await apiMapVideoBlob("map/1", controller.signal)).size).toBe(3);
    await apiMapVideoBlob("map/1", controller.signal, true);
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(["/api/v1/assets/map%2F1/blob", "/api/v1/assets/map%2F1/blob?tableDisplay=true"]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.signal).toBe(controller.signal);
      expect(init?.credentials).toBe("include");
      expect(init?.cache).toBe("no-store");
    }
    for (const headers of [
      new Headers({ "content-type": "image/webp" }),
      new Headers({ "content-type": "video/mp4", "content-length": "26214401" }),
    ]) {
      fetchMock.mockResolvedValueOnce(new Response("map", { headers }));
      await expect(apiMapVideoBlob("map", controller.signal)).rejects.toThrow("unavailable");
    }
  });

  it("reads only the authenticated original for local image analysis and detects a changed media type", async () => {
    const signal = new AbortController().signal;
    const fetchMock = vi.fn(async (_path: RequestInfo | URL, _init?: RequestInit) => new Response("map", { headers: { "content-type": "image/webp" } }));
    vi.stubGlobal("fetch", fetchMock);
    const asset = { id: "map/1", mimeType: "image/webp", url: "https://invalid.example/foreign" } as MapAsset;
    expect((await apiMapImageBlob(asset, signal)).type).toBe("image/webp");
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/v1/assets/map%2F1/blob", expect.objectContaining({
      signal, cache: "no-store", credentials: "include", headers: { authorization: expect.stringMatching(/^Bearer /) },
    }));
    fetchMock.mockResolvedValueOnce(new Response("not an image", { headers: { "content-type": "text/plain" } }));
    await expect(apiMapImageBlob(asset, signal)).rejects.toThrow("changed");
  });

  it.each(["json", "ndjson"] as const)("downloads the %s chat projection from the active session", async (format) => {
    const signal = new AbortController().signal;
    const body = format === "json" ? '{"messages":[]}' : '{"id":"one"}\n{"id":"two"}\n';
    const type = format === "json" ? "application/json" : "application/x-ndjson";
    const fetchMock = vi.fn(async () => new Response(body, { headers: { "content-type": type + "; charset=utf-8" } }));
    vi.stubGlobal("fetch", fetchMock);
    const blob = await apiChatExport("one/two", format, signal);
    expect(await blob.text()).toBe(body);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/v1/campaigns/one%2Ftwo/chat/export?format=" + format, expect.objectContaining({
      signal, cache: "no-store", credentials: "include", headers: { authorization: expect.stringMatching(/^Bearer /) }
    }));
    fetchMock.mockResolvedValueOnce(new Response("Sign in", { headers: { "content-type": "text/html" } }));
    await expect(apiChatExport("one", format, signal)).rejects.toThrow("Unexpected chat export format");
    fetchMock.mockResolvedValueOnce(new Response('{"error":"Forbidden"}', { status: 403 }));
    await expect(apiChatExport("one", format, signal)).rejects.toMatchObject({ status: 403 });
  });

  it("forwards AbortSignal through GET, POST, PATCH and DELETE requests", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(async (_path: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await apiGet("/api/v1/test", { signal: controller.signal });
    await apiPost("/api/v1/test", { value: 1 }, { signal: controller.signal });
    await apiPatch("/api/v1/test", { value: 1 }, { signal: controller.signal });
    await apiDelete("/api/v1/test", { signal: controller.signal });

    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const [, init] of fetchMock.mock.calls) expect(init?.signal).toBe(controller.signal);
  });

  it("polls a running generation with the identical body and key and cancels with a separate signal", async () => {
    vi.useFakeTimers();
    const pending = () => new Response('{"status":"running"}', { status: 202, headers: { "retry-after": "1" } });
    const fetchMock = vi.fn().mockResolvedValueOnce(pending()).mockResolvedValueOnce(jsonResponse({ proposalId: "one" }))
      .mockResolvedValueOnce(pending()).mockResolvedValueOnce(jsonResponse({ status: "running" }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const path = "/api/v1/campaigns/c/ai/generate-token-asset";
      const payload = { prompt: "A beacon" };
      const options = { idempotencyKey: "key", generation: true, onAccepted: vi.fn() };
      const first = apiPost(path, payload, options);
      await vi.advanceTimersByTimeAsync(999);
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(options.onAccepted).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);
      expect(await first).toEqual({ proposalId: "one" });
      const controller = new AbortController();
      const second = apiPost(path, payload, { ...options, idempotencyKey: "stop", signal: controller.signal });
      await vi.advanceTimersByTimeAsync(1);
      controller.abort();
      await expect(second).rejects.toMatchObject({ name: "AbortError" });
      await vi.advanceTimersByTimeAsync(5_000);
      expect(fetchMock).toHaveBeenCalledTimes(4);
      const [start, check, startSecond, stop] = fetchMock.mock.calls.map(([, init]) => init);
      expect(start.headers.prefer).toContain("respond-async");
      expect(check).toMatchObject({ body: start.body, headers: { "idempotency-key": "key", "x-otte-replay-only": "1" } });
      expect(check.headers.prefer).toBeUndefined();
      expect(stop).toMatchObject({ body: startSecond.body, headers: { "idempotency-key": "stop", "x-otte-cancel-generation": "1" } });
      expect(stop.signal.aborted).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("forwards idempotency keys on authenticated mutations", async () => {
    const fetchMock = vi.fn(async (_path: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await apiPost("/api/v1/test", { value: 1 }, { idempotencyKey: "setup-step-1" });
    await apiPatch("/api/v1/test", { value: 2 }, { idempotencyKey: "setup-step-2" });
    await apiDelete("/api/v1/test", { idempotencyKey: "setup-step-3" });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls) expect(new Headers(init?.headers).get("idempotency-key")).toMatch(/^setup-step-/);
  });

  it("cancels a pending patch without notifying the old workspace of a replay", async () => {
    const controller = new AbortController();
    const onReplay = vi.fn();
    const reason = new DOMException("Switched workspace", "AbortError");
    vi.stubGlobal("fetch", vi.fn(async (_path: RequestInfo | URL, init?: RequestInit) => {
      controller.abort(reason);
      init?.signal?.throwIfAborted();
      return jsonResponse({ ok: true });
    }));
    const patch = apiPatch("/api/v1/actors/hero", {}, { signal: controller.signal, idempotencyKey: "end-potion", onReplay });
    await expect(patch).rejects.toBe(reason);
    expect(onReplay).not.toHaveBeenCalled();
  });

  it("marks only successful replayed patches so consumers can request the latest sheet", async () => {
    const options = { idempotencyKey: "end-potion", onReplay: vi.fn() };
    const replay = { "idempotency-replayed": "true", "content-type": "application/json" };
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(new Response('{"error":"stale"}', { status: 409, headers: replay }))
      .mockResolvedValueOnce(new Response('{"ok":true}', { headers: replay })));
    const patch = () => apiPatch("/api/v1/actors/hero", {}, options);
    await patch();
    await expect(patch()).rejects.toThrow();
    expect(options.onReplay).not.toHaveBeenCalled();
    await expect(patch()).resolves.toEqual({ ok: true });
    expect(options.onReplay).toHaveBeenCalledTimes(1);
  });

  it("checks an uncertain creation by its original key without changing the request body", async () => {
    const fetchMock = vi.fn(async (_path: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const input = { name: "Cedar" };
    const path = "/api/v1/campaigns/example/card-decks";
    const options = { idempotencyKey: "known-request" };
    await apiPost(path, input, options);
    await apiPost(path, input, { ...options, replayOnly: true });
    await expect(apiPost(path, input, { replayOnly: true })).rejects.toThrow("original request key");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const calls = fetchMock.mock.calls.map(([, init]) => init!);
    expect(calls.map((init) => new Headers(init.headers).get("x-otte-replay-only"))).toEqual([null, "1"]);
    for (const call of calls) {
      expect(new Headers(call.headers).get("idempotency-key")).toBe(options.idempotencyKey);
      expect(call.body).toBe(JSON.stringify(input));
    }
  });

  it("submits ownership transfer revision and retry identity separately", async () => {
    const fetchMock = vi.fn(async (_path: RequestInfo | URL, _init?: RequestInit) => jsonResponse({
      campaign: { id: "camp_1" },
      previousOwner: { userId: "usr_owner" },
      newOwner: { userId: "usr_player" }
    }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    await transferCampaignOwnership("camp/1", {
      targetUserId: "usr_player",
      expectedUpdatedAt: "2026-07-13T00:00:00.000Z",
      reason: "New season"
    }, "campaign-transfer-attempt-1", { signal: controller.signal });

    const [path, init] = fetchMock.mock.calls[0] ?? [];
    expect(path).toBe("/api/v1/campaigns/camp%2F1/ownership-transfer");
    expect(new Headers(init?.headers).get("idempotency-key")).toBe("campaign-transfer-attempt-1");
    expect(init?.signal).toBe(controller.signal);
    expect(JSON.parse(String(init?.body))).toEqual({
      targetUserId: "usr_player",
      expectedUpdatedAt: "2026-07-13T00:00:00.000Z",
      reason: "New season"
    });
  });

  it("uses exact campaign-member revisions and idempotency identities", async () => {
    const fetchMock = vi.fn(async (_path: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ id: "mem/1" }));
    vi.stubGlobal("fetch", fetchMock);
    const member = { id: "mem/1", updatedAt: "2026-07-15T00:00:00.000Z" } as CampaignMemberInfo;

    await updateCampaignMember("camp/1", member, "observer", { idempotencyKey: "member-role-1" });
    await removeCampaignMember("camp/1", member, { idempotencyKey: "member-remove-1" });

    const [updatePath, updateInit] = fetchMock.mock.calls[0] ?? [];
    expect(updatePath).toBe("/api/v1/campaigns/camp%2F1/members/mem%2F1");
    expect(new Headers(updateInit?.headers).get("idempotency-key")).toBe("member-role-1");
    expect(JSON.parse(String(updateInit?.body))).toEqual({ role: "observer", expectedUpdatedAt: member.updatedAt });
    const [removePath, removeInit] = fetchMock.mock.calls[1] ?? [];
    expect(removePath).toBe("/api/v1/campaigns/camp%2F1/members/mem%2F1?expectedUpdatedAt=2026-07-15T00%3A00%3A00.000Z");
    expect(new Headers(removeInit?.headers).get("idempotency-key")).toBe("member-remove-1");
  });
});

describe("logoutSession", () => {
  beforeEach(() => {
    stubSessionStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("clears the local session when the logout request cannot reach the server", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("offline");
    }));

    await expect(logoutSession()).rejects.toThrow("offline");
    expect(localStorage.removeItem).toHaveBeenCalledWith("otte:sessionToken");
    expect(localStorage.removeItem).toHaveBeenCalledWith("otte:sessionTokenUser");
  });

  it.each(["none", "outbox", "both"])("checks both storage areas on logout (blocked: %s)", async mode => {
    const { values, notes, sheetKey, card } = offlineCopies();
    const key = "otte:outbox:1:" + card.outboxSeat;
    const tab = new Map([[key, "pending whisper"], ["other", "unrelated"]]);
    stubMutableSessionStorage(tab, "sessionStorage");
    if (mode !== "none") {
      vi.mocked(sessionStorage.removeItem).mockImplementation(() => { throw new Error("blocked"); });
      vi.mocked(sessionStorage.setItem).mockImplementation(() => {});
    }
    if (mode === "both") {
      vi.mocked(localStorage.removeItem).mockImplementation(() => {});
      vi.mocked(localStorage.setItem).mockImplementation(() => {});
    }
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ok: true })));
    const client = await import("./api.js");
    const blocked = vi.fn();
    await expect(client.logoutSession(blocked)).resolves.toEqual({ ok: true });
    if (mode === "none") expect(blocked).not.toHaveBeenCalled();
    else expect(blocked).toHaveBeenCalledExactlyOnceWith({ offline: mode === "both", outbox: true });
    expect(client.getSessionToken()).toBe("");
    expect(tab.get(key)).toBe(mode === "none" ? undefined : "pending whisper");
    expect(tab.get("other")).toBe("unrelated");
    expect(values.has(offlineNotebookPointer)).toBe(mode === "both");
    expect(values.has(sheetKey)).toBe(mode === "both");
    expect(values.get(notes)).toBe("private writing");
  });

  it.each(["ignored", "rejected"])("blanks only offline access and the sheet when removal is %s", async mode => {
    const { values, notes, sheetKey, card } = offlineCopies();
    vi.mocked(localStorage.removeItem).mockImplementation(() => {
      if (mode === "rejected") throw new Error("blocked");
    });
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ok: true })));
    const client = await import("./api.js");
    const blocked = vi.fn();
    await client.logoutSession(blocked);
    expect(blocked).not.toHaveBeenCalled();
    expect(values.get(offlineNotebookPointer)).toBe("");
    expect(values.get(sheetKey)).toBe("");
    expect(values.get(notes)).toBe("private writing");
    expect(readOfflineNotebook()).toBeUndefined();
    expect(readOfflineSheet()).toBeUndefined();
    // A verified user can still opt in again over the blank slot.
    values.set("otte:sessionTransport", "cookie");
    expect(saveOfflineSheet(card)).toBe(true);
  });

  it.each([false, true])("reports blocked offline cleanup independently of a failed remote logout (%s)", async unavailable => {
    const { values, notes } = offlineCopies();
    vi.mocked(localStorage.removeItem).mockImplementation(() => {});
    vi.mocked(localStorage.setItem).mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => {
      if (unavailable) throw new Error("offline");
      return jsonResponse({ ok: true });
    }));
    const client = await import("./api.js");
    const blocked = vi.fn();
    const result = client.logoutSession(blocked);
    if (unavailable) await expect(result).rejects.toThrow("offline");
    else await expect(result).resolves.toEqual({ ok: true });
    expect(blocked).toHaveBeenCalledExactlyOnceWith({ offline: true, outbox: false });
    expect(client.getSessionToken()).toBe("");
    expect(values.get(notes)).toBe("private writing");
  });

  it("does not blank a newer shortcut or sheet installed while a removal was attempted", async () => {
    const { values, membership, sheetKey, card } = offlineCopies();
    const newer = notebookKey({ ...membership, id: "new-seat" });
    const sheet = JSON.stringify({ ...card, actorId: "other" });
    vi.mocked(localStorage.removeItem).mockImplementation(name => {
      if (name === offlineNotebookPointer) values.set(name, newer);
      else if (name === sheetKey) values.set(name, sheet);
      else values.delete(name);
    });
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ok: true })));
    await (await import("./api.js")).logoutSession();
    expect(values.get(offlineNotebookPointer)).toBe(newer);
    expect(values.get(sheetKey)).toBe(sheet);
  });

  it("reports unverified cleanup if the first identity read fails but storage returns during logout", async () => {
    const { values } = offlineCopies();
    const before = new Map(values);
    const client = await import("./api.js");
    vi.mocked(localStorage.getItem).mockImplementationOnce(() => { throw new Error("blocked"); });
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ok: true })));
    const blocked = vi.fn();
    await client.logoutSession(blocked);
    expect(blocked).toHaveBeenCalledOnce();
    expect(values).toEqual(before);
    expect(client.getSessionToken()).toBe("");
  });

  it("reports an old offline identity left behind by a read-only account switch", async () => {
    const { values } = offlineCopies();
    const before = new Map(values);
    vi.mocked(localStorage.removeItem).mockImplementation(() => {});
    vi.mocked(localStorage.setItem).mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ ok: true })));
    const client = await import("./api.js");
    client.storeSession({ user: { id: "new-user" } } as Parameters<typeof client.storeSession>[0]);
    expect(client.getSessionUserId()).toBe("new-user");
    const blocked = vi.fn();
    await client.logoutSession(blocked);
    expect(blocked).toHaveBeenCalledOnce();
    expect(values).toEqual(before);
  });

  it.each([false, true])("leaves a sibling tab’s account intact on a failed logout (final identity read blocked: %s)", async denyRead => {
    const { values, membership, sheetKey, card } = offlineCopies();
    const newer = notebookKey({ ...membership, userId: "new-user" });
    const replacement = { ...card, userId: "new-user", outboxSeat: JSON.stringify(seatStorageScope({ ...membership, userId: "new-user" })) };
    vi.stubGlobal("fetch", vi.fn(async () => {
      values.set("otte:userId", "new-user");
      values.set(offlineNotebookPointer, newer);
      values.set(sheetKey, JSON.stringify(replacement));
      if (denyRead) vi.mocked(localStorage.getItem).mockImplementationOnce(() => { throw new Error("blocked"); });
      throw new Error("offline");
    }));
    const client = await import("./api.js");
    const blocked = vi.fn();
    await expect(client.logoutSession(blocked)).rejects.toThrow("offline");
    expect(blocked).toHaveBeenCalledTimes(denyRead ? 1 : 0);
    client.clearSession(); // The credential queue also cleans up after a rejected logout.
    expect(client.getSessionToken()).toBe("");
    expect(readOfflineNotebook()).toBe(newer);
    expect(readOfflineSheet()).toEqual(replacement);
  });
});

describe("signed-out API boundary", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("rejects background requests after logout without silently signing in again", async () => {
    vi.resetModules();
    const values = new Map([["otte:userId", "usr_demo_gm"], ["otte:sessionTransport", "cookie"]]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    });
    const fetchMock = vi.fn(async () => jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const client = await import("./api.js");

    await client.logoutSession();
    await expect(client.apiGet("/api/v1/campaigns")).rejects.toMatchObject({ status: 401, message: "Sign in required" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(values.has("otte:sessionTransport")).toBe(false);
  });
});

describe("loginSession", () => {
  beforeEach(() => {
    stubSessionStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("can defer persistence so only the latest UI session switch stores credentials", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({
      token: "token-player",
      user: { id: "usr_demo_player", displayName: "Demo Player" },
      session: { id: "session-player", userId: "usr_demo_player" },
      memberships: []
    })));

    const login = await loginSession("usr_demo_player", { persist: false });

    expect(login.user.id).toBe("usr_demo_player");
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it("retries one transient deferred seeded-demo transport failure without weakening auth or abort handling", async () => {
    const login = {
      token: "token-gm",
      user: { id: "usr_demo_gm", displayName: "Demo GM" },
      session: { id: "session-gm", userId: "usr_demo_gm" },
      memberships: []
    };
    const recoveredFetch = vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse(login));
    vi.stubGlobal("fetch", recoveredFetch);
    const recoveryController = new AbortController();

    await expect(loginSession("usr_demo_gm", { persist: false, signal: recoveryController.signal })).resolves.toMatchObject({ user: { id: "usr_demo_gm" } });

    expect(recoveredFetch).toHaveBeenCalledTimes(2);
    for (const [, init] of recoveredFetch.mock.calls) {
      expect(new Headers(init?.headers).get("x-otte-defer-session-cookie")).toBe("1");
      expect(JSON.parse(String(init?.body))).toEqual({ email: "gm@example.test" });
      expect(init?.signal).toBe(recoveryController.signal);
    }
    expect(localStorage.setItem).not.toHaveBeenCalled();

    const rejectedResponse = new Response("Invalid login credentials", { status: 401 });
    const authFailureFetch = vi.fn(async () => rejectedResponse);
    vi.stubGlobal("fetch", authFailureFetch);
    await expect(loginSession("usr_demo_gm", { persist: false })).rejects.toThrow("Invalid login credentials");
    expect(authFailureFetch).toHaveBeenCalledTimes(1);

    const passwordFetch = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", passwordFetch);
    await expect(loginPasswordSession({ email: "owner@example.test", password: "correct-password" }, { persist: false })).rejects.toThrow("Failed to fetch");
    expect(passwordFetch).toHaveBeenCalledTimes(1);

    const nonDemoFetch = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", nonDemoFetch);
    await expect(loginSession("usr_owner", { persist: false })).rejects.toThrow("Failed to fetch");
    expect(nonDemoFetch).toHaveBeenCalledTimes(1);

    const persistedDemoFetch = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", persistedDemoFetch);
    await expect(loginSession("usr_demo_gm")).rejects.toThrow("Failed to fetch");
    expect(persistedDemoFetch).toHaveBeenCalledTimes(1);

    const controller = new AbortController();
    const abortedFetch = vi.fn(async () => {
      controller.abort();
      throw controller.signal.reason;
    });
    vi.stubGlobal("fetch", abortedFetch);
    await expect(loginSession("usr_demo_gm", { persist: false, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(abortedFetch).toHaveBeenCalledTimes(1);
  });

  it("bounds deferred seeded-demo transport recovery to one retry", async () => {
    const fetchMock = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    vi.stubGlobal("fetch", fetchMock);

    await expect(loginSession("usr_demo_player", { persist: false })).rejects.toThrow("Failed to fetch");

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("confirms an accepted browser cookie before storing transport state", async () => {
    const login = {
      token: "token-owner",
      user: { id: "usr_owner", displayName: "Owner" },
      session: { id: "session-owner", userId: "usr_owner" },
      memberships: []
    };
    const fetchMock = vi.fn(async (path: RequestInfo | URL) => String(path).endsWith("/api/v1/auth/login")
      ? jsonResponse(login)
      : jsonResponse({ user: login.user, session: login.session }));
    vi.stubGlobal("fetch", fetchMock);

    await loginPasswordSession({ email: "owner@example.test", password: "correct-password" });

    expect(fetchMock.mock.calls.map(([path]) => String(path))).toEqual(["/api/v1/auth/login", "/api/v1/auth/session"]);
    expect(localStorage.setItem).toHaveBeenCalledWith("otte:sessionTransport", "cookie");
    expect(localStorage.removeItem).toHaveBeenCalledWith("otte:sessionToken");
  });

  it("rejects an unconfirmed cookie, clears it remotely, and preserves local transport state", async () => {
    const login = {
      token: "token-owner",
      user: { id: "usr_owner", displayName: "Owner" },
      session: { id: "session-owner", userId: "usr_owner" },
      memberships: []
    };
    const fetchMock = vi.fn(async (path: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(path);
      if (url.endsWith("/api/v1/auth/login")) return jsonResponse(login);
      if (url.endsWith("/api/v1/auth/session")) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { "content-type": "application/json" } });
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(loginPasswordSession({ email: "owner@example.test", password: "correct-password" })).rejects.toMatchObject({ status: 401 });

    expect(fetchMock.mock.calls.map(([path]) => String(path))).toEqual(["/api/v1/auth/login", "/api/v1/auth/session", "/api/v1/auth/logout"]);
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.every(([, init]) => init?.credentials === "include")).toBe(true);
  });
});

describe("acceptInviteSession", () => {
  beforeEach(() => {
    stubSessionStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("preserves the structured MFA challenge for the invite flow", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: RequestInfo | URL) => String(path).includes("/invites/preview")
      ? jsonResponse({ expectedUpdatedAt: "2026-07-13T00:00:00.000Z" })
      : new Response(JSON.stringify({
          error: "mfa_required",
          message: "MFA code required",
          mfaRequired: true,
          userId: "usr_existing"
        }), { status: 401, headers: { "content-type": "application/json" } })));

    await expect(acceptInviteSession({ token: "oti_test", email: "player@example.test", password: "password1" }, { idempotencyKey: "invite-accept-mfa-test" })).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      body: expect.objectContaining({ mfaRequired: true })
    });
  });

  it("submits the displayed invite revision once and reports a stale invite without retrying", async () => {
    const expectedUpdatedAt = "2026-07-13T00:00:00.000Z";
    const fetchMock = vi.fn(async (_path: RequestInfo | URL, _init?: RequestInit) => new Response(
      JSON.stringify({ message: "Invitation has changed" }), { status: 409, headers: { "content-type": "application/json" } }
    ));
    vi.stubGlobal("fetch", fetchMock);

    await expect(acceptInviteSession(
      { token: "oti_test", email: "player@example.test", password: "password1" },
      { idempotencyKey: "invite-accept-stale", expectedUpdatedAt }
    )).rejects.toMatchObject({ status: 409 });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [path, init] = fetchMock.mock.calls[0]!;
    expect(path).toBe("/api/v1/invites/accept");
    expect(JSON.parse(String(init?.body)).expectedUpdatedAt).toBe(expectedUpdatedAt);
  });

  it("sends an MFA code while keeping display name optional for existing users", async () => {
    const fetchMock = vi.fn(async (path: RequestInfo | URL, _init?: RequestInit) => String(path).includes("/invites/preview")
      ? jsonResponse({ expectedUpdatedAt: "2026-07-13T00:00:00.000Z" })
      : jsonResponse({
          token: "token-invite",
          user: { id: "usr_existing", displayName: "Existing Player" },
          session: { id: "session-invite", userId: "usr_existing" },
          memberships: [],
          campaign: { id: "camp_invited", name: "Invited Campaign" }
        }));
    vi.stubGlobal("fetch", fetchMock);

    await acceptInviteSession({ token: "oti_test", email: "player@example.test", password: "password1", mfaCode: "123456" }, { idempotencyKey: "invite-accept-code-test" });

    const [, init] = fetchMock.mock.calls[1] ?? [];
    expect(JSON.parse(String(init?.body))).toEqual({
      token: "oti_test",
      email: "player@example.test",
      password: "password1",
      mfaCode: "123456",
      expectedUpdatedAt: "2026-07-13T00:00:00.000Z"
    });
    expect(new Headers(init?.headers).get("idempotency-key")).toBe("invite-accept-code-test");
  });

  it("supports recovery codes and lets callers guard session persistence", async () => {
    const fetchMock = vi.fn(async (path: RequestInfo | URL, _init?: RequestInit) => String(path).includes("/invites/preview")
      ? jsonResponse({ expectedUpdatedAt: "2026-07-13T00:00:00.000Z" })
      : jsonResponse({
          token: "token-invite",
          user: { id: "usr_existing", displayName: "Existing Player" },
          session: { id: "session-invite", userId: "usr_existing" },
          memberships: [],
          campaign: { id: "camp_invited", name: "Invited Campaign" }
        }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();

    await acceptInviteSession(
      { token: "oti_test", email: "player@example.test", password: "password1", recoveryCode: "otte-recovery-code" },
      { persist: false, signal: controller.signal, idempotencyKey: "invite-accept-recovery-test" }
    );

    const [, init] = fetchMock.mock.calls[1] ?? [];
    expect(JSON.parse(String(init?.body))).toMatchObject({ recoveryCode: "otte-recovery-code" });
    expect(init?.signal).toBe(controller.signal);
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });
});

describe("consumeSsoRedirect", () => {
  beforeEach(() => {
    stubSessionStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("derives the SSO identity from the authenticated cookie session, not the URL fragment", async () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: { hash: "#ssoToken=otte-cookie-session&ssoUserId=usr_attacker", pathname: "/table", search: "?join=1" },
      history: { replaceState },
    });
    const fetchMock = vi.fn(async (_path: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse({ user: { id: "usr_authenticated" }, session: { userId: "usr_authenticated" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(consumeSsoRedirect()).resolves.toBe("usr_authenticated");

    expect(localStorage.setItem).toHaveBeenCalledWith("otte:userId", "usr_authenticated");
    expect(localStorage.setItem).not.toHaveBeenCalledWith("otte:userId", "usr_attacker");
    expect(replaceState).toHaveBeenCalledWith(null, "", "/table?join=1");
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe("include");
  });

  it("keeps the callback marker until a transient session-verification failure can be retried", async () => {
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: { hash: "#ssoToken=otte-cookie-session", pathname: "/table", search: "?join=1" },
      history: { replaceState },
    });
    let verificationAttempts = 0;
    const fetchMock = vi.fn(async () => {
      verificationAttempts += 1;
      if (verificationAttempts === 1) throw new Error("temporary network failure");
      return jsonResponse({ user: { id: "usr_authenticated" }, session: { userId: "usr_authenticated" } });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(consumeSsoRedirect()).rejects.toThrow("temporary network failure");
    expect(replaceState).not.toHaveBeenCalled();
    expect(localStorage.setItem).not.toHaveBeenCalled();

    await expect(consumeSsoRedirect()).resolves.toBe("usr_authenticated");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(replaceState).toHaveBeenCalledOnce();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/table?join=1");
  });
});

describe("legacy session migration", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("retains the current seat when storage access disappears during play", async () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });
    vi.resetModules();
    const api = await import("./api.js");
    api.storeSession({ user: { id: "player" } } as Parameters<typeof api.storeSession>[0]);
    expect(values.get("otte:userId")).toBe("player");
    vi.stubGlobal("localStorage", undefined);
    expect(api.getSessionUserId()).toBe("player");
    expect(api.getSessionToken()).toBe("otte-cookie-session");
    api.clearSession();
    expect(api.getSessionToken()).toBe("");
    expect(api.getSessionUserId()).not.toBe("player");
  });

  it.each(["denied", "full", "ignored"])("keeps the active identity in memory when storage is %s", async (mode) => {
    const stored = new Map([["otte:userId", "previous"], ["otte:sessionTransport", "cookie"]]);
    const blocked = () => { throw new DOMException("Private browsing", "SecurityError"); };
    vi.stubGlobal("localStorage", {
      getItem: mode === "denied" ? blocked : (key: string) => stored.get(key) ?? null,
      setItem: mode === "ignored" ? vi.fn() : blocked,
      removeItem: mode === "denied" ? blocked : vi.fn(),
    });
    vi.resetModules();
    const api = await import("./api.js");
    if (mode === "denied") expect(api.getSessionToken()).toBe("");
    api.storeSession({ user: { id: "player" } } as Parameters<typeof api.storeSession>[0]);
    expect(api.getSessionUserId()).toBe("player");
    expect(api.getSessionToken()).toBe("otte-cookie-session");
    expect(() => api.clearSession()).not.toThrow();
    expect(api.getSessionToken()).toBe("");
    expect(api.getSessionUserId()).not.toBe("player");
  });

  it("binds both upgrade phases to the expected user and removes the raw bearer only after cookie authentication", async () => {
    const values = new Map<string, string>([
      ["otte:sessionToken", "ots_legacy"],
      ["otte:sessionTokenUser", "usr_legacy"],
      ["otte:userId", "usr_legacy"],
    ]);
    stubMutableSessionStorage(values);
    const fetchMock = vi.fn(async (path: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(path);
      const callNumber = fetchMock.mock.calls.length;
      if (url.endsWith("/upgrade-cookie/confirm") && callNumber === 1) return new Response("unauthorized", { status: 401 });
      if (url.endsWith("/upgrade-cookie")) return jsonResponse({ session: { userId: "usr_legacy" } });
      if (url.endsWith("/upgrade-cookie/confirm")) return jsonResponse({ upgradeConfirmed: true, session: { userId: "usr_legacy" } }, { "x-otte-session-transport": "cookie" });
      if (url.endsWith("/auth/session")) return jsonResponse({ user: { id: "usr_legacy" }, session: { userId: "usr_legacy" } });
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();
    const { apiGet: migratedApiGet } = await import("./api.js");

    await migratedApiGet("/api/v1/test");

    expect(values.has("otte:sessionToken")).toBe(false);
    expect(values.has("otte:sessionTokenUser")).toBe(false);
    expect(values.get("otte:sessionTransport")).toBe("cookie");
    const upgradeBodies = fetchMock.mock.calls
      .filter(([path]) => String(path).includes("upgrade-cookie"))
      .map(([, init]) => JSON.parse(String(init?.body)));
    expect(upgradeBodies).toEqual([
      { expectedUserId: "usr_legacy" },
      { expectedUserId: "usr_legacy" },
      { expectedUserId: "usr_legacy" },
    ]);
    expect(fetchMock.mock.calls.map(([path]) => String(path))).toContain("/api/v1/auth/session");
  });

  it("retries confirmation with the promoted cookie when the first confirmation response is lost", async () => {
    const values = new Map<string, string>([
      ["otte:sessionToken", "ots_legacy"],
      ["otte:sessionTokenUser", "usr_legacy"],
      ["otte:userId", "usr_legacy"],
    ]);
    stubMutableSessionStorage(values);
    let confirmationAttempts = 0;
    const fetchMock = vi.fn(async (path: RequestInfo | URL) => {
      const url = String(path);
      if (url.endsWith("/upgrade-cookie/confirm")) {
        confirmationAttempts += 1;
        if (confirmationAttempts === 1) return new Response("unauthorized", { status: 401 });
        if (confirmationAttempts === 2) throw new Error("confirmation response lost");
        return jsonResponse({ upgradeConfirmed: true, session: { userId: "usr_legacy" } }, { "x-otte-session-transport": "cookie" });
      }
      if (url.endsWith("/upgrade-cookie")) return jsonResponse({ session: { userId: "usr_legacy" } });
      if (url.endsWith("/auth/session")) return jsonResponse({ user: { id: "usr_legacy" }, session: { userId: "usr_legacy" } });
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();
    const { apiGet: migratedApiGet } = await import("./api.js");

    await expect(migratedApiGet("/api/v1/test")).rejects.toThrow("confirmation response lost");
    expect(values.get("otte:sessionToken")).toBe("ots_legacy");
    expect(values.get("otte:sessionTokenUser")).toBe("usr_legacy");

    await expect(migratedApiGet("/api/v1/test")).resolves.toEqual({ ok: true });
    expect(confirmationAttempts).toBe(3);
    expect(fetchMock.mock.calls.filter(([path]) => String(path).endsWith("/upgrade-cookie"))).toHaveLength(1);
    expect(values.has("otte:sessionToken")).toBe(false);
    expect(values.has("otte:sessionTokenUser")).toBe(false);
    expect(values.get("otte:sessionTransport")).toBe("cookie");
  });
});

describe("assetBlobUrl", () => {
  beforeEach(() => {
    stubSessionStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("does not expose the active session token in managed asset blob URLs", () => {
    const asset = assetFixture({
      id: "asset_generated_map",
      url: "/api/v1/assets/asset_generated_map/blob"
    });

    expect(assetBlobUrl(asset)).toBe("/api/v1/assets/asset_generated_map/blob");
  });

  it("prefers signed delivery URLs over session-bearing managed asset URLs", () => {
    const asset = assetFixture({
      id: "asset_signed_map",
      url: "/api/v1/assets/asset_signed_map/blob",
      deliveryUrl: "https://assets.example.test/api/v1/assets/asset_signed_map/blob?expiresAt=2026-05-24T16%3A00%3A00.000Z&signature=sig"
    });

    expect(assetBlobUrl(asset)).toBe("https://assets.example.test/api/v1/assets/asset_signed_map/blob?expiresAt=2026-05-24T16%3A00%3A00.000Z&signature=sig");
  });

  it("selects persisted thumbnail and optimized variants without changing authorization", () => {
    const asset = assetFixture({
      id: "asset_renditions",
      url: "/api/v1/assets/asset_renditions/blob",
      deliveryUrl: "https://assets.example.test/api/v1/assets/asset_renditions/blob?expiresAt=1&signature=sig",
      renditions: [
        { kind: "thumbnail", mimeType: "image/webp", sizeBytes: 100, checksum: "sha256:thumb", width: 320, height: 180, storage: { provider: "local", key: "thumb" }, createdAt: "2026-07-13T00:00:00.000Z" },
        { kind: "optimized", mimeType: "image/webp", sizeBytes: 500, checksum: "sha256:optimized", width: 2048, height: 1152, storage: { provider: "local", key: "optimized" }, createdAt: "2026-07-13T00:00:00.000Z" }
      ]
    });

    expect(assetThumbnailUrl(asset)).toBe("https://assets.example.test/api/v1/assets/asset_renditions/blob?expiresAt=1&signature=sig&variant=thumbnail");
    expect(assetThumbnailUrl(assetFixture({ id: "asset_original", url: "/api/v1/assets/asset_original/blob" }))).toBe("/api/v1/assets/asset_original/blob");
  });

  it("normalizes trailing API base URLs for managed asset blob URLs without query tokens", async () => {
    vi.stubEnv("VITE_API_URL", "https://api.example.test/");
    vi.resetModules();
    const { assetBlobUrl: assetBlobUrlWithBase } = await import("./api.js");
    const asset = assetFixture({
      id: "asset_railway_map",
      url: "/api/v1/assets/asset_railway_map/blob"
    });

    expect(assetBlobUrlWithBase(asset)).toBe("https://api.example.test/api/v1/assets/asset_railway_map/blob");
  });
});

describe("apiUploadAsset mutation guards", () => {
  beforeEach(() => {
    stubSessionStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends a stable key and the exact scene revision for background uploads", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => jsonResponse({ asset: { id: "asset-one" }, scene: { id: "scene-one" } }));
    vi.stubGlobal("fetch", fetchMock);
    const file = { name: "vault.png", type: "image/png", size: 123, lastModified: 1 } as File;

    await apiUploadAsset({ campaignId: "camp-one", sceneId: "scene-one", expectedSceneUpdatedAt: "2026-07-13T00:00:00.000Z", setAsBackground: true, file }, { idempotencyKey: "asset-upload-attempt", signal: new AbortController().signal });

    const [path, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(path)).toContain("sceneId=scene-one&setAsBackground=true&expectedSceneUpdatedAt=2026-07-13T00%3A00%3A00.000Z");
    expect(new Headers(init?.headers).get("idempotency-key")).toBe("asset-upload-attempt");
    expect(init?.body).toBe(file);
  });

  it("refuses a background upload without a reviewed scene revision", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const file = { name: "vault.png", type: "image/png", size: 123, lastModified: 1 } as File;
    await expect(apiUploadAsset({ campaignId: "camp-one", sceneId: "scene-one", setAsBackground: true, file }, { idempotencyKey: "asset-upload-attempt" })).rejects.toThrow("current scene revision");
    expect(fetch).not.toHaveBeenCalled();
  });
});


describe("loadSnapshot", () => {
  beforeEach(() => {
    stubSessionStorage();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  it.each([
    { change: "same seat", fields: { updatedAt: "2026-07-08T00:00:00.000Z" }, retained: true },
    { change: "role", fields: { role: "observer" }, retained: false },
    { change: "reissued membership", fields: { id: "replacement" }, retained: false },
    { change: "new issue time", fields: { createdAt: "2026-07-08T00:00:00.000Z" }, retained: false },
  ])("checks offline notes and the sheet queue in a different campaign against the signed-in membership ($change)", async ({ fields, retained }) => {
    const { values, membership, notes, card } = offlineCopies();
    const campaigns = [campaignFixture(), { ...campaignFixture(), id: membership.campaignId }];
    mockLoadSnapshotFetch({
      session: {
        ...sessionFixture(), memberships: [{ ...membership, ...fields }],
        workspaceResources: { campaigns, organizationMembers: [], organizationInvites: [] },
      },
      bundled: bundledSnapshotResources(),
    });
    await (await import("./api.js")).loadSnapshot("camp_demo");
    expect(readOfflineNotebook()).toBe(retained ? notes : undefined);
    expect(values.get(notes)).toBe("private writing");
    expect(readOfflineSheet()).toEqual(retained ? card : { ...card, outboxPaused: true });
  });

  it("does not apply a stale snapshot response to another tab’s new offline references", async () => {
    const { values, membership, card } = offlineCopies();
    const seat = { ...membership, campaignId: "new-table", id: "replacement" };
    const next = { ...card, campaignId: seat.campaignId, outboxSeat: JSON.stringify(seatStorageScope(seat)) };
    mockLoadSnapshotFetch({ bundled: bundledSnapshotResources() });
    const request = fetch;
    vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).endsWith("/snapshot")) {
        values.set(offlineNotebookPointer, notebookKey(seat));
        values.set(offlineSheetKey, JSON.stringify(next));
      }
      return request(url, init);
    });
    await (await import("./api.js")).loadSnapshot("camp_demo");
    expect(readOfflineNotebook()).toBe(notebookKey(seat));
    expect(readOfflineSheet()).toEqual(next);
  });

  it.each([offlineNotebookPointer, offlineSheetKey])("skips only the offline copy unreadable before refresh (%s)", async key => {
    const { values, notes } = offlineCopies();
    const before = values.get(key);
    let blocked = true;
    vi.mocked(localStorage.getItem).mockImplementation(name => {
      if (name === key && blocked) {
        blocked = false;
        throw new Error("blocked");
      }
      return values.get(name) ?? null;
    });
    mockLoadSnapshotFetch({ bundled: bundledSnapshotResources() });
    await (await import("./api.js")).loadSnapshot("camp_demo");
    expect(values.get(key)).toBe(before);
    expect(values.has(key === offlineNotebookPointer ? offlineSheetKey : offlineNotebookPointer)).toBe(false);
    expect(values.get(notes)).toBe("private writing");
  });

  it("falls back to side-resource requests when the campaign snapshot has no bundle", async () => {
    const { requests } = mockLoadSnapshotFetch({ bundled: undefined });

    const snapshot = await loadSnapshot("camp_demo");

    expect(snapshot.presences).toEqual([expect.objectContaining({ userId: "usr_demo_gm", displayName: "Demo GM" })]);
    expect(snapshot.eventSequence).toBe(7);
    expect(snapshot.audioTracks).toEqual([{ id: "aud_1", campaignId: "camp_demo", name: "Fallback Audio" }]);
    expect(snapshot.systems).toEqual([expect.objectContaining({ id: "dnd-5e-srd", active: true, runtimeCapabilities: expect.arrayContaining(["character-templates"]) })]);
    expect(snapshot.characterTemplates).toEqual([{ id: "template_fallback", systemId: "dnd-5e-srd", name: "Fallback Template" }]);
    expect(requests).toHaveLength(16);
    expect(requests).toEqual(
      expect.arrayContaining([
        "/api/v1/campaigns/camp_demo/assets/storage",
        "/api/v1/campaigns/camp_demo/audio",
        "/api/v1/campaigns/camp_demo/content-imports",
        "/api/v1/campaigns/camp_demo/ai/threads",
        "/api/v1/campaigns/camp_demo/ai/usage",
        "/api/v1/campaigns/camp_demo/ai/tool-calls",
        "/api/v1/campaigns/camp_demo/plugins",
        "/api/v1/campaigns/camp_demo/systems",
        "/api/v1/combats/cmb_1/audit",
        "/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/character-templates"
      ])
    );
  });

  it("uses authorized handouts from the snapshot and requests a legacy collection only when missing", async () => {
    const permissions = ["campaign.read", "handout.read"];
    const bundled = bundledSnapshotResources();
    const path = "/api/v1/campaigns/camp_demo/handouts";
    const current = mockLoadSnapshotFetch({ bundled, permissions, handouts: [{ id: "current" }] });
    expect((await loadSnapshot("camp_demo")).handouts).toEqual([{ id: "current" }]);
    expect(current.requests).not.toContain(path);
    const legacy = mockLoadSnapshotFetch({ bundled, permissions });
    expect((await loadSnapshot("camp_demo")).handouts).toEqual([{ id: "legacy" }]);
    expect(legacy.requests.filter((url) => url === path)).toHaveLength(1);
    const denied = mockLoadSnapshotFetch({ bundled, permissions: ["campaign.read"] });
    expect((await loadSnapshot("camp_demo")).handouts).toEqual([]);
    expect(denied.requests).not.toContain(path);
  });

  it("does not request character templates from a data-only external system", async () => {
    const { requests } = mockLoadSnapshotFetch({
      bundled: undefined,
      systems: [{ id: "data-driven-test", active: true, source: "api", dataDriven: true, runtimeCapabilities: ["data-model"] }]
    });

    const snapshot = await loadSnapshot("camp_demo");

    expect(snapshot.systems).toEqual([expect.objectContaining({ id: "data-driven-test", runtimeCapabilities: ["data-model"] })]);
    expect(snapshot.characterTemplates).toEqual([]);
    expect(requests).not.toContain("/api/v1/campaigns/camp_demo/systems/data-driven-test/character-templates");
  });

  it("opens a workspace and a campaign in two authenticated reads", async () => {
    vi.resetModules();
    const api = await import("./api.js");
    const organization = { id: "org_demo", name: "Active workspace" };
    const organizationMembers = [{ id: "member_1" }];
    const organizationInvites = [{ id: "inv_1", status: "pending" }];
    const session = { ...sessionFixture(), organization };
    const { requests } = mockLoadSnapshotFetch({
      session: { ...session, workspaceResources: { campaigns: [campaignFixture()], organizationMembers, organizationInvites } },
      bundled: bundledSnapshotResources()
    });

    const selected = vi.fn((_scope: unknown) => {
      expect(requests).toEqual(["/api/v1/auth/session?include=workspace"]);
    });
    const snapshot = await api.loadSnapshot("camp_demo", undefined, selected);

    expect(selected).toHaveBeenCalledExactlyOnceWith(snapshot.membershipScope);
    expect(snapshot.session).toEqual(session);
    expect(snapshot.workspaceDefaults).toEqual(organization);
    expect(snapshot.organizationMembers).toEqual(organizationMembers);
    expect(snapshot.organizationInvites).toEqual(organizationInvites);
    expect(requests).toEqual(["/api/v1/auth/session?include=workspace", "/api/v1/campaigns/camp_demo/snapshot"]);
  });

  it("does not open an early subscription for a fallback destination or another account", async () => {
    vi.resetModules();
    const api = await import("./api.js");
    const selected = vi.fn();
    const bundled = bundledSnapshotResources();
    mockLoadSnapshotFetch({ bundled });
    await api.loadSnapshot("camp_missing", undefined, selected);
    mockLoadSnapshotFetch({ session: { ...sessionFixture(), user: { id: "other" } }, bundled });
    await api.loadSnapshot("camp_demo", undefined, selected);
    expect(selected).not.toHaveBeenCalled();
  });

  it("ignores an early subscription callback after the same user signs in again", async () => {
    vi.resetModules();
    const api = await import("./api.js");
    const selected = vi.fn();
    mockLoadSnapshotFetch({ bundled: bundledSnapshotResources() });
    const request = fetch;
    vi.stubGlobal("fetch", async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes("/auth/session")) api.storeSession({ user: sessionFixture().user } as Parameters<typeof api.storeSession>[0]);
      return request(url, init);
    });
    await api.loadSnapshot("camp_demo", undefined, selected);
    expect(selected).not.toHaveBeenCalled();
  });

  it.each(["owner", "admin", "server admin", "member"])("limits legacy invitation reads to managers of the current workspace (%s)", async (role) => {
    const { requests } = mockLoadSnapshotFetch({
      session: {
        ...sessionFixture(),
        serverAdmin: role === "server admin",
        organizations: [{ id: "other", role: "owner" }, { id: "org_demo", role: role === "server admin" ? "member" : role }]
      },
      bundled: bundledSnapshotResources()
    });
    await loadSnapshot("camp_demo");
    expect(requests.includes("/api/v1/organization/invites")).toBe(role !== "member");
  });

  it("keeps invitation data out of a member's workspace even if supplied", async () => {
    const { requests } = mockLoadSnapshotFetch({
      session: {
        ...sessionFixture(),
        organizations: [{ id: "org_demo", role: "member" }],
        workspaceResources: { campaigns: [], organizationMembers: [], organizationInvites: [{ id: "unavailable" }] }
      }
    });
    const snapshot = await loadSnapshot();
    expect(snapshot.organizationInvites).toEqual([]);
    expect(snapshot.session).not.toHaveProperty("workspaceResources");
    expect(requests).toEqual(["/api/v1/auth/session?include=workspace"]);
  });

  it("respects an empty workspace and intentionally omitted invitations", async () => {
    const { requests } = mockLoadSnapshotFetch({
      session: { ...sessionFixture(), workspaceResources: { campaigns: [], organizationMembers: [] } }
    });

    const snapshot = await loadSnapshot("former_campaign");

    expect(snapshot.campaigns).toEqual([]);
    expect(snapshot.organizationInvites).toEqual([]);
    expect(requests).toEqual(["/api/v1/auth/session?include=workspace"]);
  });

  it("keeps separate workspace reads for older hosts with a bundled campaign snapshot", async () => {
    const bundled = bundledSnapshotResources();
    const { requests } = mockLoadSnapshotFetch({ bundled });

    const snapshot = await loadSnapshot("camp_demo");

    expect(snapshot.assetStorage).toEqual(bundled.assetStorage);
    expect(snapshot.audioTracks).toEqual(bundled.audioTracks);
    expect(snapshot.contentImports).toEqual(bundled.contentImports);
    expect(snapshot.aiThreads).toEqual(bundled.aiThreads);
    expect(snapshot.aiUsage).toEqual(bundled.aiUsage);
    expect(snapshot.aiToolCalls).toEqual(bundled.aiToolCalls);
    expect(snapshot.plugins).toEqual(bundled.plugins);
    expect(snapshot.systems).toEqual(bundled.systems);
    expect(snapshot.combatAudit).toEqual(bundled.combatAudit);
    expect(snapshot.characterTemplates).toEqual(bundled.characterTemplates);
    expect(requests).toEqual([
      "/api/v1/auth/session?include=workspace",
      "/api/v1/campaigns",
      "/api/v1/organization/workspace-defaults",
      "/api/v1/organization/members",
      "/api/v1/organization/invites",
      "/api/v1/campaigns/camp_demo/snapshot"
    ]);
  });

  it("does not fan out to permissioned side routes when the current snapshot intentionally omits them", async () => {
    const { assetStorage: _assetStorage, characterTemplates: _characterTemplates, ...restrictedBundle } = bundledSnapshotResources();
    const { requests } = mockLoadSnapshotFetch({ bundled: restrictedBundle, permissions: ["campaign.read"] });

    const snapshot = await loadSnapshot("camp_demo");

    expect(snapshot.assetStorage).toBeUndefined();
    expect(snapshot.characterTemplates).toEqual([]);
    expect(requests).not.toContain("/api/v1/campaigns/camp_demo/assets/storage");
    expect(requests).not.toContain("/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/character-templates");
  });

  it("opens a session-backed library without per-file requests or previously signed URLs", async () => {
    const assets = Array.from({ length: 200 }, (_, i) => assetFixture({
      id: "portrait_" + i, url: "/api/v1/assets/portrait_" + i + "/blob", deliveryUrl: "https://invalid.example/old"
    }));
    const track = {
      id: "sound", campaignId: "camp_demo", name: "Song", playing: true,
      url: "/api/v1/assets/song/blob", deliveryUrl: "https://invalid.example/old"
    };
    const bundled = { ...bundledSnapshotResources(64), mediaDelivery: "session", audioTracks: [track] };
    const { requests } = mockLoadSnapshotFetch({ bundled, assets });
    const snapshot = await loadSnapshot("camp_demo");
    expect(requests.filter(path => path.includes("/delivery-url"))).toHaveLength(0);
    expect(snapshot.assets).toHaveLength(200);
    expect(assetBlobUrl(snapshot.assets[0]!)).toBe("/api/v1/assets/portrait_0/blob");
    expect(snapshot.audioTracks[0]).not.toHaveProperty("deliveryUrl");
    expect(JSON.stringify(snapshot.assets)).not.toContain("invalid.example");
  });

  it.each([
    { when: "before signing", switchOn: "/snapshot", expected: 0 },
    { when: "during signing", switchOn: "/delivery-urls", expected: 4 },
  ])("stops queueing signed links if a sibling tab switches users $when", async ({ switchOn, expected }) => {
    const hints = new Map([["otte:userId", "usr_demo_gm"], ["otte:sessionTransport", "cookie"]]);
    stubMutableSessionStorage(hints);
    const bundled = { ...bundledSnapshotResources(2), mediaDelivery: "signed" };
    const assets = Array.from({ length: 12 }, (_, i) => assetFixture({
      id: "map_" + i, url: "/api/v1/assets/map_" + i + "/blob",
    }));
    const { requests } = mockLoadSnapshotFetch({ bundled, assets });
    const request = fetch;
    vi.stubGlobal("fetch", async (path: RequestInfo | URL, init?: RequestInit) => {
      const response = await request(path, init);
      if (String(path).endsWith(switchOn)) hints.set("otte:userId", "usr_demo_player");
      if (!String(path).endsWith("/delivery-urls")) return response;
      const { assetIds } = JSON.parse(String(init?.body)) as { assetIds: string[] };
      return jsonResponse({ links: assetIds.map(assetId => ({ assetId, url: "/previous-seat" })) });
    });
    const snapshot = await (await import("./api.js")).loadSnapshot("camp_demo");
    expect(requests.filter((url) => url.endsWith("/delivery-urls"))).toHaveLength(expected);
    for (const image of snapshot.assets) expect(image).not.toHaveProperty("deliveryUrl");
  });

  it("keeps legacy hosts on individual requests when storage metadata alone mentions a batch size", async () => {
    const bundled = bundledSnapshotResources(64);
    const audio = assetFixture({ id: "asset_audio", url: "/api/v1/assets/asset_audio/blob" });
    const { requests } = mockLoadSnapshotFetch({ bundled, assets: [audio, assetFixture()] });
    await loadSnapshot("camp_demo");
    expect(requests.filter((url) => url.includes("/delivery-url"))).toEqual([
      "/api/v1/assets/asset_audio/delivery-url", "/api/v1/assets/asset_fixture/delivery-url",
    ]);
  });

  it("uses the campaign route only when the snapshot advertises batch signing", async () => {
    const bundled = { ...bundledSnapshotResources(64), mediaDelivery: "signed" };
    const audio = assetFixture({ id: "asset_audio", url: "/api/v1/assets/asset_audio/blob" });
    const { requests } = mockLoadSnapshotFetch({ bundled, assets: [audio, assetFixture()] });
    const snapshot = await loadSnapshot("camp_demo");
    const path = "/api/v1/campaigns/camp_demo/assets/delivery-urls";
    expect(requests.filter((url) => url.includes("/delivery-url"))).toEqual([path]);
    const call = vi.mocked(fetch).mock.calls.find(([url]) => url === path)!;
    expect(call[1]).toMatchObject({ method: "POST", credentials: "include" });
    expect(JSON.parse(String(call[1]?.body))).toEqual({ assetIds: ["asset_audio", "asset_fixture"], expiresInSeconds: 300, disposition: "inline" });
    expect(assetBlobUrl(snapshot.assets[0]!)).toBe("https://assets.example.test/audio");
    expect(snapshot.assets[1]).not.toHaveProperty("deliveryUrl");
  });

  it("adds signed delivery URLs to managed audio tracks", async () => {
    const bundled = {
      ...bundledSnapshotResources(),
      audioTracks: [
        {
          id: "aud_managed",
          campaignId: "camp_demo",
          createdBy: "usr_demo_gm",
          name: "Managed Audio",
          url: "/api/v1/assets/asset_audio/blob",
          kind: "ambient",
          loop: true,
          playing: true,
          volume: 1,
          createdAt: "2026-07-04T00:00:00.000Z",
          updatedAt: "2026-07-04T00:00:00.000Z"
        }
      ]
    };
    const { requests } = mockLoadSnapshotFetch({ bundled });

    const snapshot = await loadSnapshot("camp_demo");

    expect(snapshot.audioTracks[0]).toEqual(
      expect.objectContaining({
        id: "aud_managed",
        deliveryUrl: "https://assets.example.test/api/v1/assets/asset_audio/blob?expiresAt=2026-07-04T00%3A05%3A00.000Z&signature=sig"
      })
    );
    expect(requests).toContain("/api/v1/assets/asset_audio/delivery-url");
  });

  it("shares a fresh delivery request per snapshot and discards imported playback links", async () => {
    const track = {
      id: "song", campaignId: "camp_demo", name: "Song", playing: true,
      url: "/api/v1/assets/asset_audio/blob", deliveryUrl: "https://invalid.example/old"
    };
    const bundled = { ...bundledSnapshotResources(), audioTracks: [
      track, { ...track, id: "song_2" }, { ...track, id: "waiting", playing: false, url: "/api/v1/assets/waiting/blob" }
    ] };
    const { requests } = mockLoadSnapshotFetch({ bundled, assets: [assetFixture({ id: "asset_audio", url: track.url, mimeType: "audio/wav" })] });
    const snapshot = await loadSnapshot("camp_demo");
    expect(requests.filter((url) => url.endsWith("delivery-url"))).toEqual(["/api/v1/assets/asset_audio/delivery-url"]);
    expect(JSON.stringify(snapshot.audioTracks)).not.toContain("invalid.example");
    expect(snapshot.audioTracks[2]).not.toHaveProperty("deliveryUrl");
    await loadSnapshot("camp_demo");
    expect(requests.filter((url) => url.endsWith("delivery-url"))).toHaveLength(2);
  });
});
function assetFixture(overrides: Partial<MapAsset> & { deliveryUrl?: string } = {}): MapAsset & { deliveryUrl?: string } {
  return {
    id: "asset_fixture",
    campaignId: "camp_demo",
    name: "Fixture Map",
    url: "/api/v1/assets/asset_fixture/blob",
    mimeType: "image/png",
    sizeBytes: 68,
    checksum: "sha256:test",
    createdAt: "2026-05-24T10:00:00.000Z",
    updatedAt: "2026-05-24T10:00:00.000Z",
    ...overrides
  };
}

function stubSessionStorage(): void {
  vi.stubGlobal("localStorage", {
    getItem: vi.fn((key: string) => {
      if (key === "otte:userId") return "usr_demo_gm";
      if (key === "otte:sessionTransport") return "cookie";
      return null;
    }),
    setItem: vi.fn(),
    removeItem: vi.fn(),
    clear: vi.fn(),
    key: vi.fn(),
    length: 2
  } satisfies Storage);
}
type BundledSnapshotResources = ReturnType<typeof bundledSnapshotResources>;

function mockLoadSnapshotFetch(input: { session?: unknown; handouts?: unknown[]; bundled?: Partial<BundledSnapshotResources>; systems?: unknown[]; permissions?: string[]; assets?: MapAsset[] }) {
  const requests: string[] = [];
  const routes = new Map<string, unknown>([
    ["/api/v1/auth/session?include=workspace", input.session ?? sessionFixture()],
    ["/api/v1/campaigns", [campaignFixture()]],
    ["/api/v1/organization/workspace-defaults", { id: "org_demo", name: "Demo Workspace" }],
    ["/api/v1/organization/members", []],
    ["/api/v1/organization/invites", []],
    ["/api/v1/campaigns/camp_demo/snapshot", { ...campaignSnapshotFixture(input.bundled, input.permissions), assets: input.assets ?? [], handouts: input.handouts }],
    ["/api/v1/campaigns/camp_demo/handouts", [{ id: "legacy" }]],
    ["/api/v1/campaigns/camp_demo/assets/storage", { campaignId: "camp_demo", assetCount: 1 }],
    ["/api/v1/campaigns/camp_demo/assets/delivery-urls", { links: [{ assetId: "asset_audio", url: "https://assets.example.test/audio" }] }],
    ["/api/v1/campaigns/camp_demo/audio", [{ id: "aud_1", campaignId: "camp_demo", name: "Fallback Audio" }]],
    ["/api/v1/campaigns/camp_demo/content-imports", [{ id: "imp_1", campaignId: "camp_demo" }]],
    ["/api/v1/campaigns/camp_demo/ai/threads", [{ id: "thr_1", campaignId: "camp_demo" }]],
    ["/api/v1/campaigns/camp_demo/ai/usage", { campaignId: "camp_demo", threadCount: 1 }],
    ["/api/v1/campaigns/camp_demo/ai/tool-calls", [{ id: "tool_1", threadId: "thr_1" }]],
    ["/api/v1/campaigns/camp_demo/plugins", [{ id: "plugin_1", installed: false }]],
    ["/api/v1/campaigns/camp_demo/systems", input.systems ?? [{ id: "dnd-5e-srd", active: true, runtimeCapabilities: ["data-model", "character-templates"] }]],
    ["/api/v1/combats/cmb_1/audit", [{ id: "audit_1", targetId: "cmb_1" }]],
    ["/api/v1/campaigns/camp_demo/systems/dnd-5e-srd/character-templates", [{ id: "template_fallback", systemId: "dnd-5e-srd", name: "Fallback Template" }]],
    ["/api/v1/assets/asset_audio/delivery-url", { url: "https://assets.example.test/api/v1/assets/asset_audio/blob?expiresAt=2026-07-04T00%3A05%3A00.000Z&signature=sig", expiresAt: "2026-07-04T00:05:00.000Z" }]
  ]);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: RequestInfo | URL) => {
      const key = String(path);
      requests.push(key);
      if (!routes.has(key)) throw new Error(`Unhandled request: ${key}`);
      return jsonResponse(routes.get(key));
    })
  );
  return { requests };
}

function jsonResponse(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json", ...headers } });
}

function stubMutableSessionStorage(values: Map<string, string>, area: "localStorage" | "sessionStorage" = "localStorage"): void {
  vi.stubGlobal(area, {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
    clear: vi.fn(() => values.clear()),
    key: vi.fn((index: number) => [...values.keys()][index] ?? null),
    get length() { return values.size; },
  } satisfies Storage);
}

function offlineCopies() {
  const userId = sessionFixture().user.id;
  const createdAt = "2026-07-01T00:00:00.000Z";
  const membership = { id: "member", userId, campaignId: "other-table", role: "player" as const, createdAt, updatedAt: createdAt };
  const notes = notebookKey(membership);
  const card = {
    userId, campaignId: membership.campaignId, actorId: "character", name: "Cass", savedAt: 1,
    rolls: [], vitals: [], tags: [], outboxSeat: JSON.stringify(seatStorageScope(membership)),
  };
  const values = new Map([
    ["otte:userId", userId], ["otte:sessionTransport", "cookie"],
    [offlineNotebookPointer, notes], [notes, "private writing"], [offlineSheetKey, JSON.stringify(card)],
  ]);
  stubMutableSessionStorage(values);
  return { values, notes, membership, sheetKey: offlineSheetKey, card };
}

function sessionFixture() {
  return {
    user: { id: "usr_demo_gm", displayName: "Demo GM" },
    organization: { id: "org_demo" },
    organizations: [{ id: "org_demo", role: "owner", memberCount: 1, campaignCount: 1 }]
  };
}

function campaignFixture() {
  return { id: "camp_demo", name: "Demo Campaign", defaultSystemId: "dnd-5e-srd" };
}

function campaignSnapshotFixture(bundled?: Partial<BundledSnapshotResources>, permissions = ["campaign.update", "scene.read", "actor.read", "ai.proposeChanges"]) {
  return {
    generatedAt: "2026-07-04T00:00:00.000Z",
    eventSequence: 7,
    realtimeRecovery: "refetch_snapshot_on_gap",
    campaign: campaignFixture(),
    members: [
      {
        userId: "usr_demo_gm",
        role: "owner",
        user: { id: "usr_demo_gm", displayName: "Demo GM" },
        permissions
      }
    ],
    presences: [{ campaignId: "camp_demo", userId: "usr_demo_gm", displayName: "Demo GM", role: "owner", connectionCount: 1, connectedAt: "2026-07-04T00:00:00.000Z", lastSeenAt: "2026-07-04T00:00:01.000Z", activeSceneIds: [] }],
    scenes: [],
    tokens: [],
    fogPresets: [],
    assets: [],
    actors: [],
    items: [],
    journals: [],
    chat: [],
    rolls: [],
    diceMacros: [],
    encounters: [],
    combats: [{ id: "cmb_1", campaignId: "camp_demo", active: true }],
    proposals: [],
    memory: [],
    ...(bundled !== undefined ? { bundled } : {})
  };
}

function bundledSnapshotResources(mediaDeliveryBatchSize?: number) {
  return {
    assetStorage: { campaignId: "camp_demo", assetCount: 2, ...(mediaDeliveryBatchSize ? { mediaDeliveryBatchSize } : {}) },
    audioTracks: [{ id: "aud_bundle", campaignId: "camp_demo", name: "Bundled Audio" }],
    plugins: [{ id: "plugin_bundle", installed: true }],
    systems: [{ id: "dnd-5e-srd", active: true }],
    characterTemplates: [{ id: "template_bundle", systemId: "dnd-5e-srd", name: "Bundled Template" }],
    contentImports: [{ id: "imp_bundle", campaignId: "camp_demo" }],
    aiThreads: [{ id: "thr_bundle", campaignId: "camp_demo" }],
    aiUsage: { campaignId: "camp_demo", threadCount: 1 },
    aiToolCalls: [{ id: "tool_bundle", threadId: "thr_bundle" }],
    combatAudit: [{ id: "audit_bundle", targetId: "cmb_1" }]
  };
}
