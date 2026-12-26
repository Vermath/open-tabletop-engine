import { expect, test, type Page } from "@playwright/test";
import { tableSeat } from "../e2e/table-seats.js";

async function openPlayerSheet(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await tableSeat(page, "player");
  await page.getByRole("button", { name: "Sheet · full screen" }).click();
  await page.locator("summary").filter({ hasText: "Offline sheet" }).click();
  await page.getByRole("button", { name: "Save sheet offline" }).click();
  await expect(page.getByText(/Saved\. Open this site/)).toBeVisible();
}

test("the installed shell serves a personal offline sheet and sends queued actions on return", async ({ page, context }, info) => {
  test.setTimeout(90_000);
  const failed: string[] = [];
  page.on("pageerror", error => failed.push(error.message));
  await openPlayerSheet(page);
  const apiCalls: string[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && /\/(chat\/messages|dice\/roll)$/.test(request.url())) apiCalls.push(request.url().split("/").at(-1)!);
  });
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole("heading", { name: "Valen Ash" })).toBeVisible();
    await expect(page.getByRole("status")).toHaveText("Offline");
    await expect(page.getByText(/with the same seat to send them/)).toBeVisible();
    await expect(page.locator("dl")).toContainText("Armor class");
    await page.getByLabel("Message to everyone").fill("Here from the road");
    await page.getByRole("button", { name: "Queue", exact: true }).click();
    await page.getByRole("button", { name: /Queue Strength check/ }).click();
    await page.getByRole("button", { name: /Queue Strength save/ }).click();
    await expect(page.getByRole("status")).toContainText("3 queued");
    await page.getByRole("button", { name: "Remove queued action 3" }).click();
    await page.reload();
    await expect(page.getByText("Outbox · 2 queued")).toBeVisible();
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
    const submit = page.getByRole("button", { name: "Queue", exact: true });
    expect((await submit.boundingBox())!.height).toBeLessThan(50);
    if (process.env.OTTE_E2E_EVIDENCE) {
      await page.evaluate(() => window.scrollTo(0,0));
      await page.screenshot({ path: info.outputPath("offline-sheet.png") });
    }
    expect(apiCalls).toEqual([]);
  } finally {
    await context.setOffline(false);
  }
  await page.getByRole("link", { name: "Return to table" }).click();
  await expect.poll(() => apiCalls).toEqual(["messages", "roll"]);
  await page.getByRole("button", { name: "Live Table", exact: true }).click();
  await page.getByRole("button", { name: "Chat · full screen" }).click();
  await expect(page.locator(".chat-rail-stream").getByText("Here from the road", { exact: true })).toHaveCount(1);
  await expect(page.locator(".chat-roll-card").filter({ hasText: "Strength check" })).toHaveCount(1);
  expect(apiCalls).toEqual(["messages", "roll"]);
  expect(failed).toEqual([]);
});

test("the install manifest is valid and the offline cache never contains private resources", async ({ page, context }) => {
  test.setTimeout(60_000);
  await openPlayerSheet(page);
  const manifest = await page.request.get("/tabletop.webmanifest");
  expect(manifest.headers()["content-type"]).toContain("application/manifest+json");
  expect(await manifest.json()).toMatchObject({ start_url: "/", scope: "/", display: "standalone" });
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  expect(installabilityErrors).toEqual([]);
  const { files, notices } = await page.evaluate(async () => {
    const names = (await caches.keys()).filter(key => key.startsWith("otte-offline-shell:"));
    const cache = await caches.open(names[0]!);
    const files = (await cache.keys()).map(request => {
      const url = new URL(request.url);
      return url.origin === location.origin && !url.search ? url.pathname : request.url;
    });
    const notices = await (await cache.match("/assets/THIRD_PARTY_NOTICES.txt"))?.text();
    return { files, notices };
  });
  expect(notices).toContain("OpenTabletop bundled fonts, dice and demo artwork");
  expect(notices).toEqual(await (await page.request.get("/assets/THIRD_PARTY_NOTICES.txt")).text());
  expect(files).toContain("/offline.html");
  expect(files).toContain("/tabletop-512.png");
  expect(files.some(file => file.endsWith(".woff2"))).toBe(true);
  expect(files.filter(file => !/^\/(?:assets\/(?:[\w.-]+\.(?:js|css|woff2)|THIRD_PARTY_NOTICES\.txt)|tabletop-\d+\.png|tabletop\.webmanifest|favicon\.svg|offline\.html)$/.test(file))).toEqual([]);
  await page.getByRole("button", { name: "Remove copy" }).click();
  await expect(page.getByText(/Removed the copy/)).toBeVisible();
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole("heading", { name: "Waiting for the table" })).toBeVisible();
    await expect(page.getByText("Valen Ash")).toHaveCount(0);
    expect(await page.evaluate(() => fetch("/api/v1/auth/session").then(() => true, () => false))).toBe(false);
  } finally {
    await context.setOffline(false);
  }
});

