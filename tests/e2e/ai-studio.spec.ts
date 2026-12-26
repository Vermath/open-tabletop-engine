import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { expectCurrentCampaign, tableSeat, temporaryCampaign } from "./table-seats.js";

/** Sign-in and models are local stand-ins. Changes still go through the fixture API. */
async function signedInStudio(page: Page) {
  await page.route(/\/ai\/policy$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), enabled: true, status: "enabled", readinessIssues: [], provider: { configured: true, status: "configured", message: "Ready" } } });
  });
  await page.route(/\/ai\/sign-in$/, (route) => route.fulfill({ json: { signedIn: true } }));
  await page.route(/\/ai\/models$/, (route) => route.fulfill({ json: { selectedModel: null, activeModel: "flagship", models: [{ id: "flagship", name: "Flagship", description: "", isDefault: true }, { id: "quick", name: "Quick", description: "", isDefault: false }] } }));
}

/** A signed-in server whose first draft waits until `finish` is called, so the page can be read while it works. */
async function studioServer(page: Page) {
  await signedInStudio(page);
  let finish = () => {};
  const waiting = new Promise<void>((resolve) => { finish = resolve; });
  const server = { finish, requests: [] as Record<string, unknown>[] };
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

test("auto-approved Agent changes go straight to history and manual changes still wait", async ({ page }) => {
  await signedInStudio(page);
  const name = "Agent history " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    const decisions: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && /\/(?:proposals|ai\/memory)\/[^/]+\/(?:approve|apply)$/.test(request.url())) decisions.push(request.url());
    });
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    const open = page.getByRole("button", { name: "AI Agent", exact: true });
    const panel = page.getByRole("complementary", { name: "AI Agent" });
    const approval = panel.getByRole("combobox", { name: "AI Agent approval mode" });
    const prompt = panel.getByLabel("AI Agent prompt");
    const turn = async (mode: "manual" | "auto", text: string) => {
      await approval.selectOption(mode);
      await prompt.fill(text);
      const response = page.waitForResponse((result) => result.request().method() === "POST" && result.url().endsWith("/ai/threads"));
      await prompt.press("Control+Enter");
      const result = await response;
      expect(result.ok(), await result.text()).toBe(true);
      await expect(prompt).toBeEnabled();
      return (await result.json()).events as Array<{ type: string; proposalId?: string }>;
    };
    await open.click();
    const events = await turn("auto", "Create a prep proposal and save a memory.");
    const created = events.filter((event) => event.type === "proposal.created");
    expect(created).toHaveLength(1);
    expect(events.filter((event) => event.type === "proposal.applied")).toEqual([{ type: "proposal.applied", proposalId: created[0]!.proposalId }]);
    await expect(panel.locator(".ai-agent-proposal-row")).toHaveCount(0);
    await panel.getByRole("button", { name: "Close AI Agent" }).click();

    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    const pages = page.getByRole("navigation", { name: "AI Studio pages" });
    const review = pages.getByRole("button", { name: /^Review\b/ });
    const results = page.getByRole("region", { name: "AI results" });
    const card = results.getByRole("article");
    await expect(review).toHaveAccessibleName("Review");
    await review.click();
    await expect(results.getByText("Nothing needs review")).toBeVisible();
    await expect(card).toHaveCount(0);
    await results.getByRole("button", { name: "Applied 1" }).click();
    await expect(card).toContainText("Codex Loopback Proposal");
    await expect(card.getByRole("button", { name: "Use this" })).toHaveCount(0);
    await expect(card.getByRole("button", { name: "Undo" })).toBeEnabled();
    await card.getByText("See every change").click();
    await expect(card).toContainText("Current applied");
    await expect(card).not.toContainText(/Awaiting review|Applied after review/);
    await card.getByRole("button", { name: "Undo", exact: true }).click();
    await card.getByRole("button", { name: "Yes, undo it" }).click();
    await expect(card).toHaveCount(0);
    await results.getByRole("button", { name: "All 1" }).click();
    await expect(card).toContainText("Undone");
    await card.getByText("See every change").click();
    await expect(card).toContainText("Current reverted");
    await expect(card).not.toContainText("Awaiting review");
    await pages.getByRole("button", { name: "Memory", exact: true }).click();
    const memory = page.getByRole("region", { name: "What AI remembers" });
    await expect(memory).toContainText("obsidian key");
    await expect(memory).toContainText("AI uses this");
    await expect(memory.getByRole("button", { name: "Approve" })).toHaveCount(0);
    expect(decisions).toEqual([]);

    await open.click();
    const manual = await turn("manual", "Create another prep proposal.");
    expect(manual.some((event) => event.type === "proposal.applied")).toBe(false);
    await expect(panel.locator(".ai-agent-proposal-row")).toHaveCount(1);
    await panel.getByRole("button", { name: "Close AI Agent" }).click();
    await expect(review).toHaveAccessibleName("Review 1");
    await review.click();
    await expect(results.getByRole("button", { name: "Waiting for you 1" })).toHaveAttribute("aria-pressed", "true");
    await expect(card).toHaveCount(1);
    await card.getByRole("button", { name: "Use this" }).click();
    await expect(results.getByText("Nothing needs review")).toBeVisible();
    await expect(card).toHaveCount(0);
    expect(decisions).toHaveLength(2);
    await results.getByRole("button", { name: "Applied 1" }).click();
    await expect(card).toHaveCount(1);
    await results.getByRole("button", { name: "All 2" }).click();
    await expect(card).toHaveCount(2);
  } finally {
    await campaign.remove();
  }
});

