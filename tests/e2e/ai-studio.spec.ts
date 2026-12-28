import { randomUUID } from "node:crypto";
import { selectInspectorPanel } from "./inspector-navigation.js";
import { expect, test, type Page } from "@playwright/test";
import { expectCurrentCampaign, prepareTableSeat, tableApi, tableSeat, temporaryCampaign } from "./table-seats.js";

import { signedInStudio } from "./studio-fixtures.js";

// WebKit can otherwise send mocked provider and delayed decision requests
// through the installed table worker, bypassing Playwright's routes.
test.use({ serviceWorkers: "block" });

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

test("a saved model survives a failed list refresh and retrying the read never edits the campaign", async ({ page }) => {
  await signedInStudio(page);
  const name = "Model picker " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    const picker = page.locator(".ai-model-picker");
    const model = picker.getByRole("combobox", { name: "AI model" });
    await expect(model).toBeEnabled();
    let writes = 0;
    let reads = 0;
    await page.route(url => url.pathname.endsWith("/campaigns/" + campaign.id), async route => {
      if (route.request().method() !== "PATCH") return route.fallback();
      if (++writes === 1) return route.fulfill({ status: 409, json: { message: "Review the latest campaign." } });
      await route.continue();
    });
    await page.route(/\/ai\/models$/, async route => {
      if (++reads === 1) return route.fulfill({ status: 503, json: { message: "Unavailable" } });
      const campaignRow = await (await page.request.get(campaign.url)).json();
      await route.fulfill({ json: { selectedModel: campaignRow.aiModel, activeModel: campaignRow.aiModel,
        models: [{ id: "quick", name: "Quick", description: "Fast", isDefault: false }] } });
    });
    await model.selectOption("quick");
    await expect(picker.getByRole("alert")).toContainText("wasn't changed");
    await expect(model).toHaveValue("");
    expect(reads).toBe(0);
    await model.selectOption("quick");
    await expect(picker.getByRole("alert")).toContainText("Model saved");
    await expect(model).toHaveValue("quick");
    expect((await (await page.request.get(campaign.url)).json()).aiModel).toBe("quick");
    await picker.getByRole("button", { name: "Refresh models" }).click();
    await expect(picker.getByRole("alert")).toHaveCount(0);
    await expect(model).toHaveValue("quick");
    await expect(picker).toContainText("Fast");
    expect({ reads, writes }).toEqual({ reads: 2, writes: 2 });
  } finally {
    await campaign.remove();
  }
});

for (const automatic of [false, true]) {
  test(`a lost sound response is recovered without a second generation (auto-approve ${automatic})`, async ({ page }) => {
    await signedInStudio(page);
    const name = "Lost sound " + randomUUID().slice(0, 8);
    const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
    try {
      await page.goto(campaign.live);
      await expectCurrentCampaign(page, name);
      await page.getByRole("button", { name: "AI Studio", exact: true }).click();
      const stage = page.getByRole("region", { name: "AI Studio workspace" });
      const mode = stage.getByRole("switch", { name: /^Auto-approve/ });
      await mode.setChecked(automatic);
      const calls: Array<{ key?: string; check?: string; body: string | null; result: { proposalId: string; assetId: string; proposalStatus: string } }> = [];
      await page.route(/\/ai\/generate-audio-asset$/, async route => {
        const request = route.request();
        if (request.method() !== "POST") return route.continue();
        const response = await route.fetch();
        const headers = request.headers();
        calls.push({ key: headers["idempotency-key"], check: headers["x-otte-replay-only"],
          body: request.postData(), result: await response.json() });
        if (calls.length === 1) await route.abort("failed");
        else await route.fulfill({ response });
      });
      await stage.getByRole("button", { name: /^Sound\b/ }).click();
      await stage.getByLabel("Sound name").fill("Single bell");
      await stage.getByLabel("Sound description").fill("Strike a bronze bell once and let it fade.");
      await stage.getByRole("button", { name: "Generate Sound" }).click();
      const retry = stage.getByRole("button", { name: "Try again", exact: true }).first();
      await expect(retry).toBeVisible();
      await mode.setChecked(!automatic);
      await retry.click();
      await expect.poll(() => calls.length).toBe(2);
      await expect(retry).toHaveCount(0);
      expect(calls[0]!.key).toBeTruthy();
      expect(calls[0]!.check).toBeUndefined();
      expect(calls[0]!.result.proposalStatus).toBe(automatic ? "applied" : "pending");
      expect(calls[1]).toEqual({ ...calls[0], check: "1" });
      const proposals = await (await page.request.get(campaign.url + "/proposals")).json();
      expect(proposals).toHaveLength(1);
      expect(proposals[0].id).toBe(calls[0]!.result.proposalId);
      const assets = await (await page.request.get(campaign.url + "/assets")).json();
      expect(assets.filter((asset: { id: string }) => asset.id === calls[0]!.result.assetId)).toHaveLength(automatic ? 1 : 0);
    } finally {
      await campaign.remove();
    }
  });
}

test("Studio turns a sound design into a private, playable soundboard effect", async ({ page }) => {
  await signedInStudio(page);
  const name = "Sound stage " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    const button = (label: string) => page.getByRole("button", { name: label, exact: true });
    await button("AI Studio").click();
    const stage = page.getByRole("region", { name: "AI Studio workspace" });
    await stage.getByRole("switch", { name: /^Auto-approve/ }).check();
    await stage.getByRole("button", { name: /^Sound\b/ }).click();
    await stage.getByLabel("Sound name").fill("Bronze alarm bell");
    await stage.getByLabel("Sound description").fill("A small bronze alarm bell rings once, then slowly fades.");
    await expect(stage.getByLabel("Duration (seconds)")).toHaveValue("3");
    const response = page.waitForResponse((result) => result.request().method() === "POST" && result.url().endsWith("/ai/generate-audio-asset"));
    await button("Generate Sound").click();
    expect(await (await response).json()).toMatchObject({ proposalStatus: "applied", provider: "synth" });
    const card = stage.getByRole("article", { name: "Bronze alarm bell" });
    await expect(card.getByText("Saved to your library")).toBeVisible();
    await expect(card.getByRole("button", { name: /approve|apply/i })).toHaveCount(0);
    const audio = card.getByLabel("Preview Bronze alarm bell");
    await expect(audio).toBeVisible();
    const duration = await audio.evaluate(async (element: HTMLAudioElement) => {
      if (!element.paused) throw new Error("Unexpected auto-play");
      await element.play();
      element.pause();
      return element.duration;
    });
    expect(duration).toBeCloseTo(3, 1);
    await button("Live Table").click();
    await button("Soundboard").click();
    await button("Tracks").click();
    await expect(button("Play Bronze alarm bell")).toHaveCount(0);
    await expect(page.getByLabel("Library sound").locator("option:checked")).toHaveText("Bronze alarm bell");
    const added = page.waitForResponse((reply) => reply.request().method() === "POST" && reply.url().endsWith("/audio"));
    await button("Add from library").click();
    expect(await (await added).json()).toMatchObject({ name: "Bronze alarm bell", kind: "sfx", loop: false, playing: false });
    await expect(button("Play Bronze alarm bell")).toBeVisible();
    await expect(page.getByLabel("Library sound")).toHaveCount(0);
    const cue = page.waitForResponse((reply) => reply.request().method() === "POST" && reply.url().endsWith("/audio/cue"));
    await button("Play Bronze alarm bell").click();
    expect((await cue).ok()).toBe(true);
  } finally {
    await campaign.remove();
  }
});

