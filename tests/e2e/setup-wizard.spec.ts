import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { expectCurrentCampaign, tableSeat, temporaryCampaign } from "./table-seats.js";

/** The seeded server, as it looks before anyone has decided about AI. Saving goes to the real API. */
async function undecidedServer(page: Page) {
  const server = { decided: false, signedIn: false, scopes: undefined as string[] | undefined, codes: 0 };
  await page.route(/\/campaigns\/[^/]+\/ai\/policy$/, async (route) => {
    const saving = route.request().method() === "PATCH";
    const response = await route.fetch();
    if (saving && response.ok()) {
      server.decided = true;
      server.scopes = route.request().postDataJSON().contextScopes;
    }
    const policy = await response.json();
    await route.fulfill({ response, json: { ...policy, provider: { configured: true, status: "configured", message: "Ready" },
      ...(server.decided ? {} : { enabled: false, status: "unsafe_configuration", readinessIssues: ["Campaign AI policy must be explicitly reviewed before production use."] }) } });
  });
  await page.route(/\/campaigns\/[^/]+\/ai\/sign-in$/, (route) => route.fulfill({ json: { signedIn: server.signedIn } }));
  await page.route(/\/admin\/ai\/sign-in$/, (route) => route.fulfill({ json: server.signedIn ? { signedIn: true }
    : { signedIn: false, codexAuth: { type: "chatgptDeviceCode", loginId: "login", verificationUrl: "https://auth.openai.test/codex/device", userCode: `WXYZ-000${++server.codes}` } } }));
  return server;
}

const wizard = (page: Page, title: string) => page.getByRole("dialog", { name: title, exact: true });

test("Thistlewick turns on AI from its banner, survives a reload and invites a player", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const server = await undecidedServer(page);
  const name = "Wizard " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    const banner = page.getByRole("status", { name: "AI availability" });
    await expect(banner).toContainText("AI isn't set up yet");
    await banner.getByRole("button", { name: "Set up AI" }).click();

    const ai = wizard(page, "Turn on AI?");
    await expect(ai.getByRole("heading", { name: "Turn on AI?" })).toBeFocused();
    await expect(ai.getByRole("button", { name: "Turn on AI" })).toBeDisabled();
    await ai.getByRole("radio", { name: /^Only what players can see/ }).check();
    await ai.getByRole("button", { name: "Turn on AI" }).click();

    const openai = wizard(page, "Sign in to OpenAI");
    await expect(openai).toContainText("WXYZ-000");
    expect(server.scopes).toEqual(["public"]);
    await page.reload();
    await expectCurrentCampaign(page, name);
    const current = await page.request.get(campaign.url);
    await expect(current).toBeOK();
    const privateMemory = await page.request.post(campaign.url + "/ai/memory/extract", {
      headers: { "idempotency-key": randomUUID() },
      data: { sourceText: "A GM secret", visibility: "gm_only", expectedUpdatedAt: (await current.json()).updatedAt },
    });
    expect(privateMemory.status()).toBe(403);
    expect(await privateMemory.json()).toMatchObject({ error: "ai_context_scope_denied" });
    await expect(openai).toContainText("WXYZ-000");
    expect(await openai.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    server.signedIn = true;
    await expect(openai).toContainText("AI is ready", { timeout: 10_000 });
    await openai.getByRole("button", { name: "Continue" }).click();

    const party = wizard(page, "Gather your party");
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(party.getByRole("button", { name: "Invite players later" })).toBeInViewport({ ratio: 0.99 });
    await expect(party.getByRole("button", { name: "Close setup" })).toBeInViewport({ ratio: 0.99 });
    expect(await party.locator(".wizard-speech p").evaluate(element => element.clientWidth)).toBeGreaterThan(250);
    await party.getByRole("button", { name: "Make an invite link" }).click();
    await expect(party.getByRole("textbox", { name: "Invite link 1" })).toHaveValue(/\/join\?invite=/);
    await party.getByRole("button", { name: "Continue" }).click();

    const done = wizard(page, "Your table is ready");
    await expect(done).toContainText("AI is on");
    await expect(done).toContainText("1 invite link made");
    await expect(done.getByRole("button", { name: "Open the table" })).toBeInViewport({ ratio: 0.99 });
    await done.getByRole("button", { name: "Open the table" }).click();
    await expect(done).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    await expect(page.getByRole("button", { name: "Draft Encounter", exact: true })).toBeVisible();
    await expect(banner).toHaveCount(0);
  } finally {
    await campaign.remove();
  }
});

test("he speaks a letter at a time, can be muted, and stands still when asked", async ({ page }) => {
  await undecidedServer(page);
  await page.addInitScript(() => {
    const audio = window as unknown as { syllables: number };
    audio.syllables = 0;
    const create = AudioContext.prototype.createBiquadFilter;
    AudioContext.prototype.createBiquadFilter = function () { audio.syllables += 1; return create.call(this); };
  });
  const syllables = () => page.evaluate(() => (window as unknown as { syllables: number }).syllables);
  await tableSeat(page, "gm");
  // An open mouth may only last 30 ms. Count transitions in the page so
  // Playwright's polling interval cannot miss a complete speaking gesture.
  const gestures = await page.evaluateHandle(() => {
    let openings = 0;
    const observer = new MutationObserver((records) => {
      for (const { target } of records) {
        if (target instanceof Element && target.matches('.setup-wizard-dialog[open] .wizard-figure[data-mood="greeting"][data-talking][data-mouth="open"]')) openings++;
      }
    });
    observer.observe(document, { subtree: true, attributes: true, attributeFilter: ["data-mouth"] });
    return () => openings;
  });
  const openings = () => gestures.evaluate((count) => count());
  const open = async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox", { name: "Command palette search" }).fill("setup wizard");
    await page.keyboard.press("Enter");
  };
  await open();
  const ai = wizard(page, "Turn on AI?");
  const figure = ai.locator(".wizard-figure");
  await expect.poll(openings).toBeGreaterThan(1);
  await expect.poll(syllables).toBeGreaterThan(3);
  await expect(figure).not.toHaveAttribute("data-talking", "", { timeout: 15_000 });

  await ai.getByRole("button", { name: "Wizard voice" }).click();
  const before = await syllables();
  const initialGestures = await openings();
  await ai.getByRole("button", { name: "Hear Thistlewick again" }).click();
  await expect.poll(openings).toBeGreaterThan(initialGestures + 1);
  await expect(figure).not.toHaveAttribute("data-talking", "", { timeout: 15_000 });
  expect(await syllables()).toBe(before);
  await page.keyboard.press("Escape");
  await expect(ai).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await open();
  await expect(ai.locator(".wizard-unsaid")).toHaveText("");
  await expect(figure).not.toHaveAttribute("data-talking", "");
  expect(await figure.evaluate((element) => element.getAnimations({ subtree: true }).length)).toBe(0);
});

test("a player never meets him", async ({ page }) => {
  await undecidedServer(page);
  await tableSeat(page, "player");
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: "Command palette search" }).fill("setup wizard");
  await expect(page.getByRole("option", { name: /Setup wizard/ })).toHaveCount(0);
});
