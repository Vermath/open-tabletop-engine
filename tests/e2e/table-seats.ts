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

/** Isolate new membership, character and token fixtures from other demo journeys. */
export async function temporaryCampaign(page: Page, name: string, defaultSystemId: string) {
  await prepareTableSeat(page, "gm");
  const headers = () => ({ "idempotency-key": crypto.randomUUID() });
  const created = await page.request.post(tableApi + "/campaigns", {
    headers: headers(), data: { name, defaultSystemId, starterContent: true },
  });
  await expect(created).toBeOK();
  const { id } = await created.json() as { id: string };
  const url = tableApi + "/campaigns/" + id;
  return {
    id, url,
    live: "/#/c/" + id + "/live",
    async remove() {
      const current = await page.request.get(url);
      await expect(current).toBeOK();
      const { updatedAt } = await current.json();
      await expect(await page.request.delete(url, { headers: headers(), params: { expectedUpdatedAt: updatedAt } })).toBeOK();
    },
  };
}