test("a manual sound stays private until the GM listens and saves it", async ({ page }) => {
  await signedInStudio(page);
  const name = "Ambient stage " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    const button = (label: string) => page.getByRole("button", { name: label, exact: true });
    await button("AI Studio").click();
    const stage = page.getByRole("region", { name: "AI Studio workspace" });
    await stage.getByRole("switch", { name: /^Auto-approve/ }).uncheck();
    await stage.getByRole("button", { name: /^Sound\b/ }).click();
    await stage.getByText("Ambient loop", { exact: true }).click();
    await expect(stage.getByLabel("Duration (seconds)")).toHaveValue("12");
    await stage.getByLabel("Sound name").fill("Watchtower");
    await stage.getByLabel("Sound description").fill("A distant watchtower bell rings once every twelve seconds.");
    await button("Generate Sound").click();
    const card = stage.getByRole("article", { name: "Watchtower" });
    await expect(card.getByText("Ready to review")).toBeVisible();
    await expect(card.getByRole("button", { name: "Add to Tracks" })).toHaveCount(0);
    await expect(card.getByLabel("Preview Watchtower")).toBeVisible();
    await stage.getByRole("button", { name: /^Results\b/ }).click();
    await expect(stage.getByLabel("Preview Watchtower")).toHaveCount(0);
    await button("Load audio preview").click();
    const preview = stage.getByLabel("Preview Watchtower");
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.evaluate((node: HTMLAudioElement) => node.duration)).toBe(12);
    await button("Create").click();
    await button("Save to library").click();
    await expect(card.getByText("Saved to your library · 12 seconds")).toBeVisible();
    await expect(card.getByText("Making the sound")).toHaveCount(0);
    await expect(card.getByText("Generation time")).not.toBeVisible();
    await card.getByText("Details", { exact: true }).click();
    await expect(card.getByText("Sound created")).toBeVisible();
    await expect(card.getByText("Generation time")).toBeVisible();
    const added = page.waitForResponse((reply) => reply.request().method() === "POST" && reply.url().endsWith("/audio"));
    await button("Add to Tracks").click();
    expect(await (await added).json()).toMatchObject({ name: "Watchtower", kind: "ambient", loop: true, playing: false });
    await expect(card.getByText("Added to Tracks")).toBeVisible();
    await expect(button("Add to Tracks")).toHaveCount(0);
    await button("Live Table").click();
    await button("Soundboard").click();
    await button("Tracks").click();
    await expect(button("Play Watchtower")).toBeVisible();
    await expect(button("Add from library")).toHaveCount(0);
  } finally {
    await campaign.remove();
  }
});

test("Studio audio previews respect file permission, mute and the device volume across tabs", async ({ page }) => {
  test.setTimeout(75_000);
  await signedInStudio(page);
  const name = "Listening " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  const peer = await page.context().newPage();
  try {
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await peer.goto(campaign.live);
    await expectCurrentCampaign(peer, name);
    await peer.getByRole("button", { name: "Soundboard", exact: true }).click();
    const settings = peer.getByRole("complementary", { name: "Soundboard" });
    await settings.locator(".audio-device summary").click();
    const files = settings.getByLabel("Play audio files");
    await files.uncheck();

    const paths: string[] = [];
    page.on("request", request => paths.push(new URL(request.url()).pathname));
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    const stage = page.getByRole("region", { name: "AI Studio workspace" });
    await stage.getByRole("switch", { name: /^Auto-approve/ }).uncheck();
    await stage.getByRole("button", { name: /^Sound\b/ }).click();
    await stage.getByLabel("Sound name").fill("Wind chime");
    await stage.getByLabel("Sound description").fill("A soft metallic chime.");
    const response = page.waitForResponse(reply => reply.request().method() === "POST" && reply.url().endsWith("/ai/generate-audio-asset"));
    await stage.getByRole("button", { name: "Generate Sound" }).click();
    const { assetId } = await (await response).json() as { assetId: string };
    const deliveries = () => paths.filter(path => path.includes("/assets/" + assetId + "/"));
    const audio = stage.getByLabel("Preview Wind chime");
    // WebKit reports native volume rounded to the output device's precision.
    const volume = () => audio.evaluate((node: HTMLAudioElement) => node.volume);
    await expect(stage.getByText(/Enable audio files/)).toBeVisible();
    await expect(stage.getByRole("button", { name: "Save to library" })).toBeEnabled();
    await settings.getByRole("button", { name: "Mute", exact: true }).click();
    await files.check();
    await expect(stage.getByText("Audio muted on this device")).toBeVisible();
    await expect(audio).toHaveCount(0);
    expect(deliveries()).toEqual([]);

    await settings.getByRole("button", { name: "Unmute", exact: true }).click();
    await expect.poll(volume).toBeCloseTo(.8, 4);
    const changes = await audio.evaluateHandle((node: HTMLAudioElement) => {
      let count = 0;
      node.addEventListener("volumechange", () => { count++; });
      node.volume = 1;
      return () => count;
    });
    await expect.poll(volume).toBeCloseTo(.8, 4);
    const preview = await audio.evaluateHandle(async (node: HTMLAudioElement) => {
      const revoked: string[] = [];
      const release = URL.revokeObjectURL;
      URL.revokeObjectURL = src => { revoked.push(src); release(src); };
      node.loop = true;
      await node.play();
      return { node, revoked };
    });
    const master = settings.getByLabel("Master volume");
    for (let step = 0; step < 3; step++) await master.press("ArrowLeft");
    await expect.poll(volume).toBeCloseTo(.65, 4);
    await expect(audio).toHaveJSProperty("paused", false);
    // Allow native controls to coalesce events, but never keep clamping a rounded volume in a loop.
    expect(await changes.evaluate(read => read())).toBeLessThan(16);
    expect(deliveries().filter(path => path.endsWith("/blob"))).toHaveLength(1);
    await files.uncheck();
    await expect(audio).toHaveCount(0);
    await expect.poll(() => preview.evaluate(({ node, revoked }) => node.paused && revoked.includes(node.src))).toBe(true);
    await stage.getByRole("button", { name: /^Results\b/ }).click();
    await expect(stage.getByText(/Enable audio files/)).toBeVisible();
    await expect(stage.getByRole("button", { name: "Load audio preview" })).toHaveCount(0);
    await files.check();
    await stage.getByRole("button", { name: "Load audio preview" }).click();
    await expect.poll(volume).toBeCloseTo(.65, 4);
    await master.press("Home");
    await expect(stage.getByText("Audio muted on this device")).toBeVisible();
    await expect(audio).toHaveCount(0);
  } finally {
    await peer.close();
    await campaign.remove();
  }
});

