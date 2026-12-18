import { expect, type Page } from "@playwright/test";

export const tableApi = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}/api/v1`;

/** Each seat needs a separate BrowserContext. Use the project's disposable API fixture. */
export async function tableSeat(page: Page, seat: "gm" | "player", address = "/") {
  const response = await page.request.post(tableApi + "/auth/login", { data: { email: seat + "@example.test" } });
  expect(response.ok(), await response.text()).toBe(true);
  const { user } = await response.json();
  await page.addInitScript((id) => {
    localStorage.setItem("otte:selectedCampaignId", "camp_demo");
    localStorage.setItem("otte:userId", id);
    localStorage.setItem("otte:sessionTransport", "cookie");
  }, user.id as string);
  await page.goto(address);
  // Each new seat loads the lazy workspace graph from the dev server.
  await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText("The Ember Vault", { timeout: 20_000 });
  if (address === "/") await page.getByRole("button", { name: "Live Table", exact: true }).click();
}
