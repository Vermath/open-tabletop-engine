import { expect, test, type Page } from "@playwright/test";
import type { DiceRoll } from "../../packages/core/src/types.js";
import { capture } from "./map-drawing.js";
import { tableSeat } from "./table-seats.js";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });

async function submit(page: Page, action: () => Promise<unknown>) {
  const roll = page.waitForResponse((response) => response.url().endsWith("/dice/roll") && response.request().method() === "POST");
  await action();
  const response = await roll;
  expect(response.ok(), await response.text()).toBe(true);
  return response.json() as Promise<DiceRoll>;
}

async function inspect(page: Page, roll: DiceRoll) {
  const card = page.locator("#campaign-search-roll-" + roll.id);
  await card.locator(".chat-roll-summary").tap();
  await card.getByRole("button", { name: "Replay recorded roll" }).tap();
  await expect(card).toContainText("Replay matched total " + roll.total);
  return card;
}

test("a phone player explores successful faces, then posts and verifies a pool and signed dice", async ({ page }, info) => {
  test.setTimeout(100_000);
  await tableSeat(page, "player");
  await page.getByRole("button", { name: "Chat · full screen" }).tap();
  const toggle = page.getByRole("button", { name: /^(Show|Hide) dice$/ });
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") === "false") await toggle.tap();
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/dice/roll")) requests.push(request.postDataJSON().formula);
  });
  await page.getByRole("button", { name: "Explore dice odds" }).tap();
  const dialog = page.getByRole("dialog", { name: "Dice odds" });
  const formula = dialog.getByRole("textbox", { name: "Formula A", exact: true });
  await dialog.getByRole("button", { name: "Fate", exact: true }).tap();
  await expect(formula).toHaveValue("4dF");
  await expect(dialog).toContainText("50/81 exact chance");
  await expect(dialog).toContainText("equal chance");
  await dialog.getByRole("button", { name: "Pool", exact: true }).tap();
  await expect(formula).toHaveValue("6d10>=8");
  await expect(dialog).toContainText("8 or higher counts as one success");
  await expect(dialog.getByRole("spinbutton", { name: "Target total" })).toHaveValue("2");
  await expect(dialog).toContainText("23193/40000 exact chance");
  await capture(page, info, "pool-odds");
  await dialog.getByRole("button", { name: "Compare", exact: true }).tap();
  await expect(dialog.getByRole("textbox", { name: "Formula B", exact: true })).toHaveValue("7d10>=8");
  expect(await dialog.locator(".odds-content").evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  await dialog.getByRole("button", { name: "Use A in tray" }).tap();
  await expect(page.getByText("Possible successes: 0 to 6", { exact: true })).toBeVisible();
  expect(requests).toEqual([]);
  const pool = await submit(page, () => page.getByRole("button", { name: "Roll dice", exact: true }).tap());
  expect(pool.terms[0]?.success).toEqual({ comparison: "atLeast", target: 8 });
  expect(pool.total).toBe(pool.terms[0]!.kept!.filter((face) => face >= 8).length);
  await toggle.tap();
  const poolCard = await inspect(page, pool);
  await expect(poolCard).toContainText(pool.total + (pool.total === 1 ? " success" : " successes"));
  await capture(page, info, "pool-replay");
  await poolCard.locator(".chat-roll-summary").tap();

  const composer = page.getByRole("textbox", { name: "Chat message", exact: true });
  await composer.fill("/4dF+2");
  const fate = await submit(page, () => composer.press("Enter"));
  expect(fate.terms[0]).toMatchObject({ count: 4, sides: 3, fate: true });
  expect(fate.total).toBe(fate.terms[0]!.kept!.reduce((sum, value) => sum + value, 2));
  const card = await inspect(page, fate);
  await expect(card.locator(".chat-roll-dice")).toContainText("4dF");
  await capture(page, info, "fate-replay");
  expect(requests).toEqual(["6d10>=8", "4dF+2"]);
});
