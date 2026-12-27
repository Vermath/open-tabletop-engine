import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { Campaign } from "../../packages/core/src/index.js";
import { test } from "./active-scene-fixture.js";
import { expectImmediateEscape, selectInspectorPanel } from "./inspector-navigation.js";
import { routeOnce } from "./route-once.js";
import { expectCurrentCampaign, expectEmberTable, prepareTableSeat, sceneTab, tableApi, tableRoute, tableSeat } from "./table-seats.js";

const live = "/#/c/camp_demo/live/";

test("a player can copy their only scene from the compact heading", async ({ page, activeTestScene }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await tableSeat(page, "player", live + activeTestScene.id);
  const show = page.getByRole("button", { name: "Show scene", exact: true });
  if (await show.isVisible()) await show.click();
  await expect(page.locator(".scene-board")).toHaveAttribute("data-scene-id", activeTestScene.id);
  await expect(page.locator(".scene-tabs")).toBeHidden();
  await page.getByRole("button", { name: "Table details for " + activeTestScene.name }).click();
  const copy = page.getByRole("button", { name: "Copy scene link" });
  await expect(copy).toBeInViewport({ ratio: 1 });
  await copy.click();
  const manual = page.getByRole("dialog", { name: "Copy scene link" });
  await expect(manual.getByRole("textbox")).toHaveValue(new URL(page.url()).origin + live + activeTestScene.id);
  await page.keyboard.press("Escape");
  await expect(manual).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator(".scene-tabs").getByRole("button", { name: "Copy scene link" })).toBeInViewport();
});

test("a fresh browser opens a scene link and traverses scenes with Back and Forward", async ({ page, activeTestScene, browserName }) => {
  if (browserName === "chromium") await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await tableSeat(page, "gm", "/?private=never-copy" + live.slice(1) + activeTestScene.id);
  const board = page.locator(".scene-board");
  const origin = new URL(page.url()).origin;
  const link = origin + live + activeTestScene.id;
  await expect(board).toHaveAttribute("data-scene-id", activeTestScene.id);
  await expect(page).toHaveURL(link);
  await expect(page.locator(".scene-tabs button.scene-tab.active")).toBeInViewport();
  const copy = page.getByRole("button", { name: "Copy scene link" });
  await expect(copy).toBeInViewport();
  await copy.click();
  if (browserName === "chromium") {
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  } else {
    // Firefox and WebKit cannot grant clipboard-read. Check the manual link
    // on denial, or paste the successful native write into a local input.
    const manual = page.getByRole("dialog", { name: "Copy scene link" });
    await expect(manual.or(copy.filter({ hasText: "Link copied" }))).toBeVisible();
    if (await manual.isVisible()) {
      await expect(manual.getByRole("textbox")).toHaveValue(link);
    } else {
      await page.keyboard.press("Control+k");
      const search = page.getByRole("combobox", { name: "Command palette search" });
      await search.press("ControlOrMeta+v");
      await expect(search).toHaveValue(link);
    }
    await page.keyboard.press("Escape");
  }
  await sceneTab(page, "Vault Entry").click();
  await expect(board).toHaveAttribute("data-scene-id", "scn_vault_entry");
  await expect(page).toHaveURL(origin + live + "scn_vault_entry");
  await page.goBack();
  await expect(board).toHaveAttribute("data-scene-id", activeTestScene.id);
  await expect(page.locator(".scene-tabs button.scene-tab.active")).toBeInViewport();
  await expect(page).toHaveURL(link);
  await page.goForward();
  await expect(board).toHaveAttribute("data-scene-id", "scn_vault_entry");
  await page.reload();
  await expect(board).toHaveAttribute("data-scene-id", "scn_vault_entry");
});

