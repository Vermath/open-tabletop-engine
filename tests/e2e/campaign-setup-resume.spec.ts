import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { expectCurrentCampaign, expectEmberTable, prepareTableSeat, tableApi, tableRoute, temporaryCampaign } from "./table-seats.js";
import { selectInspectorPanel } from "./inspector-navigation.js";

async function openDetails(details: Locator) {
  const summary = details.locator(":scope > summary");
  await expect(summary).toBeVisible();
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) await summary.click();
}

async function openManageCategory(page: Page, categoryName: string) {
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await expect(panel).toBeVisible();
  await panel.locator(".manage-category-button", { hasText: categoryName }).click();
  return panel;
}

async function openCampaignDraft(page: Page) {
  const panel = await openManageCategory(page, "Campaign");
  await openDetails(panel.locator("details.create-drawer").filter({ hasText: "New campaign" }).first());
  return panel;
}

test("a browser that blocks storage can still set up a campaign and take temporary player notes", async ({ page }) => {
  test.setTimeout(120_000);
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(window, name, { configurable: true, get() { throw new DOMException("Blocked by browser", "SecurityError"); } });
    }
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo" }).click();
  await expectEmberTable(page);
  const panel = await openCampaignDraft(page);
  await panel.getByRole("textbox", { name: "Campaign name", exact: true }).fill("A temporary setup");
  await expect(panel.getByText(/could not save the setup draft/)).toBeVisible();
  await panel.getByRole("button", { name: "Next: Scene & map" }).click();
  await expect(panel.getByRole("heading", { name: "Prepare the first scene" })).toBeVisible();
  await page.getByRole("combobox", { name: "Session user" }).selectOption("usr_demo_player");
  await expect(page.getByRole("combobox", { name: "Session user" })).toHaveValue("usr_demo_player");
  await page.getByRole("button", { name: "Live Table", exact: true }).click();
  await selectInspectorPanel(page, "Journal");
  await page.getByRole("button", { name: "My notes", exact: true }).click();
  const notes = page.getByRole("dialog", { name: "My notes" });
  await expect(notes.getByText(/You can still take temporary notes/)).toBeVisible();
  const input = notes.getByRole("textbox", { name: "Personal note", exact: true });
  await input.fill("Keep an eye on the old bridge");
  await input.press("Control+Enter");
  await expect(notes.getByRole("list", { name: "Personal notes" })).toContainText("Keep an eye on the old bridge");
  expect(failures).toEqual([]);
});

test("a second tab cannot silently replace or discard another GM setup draft", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo" }).click();
  await expectEmberTable(page);
  const first = await openCampaignDraft(page);
  const second = await context.newPage();
  await second.goto("/");
  await expectEmberTable(second);
  const late = await openCampaignDraft(second);
  const name = (panel: Locator) => panel.getByRole("textbox", { name: "Campaign name", exact: true });
  await name(first).fill("First GM draft");
  await expect.poll(() => page.evaluate(() => Object.values(localStorage).some((value) => value.includes("First GM draft")))).toBe(true);
  await name(late).fill("Second GM draft");
  await expect(late.getByText(/changed in another tab/)).toBeVisible();
  await late.getByRole("button", { name: "Start fresh", exact: true }).click();
  await expect(name(late)).toHaveValue("Second GM draft");
  await second.reload();
  await expectEmberTable(second);
  await expect(name(await openCampaignDraft(second))).toHaveValue("First GM draft");
});

