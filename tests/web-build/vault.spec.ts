import { expect, test } from "@playwright/test";
import { capture } from "../e2e/map-drawing.js";

for (const viewport of [{ width: 1366, height: 810 }, { width: 1024, height: 768 }, { width: 768, height: 1024 }, { width: 844, height: 390 }, { width: 568, height: 320 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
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
    await expect(token).toBeInViewport({ ratio: .99 });
    await expect(page.getByText("Live to players")).toHaveCount(0);
    await expect(page.getByText("Local demo · Only in this tab")).toBeVisible();
    await expect(page.getByRole("heading", { name: "The Ember Vault", exact: true, level: 1 })).toBeVisible();
    await expect(page.getByLabel("Current campaign", { exact: true })).toHaveText("The Ember Vault");
    await expect(page.locator(".workspace-heading .eyebrow")).toHaveText("Generic Fantasy");
    const lead = page.locator('[data-token-id="tok_ember_vault_valen"]');
    await expect(lead).toHaveAttribute("aria-pressed", "true");
    if (viewport.width <= 900) {
      await page.getByRole("button", { name: "Show inspector" }).click();
      await expect(page.getByRole("heading", { name: "Valen Ash" })).toBeVisible();
      await expect(page.getByText("No linked token")).toHaveCount(0);
      await page.getByRole("button", { name: "Show scene" }).click();
    }
    await expect(guide).toContainText("Open the south gate");
    await expect.poll(() => artwork.size).toBeGreaterThanOrEqual(10);
    const position = () => token.evaluate(element => (element as HTMLElement).style.top);
    const original = await position();
    const pick = guide.getByRole("button", { name: /Mira · Pick/ });
    await expect(pick).toBeInViewport({ ratio: .98 });
    await expect(guide).toBeInViewport({ ratio: .98 });
    const objective = page.locator(".vault-objective");
    await expect(objective).toHaveAttribute("data-goal", "gate");
    await expect(guide.locator(".vault-hero img")).toHaveCount(2);
    await expect(objective.locator("span")).toBeInViewport({ ratio: .98 });
    await expect(lead).toBeInViewport({ ratio: .98 });
    const viewportFrame = page.locator(".scene-viewport");
    await expect.poll(() => viewportFrame.evaluate(element => {
      const board = element.querySelector(".scene-board")!.getBoundingClientRect();
      return board.height / element.clientHeight;
    })).toBeGreaterThan(viewport.width === 390 ? .85 : .45);
    await expect(page.getByRole("button", { name: "Manage", exact: true })).toBeInViewport({ ratio: .98 });
    await expect(guide.getByText("Open the south gate")).toBeVisible();
    const caption = guide.getByText("Open the south gate");
    expect(await caption.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(bounds.x + 6, bounds.y + bounds.height / 2));
    })).toBe(true);
    await capture(page, info, "vault-start");
    await guide.getByRole("button", { name: "Hide adventure" }).click();
    await expect(pick).toHaveCount(0);
    await expect(objective).toBeHidden();
    await expect(page.getByRole("group", { name: "Map tools" })).toBeVisible();
    await guide.getByRole("button", { name: "Show adventure" }).click();
    await pick.click();
    await expect(guide).toContainText(/Mira rolled \d+/);
    await expect(token).toHaveAttribute("aria-pressed", "true");
    await expect(objective).toHaveAttribute("data-goal", "move");
    await expect(objective.locator("polyline")).toBeVisible();
    await expect(objective.locator("span")).toBeInViewport({ ratio: .98 });
    await capture(page, info, "vault-path");
    await guide.getByRole("button", { name: "Move Mira" }).click();
    await expect(objective).toHaveAttribute("data-goal", "sentry");
    await expect.poll(position).not.toBe(original);
    await capture(page, info, "vault-sentry");
    const distract = guide.getByRole("button", { name: /Valen · Distract/ });
    await expect(distract).toContainText("vs 11");
    await distract.click();
    await expect(guide).toContainText(/Valen rolled \d+/);
    if (await guide.getByRole("button", { name: "Move Valen" }).count()) {
      await guide.getByRole("button", { name: "Move Valen" }).click();
      await expect(objective.locator("span")).toBeInViewport({ ratio: .98 });
      const disarm = guide.getByRole("button", { name: /Mira · Disarm/ });
      await expect(disarm).toBeInViewport({ ratio: .98 });
      await disarm.click();
    }
    await expect(guide).toContainText(/Ember key recovered|The vault sealed/);
    await expect(objective.locator("span")).toBeInViewport({ ratio: .98 });
    await expect(guide.getByRole("button", { name: "Play again" })).toBeInViewport({ ratio: .98 });
    await capture(page, info, "vault-finish");
    await guide.getByRole("button", { name: "See rolls" }).click();
    await expect(page.getByRole("tabpanel", { name: "Chat" })).toContainText("Ember key");
    await expect(page.locator(".chat-rail-stream")).toBeInViewport();
    await capture(page, info, "vault-rolls");
    if (viewport.width <= 900) await page.getByRole("button", { name: "Show scene" }).click();
    await expect(guide).toBeInViewport({ ratio: .98 });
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

