import { expect, test } from "@playwright/test";
import { capture } from "../e2e/map-drawing.js";

for (const viewport of [{ width: 1366, height: 810 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`play the local sample, start over and exit at ${viewport.width}px without a session`, async ({ page }, info) => {
    test.setTimeout(60_000);
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const artwork = new Set<string>();
    page.on("response", response => {
      const path = new URL(response.url()).pathname;
      if (path.endsWith(".webp") && response.ok()) artwork.add(path);
    });
    await page.goto("/");
    const enter = page.getByRole("button", { name: "Play the adventure" });
    await expect(enter).toBeInViewport({ ratio: 0.99 });
    await expect.poll(() => artwork.size).toBe(4);
    await capture(page, info, "vault-welcome");
    await page.evaluate(() => {
      localStorage.setItem("otte:selectedCampaignId", "previous-campaign");
      localStorage.setItem("otte:selectedSceneId", "previous-scene");
    });
    const requests: string[] = [];
    page.on("request", request => {
      if (request.url().includes("/api/")) requests.push(request.method() + " " + new URL(request.url()).pathname);
    });
    await enter.click();
    const guide = page.getByRole("region", { name: "Ember key adventure" });
    const token = page.locator('[data-token-id="tok_ember_vault_mira"]');
    await expect(token).toBeVisible();
    await expect(guide).toContainText("Open the south gate");
    await expect.poll(() => artwork.size).toBeGreaterThanOrEqual(10);
    const position = () => token.evaluate(element => (element as HTMLElement).style.top);
    const original = await position();
    const pick = guide.getByRole("button", { name: /Mira · Pick/ });
    await expect(pick).toBeInViewport({ ratio: .98 });
    await expect(guide).toBeInViewport({ ratio: .98 });
    await capture(page, info, "vault-start");
    await guide.getByRole("button", { name: "Hide adventure" }).click();
    await expect(pick).toHaveCount(0);
    await guide.getByRole("button", { name: "Show adventure" }).click();
    await pick.click();
    await expect(guide).toContainText(/Mira rolled \d+/);
    await guide.getByRole("button", { name: "Move Mira" }).click();
    await expect.poll(position).not.toBe(original);
    await capture(page, info, "vault-sentry");
    const distract = guide.getByRole("button", { name: /Valen · Distract/ });
    await expect(distract).toContainText("vs 11");
    await distract.click();
    await expect(guide).toContainText(/Valen rolled \d+/);
    if (await guide.getByRole("button", { name: "Move Valen" }).count()) {
      await guide.getByRole("button", { name: "Move Valen" }).click();
      await guide.getByRole("button", { name: /Mira · Disarm/ }).click();
    }
    await expect(guide).toContainText(/Ember key recovered|The vault sealed/);
    await capture(page, info, "vault-finish");
    await guide.getByRole("button", { name: "Play again" }).click();
    await guide.getByRole("button", { name: "Keep playing" }).click();
    await expect(guide).toContainText(/Ember key recovered|The vault sealed/);
    await guide.getByRole("button", { name: "Play again" }).click();
    await guide.getByRole("button", { name: "Reset demo" }).click();
    await expect(pick).toBeVisible();
    await expect.poll(position).toBe(original);
    expect(requests).toEqual([]);
    await page.getByRole("region", { name: "Demo mode" }).getByRole("button", { name: "Exit" }).click();
    await expect(enter).toBeVisible();
    expect(await page.evaluate(() => [
      localStorage.getItem("otte:selectedCampaignId"), localStorage.getItem("otte:selectedSceneId"),
      localStorage.getItem("otte:sessionTransport")
    ])).toEqual(["previous-campaign", "previous-scene", null]);
    expect(errors).toEqual([]);
  });
}