test("character and journal links restore the inspector and support manual copy on a LAN", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await tableSeat(page, "gm");
  const origin = new URL(page.url()).origin;
  await page.getByRole("region", { name: "Party" }).getByRole("button", { name: "Valen Ash Fighter", exact: true }).click();
  await expect(page).toHaveURL(/\/actor\/act_valen$/);
  await page.getByRole("button", { name: "Copy character link", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Copy character link" });
  await expect(dialog.getByRole("textbox")).toHaveValue(origin + live + "actor/act_valen");
  await page.keyboard.press("Escape");
  await selectInspectorPanel(page, "Journal");
  const entry = page.getByRole("article", { name: "Journal entry Session Hook" });
  const title = entry.getByRole("link", { name: "Session Hook" });
  await expect(title).toHaveAttribute("href", live + "journal/jnl_hook");
  await title.click();
  await expect(page).toHaveURL(/\/journal\/jnl_hook$/);
  await expect(entry).toBeFocused();
  await entry.getByRole("button", { name: "Copy journal link for Session Hook" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox")).toHaveValue(origin + live + "journal/jnl_hook");
  await page.keyboard.press("Escape");
  await page.goBack();
  await expect(page).toHaveURL(/\/panel\/journal$/);
  await page.goBack();
  await expect(page.locator(".actor-identity-copy h2")).toHaveText("Valen Ash");
  await expect(page).toHaveURL(/\/actor\/act_valen$/);
  await page.goto(live + "journal/jnl_hook");
  await expect(entry).toBeFocused();
  await page.reload();
  await expect(entry).toBeFocused();
});

test("a private journal, draft scene or inaccessible workspace never opens for a player", async ({ page, activeTestScene }) => {
  const requests: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/api/")) requests.push(request.url()); });
  await tableSeat(page, "player", live + "journal/jnl_hook");
  await expect(page.locator(".toast").filter({ hasText: "This link is unavailable" })).toBeVisible();
  await expect(page.getByText(/both braziers/)).toHaveCount(0);
  await expect(page).not.toHaveURL(/jnl_hook/);
  expect(requests.some((url) => url.includes("jnl_hook"))).toBe(false);
  const board = page.locator(".scene-board");
  for (const path of [live + "scn_vault_entry", "/#/c/camp_demo/prep/" + activeTestScene.id, "/#/c/camp_hidden/live"]) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp("/live/" + activeTestScene.id));
    await expect(board).toHaveAttribute("data-scene-id", activeTestScene.id);
  }
  expect(requests.some((url) => url.includes("camp_hidden"))).toBe(false);
  await page.goto(live + "actor/act_valen");
  await expect(page.locator(".actor-identity-copy h2")).toHaveText("Valen Ash");
});

test("Back preserves an unsaved scene and still works after Discard", async ({ page }) => {
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const manager = page.getByRole("region", { name: "Manage workspace panel" });
  await manager.locator(".manage-category-button", { hasText: "Scenes" }).click();
  const editName = page.getByRole("textbox", { name: "Edit scene name" });
  await editName.fill("My unfinished scene");
  await page.goBack();
  await expect(page).toHaveURL(/\/manage\//);
  await expect(editName).toHaveValue("My unfinished scene");
  await page.getByRole("button", { name: "Discard", exact: true }).click();
  await page.goBack();
  await expect(page).toHaveURL(/\/live\//);
  await expect(page.locator(".scene-board")).toBeVisible();
});

async function dismissCampaignList(page: Page, whileOpen?: () => Promise<void>) {
  const switcher = page.locator("details.campaign-switcher > summary");
  const campaigns = page.getByRole("navigation", { name: "Campaigns" });
  await switcher.press("Enter");
  await expect(campaigns).toBeVisible();
  expect(await campaigns.evaluate((menu) => menu.scrollWidth <= menu.clientWidth + 1)).toBe(true);
  await page.keyboard.press("Tab");
  const first = campaigns.getByRole("button").first();
  await expect(first).toBeFocused();
  if (whileOpen) {
    await whileOpen();
    await expect(first).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(campaigns).toBeHidden();
  await expect(switcher).toBeFocused();
}

test("a slow, failed switch cannot mix two campaigns and Back restores the original scene after a retry", async ({ page, request }) => {
  const gm = { "x-user-id": "usr_demo_gm" };
  const headers = () => ({ ...gm, "idempotency-key": randomUUID() });
  const name = "Link test " + randomUUID();
  const created = await request.post(tableApi + "/campaigns", { headers: headers(), data: { name } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = await created.json();
  const api = tableApi + "/campaigns/" + id;
  let release!: () => void;
  const paused = new Promise<void>(resolve => { release = resolve; });
  try {
    await tableSeat(page, "gm");
    await expect(page).toHaveURL(/\/live\/scn_vault_entry$/);
    const switcher = page.locator("details.campaign-switcher > summary");
    const campaigns = page.getByRole("navigation", { name: "Campaigns" });
    await expectImmediateEscape(switcher);
    await dismissCampaignList(page);
    const snapshot = (url: URL) => url.pathname === "/api/v1/campaigns/" + id + "/snapshot";
    const mixed: string[] = [];
    page.on("request", request => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith("/api/v1/campaigns/" + id + "/systems/") && pathname.includes("/actors/")) mixed.push(pathname);
    });
    await routeOnce(page, snapshot, async route => {
      await paused;
      await route.fulfill({ status: 503, json: { error: "Paused for maintenance" } });
    });
    await switcher.click();
    const started = page.waitForRequest(request => snapshot(new URL(request.url())));
    await campaigns.getByRole("button", { name, exact: true }).click();
    await started;
    await expect(page.getByRole("heading", { name: "Loading campaign" })).toBeVisible();
    await expect(page.locator(".scene-board")).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("otte:selectedCampaignId"))).toBe("camp_demo");
    release();
    await expectEmberTable(page);
    await expect(page).toHaveURL(/\/live\/scn_vault_entry$/);
    await expect(page.locator(".scene-board")).toHaveAttribute("data-scene-id", "scn_vault_entry");
    await switcher.click();
    await campaigns.getByRole("button", { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp("#/c/" + id + "/live"));
    await expect(campaigns).toBeHidden();
    await expect(switcher).toHaveAccessibleName("Switch campaign: " + name);
    expect(mixed).toEqual([]);
    await page.goBack();
    await expectEmberTable(page);
    await expect(page.locator(".scene-board")).toHaveAttribute("data-scene-id", "scn_vault_entry");
  } finally {
    release();
    const current = await (await request.get(api, { headers: gm })).json();
    const removed = await request.delete(api, { headers: headers(), params: { expectedUpdatedAt: current.updatedAt } });
    expect(removed.ok(), await removed.text()).toBe(true);
  }
});

test("a GM keeps Prep across two owned campaigns and returns to Live as a player", async ({ page }) => {
  await prepareTableSeat(page, "player");
  const campaigns: Campaign[] = [];
  let release!: () => void;
  const readiness = new Promise<void>((resolve) => { release = resolve; });
  const headers = () => ({ "idempotency-key": randomUUID() });
  async function createOwnedCampaign(label: string) {
    const created = await page.request.post(tableApi + "/campaigns", {
      headers: headers(), data: { name: label + " " + randomUUID().slice(0, 8), starterContent: true },
    });
    await expect(created).toBeOK();
    const campaign = await created.json() as Campaign;
    campaigns.push(campaign);
    return campaign;
  }
  try {
    const first = await createOwnedCampaign("First");
    const second = await createOwnedCampaign("Second");
    await page.goto("/#/c/" + first.id + "/live");
    await expectCurrentCampaign(page, first.name);
    const prep = page.getByRole("button", { name: "Prep", exact: true });
    const agent = page.getByRole("button", { name: "AI Agent", exact: true });
    const switchTo = async (name: string) => {
      await page.locator("details.campaign-switcher > summary").click();
      await page.getByRole("navigation", { name: "Campaigns" }).getByRole("button", { name, exact: true }).click();
      await expectCurrentCampaign(page, name);
    };
    await prep.click();
    await agent.click();
    await expect(agent).toHaveAttribute("aria-expanded", "true");
    const prompt = page.getByLabel("AI Agent prompt", { exact: true });
    await expect(prompt).toBeFocused();
    await prompt.fill("Notes for the first campaign only");
    // Keep the floating panel loading while the GM opens the campaign list.
    await routeOnce(page, tableRoute(tableApi + "/campaigns/" + second.id + "/ai/policy"), async (route) => {
      await readiness;
      await route.continue();
    });
    await switchTo(second.name);
    await expect(prep).toHaveAttribute("aria-pressed", "true");
    await expect(agent).toHaveAttribute("aria-expanded", "true");
    await expect(prompt).toBeDisabled();
    await expect(prompt).toHaveValue("");
    await dismissCampaignList(page, async () => {
      release();
      await expect(prompt).toBeEnabled();
      await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    });
    await expect(agent).toHaveAttribute("aria-expanded", "true");
    await switchTo("The Ember Vault");
    await expect(page).toHaveURL(/#\/c\/camp_demo\/live\//);
    await expect(prep).toHaveCount(0);
    await expect(agent).toHaveCount(0);
    await expect(page.getByRole("complementary", { name: "AI Agent" })).toHaveCount(0);
    await page.goBack();
    await expectCurrentCampaign(page, second.name);
    await expect(prep).toHaveAttribute("aria-pressed", "true");
    await expect(agent).toHaveAttribute("aria-expanded", "false");

    const manage = page.getByRole("button", { name: "Manage", exact: true });
    await manage.click();
    await switchTo(first.name);
    await expect(manage).toHaveAttribute("aria-pressed", "true");
    await dismissCampaignList(page);
    await expect(manage).toHaveAttribute("aria-pressed", "true");
  } finally {
    release();
    for (const campaign of campaigns) {
      await expect(await page.request.delete(tableApi + "/campaigns/" + campaign.id, {
        headers: headers(), params: { expectedUpdatedAt: campaign.updatedAt },
      })).toBeOK();
    }
  }
});