test("the demo GM can preview an automatic bell and undo it without a second review", async ({ page }) => {
  await signedInStudio(page);
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "AI Studio", exact: true }).click();
  const stage = page.getByRole("region", { name: "AI Studio workspace" });
  await stage.getByRole("switch", { name: /^Auto-approve/ }).check();
  await stage.getByRole("button", { name: /^Sound\b/ }).click();
  await stage.getByLabel("Sound name").fill("Bronze alarm bell");
  await stage.getByLabel("Sound description").fill("A small bronze alarm bell rings once, then slowly fades.");
  await stage.getByRole("button", { name: "Generate Sound" }).click();
  const card = stage.getByRole("article", { name: "Bronze alarm bell" });
  await expect(card.getByText("Saved to your library")).toBeVisible();
  const preview = card.getByLabel("Preview Bronze alarm bell");
  await expect(preview).toBeVisible();
  await preview.evaluate(async (element: HTMLAudioElement) => {
    await element.play();
    element.pause();
  });
  await card.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(card.getByText("Undone", { exact: true })).toBeVisible();
  await expect(preview).toHaveCount(0);
});

test("Create keeps the action and its outcome visible without covering keyboard focus", async ({ page }, info) => {
  await page.setViewportSize({ width: 1180, height: 757 });
  await signedInStudio(page);
  await tableSeat(page, "gm");
  await page.getByRole("button", { name: "AI Studio", exact: true }).click();
  const stage = page.getByRole("region", { name: "AI Studio workspace" });
  const auto = stage.getByRole("switch", { name: /^Auto-approve/ });
  await auto.uncheck();
  await expect(auto).toHaveAccessibleName(/Review results before applying them/);
  const button = stage.getByRole("button", { name: "Draft Encounter", exact: true });
  const note = stage.locator(".ai-submit small");
  await expect(button).toHaveAccessibleDescription("You check the result before anything changes.");
  await expect(button).toBeInViewport({ ratio: 0.99 });
  await expect(note).toBeInViewport({ ratio: 0.99 });
  if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath("ai-draft-laptop.png") });
  await auto.check();
  await expect(auto).toHaveAccessibleName(/Results go straight to the table/);
  await expect(button).toHaveAccessibleDescription(/^Changes apply automatically\./);
  const prompt = stage.getByRole("textbox", { name: "What should happen?" });
  await prompt.fill("A flooded crypt");
  // Simulate a GM resizing the text area to work on a longer prompt.
  await prompt.evaluate((area) => { area.style.height = "520px"; });
  await stage.evaluate((element) => { element.scrollTop = 190; });
  await expect(button).toBeInViewport({ ratio: 0.99 });
  await expect(note).toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press("Tab");
  await expect(stage.getByRole("radio", { name: "Standard" })).toBeFocused();
  await page.keyboard.press("Tab");
  const paintMap = stage.getByRole("checkbox", { name: /^Paint a map/ });
  await expect(paintMap).toBeFocused();
  await expect.poll(async () => {
    const box = (await paintMap.boundingBox())!;
    return box.y + box.height <= (await button.boundingBox())!.y;
  }).toBe(true);
  await auto.uncheck();
});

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
  test(`the page stays in its frame when the progress comes into view at ${width} by ${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const server = await studioServer(page);
    server.finish();
    await tableSeat(page, "gm");
    // Start typing before account settings replace the loading message above the form.
    let releasePolicy = () => {};
    const policy = new Promise<void>((resolve) => { releasePolicy = resolve; });
    await page.route(/\/ai\/policy$/, async (route) => { await policy; await route.fallback(); });
    const prompt = page.getByRole("textbox", { name: "What should happen?" });
    const submit = page.getByRole("button", { name: "Draft Encounter", exact: true });
    try {
      await page.getByRole("button", { name: "AI Studio", exact: true }).click();
      await prompt.fill("Goblins hold the bridge");
      await expect(submit).toBeDisabled();
    } finally {
      releasePolicy();
    }
    await expect(submit).toBeEnabled();
    await expect(prompt).toBeFocused();
    await expect.poll(() => prompt.evaluate((area) =>
      area.getBoundingClientRect().bottom <= document.querySelector(".ai-submit")!.getBoundingClientRect().top)).toBe(true);
    await expect(submit).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator(".ai-submit small")).toBeInViewport({ ratio: 0.99 });
    if (process.env.OTTE_E2E_EVIDENCE) await page.screenshot({ path: info.outputPath(`ai-draft-${width}.png`) });
    await submit.click();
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
    await pages.getByRole("button", { name: "Results", exact: true }).click();
    await expect(page.getByRole("heading", { name: "No results yet", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Create something", exact: true }).click();
    await expect(pages.getByRole("button", { name: "Create", exact: true })).toHaveAttribute("aria-current", "page");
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

    // Simulate a changed selection on the first confirmation, then use the
    // real API with the fresh preview. There must be no automatic deletion.
    let submissions = 0;
    await page.route(/\/ai\/privacy\/prune$/, async route => {
      submissions++;
      if (submissions === 1) {
        await route.fulfill({ status: 409, json: { error: "conflict", code: "stale_target_set", message: "History changed." } });
      } else await route.continue();
    });
    const preview = () => page.waitForResponse(response => response.url().endsWith("/ai/privacy/preview") && response.request().method() === "POST");
    const first = preview();
    await privacy.getByRole("button", { name: "Clear AI history…" }).click();
    expect((await first).ok()).toBe(true);
    const refresh = preview();
    const confirm = privacy.getByRole("button", { name: "Yes, clear history" });
    await confirm.click();
    const receipt = await (await refresh).json();
    await expect(privacy.getByRole("alert")).toContainText("Review the new counts");
    expect(submissions).toBe(1);
    const done = page.waitForResponse(response => response.url().endsWith("/ai/privacy/prune") && response.request().method() === "POST");
    await confirm.click();
    const result = await done;
    expect(result.request().postDataJSON()).toMatchObject({
      expectedTargetSetHash: receipt.targetSetHash, before: receipt.before, dryRun: false,
    });
    expect(result.ok()).toBe(true);
    await expect(privacy.getByText(/History cleared/)).toBeVisible();
    expect(submissions).toBe(2);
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
    const resultsTab = pages.getByRole("button", { name: /^Results\b/ });
    const results = page.getByRole("region", { name: "AI results" });
    const card = results.getByRole("article");
    await expect(resultsTab).toHaveAccessibleName("Results");
    await resultsTab.click();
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
    await expect(resultsTab).toHaveAccessibleName("Results 1");
    await resultsTab.click();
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

test("an automatic encounter waits for artwork without asking for a second decision or switching the live map", async ({ page }) => {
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
    const resultsTab = pages.getByRole("button", { name: /^Results\b/ });
    await expect(resultsTab).toHaveAccessibleName("Results");
    await expect(pages.getByRole("button", { name: "Memory", exact: true })).toBeVisible();
    await resultsTab.click();
    await expect(page.locator(".ai-proposal-card")).toHaveCount(0);
    await page.getByRole("button", { name: "AI Agent", exact: true }).click();
    await expect(page.locator(".ai-agent-proposal-row")).toHaveCount(0);
    await page.getByRole("button", { name: "Close AI Agent" }).click();

    // The GM can return to the table while the artwork is still pending.
    await page.getByRole("button", { name: "Live Table", exact: true }).click();
    const scene = page.locator(".workspace-heading h1");
    await expect(scene).toHaveText("First Session");
    const studio = page.getByRole("button", { name: "AI Studio", exact: true });
    await studio.focus();

    // The draft is usable without its map. Retrying the map must remain possible.
    const applied = page.waitForResponse((response) => response.request().method() === "POST" && /\/proposals\/[^/]+\/apply$/.test(response.url()));
    const kept = page.waitForResponse((response) => response.request().method() === "POST" && /\/ai\/memory\/[^/]+\/approve$/.test(response.url()));
    release();
    expect((await applied).ok()).toBe(true);
    expect((await kept).ok()).toBe(true);
    await expect(scene).toHaveText("First Session");
    await expect(studio).toBeFocused();
    await studio.click();
    await pages.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("button", { name: "Paint the map again" })).toBeVisible();
    await expect(page.getByText("On your table", { exact: true })).toBeVisible();
    await expect(resultsTab).toHaveAccessibleName("Results");
    await expect(pages.getByRole("button", { name: "Memory", exact: true })).toBeVisible();
    await resultsTab.click();
    await expect(page.getByText("Nothing needs review")).toBeVisible();
    await page.getByRole("button", { name: "Applied 1" }).click();
    const result = page.getByRole("region", { name: "AI results" }).getByRole("article");
    await expect(result.getByRole("button", { name: /Use this|^Apply$|Reject/ })).toHaveCount(0);
    await expect(result.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();
    await result.getByRole("button", { name: "Open scene", exact: true }).click();
    await expect(page.locator(".workspace-heading").getByText("Draft preview", { exact: true })).toBeVisible();
  } finally {
    release();
    await campaign.remove();
  }
});

test("a decision started in Create stays protected when switching to Results", async ({ page }) => {
  await signedInStudio(page);
  let release = () => {};
  const rejecting = new Promise<void>((resolve) => { release = resolve; });
  const name = "Create decision " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    await page.getByRole("switch", { name: /^Auto-approve/ }).uncheck();
    await page.getByRole("textbox", { name: "What should happen?" }).fill("Goblins hold the bridge");
    await page.getByRole("checkbox", { name: /^Paint a map/ }).uncheck();
    await page.getByRole("checkbox", { name: /^Paint the monsters/ }).uncheck();
    await page.getByRole("button", { name: "Draft Encounter", exact: true }).click();
    const tab = page.getByRole("navigation", { name: "AI Studio pages" }).getByRole("button", { name: /^Results\b/ });
    await expect(tab).toHaveAccessibleName("Results 1");
    await page.route(/\/proposals\/[^/]+\/reject$/, async (route) => {
      await rejecting;
      await route.continue();
    });
    const sent = page.waitForRequest(/\/proposals\/[^/]+\/reject$/);
    await page.getByRole("button", { name: "Discard", exact: true }).click();
    await sent;
    await tab.click();
    const results = page.getByRole("region", { name: "AI results" });
    await expect(results.getByRole("status")).toHaveText("Saving your decision…");
    await expect(results.getByRole("article")).toHaveCount(0);
    release();
    await expect(results.getByRole("button", { name: "Rejected 1", exact: true })).toBeVisible();
  } finally {
    release();
    await campaign.remove();
  }
});

const mutationHeaders = () => ({ "idempotency-key": randomUUID() });

async function inviteSecondGm(owner: Page, member: Page, campaignUrl: string) {
  await prepareTableSeat(member, "player");
  const invite = await owner.request.post(campaignUrl + "/invites", { headers: mutationHeaders(), data: { email: "player@example.test", role: "gm" } });
  await expect(invite).toBeOK();
  const invitation = await invite.json();
  const accepted = await member.request.post(tableApi + "/invites/accept", {
    headers: mutationHeaders(), data: { token: invitation.token, expectedUpdatedAt: invitation.invite.updatedAt },
  });
  await expect(accepted).toBeOK();
  return (await accepted.json()).membership as { id: string; updatedAt: string };
}

test("live approval permission changes keep only the assistant GM's new draft waiting for the owner", async ({ browser, page: owner }) => {
  test.setTimeout(90_000);
  const name = "Live approval " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(owner, name, "dnd-5e-srd");
  const member = await browser.newPage();
  const decisions: string[] = [];
  let turns = 0;
  async function openResults(page: Page) {
    await signedInStudio(page);
    page.on("request", (request) => {
      if (request.method() !== "POST") return;
      const path = new URL(request.url()).pathname;
      if (path.endsWith("/ai/threads")) turns++;
      if (/\/proposals\/[^/]+\/(approve|apply)$/.test(path)) decisions.push((page === owner ? "owner " : "member ") + path);
    });
    await page.goto(campaign.live);
    await expectCurrentCampaign(page, name);
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    const resultsTab = page.getByRole("navigation", { name: "AI Studio pages" }).getByRole("button", { name: /^Results\b/ });
    await resultsTab.click();
    return { resultsTab, results: page.getByRole("region", { name: "AI results" }) };
  }

  try {
    let seat = await inviteSecondGm(owner, member, campaign.url);

    const { resultsTab, results } = await openResults(member);
    const toggle = member.getByRole("switch", { name: /^Auto-approve/ });
    await member.getByRole("button", { name: "AI Agent", exact: true }).click();
    const panel = member.getByRole("complementary", { name: "AI Agent" });
    const mode = panel.getByRole("combobox", { name: "AI Agent approval mode" });
    const prompt = panel.getByLabel("AI Agent prompt");
    async function changeRole(role: "assistant_gm" | "gm") {
      await expect(member.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
      const updated = await owner.request.patch(campaign.url + "/members/" + seat.id, {
        headers: mutationHeaders(), data: { role, expectedUpdatedAt: seat.updatedAt },
      });
      await expect(updated).toBeOK();
      seat = await updated.json();
      // Both controls must follow the role change while the same Agent stays open.
      const canApply = role === "gm";
      await expect(mode).toHaveValue(canApply ? "auto" : "manual", { timeout: 12_000 });
      await expect(mode).toBeEnabled({ enabled: canApply });
      await expect(toggle).toBeChecked({ checked: canApply });
      await expect(toggle).toBeEnabled({ enabled: canApply });
    }
    async function propose(expected: "manual" | "auto") {
      await prompt.fill("Create a prep proposal for session " + (turns + 1) + (expected === "manual" ? " and save a memory." : "."));
      const answer = member.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith("/ai/threads"));
      await prompt.press("Control+Enter");
      const response = await answer;
      expect(response.ok(), await response.text()).toBe(true);
      expect(response.request().postDataJSON().approvalMode).toBe(expected);
      const { thread, events } = await response.json() as { thread: { approvalMode: string }; events: { type: string; proposalId?: string }[] };
      expect(thread.approvalMode).toBe(expected);
      const created = events.filter((event) => event.type === "proposal.created");
      expect(created).toHaveLength(1);
      const id = created[0]!.proposalId;
      expect(events.filter((event) => event.type === "proposal.applied").map((event) => event.proposalId)).toEqual(expected === "auto" ? [id] : []);
      await expect(prompt).toBeEnabled();
      await expect(panel).not.toContainText("Auto approve unavailable");
      await expect(panel.locator(".ai-agent-proposal-row")).toHaveCount(0);
      await expect(resultsTab).toHaveAccessibleName("Results");
      return id;
    }

    await mode.selectOption("auto");
    await expect(toggle).toBeChecked();
    await propose("auto");
    await changeRole("assistant_gm");
    await member.getByRole("navigation", { name: "AI Studio pages" }).getByRole("button", { name: "Create", exact: true }).press("Enter");
    await expect(member.getByRole("button", { name: "Draft Encounter", exact: true }))
      .toHaveAccessibleDescription("Someone who may apply AI changes has to approve this.");
    await resultsTab.press("Enter");
    const pending = await propose("manual");
    await expect(results.getByRole("button", { name: "Applied 1" })).toBeVisible();
    const memoryTab = member.getByRole("navigation", { name: "AI Studio pages" }).getByRole("button", { name: /^Memory\b/ });
    await expect(memoryTab).toHaveAccessibleName("Memory");
    await memoryTab.press("Enter");
    const memory = member.getByRole("region", { name: "What AI remembers" });
    await expect(memory).toContainText("obsidian key");
    await expect(memory).toContainText("Needs approval");
    await expect(memory).not.toContainText("Waiting for you");
    await expect(memory.getByRole("button", { name: "Approve", exact: true })).toBeDisabled();
    await resultsTab.press("Enter");
    expect(decisions).toEqual([]);

    const ownerStudio = await openResults(owner);
    await expect(ownerStudio.resultsTab).toHaveAccessibleName("Results 1");
    const ownerPages = owner.getByRole("navigation", { name: "AI Studio pages" });
    // Older drafts remain in Results without creating a second task in Activity.
    await owner.clock.setFixedTime(new Date(Date.now() + 48 * 60 * 60 * 1000));
    await ownerPages.getByRole("button", { name: "Memory 1", exact: true }).click();
    await expect(owner.getByRole("region", { name: "What AI remembers" })).toContainText("Waiting for you");
    await expect(ownerPages.getByRole("button", { name: "Activity and privacy", exact: true })).toBeVisible();
    await owner.clock.setFixedTime(new Date());
    await ownerStudio.resultsTab.click();
    await ownerStudio.results.getByRole("button", { name: "Use this", exact: true }).click();
    await expect(ownerStudio.results.getByText("Nothing needs review")).toBeVisible();
    await changeRole("gm");
    await expect(memoryTab).toHaveAccessibleName("Memory 1");
    await propose("auto");
    await panel.getByRole("button", { name: "Close AI Agent" }).click();
    await expect(results.getByText("Nothing needs review")).toBeVisible();
    await results.getByRole("button", { name: "Applied 3" }).click();
    const applied = results.getByRole("article");
    await expect(applied).toHaveCount(3);
    await expect(applied.getByRole("button", { name: /Use this|Reject/ })).toHaveCount(0);
    await expect(applied.getByRole("button", { name: "Undo", exact: true })).toHaveCount(3);
    expect(turns).toBe(3);
    expect(decisions).toEqual(["approve", "apply"].map((action) => "owner /api/v1/proposals/" + pending + "/" + action));
  } finally {
    await member.close();
    await campaign.remove();
  }
});

async function manualAgentDraft(page: Page, url: string, name: string, message = "Create a prep proposal.") {
  await signedInStudio(page);
  await page.goto(url);
  await expectCurrentCampaign(page, name);
  await page.getByRole("button", { name: "AI Agent", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "AI Agent" });
  const prompt = panel.getByLabel("AI Agent prompt");
  const newChat = panel.getByRole("button", { name: "Start new AI Agent chat" });
  await panel.getByRole("combobox", { name: "AI Agent approval mode" }).selectOption("manual");
  await prompt.fill(message);
  await prompt.press("Control+Enter");
  const decision = panel.getByRole("button", { name: "Approve and apply" });
  await expect(decision).toBeEnabled();
  await expect(newChat).toBeEnabled();
  return { decision, newChat, panel, prompt };
}

test("a new Agent chat neither repeats a manual decision nor inherits its late result", async ({ page }) => {
  const name = "Manual decision " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  let approve!: (proceed: boolean) => void;
  let refresh!: () => void;
  const beforeApproval = new Promise<boolean>((resolve) => { approve = resolve; });
  const beforeRefresh = new Promise<void>((resolve) => { refresh = resolve; });
  try {
    const { panel, prompt, newChat, decision } = await manualAgentDraft(page, campaign.live, name);
    const writes: string[] = [];
    let committed = false, holdingSnapshot = false;
    await page.route(/\/proposals\/[^/]+\/(approve|apply)$/, async (route) => {
      const path = new URL(route.request().url()).pathname;
      writes.push(path);
      if (path.endsWith("/approve") && !(await beforeApproval)) return route.abort();
      const response = await route.fetch();
      await expect(response).toBeOK();
      if (path.endsWith("/apply")) committed = (await response.json()).status === "applied";
      await route.fulfill({ response });
    });
    await page.route("**/api/v1/campaigns/" + campaign.id + "/snapshot*", async (route) => {
      if (!committed) return route.continue();
      const response = await route.fetch();
      await expect(response).toBeOK();
      const snapshot = await response.json();
      // Mark the refresh so the final assertions wait for the UI to consume it.
      snapshot.scenes[0].name = "Refreshed after applying";
      holdingSnapshot = true;
      await beforeRefresh;
      await route.fulfill({ response, json: snapshot });
    });

    await decision.click();
    await expect.poll(() => writes).toEqual([expect.stringMatching(/\/approve$/)]);
    await newChat.click();
    await expect(panel.getByText("New agent chat started")).toBeVisible();
    await expect(panel.locator(".ai-agent-proposal-row")).toHaveCount(0);
    approve(true);
    await expect.poll(() => holdingSnapshot, { timeout: 15_000 }).toBe(true);
    await newChat.click();
    await prompt.fill("This is a different conversation");
    refresh();
    await expect(page.getByText("Refreshed after applying", { exact: true }).first()).toBeVisible();
    await expect(panel.getByText("New agent chat started")).toBeVisible();
    await expect(panel.getByRole("region", { name: "AI Agent messages" }).getByRole("article")).toHaveCount(0);
    await expect(prompt).toHaveValue("This is a different conversation");
    expect(writes).toEqual([writes[0], writes[0]!.replace(/approve$/, "apply")]);
    const journal = await page.request.get(campaign.url + "/journal");
    await expect(journal).toBeOK();
    expect((await journal.json()).filter((entry: { title: string }) => entry.title === "Codex Loopback Prep")).toHaveLength(1);
  } finally {
    // Don't start a write during campaign deletion if a pre-approval assertion failed.
    approve(false);
    refresh();
    // A second realtime refresh can race cleanup. Finish its snapshot before removing the campaign.
    await page.unrouteAll({ behavior: "wait" });
    await campaign.remove();
  }
});

async function draftWithoutUpdates(page: Page, campaign: { live: string; id: string }, name: string, message?: string) {
  // Drop push updates and fail subsequent snapshots. Only the HTTP receipts
  // can tell the client what was saved and which action is still available.
  await page.routeWebSocket(/\/api\/v1\/realtime\?/, () => {});
  const draft = await manualAgentDraft(page, campaign.live, name, message);
  await page.route("**/api/v1/campaigns/" + campaign.id + "/snapshot*", (route) =>
    route.fulfill({ status: 503, json: { message: "Snapshot temporarily unavailable" } })
  );
  return draft;
}

test("Prep preserves a memory edit when a save fails and retries the same draft", async ({ page }) => {
  const name = "Memory draft " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    const { panel } = await draftWithoutUpdates(page, campaign, name, "Create a prep proposal and save a memory.");
    await panel.getByRole("button", { name: "Close AI Agent" }).click();
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Canon");
    const card = page.getByRole("region", { name: "Campaign Memory" }).getByRole("listitem");
    await card.getByRole("button", { name: "Edit", exact: true }).click();
    const text = card.getByLabel("Memory fact");
    const save = card.getByRole("button", { name: "Save candidate" });
    const draft = "The bridge is made of obsidian.";
    await text.fill(draft);
    const attempts: string[] = [];
    await page.route(/\/ai\/memory\/[^/?]+$/, async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      attempts.push(route.request().headers()["idempotency-key"]!);
      if (attempts.length === 1) return route.fulfill({ status: 503, json: { message: "Please retry" } });
      return route.continue();
    });
    await save.click();
    await expect.poll(() => attempts.length).toBe(1);
    await expect(save).toBeEnabled();
    await expect(text).toHaveValue(draft);
    await save.click();
    await expect(text).toHaveCount(0);
    await expect(card.getByText(draft)).toBeVisible();
    expect(attempts[0]).toBeTruthy();
    expect(attempts).toEqual([attempts[0], attempts[0]]);
  } finally {
    await campaign.remove();
  }
});

test("Studio and Prep share a memory decision until it succeeds or fails", async ({ page }) => {
  const name = "Shared memory " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  let releaseStudio = () => {};
  let releasePrep = () => {};
  const fromStudio = new Promise<void>((resolve) => { releaseStudio = resolve; });
  const fromPrep = new Promise<void>((resolve) => { releasePrep = resolve; });
  try {
    const { panel } = await draftWithoutUpdates(page, campaign, name, "Create a prep proposal and save a memory.");
    await panel.getByRole("button", { name: "Close AI Agent" }).click();
    const writes: string[] = [];
    await page.route(/\/ai\/memory\/[^/?]+(\/(approve|reject)|\?.*)?$/, async (route) => {
      const method = route.request().method();
      if (!["POST", "DELETE", "PATCH"].includes(method)) return route.continue();
      writes.push(method + " " + new URL(route.request().url()).pathname.split("/").pop());
      if (writes.length === 1) {
        await fromStudio;
        return route.fulfill({ status: 503, json: { message: "Please retry" } });
      }
      await fromPrep;
      return route.continue();
    });

    const studio = page.getByRole("button", { name: "AI Studio", exact: true });
    const tab = page.getByRole("navigation", { name: "AI Studio pages" }).getByRole("button", { name: /^Memory\b/ });
    const memory = page.getByRole("region", { name: "What AI remembers" });
    await studio.click();
    await tab.click();
    await memory.getByRole("button", { name: "Approve" }).click();
    await expect.poll(() => writes).toEqual(["POST approve"]);

    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Canon");
    const prep = page.getByRole("region", { name: "Campaign Memory" });
    const card = prep.getByRole("listitem");
    await expect(card.getByRole("status")).toHaveText("Saving your decision…");
    for (const action of ["Approve", "Reject", "Edit", "Delete"]) {
      await expect(card.getByRole("button", { name: action, exact: true })).toBeDisabled();
    }
    releaseStudio();
    const approve = card.getByRole("button", { name: "Approve", exact: true });
    await expect(approve).toBeEnabled();
    await approve.click();
    await expect.poll(() => writes).toEqual(["POST approve", "POST approve"]);

    await studio.click();
    await expect(tab).toHaveAccessibleName("Memory");
    await tab.click();
    await expect(memory.getByRole("status")).toHaveText("Saving your decision…");
    await expect(memory.getByRole("button", { name: /Approve|Delete/ })).toHaveCount(0);
    releasePrep();
    await expect(memory).toContainText("AI uses this");
    await expect(memory.getByRole("button", { name: "Delete" })).toBeEnabled();
    expect(writes).toEqual(["POST approve", "POST approve"]);
  } finally {
    releaseStudio();
    releasePrep();
    await campaign.remove();
  }
});

test("Memory reports failed decisions and keeps approval and deletion receipts when refresh fails", async ({ page }) => {
  test.setTimeout(60_000);
  const name = "Memory receipt " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  let release = () => {};
  const approving = new Promise<void>((resolve) => { release = resolve; });
  const uncaught: string[] = [];
  page.on("pageerror", (error) => uncaught.push(error.message));
  try {
    const { panel } = await draftWithoutUpdates(page, campaign, name, "Create a prep proposal and save a memory.");
    await panel.getByRole("button", { name: "Close AI Agent" }).click();
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    const tab = page.getByRole("navigation", { name: "AI Studio pages" }).getByRole("button", { name: /^Memory\b/ });
    await expect(tab).toHaveAccessibleName("Memory 1");
    await tab.click();
    const memory = page.getByRole("region", { name: "What AI remembers" });
    const writes: string[] = [];
    await page.route(/\/ai\/memory\/[^/?]+(\/approve|\?.*)?$/, async (route) => {
      const method = route.request().method();
      if (method !== "POST" && method !== "DELETE") return route.continue();
      const first = !writes.includes(method);
      writes.push(method);
      if (first) return route.fulfill({ status: 503, json: { message: "Try again later" } });
      if (method === "POST") await approving;
      return route.continue();
    });
    const approve = memory.getByRole("button", { name: "Approve", exact: true });
    const remove = memory.getByRole("button", { name: "Delete", exact: true });
    await approve.click();
    await expect(memory.getByRole("alert")).toHaveText("Could not approve this memory: Try again later");
    await approve.click();
    await expect(memory.getByRole("status")).toHaveText("Saving your decision…");
    await expect(approve).toHaveCount(0);
    await expect(remove).toHaveCount(0);
    await expect(tab).toHaveAccessibleName("Memory");
    release();
    await expect(memory).toContainText("AI uses this");
    await expect(memory.getByRole("alert")).toHaveCount(0);
    await expect(approve).toHaveCount(0);
    await expect(tab).toHaveAccessibleName("Memory");
    await remove.click();
    await expect(memory.getByRole("alert")).toHaveText("Could not delete this memory: Try again later");
    await remove.click();
    await expect(memory).toContainText("No facts saved yet");
    expect(writes).toEqual(["POST", "POST", "DELETE", "DELETE"]);
    expect(uncaught).toEqual([]);
  } finally {
    release();
    await campaign.remove();
  }
});

test("Results reports failures, blocks a competing decision and retries only the missing apply", async ({ page }) => {
  test.setTimeout(60_000);
  const name = "Results receipt " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  let release = () => {};
  const applying = new Promise<void>((resolve) => { release = resolve; });
  const uncaught: string[] = [];
  page.on("pageerror", (error) => uncaught.push(error.message));
  try {
    const { panel } = await draftWithoutUpdates(page, campaign, name);
    await panel.getByRole("button", { name: "Close AI Agent" }).click();
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    const tab = page.getByRole("navigation", { name: "AI Studio pages" }).getByRole("button", { name: /^Results\b/ });
    await tab.click();
    const results = page.getByRole("region", { name: "AI results" });
    const writes: string[] = [];
    await page.route(/\/proposals\/[^/]+\/(approve|apply|reject)$/, async (route) => {
      const step = new URL(route.request().url()).pathname.split("/").at(-1)!;
      writes.push(step);
      if (step === "reject") return route.fulfill({ status: 503, json: { message: "Try rejection later" } });
      if (step === "apply" && writes.length === 3) {
        await applying;
        return route.fulfill({ status: 503, json: { message: "Try this change later" } });
      }
      return route.continue();
    });
    await results.getByRole("button", { name: "Reject", exact: true }).click();
    await expect(results.getByRole("alert")).toHaveText("Reject failed: Try rejection later");
    await results.getByRole("button", { name: "Use this", exact: true }).click();
    await expect.poll(() => writes).toEqual(["reject", "approve", "apply"]);
    await expect(results.getByRole("status")).toHaveText("Saving your decision…");
    await expect(results.getByRole("button", { name: /^(Use this|Apply|Reject)$/ })).toHaveCount(0);
    await expect(tab).toHaveAccessibleName("Results");
    await page.getByRole("button", { name: "AI Agent", exact: true }).click();
    await expect(panel.locator(".ai-agent-proposal-row")).toHaveCount(0);
    await panel.getByRole("button", { name: "Close AI Agent" }).click();
    release();
    await expect(results.getByRole("alert")).toHaveText("Apply failed: Try this change later");
    await results.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(results.getByText("Nothing needs review")).toBeVisible();
    await expect(results.getByRole("button", { name: "Applied 1", exact: true })).toBeVisible();
    expect(writes).toEqual(["reject", "approve", "apply", "apply"]);
    expect(uncaught).toEqual([]);
  } finally {
    release();
    await campaign.remove();
  }
});

test("a committed Agent proposal stays applied when the workspace refresh fails", async ({ page }) => {
  const name = "Apply receipt " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    const { panel, decision } = await draftWithoutUpdates(page, campaign, name);
    const [applied] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && /\/proposals\/[^/]+\/apply$/.test(r.url())),
      decision.click()
    ]);
    expect(applied.ok()).toBe(true);
    expect((await applied.json()).status).toBe("applied");
    await expect(panel.getByRole("region", { name: "AI Agent messages" })).toContainText("Proposal applied");
    await expect(panel).not.toContainText("Apply failed");
    await expect(panel.locator(".ai-agent-proposal-row")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Proposal applied; background refresh failed" })).toBeAttached();
    await panel.getByRole("button", { name: "Close AI Agent" }).click();
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    const resultsTab = page.getByRole("navigation", { name: "AI Studio pages" }).getByRole("button", { name: /^Results\b/ });
    await expect(resultsTab).toHaveAccessibleName("Results");
    await resultsTab.click();
    const results = page.getByRole("region", { name: "AI results" });
    await expect(results.getByText("Nothing needs review")).toBeVisible();
    await results.getByRole("button", { name: "Applied 1", exact: true }).click();
    await expect(results.getByRole("article").getByRole("button", { name: "Undo", exact: true })).toBeEnabled();
  } finally {
    await campaign.remove();
  }
});

test("retrying an approved draft after a failed apply sends only the missing step", async ({ page }) => {
  const name = "Partial decision " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  try {
    const { panel, decision } = await draftWithoutUpdates(page, campaign, name);
    const writes: string[] = [];
    await page.route(/\/proposals\/[^/]+\/(approve|apply)$/, (route) => {
      const step = new URL(route.request().url()).pathname.split("/").at(-1)!;
      writes.push(step);
      if (step === "apply" && writes.length === 2) {
        return route.fulfill({ status: 503, json: { message: "Try this change later" } });
      }
      return route.continue();
    });
    await decision.click();
    await expect(panel.getByText("Apply failed: Try this change later", { exact: true })).toBeVisible();
    await expect(decision).toHaveCount(0);
    await panel.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(panel.getByRole("region", { name: "AI Agent messages" })).toContainText("Proposal applied");
    await expect(panel.locator(".ai-agent-proposal-row")).toHaveCount(0);
    expect(writes).toEqual(["approve", "apply", "apply"]);
  } finally {
    await campaign.remove();
  }
});

test("a late Agent apply receipt cannot restore a proposal another GM has undone", async ({ page, browser }) => {
  test.setTimeout(60_000);
  const name = "Late apply " + randomUUID().slice(0, 8);
  const campaign = await temporaryCampaign(page, name, "dnd-5e-srd");
  const other = await browser.newPage();
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  try {
    await inviteSecondGm(page, other, campaign.url);

    const { panel, decision } = await manualAgentDraft(page, campaign.live, name);
    await expect(page.locator(".session-pulse")).toHaveAttribute("data-connection-state", "connected");
    const writes: string[] = [];
    await page.route(/\/proposals\/[^/]+\/(approve|apply|reject|revert)$/, async (route) => {
      const path = new URL(route.request().url()).pathname;
      writes.push(path);
      if (!path.endsWith("/apply")) return route.continue();
      // Commit normally and let both GMs receive live updates. Only the receipt is delayed.
      const response = await route.fetch();
      await expect(response).toBeOK();
      await held;
      await route.fulfill({ response });
    });
    await decision.click();
    await panel.getByRole("button", { name: "Close AI Agent" }).click();
    await page.getByRole("button", { name: "AI Studio", exact: true }).click();
    await page.getByRole("navigation", { name: "AI Studio pages" }).getByRole("button", { name: /^Results\b/ }).click();
    const results = page.getByRole("region", { name: "AI results" });
    await results.getByRole("button", { name: "All 1", exact: true }).click();
    const card = results.getByRole("article");
    await expect(card.getByRole("button", { name: "Undo", exact: true })).toBeVisible({ timeout: 12_000 });

    const proposals = await other.request.get(campaign.url + "/proposals");
    await expect(proposals).toBeOK();
    const [applied] = await proposals.json();
    expect(applied.status).toBe("applied");
    const path = "/api/v1/proposals/" + applied.id;
    const undo = await other.request.post(tableApi + "/proposals/" + applied.id + "/revert", {
      headers: mutationHeaders(), data: { expectedUpdatedAt: applied.updatedAt },
    });
    await expect(undo).toBeOK();
    await expect(card).toContainText("Undone", { timeout: 12_000 });

    // A failed subsequent read must not allow the older receipt to win.
    await page.route("**/api/v1/campaigns/" + campaign.id + "/snapshot*", (route) =>
      route.fulfill({ status: 503, json: { message: "Snapshot temporarily unavailable" } })
    );
    await page.getByRole("button", { name: "AI Agent", exact: true }).click();
    await expect(panel).toContainText("Approving and applying proposal");
    const receipt = page.waitForResponse((r) => r.request().method() === "POST" && r.url().endsWith(path + "/apply"));
    release();
    expect(await (await receipt).json()).toMatchObject({ id: applied.id, status: "applied" });
    await expect(panel).not.toContainText("Approving and applying proposal");
    await expect(card).toContainText("Undone");
    await expect(card.getByRole("button", { name: /Undo|Use this|Reject/ })).toHaveCount(0);
    await expect(panel).toContainText("Proposal changes reverted");
    await expect(panel.locator(".ai-agent-proposal-row")).toHaveCount(0);
    await panel.getByRole("button", { name: "Close AI Agent" }).click();
    await page.getByRole("button", { name: "Prep", exact: true }).click();
    await selectInspectorPanel(page, "Journal");
    await expect(page.getByText("New journal record", { exact: true })).toBeVisible();
    await expect(page.getByRole("article", { name: /Journal .*Codex Loopback Prep/ })).toHaveCount(0);
    expect(writes).toEqual([path + "/approve", path + "/apply"]);
  } finally {
    release();
    await other.close();
    await campaign.remove();
  }
});
