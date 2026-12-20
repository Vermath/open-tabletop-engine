import { expect, type Page } from "@playwright/test";

export const tableApi = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}/api/v1`;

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

/** The first visitor also waits for the dev server to compile the workspace.
 * Keep ordinary interaction assertions on their shorter default timeout. */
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