test("campaign setup survives reload and sign-out without crossing users", async ({ page }) => {
  // Includes three logins and a cold load of each campaign and account panel.
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo" }).click();
  await expectEmberTable(page);

  let panel = await openCampaignDraft(page);
  await panel.getByRole("textbox", { name: "Campaign name", exact: true }).fill("T12 Resumable Campaign");
  await panel.getByRole("textbox", { name: "Campaign description", exact: true }).fill("Safe partial setup input");
  await panel.getByRole("button", { name: "Next: Scene & map" }).click();
  await panel.getByRole("checkbox", { name: "Include starter content" }).uncheck();
  await panel.getByRole("textbox", { name: "Setup initial scene name" }).fill("Twelve Bells Opening");
  await expect.poll(() => page.evaluate(() => Object.values(localStorage).some((value) => value.includes("T12 Resumable Campaign")))).toBe(true);

  await page.reload();
  panel = await openCampaignDraft(page);
  await expect(panel.getByRole("heading", { name: "Prepare the first scene" })).toBeVisible();
  await expect(panel.getByRole("textbox", { name: "Setup initial scene name" })).toHaveValue("Twelve Bells Opening");
  await expect(panel.getByText("Resumed the setup draft saved in this browser.")).toBeVisible();

  await panel.locator(".manage-category-button", { hasText: "Account" }).click();
  await panel.getByRole("button", { name: "Logout", exact: true }).click();
  await page.getByRole("button", { name: "Explore demo" }).click();
  await page.getByRole("combobox", { name: "Session user" }).selectOption("usr_demo_player");
  await expect(page.getByRole("combobox", { name: "Session user" })).toHaveValue("usr_demo_player");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  panel = page.getByRole("region", { name: "Manage workspace panel" });
  await expect(panel.getByRole("heading", { name: /Next: Your character|Next: Join the table/ })).toBeVisible();
  await expect(panel.getByRole("button", { name: /Your character/ })).toBeVisible();
  await expect(panel.getByRole("button", { name: /Invite players/ })).toHaveCount(0);
  await expect(panel.getByText("Resumed the setup draft saved in this browser.")).toHaveCount(0);

  await panel.getByRole("button", { name: "Logout", exact: true }).click();
  await page.getByRole("button", { name: "Explore demo" }).click();
  panel = await openCampaignDraft(page);
  await expect(panel.getByRole("textbox", { name: "Setup initial scene name" })).toHaveValue("Twelve Bells Opening");
  await panel.getByRole("button", { name: "Next: Invitation" }).click();
  await panel.getByRole("button", { name: "Skip for now" }).click();
  await expect(panel.getByRole("heading", { name: "Review and create" })).toBeVisible();
  await panel.getByRole("button", { name: "Create Campaign Setup" }).click();

  await expect(page.getByLabel("Current campaign", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText("T12 Resumable Campaign");
  await expect(page.getByRole("status").filter({ hasText: "T12 Resumable Campaign created with Twelve Bells Opening; opened session prep" })).toBeVisible();
  panel = await openManageCategory(page, "Campaign");
  await expect(panel.getByRole("heading", { name: /Next:/ }).first()).toBeVisible();
  await panel.getByRole("button", { name: /Start play/ }).click();
  await expect(page.getByRole("button", { name: "Live Table", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(() => Object.values(localStorage).some((value) => value.includes("T12 Resumable Campaign")))).toBe(false);
});

test("a GM can navigate setup on a phone, compare the adventure and return to custom settings", async ({ page }, info) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo" }).click();
  await expectEmberTable(page);
  const form = (await openCampaignDraft(page)).locator("form.campaign-setup-steps");
  const name = form.getByLabel("Campaign name", { exact: true });
  await name.fill("At the crossroads");
  await form.getByLabel("Starting adventure").selectOption("ember-vault");
  await expect(name).toHaveValue("At the crossroads");
  await expect(form.getByLabel("Campaign rules system")).toBeDisabled();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(form.getByLabel("Starting adventure")).toHaveValue("ember-vault");
    await form.getByLabel("Starting adventure").scrollIntoViewIfNeeded();
    expect(await form.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  }
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("campaign-setup-phone.png") });
  await form.getByLabel("Starting adventure").selectOption("blank");
  await form.getByRole("button", { name: "Next: Scene & map" }).press("Enter");
  await expect(form.getByRole("heading", { name: "Prepare the first scene" })).toBeFocused();
  const starter = form.getByRole("checkbox", { name: "Include starter content" });
  await starter.uncheck();
  await form.getByLabel("Setup initial scene name").fill("Hidden Cave");
  await form.getByText("Advanced scene and onboarding settings", { exact: true }).click();
  await form.getByLabel("Setup scene width").fill("1800");
  await starter.check();
  await form.getByRole("button", { name: "Next: Invitation" }).press("Enter");
  await expect(form.getByRole("heading", { name: "Invite the table" })).toBeFocused();
  await form.getByRole("checkbox", { name: "Create starter invite" }).check();
  await form.getByLabel("Setup default player permission preset").selectOption("gm");
  await expect(form.getByRole("status")).toContainText("Anyone signed in with this link can accept the GM invite.");
  await form.getByRole("button", { name: "Skip for now" }).press("Enter");
  await expect(form.getByRole("heading", { name: "Review and create" })).toBeFocused();
  const impact = form.getByLabel("Campaign setup impact");
  await expect(impact).toContainText("First Session - 1200x800 - grid 50");
  await expect(impact).toContainText("No starter invite");
  await expect(impact).not.toContainText("Hidden Cave");
  expect(await form.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await form.getByRole("button", { name: "2. Scene & map" }).press("Enter");
  await starter.uncheck();
  await expect(form.getByLabel("Setup initial scene name")).toHaveValue("Hidden Cave");
});

test("a new GM can replay a lost Ember Vault creation response and open the playable board", async ({ page }, info) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByRole("group", { name: "Account mode" }).getByRole("button", { name: "New account" }).click();
  await page.getByLabel("Register email").fill(`ember-${Date.now()}@example.test`);
  await page.getByLabel("Register display name").fill("Starter GM");
  await page.getByLabel("Register password").fill("ember-starter-test");
  await page.locator("form").getByRole("button", { name: "Register" }).click();

  const panel = await openCampaignDraft(page);
  await panel.getByLabel("Campaign name", { exact: true }).fill("My Ember Vault");
  await expect(panel.getByLabel("Starting adventure")).toHaveValue("blank");
  await panel.getByLabel("Starting adventure").selectOption("ember-vault");
  await expect.poll(() => panel.getByLabel("Campaign setup steps").getByRole("button")
    .evaluateAll((buttons) => new Set(buttons.map((button) => button.getBoundingClientRect().top)).size)).toBe(1);
  const campaign = await panel.getByLabel("Campaign name", { exact: true }).boundingBox();
  const adventure = await panel.getByLabel("Starting adventure").boundingBox();
  expect(adventure!.x).toBeGreaterThan(campaign!.x + campaign!.width);
  await expect(panel.getByRole("button", { name: "Next: Scene & map" })).toBeInViewport({ ratio: 1 });
  const importer = panel.getByRole("region", { name: "Archive import wizard" });
  await expect(importer.getByRole("button", { name: "Choose a file" })).toBeInViewport({ ratio: 1 });
  await expect.poll(() => panel.locator(".manage-category-content").evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("campaign-setup-first.png") });
  await panel.getByRole("button", { name: "Next: Scene & map" }).click();
  await expect(panel.getByText(/Vault Entry includes a calibrated map/)).toBeVisible();
  await panel.getByRole("button", { name: "Next: Invitation" }).click();
  await panel.getByRole("button", { name: "Skip for now" }).click();
  await expect(panel.getByLabel("Campaign setup impact")).toContainText("The Ember Key");

  let committedId: string | undefined;
  await page.route("**/api/v1/campaigns", async (route) => {
    if (route.request().method() !== "POST" || committedId) return route.continue();
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    committedId = (await response.json()).id;
    await route.abort("connectionreset");
  });
  const submit = panel.getByRole("button", { name: "Create Campaign Setup" });
  await submit.click();
  await expect.poll(() => committedId).toBeTruthy();
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText("My Ember Vault");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("otte:selectedCampaignId"))).toBe(committedId);
  await expect(page.getByRole("button", { name: "Live Table", exact: true })).toHaveAttribute("aria-pressed", "true");
  const board = page.getByRole("group", { name: "Vault Entry interactive battle map", exact: true });
  await expect(board.locator(".token-image")).toHaveCount(5);
  await expect.poll(() => board.locator(".scene-map, .token-image").evaluateAll((images: HTMLImageElement[]) =>
    images.filter((image) => image.complete && image.naturalWidth > 0).length
  )).toBe(6);

  await page.getByRole("button", { name: "Open command palette" }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByLabel("Command palette search").fill("Open Encounter Builder");
  await palette.getByRole("option", { name: /Open Encounter Builder/ }).click();
  const builder = page.getByRole("dialog", { name: "Encounter builder" });
  await builder.getByRole("button", { name: /The Vault Watch/ }).click();
  await builder.getByRole("button", { name: "Place & review combat" }).click();
  const review = page.getByRole("dialog", { name: /^Review Vault Entry/ });
  await review.getByRole("spinbutton", { name: "Valen Ash initiative" }).fill("15");
  await review.getByRole("spinbutton", { name: "Mira Vale initiative" }).fill("18");
  await review.getByRole("checkbox", { name: /Server-roll initiative/ }).check();
  const started = page.waitForResponse((response) => response.request().method() === "POST"
    && new URL(response.url()).pathname === `/api/v1/campaigns/${committedId}/combats/start`);
  await review.getByRole("button", { name: "Start combat (5)" }).click();
  expect((await started).ok()).toBe(true);
  await expect(review).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole("status").filter({ hasText: "Combat started with 5 confirmed combatants" })).toBeVisible({ timeout: 15_000 });
  for (const name of ["Valen Ash", "Mira Vale", "Cinder Sentry", "Ember Scout", "Ash Elemental"]) {
    await expect(page.getByRole("button", { name: new RegExp(`^${name}, initiative`) })).toBeVisible();
  }
  await expect(board.locator(".token-image")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Live Table", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("tab", { name: "Combat", exact: true })).toHaveAttribute("aria-selected", "true");
  const order = page.getByRole("list", { name: "Initiative order" });
  const faces = order.locator(".party-avatar img");
  await expect(faces).toHaveCount(5);
  await faces.last().scrollIntoViewIfNeeded();
  await expect.poll(() => faces.evaluateAll((images: HTMLImageElement[]) => images.every((image) => image.complete && image.naturalWidth > 0))).toBe(true);
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("initiative-portraits.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  const show = page.getByRole("button", { name: "Show inspector", exact: true });
  if (await show.isVisible()) await show.click();
  await expect(order).toBeVisible();
  await expect.poll(() => order.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.emulateMedia({ forcedColors: "active" });
  await expect(order.locator(".combatant-hp").first()).toHaveCSS("outline-style", "solid");
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("initiative-contrast-phone.png") });
});

