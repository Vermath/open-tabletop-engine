import { expect, test, type Page } from "@playwright/test";
import { selectInspectorPanel } from "../e2e/inspector-navigation.js";
import { expectEmberTable } from "../e2e/table-seats.js";

test("two fresh profiles share only the disposable sample game", async ({ page: gm, browser, baseURL }, info) => {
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
    await shot(page, playerView ? "choose-phone" : "choose");
    await page.getByRole("button", { name: playerView ? "Join as player" : "Run as GM" }).click();
    await expectEmberTable(page);
    const board = page.getByRole("group", { name: "Vault Entry interactive battle map" });
    await expect(board.locator(".token-image")).toHaveCount(playerView ? 2 : 5);
    await expect.poll(() => board.locator(".scene-map, .token-image").evaluateAll((images: HTMLImageElement[]) =>
      images.filter(image => image.complete && image.naturalWidth).length)).toBe(playerView ? 3 : 6);
    await shot(page, playerView ? "player" : "gm");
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
