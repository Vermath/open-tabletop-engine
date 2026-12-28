import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { expectEmberTable, tableApi, tableSeat } from "../e2e/table-seats.js";

const push = "/api/v1/notifications/push";

async function settings(page: Page) {
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.getByRole("navigation", { name: "Manage sections" }).getByRole("button", { name: /^Account\b/ }).click();
  return panel.locator(".push-notifications");
}

/** The host and its subscription rows are real. No external push service is contacted. */
async function localSubscription(page: Page) {
  await page.addInitScript(endpoint => {
    const storage = "fixture.push";
    const current = (key: string) => {
      const bytes = Uint8Array.from(atob(key), letter => letter.charCodeAt(0)).buffer;
      return {
        endpoint, options: { applicationServerKey: bytes },
        getKey: (name: string) => name === "auth" ? new Uint8Array(16).buffer : bytes,
        unsubscribe: async () => { localStorage.removeItem(storage); return true; },
      };
    };
    const pushManager = {
      getSubscription: async () => {
        const key = localStorage.getItem(storage);
        return key ? current(key) : null;
      },
      subscribe: async (options: { applicationServerKey: Uint8Array }) => {
        const key = btoa(String.fromCharCode(...options.applicationServerKey));
        localStorage.setItem(storage, key);
        return current(key);
      },
    };
    const registration = { active: { scriptURL: new URL("/table-worker.js", location.href).href }, pushManager };
    Object.defineProperty(navigator, "serviceWorker", { configurable: true,
      value: { ready: Promise.resolve(registration), register: async () => registration } });
    Object.defineProperty(window, "Notification", { configurable: true,
      value: { permission: "granted", requestPermission: async () => "granted" } });
    Object.defineProperty(window, "PushManager", { configurable: true, value: class {} });
  }, "https://fcm.googleapis.com/fcm/send/fixture-" + randomUUID());
  await page.route("https://fcm.googleapis.com/**", route => route.abort());
}

for (const action of ["turn off", "change topic"]) {
  test(`a delayed sign-in renewal respects the user's choice to ${action}`, async ({ page }) => {
    await localSubscription(page);
    const writes: string[] = [];
    page.on("request", request => {
      if (!new URL(request.url()).pathname.startsWith(push)) return;
      if (request.method() === "POST") writes.push("turns=" + request.postDataJSON().topics.turns);
      if (request.method() === "DELETE") writes.push("off");
    });
    await tableSeat(page, "gm");
    const count = async () => (await (await page.request.get(tableApi + "/notifications/push")).json()).devices as number;
    const before = await count();
    const first = await settings(page);
    await first.getByRole("button", { name: "Turn on notifications" }).click();
    await expect(first.getByText("Notifications are on for this device.")).toBeVisible();
    expect(await count()).toBe(before + 1);
    expect(writes).toEqual(["turns=true"]);

    let ready!: () => void, release!: () => void;
    const waiting = new Promise<void>(resolve => { ready = resolve; });
    const hold = new Promise<void>(resolve => { release = resolve; });
    await page.route("**" + push, async route => {
      const response = await route.fetch();
      ready();
      await hold;
      await route.fulfill({ response });
    }, { times: 1 });
    await page.reload();
    await expectEmberTable(page);
    await waiting;
    const panel = await settings(page);
    const off = panel.getByRole("button", { name: "Turn off", exact: true });
    const turns = panel.getByRole("checkbox", { name: "My turn in combat" });
    if (action === "turn off") {
      await off.click();
      await expect(panel.getByText("Notifications are off for this device.")).toBeVisible();
    } else {
      await expect(turns).toBeChecked();
      await turns.click();
      await expect(panel.getByText("Saved.", { exact: true })).toBeVisible();
    }
    const refreshed = page.waitForResponse(response => response.request().method() === "GET" && response.url().endsWith(push));
    release();
    await (await refreshed).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.evaluate(() => Boolean(localStorage.getItem("fixture.push")))).toBe(action !== "turn off");
    expect(writes).toEqual(["turns=true", action === "turn off" ? "off" : "turns=false"]);
    if (action === "change topic") {
      await expect(turns).not.toBeChecked();
      await off.click();
      await expect(panel.getByText("Notifications are off for this device.")).toBeVisible();
    }
    expect(await count()).toBe(before);
  });
}
