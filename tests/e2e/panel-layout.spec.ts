import { expect, test, type Locator, type Page } from "@playwright/test";
import { signedInStudio } from "./studio-fixtures.js";
import { sceneTab, tableSeat, temporaryCampaign } from "./table-seats.js";

test.use({ serviceWorkers: "block", reducedMotion: "reduce" });

const button = (page: Page | Locator, name: string) => page.getByRole("button", { name, exact: true });

async function openUtility(page: Page, label: string) {
  if (!await button(page, label).isVisible()) await button(page, "Tools").click();
  await button(page, label).click();
}

async function expectInFrame(panel: Locator) {
  await expect.poll(() => panel.evaluate(node => {
    const box = node.getBoundingClientRect();
    return box.left >= 0 && box.top >= 0 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1 &&
      node.scrollWidth <= node.clientWidth + 1;
  })).toBe(true);
}

test("Agent keeps the reader in history through late updates and follows explicit sends and reopening", async ({ page }) => {
  test.setTimeout(60_000);
  await signedInStudio(page);
  let releaseReply!: () => void;
  let releasePolicy!: () => void;
  const reply = new Promise<void>(resolve => { releaseReply = resolve; });
  const policy = new Promise<void>(resolve => { releasePolicy = resolve; });
  let turns = 0;
  await page.route(/\/ai\/threads$/, async route => {
    if (route.request().method() !== "POST") return route.fallback();
    const turn = ++turns;
    if (turn === 2) await reply;
    await route.fulfill({ json: {
      thread: { id: "answer-" + turn, status: "completed", updatedAt: new Date().toISOString() },
      events: [], assistantMessage: ("Watch the gate.\n").repeat(40) + "End of reply " + turn,
    } });
  });
  const agent = page.getByRole("complementary", { name: "AI Agent" });
  const prompt = agent.getByLabel("AI Agent prompt");
  const feed = agent.getByLabel("AI Agent messages");
  const atLatest = () => expect.poll(() => feed.evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThan(3);
  async function readEarlier() {
    await atLatest();
    await expect.poll(() => feed.evaluate(node => node.scrollTop)).toBeGreaterThan(100);
    await feed.press("Home");
    await expect.poll(() => feed.evaluate(node => node.scrollTop)).toBe(0);
  }
  try {
    await tableSeat(page, "gm");
    await openUtility(page, "AI Agent");
    await prompt.fill("Describe the guard patrol.");
    await prompt.press("Control+Enter");
    await expect(feed).toContainText("End of reply 1");
    await readEarlier();

    await prompt.fill("Describe the next watch.");
    await button(agent, "Send").click();
    await expect(prompt).toBeDisabled();
    await readEarlier();
    releaseReply();
    await expect(feed).toContainText("End of reply 2");
    await expect(prompt).toBeEnabled();
    await expect.poll(() => feed.evaluate(node => node.scrollTop)).toBe(0);

    await prompt.fill("Where are the sentries?");
    await prompt.press("Control+Enter");
    await expect(feed).toContainText("End of reply 3");
    await readEarlier();
    await button(agent, "Close AI Agent").click();
    await page.route(/\/ai\/policy$/, async route => { await policy; await route.fallback(); });
    await openUtility(page, "AI Agent");
    await expect(prompt).toBeDisabled();
    await readEarlier();
    releasePolicy();
    await expect(prompt).toBeEnabled();
    await expect.poll(() => feed.evaluate(node => node.scrollTop)).toBe(0);
  } finally {
    releaseReply();
    releasePolicy();
  }
});

test("desktop panel preferences survive rotation and a keyboard reset restores the agent", async ({ page }) => {
  test.setTimeout(60_000);
  const desktop = { width: 1920, height: 1080 };
  const laptop = { width: 1024, height: 768 };
  await page.setViewportSize(desktop);
  await signedInStudio(page);
  await page.route(/\/ai\/threads$/, route => route.request().method() !== "POST" ? route.fallback() : route.fulfill({ json: {
    thread: { id: "thr_test", status: "completed" }, events: [], assistantMessage: "Watch the gate.\n".repeat(30),
  } }));
  await tableSeat(page, "gm");
  await openUtility(page, "AI Agent");
  const agent = page.getByRole("complementary", { name: "AI Agent" });
  const prompt = agent.getByLabel("AI Agent prompt");
  const feed = agent.getByLabel("AI Agent messages");
  const resize = button(agent, "Resize AI Agent panel");
  await prompt.fill("Who guards the vault?");
  await prompt.press("Control+Enter");
  await expect(feed).toContainText("Watch the gate.");
  await prompt.fill("An unfinished question");
  const original = (await agent.boundingBox())!;
  const header = (await agent.locator(".floating-panel-header").boundingBox())!;
  await page.mouse.move(header.x + 50, header.y + 20);
  await page.mouse.down();
  await page.mouse.move(header.x - 100, header.y - 60);
  await page.mouse.up();
  await resize.press("ArrowRight");
  const preferred = (await agent.boundingBox())!;
  expect(preferred.x).toBeLessThan(original.x);
  expect(preferred.width).toBeGreaterThan(original.width);
  for (const view of [laptop, { width: 412, height: 915 }, { width: 915, height: 412 }, { width: 844, height: 390 }, { width: 568, height: 320 }]) {
    await page.setViewportSize(view);
    await expectInFrame(agent);
    for (const target of [button(agent, "Close AI Agent"), prompt, button(agent, "Send")]) {
      await expect(target).toBeInViewport({ ratio: 0.99 });
    }
    await expect.poll(() => feed.evaluate(node => node.clientHeight)).toBeGreaterThanOrEqual(100);
    await expect.poll(() => feed.evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThan(3);
    await expect(prompt).toHaveValue("An unfinished question");
  }
  const compactHeight = (await feed.boundingBox())!.height;
  await button(agent, "Expand conversation").click();
  await expect.poll(() => feed.evaluate(node => node.clientHeight)).toBeGreaterThan(compactHeight);
  await expect(button(agent, "Send")).toBeInViewport({ ratio: 0.99 });
  await feed.press("Home");
  await expect.poll(() => feed.evaluate(node => node.scrollTop)).toBe(0);
  await button(agent, "Exit reading view").click();
  await expect.poll(() => feed.evaluate(node => node.scrollTop)).toBe(0);
  await page.setViewportSize(desktop);
  await expect.poll(() => agent.boundingBox()).toEqual(preferred);
  await resize.press("Home");
  await expect.poll(() => agent.boundingBox()).toEqual(original);
  await button(agent, "Close AI Agent").click();

  await openUtility(page, "Soundboard");
  const soundboard = page.getByRole("complementary", { name: "Soundboard" });
  await button(soundboard, "Tracks").click();
  await page.setViewportSize(laptop);
  await expectInFrame(soundboard);
  await button(soundboard, "Close soundboard").click();

  await page.setViewportSize(desktop);
  await page.getByRole("region", { name: "Party" }).getByRole("button")
    .filter({ has: page.getByText("Valen Ash", { exact: true }) }).click();
  await button(page, "Sheet").click();
  const sheet = page.getByRole("dialog", { name: "Valen Ash" });
  await expect(sheet).toBeVisible();
  const sheetPreference = await sheet.boundingBox();
  for (const view of [laptop, { width: 844, height: 390 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(view);
    await expectInFrame(sheet);
    // A sheet can fit the viewport while the bottom navigation covers its controls.
    await expect.poll(() => sheet.evaluate(node => {
      const rail = document.querySelector(".shell > .rail")!;
      return node.getBoundingClientRect().bottom <= rail.getBoundingClientRect().top;
    })).toBe(true);
    if (view === laptop) await button(sheet, "Resize character sheet").click({ trial: true });
  }
  await page.setViewportSize(desktop);
  await expect.poll(() => sheet.boundingBox()).toEqual(sheetPreference);
  await button(sheet, "Close full character sheet").click();
});

test("a short character creator scrolls its choices and leaves the exits and steps in place", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await tableSeat(page, "gm");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: "Command palette search" });
  await search.fill("Create a character");
  await search.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Character creator" });
  await expect(dialog.getByRole("heading", { name: "Create a character" })).toBeFocused();
  const steps = dialog.getByRole("combobox", { name: "Creator steps" });
  const body = dialog.locator(".creator-main");
  await expect(steps.locator("option:checked")).toHaveText("Step 1 of 7 · Class");
  for (const action of ["Next", "Back"]) {
    await body.evaluate(node => { node.scrollTop = node.scrollHeight; });
    await expect(steps).toBeInViewport({ ratio: 0.99 });
    await expect(button(dialog, "Close character creator")).toBeInViewport({ ratio: 0.99 });
    await button(dialog, action).click();
    await expect.poll(() => dialog.evaluate(node => [node.scrollTop, node.querySelector(".creator-main")!.scrollTop])).toEqual([0, 0]);
  }
  await steps.selectOption("Background");
  await expect(dialog.getByRole("heading", { name: "Choose a background" })).toBeInViewport();
  await steps.selectOption("Finish");
  await page.setViewportSize({ width: 390, height: 844 });
  const name = dialog.getByRole("textbox", { name: "Character name" });
  await name.focus();
  await page.setViewportSize({ width: 390, height: 360 });
  await expect.poll(() => name.evaluate(input => {
    const field = input.getBoundingClientRect();
    const pane = input.closest(".creator-main")!.getBoundingClientRect();
    return field.top >= pane.top && field.bottom <= pane.bottom;
  })).toBe(true);
  await expect(name).toBeFocused();
});

test("Studio wraps every page label and keeps keyboard focus above the action at larger text sizes", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signedInStudio(page);
  await tableSeat(page, "gm");
  await button(page, "AI Studio").click();
  const stage = page.getByRole("region", { name: "AI Studio workspace" });
  const prompt = stage.getByLabel("What should happen?");
  await expect(stage.getByRole("switch", { name: /^Auto-approve/ })).toBeVisible();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
    await page.evaluate(scale => { document.documentElement.dataset.textSize = scale; }, width === 320 ? "normal" : "largest");
    await expect.poll(() => stage.locator(".ai-view-tabs button").evaluateAll(items => items.every(item =>
      item.scrollWidth <= item.clientWidth && item.scrollHeight <= item.clientHeight))).toBe(true);
    await expectInFrame(stage);
    const header = stage.getByRole("heading", { name: "What should happen?" });
    expect((await header.boundingBox())!.y).toBeLessThan((await button(stage, "Draft Encounter").boundingBox())!.y);
    await prompt.focus();
    await expectFieldVisible(stage, prompt);
  }
  await stage.getByRole("button", { name: /^Sound\b/ }).click();
  await expect(button(stage, "Change task")).toBeVisible();
  for (const label of ["Sound description", "Sound name", "Duration (seconds)"]) {
    const field = stage.getByLabel(label);
    await field.focus();
    await expectFieldVisible(stage, field);
  }
  await expect(button(stage, "Generate Sound")).toBeInViewport({ ratio: 0.99 });
  await button(stage, "Change task").click();
  await expect(stage.getByRole("button", { name: /^Encounter\b/ })).toBeVisible();
});

