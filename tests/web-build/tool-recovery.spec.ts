import { expect, test } from "@playwright/test";
import { tableSeat } from "../e2e/table-seats.js";

test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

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
