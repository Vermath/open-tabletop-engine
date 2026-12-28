import { expectEmberTable } from "./table-seats.js";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const apiBaseUrl = `http://127.0.0.1:${process.env.OTTE_E2E_API_PORT ?? 4100}`;

const viewportCases = [
  { label: "phone", width: 390, height: 844, isMobile: true },
  { label: "tablet", width: 820, height: 1180, isMobile: false }
];

async function expectAndDeleteTokensByName(page: Page, name: string) {
  const deletedCount = await deleteTokensByName(page, name, { requireFound: true });
  expect(deletedCount).toBeGreaterThan(0);
}

async function deleteTokensByName(page: Page, name: string, options: { requireFound?: boolean } = {}) {
  const deletedCount = await page.evaluate(
    async ({ apiBaseUrl, name }) => {
      const getJson = async (path: string) => {
        const response = await fetch(`${apiBaseUrl}${path}`, { credentials: "include" });
        if (!response.ok) throw new Error(await response.text());
        return response.json();
      };
      const campaigns = await getJson("/api/v1/campaigns");
      const campaign = campaigns.find((item: { name?: string }) => item.name === "The Ember Vault") ?? campaigns[0];
      if (!campaign) throw new Error("No campaign available for token cleanup");
      const scenes = await getJson(`/api/v1/campaigns/${campaign.id}/scenes`);
      const scene = scenes.find((item: { name?: string }) => item.name === "Vault Entry") ?? scenes.find((item: { active?: boolean }) => item.active) ?? scenes[0];
      if (!scene) throw new Error("No scene available for token cleanup");
      const tokens = await getJson(`/api/v1/scenes/${scene.id}/tokens`);
      const matchingTokens = tokens.filter((item: { name?: string; updatedAt?: string }) => item.name === name);
      for (const token of matchingTokens) {
        if (typeof token.updatedAt !== "string" || !token.updatedAt) throw new Error(`Token ${token.id} has no revision for cleanup`);
        const response = await fetch(`${apiBaseUrl}/api/v1/tokens/${token.id}?expectedUpdatedAt=${encodeURIComponent(token.updatedAt)}`, {
          method: "DELETE",
          credentials: "include",
          headers: { "idempotency-key": `e2e-token-delete-${token.id}-${token.updatedAt}` }
        });
        if (!response.ok) throw new Error(await response.text());
      }
      return matchingTokens.length;
    },
    { apiBaseUrl, name }
  );
  if (options.requireFound && deletedCount === 0) throw new Error(`No token named ${name} found after touch create`);
  return deletedCount;
}

async function expectSceneTokenByName(page: Page, name: string) {
  return page.evaluate(
    async ({ apiBaseUrl, name }) => {
      const getJson = async (path: string) => {
        const response = await fetch(`${apiBaseUrl}${path}`, { credentials: "include" });
        if (!response.ok) throw new Error(await response.text());
        return response.json();
      };
      const campaigns = await getJson("/api/v1/campaigns");
      const campaign = campaigns.find((item: { name?: string }) => item.name === "The Ember Vault") ?? campaigns[0];
      if (!campaign) throw new Error("No campaign available for token lookup");
      const scenes = await getJson(`/api/v1/campaigns/${campaign.id}/scenes`);
      const scene = scenes.find((item: { name?: string }) => item.name === "Vault Entry") ?? scenes.find((item: { active?: boolean }) => item.active) ?? scenes[0];
      if (!scene) throw new Error("No scene available for token lookup");
      const tokens = await getJson(`/api/v1/scenes/${scene.id}/tokens`);
      const matchingToken = tokens.find((item: { id: string; name?: string; x: number; y: number }) => item.name === name);
      if (!matchingToken) throw new Error(`No token named ${name} found`);
      return { id: matchingToken.id as string, x: matchingToken.x as number, y: matchingToken.y as number };
    },
    { apiBaseUrl, name }
  );
}