test("an automatic encounter waits for artwork without asking for a second decision", async ({ page }) => {
  await signedInStudio(page);
  let release = () => {};
  const painting = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/ai\/generate-map-asset$/, async (route) => {
    await painting;
    await route.fulfill({ status: 502, json: { error: "ai_provider_error", message: "Map generation failed." } });
  });
  const name = "Automatic encounter " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    await page.getByRole("switch", { name: /^Auto-approve/ }).check();
    await page.getByRole("textbox", { name: "What should happen?" }).fill("Goblins hold the bridge");
    await page.getByRole("checkbox", { name: /^Paint the monsters/ }).uncheck();
    const map = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/ai/generate-map-asset"));
    await page.getByRole("button", { name: "Draft Encounter", exact: true }).click();
    await map;
    const pages = page.getByRole("navigation", { name: "AI Studio pages" });
    const review = pages.getByRole("button", { name: /^Review\b/ });
    await expect(review).toHaveAccessibleName("Review");
    await expect(pages.getByRole("button", { name: "Memory", exact: true })).toBeVisible();
    await review.click();
    await expect(page.locator(".ai-proposal-card")).toHaveCount(0);
    await page.getByRole("button", { name: "AI Agent", exact: true }).click();
    await expect(page.locator(".ai-agent-proposal-row")).toHaveCount(0);
    await page.getByRole("button", { name: "Close AI Agent" }).click();

    // The draft is usable without its map. Retrying the map must remain possible.
    const applied = page.waitForResponse((response) => response.request().method() === "POST" && /\/proposals\/[^/]+\/apply$/.test(response.url()));
    const kept = page.waitForResponse((response) => response.request().method() === "POST" && /\/ai\/memory\/[^/]+\/approve$/.test(response.url()));
    release();
    expect((await applied).ok()).toBe(true);
    expect((await kept).ok()).toBe(true);
    await pages.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("button", { name: "Paint the map again" })).toBeVisible();
    await expect(page.getByText("On your table", { exact: true })).toBeVisible();
    await expect(review).toHaveAccessibleName("Review");
    await expect(pages.getByRole("button", { name: "Memory", exact: true })).toBeVisible();
    await review.click();
    await expect(page.getByText("Nothing needs review")).toBeVisible();
    await expect(page.getByRole("button", { name: "Applied 1" })).toBeVisible();
  } finally {
    release();
    await campaign.remove();
  }
});
