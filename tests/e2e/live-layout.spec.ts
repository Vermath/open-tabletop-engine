import { randomUUID } from "node:crypto";
import { expect, test, type Locator } from "@playwright/test";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expectEmberTable, tableSeat } from "./table-seats.js";

async function expectEmptyComposerFits(composer: Locator) {
  await expect(composer).toBeInViewport();
  await expect(composer).toHaveValue("");
  await expect(composer).toHaveAttribute("placeholder", "Message…");
  await expect(composer).toHaveAccessibleDescription(/\[\[1d20\+2\]\].*\/gm secret.*\/w player message/);
  const overflow = await composer.evaluate(field => Math.max(
    field.scrollHeight - field.clientHeight, field.scrollWidth - field.clientWidth,
  ));
  expect(overflow, "the empty message hint fits without scrolling").toBeLessThanOrEqual(1);
}

test("pinning keeps a draft and a live second seat's chat beside actor controls", async ({ page, browser, baseURL }) => {
  test.setTimeout(90_000);
  const peer = await browser.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL! } });
  const player = await peer.newPage();
  try {
    await page.setViewportSize({ width: 1366, height: 810 });
    await tableSeat(page, "gm");
    await tableSeat(player, "player");
    await selectInspectorPanel(page, "Chat");
    const composer = page.getByRole("textbox", { name: "Chat message" });
    await composer.fill("Waiting for the rogue");
    await page.getByRole("button", { name: "Pin chat", exact: true }).click();
    await expect(page.getByRole("tab", { name: "Actors", exact: true })).toHaveAttribute("aria-selected", "true");
    const dock = page.locator("#table-chat-dock");
    await expect(dock.getByRole("textbox", { name: "Chat message" })).toHaveValue("Waiting for the rogue");
    await expect(page.getByRole("tab", { name: "Chat" })).toHaveCount(0);
    const splitter = page.getByRole("separator", { name: "Resize pinned chat" });
    await splitter.press("ArrowUp");
    await expect(splitter).toHaveAttribute("aria-valuenow", "47");
    await selectInspectorPanel(player, "Chat");
    const msg = "Rogue ready " + randomUUID().slice(0, 8);
    await player.getByRole("textbox", { name: "Chat message" }).fill(msg);
    await player.getByRole("button", { name: "Send chat command" }).click();
    await expect(dock.getByText(msg, { exact: true })).toBeInViewport();
    await page.reload();
    await expectEmberTable(page);
    await expect(splitter).toHaveAttribute("aria-valuenow", "47");
    await expect(dock.getByText(msg, { exact: true })).toBeVisible();
    await composer.fill("");
    await expectEmptyComposerFits(composer);
    await dock.getByRole("button", { name: "Unpin chat" }).click();
    await expect(page.getByRole("tab", { name: "Chat", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(splitter).toHaveCount(0);
    await page.getByRole("button", { name: "Hide dice", exact: true }).click();
    await expect(page.getByRole("form", { name: "Dice roller" })).toBeHidden();
    await expect(composer).toBeInViewport();
    await selectInspectorPanel(page, "Actors");
    await player.getByRole("textbox", { name: "Chat message" }).fill("@Demo GM second message " + msg);
    await player.getByRole("button", { name: "Send chat command" }).click();
    await expect(page.getByRole("tab", { name: /Chat \(1\)/ })).toBeVisible();
  } finally { await peer.close(); }
});

test("a phone player can use the full sheet, chat, split view and map", async ({ page }, info) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await tableSeat(page, "player");
  const scene = page.locator("#scene-workspace");
  await page.getByRole("button", { name: "Sheet · full screen" }).click();
  await expect(scene).toBeHidden();
  for (const width of [390, 320, 520, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const header = page.locator(".actor-identity");
    await expect(header.locator("h2")).toBeInViewport();
    expect((await header.locator("h2").boundingBox())!.width, "leave space for the actor's name").toBeGreaterThan(100);
    await expect(header.getByRole("button", { name: "Sheet", exact: true })).toBeInViewport();
    await expect(page.getByRole("region", { name: "Actor at a glance" })).toBeInViewport();
    expect(await header.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  }
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("phone-sheet.png") });
  await page.getByRole("button", { name: "Chat · full screen" }).click();
  const composer = page.getByRole("textbox", { name: "Chat message" });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expectEmptyComposerFits(composer);
  }
  await expect(page.getByRole("button", { name: "Pin chat" })).toHaveCount(0);
  const tray = page.getByRole("form", { name: "Dice roller" });
  const messages = page.getByRole("region", { name: "Chat messages" });
  await expect(tray).toBeVisible();
  await expect(tray.getByText("Dice notation")).toBeInViewport();
  expect(await tray.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
  expect(await messages.evaluate((node) => node.clientHeight)).toBeGreaterThan(120);
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("phone-open-tray.png") });
  await page.getByRole("button", { name: "Split view with Chat" }).click();
  await expect(scene).toBeVisible();
  await expect(page.getByRole("button", { name: "Show dice", exact: true })).toBeVisible();
  await expect(tray).toBeHidden();
  expect(await messages.evaluate((node) => node.clientHeight)).toBeGreaterThan(80);
  await expectEmptyComposerFits(composer);
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("phone-split-chat.png") });
  await page.getByRole("button", { name: "Show dice", exact: true }).click();
  await expect(tray.getByLabel("Dice formula", { exact: true })).toBeEditable();
  await page.getByRole("button", { name: "Hide dice", exact: true }).click();
  await page.getByRole("button", { name: "Hide inspector" }).click();
  await expect(page.getByRole("complementary", { name: "Inspector" })).toBeHidden();
  await expect(page.locator(".scene-board")).toBeInViewport();
});