async function openInspectorPanel(page: Page, panelName: string) {
  const showInspector = page.getByRole("button", { name: "Show inspector", exact: true });
  if (await showInspector.isVisible()) await showInspector.click();
  const visiblePanelName = panelName === "Content" ? "Assets" : panelName;
  await selectInspectorPanel(page, visiblePanelName);
}

async function openTokenQuickCreate(page: Page) {
  const tokenName = page.getByRole("textbox", { name: "Token name" });
  if (await tokenName.isVisible().catch(() => false)) return;
  await page.getByRole("button", { name: "Token", exact: true }).click();
  await expect(tokenName).toBeVisible();
}

async function submitChatCommand(page: Page, command: string) {
  await openInspectorPanel(page, "Chat");
  const commandLine = page.getByRole("textbox", { name: "Chat message" });
  await expect(commandLine).toBeVisible();
  await commandLine.fill(command);
  await page.getByRole("button", { name: "Send chat command" }).click();
}

async function dragTokenOnBoard(page: Page, tokenName: string) {
  const token = page.getByRole("button", { name: `Token ${tokenName}` });
  await expect(token).toBeVisible();
  const tokenBox = await token.boundingBox();
  const boardBox = await page.locator(".scene-board").boundingBox();
  if (!tokenBox || !boardBox) throw new Error("Token or scene board box was not available for touch drag");
  const start = { x: tokenBox.x + tokenBox.width / 2, y: tokenBox.y + tokenBox.height / 2 };
  const end = {
    x: Math.min(boardBox.x + boardBox.width - 24, start.x + Math.max(54, boardBox.width * 0.12)),
    y: Math.min(boardBox.y + boardBox.height - 24, start.y + Math.max(54, boardBox.height * 0.12))
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move((start.x + end.x) / 2, (start.y + end.y) / 2, { steps: 4 });
  await page.mouse.move(end.x, end.y, { steps: 4 });
  await page.mouse.up();
}

for (const viewport of viewportCases) {
  test.describe(`${viewport.label} viewport`, () => {
    test.use({
      hasTouch: true,
      isMobile: viewport.isMobile,
      viewport: { width: viewport.width, height: viewport.height }
    });

    test(`demo GM can reach core tabletop rails on a ${viewport.label} viewport`, async ({ page }) => {
      test.slow(); // Map, chat, prep, token movement, deletion and a second account.
      await page.goto("/");

      await expect(page.getByRole("heading", { name: "Sign In" })).toBeVisible();
      await page.getByRole("button", { name: "Explore demo" }).click();

      const workspaceBox = await page.getByRole("main", { name: "OpenTabletop workspace" }).boundingBox();
      expect(workspaceBox).not.toBeNull();
      await expect(page.locator(".topbar")).toContainText("The Ember Vault");
      const addToken = page.getByRole("button", { name: "Add token" });
      await expect(addToken).toBeVisible();
      const addTokenBox = await addToken.boundingBox();
      const minimumToolTarget = viewport.isMobile ? 40 : 44;
      expect(addTokenBox?.height ?? 0).toBeGreaterThanOrEqual(minimumToolTarget);
      expect(addTokenBox?.width ?? 0).toBeGreaterThanOrEqual(minimumToolTarget);
      expect(
        await addToken.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const tableArea = element.closest<HTMLElement>(".table-area")?.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return Boolean(
            tableArea
            && box.left >= Math.max(0, tableArea.left)
            && box.right <= Math.min(window.innerWidth, tableArea.right)
            && box.top >= Math.max(0, tableArea.top)
            && box.bottom <= Math.min(window.innerHeight, tableArea.bottom)
            && hit
            && (hit === element || element.contains(hit))
          );
        })
      ).toBe(true);
      if (viewport.isMobile) {
        await page.locator('summary[aria-label="Advanced tools"]').click();
        const secondaryTool = page.getByLabel("Advanced table tools").getByRole("button", { name: "Measure circle" });
        await expect(secondaryTool).toBeVisible();
        const secondaryToolBox = await secondaryTool.boundingBox();
        expect(secondaryToolBox?.height ?? 0).toBeGreaterThanOrEqual(40);
        expect(secondaryToolBox?.width ?? 0).toBeGreaterThanOrEqual(40);
        expect(await secondaryTool.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          return box.top >= 0 && box.bottom <= window.innerHeight && Boolean(hit && (hit === element || element.contains(hit)));
        })).toBe(true);
        await secondaryTool.click();
        await expect(page.locator(".rail > .status")).toContainText("Circle measure tool active");
      }
      await openInspectorPanel(page, "Chat");
      await expect(page.getByRole("textbox", { name: "Chat message" })).toBeVisible();
      await openTokenQuickCreate(page);
      const controlsFitViewport = await page.locator(".topbar").evaluate(() => {
        const viewportWidth = window.innerWidth;
        const controls = Array.from(document.querySelectorAll(".scene-filter-panel input, .scene-filter-panel select, .scene-filter-panel button, .quick-create-form input, .quick-create-form select, .quick-create-form button"));
        return controls.every((control) => {
          const box = control.getBoundingClientRect();
          return box.left >= -1 && box.right <= viewportWidth + 1;
        });
      });
      expect(controlsFitViewport).toBe(true);

      const tokenName = `Mobile ${viewport.label} Probe`;
      await deleteTokensByName(page, tokenName);
      await page.getByRole("textbox", { name: "Token name" }).fill(tokenName);
      await addToken.tap();
      await expect(page.locator(".rail > .status")).toContainText(`${tokenName} created`);
      const createdToken = await expectSceneTokenByName(page, tokenName);

      const chatMessage = `Mobile ${viewport.label} live-play check`;
      await submitChatCommand(page, "/roll 1d4");
      await expect(page.locator(".rail > .status")).toContainText(/Rolled \d+/);
      await submitChatCommand(page, chatMessage);
      await expect(page.locator(".chat-message", { hasText: chatMessage })).toBeVisible();

      await openInspectorPanel(page, "Chat");
      await expect(page.locator('[aria-label="Chat messages"]')).toContainText(chatMessage);
      await expect(page.getByRole("textbox", { name: "Chat message" })).toBeVisible();

      await page.getByRole("button", { name: "Prep", exact: true }).click();
      await openInspectorPanel(page, "Assets");
      await expect(page.getByRole("region", { name: "Asset library" })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Asset search" })).toBeVisible();

      await page.getByRole("button", { name: "Live Table", exact: true }).click();
      await openInspectorPanel(page, "Actors");
      await openTokenQuickCreate(page);
      await expect(page.getByRole("combobox", { name: "Token actor" })).toBeVisible();

      if (viewport.isMobile) {
        await page.locator(".toolbar").getByRole("button", { name: "Select", exact: true }).click();
        const tokenButton = page.getByRole("button", { name: `Token ${tokenName}` });
        await tokenButton.focus();
        await expect(tokenButton).toBeFocused();
        await page.keyboard.press("ArrowRight");
        await expect.poll(async () => {
          const movedToken = await expectSceneTokenByName(page, tokenName);
          return Math.abs(movedToken.x - createdToken.x) + Math.abs(movedToken.y - createdToken.y);
        }).toBeGreaterThan(0);
      } else {
        await dragTokenOnBoard(page, tokenName);
        await expect.poll(async () => {
          const movedToken = await expectSceneTokenByName(page, tokenName);
          return Math.abs(movedToken.x - createdToken.x) + Math.abs(movedToken.y - createdToken.y);
        }).toBeGreaterThan(0);
      }
      await expectAndDeleteTokensByName(page, tokenName);
      await expect(page.getByRole("button", { name: `Token ${tokenName}`, exact: true })).toHaveCount(0);

      await page.getByRole("button", { name: "Manage", exact: true }).click();
      const manage = page.getByRole("region", { name: "Manage workspace panel" });
      await manage.getByRole("navigation", { name: "Manage sections" }).getByRole("button", { name: /^Account\b/ }).click();
      const sessionUser = manage.getByRole("combobox", { name: "Session user", exact: true });
      await expect(sessionUser).toBeVisible();
      await expect(sessionUser).toHaveValue("usr_demo_gm");
      const [login] = await Promise.all([
        page.waitForResponse((response) => response.request().method() === "POST" &&
          new URL(response.url()).pathname === "/api/v1/auth/login"),
        sessionUser.selectOption("usr_demo_player")
      ]);
      expect(login.ok(), await login.text()).toBe(true);
      await expect(sessionUser).toHaveValue("usr_demo_player", { timeout: 15_000 });
      await page.getByRole("region", { name: "Manage workspace panel" }).getByRole("button", { name: "Close", exact: true }).click();
      await expect(page.locator(".topbar")).toContainText("The Ember Vault");
      await page.reload();
      await expectEmberTable(page);
      await expect(page.locator(".topbar")).toContainText("The Ember Vault");
      await expect(page.getByRole("heading", { name: "No campaign" })).toHaveCount(0);
    });
  });
}

