import { randomUUID } from "node:crypto";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { tableApi } from "./table-seats.js";

const headers = () => ({ "idempotency-key": "plugin-" + randomUUID() });
const pluginName = "Versioned Browser Plugin";
const pluginId = "versioned-browser-plugin";

async function capture(page: Page, info: TestInfo, name: string) {
  if (process.env.OTTE_E2E_EVIDENCE !== "true") return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath("plugin-" + name + ".png"), animations: "disabled" });
}

test("a campaign owner without server rights can review, uninstall, restore and discard an installation", async ({ page }, info) => {
  test.setTimeout(115_000);
  const login = await page.request.post(tableApi + "/auth/login", { data: { email: "player@example.test" } });
  expect(login.ok(), await login.text()).toBe(true);
  const { user } = await login.json();
  expect((await page.request.get(tableApi + "/campaigns/camp_demo/plugins/manage")).status()).toBe(403);
  const name = "The Last Lantern " + randomUUID().slice(0, 6);
  const created = await page.request.post(tableApi + "/campaigns", { headers: headers(), data: { name, starterContent: true } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = await created.json();
  const api = tableApi + "/campaigns/" + id;
  const plugin = api + "/plugins/" + pluginId;
  try {
    await page.setViewportSize({ width: 1366, height: 850 });
    await page.addInitScript(({ userId, campaignId }) => {
      localStorage.setItem("otte:selectedCampaignId", campaignId);
      localStorage.setItem("otte:userId", userId);
      localStorage.setItem("otte:sessionTransport", "cookie");
    }, { userId: user.id as string, campaignId: id as string });
    await page.goto("/");
    await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText(name, { timeout: 20_000 });
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Plugins");
    await expect(page.getByRole("button", { name: "Sync marketplace registries" })).toBeDisabled();
    const card = page.locator("article.proposal", { hasText: pluginName });
    await card.getByRole("button", { name: "Install 1.0.0" }).click();
    const dialog = page.getByRole("dialog");
    const button = (label: string) => dialog.getByRole("button", { name: label, exact: true });
    await button("Install 1.0.0 with 1 permission").click();
    await expect(card).toContainText("Installed v1.0.0");
    const run = card.getByRole("button", { name: "/versioned" });
    for (const count of [0, 1]) {
      await card.getByRole("button", { name: "Review permissions" }).click();
      await dialog.getByRole("checkbox", { name: /chat\.write/ }).click();
      await button("Reinstall 1.0.0 with " + count + (count ? " permission" : " permissions")).click();
      await expect(dialog).toBeHidden();
      await expect(run).toBeEnabled({ enabled: Boolean(count) });
    }
    const pending = page.waitForResponse((response) => response.url() === plugin + "/chat-command" && response.request().method() === "POST");
    await run.click();
    expect((await pending).ok()).toBe(true);
    const trigger = page.getByRole("button", { name: "Manage installations" });
    await trigger.click();
    const installation = dialog.getByRole("article", { name: pluginName });
    await expect(installation).toContainText("v1.0.0");
    await expect(installation).toContainText("1 pending");
    await expect(installation).toContainText("chat.write");
    await expect(installation).toContainText("No stored data");
    await button("Uninstall").click();
    const keep = dialog.getByRole("checkbox", { name: /Keep a recovery for 7 days/ });
    await expect(keep).toBeChecked();
    await keep.uncheck();
    await expect(button("Uninstall permanently")).toBeEnabled();
    await button("Cancel").click();
    await button("Uninstall").click();
    await expect(keep).toBeChecked();

    // Another proposal changes the installation review without changing the campaign revision.
    const concurrent = await page.request.post(plugin + "/chat-command", { headers: headers(), data: { command: "/versioned" } });
    expect(concurrent.ok(), await concurrent.text()).toBe(true);
    await button("Confirm uninstall").click();
    await expect(dialog.getByRole("alert")).toContainText("outstanding proposals changed");
    await expect(button("Confirm uninstall")).toBeDisabled();
    await button("Reload installations").click();
    await expect(installation).toContainText("2 pending");
    await button("Uninstall").click();
    await capture(page, info, "review");
    await button("Confirm uninstall").click();
    await expect(dialog.getByRole("status")).toContainText("Closed 2 proposals");
    await expect(installation).toContainText("2 proposals closed");
    await expect(installation).toContainText("Expires");
    await capture(page, info, "recoveries");
    const denied = await page.request.post(plugin + "/chat-command", { headers: headers(), data: { command: "/versioned" } });
    expect(denied.status()).toBe(403);
    await page.setViewportSize({ width: 390, height: 844 });
    await button("Restore").click();
    await expect(dialog).toContainText("Closed proposals stay closed.");
    expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await capture(page, info, "restore-phone");
    await button("Confirm restore").click();
    await expect(installation).toContainText("0 pending");
    await expect(installation).toContainText("v1.0.0");
    await expect(installation).toContainText("chat.write");
    const proposals = await (await page.request.get(api + "/proposals")).json() as Array<{ status: string; sourceId?: string }>;
    expect(proposals.filter((proposal) => proposal.sourceId === pluginId).map((proposal) => proposal.status)).toEqual(["rejected", "rejected"]);
    await button("Uninstall").click();
    await capture(page, info, "review-phone");
    await button("Confirm uninstall").click();
    await button("Discard recovery").click();
    await button("Confirm discard recovery").click();
    await expect(dialog).toContainText("No campaign plugins to manage.");
    await page.setViewportSize({ width: 1366, height: 850 });
    await button("Close installations").click();
    await expect(trigger).toBeFocused();
    await expect(card).toContainText("available plugin");
    expect((await (await page.request.get(api + "/plugins/manage")).json()).items).toEqual([]);
  } finally {
    const current = await (await page.request.get(api)).json();
    const removed = await page.request.delete(api, { headers: headers(), params: { expectedUpdatedAt: current.updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});