test("compact landscape keeps the sentry miss and both ward actions in view, then See rolls reveals either ending", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 568, height: 320 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Play the adventure" }).click();
  const guide = page.getByRole("region", { name: "Ember key adventure" });
  const live = guide.locator('[aria-live="polite"][aria-atomic="true"]');
  const nativeRandom = await page.evaluateHandle(() => Math.random);
  async function roll(hero: RegExp, hit: boolean) {
    try {
      await page.evaluate(success => { Math.random = () => success ? 0.99 : 0; }, hit);
      await guide.getByRole("button", { name: hero }).click();
    } finally {
      await page.evaluate(original => { Math.random = original; }, nativeRandom);
    }
  }

  await roll(/Mira · Pick/, true);
  await guide.getByRole("button", { name: "Move Mira" }).click();
  await roll(/Valen · Distract/, false);
  const cost = "You slip past, but the sentry hears you. One more miss seals the vault.";
  await expect(live).toContainText(cost);
  const move = guide.getByRole("button", { name: "Move Valen" });
  await expect(move).toBeInViewport({ ratio: .98 });
  await move.click();
  await expect(live).toContainText("Misses 1/2");
  await expect(live).toContainText(cost + " Switch heroes to lower the target by 3.");
  for (const viewport of [{ width: 568, height: 320 }, { width: 640, height: 360 }]) {
    await page.setViewportSize(viewport);
    await expect(live).toBeInViewport({ ratio: .98 });
    await expect(guide.getByRole("button", { name: /Valen · Break the ward/ })).toBeInViewport({ ratio: .98 });
    await expect(guide.getByRole("button", { name: /Mira · Disarm/ })).toBeInViewport({ ratio: .98 });
    await expect(page.locator(".vault-objective span")).toBeInViewport({ ratio: .98 });
  }
  await roll(/Mira · Disarm/, true);
  await expect(live).toContainText("Ember key recovered");

  async function checkRollLog() {
    const seeRolls = guide.getByRole("button", { name: "See rolls" });
    const stream = page.getByRole("region", { name: "Chat messages" });
    const latest = stream.locator(".chat-roll-summary").last();
    const composer = page.getByRole("textbox", { name: "Chat message", exact: true });
    const showDice = page.getByRole("button", { name: "Show dice", exact: true });
    for (const viewport of [{ width: 915, height: 412 }, { width: 901, height: 390 }, { width: 932, height: 430 }, { width: 1024, height: 540 }]) {
      await page.setViewportSize(viewport);
      await seeRolls.click();
      await expect(showDice).toBeVisible();
      await expect(latest).toBeEnabled();
      await expect(latest).toBeInViewport({ ratio: .95 });
      await latest.click();
      await expect(latest).toHaveAttribute("aria-expanded", "true");
      await composer.fill("Keep this draft");
      await showDice.click();
      await page.getByRole("button", { name: "Hide dice", exact: true }).click();
      await showDice.click();
      await stream.evaluate(element => { element.scrollTop = 0; });
      await expect(latest).not.toBeInViewport({ ratio: .95 });
      await seeRolls.click();
      await expect(showDice).toBeVisible();
      await expect(latest).toBeInViewport({ ratio: .95 });
      await expect(composer).toHaveValue("Keep this draft");
      await latest.click();
      await expect(latest).toHaveAttribute("aria-expanded", "false");
    }
  }

  await checkRollLog();
  await guide.getByRole("button", { name: "Play again" }).click();
  await guide.getByRole("button", { name: "Reset demo" }).click();
  await roll(/Mira · Pick/, false);
  await guide.getByRole("button", { name: "Move Mira" }).click();
  await roll(/Valen · Distract/, false);
  await nativeRandom.dispose();
  await expect(live).toContainText("The vault sealed");
  await checkRollLog();
});
