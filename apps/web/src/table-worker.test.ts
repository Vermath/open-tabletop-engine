import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(new URL("../table-worker.js", import.meta.url), "utf8");
const origin = "https://table.example";
type FetchEvent = {
  request: { method: string; url: string; mode: string };
  respondWith(result: Promise<Response>): void;
};

function worker() {
  const shell = new Response("<main>Offline table</main>");
  const match = vi.fn<(path: string, options: { cacheName: string }) => Promise<Response | undefined>>().mockResolvedValue(shell);
  const showNotification = vi.fn(async (_title: string, _options: { data: { path: string } }) => {});
  const openWindow = vi.fn(async (_url: string) => {});
  const windows: Array<{ url: string; focused: boolean; focus(): Promise<void> }> = [];
  const listeners = new Map<string, (event: object) => void>();
  const fetch = vi.fn<(request: FetchEvent["request"]) => Promise<Response>>();
  let handle!: (event: FetchEvent) => void;
  runInNewContext(source, {
    URL, version: "test", assets: { "/offline.html": "hash" }, fetch, caches: { match },
    self: {
      location: { origin },
      addEventListener(name: string, callback: typeof handle) {
        if (name === "fetch") handle = callback;
        else listeners.set(name, callback as (event: object) => void);
      },
      registration: { showNotification },
      clients: { matchAll: async () => windows, openWindow },
    },
  });
  function request(path: string, mode = "navigate", method = "GET") {
    let result: Promise<Response> | undefined;
    handle({ request: { method, url: new URL(path, origin).href, mode }, respondWith(promise) { result = promise; } });
    return result;
  }
  async function dispatch(name: "push" | "notificationclick", event: object) {
    let work: Promise<void> | undefined;
    listeners.get(name)!({ ...event, waitUntil(promise: Promise<void>) { work = promise; } });
    await work;
  }
  return { request, match, fetch, shell, dispatch, windows, showNotification, openWindow };
}

describe("installed table navigation", () => {
  it.each([502, 503, 504])("offers the installed shell when the gateway responds %s", async status => {
    const { fetch, request, shell, match } = worker();
    fetch.mockResolvedValue(new Response(null, { status }));
    for (const path of ["/", "/index.html", "/offline.html"]) expect(await request(path)).toBe(shell);
    expect(match).toHaveBeenCalledWith("/offline.html", { cacheName: "otte-offline-shell:test" });
  });

  it("preserves a healthy response, access denial, missing page or application error", async () => {
    const { fetch, request, match } = worker();
    for (const status of [200, 401, 403, 404, 500]) {
      const response = new Response(null, { status });
      fetch.mockResolvedValueOnce(response);
      expect(await request("/")).toBe(response);
    }
    expect(match).not.toHaveBeenCalled();
  });

  it("uses the same shell after network loss and preserves the original failure without a usable cache", async () => {
    const { fetch, request, shell, match } = worker();
    const failure = new TypeError("Offline");
    fetch.mockRejectedValue(failure);
    expect(await request("/")).toBe(shell);
    match.mockResolvedValueOnce(undefined);
    await expect(request("/")).rejects.toBe(failure);
    const gateway = new Response(null, { status: 503 });
    fetch.mockResolvedValueOnce(gateway);
    match.mockRejectedValueOnce(new Error("Storage blocked"));
    expect(await request("/offline.html")).toBe(gateway);
  });

  it("never substitutes the shell for assets, API calls, query links or a different origin", () => {
    const { fetch, request, match } = worker();
    for (const path of ["/api/v1/auth/session", "/join", "/?token=invite", "/offline.html?debug", "https://other.example/"]) {
      expect(request(path)).toBeUndefined();
    }
    expect(request("/offline.html", "same-origin")).toBeUndefined();
    expect(request("/", "navigate", "POST")).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
    expect(match).not.toHaveBeenCalled();
  });
});

describe("table notifications", () => {
  const notice = { title: "Your turn", body: "Echo is up", tag: "turn:fight", path: "/#/c/camp/live" };
  const push = (value: unknown) => ({ data: { json: () => typeof value === "string" ? JSON.parse(value) : value } });

  it("shows a notice unless someone is already looking at the table", async () => {
    const { dispatch, windows, showNotification } = worker();
    await dispatch("push", push(notice));
    expect(showNotification).toHaveBeenCalledWith("Your turn", expect.objectContaining({ body: "Echo is up", tag: "turn:fight", data: { path: notice.path } }));
    windows.push({ url: origin + "/#/c/camp/prep/scene", focused: true, focus: async () => {} });
    await dispatch("push", push(notice));
    await dispatch("push", push("not json"));
    expect(showNotification).toHaveBeenCalledTimes(1);
    await dispatch("push", push({ ...notice, tag: "test" }));
    expect(showNotification).toHaveBeenCalledTimes(2);
  });

  it("shows a notice from another campaign, even while a table is in front", async () => {
    const { dispatch, windows, showNotification } = worker();
    windows.push({ url: origin + "/#/c/other/live", focused: true, focus: async () => {} });
    windows.push({ url: origin + "/#/c/camp/live", focused: false, focus: async () => {} });
    await dispatch("push", push(notice));
    expect(showNotification).toHaveBeenCalledTimes(1);
  });

  it("returns to the open campaign, or opens it, and never leaves the site", async () => {
    const { dispatch, windows, openWindow } = worker();
    const click = (path: string) => dispatch("notificationclick", { notification: { close() {}, data: { path } } });
    const focus = vi.fn(async () => {});
    windows.push({ url: origin + "/#/c/other/live", focused: false, focus });
    await click(notice.path);
    expect(openWindow).toHaveBeenCalledWith(origin + notice.path);
    windows.push({ url: origin + "/#/c/camp/prep", focused: false, focus });
    await click(notice.path);
    expect(focus).toHaveBeenCalledTimes(1);
    await click("https://elsewhere.example/");
    expect(openWindow).toHaveBeenCalledTimes(1);
  });
});