test.describe("phone keyboard board movement", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  async function focusedToken(page: Page) {
    await page.goto("/");
    await page.getByRole("button", { name: "Explore demo" }).click();
    await page.locator(".toolbar").getByRole("button", { name: "Select", exact: true }).click();

    const token = page.locator(".scene-board > .token.active-layer").first();
    await expect(token).toBeVisible();
    await token.focus();
    await expect(token).toBeFocused();
    return token;
  }

  test("a failed move can be retried and dismissed by touch after changing phone size", async ({ page }) => {
    const token = await focusedToken(page);
    let attempts = 0;
    await page.route("**/tokens/move", route => {
      attempts += 1;
      return route.abort("failed");
    });
    await token.press("ArrowRight");
    const alert = page.locator('.scene-action-failure[role="alert"]');
    await expect(alert).toBeInViewport({ ratio: 1 });

    // The short layout gives the map and inspector separate screens.
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(page.locator(".table-grid")).toHaveAttribute("data-short-phone", "true");
    const show = page.getByRole("button", { name: "Show scene", exact: true });
    if (await show.isVisible()) await show.tap();
    for (const name of ["Retry", "Dismiss"]) {
      const action = alert.getByRole("button", { name });
      await expect(action).toBeInViewport({ ratio: 1 });
      const bounds = (await action.boundingBox())!;
      expect(Math.min(bounds.width, bounds.height)).toBeGreaterThanOrEqual(44);
      await action.tap();
    }
    await expect(alert).toHaveCount(0);
    expect(attempts).toBe(2);
    await expect(token).toBeFocused();
  });

  test("moves a focused seeded token without a pointer", async ({ page }) => {
    const token = await focusedToken(page);
    const before = await token.evaluate((element) => (element as HTMLElement).style.left);
    await token.press("ArrowRight");
    await expect.poll(() => token.evaluate((element) => (element as HTMLElement).style.left)).not.toBe(before);
    await expect(page.locator(".scene-viewport .sr-only[role='status']")).toContainText(/moved/);
  });
});

