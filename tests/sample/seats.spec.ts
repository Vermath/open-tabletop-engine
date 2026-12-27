import { expect, test, type Page } from "@playwright/test";
import { selectInspectorPanel } from "../e2e/inspector-navigation.js";
import { expectEmberTable, watchForSentText } from "../e2e/table-seats.js";

test("two fresh profiles share only the disposable sample game", async ({ page: gm, browser, baseURL }, info) => {
  test.setTimeout(60_000);
  const player = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const problems: string[] = [];
  const shot = async (page: Page, label: string) => {
    if (!process.env.OTTE_E2E_EVIDENCE) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath(label + ".png"), animations: "disabled" });
  };
  const enter = async (page: Page, playerView: boolean) => {
    page.on("pageerror", error => problems.push(error.message));
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/") && url.origin !== baseURL) problems.push("External API call");
    });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Choose a seat" })).toBeVisible();
    await expect(page.getByLabel("Login password")).toHaveCount(0);
    if (playerView) {
      await page.evaluate(() => document.fonts.ready);
      for (const width of [320, 768, 390]) {
        await page.setViewportSize({ width, height: 844 });
        const clearance = await page.locator(".vault-invitation").evaluate(card => {
          const box = (selector: string) => card.querySelector(selector)!.getBoundingClientRect();
          const hero = box(".vault-piece.valen");
          const sentry = box(".vault-piece.sentry");
          return Math.min(sentry.left - box("h2").right, hero.top - sentry.bottom,
            hero.left - box("button").right, hero.left - box("small").right);
        });
        expect(clearance, `Portrait clearance at ${width}px`).toBeGreaterThanOrEqual(6);
      }
    }
    await shot(page, playerView ? "choose-phone" : "choose");
    await page.getByRole("button", { name: playerView ? "Join as player" : "Run as GM" }).click();
    await expectEmberTable(page);
    const board = page.getByRole("group", { name: "Vault Entry interactive battle map" });
    await expect(board.locator(".token-image")).toHaveCount(playerView ? 2 : 5);
    await expect.poll(() => board.locator(".scene-map, .token-image").evaluateAll((images: HTMLImageElement[]) =>
      images.filter(image => image.complete && image.naturalWidth).length)).toBe(playerView ? 3 : 6);
    if (playerView) {
      const lead = board.getByRole("button", { name: /token Valen Ash$/ });
      await expect.poll(() => lead.evaluate((piece) => piece.getBoundingClientRect().width)).toBeGreaterThanOrEqual(26);
      for (const hero of [lead, board.getByRole("button", { name: /token Mira Vale$/ })]) {
        await expect(hero).toBeInViewport({ ratio: .99 });
        await expect.poll(() => hero.evaluate((piece) => {
          const box = piece.getBoundingClientRect();
          return piece.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        })).toBe(true);
      }
    } else await expect(page.locator(".map-zoom-value")).toHaveText("100%");
    await shot(page, playerView ? "player" : "gm");
    if (playerView) {
      await page.getByRole("button", { name: /^Fit · Reset battle map zoom from / }).click();
      await expect(page.locator(".map-zoom-value")).toHaveText("100%");
      await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((id) => id.startsWith("otte:preference:camera:"))
        .map((id) => JSON.parse(localStorage.getItem(id)!).zoom))).toEqual([1]);
      await page.reload();
      await expectEmberTable(page);
      await expect(board).toBeVisible();
      await expect(page.locator(".map-zoom-value")).toHaveText("100%");
    }
    await selectInspectorPanel(page, "Chat");
  };
  try {
    await gm.setViewportSize({ width: 1366, height: 810 });
    await enter(gm, false);
    await enter(player, true);
    const text = "I found the key near the north door.";
    const messages = gm.getByLabel("Chat messages", { exact: true });
    await expect(messages).not.toContainText(text);
    await player.getByRole("textbox", { name: "Chat message", exact: true }).fill(text);
    await player.getByRole("button", { name: "Send chat command", exact: true }).click();
    await expect(messages).toContainText(text);
    await gm.reload();
    await expectEmberTable(gm);
    await selectInspectorPanel(gm, "Chat");
    await expect(messages).toContainText(text);
    expect(problems).toEqual([]);
  } finally {
    await player.close();
  }
});

