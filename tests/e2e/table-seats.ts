import { errors, expect, type Page } from "@playwright/test";

export const tableApi = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}/api/v1`;

/** Vite calls the fixture API directly. The built client uses the web server's same-origin proxy. */
export function tableRoute(endpoint: string) {
  const proxy = new URL(endpoint);
  proxy.port = process.env.OTTE_E2E_WEB_PORT ?? "5174";
  return (candidate: string | URL) => String(candidate) === endpoint || String(candidate) === proxy.href;
}

/** Install before joining the table so the first realtime socket is included. */
export function watchForSentText(page: Page, marker: string) {
  const sent: string[] = [];
  page.on("request", request => {
    if (request.url().includes(marker) || request.postData()?.includes(marker)) sent.push(request.method());
  });
  page.on("websocket", socket => socket.on("framesent", frame => {
    if (frame.payload.includes(marker)) sent.push("WebSocket");
  }));
  return sent;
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

/** The first visitor also waits for the dev server to compile the workspace.
 * Keep ordinary interaction assertions on their shorter default timeout. */
export async function expectCurrentCampaign(page: Page, name: string) {
  // Vite's experimental lazy bundler can send its fallback document during a
  // cold reload. A different tab may consume the only HMR reload notification.
  const bundling = page.getByRole("heading", { name: "Bundling in progress", exact: true });
  if (await bundling.isVisible()) {
    try { await bundling.waitFor({ state: "hidden", timeout: 3_000 }); }
    catch (error) {
      if (!(error instanceof errors.TimeoutError)) throw error;
      // The dev server can replace its placeholder between the timeout and
      // this check. Reload only when that same placeholder is still on screen.
      if (await bundling.isVisible()) await page.reload();
    }
  }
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

/** Remove only tokens created by this test, using each token's current revision. */
export async function deleteTokenById(page: Page, tokenId: string, sceneId = "scn_vault_entry") {
  const current = await page.request.get(tableApi + "/scenes/" + sceneId + "/tokens");
  await expect(current).toBeOK();
  const tokens = await current.json() as { id: string; updatedAt: string }[];
  const token = tokens.find(item => item.id === tokenId);
  if (!token) return;
  const deleted = await page.request.delete(tableApi + "/tokens/" + token.id, {
    headers: { "idempotency-key": crypto.randomUUID() }, params: { expectedUpdatedAt: token.updatedAt },
  });
  if (deleted.status() !== 404) await expect(deleted).toBeOK();
}
