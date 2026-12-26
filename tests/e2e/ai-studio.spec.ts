import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { expectCurrentCampaign, tableSeat, temporaryCampaign } from "./table-seats.js";

/** A signed-in server whose first draft waits until `finish` is called, so the page can be read while it works. */
async function studioServer(page: Page) {
  let finish = () => {};
  const waiting = new Promise<void>((resolve) => { finish = resolve; });
  const server = { finish, requests: [] as Record<string, unknown>[] };
  await page.route(/\/ai\/policy$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), enabled: true, status: "enabled", readinessIssues: [], provider: { configured: true, status: "configured", message: "Ready" } } });
  });
  await page.route(/\/ai\/sign-in$/, (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route(/\/ai\/models$/, (route) => route.fulfill({ json: { selectedModel: null, activeModel: "flagship", models: [{ id: "flagship", name: "Flagship", description: "", isDefault: true }, { id: "quick", name: "Quick", description: "", isDefault: false }] } }));
  await page.route(/\/ai\/encounter-design$/, async (route) => {
    server.requests.push(route.request().postDataJSON() as Record<string, unknown>);
    await waiting;
    await route.fulfill({ status: 502, json: { error: "ai_provider_error", message: "The model stopped answering." } });
  });
  return server;
}

test("a draft shows what it is doing, and a failure stays on screen with a way to try again", async ({ page }) => {
  const server = await studioServer(page);
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "AI Studio", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "AI model" })).toContainText("Latest from OpenAI (Flagship)");
  await page.getByRole("textbox", { name: "What should happen?" }).fill("Goblins hold the bridge");
  await page.getByRole("button", { name: "Draft Encounter", exact: true }).click();

  await expect(page.getByText("Designing the encounter and testing it against the party")).toBeInViewport();
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  server.finish();
  const again = page.getByRole("button", { name: "Try again", exact: true });
  await expect(again).toBeVisible();
  await again.click();
  await expect.poll(() => server.requests.length).toBe(2);
  expect(server.requests[1]).toMatchObject({ prompt: "Goblins hold the bridge" });
});

for (const [width, height] of [[916, 575], [390, 760]] as const) {
  test(`the page stays in its frame when the progress comes into view at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const server = await studioServer(page);
    server.finish();
    await tableSeat(page, "gm");
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    await page.getByRole("textbox", { name: "What should happen?" }).fill("Goblins hold the bridge");
    await page.getByRole("button", { name: "Draft Encounter", exact: true }).click();
    await expect(page.getByText("The model stopped answering.")).toBeInViewport();
    const stage = page.getByRole("region", { name: "AI Studio workspace" });
    const frame = await stage.evaluate((element) => {
      const workspace = element.closest(".workspace")!;
      return { moved: workspace.scrollTop, gap: Math.round(workspace.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom) };
    });
    expect(frame).toEqual({ moved: 0, gap: 0 });
  });
}

test("empty pages lead back to drafting, and the privacy choices save", async ({ page }) => {
  const server = await studioServer(page);
  server.finish();
  const name = "Empty studio " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    const pages = page.getByRole("navigation", { name: "AI Studio pages" });
    await pages.getByRole("button", { name: "Memory", exact: true }).click();
    await page.getByRole("button", { name: "Save some facts", exact: true }).click();
    await expect(pages.getByRole("button", { name: "Create", exact: true })).toHaveAttribute("aria-current", "page");

    await pages.getByRole("button", { name: /^Activity and privacy/ }).click();
    const privacy = page.getByRole("region", { name: "AI privacy" });
    const secrets = privacy.getByRole("checkbox", { name: /AI can read GM secrets/ });
    const before = await secrets.isChecked();
    for (const next of [!before, before]) {
      await secrets.setChecked(next);
      const saved = page.waitForResponse((response) => response.request().method() === "PATCH" && response.url().endsWith("/ai/policy"));
      await privacy.getByRole("button", { name: "Save", exact: true }).click();
      expect((await saved).ok()).toBe(true);
      await expect(secrets).toBeChecked({ checked: next });
      await expect(privacy).toHaveAttribute("aria-busy", "false");
    }
  } finally {
    await campaign.remove();
  }
});