test("manual sheet changes protect a newer copy and report a blocked offline removal", async ({ page, context }, info) => {
  test.setTimeout(90_000);
  await openPlayerSheet(page);
  const key = "otte:offline-sheet:1";
  // Simulate a second editor with a missed storage event, even at the same save time.
  const newer = await page.evaluate((key) => {
    const raw = JSON.stringify({ ...JSON.parse(localStorage.getItem(key)!), name: "Valen · revised" });
    localStorage.setItem(key, raw);
    return raw;
  }, key);
  const control = page.locator("details").filter({ has: page.locator("summary").filter({ hasText: "Offline sheet" }) });
  await control.getByRole("button", { name: "Update offline sheet" }).press("Enter");
  await expect(control.getByRole("alert")).toBeFocused();
  await expect(control.getByRole("alert")).toContainText("copy changed");
  await expect(control).toContainText("Valen · revised");
  expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(newer);
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("offline-sheet-review-phone.png") });
  await context.setOffline(true);
  try {
    await page.reload();
    const title = page.getByRole("heading", { name: "Valen · revised" });
    await expect(title).toBeVisible();
    const message = page.getByLabel("Message to everyone");
    const queue = page.getByRole("button", { name: "Queue", exact: true });
    const check = page.getByRole("button", { name: /Queue Strength check/ });
    await check.click();
    await expect(page.getByRole("heading", { name: "Outbox · 1 queued" })).toBeVisible();
    // As with restoring a cached page after the live table sent its last action.
    const sent = await page.evaluate(() => {
      const key = Object.keys(sessionStorage).find(key => key.startsWith("otte:outbox:1:"))!;
      sessionStorage.removeItem(key);
      return key;
    });
    expect(sent).toBeTruthy();
    await message.fill("Ask before sending again");
    await queue.click();
    await expect(page.getByRole("alert")).toContainText("saved outbox changed");
    await expect(message).toHaveValue("Ask before sending again");
    expect(await page.evaluate(key => sessionStorage.getItem(key), sent)).toBeNull();
    await page.reload();
    await expect(title).toBeVisible();
    const latest = await page.evaluate((key) => {
      const older = { ...JSON.parse(localStorage.getItem(key)!), tags: ["Concentrating"] };
      delete older.outboxSeat;
      const raw = JSON.stringify(older);
      localStorage.setItem(key, raw);
      return raw;
    }, key);
    await message.fill("Keep me in this field");
    await queue.click();
    await expect(page.getByRole("alert")).toContainText("saved sheet changed");
    await expect(message).toHaveValue("Keep me in this field");
    await check.click();
    await expect(page.getByRole("heading", { name: "Outbox · 0 queued" })).toBeVisible();
    await page.reload();
    await expect(title).toBeVisible();
    await expect(page.getByText("Concentrating", { exact: true })).toBeVisible();
    await expect(page.getByText(/review queued actions in Chat → Outbox/)).toBeVisible();
    await page.evaluate((key) => {
      const original = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (name: string) {
        if (name !== key || this !== localStorage) return original.call(this, name);
        Storage.prototype.removeItem = original;
      };
    }, key);
    const remove = page.getByRole("button", { name: "Remove offline sheet" });
    await remove.press("Enter");
    await expect(page.getByRole("alert")).toContainText("Couldn’t remove this copy");
    expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(latest);
    await remove.press("Enter");
    await expect(page.getByRole("heading", { name: "Waiting for the table" })).toBeFocused();
    expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBeNull();
  } finally {
    await context.setOffline(false);
  }
});

test("an offline message survives a same-seat sheet refresh but never follows a replacement seat", async ({ page, context }) => {
  test.setTimeout(90_000);
  await openPlayerSheet(page);
  const offline = await context.newPage();
  await offline.setViewportSize({ width: 320, height: 740 });
  await offline.goto("/offline.html");
  const title = offline.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Valen Ash");
  const message = offline.getByLabel("Message to everyone");
  const draft = "Ask about the route before posting";
  await message.fill(draft);
  // A live tab replaces the sheet under the open offline reader. Wait for
  // the refreshed name so each assertion runs after the real storage event.
  const replace = async (name: string, reissue: boolean) => {
    await page.evaluate(({ name, reissue }) => {
      const key = "otte:offline-sheet:1";
      const card = JSON.parse(localStorage.getItem(key)!);
      if (reissue) {
        const scope = JSON.parse(card.outboxSeat);
        scope[2] += "-reissued";
        card.outboxSeat = JSON.stringify(scope);
      }
      localStorage.setItem(key, JSON.stringify({ ...card, name, savedAt: card.savedAt + 1000 }));
    }, { name, reissue });
    await expect(title).toHaveText(name);
  };
  await replace("Valen Ash · refreshed", false);
  await expect(message).toHaveValue(draft);
  await expect(message).toBeFocused();
  await expect(offline.getByRole("heading", { name: "Outbox · 0 queued" })).toBeVisible();
  await replace("Valen Ash · new seat", true);
  await expect(message).toHaveValue("");
  await expect(offline.getByRole("button", { name: "Queue", exact: true })).toBeDisabled();
  await offline.close();
});

test("a live web shell with a stopped table offers the saved sheet without local developer instructions", async ({ page }) => {
  test.setTimeout(90_000);
  await openPlayerSheet(page);
  await page.route("**/api/v1/health", (route) => route.fulfill({
    status: 503, contentType: "application/json", body: JSON.stringify({ message: "Internal host detail" }),
  }));
  await page.reload();
  await expect(page.getByRole("heading", { name: "Can’t reach the table" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/pnpm|127\.0\.0\.1|Internal host detail/);
  await page.getByRole("link", { name: "Open saved sheet" }).click();
  await expect(page.getByRole("heading", { name: "Valen Ash" })).toBeVisible();
  await page.unroute("**/api/v1/health");
  await page.getByRole("link", { name: "Return to table" }).click();
  await expect(page.locator('.session-pulse[data-connection-state="connected"]')).toBeVisible();
});
