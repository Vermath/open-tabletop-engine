import { expectEmberTable, prepareTableSeat, tableSeat, temporaryCampaign } from "./table-seats.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";

async function afterLayout(page: Page) {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

async function expectUnclippedLabels(controls: Locator) {
  const clipped = await controls.evaluateAll((elements) => elements.flatMap((element) => {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return [];
    const label = element.getAttribute("aria-label") ?? element.textContent?.trim();
    if (element.scrollWidth > element.clientWidth + 1) return [{ label, reason: "horizontal overflow" }];
    const textNodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (textNodes.nextNode()) {
      const text = textNodes.currentNode;
      if (!text.textContent?.trim() || !text.parentElement) continue;
      const style = getComputedStyle(text.parentElement);
      if (style.display === "none" || style.visibility === "hidden" || Number.parseFloat(style.fontSize) === 0) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const textBox of range.getClientRects()) {
        if (textBox.width && (textBox.left < box.left - 1 || textBox.right > box.right + 1 || textBox.top < box.top - 1 || textBox.bottom > box.bottom + 1)) {
          return [{ label, reason: "text outside button" }];
        }
      }
    }
    return [];
  }));
  expect(clipped).toEqual([]);
}

for (const viewport of [
  { width: 320, height: 740 },
  { width: 390, height: 844 },
  { width: 820, height: 1180 },
  { width: 1024, height: 768 },
  { width: 1280, height: 900 },
]) {
  test(`navigation labels fit and remain reachable at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    await page.getByRole("button", { name: "Explore demo", exact: true }).click();
    await expectEmberTable(page);
    const tabs = page.getByRole("tablist", { name: "Inspector panels" });
    await expect(tabs.getByRole("tab", { name: "Actors" })).toBeVisible();
    const more = page.getByRole("button", { name: "More inspector panels" });
    // The portrait tablet's inspector spans the entire workspace.
    if (viewport.width === 820) {
      await expect(tabs.getByRole("tab")).toHaveCount(7);
      await expect(more).toHaveCount(0);
    } else await expect(more).toBeVisible();
    await expect.poll(() => tabs.getByRole("tab").evaluateAll((items) => new Set(items.map((item) => item.getBoundingClientRect().top)).size)).toBe(1);
    await expectUnclippedLabels(tabs.getByRole("tab"));
    expect(await tabs.evaluate((list) => list.scrollWidth <= list.clientWidth + 1)).toBe(true);
    if (viewport.width <= 1040) {
      const railControls = page.locator(".workspace-mode-switcher button:visible, .rail-tools-toggle, .rail > .rail-utility");
      await expect(railControls).toHaveCount(6);
      await expectUnclippedLabels(railControls);
      await expect.poll(() => railControls.evaluateAll(controls => {
        const tops = controls.map(button => button.getBoundingClientRect().top);
        return Math.max(...tops) - Math.min(...tops);
      })).toBeLessThan(1);
      const unreachable = await railControls.evaluateAll((controls) => controls.flatMap((control) => {
        const box = control.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return box.width < 44 || box.height < 44 || box.left < 0 || box.right > innerWidth || !hit || !control.contains(hit)
          ? [control.getAttribute("aria-label")]
          : [];
      }));
      expect(unreachable).toEqual([]);
      const tools = page.getByRole("button", { name: "Tools", exact: true });
      await tools.click();
      const cast = page.getByRole("button", { name: "Table display", exact: true });
      await expect(cast).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("button", { name: "AI Agent", exact: true })).toBeInViewport({ ratio: 1 });
      await cast.press("Escape");
      await expect(tools).toBeFocused();
      await expect(cast).toBeHidden();
    }
    await tabs.getByRole("tab", { name: "Actors", exact: true }).focus();
    await page.keyboard.press("End");
    const combat = tabs.getByRole("tab", { name: "Combat", exact: true });
    await expect(combat).toBeFocused();
    await expect(combat).toHaveAttribute("aria-selected", "true");
    await combat.press("Home");
    await expect(tabs.getByRole("tab", { name: "Actors", exact: true })).toBeFocused();
    await selectInspectorPanel(page, "Chat");
    await expect(page.getByRole("textbox", { name: "Chat message", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("Spanish adventure navigation fits at 130% text on either side of the tablet breakpoints", async ({ page }) => {
  await page.setViewportSize({ width: 641, height: 360 });
  await page.addInitScript(() => { localStorage.setItem("otte.locale", "es"); });
  await page.goto("/");
  await page.getByRole("button", { name: "Jugar la aventura", exact: true }).click();
  const tools = page.locator(".rail-tools-toggle");
  await expect(tools).toHaveAccessibleName("Herramientas");
  await expect(tools).toBeVisible();
  await page.evaluate(async () => {
    document.documentElement.dataset.textSize = "largest";
    await document.fonts.ready;
  });
  const controls = page.locator(".workspace-mode-switcher button:visible, .rail-tools-toggle, .rail > .rail-utility, .rail > .demo-mode-banner button");
  for (const width of [320, 620, 621, 641, 768, 844, 900, 901, 1040]) {
    await page.setViewportSize({ width, height: width < 520 ? 568 : 360 });
    await afterLayout(page);
    await expect(controls).toHaveCount(7);
    if (width > 620) await expect(tools.locator("span")).toBeVisible();
    await expectUnclippedLabels(controls);
    expect(await controls.evaluateAll(buttons => buttons.every(button => {
      const rect = button.getBoundingClientRect();
      return rect.width >= 44 && rect.height >= 44 &&
        button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    })), `Each control is reachable at ${width}px`).toBe(true);
  }
});

test("desktop board actions and the camera dock stay separately clickable beside the inspector", async ({ page }, info) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo", exact: true }).click();
  await expectEmberTable(page);
  await expect(page.locator(".scene-canvas-tools .movement-launch")).toBeVisible();
  await expect(page.getByRole("button", { name: "Scene weather and motion", exact: true })).toBeVisible();
  const tools = page.locator(".scene-canvas-tools > button:visible, .map-layer-dock[data-collapsed] button:visible");
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1251, height: 768 },
    { width: 1280, height: 600 },
    { width: 1366, height: 810 },
    { width: 1536, height: 864 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => tools.evaluateAll((buttons) => buttons.flatMap((button) => {
      const bounds = button.getBoundingClientRect();
      const hit = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      return button.contains(hit) ? [] : [button.getAttribute("aria-label")];
    })), { message: `Board controls at ${viewport.width}px` }).toEqual([]);
    if (process.env.OTTE_E2E_EVIDENCE === "true" && viewport.width === 1280) {
      await page.screenshot({ path: info.outputPath("board-actions-desktop.png"), animations: "disabled" });
    }
  }
});

test("the inspector menu toggles closed and Escape preserves the active canvas tool", async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.defineProperty(HTMLElement.prototype, "showPopover", { value: undefined });
    Reflect.defineProperty(HTMLElement.prototype, "hidePopover", { value: undefined });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo", exact: true }).click();
  const more = page.getByRole("button", { name: "More inspector panels" });
  const menu = page.getByRole("menu", { name: "More inspector panels" });
  const ruler = page.getByRole("button", { name: "Ruler", exact: true });
  await ruler.click();
  await more.click();
  await expect(menu).toBeVisible();
  await more.click();
  await expect(menu).toBeHidden();
  await more.click();
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("v");
  await page.keyboard.press("f");
  await expect(ruler).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".shell")).not.toHaveAttribute("data-table-focus", "true");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(more).toBeFocused();
  await expect(ruler).toHaveAttribute("aria-pressed", "true");
});

test("desktop Prep content keeps measured inspector tabs in one row", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo", exact: true }).click();
  await page.getByRole("button", { name: "Prep", exact: true }).click();
  await selectInspectorPanel(page, "Sessions");
  await expect(page.getByRole("region", { name: "Session Desk" })).toBeVisible();
  await page.getByRole("button", { name: "Show scene", exact: true }).click();
  await expect(page.locator(".table-grid")).toHaveAttribute("data-content-workspace", "true");
  await expect(page.locator(".table-grid")).toHaveAttribute("data-scene-preview", "true");

  const tabs = page.getByRole("tablist", { name: "Inspector panels" });
  const more = page.getByRole("button", { name: "More inspector panels" });
  await expect(more).toBeVisible();
  await expect(tabs).toHaveCSS("flex-wrap", "nowrap");
  await expect(tabs).toHaveCSS("padding-inline-start", "0px");
  await expect.poll(() => tabs.evaluate((list) => {
    const row = list.parentElement!;
    const tabButtons = Array.from(list.querySelectorAll<HTMLElement>("[role='tab']"));
    const moreButton = row.querySelector<HTMLElement>("[aria-label='More inspector panels']")!;
    const measurements = [moreButton, ...tabButtons].map((button) => {
      const id = button === moreButton ? "more" : button.id.replace("inspector-tab-", "");
      const probe = row.querySelector<HTMLElement>(`[data-measure="${id}"]`)!;
      return Math.abs(button.getBoundingClientRect().width - probe.getBoundingClientRect().width);
    });
    return {
      fits: list.scrollWidth <= list.clientWidth + 1,
      rows: new Set(tabButtons.map((button) => button.getBoundingClientRect().top)).size,
      mismatchedWidths: measurements.filter((difference) => difference > 1),
    };
  })).toEqual({ fits: true, rows: 1, mismatchedWidths: [] });

  // A hidden inspector must not reserve a column or row in the scene preview.
  const scene = page.locator("#scene-workspace");
  await page.getByRole("button", { name: "Enter map focus mode" }).press("Enter");
  await expect(tabs).toBeHidden();
  for (const viewport of [{ width: 1280, height: 900 }, { width: 820, height: 1180 }]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => scene.evaluate(node => {
      const grid = node.parentElement!.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      return Math.abs(grid.width - box.width) <= 1 && Math.abs(grid.height - box.height) <= 1;
    })).toBe(true);
  }
  await page.getByRole("button", { name: "Exit map focus mode" }).press("Escape");
  await expect(tabs).toBeVisible();
  await expect(scene).toBeVisible();
  await expect(page.locator(".table-grid")).toHaveAttribute("data-scene-preview", "true");
});

test("chat replies and edits open directly from the message", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo", exact: true }).click();
  await selectInspectorPanel(page, "Chat");
  const text = "Direct chat actions " + randomUUID();
  await page.getByRole("textbox", { name: "Chat message", exact: true }).fill(text);
  await page.getByRole("button", { name: "Send chat command", exact: true }).click();
  const message = page.getByLabel("Chat messages", { exact: true }).locator("article").filter({ hasText: text });
  await message.getByRole("button", { name: /^Reply to message/ }).click();
  const draft = page.getByRole("status", { name: "Chat reply target" });
  await expect(draft).toContainText(text);
  await draft.getByRole("button", { name: "Clear", exact: true }).click();
  await message.getByRole("button", { name: /^Edit message/ }).click();
  await expect(message.getByRole("form", { name: "Edit chat message" })).toBeVisible();
});

test("long connection errors wrap on a phone and can be retried", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.route("**/api/v1/health", (route) => route.fulfill({
    status: 502,
    contentType: "application/json",
    body: JSON.stringify({ message: `API source fingerprint mismatch: sha256:${"a".repeat(64)}. Restart the API from this checkout.` }),
  }));
  const incompatibleHealth = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/health" && response.status() === 502);
  await page.goto("/");
  await incompatibleHealth;
  await expect(page.getByRole("heading", { name: "API connection required" })).toBeVisible();
  const retry = page.getByRole("button", { name: "Retry campaign load" });
  await retry.scrollIntoViewIfNeeded();
  await expectUnclippedLabels(retry);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.unroute("**/api/v1/health");
  await retry.click();
  await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
});

test.describe("compact table labels", () => {
  test.use({ hasTouch: true, viewport: { width: 879, height: 552 } });

  test("a draft with a long title and a catch-up bookmark keeps its status and tools readable", async ({ page }) => {
    test.slow();
    const campaign = await temporaryCampaign(page, "The Silver Queen " + randomUUID().slice(0, 8), "dnd-5e-srd");
    const title = "Flooded Crypt of the Silver Queen";
    let disconnect!: () => Promise<void>;
    let offline = false;
    try {
      await page.routeWebSocket(/\/api\/v1\/realtime\?/, socket => {
        if (offline) return socket.close({ code: 4000 });
        socket.connectToServer();
        disconnect = () => {
          offline = true;
          return socket.close({ code: 4000 });
        };
      });
      const current = await page.request.get(campaign.url);
      await expect(current).toBeOK();
      const created = await page.request.post(campaign.url + "/scenes", {
        headers: { "idempotency-key": randomUUID() },
        data: { name: title, folder: "ai/encounters", active: false, width: 900, height: 600, gridSize: 50,
          expectedUpdatedAt: (await current.json()).updatedAt },
      });
      await expect(created).toBeOK();
      await page.goto(campaign.live + "/" + (await created.json()).id);
      const tools = page.getByRole("button", { name: "Table tools", exact: true });
      await tools.tap();
      const dialog = page.getByRole("dialog", { name: "Table tools" });
      const review = dialog.getByRole("region", { name: "Catch up" });
      if (!await review.isVisible()) await dialog.getByRole("button", { name: "Catch up", exact: true }).tap();
      await review.getByRole("button", { name: "Step away" }).tap();
      await expect(review).toContainText("Bookmark set");
      await page.keyboard.press("Escape");

      const heading = page.locator(".workspace-heading");
      const draft = heading.locator(".scene-visibility-badge.draft");
      const pulse = heading.locator(".session-pulse");
      await expect(pulse).toHaveAttribute("data-connection-state", "connected");
      await expect(draft.getByText("Draft preview", { exact: true })).toBeVisible();
      await expect(tools.getByText("Catch up")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      for (const size of ["system", "largest"]) {
        await page.evaluate(value => { document.documentElement.dataset.textSize = value; }, size);
        for (const [width, height] of [[879, 552], [390, 844], [320, 568], [568, 320], [1024, 768], [1280, 800]] as const) {
          await page.setViewportSize({ width, height });
          await afterLayout(page);
          const show = page.getByRole("button", { name: "Show scene", exact: true });
          if (await show.isVisible()) await show.tap();
          await expect(draft).toBeInViewport({ ratio: 1 });
          await expect(page.getByRole("button", { name: "Manage shops", exact: true })).toBeInViewport({ ratio: 1 });
          await expect(tools).toBeInViewport({ ratio: 1 });
          await expectUnclippedLabels(draft.or(tools).or(pulse));
          const overlap = await page.locator(".topbar").evaluate(bar => {
            const boxes = Array.from(bar.querySelectorAll(".scene-visibility-badge, .session-pulse, .scene-tab.active, .shop-launcher, .table-tools-launcher"),
              element => element.getBoundingClientRect());
            return boxes.some((a, index) => boxes.slice(index + 1).some(b =>
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1));
          });
          expect(overlap, `Table labels at ${width} × ${height} with ${size} text`).toBe(false);
          await expect(draft).toHaveAccessibleName("Draft preview");
          const selected = page.locator(".scene-tabs .scene-tab.active");
          await expect(selected).toBeInViewport({ ratio: 1 });
          await expect(selected.locator(".scene-tab-thumb")).toBeInViewport({ ratio: 1 });
          await expect(page.locator(".scene-tabs .workspace-link")).toBeInViewport({ ratio: 1 });
        }
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await heading.getByRole("button", { name: "Table details for " + title }).tap();
      const details = heading.locator(".table-heading-details");
      await expect(details.getByText(title, { exact: true })).toBeVisible();
      await expect(details.getByText("Draft preview", { exact: true })).toBeVisible();
      await page.keyboard.press("Escape");

      await disconnect();
      await expect(pulse).toHaveAttribute("data-connection-state", "reconnecting");
      for (const [width, height] of [[390, 844], [568, 320]] as const) {
        await page.setViewportSize({ width, height });
        await afterLayout(page);
        await expect(pulse.getByText("Reconnecting", { exact: true })).toBeVisible();
        await expectUnclippedLabels(draft.or(pulse));
        expect(await pulse.evaluate(node => node.clientHeight / parseFloat(getComputedStyle(node).lineHeight))).toBeLessThan(1.1);
      }
    } finally {
      await campaign.remove();
    }
  });

  test("empty chat keeps the full prompt and its action above the composer with dice open", async ({ page }) => {
    const campaign = await temporaryCampaign(page, "Empty chat " + randomUUID().slice(0, 8), "dnd-5e-srd");
    try {
      await page.goto(campaign.live);
      await selectInspectorPanel(page, "Chat");
      await page.setViewportSize({ width: 375, height: 667 });
      await afterLayout(page);
      const inspector = page.getByRole("button", { name: "Show inspector", exact: true });
      if (await inspector.isVisible()) await inspector.tap();
      const showDice = page.getByRole("button", { name: "Show dice", exact: true });
      if (await showDice.isVisible()) await showDice.tap();
      await expect(page.getByRole("form", { name: "Dice roller" })).toBeVisible();
      const stream = page.getByRole("region", { name: "Chat messages" });
      const write = stream.getByRole("button", { name: "Write a message" });
      for (const size of ["system", "largest"]) {
        await page.evaluate(value => { document.documentElement.dataset.textSize = value; }, size);
        await afterLayout(page);
        await expect(stream.getByText("No messages yet.")).toBeInViewport({ ratio: 0.99 });
        await expect(write).toBeInViewport({ ratio: 0.99 });
        await expectUnclippedLabels(write);
      }
      await write.tap();
      await expect(page.getByRole("textbox", { name: "Chat message" })).toBeFocused();
    } finally {
      await campaign.remove();
    }
  });

  test("Manage section statuses stay inside their buttons in landscape", async ({ page }) => {
    await tableSeat(page, "gm");
    await page.getByRole("button", { name: "Manage", exact: true }).tap();
    const buttons = page.locator(".manage-category-button");
    await expect(buttons.first()).toBeVisible();
    await page.evaluate(async () => {
      document.documentElement.dataset.textSize = "largest";
      await document.fonts.ready;
    });
    for (const [width, height] of [[568, 320], [844, 390], [915, 412]] as const) {
      await page.setViewportSize({ width, height });
      await afterLayout(page);
      await expectUnclippedLabels(buttons);
      expect(await page.locator(".manage-category-content").evaluate(node => node.clientHeight)).toBeGreaterThan(height / 2);
    }
  });
});

test.describe("320px touch navigation", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } });

  test("Soundboard stays in the fixed rail and opens on tap", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Explore demo", exact: true }).click();
    await expectEmberTable(page);
    await page.evaluate(() => document.fonts.ready);
    const soundboard = page.getByRole("button", { name: "Soundboard", exact: true });
    await expect(soundboard).toBeInViewport({ ratio: 1 });
    await expectUnclippedLabels(soundboard);
    const { x, y, width, height } = (await soundboard.boundingBox())!;
    expect(width).toBeGreaterThanOrEqual(44);
    expect(height).toBeGreaterThanOrEqual(44);
    await page.touchscreen.tap(x + width / 2, y + height / 2);
    await expect(soundboard).toHaveAttribute("aria-expanded", "true");
  });
});
test("desktop workspaces emphasize the scene and give preparation its own reading space", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo", exact: true }).click();
  await expectEmberTable(page);
  await expect(page.getByRole("heading", { level: 1, name: "Vault Entry", exact: true })).toBeVisible();

  const apiBaseUrl = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}`;
  const sceneIds: string[] = [];
  const headers = { "x-user-id": "usr_demo_gm" };
  try {
    for (let index = 1; index <= 10; index += 1) {
      const campaignResponse = await page.request.get(`${apiBaseUrl}/api/v1/campaigns/camp_demo`, { headers });
      await expect(campaignResponse).toBeOK();
      const campaign = await campaignResponse.json() as { updatedAt: string };
      const response = await page.request.post(`${apiBaseUrl}/api/v1/campaigns/camp_demo/scenes`, {
        headers: { ...headers, "idempotency-key": `focus-scene:${randomUUID()}` },
        data: { expectedUpdatedAt: campaign.updatedAt, name: `Focus regression scene ${index}`, active: false, width: 900, height: 700, gridSize: 50 },
      });
      await expect(response).toBeOK();
      sceneIds.push((await response.json() as { id: string }).id);
    }
    await page.reload();
    await expectEmberTable(page);
    await expect(page.getByRole("heading", { level: 1, name: "Vault Entry", exact: true })).toBeVisible();
    await expect.poll(() => page.locator(".scene-tabs .scene-tab").count()).toBeGreaterThanOrEqual(11);

    const tabs = page.getByRole("group", { name: "Scene navigation" }).locator("button.scene-tab");
    const current = page.locator("button.scene-tab.active");
    await current.press("End");
    await expect(tabs.last()).toBeFocused();
    await expect(tabs.last()).toBeInViewport();
    // A late first measurement or a resize must not scroll keyboard focus
    // back to the selected scene. Wait until ResizeObserver has run.
    for (const width of [1180, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await afterLayout(page);
      await expect(tabs.last()).toBeFocused();
      await expect(tabs.last()).toBeInViewport({ ratio: 1 });
    }
    await expect(current).toContainText("Vault Entry");
    // The strip now overflows even in a fresh campaign. When history changes
    // the scene, focus and scroll must follow it instead of the old selection.
    await tabs.last().press("Enter");
    const board = page.locator(".scene-board");
    const newest = sceneIds.at(-1)!;
    await expect(board).toHaveAttribute("data-scene-id", newest);
    await expect(page).toHaveURL(new RegExp("/live/" + newest + "$"));
    for (const step of ["goBack", "goForward", "goBack"] as const) {
      await page[step]();
      await expect(board).toHaveAttribute("data-scene-id", step === "goBack" ? "scn_vault_entry" : newest);
      await afterLayout(page);
      await expect(current).toBeInViewport({ ratio: 1 });
      await expect(current).toBeFocused();
    }
    await tabs.last().press("Home");
    await expect(tabs.first()).toBeFocused();
    await tabs.first().press("ArrowRight");
    await expect(tabs.nth(1)).toBeFocused();
    await expect(current).toContainText("Vault Entry");

    const inspector = page.locator("#workspace-inspector");
    const originalInspectorWidth = (await inspector.boundingBox())!.width;
    await page.getByRole("button", { name: "Hide inspector", exact: true }).click();
    await expect(inspector).toBeHidden();
    await expect(page.getByRole("button", { name: "Live Table", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Show inspector", exact: true })).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: "Show inspector", exact: true }).click();
    await expect(inspector).toBeVisible();
    await page.getByRole("button", { name: "Enter map focus mode", exact: true }).click();
    await expect(page.getByRole("main", { name: "OpenTabletop workspace" })).toHaveAttribute("data-table-focus", "true");
    await page.getByRole("button", { name: "Show inspector", exact: true }).click();
    await expect(page.getByRole("main", { name: "OpenTabletop workspace" })).not.toHaveAttribute("data-table-focus", "true");
    await expect(inspector).toBeVisible();

    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Sessions");
    await expect(page.getByRole("heading", { level: 1, name: "Sessions", exact: true })).toBeVisible();
    const grid = page.locator(".table-grid");
    const scene = page.locator("#scene-workspace");
    await expect(grid).toHaveAttribute("data-content-workspace", "true");
    await expect(scene).toBeHidden();
    await expect(page.getByRole("region", { name: "Session Desk" })).toBeVisible();
    await expect.poll(async () => (await inspector.boundingBox())!.width).toBeGreaterThan(originalInspectorWidth + 200);
    await page.getByRole("button", { name: "Show scene", exact: true }).click();
    await expect(scene).toBeVisible();
    await expect(grid).toHaveAttribute("data-scene-preview", "true");
    await page.getByRole("button", { name: "Hide scene", exact: true }).click();
    await expect(scene).toBeHidden();

    const sceneTools = page.locator("details.scene-management-disclosure");
    await expect(sceneTools).toBeHidden();
    await page.getByRole("button", { name: "Show scene", exact: true }).click();
    await expect(sceneTools).not.toHaveAttribute("open");
    await expect(sceneTools.getByRole("textbox", { name: "Scene search", exact: true })).toBeHidden();
    await sceneTools.locator(":scope > summary").click();
    await expect(sceneTools.getByRole("textbox", { name: "Scene search", exact: true })).toBeVisible();
    await expect(sceneTools.getByRole("button", { name: "Select visible scenes", exact: true })).toBeVisible();
    await sceneTools.getByRole("textbox", { name: "Scene search", exact: true }).fill("Never matches a live scene");
    await expect(page.getByText("No scenes match filters.")).toBeVisible();
    await sceneTools.locator(":scope > summary").click();
    await expect(sceneTools.getByRole("textbox", { name: "Scene search", exact: true })).toBeHidden();

    await selectInspectorPanel(page, "Actors");
    await expect(scene).toBeVisible();
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    await expect(current).toBeInViewport();
    await expect(current).toContainText("Vault Entry");
    expect(await tabs.count()).toBeGreaterThanOrEqual(11);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally {
    for (const sceneId of sceneIds.reverse()) {
      const current = await page.request.get(`${apiBaseUrl}/api/v1/scenes/${sceneId}`, { headers });
      await expect(current).toBeOK();
      const scene = await current.json() as { updatedAt: string };
      const removed = await page.request.delete(`${apiBaseUrl}/api/v1/scenes/${sceneId}?expectedUpdatedAt=${encodeURIComponent(scene.updatedAt)}`, {
        headers: { ...headers, "idempotency-key": `focus-scene-cleanup:${randomUUID()}` },
      });
      await expect(removed).toBeOK();
    }
  }
});

test("actor details stay compact until the player opens the relevant controls", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Explore demo", exact: true }).click();
  await expect(page.getByLabel("Current campaign", { exact: true })).toBeVisible();
  const apiBase = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}`;
  const response = await page.request.get(`${apiBase}/api/v1/campaigns/camp_demo/snapshot`);
  expect(response.ok()).toBe(true);
  const snapshot = await response.json() as { tokens: Array<{ id: string; actorId?: string }>; actors: Array<{ id: string; name: string }> };
  const actorId = snapshot.tokens.find((token) => token.id === "tok_valen")!.actorId;
  const actor = snapshot.actors.find((candidate) => candidate.id === actorId)!;
  expect(actor).toBeDefined();
  await page.getByRole("region", { name: "Party", exact: true }).getByRole("button").filter({ has: page.getByText(actor.name, { exact: true }).and(page.locator("strong")) }).click();
  const inspector = page.locator("#workspace-inspector");
  const actorHeading = inspector.getByRole("heading", { name: actor.name, exact: true });
  await expect(actorHeading).toBeVisible();
  const headingBounds = (await actorHeading.boundingBox())!;
  expect(headingBounds.width, "actor names have enough width to read horizontally").toBeGreaterThan(100);
  expect(headingBounds.height, "actor names do not wrap into a vertical stack").toBeLessThan(70);
  for (const control of [
    inspector.getByRole("tab", { name: "Actions", exact: true }),
    inspector.getByRole("region", { name: "Actor at a glance", exact: true }).getByRole("meter"),
  ]) {
    await expect(control).toBeVisible();
    const bounds = (await control.boundingBox())!;
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.height, "essential actor controls fit in the first viewport").toBeLessThanOrEqual(900);
  }

  const actorDetails = inspector.locator("details.actor-advanced-details");
  await expect(actorDetails.getByRole("combobox", { name: "Action target actor", exact: true })).toBeHidden();
  await actorDetails.locator(":scope > summary").focus();
  await page.keyboard.press("Enter");
  await expect(actorDetails.getByRole("combobox", { name: "Action target actor", exact: true })).toBeVisible();
  await actorDetails.locator(":scope > summary").click();
  await expect(actorDetails.getByRole("combobox", { name: "Action target actor", exact: true })).toBeHidden();

  const tokenSettings = inspector.locator("details.actor-token-editor");
  await expect(tokenSettings.getByRole("textbox", { name: "Token inspector name", exact: true })).toBeHidden();
  await tokenSettings.locator(":scope > summary").click();
  await expect(tokenSettings.getByRole("textbox", { name: "Token inspector name", exact: true })).toBeVisible();
  await tokenSettings.locator(":scope > summary").click();

  const damage = inspector.locator("details.actor-damage-disclosure");
  await expect(damage).not.toHaveAttribute("open");
  await inspector.getByRole("button", { name: "Open reviewed typed damage", exact: true }).click();
  await expect(damage).toHaveAttribute("open", "");
  await expect(damage.getByRole("region", { name: "Reviewed typed damage", exact: true })).toBeFocused();
  await damage.locator(":scope > summary").click();

  const conditions = inspector.locator("details.actor-condition-editor");
  await expect(conditions.getByRole("textbox", { name: "Actor sheet conditions", exact: true })).toBeHidden();
  await conditions.locator(":scope > summary").click();
  await expect(conditions.getByRole("textbox", { name: "Actor sheet conditions", exact: true })).toBeVisible();
  await conditions.locator(":scope > summary").click();
  await expect(inspector.locator("details.actor-rest-disclosure")).not.toHaveAttribute("open");

  await page.getByRole("button", { name: "Prep", exact: true }).click();
  const placement = page.locator("details.placement-tray-disclosure");
  await expect(placement).not.toHaveAttribute("open");
  await expect(placement.getByRole("textbox", { name: "Search actors to place", exact: true })).toBeHidden();
  await placement.locator(":scope > summary").click();
  await expect(placement.getByRole("textbox", { name: "Search actors to place", exact: true })).toBeVisible();
  await placement.getByRole("textbox", { name: "Search actors to place", exact: true }).fill(actor.name);
  await expect(placement.getByRole("button", { name: `Place ${actor.name} actor on scene`, exact: true })).toBeVisible();
});

test.describe("short phone scene view", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 568 } });

  test("gives the scene unobstructed pointer space and restores the selected inspector", async ({ page }, testInfo) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Explore demo", exact: true }).click();
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    const inspector = page.locator("#workspace-inspector");
    const actors = page.getByRole("tablist", { name: "Inspector panels" }).getByRole("tab", { name: "Actors", exact: true });
    await actors.click();
    const scene = page.locator("#scene-workspace");
    await expect(scene).toBeHidden();
    await page.getByRole("button", { name: "Show scene", exact: true }).click();
    await expect(scene).toBeVisible();
    await expect(inspector).toBeHidden();
    const board = page.getByRole("group", { name: "Vault Entry interactive battle map", exact: true });
    await expect(board).toBeVisible();
    const dock = page.locator(".map-layer-dock");
    const buttons = dock.locator("button:visible");
    // Pinching zooms, so the zoom buttons and weather wait inside Layers instead of on the map.
    await expect(buttons).toHaveCount(2);
    await expectUnclippedLabels(buttons);
    expect(await buttons.evaluateAll((items) => {
      const boxes = items.map((item) => item.getBoundingClientRect());
      return boxes.every((box) => box.width >= 44 && box.height >= 44 && box.left >= 0 && box.right <= innerWidth
        && Math.abs(box.top + box.height / 2 - boxes[0]!.top - boxes[0]!.height / 2) <= 1);
    }), "focus and layers remain a single row of touch targets").toBe(true);
    await dock.getByRole("button", { name: "Expand layer panel" }).tap();
    await expect(dock.getByRole("button", { name: "Zoom battle map in", exact: true })).toBeVisible();
    await dock.getByRole("button", { name: "Collapse layer panel" }).tap();
    await expect(buttons).toHaveCount(2);
    await page.screenshot({ path: testInfo.outputPath("short-phone-board.png"), animations: "disabled" });

    const usableMap = await board.evaluate((element) => {
      const boardBox = element.getBoundingClientRect();
      const viewport = element.closest(".scene-viewport")!.getBoundingClientRect();
      const tableArea = element.closest(".table-area")!.getBoundingClientRect();
      const left = Math.max(0, boardBox.left, viewport.left, tableArea.left);
      const right = Math.min(innerWidth, boardBox.right, viewport.right, tableArea.right);
      const top = Math.max(0, boardBox.top, viewport.top, tableArea.top);
      const bottom = Math.min(innerHeight, boardBox.bottom, viewport.bottom, tableArea.bottom);
      const step = 8;
      const xs = [0.2, 0.5, 0.8].map((fraction) => left + (right - left) * fraction);
      let longestRows: number[] = [];
      let currentRows: number[] = [];
      let pointer: { x: number; y: number } | undefined;
      for (let y = top + step / 2; y < bottom; y += step) {
        const hits = xs.map((x) => document.elementFromPoint(x, y));
        if (hits.every((hit) => hit && element.contains(hit))) {
          currentRows.push(y);
          if (currentRows.length > longestRows.length) longestRows = [...currentRows];
          const plainIndex = hits.findIndex((hit) => hit && !hit.closest("button"));
          if (plainIndex >= 0 && !pointer) pointer = { x: xs[plainIndex]!, y };
        } else {
          currentRows = [];
        }
      }
      return { tableHeight: tableArea.height, visibleWidth: right - left, unobstructedHeight: longestRows.length * step, pointer };
    });
    expect(usableMap.tableHeight, "scene view has useful space above the phone rail").toBeGreaterThanOrEqual(240);
    expect(usableMap.visibleWidth, "the board is wide enough for pointer interactions").toBeGreaterThanOrEqual(200);
    expect(usableMap.unobstructedHeight, "map controls leave a continuous reachable board area").toBeGreaterThanOrEqual(120);
    expect(usableMap.pointer).toBeDefined();
    await page.mouse.move(usableMap.pointer!.x, usableMap.pointer!.y);
    await page.mouse.down();
    await expect(board).toHaveClass(/token-selecting/);
    await page.mouse.up();
    await expect(board).not.toHaveClass(/token-selecting/);
    await expect(inspector).toBeHidden();

    const toggle = page.getByRole("button", { name: "Board actions", exact: true });
    const foreground = page.getByRole("button", { name: "Foreground", exact: true });
    await expect(foreground).toBeHidden();
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    for (const name of ["Board actions", "Place map pin", "Foreground", "Levels"]) {
      const control = page.getByRole("button", { name, exact: true });
      await expect(control).toBeInViewport({ ratio: 1 });
      expect(await control.evaluate((button) => {
        const box = button.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return button.contains(hit) ? Math.min(box.width, box.height) : 0;
      }), name + " is a reachable touch target").toBeGreaterThanOrEqual(44);
    }
    await foreground.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(foreground).toBeHidden();

    await page.getByRole("button", { name: "Show inspector", exact: true }).click();
    await expect(inspector).toBeVisible();
    await expect(scene).toBeHidden();
    await expect(actors).toHaveAttribute("aria-selected", "true");

    await selectInspectorPanel(page, "Sessions");
    const sessions = page.getByRole("region", { name: "Session Desk", exact: true });
    const planSession = sessions.getByRole("button", { name: "Plan session", exact: true });
    await expectUnclippedLabels(planSession);
    await planSession.click();
    const sessionTitle = sessions.getByRole("textbox", { name: "Session title", exact: true });
    await expect(sessionTitle).toBeFocused();
    await expect(sessionTitle).toBeInViewport({ ratio: 1 });
    await sessionTitle.fill("Unsubmitted phone session draft");
    await page.screenshot({ path: testInfo.outputPath("short-phone-session-editor-focused.png") });
    await page.getByRole("button", { name: "Show scene", exact: true }).click();
    await expect(inspector).toBeHidden();
    await page.getByRole("button", { name: "Show inspector", exact: true }).click();
    await expect(sessionTitle).toHaveValue("Unsubmitted phone session draft");
    await expect(sessionTitle).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath("short-phone-session-editor-restored.png") });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

test("a hidden chat inspector reports new messages and clears unread only when reopened", async ({ browser, page }) => {
  test.setTimeout(90_000);
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const manage = page.getByRole("region", { name: "Manage workspace panel" });
  await manage.locator(".manage-category-button", { hasText: "Account" }).click();
  const preference = manage.getByRole("combobox", { name: "Chat notification preference", exact: true });
  const originalPreference = await preference.inputValue();
  async function savePreferences() {
    await manage.getByRole("button", { name: "Save profile & preferences", exact: true }).click();
    const saved = manage.locator(".profile-preferences").getByRole("status");
    await expect(saved).toHaveText("Profile preferences synced");
    await afterLayout(page);
    await expect(saved).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Profile preferences synced" })).toHaveCount(1);
  }
  await manage.getByRole("checkbox", { name: "Sync play preferences across devices" }).check();
  await preference.selectOption("all");
  await savePreferences();
  await manage.getByRole("button", { name: "Close", exact: true }).click();
  const chatTab = page.locator("#inspector-tab-chat");
  await selectInspectorPanel(page, "Chat");
  await page.getByRole("button", { name: "Hide inspector", exact: true }).click();
  await expect(page.locator("#workspace-inspector")).toBeHidden();

  const player = await browser.newPage();
  try {
    await tableSeat(player, "player");
    await selectInspectorPanel(player, "Chat");
    const message = `Hidden inspector message ${Date.now()}`;
    await player.getByRole("textbox", { name: "Chat message", exact: true }).fill(message);
    await player.getByRole("button", { name: "Send chat command", exact: true }).click();
    await expect(page.locator(".toast").filter({ hasText: message })).toBeVisible();
    await expect(chatTab).toHaveText("Chat (1)");
    await expect(page.locator(".inspector-unread-badge")).toHaveText("Chat 1");
    await expect(page.getByRole("button", { name: "Show inspector", exact: true })).toHaveAccessibleDescription("1 unread chat message");
    await page.getByRole("button", { name: "Show inspector", exact: true }).click();
    await expect(chatTab).toHaveText("Chat");
    await expect(page.getByLabel("Chat messages", { exact: true })).toContainText(message);
    await expect(page.locator(".inspector-unread-badge")).toHaveCount(0);
    await page.getByRole("button", { name: "Hide inspector", exact: true }).click();
    await expect(chatTab).toHaveText("Chat");
    await page.getByRole("button", { name: "Show inspector", exact: true }).click();
    await expect(chatTab).toHaveText("Chat");
  } finally {
    await player.close();
    await page.getByRole("button", { name: "Manage", exact: true }).click();
    await manage.locator(".manage-category-button", { hasText: "Account" }).click();
    await preference.selectOption(originalPreference);
    await savePreferences();
  }
});

test("large Spanish dialog actions retain their labels and touch targets independently of the compact launcher", async ({ page }) => {
  await prepareTableSeat(page, "gm");
  await page.addInitScript(() => localStorage.setItem("otte.locale", "es"));
  await page.goto("/#/c/camp_demo/live");
  const rolls = page.getByRole("button", { name: "Tiradas del grupo", exact: true });
  await expect(rolls).toBeVisible({ timeout: 20_000 });
  await afterLayout(page);
  // Routine status belongs in the live region, clear of the map tools.
  expect(await page.locator(".toast").filter({ hasText: "Sincronizado" }).count()).toBe(0);
  await page.evaluate(() => { document.documentElement.dataset.textSize = "largest"; });
  async function check(command: Locator) {
    for (const [width, height] of [[320, 568], [390, 844], [820, 1180], [844, 390]] as const) {
      await page.setViewportSize({ width, height });
      await afterLayout(page);
      await command.scrollIntoViewIfNeeded();
      await expect(command).toBeInViewport({ ratio: 1 });
      await expectUnclippedLabels(command);
      await expect.poll(() => command.evaluate(button => {
        const box = button.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        const dialog = button.closest("dialog")!;
        return button.contains(hit) && box.height >= 44 && dialog.scrollWidth <= dialog.clientWidth + 1;
      }), { message: "Reachable action at " + width }).toBe(true);
    }
  }
  await rolls.click();
  const party = page.getByRole("dialog", { name: "Tiradas del grupo" });
  const selectAll = party.getByRole("button", { name: "Elegir todos" });
  await check(selectAll);
  await selectAll.click();
  const clear = party.getByRole("button", { name: "Quitar la selección" });
  await check(clear);
  await clear.click();
  await party.getByRole("button", { name: "Cerrar las tiradas del grupo" }).click();
  await page.getByRole("button", { name: "Reacciones y efectos", exact: true }).click();
  await check(page.getByRole("button", { name: "Destacar un lugar" }));
});

test.describe("tablet chat", () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 768 } });

  for (const locale of ["en", "es"]) {
    test("expanded dice controls fit beside the map and leave room for messages in " + locale, async ({ page }) => {
      await prepareTableSeat(page, "gm");
      await page.addInitScript(language => localStorage.setItem("otte.locale", language), locale);
      await page.goto("/#/c/camp_demo/live");
      await page.getByRole("tab", { name: /^Chat\b/ }).click({ timeout: 20_000 });
      const show = page.getByRole("button", { name: locale === "es" ? "Mostrar dados" : "Show dice", exact: true });
      if (await show.isVisible()) await show.click();
      const tray = page.getByRole("form", { name: locale === "es" ? "Tirador de dados" : "Dice roller" });
      await expect(tray).toBeVisible();
      const fields = tray.locator(".dice-formula, select").or(page.locator(".chat-composer-dock textarea"));
      await expect(fields).toHaveCount(4);
      expect(await fields.evaluateAll(nodes => Math.min(...nodes.map(node => parseFloat(getComputedStyle(node).fontSize))))).toBeGreaterThanOrEqual(16);
      const stream = page.getByRole("region", { name: locale === "es" ? "Mensajes del chat" : "Chat messages" });
      for (const size of ["system", "largest"]) {
        await page.evaluate(value => { document.documentElement.dataset.textSize = value; }, size);
        for (const width of [901, 1024, 1040, 1041]) {
          await page.setViewportSize({ width, height: 768 });
          await afterLayout(page);
          await expect.poll(() => tray.evaluate(node => node.scrollWidth - node.clientWidth),
            { message: "Dice tray at " + width + " with " + size + " text" }).toBeLessThanOrEqual(1);
          await expectUnclippedLabels(tray.locator(".dice-chip"));
          await expect.poll(() => stream.evaluate(node => node.clientHeight)).toBeGreaterThanOrEqual(72);
        }
      }
      const save = tray.getByRole("button", { name: locale === "es" ? "Guardar la fórmula" : "Save dice formula" });
      await expect(save).toBeInViewport({ ratio: 1 });

      await page.evaluate(() => { document.documentElement.dataset.textSize = "compact"; });
      await page.setViewportSize({ width: 360, height: 640 });
      await afterLayout(page);
      const inspector = page.getByRole("button", { name: locale === "es" ? "Mostrar el inspector" : "Show inspector", exact: true });
      if (await inspector.isVisible()) await inspector.tap();
      if (await show.isVisible()) await show.tap();
      const saved = tray.locator("select.dice-saved");
      await expect(saved).toBeVisible();
      // Native selects silently clip the selected option without increasing scrollWidth.
      expect(await saved.evaluate(select => {
        const natural = select.cloneNode(true) as HTMLSelectElement;
        natural.length = 1;
        natural.style.cssText = "position:absolute; visibility:hidden; width:max-content; min-width:0; max-width:none";
        select.after(natural);
        const shortage = natural.getBoundingClientRect().width - select.getBoundingClientRect().width;
        natural.remove();
        return shortage;
      })).toBeLessThanOrEqual(1);
    });
  }
});
