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
  const fetch = vi.fn<(request: FetchEvent["request"]) => Promise<Response>>();
  let handle!: (event: FetchEvent) => void;
  runInNewContext(source, {
    URL, version: "test", assets: { "/offline.html": "hash" }, fetch, caches: { match },
    self: {
      location: { origin },
      addEventListener(name: string, callback: typeof handle) {
        if (name === "fetch") handle = callback;
      },
    },
  });
  function request(path: string, mode = "navigate", method = "GET") {
    let result: Promise<Response> | undefined;
    handle({ request: { method, url: new URL(path, origin).href, mode }, respondWith(promise) { result = promise; } });
    return result;
  }
  return { request, match, fetch, shell };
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
