import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { openBoardActions } from "./hotbar";
import type { Token } from "../../packages/core/src/types.js";
import { openTable, test } from "./active-scene-fixture.js";

const api = "http://127.0.0.1:" + (process.env.OTTE_E2E_API_PORT ?? 4100) + "/api/v1";
const origin = "http://127.0.0.1:" + (process.env.OTTE_E2E_WEB_PORT ?? 5174);

test("the map remembers ground across a reconnect while live sight still conceals the sentry", async ({ page, browser, request, activeTestScene }) => {
  test.setTimeout(100_000);
  const url = api + "/scenes/" + activeTestScene.id;
  const gm = { "x-user-id": "usr_demo_gm" };
  async function piece(name: string, x: number, controlled: boolean) {
    const revision = (await (await request.get(url, { headers: gm })).json()).updatedAt;
    const response = await request.post(url + "/tokens", {
      headers: { ...gm, "idempotency-key": randomUUID() },
      data: { name, x, y: 300, width: 50, height: 50, ownerUserIds: controlled ? ["usr_demo_player"] : [],
        visionEnabled: controlled, visionRadius: controlled ? 80 : 0, expectedUpdatedAt: revision },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json() as Promise<Token>;
  }
  const explorer = await piece("Ridge walker", 350, true);
  const sentry = await piece("Sentry", 300, false);
  await openTable(page, activeTestScene.name);
  const dialog = page.getByRole("dialog", { name: "Map memory", exact: true });
  const save = dialog.getByRole("button", { name: "Save map memory" });
  const accept = dialog.getByRole("checkbox", { name: /Clear everyone's discoveries/ });
  async function open() {
    await page.locator("details.tool-more summary").click();
    await page.locator(".tool-more-panel").getByRole("button", { name: "Map memory" }).click();
    await expect(dialog).toBeVisible();
  }
  await open();
  await expect(dialog.getByRole("radio", { name: "Off" })).toBeChecked();
  await dialog.getByRole("radio", { name: "Each player" }).check();
  await expect(dialog).toContainText("Unvisited ground goes dark");
  await save.click();
  await expect(dialog).toHaveCount(0);

  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: { Origin: origin } });
  try {
    const player = await context.newPage();
    const board = await openTable(player, activeTestScene.name, true);
    const walker = board.locator('button[data-token-id="' + explorer.id + '"]');
    const guard = board.locator('button[data-token-id="' + sentry.id + '"]');
    const memory = board.locator(".remembered-map");
    const toggle = player.getByRole("button", { name: /My map · Show explored ground/ });
    await expect(player.getByRole("button", { name: "Map memory", exact: true })).toHaveCount(0);
    await expect(guard).toBeVisible();
    await expect(toggle).toHaveCount(0);
    await walker.press("ArrowRight");
    await expect(guard).toHaveCount(0);
    await expect(memory).toHaveCount(1);
    await openBoardActions(player);
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await toggle.click();
    await expect(memory).toHaveCount(0);
    await expect(guard).toHaveCount(0);
    const presentation = await player.evaluate(() => Object.entries(localStorage)
      .filter(([key]) => key.includes("otte:preference:map-memory:")).map(([, value]) => value));
    expect(presentation).toEqual(["true"]);
    await player.reload();
    await player.getByRole("button", { name: "Live Table", exact: true }).click();
    const show = player.getByRole("button", { name: "Show scene", exact: true });
    if (await show.isVisible()) await show.click();
    await openBoardActions(player);
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(memory).toHaveCount(0);
    await toggle.click();
    await expect(memory).toHaveCount(1);
    await expect(guard).toHaveCount(0);

    await open();
    await dialog.getByRole("radio", { name: "Party map" }).check();
    await expect(save).toBeDisabled();
    await accept.check();
    await save.click();
    await expect(dialog).toHaveCount(0);
    await expect(memory).toHaveCount(0);
    await walker.press("ArrowRight");
    await openBoardActions(player);
    await expect(player.getByRole("button", { name: /Party map · Show explored ground/ })).toHaveAttribute("aria-pressed", "true");
    await expect(memory).toHaveCount(1);

    await open();
    await dialog.getByRole("button", { name: "Clear map" }).click();
    await accept.check();
    await dialog.getByRole("button", { name: "Clear discoveries" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(memory).toHaveCount(0);
    await expect(guard).toHaveCount(0);
    await open();
    await dialog.getByRole("radio", { name: "Off" }).check();
    await expect(dialog.getByRole("alert")).toContainText("reveal the entire map");
    await accept.check();
    await save.click();
    await expect(dialog).toHaveCount(0);
    await expect(guard).toBeVisible();
  } finally {
    await context.close();
  }
});