test("a campaign GM without workspace admin access recovers a lost starter invite and replaces it", async ({ page: host, browser }) => {
  test.setTimeout(90_000);
  const suffix = crypto.randomUUID().slice(0, 8);
  const source = await temporaryCampaign(host, "GM seat " + suffix, "dnd-5e-srd");
  const page = await browser.newPage();
  const headers = () => ({ "idempotency-key": crypto.randomUUID() });
  const name = "GM setup " + suffix;
  const email = "invite-" + suffix + "@example.test";
  let campaignUrl = "";
  try {
    await prepareTableSeat(page, "player");
    const seat = await host.request.post(source.url + "/invites", {
      data: { email: "player@example.test", role: "gm" }, headers: headers(),
    });
    await expect(seat).toBeOK();
    const { token, invite } = await seat.json();
    const joined = await page.request.post(tableApi + "/invites/accept", {
      data: { token, expectedUpdatedAt: invite.updatedAt }, headers: headers(),
    });
    await expect(joined).toBeOK();
    expect(await joined.json()).toMatchObject({ membership: { role: "gm" }, serverAdmin: false });
    const workspaceReads: string[] = [];
    const workspaceInvites = tableRoute(tableApi + "/organization/invites");
    page.on("request", request => {
      if (workspaceInvites(request.url())) workspaceReads.push(request.method());
    });
    await page.goto(source.live);
    await expectCurrentCampaign(page, "GM seat " + suffix);
    const panel = await openCampaignDraft(page);
    const setup = panel.locator("form.campaign-setup-steps");
    await setup.getByLabel("Campaign name", { exact: true }).fill(name);
    await setup.getByRole("button", { name: "Next: Scene & map" }).click();
    await setup.getByRole("button", { name: "Next: Invitation" }).click();
    await setup.getByLabel("Create starter invite").check();
    await setup.getByLabel("Setup invite email").fill(email);
    await setup.getByRole("button", { name: "Next: Review" }).click();

    // The host saved the invitation. Only its one-time link failed to reach the GM.
    let attempts = 0;
    await page.route("**/api/v1/campaigns/*/invites", async route => {
      if (route.request().method() !== "POST" || ++attempts !== 1) return route.continue();
      const saved = await route.fetch();
      await expect(saved).toBeOK();
      await route.fulfill({ status: 503, json: { error: "Lost invite response" } });
    });
    const campaigns = tableRoute(tableApi + "/campaigns");
    const created = page.waitForResponse(response => campaigns(response.url()) && response.request().method() === "POST");
    await setup.getByRole("button", { name: "Create Campaign Setup" }).click();
    campaignUrl = tableApi + "/campaigns/" + (await (await created).json()).id;
    await setup.getByRole("button", { name: "Retry Campaign Setup" }).click();
    await expectCurrentCampaign(page, name);
    const roster = panel.getByRole("region", { name: "Campaign invite roster" });
    await expect(roster).toContainText(email);
    await expect(roster).toContainText("pending");
    const link = panel.getByRole("textbox", { name: "Invite link" });
    await expect(link).toHaveCount(0);
    expect(attempts).toBe(1);
    await roster.getByRole("button", { name: "Revoke invite" }).click();
    await expect(roster).toContainText("revoked");
    await panel.getByRole("textbox", { name: "Invite email", exact: true }).fill(email);
    const submit = panel.getByRole("button", { name: "Create invite link" });
    // A second submit in the same event turn must not issue a second link.
    await submit.evaluate((element: HTMLButtonElement) => {
      element.form!.requestSubmit();
      element.form!.requestSubmit();
    });
    await expect(link).toHaveValue(/\/join\?invite=oti_/);
    await expect(roster).toContainText("pending");
    expect(attempts).toBe(2);

    const listed = await page.request.get(campaignUrl + "/invites");
    await expect(listed).toBeOK();
    expect(await listed.json()).toMatchObject([{ email, status: "revoked" }, { email, status: "pending" }]);
    expect(await listed.text()).not.toMatch(/"token(Hash)?"|oti_/);
    const original = await link.inputValue();
    await panel.getByRole("textbox", { name: "Invite email", exact: true }).fill("");
    await submit.click();
    await expect(link).not.toHaveValue(original);
    await expect(roster).toContainText("Open invite");
    const latest = await link.inputValue();
    const previous = roster.locator(".tool-call-row").filter({ hasText: email }).filter({ hasText: "pending" });
    await previous.getByRole("button", { name: "Revoke invite" }).click();
    await expect(roster.locator(".tool-call-row").filter({ hasText: "revoked" })).toHaveCount(2);
    await expect(link).toHaveValue(latest);
    await panel.locator(".manage-category-button", { hasText: "Campaign" }).click();
    await expect(panel.locator(".first-session-setup")).toContainText("An invitation is waiting to be accepted.");
    expect(workspaceReads).toEqual([]);
    expect(attempts).toBe(3);
  } finally {
    try {
      if (campaignUrl) {
        const current = await page.request.get(campaignUrl);
        await expect(current).toBeOK();
        await expect(await page.request.delete(campaignUrl, {
          headers: headers(), params: { expectedUpdatedAt: (await current.json()).updatedAt },
        })).toBeOK();
      }
    } finally {
      await page.close();
      await source.remove();
    }
  }
});