test.describe("short phone viewport", () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 320, height: 568 }
  });

  test.describe("campaign choices", () => {
    test.use({ serviceWorkers: "block" });
    for (const [count, wrapped] of [[2, false], [10, false], [10, true]] as const) {
      test(`opens reachable campaign choices and switches campaigns on a short phone (${count} rows${wrapped ? ", larger type" : ""})`, async ({ page }) => {
        await page.goto("/");
        await page.getByRole("button", { name: "Explore demo", exact: true }).click();
        const currentCampaign = page.getByLabel("Current campaign", { exact: true });
        await expectEmberTable(page);
        const campaignName = `Phone switch ${randomUUID().slice(0, 8)}`;
        const headers = { "x-user-id": "usr_demo_gm" };
        const create = await page.request.post(`${apiBaseUrl}/api/v1/campaigns`, {
          headers: { ...headers, "idempotency-key": `e2e-mobile-campaign-create:${randomUUID()}` },
          data: { name: campaignName },
        });
        expect(create.ok(), await create.text()).toBe(true);
        const campaign = await create.json() as { id: string };

        try {
          // Both endpoints are real campaigns. Fill the middle of the workspace
          // list deterministically, independent of suite order.
          await page.route("**/api/v1/auth/session?include=workspace", async route => {
            if (route.request().method() !== "GET") return route.continue();
            const response = await route.fetch();
            const session = await response.json() as { workspaceResources: { campaigns: { id: string; name: string }[] } };
            const rows = session.workspaceResources.campaigns;
            const ember = rows.find(row => row.id === "camp_demo")!;
            const target = rows.find(row => row.id === campaign.id)!;
            const middle = Array.from({ length: count - 2 }, (_, i) => ({
              ...ember, id: `switcher-fixture-${i}`,
              name: wrapped ? `An expedition beyond the mountains and the lost kingdom ${i}` : `Choice ${i}`,
            }));
            session.workspaceResources.campaigns = [ember, ...middle, target];
            await route.fulfill({ response, json: session });
          });
          await page.reload();
          if (wrapped) await page.addStyleTag({ content: ".campaign-switcher .campaign-list .nav-item { font-size: 20px }" });
          await expectEmberTable(page);
          const switcher = page.locator("details.campaign-switcher");
          const summary = switcher.locator(":scope > summary");
          await expect(summary).toBeInViewport();
          await summary.tap();
          await expect(switcher).toHaveAttribute("open", "");
          const choices = switcher.getByRole("navigation", { name: "Campaigns", exact: true });
          await expect(choices.getByRole("button")).toHaveCount(count);
          const sizes = await choices.evaluate(list => {
            const label = list.querySelectorAll("button span")[1]!;
            const range = document.createRange();
            range.selectNodeContents(label);
            return { overflow: list.scrollHeight > list.clientHeight, wrapped: range.getClientRects().length > 1 };
          });
          expect(sizes).toEqual({ overflow: count > 2, wrapped });
          const reachable = async (name: string) => {
            const choice = choices.getByRole("button", { name, exact: true });
            await expect(choice).toBeVisible();
            await choice.evaluate(element => element.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" }));
            await expect(choice).toBeInViewport({ ratio: 1 });
            expect(await choice.evaluate((element) => {
              const box = element.getBoundingClientRect();
              const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
              return box.width > 0 && box.height > 0
                && box.left >= 0 && box.right <= window.innerWidth
                && box.top >= 0 && box.bottom <= window.innerHeight
                && Boolean(hit && (hit === element || element.contains(hit)));
            }), `${name} must be a reachable touch target`).toBe(true);
            return choice;
          };
          await reachable("The Ember Vault");
          await (await reachable(campaignName)).tap();
          await expect(currentCampaign).toBeVisible();
          await expect(currentCampaign).toHaveText(campaignName);
          await expect(summary).toHaveAttribute("aria-label", `Switch campaign: ${campaignName}`);
          if (!(await switcher.evaluate((element) => (element as HTMLDetailsElement).open))) await summary.tap();
          await (await reachable("The Ember Vault")).tap();
          await expect(currentCampaign).toHaveText("The Ember Vault");
        } finally {
          const current = await page.request.get(`${apiBaseUrl}/api/v1/campaigns/${campaign.id}`, { headers });
          expect(current.ok(), await current.text()).toBe(true);
          const revision = await current.json() as { updatedAt: string };
          const deleted = await page.request.delete(`${apiBaseUrl}/api/v1/campaigns/${campaign.id}?expectedUpdatedAt=${encodeURIComponent(revision.updatedAt)}`, {
            headers: { ...headers, "idempotency-key": `e2e-mobile-campaign-delete:${randomUUID()}` },
          });
          expect(deleted.ok(), await deleted.text()).toBe(true);
        }
      });
    }
  });
  test("keeps the Prep inspector reachable above the mobile rail", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Explore demo" }).click();
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await openInspectorPanel(page, "Assets");

    const tableGrid = page.locator(".table-grid.workspace-prep");
    const inspectorPanel = page.locator(".workspace-prep .inspector-panel-content");
    const compactLayout = await tableGrid.evaluate((element) => {
      const panel = element.querySelector<HTMLElement>(".inspector-panel-content");
      return {
        clientHeight: element.clientHeight,
        scrollHeight: element.scrollHeight,
        scrollTop: element.scrollTop,
        panelHeight: panel?.getBoundingClientRect().height ?? 0
      };
    });
    expect(compactLayout.scrollHeight).toBeLessThanOrEqual(compactLayout.clientHeight + 1);
    expect(compactLayout.scrollTop).toBe(0);
    expect(compactLayout.panelHeight).toBeGreaterThanOrEqual(48);

    const assetSearch = page.getByRole("textbox", { name: "Asset search" });
    await assetSearch.scrollIntoViewIfNeeded();
    await expect(assetSearch).toBeInViewport();
    const reachability = await assetSearch.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const panel = element.closest<HTMLElement>(".inspector-panel-content")?.getBoundingClientRect();
      const railTop = document.querySelector<HTMLElement>(".rail")?.getBoundingClientRect().top ?? window.innerHeight;
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return {
        box: box.toJSON(),
        panel: panel?.toJSON() ?? null,
        railTop,
        viewportHeight: window.innerHeight,
        hit: hit ? { tag: hit.tagName, id: hit.id, class: hit.getAttribute("class"), label: hit.getAttribute("aria-label") } : null,
        reachable: Boolean(
          panel
          && box.top >= panel.top
          && box.bottom <= Math.min(panel.bottom, railTop, window.innerHeight)
          && hit
          && (hit === element || element.contains(hit))
        ),
      };
    });
    expect(reachability.reachable, JSON.stringify(reachability)).toBe(true);
    await expect(inspectorPanel).toBeVisible();
  });

  test("keeps blank-canvas demo controls inside the mobile rail", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Try Blank Canvas" }).click();

    await expect(page.getByRole("button", { name: "Prep", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("tab", { name: "Assets", exact: true })).toHaveAttribute("aria-selected", "true");
    const demoBanner = page.getByRole("region", { name: "Demo mode" });
    const exitButton = demoBanner.getByRole("button", { name: "Exit", exact: true });
    const bannerBox = await demoBanner.boundingBox();
    const railBox = await page.locator(".rail").boundingBox();
    expect(bannerBox?.width ?? 0).toBeLessThanOrEqual(48);
    expect(bannerBox?.height ?? 0).toBeLessThanOrEqual(44);
    expect(bannerBox?.y ?? 0).toBeGreaterThanOrEqual((railBox?.y ?? 0) - 1);
    await expect(exitButton).toBeVisible();
    await expect(exitButton).toBeInViewport();

    const assetSearch = page.getByRole("textbox", { name: "Asset search" });
    await assetSearch.scrollIntoViewIfNeeded();
    await expect(assetSearch).toBeInViewport();
    expect(await assetSearch.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const railTop = document.querySelector<HTMLElement>(".rail")?.getBoundingClientRect().top ?? window.innerHeight;
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return box.bottom <= railTop + 1 && Boolean(hit && (hit === element || element.contains(hit)));
    })).toBe(true);
  });
});
