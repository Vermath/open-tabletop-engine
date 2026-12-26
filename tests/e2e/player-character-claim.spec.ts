import { expect, test } from "@playwright/test";
import { expectCurrentCampaign, tableApi, tableRoute, temporaryCampaign } from "./table-seats.js";

test("an invited player claims a GM-prepared character, reconnects to its token and rolls from its sheet", async ({ page, browser }) => {
  test.slow();
  const name = "Claimant " + Date.now();
  const email = `claim-${Date.now()}@example.test`;
  const table = "Claim " + crypto.randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, table, "dnd-5e-srd");
  const context = await browser.newContext();
  try {
    const create = async (url: string, data: object) => {
      const response = await page.request.post(url, { data, headers: { "idempotency-key": crypto.randomUUID() } });
      await expect(response).toBeOK();
      return response.json();
    };
    const { actor } = await create(campaign.url + "/systems/dnd-5e-srd/characters", { templateId: "fighter", name });
    const { actor: guide } = await create(campaign.url + "/systems/dnd-5e-srd/characters", {
      templateId: "fighter", name: "Ferry guide", ownerUserId: "usr_demo_gm",
    });
    const scenes = await page.request.get(campaign.url + "/scenes");
    await expect(scenes).toBeOK();
    const scene = (await scenes.json() as { id: string; active: boolean; updatedAt: string }[]).find(entry => entry.active)!;
    const created = await create(tableApi + "/scenes/" + scene.id + "/tokens", {
      name, actorId: actor.id, x: 80, y: 80, ownerUserIds: ["usr_demo_gm"], expectedUpdatedAt: scene.updatedAt,
    });
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, table);
    await page.getByRole("button", { name: "Manage", exact: true }).click();
    const manage = page.getByRole("region", { name: "Manage workspace panel" });
    await manage.getByRole("button", { name: /^People\b/ }).click();
    await manage.getByRole("button", { name: "Offer " + name, exact: true }).click();
    await expect(manage.getByRole("button", { name: "Withdraw " + name, exact: true })).toBeVisible();
    await manage.getByRole("textbox", { name: "Invite email", exact: true }).fill(email);
    await manage.getByRole("combobox", { name: "Invite role" }).selectOption("player");
    await manage.getByRole("button", { name: "Create invite link" }).click();
    const invite = await manage.locator('input[aria-label="Invite token"][readonly]').inputValue();

    const player = await context.newPage();
    const actorRoute = (id: string, endpoint = "sheet") => tableRoute(campaign.url + "/systems/dnd-5e-srd/actors/" + id + "/" + endpoint);
    const guideSheet = actorRoute(guide.id);
    const offeredSheet = actorRoute(actor.id);
    const readsActor = [guideSheet, offeredSheet, actorRoute(guide.id, "advancement"), actorRoute(actor.id, "advancement")];
    const privateReads: string[] = [];
    player.on("request", request => {
      if (request.method() === "GET" && readsActor.some(matches => matches(request.url()))) {
        privateReads.push(request.url());
      }
    });
    await player.goto("/join?invite=" + encodeURIComponent(invite));
    await player.getByRole("button", { name: "New account", exact: true }).click();
    await player.getByRole("textbox", { name: "Join email" }).fill(email);
    await player.getByRole("textbox", { name: "Display name" }).fill("Invited player");
    await player.getByLabel("Join password").fill("correct horse battery staple");
    const joining = player.waitForResponse(response => response.ok() &&
      new URL(response.url()).pathname.endsWith("/campaigns/" + campaign.id + "/snapshot"));
    await player.getByRole("button", { name: "Accept Invite" }).click();
    const snapshot = await joining;
    expect((await snapshot.json()).actors).toEqual(expect.arrayContaining(
      [guide, actor].map(row => expect.objectContaining({ id: row.id, redacted: true, data: {} }))
    ));
    const choice = player.getByRole("button", { name: "Claim " + name, exact: true });
    await expect(choice).toBeVisible();
    const offers = player.getByRole("region", { name: "Choose your character" });
    const toggle = offers.getByRole("button", { name: "Choose your character", exact: true });
    const tools = player.getByRole("group", { name: "Map tools", exact: true });
    await expect(tools).toBeVisible();
    await expect.poll(async () => {
      const [bar, panel] = await Promise.all([tools.boundingBox(), offers.boundingBox()]);
      return !!bar && !!panel && bar.x + bar.width <= panel.x;
    }).toBe(true);
    await choice.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(choice).toBeHidden();
    await toggle.press("Space");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(choice).toBeVisible();

    const expandLayers = player.getByRole("button", { name: "Expand layer panel" });
    const collapseLayers = player.getByRole("button", { name: "Collapse layer panel" });
    const zoomOut = player.getByRole("button", { name: "Zoom battle map out" });
    await expandLayers.click();
    await expect(offers).toBeVisible();
    await zoomOut.click({ trial: true });
    await collapseLayers.click();

    const desktop = player.viewportSize()!;
    const setTextSize = async (size: "largest" | "system") => {
      await player.getByRole("button", { name: "Account", exact: true }).press("Enter");
      await player.getByRole("combobox", { name: "Text size", exact: true }).selectOption(size);
      await player.getByRole("region", { name: "Manage workspace panel" })
        .getByRole("button", { name: "Close", exact: true }).press("Enter");
    };
    await player.setViewportSize({ width: 320, height: 740 });
    await setTextSize("largest");
    await expect(player.locator("html")).toHaveAttribute("data-text-size", "largest");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    const finder = player.getByRole("button", { name: "Find token", exact: true });
    await expect.poll(async () => {
      const [button, panel] = await Promise.all([finder.boundingBox(), offers.boundingBox()]);
      return !!button && !!panel && button.x + button.width <= panel.x;
    }).toBe(true);
    await finder.click({ trial: true });
    await expandLayers.click();
    await expect(offers).toBeHidden();
    await zoomOut.click({ trial: true });
    await player.locator(".map-layer-details > summary").press("Enter");
    const lastLayer = player.locator(".map-layer-stack").getByRole("checkbox").last();
    await lastLayer.focus();
    await expect(lastLayer).toBeInViewport({ ratio: 1 });
    await expect.poll(() => player.locator(".map-layer-content").evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    await expect.poll(async () => {
      const [scene, zoom, panel, bar] = await Promise.all([
        player.locator("#scene-workspace").boundingBox(), zoomOut.boundingBox(),
        player.locator(".map-layer-dock").boundingBox(), tools.boundingBox()
      ]);
      return !!scene && !!zoom && !!panel && !!bar && scene.y <= zoom.y && panel.y + panel.height <= bar.y;
    }).toBe(true);
    await collapseLayers.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(choice).toBeVisible();
    await setTextSize("system");
    await player.setViewportSize(desktop);

    // Both identities are public. Even the offered character is private until the claim succeeds.
    const party = player.getByRole("region", { name: "Party", exact: true });
    const inspector = player.locator("#workspace-inspector");
    for (const row of [guide, actor]) {
      await party.getByRole("button").filter({ hasText: row.name }).click();
      await expect(inspector.getByRole("heading", { name: row.name, exact: true })).toBeVisible();
      expect(privateReads).toEqual([]);
      await expect(inspector.getByRole("status", { name: "Private character sheet" })).toBeVisible();
      await expect(inspector).not.toContainText(/actor\.readPrivate|HP\s*\?\s*\/\s*\?/);
    }

    const sheet = player.waitForResponse(response => response.request().method() === "GET" && offeredSheet(response.url()));
    await choice.click();
    const token = player.locator(`button[data-token-id="${created.id}"]`);
    await expect(token).toHaveAttribute("aria-pressed", "true");
    await expect(player.getByRole("region", { name: "Choose your character" })).toHaveCount(0);
    const response = await sheet;
    expect(response.status(), await response.text()).toBe(200);
    await expect(inspector.getByRole("button", { name: /Roll Strength check/ })).toBeEnabled();
    await expect(inspector).not.toContainText(/actor\.readPrivate/);
    await player.reload();
    await expect(token).toHaveAttribute("aria-pressed", "true");
    const rollResponse = player.waitForResponse((response) => {
      const request = response.request();
      if (request.method() !== "POST" || !response.url().endsWith(`/actors/${actor.id}/roll`)) return false;
      const body = request.postDataJSON();
      return body.rollId === "ability-strength" && body.commit !== false && body.prepare !== true;
    });
    await player.getByRole("button", { name: /Roll Strength check/ }).click();
    const roll = await rollResponse;
    expect(roll.status(), await roll.text()).toBe(200);
    expect((await roll.json()).roll.total).toEqual(expect.any(Number));
    expect(privateReads.filter(guideSheet)).toEqual([]);
  } finally {
    await context.close();
    await campaign.remove();
  }
});
