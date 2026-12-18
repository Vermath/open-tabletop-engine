import { expect, it } from "vitest";
import { shareUnavailable } from "./share-unavailable.js";

const cases = [
  ["unknown_table", 404, "Table not found"],
  ["table_expired", 410, "This table link has expired"],
  ["host_offline", 503, "The host is offline"],
  ["rate_limited", 429, "Too many requests"],
] as const;

it.each(cases)("explains %s in a standalone, private navigation response", async (code, status, heading) => {
  const response = shareUnavailable(code, status);
  expect(response.status).toBe(status);
  expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  const html = await response.text();
  expect(html).toContain('<html lang="en">');
  expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
  expect(html).toContain(`<title>${heading} · OpenTabletop</title>`);
  expect(html).toContain(`<h1>${heading}</h1>`);
  expect(html).not.toMatch(/<script|<form|<iframe|\b(?:src|href)=|url\(|https?:|http-equiv|invite=|tbl_|oti_/i);
  expect(html).toContain(code === "rate_limited" ? "reload this page" : "fresh invite");
  if (code === "host_offline" || code === "table_expired") {
    expect(html).toContain("Keep that tab open");
    expect(html).toContain("My notes → Files");
    expect(html).toContain("Save backup");
    expect(html).toContain("Save draft file");
  } else {
    expect(html).not.toContain("My notes");
  }

  const css = html.match(/<style>([\s\S]+?)<\/style>/)![1]!;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(css));
  const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));
  const policy = response.headers.get("content-security-policy");
  expect(policy).toContain(`style-src 'sha256-${hash}'`);
  for (const directive of ["default-src", "base-uri", "frame-ancestors", "form-action"]) {
    expect(policy).toContain(`${directive} 'none'`);
  }
  expect(policy).not.toMatch(/unsafe-inline|unsafe-eval/);
});

it("passes a positive whole retry interval only in the header", async () => {
  const response = shareUnavailable("rate_limited", 429, 19);
  expect(response.headers.get("retry-after")).toBe("19");
  expect(await response.text()).toEqual(await shareUnavailable("rate_limited", 429).text());
  for (const invalid of [undefined, 0, -1, 1.5, NaN, Infinity]) {
    expect(shareUnavailable("rate_limited", 429, invalid).headers.has("retry-after")).toBe(false);
  }
});