test("the GM loads people and scene access tools only when opening those settings", async ({ page }) => {
  const downloads = new Set<string>();
  page.on("request", request => {
    const section = new URL(request.url()).pathname.match(/\/assets\/(campaign-people-panels|scene-delegation-panel)-[\w-]+\.js$/)?.[1];
    if (section) downloads.add(section);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Run as GM" }).click();
  await expectEmberTable(page);
  expect([...downloads]).toEqual([]);

  await page.getByRole("button", { name: "Manage", exact: true }).click();
  const panel = page.getByRole("region", { name: "Manage workspace panel" });
  await panel.getByRole("button", { name: /^People\b/ }).click();
  await expect(panel.getByRole("region", { name: "Campaign members" })).toBeVisible();
  await expect(panel.getByRole("textbox", { name: "Invite email", exact: true })).toBeEditable();
  await expect(panel.getByRole("region", { name: "Organization invite roster" })).toBeVisible();
  await expect(panel.getByRole("region", { name: "Campaign Ownership" })).toBeVisible();
  expect([...downloads]).toEqual(["campaign-people-panels"]);

  await panel.getByRole("button", { name: /^Scenes\b/ }).click();
  await expect(panel.getByRole("list", { name: "Scene member delegations" })).toBeVisible();
  expect([...downloads]).toEqual(["campaign-people-panels", "scene-delegation-panel"]);
});

test("an open player seat can start a notebook after disconnecting without a prior visit or offline shortcut", async ({ page, context }) => {
  const marker = "offline-" + crypto.randomUUID();
  const sent = watchForSentText(page, marker);
  const scripts = new Set<string>();
  page.on("requestfinished", request => {
    const section = new URL(request.url()).pathname.match(/\/assets\/(journal-panel|personal-notebook-panel)-[\w-]+\.js$/)?.[1];
    if (section) scripts.add(section);
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Join as player" })).toBeVisible();
  expect([...scripts]).toEqual([]);
  await page.getByRole("button", { name: "Join as player" }).click();
  await expectEmberTable(page);
  await expect.poll(() => [...scripts].sort()).toEqual(["journal-panel", "personal-notebook-panel"]);

  const open = async () => {
    await selectInspectorPanel(page, "Journal");
    await page.getByRole("button", { name: "My notes", exact: true }).click();
    return page.getByRole("dialog", { name: "My notes" });
  };
  await context.setOffline(true);
  const editor = await open();
  await editor.getByLabel("Personal note", { exact: true }).fill(marker);
  await expect(editor).toContainText("Draft saved on this device");
  await context.setOffline(false);
  await page.reload();
  await expectEmberTable(page);
  await expect((await open()).getByLabel("Personal note", { exact: true })).toHaveValue(marker);
  expect(sent).toEqual([]);
});

test("a player's messages follow them to a second browser but private notes and drafts stay on the first", async ({ page, browser, baseURL }) => {
  const marker = "private-" + crypto.randomUUID();
  const published = "I took the brass key " + crypto.randomUUID().slice(0, 8);
  const sent = watchForSentText(page, marker);
  const other = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } });
  const notes = async (seat: Page) => {
    await selectInspectorPanel(seat, "Journal");
    await seat.getByRole("button", { name: "My notes", exact: true }).click();
    const panel = seat.getByRole("dialog", { name: "My notes" });
    const input = panel.getByRole("textbox", { name: "Personal note", exact: true });
    await expect(input).toBeVisible();
    return { panel, input, list: panel.getByRole("list", { name: "Personal notes" }) };
  };
  const join = async (seat: Page) => {
    await seat.goto("/");
    await seat.getByRole("button", { name: "Join as player" }).click();
    await expectEmberTable(seat);
    await selectInspectorPanel(seat, "Chat");
  };
  try {
    await join(page);
    await page.getByRole("textbox", { name: "Chat message", exact: true }).fill(published);
    await page.getByRole("button", { name: "Send chat command", exact: true }).click();
    await expect(page.getByLabel("Chat messages", { exact: true })).toContainText(published);
    const first = await notes(page);
    await expect(first.panel).toContainText("This sample opens a new notebook when the server restarts.");
    await first.input.fill(marker + " entry");
    await first.panel.getByRole("button", { name: "Add note" }).click();
    await first.input.fill(marker + " draft");
    await page.reload();
    await expectEmberTable(page);
    const restored = await notes(page);
    await expect(restored.list).toContainText(marker + " entry");
    await expect(restored.input).toHaveValue(marker + " draft");

    await join(other);
    await expect(other.getByLabel("Chat messages", { exact: true })).toContainText(published);
    const second = await notes(other);
    await expect(second.list.getByRole("listitem")).toHaveCount(0);
    await expect(second.input).toHaveValue("");
    expect(sent).toEqual([]);
  } finally {
    await other.close();
  }
});

test("the map stays usable while drawing settings load and scene comparison waits for Manage", async ({ page }) => {
  const downloads: string[] = [];
  page.on("request", request => {
    const section = new URL(request.url()).pathname.match(/\/assets\/(annotation-settings|scene-comparison-panel)-[\w-]+\.js$/)?.[1];
    if (section) downloads.push(section);
  });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const panel = page.getByRole("region", { name: "Annotation layers and history" });
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/assets/annotation-settings-*.js", async route => {
    await pending;
    await route.continue();
  });
  try {
    await page.goto("/");
    await button("Run as GM").click();
    await expectEmberTable(page);
    await expect(button("Drawing")).toBeVisible();
    expect(downloads).toEqual([]);

    await button("Drawing").click();
    await expect(panel.getByRole("status")).toContainText("Loading annotation settings");
    await expect.poll(() => downloads).toEqual(["annotation-settings"]);
    await button("Close annotation settings").click();
    await expect(panel).toBeHidden();
    await button("Select").click();
    await expect(button("Select")).toHaveAttribute("aria-pressed", "true");
  } finally {
    release();
  }

  await button("Drawing").click();
  await expect(panel.getByRole("group", { name: "Drawing tools" })).toBeVisible();
  await button("Select").click();
  expect(downloads).toEqual(["annotation-settings"]);
  await button("Manage").click();
  await page.getByRole("region", { name: "Manage workspace panel" }).getByRole("button", { name: /^Scenes\b/ }).click();
  await page.locator(".scene-settings-more > summary", { hasText: "Compare and history" }).click();
  await expect(page.getByRole("region", { name: "Scene state comparison" })).toBeVisible();
  expect(downloads).toEqual(["annotation-settings", "scene-comparison-panel"]);
});