test("Studio keeps the focused sound input above a keyboard that leaves no room for its label", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signedInStudio(page);
  await tableSeat(page, "gm");
  await button(page, "AI Studio").click();
  const stage = page.getByRole("region", { name: "AI Studio workspace" });
  await stage.getByRole("button", { name: /^Sound\b/ }).click();
  await page.evaluate(() => { document.documentElement.dataset.textSize = "largest"; });
  const name = stage.getByLabel("Sound name");
  await name.focus();
  // Model the visual viewport changing while the layout viewport stays put.
  await page.evaluate(() => {
    const viewport = window.visualViewport!;
    Object.defineProperty(viewport, "height", { configurable: true, value: 185 });
    viewport.dispatchEvent(new Event("resize"));
  });
  for (const field of [name, stage.getByLabel("Duration (seconds)")]) {
    await field.focus();
    await expect.poll(() => field.evaluate(input => {
      const box = input.getBoundingClientRect();
      const pane = input.closest(".ai-studio-stage")!.getBoundingClientRect();
      return input === document.activeElement && box.top >= pane.top - 1 && box.bottom <= window.visualViewport!.height + 1;
    })).toBe(true);
  }
});

test.describe("Studio on a touch phone", () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 } });

  test("keeps the field visible with scene tabs and late model details, then restores navigation", async ({ page }) => {
    await signedInStudio(page);
    let releaseModels!: () => void;
    const models = new Promise<void>(resolve => { releaseModels = resolve; });
    await page.route(/\/ai\/models$/, async route => {
      await models;
      await route.fulfill({ json: {
        selectedModel: "quick", activeModel: "quick",
        models: [{ id: "quick", name: "Quick", isDefault: false, description: "A faster model for short prompts and previews. ".repeat(3) }],
      } });
    });
    const campaign = await temporaryCampaign(page, "Studio keyboard " + crypto.randomUUID().slice(0, 8), "dnd-5e-srd");
    try {
      const current = await page.request.get(campaign.url);
      await expect(current).toBeOK();
      await expect(await page.request.post(campaign.url + "/scenes", {
        headers: { "idempotency-key": crypto.randomUUID() },
        data: { name: "Ferry hall", folder: "ai/encounters", active: false, width: 900, height: 600, gridSize: 50, expectedUpdatedAt: (await current.json()).updatedAt },
      })).toBeOK();
      await page.goto(campaign.live);
      await button(page, "AI Studio").tap();
      const stage = page.getByRole("region", { name: "AI Studio workspace" });
      const scene = sceneTab(page, "Ferry hall");
      await expect(scene).toBeVisible();
      await stage.getByRole("button", { name: /^Sound\b/ }).tap();
      await page.evaluate(() => { document.documentElement.dataset.textSize = "largest"; });
      const name = stage.getByLabel("Sound name");
      await name.tap();
      await page.evaluate(() => {
        const viewport = window.visualViewport!;
        Object.defineProperty(viewport, "height", { configurable: true, value: 185 });
        viewport.dispatchEvent(new Event("resize"));
      });
      const aboveKeyboard = (field: Locator) => expect.poll(() => field.evaluate(input => {
        const box = input.getBoundingClientRect();
        const pane = input.closest(".ai-studio-stage")!.getBoundingClientRect();
        return input === document.activeElement && box.top >= pane.top - 1 && box.bottom <= window.visualViewport!.height + 1;
      })).toBe(true);
      await aboveKeyboard(name);
      releaseModels();
      await expect(stage.getByLabel("AI model")).toHaveAttribute("aria-busy", "false");
      await aboveKeyboard(name);
      for (const label of ["Sound description", "Duration (seconds)"]) {
        const field = stage.getByLabel(label);
        await field.focus();
        await aboveKeyboard(field);
      }
      await page.evaluate(() => {
        const viewport = window.visualViewport!;
        Reflect.deleteProperty(viewport, "height");
        viewport.dispatchEvent(new Event("resize"));
      });
      await expect(scene).toBeVisible();
      await expectFieldVisible(stage, stage.getByLabel("Duration (seconds)"));
    } finally {
      releaseModels();
      await campaign.remove();
    }
  });
});

async function expectFieldVisible(stage: Locator, field: Locator) {
  await expect.poll(async () => {
    const input = (await field.boundingBox())!;
    const bounds = (await stage.boundingBox())!;
    const action = (await stage.locator(".ai-submit").boundingBox())!;
    return input.y >= bounds.y && input.y + input.height <= Math.min(bounds.y + bounds.height, action.y) + 1;
  }).toBe(true);
}
