import { expect, test } from "@playwright/test";
import { selectInspectorPanel } from "../e2e/inspector-navigation.js";
import { signedInStudio } from "../e2e/studio-fixtures.js";
import { tableSeat } from "../e2e/table-seats.js";

test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

test("a delayed first Agent download leaves typing in Chat and reopening restores initial focus", async ({ page }) => {
  await signedInStudio(page);
  await tableSeat(page, "gm");
  await selectInspectorPanel(page, "Chat");
  const chat = page.getByRole("textbox", { name: "Chat message", exact: true });
  const agent = page.getByRole("button", { name: "AI Agent", exact: true });
  const prompt = page.getByLabel("AI Agent prompt", { exact: true });
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const asset = "**/assets/ai-agent-panel-*.js";
  await page.route(asset, async route => { await hold; await route.continue(); });
  try {
    const loading = page.waitForRequest(asset);
    await agent.click();
    await loading;
    await chat.fill("/gm Keep this");
    await expect(chat).toBeFocused();
  } finally {
    release();
  }
  await expect(prompt).toBeEnabled();
  // Let the ready panel's deferred focus run before continuing the draft.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(chat).toBeFocused();
  await page.keyboard.type(" private");
  await expect(chat).toHaveValue("/gm Keep this private");
  await expect(prompt).toHaveValue("");
  await page.getByRole("button", { name: "Close AI Agent" }).click();
  await agent.click();
  await expect(prompt).toBeFocused();
});

for (const [name, chunk, close] of [
  ["AI Agent", "ai-agent-panel", "Close AI Agent"],
  ["Calibrate grid", "grid-calibration", "Close grid calibration"],
] as const) {
  test(`reopening ${name} after a failed download keeps the current workspace`, async ({ page }) => {
    const button = (label: string) => page.getByRole("button", { name: label, exact: true });
    await tableSeat(page, "gm");
    if (name === "Calibrate grid") await button("Prep").click();
    const start = await page.evaluate(() => performance.timeOrigin);
    // A module preload and the import itself can make separate requests.
    const asset = `**/assets/${chunk}-*.js`;
    await page.route(asset, route => route.abort("failed"));
    await button(name).click();
    const error = page.getByRole("alert").filter({ hasText: name });
    await expect(error).toBeInViewport();
    await page.unroute(asset);
    await error.getByRole("button", { name: "Close", exact: true }).click();
    await expect(button(name)).toHaveAttribute("aria-expanded", "false");
    await button(name).click();
    await expect(button(close)).toBeInViewport();
    await button(close).click();
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(start);
  });
}
