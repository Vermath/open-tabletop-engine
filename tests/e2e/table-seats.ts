import { expect, type Page } from "@playwright/test";

export const tableApi = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}/api/v1`;

/** Vite calls the fixture API directly. The built client uses the web server's same-origin proxy. */
export function tableRoute(endpoint: string) {
  const proxy = new URL(endpoint);
  proxy.port = process.env.OTTE_E2E_WEB_PORT ?? "5174";
  return (candidate: string | URL) => String(candidate) === endpoint || String(candidate) === proxy.href;
}

/** Each seat needs a separate BrowserContext. Use the project's disposable API fixture. */
export async function prepareTableSeat(page: Page, seat: "gm" | "player") {
  const response = await page.request.post(tableApi + "/auth/login", { data: { email: seat + "@example.test" } });
  expect(response.ok(), await response.text()).toBe(true);
  const { user } = await response.json();
  await page.addInitScript((id) => {
    localStorage.setItem("otte:selectedCampaignId", "camp_demo");
    localStorage.setItem("otte:userId", id);
    localStorage.setItem("otte:sessionTransport", "cookie");
  }, user.id as string);
}

export async function tableSeat(page: Page, seat: "gm" | "player", address = "/") {
  await prepareTableSeat(page, seat);
  await page.goto(address);
  await expectEmberTable(page);
  if (address === "/") await page.getByRole("button", { name: "Live Table", exact: true }).click();
}

/** GMs reach their account from Manage, including in a second tab. */
export async function openGmDeviceStorage(page: Page) {
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  const account = panel.getByRole("navigation", { name: "Manage sections" }).getByRole("button", { name: /^Account\b/ });
  await account.click();
  await expect(account).toHaveAttribute("aria-current", "page");
  const device = panel.locator("#device-storage");
  await device.locator("summary").click();
  await expect(device).toHaveAttribute("open", "");
  return device;
}

/** Cold browsers still have to load the table and restore a session. */
export async function expectCurrentCampaign(page: Page, name: string) {
  const current = page.getByLabel("Current campaign", { exact: true });
  await expect(current).toBeVisible({ timeout: 20_000 });
  await expect(current).toHaveText(name, { timeout: 20_000 });
}

/** Optional folder text sits beside the exact scene name in the same button. */
export function sceneTab(page: Page, sceneName: string) {
  return page.locator(".scene-tabs button.scene-tab").filter({
    has: page.getByText(sceneName, { exact: true })
  });
}

export function expectEmberTable(page: Page) {
  return expectCurrentCampaign(page, "The Ember Vault");
}
